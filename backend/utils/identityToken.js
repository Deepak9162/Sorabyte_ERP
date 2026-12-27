/**
 * Secure Identity Verification Token Utility
 *
 * Reusable CSPRNG token generation, format validation, and HMAC-SHA256 hashing
 * for Teacher and Student ID cards.
 *
 * Security invariants:
 * - Uses Node.js crypto.randomBytes(32) (256 bits of entropy), URL-safe base64url encoded.
 * - Uses dedicated ID_VERIFY_HMAC_SECRET (must be separate from JWT_SECRET).
 * - Never uses Math.random(), never logs raw tokens, never stores raw tokens.
 */

const crypto = require('crypto');

const TOKEN_BYTE_LENGTH = 32; // 256-bit entropy
const EXPECTED_TOKEN_LENGTH = 43; // base64url encoding of 32 bytes without padding
const TOKEN_FORMAT_REGEX = /^[A-Za-z0-9_-]{43}$/;
const MIN_SECRET_LENGTH = 32;
const HEX_DIGEST_REGEX = /^[a-f0-9]{64}$/;

/**
 * Validate and return the dedicated HMAC secret from options or environment.
 * Fails loudly when missing, too weak, or reused from JWT_SECRET.
 *
 * @param {string} [secretOverride]
 * @returns {string}
 */
function getHmacSecret(secretOverride) {
  const secret = secretOverride !== undefined ? secretOverride : process.env.ID_VERIFY_HMAC_SECRET;

  if (typeof secret !== 'string' || secret.trim().length === 0) {
    const err = new Error('ID_VERIFY_HMAC_SECRET is not configured');
    err.code = 'MISSING_HMAC_SECRET';
    throw err;
  }

  const trimmed = secret.trim();

  if (trimmed.length < MIN_SECRET_LENGTH) {
    const err = new Error(`ID_VERIFY_HMAC_SECRET must be at least ${MIN_SECRET_LENGTH} characters long`);
    err.code = 'WEAK_HMAC_SECRET';
    throw err;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('your_') ||
    lower.includes('change_me') ||
    lower.includes('placeholder') ||
    lower === 'secret'
  ) {
    const err = new Error('ID_VERIFY_HMAC_SECRET must not use a placeholder value');
    err.code = 'WEAK_HMAC_SECRET';
    throw err;
  }

  if (process.env.JWT_SECRET && trimmed === process.env.JWT_SECRET.trim()) {
    const err = new Error('ID_VERIFY_HMAC_SECRET must be separate from JWT_SECRET');
    err.code = 'SECRET_REUSE_FORBIDDEN';
    throw err;
  }

  return trimmed;
}

/**
 * Generate a cryptographically secure, URL-safe 256-bit opaque token.
 *
 * @returns {string} 43-character base64url token
 */
function generateIdentityToken() {
  return crypto.randomBytes(TOKEN_BYTE_LENGTH).toString('base64url');
}

/**
 * Validate that a candidate token matches the exact expected URL-safe 256-bit format.
 *
 * @param {unknown} token
 * @returns {boolean}
 */
function isValidTokenFormat(token) {
  return typeof token === 'string' && TOKEN_FORMAT_REGEX.test(token);
}

/**
 * Hash a raw verification token using HMAC-SHA256.
 * Output is deterministic for the same (token, secret) pair.
 *
 * @param {string} rawToken
 * @param {string} [secretOverride]
 * @returns {string} 64-character lowercase hex digest
 */
function hashIdentityToken(rawToken, secretOverride) {
  if (!isValidTokenFormat(rawToken)) {
    const err = new Error('Invalid identity verification token format');
    err.code = 'INVALID_TOKEN_FORMAT';
    throw err;
  }

  const secret = getHmacSecret(secretOverride);
  return crypto.createHmac('sha256', secret).update(rawToken, 'utf8').digest('hex');
}

/**
 * Constant-time comparison between two 64-char hex HMAC digests.
 *
 * @param {string} digestA
 * @param {string} digestB
 * @returns {boolean}
 */
function safeCompareHashes(digestA, digestB) {
  if (
    typeof digestA !== 'string' ||
    typeof digestB !== 'string' ||
    !HEX_DIGEST_REGEX.test(digestA) ||
    !HEX_DIGEST_REGEX.test(digestB)
  ) {
    return false;
  }

  const bufA = Buffer.from(digestA, 'hex');
  const bufB = Buffer.from(digestB, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Produce a non-reversible short prefix of a token hash for safe audit logging.
 *
 * @param {string} tokenHash
 * @param {number} [length=12]
 * @returns {string}
 */
function getTokenHashPrefix(tokenHash, length = 12) {
  if (typeof tokenHash !== 'string' || !HEX_DIGEST_REGEX.test(tokenHash)) {
    return '';
  }
  const safeLen = Math.max(4, Math.min(16, Number(length) || 12));
  return tokenHash.slice(0, safeLen);
}

/**
 * Redact verification token segments from URLs before logging.
 * Example: /api/public/verify/staff/AbCd... -> /api/public/verify/staff/[REDACTED]
 *
 * @param {string} url
 * @returns {string}
 */
function redactVerificationUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  return url.replace(
    /(\/(?:public\/)?verify\/(?:staff|student)\/)([A-Za-z0-9_-]{8,})/gi,
    '$1[REDACTED]'
  );
}

/**
 * Derive a 32-byte AES-256-GCM key for encrypted-at-rest QR recall.
 * Prefers dedicated ID_VERIFY_ENC_KEY when configured; otherwise derives an
 * independent subkey from ID_VERIFY_HMAC_SECRET via domain-separated SHA-256.
 */
function getEncryptionKey() {
  const dedicated = process.env.ID_VERIFY_ENC_KEY;
  if (typeof dedicated === 'string' && dedicated.trim().length >= MIN_SECRET_LENGTH) {
    return crypto.createHash('sha256').update(dedicated.trim(), 'utf8').digest();
  }
  const hmacSecret = getHmacSecret();
  return crypto.createHash('sha256').update(`${hmacSecret}:lfes-id-qr-enc-v1`, 'utf8').digest();
}

/**
 * Encrypt a raw verification token using AES-256-GCM for admin/owner QR recall.
 * Format: ivHex:authTagHex:cipherHex
 */
function encryptIdentityToken(rawToken) {
  if (!isValidTokenFormat(rawToken)) {
    const err = new Error('Invalid identity verification token format');
    err.code = 'INVALID_TOKEN_FORMAT';
    throw err;
  }
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt an AES-256-GCM encrypted token envelope in memory.
 * Returns empty string if missing or invalid.
 */
function decryptIdentityToken(envelope) {
  if (typeof envelope !== 'string' || !envelope) return '';
  const parts = envelope.split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    return isValidTokenFormat(decrypted) ? decrypted : '';
  } catch {
    return '';
  }
}

module.exports = {
  TOKEN_BYTE_LENGTH,
  EXPECTED_TOKEN_LENGTH,
  MIN_SECRET_LENGTH,
  getHmacSecret,
  generateIdentityToken,
  isValidTokenFormat,
  hashIdentityToken,
  safeCompareHashes,
  getTokenHashPrefix,
  redactVerificationUrl,
  encryptIdentityToken,
  decryptIdentityToken,
};
