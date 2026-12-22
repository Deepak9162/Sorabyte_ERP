const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const reports = require('../services/feeReportsV2Service');
const { rupees } = require('../services/feeReceiptV2PdfService');

test('V2 report filters validate ObjectIds and date ranges', () => {
  assert.throws(() => reports.parseFilters({ academicSessionId: 'invalid' }, { instituteKey: 'test' }), /Invalid academicSessionId/);
  assert.throws(() => reports.parseFilters({ studentId: 'invalid' }, { instituteKey: 'test' }), /Invalid studentId/);
  assert.throws(() => reports.parseFilters({ from: 'not-a-date' }, { instituteKey: 'test' }), /Invalid report date/);
  assert.throws(() => reports.parseFilters({ from: '2026-12-20', to: '2026-01-01' }, { instituteKey: 'test' }), /must not be after/);
});

test('V2 report filters scope to the authenticated institute and optional session/student', () => {
  const sessionId = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();
  const parsed = reports.parseFilters({ academicSessionId: String(sessionId), studentId: String(studentId), className: 'LKG' }, { instituteKey: 'tenant-test' });
  assert.equal(parsed.filter.instituteKey, 'tenant-test');
  assert.equal(String(parsed.filter.academicSession), String(sessionId));
  assert.equal(String(parsed.filter.student), String(studentId));
  assert.equal(parsed.filter.className, 'LKG');
});

test('V2 dashboard counts only registered ledger identities and separates due from clear students', () => {
  const firstStudent = new mongoose.Types.ObjectId();
  const secondStudent = new mongoose.Types.ObjectId();
  const firstLedger = new mongoose.Types.ObjectId();
  const secondLedger = new mongoose.Types.ObjectId();
  const summary = reports.summarizeDashboardRows([
    { student: firstStudent, ledgerDocumentId: firstLedger },
    { student: secondStudent, ledgerDocumentId: secondLedger },
  ], [
    { _id: firstLedger, outstandingPaise: 12550 },
    { _id: secondLedger, outstandingPaise: 0 },
  ]);
  assert.deepEqual(summary, {
    studentCount: 2, withBackDueCount: 1, noBackDueCount: 1, outstandingPaise: 12550,
  });
});

test('V2 dashboard refuses duplicate identities, missing ledgers and unsafe balances', () => {
  const student = new mongoose.Types.ObjectId();
  const ledger = new mongoose.Types.ObjectId();
  assert.throws(() => reports.summarizeDashboardRows([
    { student, ledgerDocumentId: ledger }, { student, ledgerDocumentId: ledger },
  ], [{ _id: ledger, outstandingPaise: 0 }]), /Duplicate V2 ledger identity/);
  assert.throws(() => reports.summarizeDashboardRows([
    { student, ledgerDocumentId: ledger },
  ], []), /references a missing ledger/);
  assert.throws(() => reports.summarizeDashboardRows([
    { student, ledgerDocumentId: ledger },
  ], [{ _id: ledger, outstandingPaise: 1.5 }]), /Invalid outstanding paise/);
});

test('V2 receipt presentation converts integer paise without floating-point calculations', () => {
  assert.equal(rupees(0), 'Rs. 0.00');
  assert.equal(rupees(123456), 'Rs. 1,234.56');
  assert.throws(() => rupees(1.5), /invalid paise/i);
  assert.throws(() => rupees(-1), /invalid paise/i);
});
