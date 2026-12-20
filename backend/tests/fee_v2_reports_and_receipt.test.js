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

test('V2 receipt presentation converts integer paise without floating-point calculations', () => {
  assert.equal(rupees(0), 'Rs. 0.00');
  assert.equal(rupees(123456), 'Rs. 1,234.56');
  assert.throws(() => rupees(1.5), /invalid paise/i);
  assert.throws(() => rupees(-1), /invalid paise/i);
});
