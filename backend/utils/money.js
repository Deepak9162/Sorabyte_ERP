/**
 * Exact money helpers for the financial v2 schema.
 * Authoritative v2 values are integer paise. Legacy rupee fields are not converted here.
 */
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

const assertPaise = (value, fieldName = 'amountPaise') => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${fieldName} must be a non-negative safe integer in paise`);
  }
  return value;
};

const rupeesToPaise = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TypeError('Rupee amount must be a decimal string or number');
  }
  const input = String(value).trim();
  const match = input.match(/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/);
  if (!match) throw new TypeError('Rupee amount must have at most two decimal places and cannot be negative');
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || '').padEnd(2, '0') || '0');
  const paise = whole * 100n + fraction;
  if (paise > BigInt(MAX_SAFE)) throw new RangeError('Rupee amount exceeds safe integer paise range');
  return Number(paise);
};

const paiseToRupees = (value) => {
  assertPaise(value);
  const whole = Math.floor(value / 100);
  const fraction = String(value % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
};

const addPaise = (...values) => values.reduce((total, value) => {
  assertPaise(value);
  const next = total + value;
  if (!Number.isSafeInteger(next)) throw new RangeError('Paise total exceeds safe integer range');
  return next;
}, 0);

module.exports = { assertPaise, rupeesToPaise, paiseToRupees, addPaise };
