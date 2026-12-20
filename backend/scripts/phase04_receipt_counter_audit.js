require('dotenv').config();
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
const FeeTransaction = require('../models/FeeTransaction');
const Counter = require('../models/Counter');

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    const counters = await Counter.find({ name: /^receipt_/ }).lean();
    console.log('RECEIPT_COUNTERS', JSON.stringify(counters.map(({ name, seq }) => ({ name, seq }))));
    const latest = await FeeTransaction.find({ receiptNumber: { $type: 'string' } })
      .sort({ receiptNumber: -1 }).limit(10).select('receiptNumber transactionId createdAt').lean();
    console.log('LATEST_RECEIPTS', JSON.stringify(latest));
    console.log('READ_ONLY_ONLY', true);
  } catch (error) {
    console.error('RECEIPT_AUDIT_ERROR', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})();