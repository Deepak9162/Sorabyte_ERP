require('dotenv').config();
const mongoose = require('mongoose');
const { classifyFeeLedger } = require('../services/financialLedgerVersion');

const isLoopbackMongoUri = (value) => {
  try {
    const parsed = new URL(value);
    return ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  } catch (_) { return false; }
};

(async () => {
  const uri = process.env.PHASE_05_1_AUDIT_URI || process.env.MONGO_URI;
  if (!uri || !isLoopbackMongoUri(uri)) {
    throw new Error('Read-only audit refused: configure PHASE_05_1_AUDIT_URI/MONGO_URI to a localhost-only MongoDB database.');
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const db = mongoose.connection.db;
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name));
    const count = async (name, filter = {}) => names.has(name) ? db.collection(name).countDocuments(filter) : 0;
    const ledgers = names.has('feeledgers')
      ? await db.collection('feeledgers').find({}).project({
        _id: 1, studentId: 1, academicYear: 1, academicSession: 1, financialSchemaVersion: 1, amountUnit: 1,
        feeItems: 1, totalFeePaise: 1, totalPaidPaise: 1, totalDiscountPaise: 1, totalWaivedPaise: 1, outstandingPaise: 1,
        monthlyFees: 1, customFees: 1, totalFee: 1, totalPaid: 1, pendingAmount: 1,
      }).toArray() : [];
    const ledgerResults = ledgers.map((ledger) => ({ ledger, classification: classifyFeeLedger(ledger) }));
    const legacyTransactionsByStudentYear = new Map();
    if (names.has('feetransactions')) {
      const rows = await db.collection('feetransactions').aggregate([
        { $match: { $or: [{ financialSchemaVersion: { $ne: 2 } }, { amountUnit: { $ne: 'PAISE' } }] } },
        { $group: { _id: { student: '$student', academicYear: '$academicYear' }, count: { $sum: 1 } } },
      ]).toArray();
      for (const row of rows) legacyTransactionsByStudentYear.set(String(row._id.student) + '|' + String(row._id.academicYear).slice(0, 4), row.count);
    }
    const affectedLedgers = ledgerResults.map(({ ledger, classification }) => {
      const legacyTransactionCount = legacyTransactionsByStudentYear.get(String(ledger.studentId) + '|' + String(ledger.academicYear).slice(0, 4)) || 0;
      let version = classification.version;
      let reason = classification.reason;
      if (version === 'V2_PAISE' && legacyTransactionCount > 0) { version = 'MIXED_OR_INVALID'; reason = 'LEGACY_TRANSACTION_HISTORY_PRESENT'; }
      return { ledgerId: String(ledger._id), academicYear: ledger.academicYear || null, version, reason, legacyTransactionCount };
    });
    const waiverDocs = names.has('feewaivers') ? await db.collection('feewaivers').find({}).project({
      _id: 1, amountUnit: 1, requestedAmountPaise: 1, approvedAmountPaise: 1, originalFeeAmountPaise: 1, waivedAmountPaise: 1, payableAmountPaise: 1,
      originalFeeAmount: 1, waivedAmount: 1, payableAmount: 1,
    }).toArray() : [];
    const waiverClass = waiverDocs.map((row) => {
      if (row.amountUnit !== 'PAISE') return { id: String(row._id), version: 'LEGACY_RUPEES', reason: 'LEGACY_UNIT_OR_MISSING' };
      const paiseFields = ['requestedAmountPaise', 'approvedAmountPaise', 'originalFeeAmountPaise', 'waivedAmountPaise', 'payableAmountPaise'];
      const invalid = paiseFields.some((field) => row[field] != null && (!Number.isSafeInteger(row[field]) || row[field] < 0));
      const legacy = ['originalFeeAmount', 'waivedAmount', 'payableAmount'].some((field) => Number(row[field] || 0) !== 0);
      return { id: String(row._id), version: invalid || legacy ? 'MIXED_OR_INVALID' : 'V2_PAISE', reason: invalid ? 'INVALID_PAISE_FIELD' : legacy ? 'LEGACY_RUPEE_FIELDS_PRESENT' : 'V2_WAIVER' };
    });
    const transactionDocs = names.has('feetransactions') ? await db.collection('feetransactions').find({}).project({
      _id: 1, student: 1, academicSession: 1, academicYear: 1, financialSchemaVersion: 1, amountUnit: 1, amount: 1, amountPaise: 1, transportAmount: 1, customFees: 1,
    }).toArray() : [];
    const transactionClass = transactionDocs.map((row) => {
      if ((row.financialSchemaVersion == null || row.financialSchemaVersion === 1) && (row.amountUnit == null || row.amountUnit === 'LEGACY_RUPEES')) return { id: String(row._id), version: 'LEGACY_RUPEES', reason: 'LEGACY_UNIT_OR_VERSION' };
      const invalidVersion = row.financialSchemaVersion !== 2 || row.amountUnit !== 'PAISE';
      const invalidIdentity = !/^[a-f0-9]{24}$/i.test(String(row.student || '')) || !/^[a-f0-9]{24}$/i.test(String(row.academicSession || ''));
      const invalidPaise = !Number.isSafeInteger(row.amountPaise) || row.amountPaise <= 0;
      const legacyAmounts = Number(row.amount || 0) !== 0 || Number(row.transportAmount || 0) !== 0 || (row.customFees || []).some((item) => Number(item.amount || 0) !== 0);
      return { id: String(row._id), version: invalidVersion || invalidIdentity || invalidPaise || legacyAmounts ? 'MIXED_OR_INVALID' : 'V2_PAISE', reason: invalidVersion ? 'INCOMPLETE_V2_VERSION_MARKERS' : invalidIdentity ? 'V2_SESSION_OR_STUDENT_REFERENCE_MISSING' : invalidPaise ? 'INVALID_AMOUNT_PAISE' : legacyAmounts ? 'LEGACY_RUPEE_FIELDS_PRESENT' : 'V2_TRANSACTION' };
    });
    const groupCounts = (rows, field) => rows.reduce((acc, row) => { acc[row[field]] = (acc[row[field]] || 0) + 1; return acc; }, {});
    const ledgerCounts = groupCounts(affectedLedgers, 'version');
    const waiverCounts = groupCounts(waiverClass, 'version');
    const transactionCounts = groupCounts(transactionClass, 'version');
    const summary = {
      database: db.databaseName,
      readOnly: true,
      collections: Object.fromEntries(['feeledgers', 'feetransactions', 'feewaivers', 'feesettlements', 'paymentallocations', 'paymentreversals', 'feeAuditLogs'.toLowerCase()].map((name) => [name, names.has(name)])),
      ledgerCounts: { total: ledgers.length, ...ledgerCounts },
      waiverCounts: { total: waiverDocs.length, ...waiverCounts },
      transactionCounts: { total: transactionDocs.length, ...transactionCounts },
      settlementCount: await count('feesettlements'),
      paymentAllocationCount: await count('paymentallocations'),
      paymentReversalCount: await count('paymentreversals'),
      affectedLedgerIds: affectedLedgers.filter((row) => row.version !== 'V2_PAISE').map(({ ledgerId, academicYear, version, reason, legacyTransactionCount }) => ({ ledgerId, academicYear, version, reason, legacyTransactionCount })),
      affectedWaiverIds: waiverClass.filter((row) => row.version === 'MIXED_OR_INVALID').map(({ id, reason }) => ({ id, reason })),
      affectedTransactionIds: transactionClass.filter((row) => row.version === 'MIXED_OR_INVALID').map(({ id, reason }) => ({ id, reason })),
    };
    console.log(JSON.stringify(summary, null, 2));
    console.log('NO_DOCUMENT_WRITES=true');
    console.log('NO_INDEX_CREATION=true');
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})().catch((error) => { console.error('PHASE_05_1_COMPATIBILITY_AUDIT_FAILED:', error.message); process.exitCode = 1; });
