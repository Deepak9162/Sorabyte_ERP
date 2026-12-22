const ACADEMIC_MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
];

const money = (value) => {
  const amount = Number(value || 0);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
};

/**
 * Returns unpaid tuition/transport components before the earliest selected month.
 * Values are derived from the persisted ledger snapshot, never from class defaults.
 */
function normalizeLegacyTuitionEntry(entry, finalTuitionFee) {
  const paidAmount = money(entry?.paidAmount);
  const billedAmount = money(entry?.amount);
  const standardAmount = money(finalTuitionFee);

  if (entry?.status === 'PAID' && paidAmount > 0 && paidAmount + 0.005 < billedAmount) {
    // Legacy records can have a stale PAID label while retaining an unpaid balance.
    return {
      amount: Math.max(standardAmount, billedAmount, paidAmount),
      status: 'PARTIAL',
      modified: true,
    };
  }

  if (entry?.status === 'PAID' && paidAmount > 0) {
    return { amount: paidAmount, status: 'PAID', modified: billedAmount !== paidAmount };
  }

  if (entry?.status === 'PARTIAL') {
    const amount = Math.max(standardAmount, paidAmount);
    return { amount, status: 'PARTIAL', modified: billedAmount !== amount };
  }

  return {
    amount: standardAmount,
    status: entry?.status,
    modified: billedAmount !== standardAmount,
  };
}

function getLegacyBackDueRows(monthlyFees, selectedMonths, includeTransport = true) {
  if (!Array.isArray(monthlyFees) || !Array.isArray(selectedMonths) || selectedMonths.length === 0) return [];
  const selectedIndexes = selectedMonths
    .map((month) => ACADEMIC_MONTH_ORDER.indexOf(month))
    .filter((index) => index >= 0);
  if (!selectedIndexes.length) return [];
  const earliestSelectedIndex = Math.min(...selectedIndexes);

  return [...monthlyFees]
    .filter((entry) => ACADEMIC_MONTH_ORDER.indexOf(entry.month) >= 0 &&
      ACADEMIC_MONTH_ORDER.indexOf(entry.month) < earliestSelectedIndex)
    .sort((a, b) => ACADEMIC_MONTH_ORDER.indexOf(a.month) - ACADEMIC_MONTH_ORDER.indexOf(b.month))
    .flatMap((entry) => {
      const rows = [];
      if (entry.status !== 'EXEMPTED') {
        const tuitionDue = money(money(entry.amount) - money(entry.paidAmount));
        if (tuitionDue > 0) rows.push({ month: entry.month, kind: 'TUITION', amount: tuitionDue });
      }
      if (includeTransport && entry.transportStatus !== 'EXEMPTED') {
        const transportDue = money(money(entry.transportAmount) - money(entry.transportPaidAmount));
        if (transportDue > 0) rows.push({ month: entry.month, kind: 'TRANSPORT', amount: transportDue });
      }
      return rows;
    });
}

function getLegacyBackDueMonthNames(monthlyFees, selectedMonths, includeTransport = true) {
  return [...new Set(getLegacyBackDueRows(monthlyFees, selectedMonths, includeTransport).map((row) => row.month))];
}

module.exports = { ACADEMIC_MONTH_ORDER, getLegacyBackDueRows, getLegacyBackDueMonthNames, normalizeLegacyTuitionEntry };
