const LEGACY_RUPEE_FIELDS = ['totalFee', 'totalPaid', 'pendingAmount'];
const PAISE_TOTAL_FIELDS = ['totalFeePaise', 'totalPaidPaise', 'totalDiscountPaise', 'totalWaivedPaise', 'outstandingPaise'];
const ITEM_PAISE_FIELDS = ['amountPaise', 'discountPaise', 'waivedAmountPaise', 'paidAmountPaise', 'outstandingAmountPaise'];
const isObjectId = (value) => Boolean(value && (/^[a-f0-9]{24}$/i.test(String(value)) || value._bsontype === 'ObjectId'));

const hasLegacyFinancialData = (ledger) => {
  if (!ledger) return false;
  const legacyArraysPresent =
    (Array.isArray(ledger.monthlyFees) && ledger.monthlyFees.length > 0) ||
    (Array.isArray(ledger.customFees) && ledger.customFees.length > 0);
  const legacyTotalsPresent = LEGACY_RUPEE_FIELDS.some((field) => {
    const value = ledger[field];
    return value != null && Number(value) !== 0;
  });
  return legacyArraysPresent || legacyTotalsPresent;
};

const classifyFeeLedger = (ledger) => {
  if (!ledger || typeof ledger !== 'object') {
    return { version: 'MIXED_OR_INVALID', reason: 'LEDGER_MISSING' };
  }

  const version = ledger.financialSchemaVersion;
  const unit = ledger.amountUnit;
  const items = ledger.feeItems;
  const hasV2Markers = version === 2 || unit === 'PAISE' ||
    PAISE_TOTAL_FIELDS.some((field) => ledger[field] != null) ||
    (Array.isArray(items) && items.length > 0);
  const hasLegacy = hasLegacyFinancialData(ledger);

  if (!hasV2Markers) {
    if ((version == null || version === 1) && (unit == null || unit === 'LEGACY_RUPEES')) {
      return { version: 'LEGACY_RUPEES', reason: 'LEGACY_ONLY' };
    }
    return { version: 'MIXED_OR_INVALID', reason: 'UNKNOWN_VERSION_MARKERS' };
  }

  if (version !== 2 || unit !== 'PAISE' || !Array.isArray(items)) {
    return { version: 'MIXED_OR_INVALID', reason: 'INCOMPLETE_V2_VERSION_MARKERS' };
  }
  if (!isObjectId(ledger.studentId) || !isObjectId(ledger.academicSession)) {
    return { version: 'MIXED_OR_INVALID', reason: 'V2_SESSION_OR_STUDENT_REFERENCE_MISSING' };
  }
  if (hasLegacy) {
    return { version: 'MIXED_OR_INVALID', reason: 'LEGACY_RUPEE_FIELDS_PRESENT' };
  }

  const seenKeys = new Set();
  const totals = { amountPaise: 0, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 0 };
  for (const item of items) {
    if (!item || typeof item.itemKey !== 'string' || !item.itemKey.trim() ||
        typeof item.billingMonth !== 'string' || !item.billingMonth.trim() ||
        !isObjectId(item.feeHead) || seenKeys.has(item.itemKey)) {
      return { version: 'MIXED_OR_INVALID', reason: 'INVALID_FEE_ITEM_IDENTITY' };
    }
    seenKeys.add(item.itemKey);
    for (const field of ITEM_PAISE_FIELDS) {
      const value = item[field];
      if (!Number.isSafeInteger(value) || value < 0) {
        return { version: 'MIXED_OR_INVALID', reason: 'INVALID_FEE_ITEM_PAISE_VALUE' };
      }
      totals[field] += value;
      if (!Number.isSafeInteger(totals[field])) {
        return { version: 'MIXED_OR_INVALID', reason: 'PAISE_TOTAL_OVERFLOW' };
      }
    }
    if (item.amountPaise - item.discountPaise - item.waivedAmountPaise - item.paidAmountPaise !== item.outstandingAmountPaise) {
      return { version: 'MIXED_OR_INVALID', reason: 'FEE_ITEM_BALANCE_MISMATCH' };
    }
  }

  const ledgerTotals = {
    totalFeePaise: totals.amountPaise,
    totalDiscountPaise: totals.discountPaise,
    totalWaivedPaise: totals.waivedAmountPaise,
    totalPaidPaise: totals.paidAmountPaise,
    outstandingPaise: totals.outstandingAmountPaise,
  };
  for (const [field, expected] of Object.entries(ledgerTotals)) {
    if (!Number.isSafeInteger(ledger[field]) || ledger[field] < 0 || ledger[field] !== expected) {
      return { version: 'MIXED_OR_INVALID', reason: 'LEDGER_PAISE_TOTAL_MISMATCH:' + field };
    }
  }
  return { version: 'V2_PAISE', reason: 'VERIFIED_V2_ONLY' };
};

module.exports = { classifyFeeLedger, hasLegacyFinancialData };
