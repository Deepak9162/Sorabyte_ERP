const test = require('node:test');
const assert = require('node:assert/strict');
const { getLegacyBackDueRows, getLegacyBackDueMonthNames, normalizeLegacyTuitionEntry } = require('../utils/legacyBackDue');

test('includes all outstanding tuition and transport from months before the selected month', () => {
  const rows = getLegacyBackDueRows([
    { month: 'June', amount: 200, paidAmount: 200, transportAmount: 400, transportPaidAmount: 400 },
    { month: 'July', amount: 200, paidAmount: 100, transportAmount: 400, transportPaidAmount: 400 },
    { month: 'August', amount: 200, paidAmount: 0, transportAmount: 400, transportPaidAmount: 0 },
  ], ['August']);
  assert.deepEqual(rows, [{ month: 'July', kind: 'TUITION', amount: 100 }]);
  assert.deepEqual(getLegacyBackDueMonthNames([
    { month: 'July', amount: 200, paidAmount: 100, transportAmount: 400, transportPaidAmount: 400 },
  ], ['August']), ['July']);
});

test('includes unpaid tuition and transport arrears across multiple earlier months in academic order', () => {
  const rows = getLegacyBackDueRows([
    { month: 'July', amount: 200, paidAmount: 150, transportAmount: 400, transportPaidAmount: 400 },
    { month: 'May', amount: 200, paidAmount: 0, transportAmount: 0, transportPaidAmount: 0 },
  ], ['August']);
  assert.deepEqual(rows, [
    { month: 'May', kind: 'TUITION', amount: 200 },
    { month: 'July', kind: 'TUITION', amount: 50 },
  ]);
});

test('does not include months on or after the earliest selected month', () => {
  const rows = getLegacyBackDueRows([
    { month: 'July', amount: 200, paidAmount: 100 },
    { month: 'August', amount: 200, paidAmount: 0 },
  ], ['July', 'August']);
  assert.deepEqual(rows, []);
});

test('excludes exempted components and does not produce negative balances', () => {
  const rows = getLegacyBackDueRows([
    { month: 'July', amount: 200, paidAmount: 250, status: 'PAID', transportAmount: 400, transportPaidAmount: 0, transportStatus: 'EXEMPTED' },
  ], ['August']);
  assert.deepEqual(rows, []);
});

test('returns no arrears when no month is selected or month names are invalid', () => {
  const data = [{ month: 'July', amount: 200, paidAmount: 0 }];
  assert.deepEqual(getLegacyBackDueRows(data, []), []);
  assert.deepEqual(getLegacyBackDueRows(data, ['Invalid']), []);
});
test('calculates the 6000 rupee prior-month arrears separately from the selected month', () => {
  const ledger = [
    { month: 'May', amount: 2000, paidAmount: 0, status: 'UNPAID' },
    { month: 'June', amount: 2000, paidAmount: 0, status: 'UNPAID' },
    { month: 'July', amount: 2000, paidAmount: 0, status: 'UNPAID' },
    { month: 'August', amount: 2400, paidAmount: 0, status: 'UNPAID' },
  ];
  const backDue = getLegacyBackDueRows(ledger, ['August'], false);
  assert.deepEqual(backDue, [
    { month: 'May', kind: 'TUITION', amount: 2000 },
    { month: 'June', kind: 'TUITION', amount: 2000 },
    { month: 'July', kind: 'TUITION', amount: 2000 },
  ]);
  assert.equal(backDue.reduce((sum, row) => sum + row.amount, 0), 6000);
  assert.equal(backDue.some((row) => row.month === 'August'), false);
});

test('normalizes stale PAID tuition rows with an outstanding balance to PARTIAL without erasing the due amount', () => {
  const entry = { month: 'October', amount: 2200, paidAmount: 2000, status: 'PAID' };
  const normalized = normalizeLegacyTuitionEntry(entry, 2200);
  assert.deepEqual(normalized, { amount: 2200, status: 'PARTIAL', modified: true });
  entry.amount = normalized.amount;
  entry.status = normalized.status;

  const backDue = getLegacyBackDueRows([entry], ['November'], false);
  assert.deepEqual(backDue, [{ month: 'October', kind: 'TUITION', amount: 200 }]);
  assert.equal(entry.amount, 2200);
  assert.equal(entry.paidAmount, 2000);
});