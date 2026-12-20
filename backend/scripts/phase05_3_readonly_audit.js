require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');

const isLoopbackMongoUri = (value) => {
  try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(value).hostname); }
  catch (_) { return false; }
};
const asString = (value) => value == null ? null : String(value);
const hasIndex = (indexes, name, key, unique = true) => {
  const found = indexes.find((index) => index.name === name);
  return Boolean(found && (!unique || found.unique === true) &&
    JSON.stringify(found.key) === JSON.stringify(key));
};

(async () => {
  const uri = process.env.PHASE_05_3_AUDIT_URI || process.env.PHASE_05_1_AUDIT_URI || process.env.MONGO_URI;
  if (!uri || !isLoopbackMongoUri(uri)) {
    throw new Error('Read-only Phase 05.3 audit refused: MongoDB URI must point to localhost.');
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    mongoose.set('autoIndex', false);
    const db = mongoose.connection.db;
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name));
    const readAll = async (name, projection = {}) => names.has(name)
      ? db.collection(name).find({}, { projection }).toArray() : [];
    const [legacyLedgers, legacyTransactions, identities, v2Ledgers] = await Promise.all([
      readAll('feeledgers', { _id: 1, studentId: 1, academicYear: 1, financialSchemaVersion: 1, amountUnit: 1, monthlyFees: 1, totalFee: 1 }),
      readAll('feetransactions', { _id: 1, student: 1, financialSchemaVersion: 1, amountUnit: 1, amount: 1, ledgerIdentity: 1 }),
      readAll('financialledgeridentities'),
      readAll('feeledgerv2'),
    ]);
    const identityById = new Map(identities.map((row) => [asString(row._id), row]));
    const v2ById = new Map(v2Ledgers.map((row) => [asString(row._id), row]));
    const identityIssues = [];
    for (const identity of identities) {
      if (identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') {
        identityIssues.push({ identityId: asString(identity._id), issue: 'UNEXPECTED_IDENTITY_VERSION_OR_MODEL' });
        continue;
      }
      const target = v2ById.get(asString(identity.ledgerDocumentId));
      if (!target) {
        identityIssues.push({ identityId: asString(identity._id), issue: 'MISSING_FEE_LEDGER_V2_TARGET' });
        continue;
      }
      if (asString(target.ledgerIdentity) !== asString(identity._id) ||
          asString(target.studentId) !== asString(identity.student) ||
          asString(target.academicSession) !== asString(identity.academicSession) ||
          String(target.instituteKey || '') !== String(identity.instituteKey || '') ||
          target.amountUnit !== 'PAISE' || target.financialSchemaVersion !== 2) {
        identityIssues.push({ identityId: asString(identity._id), ledgerId: asString(target._id), issue: 'IDENTITY_TARGET_MISMATCH' });
      }
    }
    for (const ledger of v2Ledgers) {
      const identity = identityById.get(asString(ledger.ledgerIdentity));
      if (!identity || asString(identity.ledgerDocumentId) !== asString(ledger._id)) {
        identityIssues.push({ ledgerId: asString(ledger._id), issue: 'V2_LEDGER_WITHOUT_MATCHING_IDENTITY' });
      }
    }
    const referenceCollections = ['feetransactions', 'paymentallocations', 'feewaivers', 'feesettlements', 'feeauditlogs', 'paymentreversals'];
    const references = {};
    for (const collection of referenceCollections) {
      const rows = await readAll(collection, { _id: 1, ledgerIdentity: 1, ledgerVersion: 1, financialSchemaVersion: 1, amountUnit: 1, feeLedger: 1, relatedFeeLedger: 1 });
      const linked = rows.filter((row) => row.ledgerIdentity != null);
      references[collection] = {
        total: rows.length,
        identityLinked: linked.length,
        invalidIdentityRefs: linked.filter((row) => !identityById.has(asString(row.ledgerIdentity))).map((row) => asString(row._id)),
        v2WithoutIdentity: rows.filter((row) =>
          (row.ledgerVersion === 'V2_PAISE' || row.financialSchemaVersion === 2 || row.amountUnit === 'PAISE') &&
          row.ledgerIdentity == null
        ).map((row) => asString(row._id)),
        v2WithLegacyPointer: linked.filter((row) => row.ledgerVersion === 'V2_PAISE' && (row.feeLedger != null || row.relatedFeeLedger != null)).map((row) => asString(row._id)),
      };
    }
    let legacyLedgerIndexes = [];
    let legacyLedgerIndexStatus = 'COLLECTION_MISSING';
    if (names.has('feeledgers')) {
      legacyLedgerIndexes = await db.collection('feeledgers').indexes();
      const expected = legacyLedgerIndexes.find((row) => row.name === 'studentId_1_academicYear_1');
      legacyLedgerIndexStatus = expected && expected.unique === true &&
        JSON.stringify(expected.key) === JSON.stringify({ studentId: 1, academicYear: 1 }) ? 'MATCH' : 'MISMATCH_OR_MISSING';
    }
    const v2Indexes = {};
    for (const [collection, expected] of Object.entries({
      financialledgeridentities: [
        ['uq_financial_ledger_identity_version', { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }],
        ['uq_financial_ledger_primary_billing_authority', { instituteKey: 1, student: 1, academicSession: 1 }],
        ['uq_financial_ledger_target_document', { ledgerModel: 1, ledgerDocumentId: 1 }],
      ],
      feeledgerv2: [
        ['uq_fee_ledger_v2_student_session', { instituteKey: 1, studentId: 1, academicSession: 1 }],
        ['uq_fee_ledger_v2_identity', { ledgerIdentity: 1 }],
      ],
    })) {
      if (!names.has(collection)) {
        v2Indexes[collection] = { collectionExists: false, indexes: [] };
        continue;
      }
      const actual = await db.collection(collection).indexes();
      v2Indexes[collection] = {
        collectionExists: true,
        indexes: expected.map(([name, key]) => ({
          name,
          status: hasIndex(actual, name, key) ? 'MATCH' : 'MISSING_OR_MISMATCH',
          actual: actual.find((row) => row.name === name) || null,
        })),
      };
    }
    const duplicateIdentities = names.has('financialledgeridentities')
      ? await db.collection('financialledgeridentities').aggregate([
          { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession', ledgerVersion: '$ledgerVersion' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
          { $match: { count: { $gt: 1 } } },
        ]).toArray() : [];
    const duplicatePrimary = names.has('financialledgeridentities')
      ? await db.collection('financialledgeridentities').aggregate([
          { $match: { billingAuthority: 'PRIMARY' } },
          { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession' }, count: { $sum: 1 }, ids: { $push: { $toString: '$_id' } } } },
          { $match: { count: { $gt: 1 } } },
        ]).toArray() : [];
    console.log(JSON.stringify({
      database: db.databaseName,
      readOnly: true,
      autoIndex: false,
      collections: {
        feeledgers: names.has('feeledgers'),
        feetransactions: names.has('feetransactions'),
        financialledgeridentities: names.has('financialledgeridentities'),
        feeledgerv2: names.has('feeledgerv2'),
      },
      legacyPreservation: {
        feeLedgerCount: legacyLedgers.length,
        legacyRupeeFeeLedgerCount: legacyLedgers.filter((row) => row.financialSchemaVersion !== 2 && row.amountUnit !== 'PAISE').length,
        feeTransactionCount: legacyTransactions.length,
        legacyRupeeFeeTransactionCount: legacyTransactions.filter((row) => (row.financialSchemaVersion == null || row.financialSchemaVersion === 1) && (row.amountUnit == null || row.amountUnit === 'LEGACY_RUPEES')).length,
      },
      identityCounts: { identities: identities.length, feeLedgerV2: v2Ledgers.length },
      identityIssues,
      duplicateIdentities,
      duplicatePrimary,
      financialReferences: references,
      existingFeeLedgerIndex: { status: legacyLedgerIndexStatus, indexes: legacyLedgerIndexes },
      v2Indexes,
      featureFlags: {
        FEE_V2_PAYMENTS_ENABLED: process.env.FEE_V2_PAYMENTS_ENABLED || 'unset',
        FEE_V2_RELIEF_WRITES_ENABLED: process.env.FEE_V2_RELIEF_WRITES_ENABLED || 'unset',
        FEE_V2_FINANCIAL_WRITES_ENABLED: process.env.FEE_V2_FINANCIAL_WRITES_ENABLED || 'unset',
      },
      noDocumentWrites: true,
      noCollectionCreation: true,
      noIndexCreation: true,
    }, null, 2));
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})().catch((error) => {
  console.error('PHASE_05_3_READ_ONLY_AUDIT_FAILED:', error.message);
  process.exitCode = 1;
});