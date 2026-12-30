import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { v2 as cloudinary } from 'cloudinary';
import { StorageProvider } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../db/prisma';
import { sanitizeFilename } from '../utils/sanitize';
import { verifyMagicBytes } from '../middleware/upload';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export interface StoredFileResult {
  storageKey: string;
  provider: StorageProvider;
  publicUrl?: string;
  scanStatus: 'CLEAN' | 'SKIPPED' | 'QUARANTINED';
}

interface StorageAdapter {
  provider: StorageProvider;
  upload(key: string, buffer: Buffer, mimeType: string, isPrivate: boolean): Promise<{ publicUrl?: string }>;
  getStream(key: string): Promise<NodeJS.ReadableStream>;
  remove(key: string): Promise<void>;
}

class LocalDiskAdapter implements StorageAdapter {
  provider = StorageProvider.LOCAL;
  private baseDir: string;

  constructor() {
    this.baseDir = path.resolve(env.LOCAL_UPLOAD_DIR);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private resolveSafePath(key: string): string {
    const resolved = path.resolve(this.baseDir, key);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new AppError('Invalid storage path', 400, 'PATH_TRAVERSAL_BLOCKED');
    }
    return resolved;
  }

  async upload(key: string, buffer: Buffer): Promise<{ publicUrl?: string }> {
    const target = this.resolveSafePath(key);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, buffer);
    return {};
  }

  async getStream(key: string): Promise<NodeJS.ReadableStream> {
    const target = this.resolveSafePath(key);
    if (!fs.existsSync(target)) {
      throw new AppError('Stored file not found', 404, 'FILE_NOT_FOUND');
    }
    return fs.createReadStream(target);
  }

  async remove(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    if (fs.existsSync(target)) {
      await fs.promises.unlink(target);
    }
  }
}

class S3StorageAdapter implements StorageAdapter {
  provider = StorageProvider.S3;
  private client: S3Client;
  private bucket: string;

  constructor() {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new Error('S3 storage credentials are not fully configured');
    }
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  async upload(key: string, buffer: Buffer, mimeType: string): Promise<{ publicUrl?: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
      })
    );
    return {};
  }

  async getStream(key: string): Promise<NodeJS.ReadableStream> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) {
      throw new AppError('Stored object body is empty', 404, 'FILE_NOT_FOUND');
    }
    return res.Body as NodeJS.ReadableStream;
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

class CloudinaryStorageAdapter implements StorageAdapter {
  provider = StorageProvider.CLOUDINARY;

  constructor() {
    if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
      throw new Error('Cloudinary credentials are not fully configured');
    }
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  async upload(key: string, buffer: Buffer, _mimeType: string, isPrivate: boolean): Promise<{ publicUrl?: string }> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: key.replace(/\.[^/.]+$/, ''),
          resource_type: 'auto',
          type: isPrivate ? 'authenticated' : 'upload',
        },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error('Cloudinary upload failed'));
            return;
          }
          resolve({ publicUrl: isPrivate ? undefined : result.secure_url });
        }
      );
      stream.end(buffer);
    });
  }

  async getStream(key: string): Promise<NodeJS.ReadableStream> {
    const url = cloudinary.url(key, { secure: true, resource_type: 'auto', sign_url: true });
    const res = await fetch(url);
    if (!res.ok || !res.body) {
      throw new AppError('Failed to retrieve file from Cloudinary', 404, 'FILE_NOT_FOUND');
    }
    const { Readable } = await import('stream');
    return Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream);
  }

  async remove(key: string): Promise<void> {
    await cloudinary.uploader.destroy(key);
  }
}

function createAdapter(): StorageAdapter {
  if (env.STORAGE_DRIVER === 's3') return new S3StorageAdapter();
  if (env.STORAGE_DRIVER === 'cloudinary') return new CloudinaryStorageAdapter();
  return new LocalDiskAdapter();
}

export const storageAdapter: StorageAdapter = createAdapter();

/**
 * Optional external virus-scan webhook hook (e.g., ClamAV REST service).
 * Returns 'CLEAN', 'SKIPPED', or throws if infected.
 */
async function scanBufferForViruses(buffer: Buffer, filename: string): Promise<'CLEAN' | 'SKIPPED' | 'QUARANTINED'> {
  if (!env.VIRUS_SCAN_ENABLED || !env.VIRUS_SCAN_WEBHOOK_URL) {
    return 'SKIPPED';
  }
  try {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)]), filename);
    const res = await fetch(env.VIRUS_SCAN_WEBHOOK_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      logger.warn('Virus scan webhook non-OK response', { status: res.status, filename });
      return 'SKIPPED';
    }
    const data = (await res.json()) as { clean?: boolean; infected?: boolean };
    if (data.infected || data.clean === false) {
      throw new AppError('File failed malware scan and was rejected.', 400, 'MALWARE_DETECTED');
    }
    return 'CLEAN';
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.warn('Virus scan webhook unreachable', { error: err instanceof Error ? err.message : String(err) });
    return 'SKIPPED';
  }
}

export async function saveUploadedFile(params: {
  file: Express.Multer.File;
  uploaderId: string;
  folder: 'verification' | 'assignments' | 'submissions' | 'classroom' | 'videos';
  isPrivate: boolean;
}) {
  const { file, uploaderId, folder, isPrivate } = params;
  const safeName = sanitizeFilename(file.originalname);

  if (!verifyMagicBytes(file.buffer, file.mimetype)) {
    throw new AppError('File contents do not match declared file type.', 400, 'MAGIC_BYTE_MISMATCH');
  }

  const scanStatus = await scanBufferForViruses(file.buffer, safeName);
  const storageKey = `${folder}/${crypto.randomUUID()}_${safeName}`;
  const uploaded = await storageAdapter.upload(storageKey, file.buffer, file.mimetype, isPrivate);

  return prisma.fileAsset.create({
    data: {
      uploaderId,
      originalName: safeName,
      storageKey,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      provider: storageAdapter.provider,
      publicUrl: uploaded.publicUrl ?? null,
      isPrivate,
      scanStatus,
    },
  });
}

export async function deleteStoredFile(fileAssetId: string): Promise<void> {
  const asset = await prisma.fileAsset.findUnique({ where: { id: fileAssetId } });
  if (!asset) return;
  try {
    await storageAdapter.remove(asset.storageKey);
  } catch (err) {
    logger.warn('Failed to delete physical file asset', { fileAssetId, error: String(err) });
  }
  await prisma.fileAsset.delete({ where: { id: fileAssetId } });
}
