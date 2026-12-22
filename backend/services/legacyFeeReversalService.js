const mongoose = require('mongoose');
const FeeTransaction = require('../models/FeeTransaction');
const FeeLedger = require('../models/FeeLedger');
const LegacyFeeReversal = require('../models/LegacyFeeReversal');
const FeeAuditLog = require('../models/FeeAuditLog');

const fail = (message, statusCode = 400, code = 'LEGACY_REVERSAL_REJECTED') => {
  const error = new Error(message); error.statusCode = statusCode; error.code = code; throw error;
};

const reverseLegacyPayment = async ({ transactionId, reason, user }) => {
  if (!mongoose.isValidObjectId(transactionId)) fail('Invalid receipt transaction ID');
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 8 || cleanReason.length > 500) fail('Please provide a correction reason (8–500 characters)');
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') fail('Safe reversal requires MongoDB replica-set or sharded transactions. No changes were made.', 503, 'TRANSACTIONS_REQUIRED');

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const transaction = await FeeTransaction.findOne({
        _id: transactionId, financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' },
        status: 'Paid',
      }).session(session);
      if (!transaction) fail('Only an active legacy rupee payment can be reversed', 404, 'PAYMENT_NOT_FOUND');
      if (!Array.isArray(transaction.legacyAllocationSnapshot) || !transaction.legacyAllocationSnapshot.length) {
        fail('This historical receipt has no verified item-level allocation snapshot. Automatic reversal is blocked; use a separately approved manual correction.', 409, 'ALLOCATION_SNAPSHOT_MISSING');
      }
      const already = await LegacyFeeReversal.findOne({ transaction: transaction._id }).session(session).lean();
      if (already) fail('This receipt has already been reversed', 409, 'ALREADY_REVERSED');

      const ledger = await FeeLedger.findOne({
        studentId: transaction.student, academicYear: transaction.academicYear,
        financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' },
      }).session(session);
      if (!ledger) fail('Matching legacy ledger not found; no changes were made', 409, 'LEDGER_NOT_FOUND');

      const snapshot = transaction.legacyAllocationSnapshot.map((row) => ({
        kind: String(row.kind), month: row.month || null, customFeeId: row.customFeeId ? String(row.customFeeId) : null,
        amount: Number(row.amount),
      }));
      const total = snapshot.reduce((sum, row) => sum + row.amount, 0);
      if (snapshot.some((row) => !['TUITION', 'TRANSPORT', 'CUSTOM'].includes(row.kind) || !Number.isFinite(row.amount) || row.amount <= 0) ||
          Math.abs(Number(total.toFixed(2)) - Number(transaction.amount.toFixed(2))) > 0.005) {
        fail('Receipt allocation snapshot is invalid or does not reconcile with the payment amount', 409, 'ALLOCATION_SNAPSHOT_INVALID');
      }

      for (const row of snapshot) {
        if (row.kind === 'CUSTOM') {
          const item = (ledger.customFees || []).find((entry) => String(entry._id) === row.customFeeId);
          if (!item || Number(item.paidAmount || 0) + 0.005 < row.amount) fail('Custom-fee balance changed after collection; reversal blocked', 409, 'LEDGER_CONFLICT');
          item.paidAmount = Number((Number(item.paidAmount || 0) - row.amount).toFixed(2));
          item.status = item.paidAmount >= item.amount ? 'PAID' : item.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
        } else {
          const item = (ledger.monthlyFees || []).find((entry) => entry.month === row.month);
          if (!item) fail('A receipt month is missing from the current ledger; reversal blocked', 409, 'LEDGER_CONFLICT');
          const field = row.kind === 'TRANSPORT' ? 'transportPaidAmount' : 'paidAmount';
          if (Number(item[field] || 0) + 0.005 < row.amount) fail('Monthly paid balance changed after collection; reversal blocked', 409, 'LEDGER_CONFLICT');
          item[field] = Number((Number(item[field] || 0) - row.amount).toFixed(2));
          if (row.kind === 'TRANSPORT') item.transportStatus = item.transportPaidAmount >= item.transportAmount ? 'PAID' : item.transportPaidAmount > 0 ? 'PARTIAL' : 'UNPAID';
          else item.status = item.paidAmount >= item.amount ? 'PAID' : item.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
          if (row.kind === 'TUITION' && item.paidAmount === 0) item.paidOn = null;
        }
      }
      ledger.markModified('monthlyFees');
      ledger.markModified('customFees');
      await ledger.save({ session });

      transaction.status = 'Reversed';
      transaction.reversedAt = new Date();
      transaction.reversalReason = cleanReason;
      transaction.reversedBy = user?._id || null;
      await transaction.save({ session });

      await LegacyFeeReversal.create([{
        transaction: transaction._id, student: transaction.student, feeLedger: ledger._id,
        academicYear: transaction.academicYear, amount: transaction.amount, reason: cleanReason,
        reversedBy: user._id, allocationSnapshot: snapshot,
      }], { session });
      await FeeAuditLog.create([{
        instituteKey: String(user?.instituteKey || 'default'), action: 'LEGACY_PAYMENT_REVERSED',
        user: user?._id || null, student: transaction.student, transaction: transaction._id,
        feeLedger: ledger._id, ledgerVersion: 'LEGACY_RUPEES',
        previousValues: { status: 'Paid', amount: transaction.amount },
        updatedValues: { status: 'Reversed', amount: transaction.amount },
        reason: cleanReason, metadata: { receiptNumber: transaction.receiptNumber, allocations: snapshot },
      }], { session });
      result = { transactionId: String(transaction._id), receiptNumber: transaction.receiptNumber, amount: transaction.amount, status: 'Reversed' };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    require('./adminService').invalidateDashboardStatsCache();
    return result;
  } finally {
    await session.endSession();
  }
};

module.exports = { reverseLegacyPayment };
