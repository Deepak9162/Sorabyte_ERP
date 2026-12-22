const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyStudentLedgerState } = require('../services/feePaymentV2Service');

test('no V2 identity and no legacy ledger is UNREGISTERED, not MIXED_OR_INVALID', () => {
  assert.deepEqual(classifyStudentLedgerState({ hasV2Identity: false, hasLegacyLedger: false, legacyState: 'LEGACY_RUPEES' }), {
    ledgerVersion: 'UNREGISTERED', reason: 'NO_LEDGER_FOR_STUDENT_SESSION',
  });
});

test('a valid legacy ledger remains LEGACY_RUPEES without requiring a V2 identity', () => {
  assert.deepEqual(classifyStudentLedgerState({ hasV2Identity: false, hasLegacyLedger: true, legacyState: 'LEGACY_RUPEES' }), {
    ledgerVersion: 'LEGACY_RUPEES', reason: 'LEGACY_ONLY',
  });
});

test('an invalid legacy ledger remains blocked as MIXED_OR_INVALID', () => {
  assert.deepEqual(classifyStudentLedgerState({ hasV2Identity: false, hasLegacyLedger: true, legacyState: 'MIXED_OR_INVALID', legacyReason: 'LEGACY_RUPEE_FIELDS_PRESENT' }), {
    ledgerVersion: 'MIXED_OR_INVALID', reason: 'LEGACY_RUPEE_FIELDS_PRESENT',
  });
});

test('simultaneous V2 identity and legacy ledger are MIXED_OR_INVALID', () => {
  assert.deepEqual(classifyStudentLedgerState({ hasV2Identity: true, hasLegacyLedger: true, legacyState: 'LEGACY_RUPEES' }), {
    ledgerVersion: 'MIXED_OR_INVALID', reason: 'BOTH_LEDGER_VERSIONS_PRESENT',
  });
});

test('V2 identity without legacy ledger proceeds to V2 structural validation', () => {
  assert.deepEqual(classifyStudentLedgerState({ hasV2Identity: true, hasLegacyLedger: false, legacyState: 'LEGACY_RUPEES' }), {
    ledgerVersion: 'V2_PAISE', reason: 'VERIFIED_V2_ONLY',
  });
});
