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
  const exact = BigInt(value);
  const whole = exact / 100n;
  const fraction = String(exact % 100n).padStart(2, '0');
  return `${whole}.${fraction}`;
};

// Match Math.round for non-negative percentages without performing money arithmetic
// in IEEE-754 floating point. Percentage inputs retain their decimal text precision.
const percentageOfPaise = (amountPaise, percentage) => {
  assertPaise(amountPaise, 'amountPaise');
  if (typeof percentage !== 'number' && typeof percentage !== 'string') {
    throw new TypeError('Percentage must be a finite decimal number between 0 and 100');
  }
  const input = String(percentage).trim();
  const match = input.match(/^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  if (!match) throw new TypeError('Percentage must be a finite decimal number between 0 and 100');
  const fraction = match[2] || '';
  const exponent = Number(match[3] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) {
    throw new RangeError('Percentage precision is outside the supported range');
  }
  let numerator = BigInt(match[1] + fraction);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    numerator *= 10n ** BigInt(-scale);
    scale = 0;
  }
  if (scale > 100) throw new RangeError('Percentage precision is outside the supported range');
  const denominator = 100n * (10n ** BigInt(scale));
  if (numerator > denominator) throw new RangeError('Percentage must be between 0 and 100');
  const product = BigInt(amountPaise) * numerator;
  let rounded = product / denominator;
  const remainder = product % denominator;
  if (remainder * 2n >= denominator) rounded += 1n;
  if (rounded > BigInt(MAX_SAFE)) throw new RangeError('Percentage result exceeds safe integer paise range');
  return Number(rounded);
};

const addPaise = (...values) => values.reduce((total, value) => {
  assertPaise(value);
  const next = total + value;
  if (!Number.isSafeInteger(next)) throw new RangeError('Paise total exceeds safe integer range');
  return next;
}, 0);

module.exports = { assertPaise, rupeesToPaise, paiseToRupees, percentageOfPaise, addPaise };
