const test = require('node:test');
const assert = require('node:assert/strict');
const { assertPaise, rupeesToPaise, paiseToRupees, percentageOfPaise, addPaise } = require('../utils/money');
const { parseFilters, indiaDayBoundary, indiaMonthKey } = require('../services/feeReportsV2Service');

test('V2 money conversion preserves exact paise at the safe integer boundary', () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  const formatted = paiseToRupees(maximum);
  const [whole, fraction] = formatted.split('.');
  assert.equal(BigInt(whole) * 100n + BigInt(fraction), BigInt(maximum));
  assert.equal(rupeesToPaise('90071992547409.91'), maximum);
  assert.throws(() => rupeesToPaise('1.005'), /at most two decimal places/);
  assert.throws(() => assertPaise('100'), /safe integer/);
});

test('percentage calculations use exact integer arithmetic and Math.round-compatible half-up rounding', () => {
  assert.equal(percentageOfPaise(1, 50), 1);
  assert.equal(percentageOfPaise(1, 49), 0);
  assert.equal(percentageOfPaise(3, '50'), 2);
  assert.equal(percentageOfPaise(10001, '25'), 2500);
  assert.equal(percentageOfPaise(10001, '12.5'), 1250);
  assert.equal(percentageOfPaise(9007199254740000, '12.5'), 1125899906842500);
  assert.equal(percentageOfPaise(12345, '1e1'), 1235);
  assert.throws(() => percentageOfPaise(10000, '100.01'), /between 0 and 100/);
  assert.throws(() => percentageOfPaise(10000, '-1'), /finite decimal/);
});

test('paise addition rejects unsafe totals instead of rounding', () => {
  assert.equal(addPaise(100, 200, 300), 600);
  assert.throws(() => addPaise(Number.MAX_SAFE_INTEGER, 1), /safe integer range/);
});

test('V2 report date filters use explicit India day boundaries regardless of server timezone', () => {
  const { from, to } = parseFilters({ from: '2026-12-31', to: '2026-12-31' }, { instituteKey: 'test' });
  assert.equal(from.toISOString(), '2026-12-30T18:30:00.000Z');
  assert.equal(to.toISOString(), '2026-12-31T18:29:59.999Z');
  assert.equal(indiaDayBoundary('2026-12-31T18:45:00.000Z').toISOString(), '2026-12-31T18:30:00.000Z');
  assert.throws(() => parseFilters({ from: '2026-02-30' }), /Invalid report date/);
});

test('monthly V2 reports group timestamps by India calendar month, not UTC month', () => {
  assert.equal(indiaMonthKey('2026-12-31T18:29:59.999Z'), '2026-12');
  assert.equal(indiaMonthKey('2026-12-31T18:30:00.000Z'), '2027-01');
  assert.equal(indiaMonthKey('2027-03-31T18:30:00.000Z'), '2027-04');
  assert.throws(() => indiaMonthKey('not-a-date'), /Invalid report date/);
});
