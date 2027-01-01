/**
 * File Magic-Byte Validator
 *
 * Verifies the actual binary file header against expected extensions and MIME types
 * to reject renamed scripts, HTML, executables, or spoofed uploads.
 */

const fs = require('fs');
const path = require('path');

const SIGNATURES = {
  '.jpg': {
    mimes: new Set(['image/jpeg', 'image/jpg']),
    check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  '.jpeg': {
    mimes: new Set(['image/jpeg', 'image/jpg']),
    check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  '.png': {
    mimes: new Set(['image/png']),
    check: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  '.webp': {
    mimes: new Set(['image/webp']),
    check: (buf) =>
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP',
  },
  '.pdf': {
    mimes: new Set(['application/pdf']),
    check: (buf) => buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-',
  },
  '.doc': {
    mimes: new Set(['application/msword', 'application/octet-stream']),
    check: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1,
  },
  '.docx': {
    mimes: new Set([
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream',
      'application/zip',
    ]),
    check: (buf) =>
      buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07),
  },
};

const validateBufferSignature = (buffer, originalName, mimeType = '') => {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  const rule = SIGNATURES[ext];
  if (!rule) {
    return { valid: false, reason: `Unsupported file extension: ${ext || 'none'}` };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, reason: 'Empty or unreadable file' };
  }
  const normalizedMime = String(mimeType || '').toLowerCase().trim();
  if (normalizedMime && !rule.mimes.has(normalizedMime)) {
    return { valid: false, reason: 'File MIME type does not match extension' };
  }
  if (!rule.check(buffer)) {
    return { valid: false, reason: 'File content does not match declared file format' };
  }
  return { valid: true, ext };
};

const readHeaderBytes = async (filePath, length = 16) => {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

const validateDiskFile = async (file) => {
  if (!file || !file.path) return { valid: false, reason: 'Missing uploaded file' };
  try {
    const header = await readHeaderBytes(file.path, 16);
    return validateBufferSignature(header, file.originalname || file.filename, file.mimetype);
  } catch {
    return { valid: false, reason: 'Failed to inspect uploaded file' };
  }
};

const validateMemoryFile = (file) => {
  if (!file || !file.buffer) return { valid: false, reason: 'Missing uploaded file buffer' };
  return validateBufferSignature(file.buffer.subarray(0, 16), file.originalname, file.mimetype);
};

module.exports = {
  validateBufferSignature,
  validateDiskFile,
  validateMemoryFile,
};
