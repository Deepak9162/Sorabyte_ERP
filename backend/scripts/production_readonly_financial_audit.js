require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const {
  REQUIRED_INDEXES,
  compareIndex,
  validateConfig,
  validateConnectionState,
  duplicateCount,
} = require('./productionFinancialAuditCore');

const duplicateGroupCount = async (db, collectionName, pipeline) => {
  const exists = await db.listCollections({ name: collectionName }, { nameOnly: true }).hasNext();
  if (!exists) return 0;
  const rows = await db.collection(collectionName).aggregate([
    ...pipeline,
    { $count: 'count' },
  ], { readConcern: { level: 'majority' } }).toArray();
  return duplicateCount(rows);
};

const count = async (db, names, collectionName, filter = {}) => (
  names.has(collectionName) ? db.collection(collectionName).countDocuments(filter) : 0
);

const duplicatePipelines = {
  identityVersion: [{ $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession', ledgerVersion: '$ledgerVersion' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  identityPrimary: [{ $match: { billingAuthority: 'PRIMARY' } }, { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeLedgerV2StudentSession: [{ $group: { _id: { instituteKey: '$instituteKey', studentId: '$studentId', academicSession: '$academicSession' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeLedgerV2Identity: [{ $group: { _id: '$ledgerIdentity', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeWaiverRequest: [{ $match: { requestIdempotencyKey: { $type: 'string', $gt: '' } } }, { $group: { _id: '$requestIdempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeWaiverScope: [{ $match: { amountUnit: 'PAISE', approvalStatus: { $in: ['DRAFT', 'PENDING'] } } }, { $group: { _id: { studentId: '$studentId', academicSession: '$academicSession', feeItemKeys: '$feeItemKeys', approvalStatus: '$approvalStatus' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  feeSettlementRequest: [{ $match: { requestIdempotencyKey: { $type: 'string', $gt: '' } } }, { $group: { _id: '$requestIdempotencyKey', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  paymentAllocationIdentityItem: [{ $match: { ledgerIdentity: { $type: 'objectId' } } }, { $group: { _id: { paymentTransaction: '$paymentTransaction', ledgerIdentity: '$ledgerIdentity', feeItemKey: '$feeItemKey' }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
  authorityEventRequest: [{ $match: { requestId: { $type: 'string', $gt: '' } } }, { $group: { _id: '$requestId', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }],
};

async function runAudit(db, admin, expectedDatabaseName) {
  if (db.databaseName !== expectedDatabaseName) throw new Error('Connected database does not match the approved database name');
  const [connectionStatus, hello, buildInfo] = await Promise.all([
    admin.command({ connectionStatus: 1, showPrivileges: true }),
    admin.command({ hello: 1 }),
    admin.command({ buildInfo: 1 }),
  ]);
  // Do not inspect collections until authentication, effective privileges and topology pass.
  const security = validateConnectionState(connectionStatus, hello, buildInfo, expectedDatabaseName);
  if (db.databaseName !== expectedDatabaseName) throw new Error('Connected database does not match the approved database name');
  const collectionRows = await db.listCollections({}, { nameOnly: true }).toArray();
  const names = new Set(collectionRows.map((row) => row.name));

  const indexReadiness = {};
  for (const [collectionName, specs] of Object.entries(REQUIRED_INDEXES)) {
    const actual = names.has(collectionName) ? await db.collection(collectionName).indexes() : [];
    indexReadiness[collectionName] = {
      collectionExists: names.has(collectionName),
      indexes: specs.map((spec) => ({
        ...compareIndex(actual, spec),
        runtimeDependency: Boolean(spec.runtime),
        preserveExisting: Boolean(spec.preserve),
      })),
    };
  }

  const duplicatePreflight = {};
  for (const [key, pipeline] of Object.entries(duplicatePipelines)) {
    const collectionName = ({
      identityVersion: 'financialledgeridentities',
      identityPrimary: 'financialledgeridentities',
      feeLedgerV2StudentSession: 'feeledgerv2',
      feeLedgerV2Identity: 'feeledgerv2',
      feeWaiverRequest: 'feewaivers',
      feeWaiverScope: 'feewaivers',
      feeSettlementRequest: 'feesettlements',
      paymentAllocationIdentityItem: 'paymentallocations',
      authorityEventRequest: 'billingauthorityevents',
    })[key];
    duplicatePreflight[key] = await duplicateGroupCount(db, collectionName, pipeline);
  }

  const nullKeyBehavior = {
    feeWaivers: {
      missingRequestId: await count(db, names, 'feewaivers', { requestIdempotencyKey: { $exists: false } }),
      nullOrEmptyRequestId: await count(db, names, 'feewaivers', { requestIdempotencyKey: { $in: [null, ''] } }),
      nonStringRequestId: await count(db, names, 'feewaivers', { requestIdempotencyKey: { $exists: true, $not: { $type: 'string' } } }),
    },
    feeSettlements: {
      missingRequestId: await count(db, names, 'feesettlements', { requestIdempotencyKey: { $exists: false } }),
      nullOrEmptyRequestId: await count(db, names, 'feesettlements', { requestIdempotencyKey: { $in: [null, ''] } }),
      nonStringRequestId: await count(db, names, 'feesettlements', { requestIdempotencyKey: { $exists: true, $not: { $type: 'string' } } }),
    },
    feeTransactions: {
      missingIdempotencyKey: await count(db, names, 'feetransactions', { idempotencyKey: { $exists: false } }),
      nullOrEmptyIdempotencyKey: await count(db, names, 'feetransactions', { idempotencyKey: { $in: [null, ''] } }),
      nonStringIdempotencyKey: await count(db, names, 'feetransactions', { idempotencyKey: { $exists: true, $not: { $type: 'string' } } }),
    },
    paymentAllocations: {
      missingLedgerIdentity: await count(db, names, 'paymentallocations', { ledgerIdentity: { $exists: false } }),
      nullLedgerIdentity: await count(db, names, 'paymentallocations', { ledgerIdentity: null }),
    },
    billingAuthorityEvents: {
      missingRequestId: await count(db, names, 'billingauthorityevents', { requestId: { $exists: false } }),
      nullOrEmptyRequestId: await count(db, names, 'billingauthorityevents', { requestId: { $in: [null, ''] } }),
      nonStringRequestId: await count(db, names, 'billingauthorityevents', { requestId: { $exists: true, $not: { $type: 'string' } } }),
    },
  };

  const identityReference = {
    missingV2Target: await duplicateGroupCount(db, 'financialledgeridentities', [
      { $match: { ledgerModel: 'FeeLedgerV2' } },
      { $lookup: { from: 'feeledgerv2', localField: 'ledgerDocumentId', foreignField: '_id', as: 'target' } },
      { $match: { target: { $size: 0 } } },
    ]),
    missingLegacyTarget: await duplicateGroupCount(db, 'financialledgeridentities', [
      { $match: { ledgerModel: 'FeeLedger' } },
      { $lookup: { from: 'feeledgers', localField: 'ledgerDocumentId', foreignField: '_id', as: 'target' } },
      { $match: { target: { $size: 0 } } },
    ]),
    v2LedgerMissingIdentity: await duplicateGroupCount(db, 'feeledgerv2', [
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $match: { identity: { $size: 0 } } },
    ]),
    v2LedgerStudentSessionMismatch: await duplicateGroupCount(db, 'feeledgerv2', [
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $unwind: { path: '$identity', preserveNullAndEmptyArrays: false } },
      { $match: { $expr: { $or: [
        { $ne: ['$studentId', '$identity.student'] },
        { $ne: ['$academicSession', '$identity.academicSession'] },
      ] } } },
    ]),
    allocationMissingIdentity: await duplicateGroupCount(db, 'paymentallocations', [
      { $match: { ledgerIdentity: { $type: 'objectId' } } },
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $match: { identity: { $size: 0 } } },
    ]),
    allocationMissingTransaction: await duplicateGroupCount(db, 'paymentallocations', [
      { $lookup: { from: 'feetransactions', localField: 'paymentTransaction', foreignField: '_id', as: 'transaction' } },
      { $match: { transaction: { $size: 0 } } },
    ]),
    v2TransactionMissingIdentity: await duplicateGroupCount(db, 'feetransactions', [
      { $match: { $or: [{ financialSchemaVersion: 2 }, { amountUnit: 'PAISE' }] } },
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $match: { $or: [{ ledgerIdentity: { $exists: false } }, { ledgerIdentity: null }, { identity: { $size: 0 } }] } },
    ]),
    v2WaiverMissingIdentity: await duplicateGroupCount(db, 'feewaivers', [
      { $match: { amountUnit: 'PAISE' } },
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $match: { $or: [{ ledgerIdentity: { $exists: false } }, { ledgerIdentity: null }, { identity: { $size: 0 } }] } },
    ]),
    v2SettlementMissingIdentity: await duplicateGroupCount(db, 'feesettlements', [
      { $match: { amountUnit: 'PAISE' } },
      { $lookup: { from: 'financialledgeridentities', localField: 'ledgerIdentity', foreignField: '_id', as: 'identity' } },
      { $match: { $or: [{ ledgerIdentity: { $exists: false } }, { ledgerIdentity: null }, { identity: { $size: 0 } }] } },
    ]),
  };

  const orphanLedgerCount = await duplicateGroupCount(db, 'feeledgers', [
    { $lookup: { from: 'students', localField: 'studentId', foreignField: '_id', as: 'studentMatch' } },
    { $match: { studentMatch: { $size: 0 } } },
  ]);
  const orphanTransactionCount = await duplicateGroupCount(db, 'feetransactions', [
    { $lookup: { from: 'students', localField: 'student', foreignField: '_id', as: 'studentMatch' } },
    { $match: { studentMatch: { $size: 0 } } },
  ]);
  const negativePendingCount = await count(db, names, 'feeledgers', { pendingAmount: { $lt: 0 } });
  const negativeV2OutstandingCount = await count(db, names, 'feeledgerv2', { outstandingPaise: { $lt: 0 } });

  const historicalCounts = {};
  for (const collectionName of [
    'feeledgers', 'feetransactions', 'financialledgeridentities', 'feeledgerv2',
    'billingauthorityevents', 'feewaivers', 'feesettlements', 'paymentallocations',
    'feeauditlogs', 'paymentreversals',
  ]) {
    historicalCounts[collectionName] = await count(db, names, collectionName);
  }
  historicalCounts.legacyFeeLedger = await count(db, names, 'feeledgers', {
    financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' },
  });
  historicalCounts.legacyFeeTransaction = await count(db, names, 'feetransactions', {
    financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' },
  });

  return {
    database: expectedDatabaseName,
    security,
    readOnly: true,
    autoIndex: false,
    historicalCounts,
    historicalAnomalies: { orphanLedgerCount, orphanTransactionCount, negativePendingCount, negativeV2OutstandingCount },
    duplicatePreflight,
    nullKeyBehavior,
    identityReference,
    indexReadiness,
    noDocumentWrites: true,
    noCollectionCreation: true,
    noIndexCreation: true,
  };
}

async function main() {
  const config = validateConfig(process.env);
  mongoose.set('autoIndex', false);
  try {
    await mongoose.connect(config.uri, {
      dbName: config.databaseName,
      autoIndex: false,
      serverSelectionTimeoutMS: 10000,
      readPreference: 'secondaryPreferred',
      readConcern: { level: 'majority' },
    });
    const db = mongoose.connection.db;
    if (db.databaseName !== config.databaseName) throw new Error('Connected database does not match the approved target');
    const report = await runAudit(db, db.admin(), config.databaseName);
    console.log(JSON.stringify({
      audit: 'PRODUCTION_READ_ONLY_FINANCIAL_AUDIT',
      approvalId: config.approvalId,
      ...report,
    }, null, 2));
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    // Deliberately suppress driver/server messages: they may contain host or connection details.
    const category = error?.name === 'Error' ? 'configuration or safety guard' : 'connection or audit operation';
    console.error('PRODUCTION_FINANCIAL_AUDIT_REFUSED_OR_FAILED: ' + category + ' rejected; sensitive details suppressed.');
    process.exitCode = 1;
  });
}

module.exports = { runAudit, duplicatePipelines };
