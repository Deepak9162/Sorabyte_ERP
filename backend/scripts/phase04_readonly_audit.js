require('dotenv').config();
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');

const ledgerIds = [
  '6a591aec2b41165b6165c916',
  '6a6319a7d19f6b16ecfbea63',
  '6a21cdd7a6b0f6540330216e',
];

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    const paymentReadiness = await require('../services/feePaymentV2Service').getPaymentStatus();
    console.log('V2_PAYMENT_READINESS', JSON.stringify(paymentReadiness));
    console.log('TOPOLOGY', JSON.stringify({
      database: mongoose.connection.name,
      host: mongoose.connection.host,
      setName: hello.setName || null,
      mongos: hello.msg === 'isdbgrid',
      logicalSessionTimeoutMinutes: hello.logicalSessionTimeoutMinutes ?? null,
      transactionCapable: Boolean(hello.setName || hello.msg === 'isdbgrid'),
    }));

    for (const id of ledgerIds) {
      const ledger = await FeeLedger.findById(id).lean();
      if (!ledger) continue;
      console.log('LEDGER', JSON.stringify({
        _id: ledger._id, studentId: ledger.studentId, academicYear: ledger.academicYear,
        totalFee: ledger.totalFee, totalPaid: ledger.totalPaid, pendingAmount: ledger.pendingAmount,
        financialSchemaVersion: ledger.financialSchemaVersion, amountUnit: ledger.amountUnit,
        totalFeePaise: ledger.totalFeePaise, totalPaidPaise: ledger.totalPaidPaise,
        feeItems: ledger.feeItems,
        monthlyFees: (ledger.monthlyFees || []).filter(x => x.amount > 0 || x.paidAmount > 0)
          .map(x => ({ month: x.month, amount: x.amount, paidAmount: x.paidAmount,
            transportAmount: x.transportAmount, transportPaidAmount: x.transportPaidAmount })),
      }));
    }

    const txs = await FeeTransaction.find({
      $or: [{ transactionId: 'TXN-F8NDJJT' }, { receiptNumber: 'SCH-2026-0045' },
        { student: new mongoose.Types.ObjectId('6a573a753ceb0529fd498647') }],
    }).lean();
    console.log('TRANSACTIONS', JSON.stringify(txs.map(t => ({
      _id: t._id, student: t.student, amount: t.amount, amountPaise: t.amountPaise,
      amountUnit: t.amountUnit, financialSchemaVersion: t.financialSchemaVersion,
      transactionId: t.transactionId, receiptNumber: t.receiptNumber, status: t.status,
      paymentMode: t.paymentMode, month: t.month, academicYear: t.academicYear,
      createdAt: t.createdAt, paymentDate: t.paymentDate,
    }))));
    console.log('PAYMENT_ALLOCATION_COUNT', await PaymentAllocation.countDocuments({}));
    for (const name of ['feeledgers', 'feetransactions', 'paymentallocations', 'counters']) {
      try {
        console.log('INDEXES', name, JSON.stringify(await mongoose.connection.db.collection(name).indexes()));
      } catch (error) {
        console.log('INDEXES', name, error.message);
      }
    }
  } catch (error) {
    console.error('READ_ONLY_AUDIT_ERROR', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})();