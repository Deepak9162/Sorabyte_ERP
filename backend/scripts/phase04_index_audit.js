require('dotenv').config();
const mongoose = require('mongoose');

const duplicatePipelines = {
  feeTransactionIdempotency: [{ $match: { idempotencyKey: { $exists: true, $ne: null } } }, { $group: { _id: '$idempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeTransactionReceipt: [{ $match: { receiptNumber: { $exists: true, $ne: null } } }, { $group: { _id: '$receiptNumber', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeTransactionReference: [{ $match: { transactionId: { $exists: true, $ne: null } } }, { $group: { _id: '$transactionId', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  paymentAllocationIdentity: [{ $group: { _id: { paymentTransaction: '$paymentTransaction', feeLedger: '$feeLedger', feeItemKey: '$feeItemKey' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  paymentReversalIdempotency: [{ $match: { idempotencyKey: { $exists: true, $ne: null } } }, { $group: { _id: '$idempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  counterName: [{ $group: { _id: '$name', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
};

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    const db = mongoose.connection.db;
    for (const collectionName of ['feetransactions', 'paymentallocations', 'paymentreversals', 'counters', 'feeledgers']) {
      try {
        console.log('INDEXES', collectionName, JSON.stringify(await db.collection(collectionName).indexes()));
      } catch (error) {
        console.log('INDEXES', collectionName, 'collection/index unavailable:', error.message);
      }
    }
    for (const [name, pipeline] of Object.entries(duplicatePipelines)) {
      const collectionName = ({
        feeTransactionIdempotency: 'feetransactions', feeTransactionReceipt: 'feetransactions',
        feeTransactionReference: 'feetransactions', paymentAllocationIdentity: 'paymentallocations',
        paymentReversalIdempotency: 'paymentreversals', counterName: 'counters',
      })[name];
      try {
        const matches = await db.collection(collectionName).aggregate(pipeline).toArray();
        console.log('DUPLICATES', name, JSON.stringify({ count: matches.length, matches: matches.slice(0, 20) }));
      } catch (error) {
        console.log('DUPLICATES', name, 'not available:', error.message);
      }
    }
    const allocationCount = await db.collection('paymentallocations').countDocuments({});
    console.log('PAYMENT_ALLOCATION_DOCUMENTS', allocationCount);
    console.log('READ_ONLY_ONLY', true);
  } catch (error) {
    console.error('INDEX_AUDIT_ERROR', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})();