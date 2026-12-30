import path from 'path';

/**
 * Strips dangerous HTML/control characters from plain-text inputs.
 * Note: React escapes rendered output automatically; this provides defense-in-depth.
 */
export function sanitizePlainText(input: string, maxLength = 2000): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates that a URL uses an explicit safe scheme (http/https) or is a relative internal path.
 * Blocks javascript:, data:, vbscript:, etc.
 */
export function isSafeUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Prevents path traversal and strips unsafe characters from uploaded filenames.
 */
export function sanitizeFilename(original: string): string {
  const base = path.basename(original || 'file');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.');
  return cleaned.slice(0, 120) || 'file';
}

/**
 * Neutralizes spreadsheet formula injection (CSV CWE-1236).
 */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
