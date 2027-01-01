/**
 * Central password policy for school staff accounts.
 *
 * bcrypt only considers the first 72 UTF-8 bytes. Reject longer inputs rather
 * than silently hashing a truncated password.
 */

const MIN_PASSWORD_LENGTH = 12;
const MIN_STUDENT_PASSWORD_LENGTH = 5;
const MAX_PASSWORD_BYTES = 72;

const COMMON_PASSWORDS = new Set([
  'password',
  'password123',
  'password1234',
  '123456789012',
  'qwerty123456',
  'admin123456',
  'welcome12345',
  '12345',
  'abc12',
  'admin',
]);

const validatePassword = (password) => {
  if (typeof password !== 'string') {
    return 'Password must be a valid string.';
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }

  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return 'Password is too long. Use at most 72 UTF-8 bytes.';
  }

  if (COMMON_PASSWORDS.has(password.trim().toLowerCase())) {
    return 'Choose a less common password.';
  }

  return null;
};

/**
 * Student-only password policy (Admin & Teacher remain strictly at MIN_PASSWORD_LENGTH = 12).
 * Allows concise 5-6 char admin-generated random passwords (letters + digit + special char).
 */
const validateStudentPassword = (password) => {
  if (typeof password !== 'string') {
    return 'Password must be a valid string.';
  }

  if (password.length < MIN_STUDENT_PASSWORD_LENGTH) {
    return `Student password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters long.`;
  }

  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return 'Password is too long. Use at most 72 UTF-8 bytes.';
  }

  if (COMMON_PASSWORDS.has(password.trim().toLowerCase())) {
    return 'Choose a less common password.';
  }

  return null;
};

module.exports = {
  MIN_PASSWORD_LENGTH,
  MIN_STUDENT_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  validatePassword,
  validateStudentPassword,
};
