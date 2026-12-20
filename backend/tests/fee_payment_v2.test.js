const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const service = require('../services/feePaymentV2Service');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentReversal = require('../models/PaymentReversal');

const items = () => [
  { itemKey: 'tuition:2026-04', billingMonth: 'April', amountPaise: 80000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 80000, dueDate: new Date('2026-04-10') },
  { itemKey: 'tuition:2026-05', billingMonth: 'May', amountPaise: 80000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 80000, dueDate: new Date('2026-05-10') },
  { itemKey: 'transport:2026-04', billingMonth: 'April', amountPaise: 60000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 60000, dueDate: new Date('2026-04-10') },
  { itemKey: 'exam:2026-04', billingMonth: 'April', amountPaise: 30000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 30000, dueDate: new Date('2026-04-10') },
];

test('V2 allocation follows the submitted fee-item priority and reconciles exactly', () => {
  const allocation = service.allocatePayment(items(), 150000);
  assert.deepEqual(allocation.map((row) => row.allocatedAmountPaise), [80000, 70000]);
  assert.equal(allocation.reduce((sum, row) => sum + row.allocatedAmountPaise, 0), 150000);
});

test('V2 allocation supports a partial payment against a single item', () => {
  const allocation = service.allocatePayment([items()[0]], 12500);
  assert.equal(allocation.length, 1);
  assert.equal(allocation[0].allocatedAmountPaise, 12500);
});

test('V2 allocation rejects overpayment instead of assigning an arbitrary remainder', () => {
  assert.throws(() => service.allocatePayment([items()[0]], 80001), { code: 'OVERPAYMENT' });
});

test('V2 allocation rejects duplicate fee item keys', () => {
  const row = items()[0];
  assert.throws(() => service.allocatePayment([row, { ...row }], 100), /Duplicate or invalid/);
});

test('V2 allocation rejects already paid or waived fee items', () => {
  const row = { ...items()[0], paidAmountPaise: 80000, outstandingAmountPaise: 0 };
  assert.throws(() => service.allocatePayment([row], 100), /already fully paid or waived/);
});

test('V2 allocation rejects ledger amount reconciliation errors', () => {
  const row = { ...items()[0], outstandingAmountPaise: 79999 };
  assert.throws(() => service.allocatePayment([row], 100), { code: 'LEDGER_INTEGRITY_ERROR' });
});

test('V2 transaction schema requires paise amount, idempotency fingerprint and separate receipt snapshot', async () => {
  const transaction = new FeeTransaction({
    student: new mongoose.Types.ObjectId(),
    amountUnit: 'PAISE', financialSchemaVersion: 2, amountPaise: 100, academicSession: new mongoose.Types.ObjectId(), ledgerIdentity: new mongoose.Types.ObjectId(),
    idempotencyKey: 'PAYMENT-REQUEST-0001', requestFingerprint: 'a'.repeat(64),
    type: 'V2_FEE_COLLECTION', status: 'Paid', dueDate: new Date(), month: 'April',
    academicYear: '2026-2027', transactionId: 'V2-TEST-0001',
    receiptSnapshot: { amountPaise: 100, paymentMethod: 'CASH' },
  });
  await transaction.validate();
  assert.equal(FeeTransaction.schema.path('receiptSnapshot').options.immutable, true);
  assert.equal(FeeTransaction.schema.path('amount').options.required.call(transaction), false);
});

test('V2 transaction rejects rupee units and missing idempotency fingerprint', async () => {
  const transaction = new FeeTransaction({
    student: new mongoose.Types.ObjectId(),
    amountUnit: 'LEGACY_RUPEES', financialSchemaVersion: 2, amountPaise: 100, academicSession: new mongoose.Types.ObjectId(),
    type: 'V2_FEE_COLLECTION', status: 'Paid', dueDate: new Date(), month: 'April',
    academicYear: '2026-2027', transactionId: 'V2-TEST-0002',
  });
  await assert.rejects(transaction.validate());
});

test('reversal schema requires an idempotency key and positive paise amount', async () => {
  const reversal = new PaymentReversal({
    originalTransaction: new mongoose.Types.ObjectId(), student: new mongoose.Types.ObjectId(), ledgerIdentity: new mongoose.Types.ObjectId(), ledgerVersion: 'V2_PAISE',
    amountPaise: 100, reason: 'Duplicate payment confirmed', requestedBy: new mongoose.Types.ObjectId(),
    idempotencyKey: 'REVERSAL-REQUEST-0002',
  });
  await reversal.validate();
  const invalid = new PaymentReversal({
    originalTransaction: new mongoose.Types.ObjectId(), student: new mongoose.Types.ObjectId(),
    amountPaise: -1, reason: 'Invalid', requestedBy: new mongoose.Types.ObjectId(),
  });
  await assert.rejects(invalid.validate());
  const rejected = new PaymentReversal({
    originalTransaction: new mongoose.Types.ObjectId(), student: new mongoose.Types.ObjectId(), ledgerIdentity: new mongoose.Types.ObjectId(), ledgerVersion: 'V2_PAISE',
    amountPaise: 100, reason: 'Duplicate payment confirmed', requestedBy: new mongoose.Types.ObjectId(),
    idempotencyKey: 'REVERSAL-REJECT-0001', status: 'REJECTED', rejectedBy: new mongoose.Types.ObjectId(),
    rejectedAt: new Date(), decisionReason: 'Original payment was valid',
  });
  await rejected.validate();
  const rejectedWithoutReason = new PaymentReversal({
    originalTransaction: new mongoose.Types.ObjectId(), student: new mongoose.Types.ObjectId(), ledgerIdentity: new mongoose.Types.ObjectId(), ledgerVersion: 'V2_PAISE',
    amountPaise: 100, reason: 'Duplicate payment confirmed', requestedBy: new mongoose.Types.ObjectId(),
    idempotencyKey: 'REVERSAL-REJECT-0002', status: 'REJECTED', rejectedBy: new mongoose.Types.ObjectId(), rejectedAt: new Date(),
  });
  await assert.rejects(rejectedWithoutReason.validate());
});

test('payment writes fail closed when feature flag or transaction connection is unavailable', async () => {
  const prior = process.env.FEE_V2_PAYMENTS_ENABLED;
  try {
    delete process.env.FEE_V2_PAYMENTS_ENABLED;
    const disabled = await service.getPaymentStatus();
    assert.equal(disabled.featureFlagEnabled, false);
    assert.equal(disabled.canAcceptPayments, false);
    await assert.rejects(
      service.recordPayment({ studentId: new mongoose.Types.ObjectId(), academicSessionId: new mongoose.Types.ObjectId(), amountPaise: 100, paymentMethod: 'CASH', feeItemKeys: ['item-1'], idempotencyKey: 'V2PAY-TEST-KEY-01' }, { _id: new mongoose.Types.ObjectId() }),
      { code: 'V2_PAYMENTS_DISABLED' },
    );

    process.env.FEE_V2_PAYMENTS_ENABLED = 'true';
    const withoutMongoTransaction = await service.getPaymentStatus();
    assert.equal(withoutMongoTransaction.featureFlagEnabled, true);
    assert.equal(withoutMongoTransaction.transactionCapable, false);
    assert.equal(withoutMongoTransaction.canAcceptPayments, false);
  } finally {
    if (prior !== undefined) process.env.FEE_V2_PAYMENTS_ENABLED = prior;
    else delete process.env.FEE_V2_PAYMENTS_ENABLED;
  }
});
