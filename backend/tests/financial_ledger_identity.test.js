const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const PaymentAllocation = require('../models/PaymentAllocation');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const FeeAuditLog = require('../models/FeeAuditLog');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentReversal = require('../models/PaymentReversal');
const identityService = require('../services/financialLedgerIdentityService');

const oid = () => new mongoose.Types.ObjectId();

test('FinancialLedgerIdentity requires explicit version and matching storage model', async () => {
  const identity = new FinancialLedgerIdentity({
    instituteKey: 'default', student: oid(), academicSession: oid(),
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: oid(),
    identityKey: 'default:student:session:V2_PAISE',
  });
  await identity.validate();
  const invalid = new FinancialLedgerIdentity({
    instituteKey: 'default', student: oid(), academicSession: oid(),
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedger', ledgerDocumentId: oid(),
    identityKey: 'invalid',
  });
  await assert.rejects(invalid.validate());
  await assert.rejects(new FinancialLedgerIdentity({
    instituteKey: 'default', student: oid(), academicSession: oid(),
    ledgerModel: 'FeeLedgerV2', ledgerDocumentId: oid(), identityKey: 'missing-version',
  }).validate());
});

test('FinancialLedgerIdentity prevents duplicate version and active primary authority at schema index level', () => {
  const indexes = FinancialLedgerIdentity.schema.indexes();
  assert.ok(indexes.some(([key, options]) => key.instituteKey === 1 && key.student === 1 && key.academicSession === 1 && key.ledgerVersion === 1 && options.unique));
  assert.ok(indexes.some(([key, options]) => key.instituteKey === 1 && key.student === 1 && key.academicSession === 1 && options.unique && options.partialFilterExpression?.billingAuthority === 'PRIMARY'));
  assert.ok(indexes.some(([key, options]) => key.ledgerModel === 1 && key.ledgerDocumentId === 1 && options.unique));
});

test('FinancialLedgerIdentity requires effective date for PRIMARY billing authority', async () => {
  const identity = new FinancialLedgerIdentity({
    instituteKey: 'default', student: oid(), academicSession: oid(), ledgerVersion: 'V2_PAISE',
    ledgerModel: 'FeeLedgerV2', ledgerDocumentId: oid(), identityKey: 'primary',
    lifecycleStatus: 'ACTIVE', billingAuthority: 'PRIMARY',
  });
  await assert.rejects(identity.validate());
  identity.billingEffectiveFrom = new Date('2026-04-01');
  await identity.validate();
});

test('FeeLedgerV2 accepts empty paise ledger and rejects duplicate items or mixed rupee fields', async () => {
  const identity = oid();
  const empty = new FeeLedgerV2({
    ledgerIdentity: identity, instituteKey: 'default', studentId: oid(), academicSession: oid(),
    financialSchemaVersion: 2, amountUnit: 'PAISE', feeItems: [],
    totalFeePaise: 0, totalPaidPaise: 0, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 0,
  });
  await empty.validate();
  assert.throws(() => new FeeLedgerV2({
    ledgerIdentity: oid(), instituteKey: 'default', studentId: oid(), academicSession: oid(),
    financialSchemaVersion: 2, amountUnit: 'PAISE', monthlyFees: [{ month: 'April', amount: 500 }],
    feeItems: [], totalFeePaise: 0, totalPaidPaise: 0, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 0,
  }), /monthlyFees.*not in schema/);
  const duplicate = new FeeLedgerV2({
    ledgerIdentity: oid(), instituteKey: 'default', studentId: oid(), academicSession: oid(),
    financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [
      { itemKey: 'same', feeHead: oid(), billingMonth: 'April', amountPaise: 100, outstandingAmountPaise: 100 },
      { itemKey: 'same', feeHead: oid(), billingMonth: 'May', amountPaise: 100, outstandingAmountPaise: 100 },
    ],
    totalFeePaise: 200, totalPaidPaise: 0, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 200,
  });
  await assert.rejects(duplicate.validate());
});

test('FeeLedgerV2 blocks over-waiver, overpayment and inconsistent totals', async () => {
  const ledger = new FeeLedgerV2({
    ledgerIdentity: oid(), instituteKey: 'default', studentId: oid(), academicSession: oid(),
    financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [{ itemKey: 'tuition:April', feeHead: oid(), billingMonth: 'April', amountPaise: 1000, discountPaise: 100, waivedAmountPaise: 300, paidAmountPaise: 700, outstandingAmountPaise: 0 }],
    totalFeePaise: 1000, totalPaidPaise: 700, totalDiscountPaise: 100, totalWaivedPaise: 300, outstandingPaise: 0,
  });
  await assert.rejects(ledger.validate());
});

test('V2 financial reference models require identity and reject legacy FeeLedger pointers', async () => {
  const allocation = new PaymentAllocation({
    paymentTransaction: oid(), student: oid(), academicSession: oid(), ledgerVersion: 'V2_PAISE',
    ledgerIdentity: oid(), feeLedger: oid(), billingMonth: 'April', feeHead: oid(), feeItemKey: 't:April',
    originalAmountPaise: 100, payableAmountPaise: 100, allocatedAmountPaise: 50,
  });
  await assert.rejects(allocation.validate());

  const waiver = new FeeWaiver({
    studentId: oid(), academicYear: '2026-2027', academicSession: oid(), amountUnit: 'PAISE',
    ledgerVersion: 'V2_PAISE', ledgerIdentity: oid(), relatedFeeLedger: oid(),
    waiverType: 'PARTIAL', percentage: 50, requestedAmountPaise: 50, originalFeeAmountPaise: 100,
    payableAmountPaise: 50, approvalStatus: 'PENDING', reason: 'Approved sample reason',
    effectiveFrom: new Date(),
  });
  await assert.rejects(waiver.validate());

  const settlement = new FeeSettlement({
    student: oid(), academicSession: oid(), ledgerVersion: 'V2_PAISE', ledgerIdentity: oid(), feeLedger: oid(),
    adjustmentType: 'WRITE_OFF', amountPaise: 50, reason: 'Approved sample reason', requestedBy: oid(),
  });
  await assert.rejects(settlement.validate());

  const transaction = new FeeTransaction({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), financialSchemaVersion: 2, amountUnit: 'PAISE',
    amountPaise: 50, idempotencyKey: 'IDENTITY-TEST-001', requestFingerprint: 'a'.repeat(64),
    type: 'V2_FEE_COLLECTION', status: 'Paid', dueDate: new Date(), month: 'April', academicYear: '2026-2027',
  });
  await transaction.validate();

  const reversal = new PaymentReversal({
    originalTransaction: oid(), student: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE',
    amountPaise: 50, reason: 'Approved sample reversal', requestedBy: oid(), idempotencyKey: 'IDENTITY-REV-001',
  });
  await reversal.validate();

  const audit = new FeeAuditLog({ action: 'V2_TEST', reason: 'Audit identity sample', ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE' });
  await audit.validate();
});

test('legacy payment allocation and waiver references remain accepted', async () => {
  const allocation = new PaymentAllocation({
    paymentTransaction: oid(), student: oid(), academicSession: oid(), feeLedger: oid(),
    billingMonth: 'April', feeHead: oid(), feeItemKey: 'legacy:April',
    originalAmountPaise: 100, payableAmountPaise: 100, allocatedAmountPaise: 50,
  });
  await allocation.validate();
  const waiver = new FeeWaiver({
    studentId: oid(), academicYear: '2025-2026', relatedFeeLedger: oid(),
    originalFeeAmount: 100, waivedAmount: 100, payableAmount: 0, effectiveFrom: new Date(),
  });
  await waiver.validate();
});

test('identity resolver refuses missing version and reports V2 unregistered without inferring it', async () => {
  await assert.rejects(identityService.resolveLedgerIdentity({ studentId: oid(), academicSessionId: oid() }), { code: 'LEDGER_VERSION_REQUIRED' });
  const originalFindOne = FinancialLedgerIdentity.findOne;
  FinancialLedgerIdentity.findOne = () => ({ lean: async () => null });
  try {
    const resolved = await identityService.resolveLedgerIdentity({ studentId: oid(), academicSessionId: oid(), ledgerVersion: 'V2_PAISE' });
    assert.equal(resolved.identity, null);
    assert.equal(resolved.state, 'V2_PAISE');
    assert.equal(resolved.registered, false);
  } finally {
    FinancialLedgerIdentity.findOne = originalFindOne;
  }
});

test('identity creation fails closed when financial write flag is disabled', async () => {
  const previous = process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  try {
    await assert.rejects(identityService.createV2Ledger({ studentId: oid(), academicSessionId: oid() }), { code: 'V2_FINANCIAL_WRITES_DISABLED' });
  } finally {
    if (previous == null) delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
    else process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = previous;
  }
});

test('identity creation refuses transaction-unavailable environments and never falls back to sequential writes', async () => {
  const previousFlag = process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = 'true';
  try {
    if (mongoose.connection.readyState === 0) {
      await assert.rejects(identityService.createV2Ledger({ studentId: oid(), academicSessionId: oid() }), { code: 'DB_UNAVAILABLE' });
    }
  } finally {
    if (previousFlag == null) delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
    else process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = previousFlag;
  }
});
