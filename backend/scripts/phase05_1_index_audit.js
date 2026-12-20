require('dotenv').config();
const mongoose = require('mongoose');

const expectedIndexes = [
  { collection: 'feewaivers', name: 'uq_fee_waiver_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
  { collection: 'feewaivers', name: 'uq_fee_waiver_pending_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'PENDING' } },
  { collection: 'feewaivers', name: 'uq_fee_waiver_draft_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'DRAFT' } },
  { collection: 'feesettlements', name: 'uq_fee_settlement_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
  { collection: 'feeledgers', name: 'studentId_1_academicYear_1', key: { studentId: 1, academicYear: 1 }, unique: true },
  { collection: 'feeledgers', name: 'uq_fee_ledger_student_session_v2', key: { academicSession: 1, studentId: 1 }, unique: true, partialFilterExpression: { academicSession: { $type: 'objectId' } } },
  { collection: 'feetransactions', name: 'uq_fee_transaction_idempotency_key', key: { idempotencyKey: 1 }, unique: true, sparse: true },
  { collection: 'feetransactions', name: 'receiptNumber_1', key: { receiptNumber: 1 }, unique: true, sparse: true },
  { collection: 'feetransactions', name: 'transactionId_1', key: { transactionId: 1 }, unique: true, sparse: true },
  { collection: 'paymentallocations', name: 'uq_payment_allocation_per_transaction_item', key: { paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }, unique: true },
  { collection: 'counters', name: 'name_1', key: { name: 1 }, unique: true },
  { collection: 'paymentreversals', name: 'uq_payment_reversal_idempotency_key', key: { idempotencyKey: 1 }, unique: true },
];

const loopback = (uri) => {
  try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(uri).hostname); }
  catch (_) { return false; }
};
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
const runDuplicatePipeline = async (db, names, collection, pipeline) => {
  if (!names.has(collection)) return { collection, available: false, groups: [] };
  return { collection, available: true, groups: await db.collection(collection).aggregate(pipeline).toArray() };
};
const duplicatePipeline = (field) => [
  { $match: { [field]: { $type: 'string', $gt: '' } } },
  { $group: { _id: '$' + field, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
  { $match: { count: { $gt: 1 } } },
  { $project: { _id: 0, count: 1, ids: 1 } },
];
const scopeDuplicatePipeline = (status) => [
  { $match: { amountUnit: 'PAISE', approvalStatus: status, feeItemKeys: { $type: 'array' } } },
  { $unwind: '$feeItemKeys' },
  { $group: { _id: { studentId: '$studentId', academicSession: '$academicSession', feeItemKey: '$feeItemKeys' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
  { $match: { count: { $gt: 1 } } },
  { $project: { _id: 0, count: 1, ids: 1 } },
];

(async () => {
  const uri = process.env.PHASE_05_1_AUDIT_URI || process.env.MONGO_URI;
  if (!uri || !loopback(uri)) throw new Error('Read-only index audit refused: MongoDB URI must point to localhost.');
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const db = mongoose.connection.db;
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name));
    const indexes = [];
    for (const expected of expectedIndexes) {
      if (!names.has(expected.collection)) {
        indexes.push({ collection: expected.collection, name: expected.name, status: 'COLLECTION_MISSING', expected });
        continue;
      }
      try {
        const current = await db.collection(expected.collection).indexes();
        const actual = current.find((row) => row.name === expected.name);
        const matches = actual && actual.unique === true && same(actual.key, expected.key) &&
          Boolean(actual.sparse) === Boolean(expected.sparse) &&
          same(actual.partialFilterExpression || null, expected.partialFilterExpression || null);
        indexes.push({ collection: expected.collection, name: expected.name, status: matches ? 'MATCH' : actual ? 'DEFINITION_MISMATCH' : 'MISSING', expected, actual: actual || null });
      } catch (error) {
        indexes.push({ collection: expected.collection, name: expected.name, status: 'UNAVAILABLE', error: error.message, expected });
      }
    }
    const duplicates = [];
    duplicates.push(await runDuplicatePipeline(db, names, 'feewaivers', duplicatePipeline('requestIdempotencyKey')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feesettlements', duplicatePipeline('requestIdempotencyKey')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feetransactions', duplicatePipeline('idempotencyKey')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feetransactions', duplicatePipeline('receiptNumber')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feetransactions', duplicatePipeline('transactionId')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feewaivers', scopeDuplicatePipeline('PENDING')));
    duplicates.push(await runDuplicatePipeline(db, names, 'feewaivers', scopeDuplicatePipeline('DRAFT')));
    duplicates.push(await runDuplicatePipeline(db, names, 'paymentallocations', [
      { $group: { _id: { paymentTransaction: '$paymentTransaction', feeLedger: '$feeLedger', feeItemKey: '$feeItemKey' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
      { $match: { count: { $gt: 1 } } }, { $project: { _id: 0, count: 1, ids: 1 } },
    ]));
    const nullBehavior = {};
    for (const [collection, field] of [['feewaivers', 'requestIdempotencyKey'], ['feesettlements', 'requestIdempotencyKey'], ['feetransactions', 'idempotencyKey']]) {
      nullBehavior[collection] = names.has(collection) ? {
        missing: await db.collection(collection).countDocuments({ [field]: { $exists: false } }),
        explicitNull: await db.collection(collection).countDocuments({ $and: [{ [field]: { $exists: true } }, { [field]: null }] }),
        emptyString: await db.collection(collection).countDocuments({ [field]: '' }),
      } : { collectionMissing: true };
    }
    const ledgerDuplicates = {};
    if (names.has('feeledgers')) {
      ledgerDuplicates.studentAcademicYear = await db.collection('feeledgers').aggregate([
        { $group: { _id: { studentId: '$studentId', academicYear: '$academicYear' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
        { $match: { count: { $gt: 1 } } }, { $project: { _id: 0, count: 1, ids: 1 } },
      ]).toArray();
      ledgerDuplicates.studentAcademicSession = await db.collection('feeledgers').aggregate([
        { $match: { academicSession: { $type: 'objectId' } } },
        { $group: { _id: { studentId: '$studentId', academicSession: '$academicSession' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
        { $match: { count: { $gt: 1 } } }, { $project: { _id: 0, count: 1, ids: 1 } },
      ]).toArray();
    }
    const actualIndexesByCollection = {};
    for (const collection of [...new Set(expectedIndexes.map((row) => row.collection))]) {
      if (names.has(collection)) {
        try { actualIndexesByCollection[collection] = await db.collection(collection).indexes(); }
        catch (error) { actualIndexesByCollection[collection] = { unavailable: error.message }; }
      } else actualIndexesByCollection[collection] = { collectionMissing: true };
    }
    console.log(JSON.stringify({
      database: db.databaseName,
      readOnly: true,
      autoIndex: false,
      collections: Object.fromEntries([...new Set(expectedIndexes.map((row) => row.collection))].map((name) => [name, names.has(name)])),
      indexes,
      actualIndexesByCollection,
      duplicateGroups: duplicates,
      nullMissingEmptyKeyBehavior: nullBehavior,
      ledgerIdentityDuplicates: ledgerDuplicates,
      noIndexCreation: true,
      noDocumentWrites: true,
    }, null, 2));
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})().catch((error) => { console.error('PHASE_05_1_INDEX_AUDIT_FAILED:', error.message); process.exitCode = 1; });
