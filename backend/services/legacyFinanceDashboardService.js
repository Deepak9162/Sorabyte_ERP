/**
 * Legacy Finance Dashboard Service (Read-Only)
 *
 * Strictly scoped to LEGACY_RUPEES records:
 *   financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' }
 *
 * Never mutates, repairs, or normalizes historical records.
 * Never fabricates expected amounts when a student lacks a legacy ledger.
 * Uses Asia/Kolkata calendar boundaries for payment month grouping.
 */

const mongoose = require('mongoose');
const Student = require('../models/Student');
const Class = require('../models/Class');
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');

const ACADEMIC_MONTHS = [
  { name: 'April', monthNum: 4, yearOffset: 0 },
  { name: 'May', monthNum: 5, yearOffset: 0 },
  { name: 'June', monthNum: 6, yearOffset: 0 },
  { name: 'July', monthNum: 7, yearOffset: 0 },
  { name: 'August', monthNum: 8, yearOffset: 0 },
  { name: 'September', monthNum: 9, yearOffset: 0 },
  { name: 'October', monthNum: 10, yearOffset: 0 },
  { name: 'November', monthNum: 11, yearOffset: 0 },
  { name: 'December', monthNum: 12, yearOffset: 0 },
  { name: 'January', monthNum: 1, yearOffset: 1 },
  { name: 'February', monthNum: 2, yearOffset: 1 },
  { name: 'March', monthNum: 3, yearOffset: 1 },
];

const MONTH_META_BY_NAME = new Map(ACADEMIC_MONTHS.map((m) => [m.name, m]));
const LEGACY_FILTER = { financialSchemaVersion: { $ne: 2 }, amountUnit: { $ne: 'PAISE' } };

const indiaPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const getIndiaDateParts = (date) => {
  const parts = indiaPartsFormatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return { year: map.year, month: map.month, day: map.day };
};

const getIndiaPeriodKey = (date) => {
  const { year, month } = getIndiaDateParts(date);
  return `${year}-${String(month).padStart(2, '0')}`;
};

const indiaEndOfDayBoundary = (year, monthNum, day) => {
  const clampedDay = Math.max(1, Math.min(28, Number(day) || 10));
  const mm = String(monthNum).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return new Date(`${year}-${mm}-${dd}T23:59:59.999+05:30`);
};

const parseAcademicYear = (academicYear) => {
  const raw = String(academicYear || '').trim();
  const match = raw.match(/^(\d{4})-(\d{4})$/);
  if (!match) {
    const err = new Error('academicYear must be in YYYY-YYYY format (e.g. 2026-2027)');
    err.statusCode = 400;
    throw err;
  }
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (endYear !== startYear + 1) {
    const err = new Error('academicYear end year must be exactly one year after start year');
    err.statusCode = 400;
    throw err;
  }
  return { academicYear: raw, startYear, endYear };
};

const roundRupees = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const classifyMonthReportingStatus = ({ expected, collected, isFuturePeriod }) => {
  if (expected <= 0) {
    return collected > 0 ? 'NO_EXPECTED_WITH_COLLECTION' : 'NO_EXPECTED';
  }
  if (collected <= 0) {
    return isFuturePeriod ? 'FUTURE' : 'NO_COLLECTION';
  }
  if (collected < expected) return 'PARTIAL';
  return 'FULLY_COLLECTED';
};

/**
 * Pure aggregation function so unit tests can verify every formula directly
 * without touching any database.
 */
const computeLegacyDashboard = ({
  academicYear,
  startYear,
  classId = null,
  className = null,
  dueDateDay = 10,
  now = new Date(),
  students = [],
  ledgers = [],
  transactions = [],
}) => {
  const safeDueDay = Math.max(1, Math.min(28, Number(dueDateDay) || 10));
  const currentPeriodKey = getIndiaPeriodKey(now);

  const ledgerByStudentId = new Map();
  let duplicateLedgerCount = 0;
  for (const ledger of ledgers) {
    const key = String(ledger.studentId);
    if (ledgerByStudentId.has(key)) {
      duplicateLedgerCount += 1;
      continue;
    }
    ledgerByStudentId.set(key, ledger);
  }

  const studentIdSet = new Set(students.map((s) => String(s._id)));
  const monthlyExpectedMap = new Map();
  const monthlyCollectedMap = new Map();
  const monthlyPaymentCountMap = new Map();
  const validPeriodKeys = new Set();

  for (const m of ACADEMIC_MONTHS) {
    const periodKey = `${startYear + m.yearOffset}-${String(m.monthNum).padStart(2, '0')}`;
    validPeriodKeys.add(periodKey);
    monthlyExpectedMap.set(m.name, 0);
    monthlyCollectedMap.set(periodKey, 0);
    monthlyPaymentCountMap.set(periodKey, 0);
  }

  let ledgersFoundCount = 0;
  let missingLedgerCount = 0;
  let withDueCount = 0;
  let withoutDueCount = 0;
  let totalBilled = 0;
  let outstandingAmount = 0;
  let upcomingCollection = 0;
  let ledgerOverpaidAnomalyCount = 0;
  let negativeLedgerValueCount = 0;

  for (const student of students) {
    const ledger = ledgerByStudentId.get(String(student._id));
    if (!ledger) {
      missingLedgerCount += 1;
      continue;
    }
    ledgersFoundCount += 1;

    let studentOutstanding = 0;

    for (const item of ledger.monthlyFees || []) {
      const meta = MONTH_META_BY_NAME.get(item.month);
      if (!meta) continue;

      const rawTuitionAmt = Number(item.amount || 0);
      const rawTuitionPaid = Number(item.paidAmount || 0);
      const rawTransportAmt = Number(item.transportAmount || 0);
      const rawTransportPaid = Number(item.transportPaidAmount || 0);

      if (rawTuitionAmt < 0 || rawTuitionPaid < 0 || rawTransportAmt < 0 || rawTransportPaid < 0) {
        negativeLedgerValueCount += 1;
      }

      const tuitionExpected = item.status === 'EXEMPTED' ? 0 : Math.max(0, rawTuitionAmt);
      const transportExpected = item.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, rawTransportAmt);
      const tuitionPaid = Math.max(0, rawTuitionPaid);
      const transportPaid = Math.max(0, rawTransportPaid);

      if ((item.status !== 'EXEMPTED' && tuitionPaid > tuitionExpected) ||
          (item.transportStatus !== 'EXEMPTED' && transportPaid > transportExpected)) {
        ledgerOverpaidAnomalyCount += 1;
      }

      const monthExpected = tuitionExpected + transportExpected;
      const monthPending =
        (item.status === 'EXEMPTED' ? 0 : Math.max(0, tuitionExpected - tuitionPaid)) +
        (item.transportStatus === 'EXEMPTED' ? 0 : Math.max(0, transportExpected - transportPaid));

      totalBilled += monthExpected;
      monthlyExpectedMap.set(item.month, (monthlyExpectedMap.get(item.month) || 0) + monthExpected);

      const monthYear = startYear + meta.yearOffset;
      const dueBoundary = indiaEndOfDayBoundary(monthYear, meta.monthNum, safeDueDay);
      if (now >= dueBoundary) {
        outstandingAmount += monthPending;
      } else {
        upcomingCollection += monthPending;
      }
      studentOutstanding += monthPending;
    }

    for (const cf of ledger.customFees || []) {
      const rawAmt = Number(cf.amount || 0);
      const rawPaid = Number(cf.paidAmount || 0);
      if (rawAmt < 0 || rawPaid < 0) negativeLedgerValueCount += 1;
      const expected = Math.max(0, rawAmt);
      const paid = Math.max(0, rawPaid);
      if (paid > expected) ledgerOverpaidAnomalyCount += 1;
      const pending = Math.max(0, expected - paid);
      totalBilled += expected;
      outstandingAmount += pending;
      studentOutstanding += pending;
    }

    if (studentOutstanding > 0) {
      withDueCount += 1;
    } else {
      withoutDueCount += 1;
    }
  }

  let totalCollected = 0;
  let paidTransactionCount = 0;
  let pendingTransactionCount = 0;
  let failedTransactionCount = 0;
  let missingPaymentDateCount = 0;
  let outOfSessionPaymentCount = 0;
  let outOfSessionCollected = 0;

  for (const tx of transactions) {
    if (classId && !studentIdSet.has(String(tx.student))) continue;

    if (tx.status === 'Pending') {
      pendingTransactionCount += 1;
      continue;
    }
    if (tx.status === 'Failed') {
      failedTransactionCount += 1;
      continue;
    }
    if (tx.status !== 'Paid') continue;

    const amount = Number(tx.amount || 0);
    if (!Number.isFinite(amount) || amount < 0) continue;

    totalCollected += amount;
    paidTransactionCount += 1;

    const effectiveDate = tx.paymentDate ? new Date(tx.paymentDate) : (tx.createdAt ? new Date(tx.createdAt) : null);
    if (!tx.paymentDate) missingPaymentDateCount += 1;
    if (!effectiveDate || Number.isNaN(effectiveDate.getTime())) continue;

    const periodKey = getIndiaPeriodKey(effectiveDate);
    if (validPeriodKeys.has(periodKey)) {
      monthlyCollectedMap.set(periodKey, (monthlyCollectedMap.get(periodKey) || 0) + amount);
      monthlyPaymentCountMap.set(periodKey, (monthlyPaymentCountMap.get(periodKey) || 0) + 1);
    } else {
      outOfSessionPaymentCount += 1;
      outOfSessionCollected += amount;
    }
  }

  const monthlyData = ACADEMIC_MONTHS.map((m) => {
    const year = startYear + m.yearOffset;
    const periodKey = `${year}-${String(m.monthNum).padStart(2, '0')}`;
    const expected = roundRupees(monthlyExpectedMap.get(m.name) || 0);
    const collected = roundRupees(monthlyCollectedMap.get(periodKey) || 0);
    const isFuturePeriod = periodKey > currentPeriodKey;
    const collectionRatio = expected > 0 ? roundRupees((collected / expected) * 100) : null;
    const reportingStatus = classifyMonthReportingStatus({ expected, collected, isFuturePeriod });

    return {
      month: m.name,
      periodKey,
      expected,
      collected,
      totalCollected: collected,
      paymentCount: monthlyPaymentCountMap.get(periodKey) || 0,
      collectionRatio,
      isFuturePeriod,
      reportingStatus,
    };
  });

  const anomalies = [];
  if (missingLedgerCount > 0) {
    anomalies.push({
      code: 'MISSING_LEGACY_LEDGER',
      severity: 'warning',
      count: missingLedgerCount,
      message: `${missingLedgerCount} active student(s) have no legacy FeeLedger for ${academicYear}. Their expected fees are excluded rather than fabricated.`,
    });
  }
  if (duplicateLedgerCount > 0) {
    anomalies.push({
      code: 'DUPLICATE_LEGACY_LEDGER',
      severity: 'error',
      count: duplicateLedgerCount,
      message: `${duplicateLedgerCount} duplicate legacy FeeLedger record(s) found for ${academicYear}. Only the first record per student was counted.`,
    });
  }
  if (ledgerOverpaidAnomalyCount > 0) {
    anomalies.push({
      code: 'LEDGER_PAID_EXCEEDS_BILLED',
      severity: 'warning',
      count: ledgerOverpaidAnomalyCount,
      message: `${ledgerOverpaidAnomalyCount} ledger line item(s) have paid amount exceeding billed amount.`,
    });
  }
  if (negativeLedgerValueCount > 0) {
    anomalies.push({
      code: 'NEGATIVE_LEDGER_VALUE',
      severity: 'error',
      count: negativeLedgerValueCount,
      message: `${negativeLedgerValueCount} ledger line item(s) contain negative monetary values.`,
    });
  }
  if (missingPaymentDateCount > 0) {
    anomalies.push({
      code: 'MISSING_PAYMENT_DATE',
      severity: 'info',
      count: missingPaymentDateCount,
      message: `${missingPaymentDateCount} Paid transaction(s) lacked paymentDate and were grouped by createdAt (Asia/Kolkata).`,
    });
  }
  if (outOfSessionPaymentCount > 0) {
    anomalies.push({
      code: 'OUT_OF_SESSION_PAYMENT_DATE',
      severity: 'info',
      count: outOfSessionPaymentCount,
      message: `${outOfSessionPaymentCount} Paid transaction(s) totaling ₹${roundRupees(outOfSessionCollected)} have payment dates outside ${academicYear} (April–March) and are included in totalCollected only.`,
    });
  }

  return {
    ledgerScope: 'LEGACY_RUPEES',
    academicYear,
    classId: classId ? String(classId) : null,
    className: className || null,
    timezone: 'Asia/Kolkata',
    dueDateDay: safeDueDay,
    generatedAt: now.toISOString(),
    studentCount: students.length,
    ledgersFoundCount,
    missingLedgerCount,
    withDueCount,
    withoutDueCount,
    unknownDueStatusCount: missingLedgerCount,
    totalBilled: roundRupees(totalBilled),
    totalCollected: roundRupees(totalCollected),
    outstandingAmount: roundRupees(outstandingAmount),
    upcomingCollection: roundRupees(upcomingCollection),
    expectedYearlyRevenue: ledgersFoundCount > 0 ? roundRupees(totalBilled) : null,
    expectedRevenueSupported: ledgersFoundCount > 0,
    paidTransactionCount,
    pendingTransactionCount,
    failedTransactionCount,
    outOfSessionPaymentCount,
    outOfSessionCollected: roundRupees(outOfSessionCollected),
    monthlyData,
    anomalies,
    formulas: {
      totalBilled: 'SUM(non-exempt tuition + transport monthly fees + custom fees) from legacy FeeLedger for academicYear',
      expectedYearlyRevenue: 'Equal to totalBilled when at least one legacy FeeLedger exists; null otherwise (never estimated)',
      totalCollected: 'SUM(amount) from legacy FeeTransaction where status="Paid" and academicYear matches',
      outstandingAmount: 'SUM(pending amount for monthly fee items with dueDate <= now IST + unpaid custom fees) from legacy FeeLedger',
      upcomingCollection: 'SUM(pending amount for monthly fee items with dueDate > now IST) from legacy FeeLedger',
      monthlyCollection: 'SUM(amount) of Paid legacy FeeTransaction grouped by paymentDate (fallback createdAt) in Asia/Kolkata calendar month',
      collectionRatio: 'expected > 0 ? (collected / expected) * 100 : null (never 100% for empty denominator)',
    },
  };
};

const getLegacyDashboard = async ({ academicYear, classId } = {}) => {
  const parsed = parseAcademicYear(academicYear);
  let targetClass = null;

  if (classId) {
    if (!mongoose.isValidObjectId(classId)) {
      const err = new Error('Invalid classId');
      err.statusCode = 400;
      throw err;
    }
    targetClass = await Class.findById(classId).select('_id name').lean();
    if (!targetClass) {
      const err = new Error('Selected class was not found');
      err.statusCode = 404;
      throw err;
    }
  }

  const feeService = require('./feeService');
  const dueDateDay = await feeService.getMonthlyFeeDueDate();

  const studentQuery = { status: 'Active' };
  if (targetClass) studentQuery.class = targetClass._id;

  const students = await Student.find(studentQuery).select('_id class className rollNumber').lean();
  const studentIds = students.map((s) => s._id);

  const ledgerQuery = {
    academicYear: parsed.academicYear,
    ...LEGACY_FILTER,
  };
  if (targetClass) {
    ledgerQuery.studentId = { $in: studentIds };
  }

  const txQuery = {
    academicYear: parsed.academicYear,
    ...LEGACY_FILTER,
  };
  if (targetClass) {
    txQuery.student = { $in: studentIds };
  }

  const [ledgers, transactions] = await Promise.all([
    FeeLedger.find(ledgerQuery)
      .select('studentId academicYear monthlyFees customFees totalFee totalPaid pendingAmount')
      .lean(),
    FeeTransaction.find(txQuery)
      .select('student amount status paymentDate createdAt academicYear')
      .lean(),
  ]);

  return computeLegacyDashboard({
    academicYear: parsed.academicYear,
    startYear: parsed.startYear,
    classId: targetClass ? targetClass._id : null,
    className: targetClass ? targetClass.name : null,
    dueDateDay,
    now: new Date(),
    students,
    ledgers,
    transactions,
  });
};

module.exports = {
  ACADEMIC_MONTHS,
  parseAcademicYear,
  getIndiaPeriodKey,
  computeLegacyDashboard,
  getLegacyDashboard,
};
