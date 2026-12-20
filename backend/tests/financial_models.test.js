const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const AcademicSession = require('../models/AcademicSession');
const FeeHead = require('../models/FeeHead');
const FeeStructure = require('../models/FeeStructure');
const StudentFeeAssignment = require('../models/StudentFeeAssignment');
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const FeeWaiver = require('../models/FeeWaiver');
const PaymentAllocation = require('../models/PaymentAllocation');
const FeeAuditLog = require('../models/FeeAuditLog');
const PaymentReversal = require('../models/PaymentReversal');
const FeeSettlement = require('../models/FeeSettlement');
const { rupeesToPaise, paiseToRupees, addPaise } = require('../utils/money');

const oid = () => new mongoose.Types.ObjectId();

test('money conversion uses exact integer paise', () => {
  assert.equal(rupeesToPaise('200.00'), 20000);
  assert.equal(rupeesToPaise('1250.50'), 125050);
  assert.equal(rupeesToPaise('0.1'), 10);
  assert.equal(paiseToRupees(125050), '1250.50');
  assert.equal(addPaise(20000, 125050), 145050);
  assert.throws(() => rupeesToPaise('-1.00'), /at most two decimal places/);
  assert.throws(() => rupeesToPaise('1.005'), /at most two decimal places/);
  assert.throws(() => rupeesToPaise('1,000'), /at most two decimal places/);
  assert.throws(() => paiseToRupees(-1), /non-negative safe integer/);
});

test('AcademicSession validates dates and active status; declares single-active unique index', async () => {
  const valid = new AcademicSession({
    sessionName: '2026-2027',
    startDate: new Date('2026-04-01'),
    endDate: new Date('2027-03-31'),
    isActive: true,
    status: 'ACTIVE',
    feeCollectionEnabled: true,
  });
  await valid.validate();

  const invalid = new AcademicSession({
    sessionName: 'bad-range',
    startDate: new Date('2027-04-01'),
    endDate: new Date('2027-03-31'),
    isActive: true,
    status: 'PLANNED',
  });
  await assert.rejects(invalid.validate());

  const activeIndex = AcademicSession.schema.indexes().find(([keys, options]) =>
    keys.instituteKey === 1 && keys.isActive === 1 && options.unique && options.partialFilterExpression?.isActive === true
  );
  assert.ok(activeIndex, 'one-active-session unique partial index is declared');
});

test('FeeHead enforces supported categories and unique institute code index', async () => {
  const head = new FeeHead({ name: 'Tuition Fee', code: 'tuition', category: 'TUITION', frequency: 'RECURRING' });
  await head.validate();
  assert.equal(head.code, 'TUITION');
  assert.ok(FeeHead.schema.indexes().some(([keys, options]) =>
    keys.instituteKey === 1 && keys.code === 1 && options.unique
  ));
});

test('FeeStructure validates paise, installments and versioned unique indexes', async () => {
  const structure = new FeeStructure({
    academicSession: oid(), class: oid(), feeHead: oid(),
    amountPaise: 120000, frequency: 'CUSTOM', effectiveFrom: new Date('2026-04-01'),
    installments: [
      { name: 'Part 1', amountPaise: 60000, dueDate: new Date('2026-04-10'), sequence: 1 },
      { name: 'Part 2', amountPaise: 60000, dueDate: new Date('2026-04-20'), sequence: 2 },
    ],
  });
  await structure.validate();

  const invalid = new FeeStructure({
    academicSession: oid(), class: oid(), feeHead: oid(),
    amountPaise: -1, effectiveFrom: new Date(),
  });
  await assert.rejects(invalid.validate());

  assert.ok(FeeStructure.schema.indexes().some(([keys, options]) =>
    keys.academicSession === 1 && keys.class === 1 && keys.feeHead === 1 && keys.version === 1 && options.unique
  ));
  assert.ok(FeeStructure.schema.indexes().some(([keys, options]) =>
    keys.academicSession === 1 && keys.class === 1 && keys.feeHead === 1 &&
    options.unique && options.partialFilterExpression?.isActive === true
  ));
});

test('StudentFeeAssignment preserves relationship and snapshot fields with version uniqueness', async () => {
  const assignment = new StudentFeeAssignment({
    student: oid(), academicSession: oid(), class: oid(), feeStructure: oid(), feeHead: oid(),
    assignedAmountPaise: 125050, version: 1,
    concession: { type: 'PERCENTAGE', percentage: 10, reason: 'Sibling concession' },
    transportSnapshot: { mode: 'School Bus', routeName: 'North Route', amountPaise: 25000 },
    snapshot: { studentName: 'Sample Student', className: 'Class 3', feeHeadName: 'Tuition Fee', sourceAmountPaise: 125050 },
  });
  await assignment.validate();
  assert.equal(assignment.snapshot.className, 'Class 3');
  assert.ok(StudentFeeAssignment.schema.indexes().some(([keys, options]) =>
    keys.student === 1 && keys.academicSession === 1 && keys.feeHead === 1 && keys.version === 1 && options.unique
  ));
  assert.ok(StudentFeeAssignment.schema.indexes().some(([keys, options]) =>
    keys.student === 1 && keys.academicSession === 1 && keys.feeHead === 1 &&
    options.unique && options.partialFilterExpression?.status === 'ACTIVE'
  ));
});

test('FeeLedger keeps legacy rupee record valid and validates v2 item reconciliation', async () => {
  const legacy = new FeeLedger({
    studentId: oid(), academicYear: '2025-2026',
    monthlyFees: [{ month: 'April', amount: 500, paidAmount: 100, status: 'PARTIAL', transportAmount: 0, transportPaidAmount: 0, transportStatus: 'EXEMPTED' }],
  });
  await legacy.validate();
  assert.equal(legacy.financialSchemaVersion, 1);
  assert.equal(legacy.amountUnit, 'LEGACY_RUPEES');

  const head = oid();
  const v2 = new FeeLedger({
    studentId: oid(), academicYear: '2026-2027', academicSession: oid(),
    financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [{
      itemKey: 'tuition:April', feeHead: head, billingMonth: 'April',
      amountPaise: 50000, discountPaise: 5000, waivedAmountPaise: 0,
      paidAmountPaise: 10000, outstandingAmountPaise: 35000,
    }],
    totalFeePaise: 50000, totalPaidPaise: 10000, totalDiscountPaise: 5000, totalWaivedPaise: 0, outstandingPaise: 35000,
  });
  await v2.validate();

  const duplicate = new FeeLedger({
    studentId: oid(), academicYear: '2026-2027', financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [
      { itemKey: 'tuition:April', feeHead: head, billingMonth: 'April', amountPaise: 100, outstandingAmountPaise: 100 },
      { itemKey: 'tuition:April', feeHead: head, billingMonth: 'April', amountPaise: 100, outstandingAmountPaise: 100 },
    ],
  });
  await assert.rejects(duplicate.validate());
});

test('FeeTransaction accepts old rupee records and requires paise for v2', async () => {
  const legacy = new FeeTransaction({
    student: oid(), amount: 500, type: 'Tuition', status: 'Paid',
    dueDate: new Date(), academicYear: '2025-2026', month: 'April',
  });
  await legacy.validate();

  const v2 = new FeeTransaction({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), financialSchemaVersion: 2, amountUnit: 'PAISE', amountPaise: 50000,
    idempotencyKey: 'V2-TEST-KEY-0001', requestFingerprint: 'a'.repeat(64),
    transportAmountPaise: 5000, customFees: [{ name: 'Exam', amountPaise: 2500 }],
    type: 'Tuition', status: 'Paid', dueDate: new Date(), academicYear: '2026-2027', month: 'April',
  });
  await v2.validate();

  const invalid = new FeeTransaction({
    student: oid(), academicSession: oid(), financialSchemaVersion: 2, amountUnit: 'PAISE', amountPaise: -100,
    type: 'Tuition', status: 'Paid', dueDate: new Date(), academicYear: '2026-2027', month: 'April',
  });
  await assert.rejects(invalid.validate());
  assert.ok(FeeTransaction.schema.indexes().some(([keys, options]) => keys.idempotencyKey === 1 && options.unique && options.sparse));
});

test('FeeWaiver retains legacy full waiver and accepts paise partial/fixed concessions', async () => {
  const legacy = new FeeWaiver({
    studentId: oid(), academicYear: '2025-2026', originalFeeAmount: 6000,
    waivedAmount: 6000, payableAmount: 0, effectiveFrom: new Date(),
  });
  await legacy.validate();
  assert.equal(legacy.waiverType, 'FULL');
  assert.equal(legacy.percentage, 100);

  const fixed = new FeeWaiver({
    studentId: oid(), academicYear: '2026-2027', academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE', amountUnit: 'PAISE',
    waiverType: 'FIXED', percentage: 0, requestedAmountPaise: 50000,
    approvedAmountPaise: 40000, originalFeeAmountPaise: 80000, waivedAmountPaise: 40000, payableAmountPaise: 40000,
    approvalStatus: 'APPROVED', approvedBy: oid(), approvedAt: new Date(), reason: 'Need-based concession', effectiveFrom: new Date(),
  });
  await fixed.validate();

  const invalid = new FeeWaiver({
    studentId: oid(), academicYear: '2026-2027', amountUnit: 'PAISE',
    waiverType: 'FULL', percentage: 80, approvedAmountPaise: 50000, effectiveFrom: new Date(),
  });
  await assert.rejects(invalid.validate());
});

test('PaymentAllocation validates bounded positive paise and declares duplicate protection', async () => {
  const allocation = new PaymentAllocation({
    paymentTransaction: oid(), student: oid(), academicSession: oid(), feeLedger: oid(),
    billingMonth: 'April', feeHead: oid(), feeItemKey: 'tuition:April',
    originalAmountPaise: 50000, payableAmountPaise: 45000, allocatedAmountPaise: 25000,
  });
  await allocation.validate();

  const invalid = new PaymentAllocation({
    paymentTransaction: oid(), student: oid(), academicSession: oid(), feeLedger: oid(),
    billingMonth: 'April', feeHead: oid(), feeItemKey: 'tuition:April',
    originalAmountPaise: 50000, payableAmountPaise: 45000, allocatedAmountPaise: 60000,
  });
  await assert.rejects(invalid.validate());

  assert.ok(PaymentAllocation.schema.indexes().some(([keys, options]) =>
    keys.paymentTransaction === 1 && keys.feeLedger === 1 && keys.feeItemKey === 1 && options.unique
  ));
  assert.equal(typeof PaymentAllocation.assertTransactionReconciles, 'function');
  assert.equal(typeof PaymentAllocation.assertFeeItemNotOverallocated, 'function');
});

test('FeeAuditLog, PaymentReversal and FeeSettlement provide immutable/auditable financial references', async () => {
  const audit = new FeeAuditLog({
    action: 'FEE_ADJUSTED', reason: 'Approved correction', user: oid(), student: oid(),
    transaction: oid(), previousValues: { outstandingPaise: 5000 }, updatedValues: { outstandingPaise: 4000 },
  });
  await audit.validate();
  assert.equal(FeeAuditLog.schema.path('occurredAt').options.immutable, true);

  const reversal = new PaymentReversal({
    originalTransaction: oid(), student: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE', amountPaise: 10000,
    reason: 'Duplicate collection', requestedBy: oid(), idempotencyKey: 'REVERSAL-REQUEST-0001', status: 'REQUESTED',
  });
  await reversal.validate();

  const invalidReversal = new PaymentReversal({
    originalTransaction: oid(), student: oid(), amountPaise: 10000,
    reason: 'Duplicate collection', requestedBy: oid(), status: 'PROCESSED',
  });
  await assert.rejects(invalidReversal.validate());
  assert.equal(typeof PaymentReversal.assertWithinOriginalPayment, 'function');

  const settlement = new FeeSettlement({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE',
    adjustmentType: 'WRITE_OFF', amountPaise: 2500, reason: 'Approved settlement',
    requestedBy: oid(), status: 'PENDING',
  });
  await settlement.validate();
  const invalidSettlement = new FeeSettlement({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE',
    adjustmentType: 'WRITE_OFF', amountPaise: -1, reason: 'Invalid',
    requestedBy: oid(),
  });
  await assert.rejects(invalidSettlement.validate());
});

test('FeeAuditLog blocks normal update and delete query operations', async () => {
  await assert.rejects(
    FeeAuditLog.updateOne({}, { $set: { reason: 'mutated' } }).exec(),
    /append-only/
  );
  await assert.rejects(FeeAuditLog.deleteMany({}).exec(), /append-only/);
});

test('FeeLedger and FeeTransaction retain their original model names and legacy fields', () => {
  assert.equal(FeeLedger.modelName, 'FeeLedger');
  assert.equal(FeeTransaction.modelName, 'FeeTransaction');
  for (const field of ['studentId', 'academicYear', 'monthlyFees', 'customFees', 'totalFee', 'totalPaid', 'pendingAmount']) {
    assert.ok(FeeLedger.schema.path(field), `legacy FeeLedger field ${field} remains`);
  }
  for (const field of ['student', 'amount', 'transactionId', 'receiptNumber', 'month', 'academicYear']) {
    assert.ok(FeeTransaction.schema.path(field), `legacy FeeTransaction field ${field} remains`);
  }
});
