require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');

const loopback = (value) => {
  try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(value).hostname); }
  catch (_) { return false; }
};
const duplicateGroups = async (db, collection, pipeline) => {
  const exists = await db.listCollections({ name: collection }, { nameOnly: true }).hasNext();
  return exists ? db.collection(collection).aggregate(pipeline).toArray() : [];
};
const indexList = async (db, collection) => {
  const exists = await db.listCollections({ name: collection }, { nameOnly: true }).hasNext();
  return exists ? db.collection(collection).indexes() : [];
};

(async () => {
  const uri = process.env.PHASE_05_4_AUDIT_URI || process.env.PHASE_05_3_AUDIT_URI || process.env.MONGO_URI;
  if (!uri || !loopback(uri)) throw new Error('Phase 05.4 audit accepts localhost MongoDB only; production/remote URI refused.');
  try {
    await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 5000 });
    mongoose.set('autoIndex', false);
    const db = mongoose.connection.db;
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(x => x.name));
    const get = (name) => names.has(name) ? db.collection(name) : null;
    const [identityDuplicates, primaryDuplicates, v2StudentDuplicates, v2IdentityDuplicates,
      waiverKeyDuplicates, waiverScopeDuplicates, settlementKeyDuplicates, allocationIdentityDuplicates, eventRequestDuplicates] = await Promise.all([
      duplicateGroups(db, 'financialledgeridentities', [
        { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession', ledgerVersion: '$ledgerVersion' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'financialledgeridentities', [
        { $match: { billingAuthority: 'PRIMARY' } },
        { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'feeledgerv2', [
        { $group: { _id: { instituteKey: '$instituteKey', studentId: '$studentId', academicSession: '$academicSession' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'feeledgerv2', [
        { $group: { _id: '$ledgerIdentity', n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'feewaivers', [
        { $match: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
        { $group: { _id: '$requestIdempotencyKey', n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'feewaivers', [
        { $match: { amountUnit: 'PAISE', approvalStatus: { $in: ['DRAFT', 'PENDING'] } } },
        { $group: { _id: { studentId: '$studentId', academicSession: '$academicSession', feeItemKeys: '$feeItemKeys', approvalStatus: '$approvalStatus' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'feesettlements', [
        { $match: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
        { $group: { _id: '$requestIdempotencyKey', n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'paymentallocations', [
        { $match: { ledgerIdentity: { $type: 'objectId' } } },
        { $group: { _id: { paymentTransaction: '$paymentTransaction', ledgerIdentity: '$ledgerIdentity', feeItemKey: '$feeItemKey' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
      duplicateGroups(db, 'billingauthorityevents', [
        { $match: { requestId: { $type: 'string', $gt: '' } } },
        { $group: { _id: '$requestId', n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } },
      ]),
    ]);
    const required = {
      financialledgeridentities: [
        { name: 'uq_financial_ledger_identity_version', key: { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }, unique: true },
        { name: 'uq_financial_ledger_primary_billing_authority', key: { instituteKey: 1, student: 1, academicSession: 1 }, unique: true, partialFilterExpression: { billingAuthority: 'PRIMARY' } },
        { name: 'uq_financial_ledger_target_document', key: { ledgerModel: 1, ledgerDocumentId: 1 }, unique: true },
        { name: 'ix_financial_ledger_session_status_version', key: { instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 } },
      ],
      feeledgerv2: [
        { name: 'uq_fee_ledger_v2_student_session', key: { instituteKey: 1, studentId: 1, academicSession: 1 }, unique: true },
        { name: 'uq_fee_ledger_v2_identity', key: { ledgerIdentity: 1 }, unique: true },
        { name: 'ix_fee_ledger_v2_student_session_item', key: { studentId: 1, academicSession: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 } },
      ],
      feewaivers: [
        { name: 'ix_fee_waiver_ledger_identity', key: { ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
        { name: 'uq_fee_waiver_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
        { name: 'uq_fee_waiver_pending_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'PENDING' } },
        { name: 'uq_fee_waiver_draft_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'DRAFT' } },
      ],
      feesettlements: [
        { name: 'ledgerIdentity_1', key: { ledgerIdentity: 1 } },
        { name: 'ix_fee_settlement_ledger_identity', key: { ledgerIdentity: 1, status: 1, createdAt: -1 }, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
        { name: 'uq_fee_settlement_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
      ],
      paymentallocations: [
        { name: 'ledgerIdentity_1', key: { ledgerIdentity: 1 } },
        { name: 'uq_payment_allocation_per_transaction_item', key: { paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }, unique: true },
        { name: 'uq_payment_allocation_identity_item', key: { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, unique: true, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
        { name: 'ix_payment_allocation_identity_item_status', key: { ledgerIdentity: 1, feeItemKey: 1, status: 1 }, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
      ],
      billingauthorityevents: [
        { name: 'ix_billing_authority_event_identity_date', key: { identity: 1, createdAt: -1 } },
        { name: 'uq_billing_authority_event_request_id', key: { requestId: 1 }, unique: true, partialFilterExpression: { requestId: { $type: 'string', $gt: '' } } },
      ],
    };
    const indexReadiness = {};
    for (const [collection, specs] of Object.entries(required)) {
      const actual = await indexList(db, collection);
      indexReadiness[collection] = {
        collectionExists: names.has(collection),
        indexes: specs.map(spec => {
          const found = actual.find(index => index.name === spec.name);
          const keyMatch = found && JSON.stringify(found.key) === JSON.stringify(spec.key);
          const uniqueMatch = spec.unique === undefined || found?.unique === spec.unique;
          const partialMatch = spec.partialFilterExpression === undefined ||
            JSON.stringify(found?.partialFilterExpression || null) === JSON.stringify(spec.partialFilterExpression);
          return { ...spec, status: !found ? 'MISSING' : keyMatch && uniqueMatch && partialMatch ? 'MATCH' : 'MISMATCH', actual: found || null };
        }),
      };
    }
    const hello = await db.admin().command({ hello: 1 });
    const identityCount = get('financialledgeridentities') ? await get('financialledgeridentities').countDocuments({}) : 0;
    const v2LedgerCount = get('feeledgerv2') ? await get('feeledgerv2').countDocuments({}) : 0;
    const authorityEventCount = get('billingauthorityevents') ? await get('billingauthorityevents').countDocuments({}) : 0;
    const legacyIndexes = await indexList(db, 'feeledgers');
    const legacyIdentityIndex = legacyIndexes.find(x => x.name === 'studentId_1_academicYear_1');
    const legacyRecords = get('feeledgers') ? await get('feeledgers').countDocuments({ financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' } }) : 0;
    const legacyTransactions = get('feetransactions') ? await get('feetransactions').countDocuments({ financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' } }) : 0;
    const orphanLedgers = get('feeledgers') ? await get('feeledgers').aggregate([
      { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 'studentMatch' } },
      { $match: { studentMatch: { $size: 0 } } }, { $project: { _id: 1, studentId: 1, academicYear: 1 } },
    ]).toArray() : [];
    const orphanTransactions = get('feetransactions') ? await get('feetransactions').aggregate([
      { $lookup: { from: 'students', localField: 'student', foreignField: '_id', as: 'studentMatch' } },
      { $match: { studentMatch: { $size: 0 } } }, { $project: { _id: 1, student: 1, academicYear: 1, receiptNumber: 1 } },
    ]).toArray() : [];
    const negativePendingLedgers = get('feeledgers') ? await get('feeledgers').find({ pendingAmount: { $lt: 0 } }, { projection: { _id: 1, studentId: 1, academicYear: 1, totalFee: 1, totalPaid: 1, pendingAmount: 1 } }).toArray() : [];
    const count = async (collection, filter) => get(collection) ? get(collection).countDocuments(filter) : 0;
    const nullKeyBehavior = {
      feeWaivers: {
        missingRequestId: await count('feewaivers', { requestIdempotencyKey: { $exists: false } }),
        nullOrEmptyRequestId: await count('feewaivers', { requestIdempotencyKey: { $in: [null, ''] } }),
      },
      feeSettlements: {
        missingRequestId: await count('feesettlements', { requestIdempotencyKey: { $exists: false } }),
        nullOrEmptyRequestId: await count('feesettlements', { requestIdempotencyKey: { $in: [null, ''] } }),
      },
      paymentAllocations: {
        missingLedgerIdentity: await count('paymentallocations', { ledgerIdentity: { $exists: false } }),
        nullLedgerIdentity: await count('paymentallocations', { ledgerIdentity: null }),
      },
      billingAuthorityEvents: {
        missingRequestId: await count('billingauthorityevents', { requestId: { $exists: false } }),
        nullOrEmptyRequestId: await count('billingauthorityevents', { requestId: { $in: [null, ''] } }),
      },
    };
    console.log(JSON.stringify({
      database: db.databaseName, readOnly: true, autoIndex: false,
      topology: { replicaSet: hello.setName || null, isMongos: hello.msg === 'isdbgrid', transactionCapable: Boolean(hello.setName || hello.msg === 'isdbgrid') },
      recordCounts: { financialLedgerIdentities: identityCount, feeLedgerV2: v2LedgerCount, billingAuthorityEvents: authorityEventCount },
      collections: Object.fromEntries(['feeledgers','feetransactions','financialledgeridentities','feeledgerv2','feewaivers','feesettlements','paymentallocations','billingauthorityevents'].map(n => [n, names.has(n)])),
      legacyPreservation: { legacyFeeLedgerCount: legacyRecords, legacyFeeTransactionCount: legacyTransactions, existingFeeLedgerUniqueIndex: legacyIdentityIndex || null },
      historicalAnomalies: { orphanLedgerCount: orphanLedgers.length, orphanLedgers, orphanTransactionCount: orphanTransactions.length, orphanTransactions, negativePendingCount: negativePendingLedgers.length, negativePendingLedgers },
      duplicatePreflight: { identityDuplicates, primaryDuplicates, v2StudentDuplicates, v2IdentityDuplicates, waiverKeyDuplicates, waiverScopeDuplicates, settlementKeyDuplicates, allocationIdentityDuplicates, eventRequestDuplicates },
      nullKeyBehavior,
      indexReadiness,
      flags: Object.fromEntries(['FEE_V2_PAYMENTS_ENABLED','FEE_V2_RELIEF_WRITES_ENABLED','FEE_V2_FINANCIAL_WRITES_ENABLED'].map(k => [k, process.env[k] || 'unset'])),
      noWrites: true, noCollectionCreation: true, noIndexCreation: true,
    }, null, 2));
  } finally { if (mongoose.connection.readyState) await mongoose.disconnect(); }
})().catch(error => { console.error('PHASE_05_4_READ_ONLY_AUDIT_FAILED:', error.message); process.exitCode = 1; });
