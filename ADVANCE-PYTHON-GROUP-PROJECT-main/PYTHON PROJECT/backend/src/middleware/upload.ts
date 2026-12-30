import multer from 'multer';
import path from 'path';
import { maxUploadBytes } from '../config/env';
import { AppError } from '../utils/errors';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.jpg', '.jpeg', '.png', '.webp',
  '.mp4', '.webm', '.doc', '.docx', '.ppt', '.pptx', '.txt',
]);

/**
 * Validates file magic bytes to defeat Content-Type / extension spoofing.
 */
export function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return mimeType === 'text/plain';
  const hex = buffer.subarray(0, 12).toString('hex').toLowerCase();

  switch (mimeType) {
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/jpeg':
      return hex.startsWith('ffd8ff');
    case 'image/png':
      return hex.startsWith('89504e470d0a1a0a');
    case 'image/webp':
      return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    case 'video/mp4':
      return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'video/webm':
      return hex.startsWith('1a45dfa3');
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return hex.startsWith('504b0304'); // ZIP container
    case 'application/msword':
    case 'application/vnd.ms-powerpoint':
      return hex.startsWith('d0cf11e0a1b11ae1'); // OLE2 compound document
    case 'text/plain':
      return !buffer.subarray(0, Math.min(512, buffer.length)).includes(0x00);
    default:
      return false;
  }
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxUploadBytes,
    files: 5,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
      cb(new AppError(`Unsupported file type: ${ext || file.mimetype}`, 400, 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

export const documentUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per verification document
    files: 3,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const docMimes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    const docExts = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
    if (!docMimes.has(file.mimetype) || !docExts.has(ext)) {
      cb(new AppError('Verification documents must be PDF, JPG, PNG, or WEBP.', 400, 'INVALID_DOCUMENT_TYPE'));
      return;
    }
    cb(null, true);
  },
});
