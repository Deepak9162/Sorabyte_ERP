const ACADEMIC_MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
];

export const getLegacyBackDueRows = (monthlyBreakdown, selectedMonths, includeTransport = true) => {
  if (!Array.isArray(monthlyBreakdown) || !Array.isArray(selectedMonths) || selectedMonths.length === 0) return [];
  const selectedIndexes = selectedMonths.map((month) => ACADEMIC_MONTH_ORDER.indexOf(month)).filter((index) => index >= 0);
  if (!selectedIndexes.length) return [];
  const earliestSelectedIndex = Math.min(...selectedIndexes);

  return [...monthlyBreakdown]
    .filter((entry) => ACADEMIC_MONTH_ORDER.indexOf(entry.month) >= 0 &&
      ACADEMIC_MONTH_ORDER.indexOf(entry.month) < earliestSelectedIndex)
    .sort((a, b) => ACADEMIC_MONTH_ORDER.indexOf(a.month) - ACADEMIC_MONTH_ORDER.indexOf(b.month))
    .flatMap((entry) => {
      const rows = [];
      if (['DUE', 'PARTIAL'].includes(entry.status)) {
        const due = Math.max(0, Number(entry.pending ?? (Number(entry.amount || 0) - Number(entry.paidAmount || 0))) || 0);
        if (due > 0) rows.push({ month: entry.month, kind: 'TUITION', amount: due });
      }
      if (includeTransport && ['DUE', 'PARTIAL'].includes(entry.transportStatus)) {
        const due = Math.max(0, Number(entry.transportPending ?? (Number(entry.transportAmount || 0) - Number(entry.transportPaidAmount || 0))) || 0);
        if (due > 0) rows.push({ month: entry.month, kind: 'TRANSPORT', amount: due });
      }
      return rows;
    });
};
