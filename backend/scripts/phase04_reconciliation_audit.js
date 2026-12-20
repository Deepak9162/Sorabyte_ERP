require('dotenv').config();
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const PaymentReversal = require('../models/PaymentReversal');
const Student = require('../models/Student');

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    const [students, ledgers, transactions, allocations, reversals, orphanLedgers, orphanTransactions, negativeLedgers, v2Ledgers, v2Transactions] = await Promise.all([
      Student.countDocuments({}),
      FeeLedger.countDocuments({}),
      FeeTransaction.countDocuments({}),
      PaymentAllocation.countDocuments({}),
      PaymentReversal.countDocuments({}),
      FeeLedger.aggregate([{ $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 'studentMatch' } }, { $match: { studentMatch: { $size: 0 } } }, { $project: { _id: 1, studentId: 1, academicYear: 1, totalFee: 1, totalPaid: 1, pendingAmount: 1 } }]),
      FeeTransaction.aggregate([{ $lookup: { from: 'students', localField: 'student', foreignField: '_id', as: 'studentMatch' } }, { $match: { studentMatch: { $size: 0 } } }, { $project: { _id: 1, student: 1, amount: 1, amountPaise: 1, amountUnit: 1, financialSchemaVersion: 1, transactionId: 1, receiptNumber: 1, status: 1, month: 1, academicYear: 1 } }]),
      FeeLedger.find({ pendingAmount: { $lt: 0 } }).select('_id studentId academicYear totalFee totalPaid pendingAmount monthlyFees').lean(),
      FeeLedger.countDocuments({ financialSchemaVersion: 2, amountUnit: 'PAISE' }),
      FeeTransaction.countDocuments({ financialSchemaVersion: 2, amountUnit: 'PAISE' }),
    ]);
    console.log('COUNTS', JSON.stringify({ students, ledgers, transactions, allocations, reversals, v2Ledgers, v2Transactions }));
    console.log('ORPHAN_LEDGERS', JSON.stringify(orphanLedgers));
    console.log('ORPHAN_TRANSACTIONS', JSON.stringify(orphanTransactions));
    console.log('NEGATIVE_PENDING_LEDGERS', JSON.stringify(negativeLedgers.map((row) => ({
      _id: row._id, studentId: row.studentId, academicYear: row.academicYear,
      totalFee: row.totalFee, totalPaid: row.totalPaid, pendingAmount: row.pendingAmount,
      abnormalMonths: (row.monthlyFees || []).filter((month) => month.paidAmount > month.amount)
        .map((month) => ({ month: month.month, amount: month.amount, paidAmount: month.paidAmount })),
    }))));
    const tx = await FeeTransaction.findOne({ transactionId: 'TXN-F8NDJJT' }).lean();
    console.log('ANOMALOUS_TRANSACTION_RAW', JSON.stringify(tx ? {
      _id: tx._id, student: tx.student, amount: tx.amount, amountPaise: tx.amountPaise,
      amountUnit: tx.amountUnit, financialSchemaVersion: tx.financialSchemaVersion,
      transactionId: tx.transactionId, receiptNumber: tx.receiptNumber,
      status: tx.status, paymentMode: tx.paymentMode, month: tx.month, academicYear: tx.academicYear,
    } : null));
    console.log('READ_ONLY_ONLY', true);
  } catch (error) {
    console.error('RECONCILIATION_ERROR', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})();