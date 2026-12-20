const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const relief = require('../services/feeReliefV2Service');

const oid = () => new mongoose.Types.ObjectId();

test('waiver calculations use integer paise for full, percentage and fixed relief', () => {
  assert.deepEqual(relief.calculateRequestedAmount({ waiverType: 'FULL' }, 12501), { type: 'FULL', percentage: 100, amountPaise: 12501 });
  assert.deepEqual(relief.calculateRequestedAmount({ waiverType: 'PERCENTAGE', percentage: 25 }, 10001), { type: 'PERCENTAGE', percentage: 25, amountPaise: 2500 });
  assert.deepEqual(relief.calculateRequestedAmount({ waiverType: 'FIXED', amountPaise: 1750 }, 10000), { type: 'FIXED', percentage: 0, amountPaise: 1750 });
  assert.throws(() => relief.calculateRequestedAmount({ waiverType: 'PERCENTAGE', percentage: 101 }, 10000), /Percentage/);
  assert.throws(() => relief.calculateRequestedAmount({ waiverType: 'FIXED', amountPaise: 10001 }, 10000), /exceeds/);
});

test('waiver application distributes across fee items without changing paid amounts', () => {
  const items = [
    { itemKey: 'tuition:2026-04', amountPaise: 10000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 2500, outstandingAmountPaise: 7500, billingStatus: 'PARTIAL', waiverApplications: [], settlementApplications: [] },
    { itemKey: 'transport:2026-04', amountPaise: 5000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 5000, billingStatus: 'UNPAID', waiverApplications: [], settlementApplications: [] },
  ];
  const waiver = { _id: oid() };
  const user = { _id: oid() };
  const changes = relief.allocateReliefAcrossItems(items, 9000, waiver, user, 'waiverApplications');
  assert.equal(changes.length, 2);
  assert.equal(items[0].waivedAmountPaise, 7500);
  assert.equal(items[0].paidAmountPaise, 2500);
  assert.equal(items[0].outstandingAmountPaise, 0);
  assert.equal(items[0].billingStatus, 'WAIVED');
  assert.equal(items[1].waivedAmountPaise, 1500);
  assert.equal(items[1].paidAmountPaise, 0);
  assert.equal(items[1].outstandingAmountPaise, 3500);
  assert.equal(items[1].billingStatus, 'UNPAID');
  assert.throws(() => relief.allocateReliefAcrossItems(items, 1, waiver, user, 'waiverApplications'), /already been applied/);
});

test('settlement adjustment uses the same paise ledger relief bucket and preserves payments', () => {
  const items = [{ itemKey: 'exam:once', amountPaise: 8000, discountPaise: 500, waivedAmountPaise: 0, paidAmountPaise: 2000, outstandingAmountPaise: 5500, billingStatus: 'PARTIAL', waiverApplications: [], settlementApplications: [] }];
  const settlement = { _id: oid() };
  const changes = relief.allocateReliefAcrossItems(items, 2500, settlement, { _id: oid() }, 'settlementApplications');
  assert.equal(changes[0].adjustmentPaise, 2500);
  assert.equal(items[0].paidAmountPaise, 2000);
  assert.equal(items[0].waivedAmountPaise, 2500);
  assert.equal(items[0].outstandingAmountPaise, 3000);
  assert.equal(items[0].settlementApplications.length, 1);
});

test('V2 relief rejects a ledger that still carries legacy rupee financial data', () => {
  assert.equal(relief.hasLegacyFinancialData({ monthlyFees: [], customFees: [], totalFee: 0, totalPaid: 0, pendingAmount: 0 }), false);
  assert.equal(relief.hasLegacyFinancialData({ monthlyFees: [{ month: 'April', paidAmount: 0 }], customFees: [], totalFee: 0 }), true);
  assert.equal(relief.hasLegacyFinancialData({ monthlyFees: [], customFees: [], totalFee: 1000, totalPaid: 0, pendingAmount: 1000 }), true);
});

test('ledger totals reconcile independently from payment and relief totals', () => {
  const ledger = { feeItems: [
    { amountPaise: 10000, discountPaise: 500, waivedAmountPaise: 1000, paidAmountPaise: 2000, outstandingAmountPaise: 6500 },
    { amountPaise: 5000, discountPaise: 0, waivedAmountPaise: 500, paidAmountPaise: 1000, outstandingAmountPaise: 3500 },
  ] };
  const totals = relief.recalculateLedgerTotals(ledger);
  assert.deepEqual(totals, { fee: 15000, discount: 500, paid: 3000, waived: 1500, outstanding: 10000 });
  assert.equal(ledger.totalPaidPaise, 3000);
  assert.equal(ledger.totalWaivedPaise, 1500);
  assert.equal(ledger.outstandingPaise, 10000);
});

test('V2 waiver request model accepts pending paise request without requiring legacy rupee fields', async () => {
  const waiver = new FeeWaiver({
    studentId: oid(), academicYear: '2026-2027', academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE',
    amountUnit: 'PAISE', waiverType: 'FULL', percentage: 100, scopeType: 'STUDENT_SESSION',
    requestedAmountPaise: 10000, originalFeeAmountPaise: 10000, payableAmountPaise: 0,
    approvalStatus: 'PENDING', status: 'Inactive', reason: 'Approved relief request required',
    requestedBy: oid(), requestedAt: new Date(), effectiveFrom: new Date(),
    requestIdempotencyKey: 'WVR-REQUEST-0001', requestFingerprint: 'a'.repeat(64),
  });
  await waiver.validate();
  assert.equal(waiver.amountUnit, 'PAISE');
  assert.equal(waiver.approvalStatus, 'PENDING');
  assert.equal(waiver.waivedAmountPaise, null);
});

test('V2 settlement request model requires positive integer paise and supports approval lifecycle', async () => {
  const settlement = new FeeSettlement({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE', feeItemKeys: ['head:2026-04'],
    adjustmentType: 'WRITE_OFF', amountPaise: 2500, reason: 'Approved settlement adjustment',
    requestedBy: oid(), status: 'PENDING', settlementReference: 'SET-2026-ABCD1234',
    requestIdempotencyKey: 'SET-REQUEST-0001', requestFingerprint: 'b'.repeat(64),
  });
  await settlement.validate();
  const invalid = new FeeSettlement({
    student: oid(), academicSession: oid(), ledgerIdentity: oid(), ledgerVersion: 'V2_PAISE',
    adjustmentType: 'WRITE_OFF', amountPaise: 1.5, reason: 'Invalid amount',
    requestedBy: oid(), status: 'PENDING',
  });
  await assert.rejects(invalid.validate());
});

test('approval policy enforces admin role and configurable self-approval restriction', () => {
  const requester = oid();
  const admin = { _id: oid(), role: 'admin' };
  assert.throws(() => relief.assertApprover({ _id: requester, role: 'admin' }, requester, { disallowSelfApproval: true, allowedApproverRoles: ['admin'] }), (error) => error.code === 'SELF_APPROVAL_FORBIDDEN');
  assert.throws(() => relief.assertApprover({ _id: oid(), role: 'teacher' }, requester, { disallowSelfApproval: true, allowedApproverRoles: ['admin'] }), (error) => error.code === 'APPROVAL_FORBIDDEN');
  assert.doesNotThrow(() => relief.assertApprover(admin, requester, { disallowSelfApproval: true, allowedApproverRoles: ['admin'] }));
  assert.doesNotThrow(() => relief.assertApprover({ _id: requester, role: 'admin' }, requester, { disallowSelfApproval: false, allowedApproverRoles: ['admin'] }));
});

test('fee relief writes fail closed when MongoDB transaction support is unavailable', async () => {
  if (mongoose.connection.readyState === 0) {
    const previous = process.env.FEE_V2_RELIEF_WRITES_ENABLED;
    process.env.FEE_V2_RELIEF_WRITES_ENABLED = 'true';
    try {
      const status = await relief.getReliefStatus();
      assert.equal(status.transactionSupport, false);
      assert.equal(status.canWrite, false);
      await assert.rejects(relief.assertReliefInfrastructure(), (error) => error.statusCode === 503 && error.code === 'TRANSACTIONS_UNAVAILABLE');
    } finally {
      if (previous == null) delete process.env.FEE_V2_RELIEF_WRITES_ENABLED;
      else process.env.FEE_V2_RELIEF_WRITES_ENABLED = previous;
    }
  }
});
