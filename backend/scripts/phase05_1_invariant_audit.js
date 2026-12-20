require('dotenv').config();
const mongoose = require('mongoose');
const { classifyFeeLedger } = require('../services/financialLedgerVersion');

const isLoopbackMongoUri = (value) => {
  try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(value).hostname); }
  catch (_) { return false; }
};

(async () => {
  const uri = process.env.PHASE_05_1_AUDIT_URI || process.env.MONGO_URI;
  if (!uri || !isLoopbackMongoUri(uri)) throw new Error('Read-only invariant audit refused: MongoDB URI must point to localhost.');
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const db = mongoose.connection.db;
    const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name));
    const read = async (collection, filter = {}, projection = {}) => names.has(collection)
      ? db.collection(collection).find(filter).project(projection).toArray() : [];
    const [ledgers, allocations, waivers, settlements, auditLogs, transactions] = await Promise.all([
      read('feeledgers', {}, { _id: 1, studentId: 1, academicYear: 1, academicSession: 1, financialSchemaVersion: 1, amountUnit: 1, feeItems: 1, totalFeePaise: 1, totalPaidPaise: 1, totalDiscountPaise: 1, totalWaivedPaise: 1, outstandingPaise: 1, monthlyFees: 1, customFees: 1, totalFee: 1, totalPaid: 1, pendingAmount: 1 }),
      read('paymentallocations', {}, { _id: 1, feeLedger: 1, feeItemKey: 1, allocatedAmountPaise: 1, status: 1, reversalOf: 1 }),
      read('feewaivers', {}, { _id: 1, amountUnit: 1, approvalStatus: 1, waivedAmountPaise: 1, relatedFeeLedger: 1 }),
      read('feesettlements', {}, { _id: 1, status: 1, amountPaise: 1, approvedAmountPaise: 1, feeLedger: 1, auditLog: 1 }),
      read('feeauditlogs', {}, { _id: 1, action: 1, feeLedger: 1, metadata: 1, previousValues: 1, updatedValues: 1 }),
      read('feetransactions', {}, { _id: 1, financialSchemaVersion: 1, amountUnit: 1, amount: 1, amountPaise: 1, academicYear: 1 }),
    ]);
    const v2Ledgers = ledgers.filter((row) => row.financialSchemaVersion === 2 || row.amountUnit === 'PAISE');
    const ledgerIssues = [];
    const allocationMap = new Map();
    for (const row of allocations) {
      const key = String(row.feeLedger) + '|' + String(row.feeItemKey);
      if (!allocationMap.has(key)) allocationMap.set(key, { allocated: 0, reversed: 0 });
      const current = allocationMap.get(key);
      if (row.status === 'ALLOCATED' && !row.reversalOf) current.allocated += row.allocatedAmountPaise || 0;
      if (row.status === 'REVERSED' && row.reversalOf) current.reversed += row.allocatedAmountPaise || 0;
    }
    const auditWaiverIds = new Set(auditLogs.filter((row) => row.action === 'FEE_WAIVER_APPLIED').map((row) => String(row.metadata?.waiverId)));
    const auditSettlementIds = new Set(auditLogs.filter((row) => row.action === 'FEE_SETTLEMENT_APPLIED').map((row) => String(row.metadata?.settlementId)));
    for (const ledger of v2Ledgers) {
      const classification = classifyFeeLedger(ledger);
      if (classification.version !== 'V2_PAISE') {
        ledgerIssues.push({ ledgerId: String(ledger._id), issue: classification.reason });
        continue;
      }
      for (const item of ledger.feeItems || []) {
        const values = [item.amountPaise, item.discountPaise, item.waivedAmountPaise, item.paidAmountPaise, item.outstandingAmountPaise];
        if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) ledgerIssues.push({ ledgerId: String(ledger._id), feeItemKey: item.itemKey, issue: 'NEGATIVE_OR_NON_INTEGER_PAISE' });
        if (item.waivedAmountPaise > item.amountPaise - item.discountPaise - item.paidAmountPaise) ledgerIssues.push({ ledgerId: String(ledger._id), feeItemKey: item.itemKey, issue: 'WAIVER_EXCEEDS_ELIGIBLE_OUTSTANDING' });
        const allocated = allocationMap.get(String(ledger._id) + '|' + String(item.itemKey)) || { allocated: 0, reversed: 0 };
        const netAllocated = allocated.allocated - allocated.reversed;
        if (!Number.isSafeInteger(netAllocated) || netAllocated < 0 || netAllocated !== item.paidAmountPaise) {
          ledgerIssues.push({ ledgerId: String(ledger._id), feeItemKey: item.itemKey, issue: 'PAYMENT_ALLOCATION_LEDGER_MISMATCH', netAllocated, paidAmountPaise: item.paidAmountPaise });
        }
        for (const application of item.waiverApplications || []) {
          if (!auditWaiverIds.has(String(application.waiver))) ledgerIssues.push({ ledgerId: String(ledger._id), feeItemKey: item.itemKey, issue: 'WAIVER_APPLICATION_WITHOUT_APPLIED_AUDIT', waiverId: String(application.waiver) });
        }
        for (const application of item.settlementApplications || []) {
          if (!auditSettlementIds.has(String(application.settlement))) ledgerIssues.push({ ledgerId: String(ledger._id), feeItemKey: item.itemKey, issue: 'SETTLEMENT_APPLICATION_WITHOUT_APPLIED_AUDIT', settlementId: String(application.settlement) });
        }
      }
    }
    const legacyLedgerCount = ledgers.filter((row) => row.financialSchemaVersion !== 2 && row.amountUnit !== 'PAISE').length;
    const legacyTransactionCount = transactions.filter((row) => (row.financialSchemaVersion == null || row.financialSchemaVersion === 1) && (row.amountUnit == null || row.amountUnit === 'LEGACY_RUPEES')).length;
    const legacyWaiverCount = waivers.filter((row) => row.amountUnit !== 'PAISE').length;
    const appliedWaivers = waivers.filter((row) => row.amountUnit === 'PAISE' && row.approvalStatus === 'APPLIED');
    const appliedSettlements = settlements.filter((row) => row.status === 'APPLIED');
    const missingWaiverAudits = appliedWaivers.filter((row) => !auditWaiverIds.has(String(row._id))).map((row) => String(row._id));
    const missingSettlementAudits = appliedSettlements.filter((row) => !row.auditLog || !auditSettlementIds.has(String(row._id))).map((row) => String(row._id));
    const result = {
      database: db.databaseName,
      readOnly: true,
      ledgerCounts: { total: ledgers.length, legacyRupees: legacyLedgerCount, v2Markers: v2Ledgers.length, v2Verified: v2Ledgers.filter((row) => classifyFeeLedger(row).version === 'V2_PAISE').length },
      transactionCounts: { total: transactions.length, legacyRupees: legacyTransactionCount, v2Markers: transactions.length - legacyTransactionCount },
      waiverCounts: { total: waivers.length, legacyRupees: legacyWaiverCount, v2Paise: waivers.length - legacyWaiverCount, appliedV2: appliedWaivers.length, missingAppliedAuditIds: missingWaiverAudits },
      settlementCounts: { total: settlements.length, applied: appliedSettlements.length, missingAppliedAuditIds: missingSettlementAudits },
      paymentAllocationCount: allocations.length,
      financialInvariantIssueCount: ledgerIssues.length,
      financialInvariantIssues: ledgerIssues,
      appliedWaiverTotalPaise: appliedWaivers.reduce((sum, row) => sum + (row.waivedAmountPaise || 0), 0),
      appliedSettlementTotalPaise: appliedSettlements.reduce((sum, row) => sum + (row.approvedAmountPaise || row.amountPaise || 0), 0),
      legacyHistoryVisibility: { legacyLedgers: legacyLedgerCount, legacyTransactions: legacyTransactionCount, legacyWaivers: legacyWaiverCount },
    };
    console.log(JSON.stringify(result, null, 2));
    console.log('NO_DOCUMENT_WRITES=true');
    console.log('NO_INDEX_CREATION=true');
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  }
})().catch((error) => { console.error('PHASE_05_1_INVARIANT_AUDIT_FAILED:', error.message); process.exitCode = 1; });
