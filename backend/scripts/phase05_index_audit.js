require('dotenv').config();
const mongoose = require('mongoose');

const requiredIndexes = [
  ['feewaivers', 'uq_fee_waiver_request_idempotency'],
  ['feesettlements', 'uq_fee_settlement_request_idempotency'],
  ['feeledgers', 'uq_fee_ledger_student_session_v2'],
];
const duplicateChecks = [
  ['feewaiverRequestKey', 'feewaivers', [{ $match: { requestIdempotencyKey: { $exists: true, $nin: [null, ''] } } }, { $group: { _id: '$requestIdempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]],
  ['feeSettlementRequestKey', 'feesettlements', [{ $match: { requestIdempotencyKey: { $exists: true, $nin: [null, ''] } } }, { $group: { _id: '$requestIdempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]],
];

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const db = mongoose.connection.db;
    const hello = await db.admin().command({ hello: 1 });
    console.log('TOPOLOGY', JSON.stringify({ replicaSet: hello.setName || null, sharded: hello.msg === 'isdbgrid', standalone: !hello.setName && hello.msg !== 'isdbgrid' }));
    for (const [collection, indexName] of requiredIndexes) {
      try {
        const indexes = await db.collection(collection).indexes();
        const found = indexes.find((index) => index.name === indexName && index.unique === true);
        console.log('REQUIRED_INDEX', collection + '.' + indexName, found ? 'PRESENT' : 'MISSING');
        console.log('INDEXES', collection, JSON.stringify(indexes));
      } catch (error) {
        console.log('REQUIRED_INDEX', collection + '.' + indexName, 'UNAVAILABLE: ' + error.message);
      }
    }
    for (const [name, collection, pipeline] of duplicateChecks) {
      try {
        const rows = await db.collection(collection).aggregate(pipeline).toArray();
        console.log('DUPLICATES', name, JSON.stringify({ count: rows.length, rows: rows.slice(0, 20) }));
      } catch (error) {
        console.log('DUPLICATES', name, 'UNAVAILABLE: ' + error.message);
      }
    }
    console.log('COUNTS', JSON.stringify({
      feeWaivers: await db.collection('feewaivers').countDocuments({}),
      v2FeeWaivers: await db.collection('feewaivers').countDocuments({ amountUnit: 'PAISE' }),
      feeSettlements: await db.collection('feesettlements').countDocuments({}),
    }));
    console.log('READ_ONLY_ONLY', true);
    console.log('NO_INDEX_CREATION', true);
  } catch (error) {
    console.error('PHASE_05_INDEX_AUDIT_ERROR', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})();
