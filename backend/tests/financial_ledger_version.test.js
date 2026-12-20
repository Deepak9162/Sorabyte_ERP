const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyFeeLedger, hasLegacyFinancialData } = require('../services/financialLedgerVersion');
const FeeLedger = require('../models/FeeLedger');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const FeeTransaction = require('../models/FeeTransaction');
const reliefService = require('../services/feeReliefV2Service');
const paymentService = require('../services/feePaymentV2Service');
const financialSetupService = require('../services/financialSetupService');

const validV2 = () => ({
  studentId: '64a000000000000000000002',
  academicSession: '64a000000000000000000003',
  financialSchemaVersion: 2,
  amountUnit: 'PAISE',
  monthlyFees: [],
  customFees: [],
  totalFee: 0,
  totalPaid: 0,
  pendingAmount: 0,
  feeItems: [{
    itemKey: 'head-1:April-2026',
    feeHead: '64a000000000000000000001',
    billingMonth: 'April-2026',
    amountPaise: 10000,
    discountPaise: 1000,
    waivedAmountPaise: 1000,
    paidAmountPaise: 2000,
    outstandingAmountPaise: 6000,
  }],
  totalFeePaise: 10000,
  totalDiscountPaise: 1000,
  totalWaivedPaise: 1000,
  totalPaidPaise: 2000,
  outstandingPaise: 6000,
});

test('legacy rupee ledger with missing version/unit remains LEGACY_RUPEES', () => {
  const ledger = { monthlyFees: [{ month: 'April', amount: 500, paidAmount: 0 }], totalFee: 500, totalPaid: 0, pendingAmount: 500 };
  assert.deepEqual(classifyFeeLedger(ledger), { version: 'LEGACY_RUPEES', reason: 'LEGACY_ONLY' });
  assert.equal(hasLegacyFinancialData(ledger), true);
});

test('empty legacy ledger is not inferred as V2 merely because feeItems exists empty', () => {
  const ledger = { financialSchemaVersion: 1, amountUnit: 'LEGACY_RUPEES', feeItems: [], totalFee: 0, totalPaid: 0, pendingAmount: 0 };
  assert.equal(classifyFeeLedger(ledger).version, 'LEGACY_RUPEES');
});

test('fully reconciled paise-only ledger is classified V2_PAISE', () => {
  assert.deepEqual(classifyFeeLedger(validV2()), { version: 'V2_PAISE', reason: 'VERIFIED_V2_ONLY' });
});

test('V2 ledger without academic session identity is MIXED_OR_INVALID', () => {
  const ledger = validV2();
  delete ledger.academicSession;
  assert.equal(classifyFeeLedger(ledger).reason, 'V2_SESSION_OR_STUDENT_REFERENCE_MISSING');
});

test('V2 marker with non-empty legacy monthly array is MIXED_OR_INVALID', () => {
  const ledger = validV2();
  ledger.monthlyFees = [{ month: 'April', amount: 500, paidAmount: 0 }];
  assert.deepEqual(classifyFeeLedger(ledger), { version: 'MIXED_OR_INVALID', reason: 'LEGACY_RUPEE_FIELDS_PRESENT' });
});

test('V2 marker with legacy rupee totals is MIXED_OR_INVALID', () => {
  const ledger = validV2();
  ledger.totalFee = 500;
  assert.equal(classifyFeeLedger(ledger).reason, 'LEGACY_RUPEE_FIELDS_PRESENT');
});

test('feeItems alone never establishes V2 version', () => {
  const ledger = { feeItems: [{ itemKey: 'x' }] };
  assert.equal(classifyFeeLedger(ledger).version, 'MIXED_OR_INVALID');
});

test('mismatched schema version and amount unit is rejected', () => {
  const ledger = validV2();
  ledger.amountUnit = 'LEGACY_RUPEES';
  assert.equal(classifyFeeLedger(ledger).reason, 'INCOMPLETE_V2_VERSION_MARKERS');
});

test('invalid paise item balance is rejected', () => {
  const ledger = validV2();
  ledger.feeItems[0].outstandingAmountPaise = 1;
  assert.equal(classifyFeeLedger(ledger).reason, 'FEE_ITEM_BALANCE_MISMATCH');
});

test('missing or incorrect paise ledger totals are rejected', () => {
  const ledger = validV2();
  ledger.totalPaidPaise = 1;
  assert.equal(classifyFeeLedger(ledger).reason, 'LEDGER_PAISE_TOTAL_MISMATCH:totalPaidPaise');
});

test('negative and floating point paise values are rejected', () => {
  const ledger = validV2();
  ledger.feeItems[0].paidAmountPaise = 20.5;
  assert.equal(classifyFeeLedger(ledger).reason, 'INVALID_FEE_ITEM_PAISE_VALUE');
});

test('duplicate item keys are rejected', () => {
  const ledger = validV2();
  ledger.feeItems.push({ ...ledger.feeItems[0] });
  ledger.totalFeePaise = 20000;
  assert.equal(classifyFeeLedger(ledger).reason, 'INVALID_FEE_ITEM_IDENTITY');
});
   97

test('FeeLedger model refuses to save a V2 ledger containing legacy rupee arrays', async () => {
  const ledger = new FeeLedger({
    studentId: '64a000000000000000000002',
    academicYear: '2026-2027',
    academicSession: '64a000000000000000000003',
    financialSchemaVersion: 2,
    amountUnit: 'PAISE',
    monthlyFees: [{ month: 'April', amount: 500, paidAmount: 0 }],
    feeItems: [],
    totalFeePaise: 0, totalPaidPaise: 0, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 0,
  });
  await assert.rejects(ledger.validate(), (error) => Boolean(error.errors?.financialSchemaVersion));
});

test('FeeTransaction model refuses legacy rupee amounts on a V2 paise transaction', async () => {
  const transaction = new FeeTransaction({
    student: '64a000000000000000000002', financialSchemaVersion: 2, amountUnit: 'PAISE', amountPaise: 10000,
    amount: 100, type: 'V2_FEE_COLLECTION', status: 'Paid', dueDate: new Date(), month: 'April', academicYear: '2026-2027',
    idempotencyKey: 'V2-TEST-KEY-001', requestFingerprint: 'a'.repeat(64),
  });
  await assert.rejects(transaction.validate(), (error) => Boolean(error.errors?.amount));
});

test('idempotency indexes exclude null/missing legacy keys using a partial string filter', () => {
  const waiverIndex = FeeWaiver.schema.indexes().find(([, options]) => options.name === 'uq_fee_waiver_request_idempotency');
  const settlementIndex = FeeSettlement.schema.indexes().find(([, options]) => options.name === 'uq_fee_settlement_request_idempotency');
  assert.equal(waiverIndex[1].unique, true);
  assert.deepEqual(waiverIndex[1].partialFilterExpression, { requestIdempotencyKey: { $type: 'string', $gt: '' } });
  assert.equal(settlementIndex[1].unique, true);
  assert.deepEqual(settlementIndex[1].partialFilterExpression, { requestIdempotencyKey: { $type: 'string', $gt: '' } });
});

test('pending and draft waiver scopes have database uniqueness protection', () => {
  const names = FeeWaiver.schema.indexes().map(([, options]) => options.name);
  assert.ok(names.includes('uq_fee_waiver_pending_scope'));
  assert.ok(names.includes('uq_fee_waiver_draft_scope'));
});

test('relief status is fail-closed while its explicit feature flag is disabled', async () => {
  const previous = process.env.FEE_V2_RELIEF_WRITES_ENABLED;
  delete process.env.FEE_V2_RELIEF_WRITES_ENABLED;
  try {
    const status = await reliefService.getReliefStatus();
    assert.equal(status.featureFlagEnabled, false);
    assert.equal(status.canWrite, false);
    assert.match(status.reason, /FEE_V2_RELIEF_WRITES_ENABLED is disabled/);
  } finally {
    if (previous == null) delete process.env.FEE_V2_RELIEF_WRITES_ENABLED;
    else process.env.FEE_V2_RELIEF_WRITES_ENABLED = previous;
  }
});

test('V2 ledger generation is blocked while its explicit financial-write flag is disabled', async () => {
  const previous = process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  try {
    await assert.rejects(financialSetupService.generateLedger({}, {}), /FEE_V2_FINANCIAL_WRITES_ENABLED/);
  } finally {
    if (previous == null) delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
    else process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = previous;
  }
});

test('payment collection remains disabled unless its existing feature flag is explicitly enabled', async () => {
  const previous = process.env.FEE_V2_PAYMENTS_ENABLED;
  delete process.env.FEE_V2_PAYMENTS_ENABLED;
  try {
    const status = await paymentService.getPaymentStatus();
    assert.equal(status.featureFlagEnabled, false);
    assert.equal(status.canAcceptPayments, false);
  } finally {
    if (previous == null) delete process.env.FEE_V2_PAYMENTS_ENABLED;
    else process.env.FEE_V2_PAYMENTS_ENABLED = previous;
  }
});
