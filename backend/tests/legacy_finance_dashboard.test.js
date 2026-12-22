const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseAcademicYear,
  getIndiaPeriodKey,
  computeLegacyDashboard,
} = require('../services/legacyFinanceDashboardService');

test('parseAcademicYear validates YYYY-YYYY contiguous academic years', () => {
  assert.deepEqual(parseAcademicYear('2026-2027'), {
    academicYear: '2026-2027',
    startYear: 2026,
    endYear: 2027,
  });
  assert.throws(() => parseAcademicYear('2026-2028'), /exactly one year/);
  assert.throws(() => parseAcademicYear('invalid'), /YYYY-YYYY/);
  assert.throws(() => parseAcademicYear(''), /YYYY-YYYY/);
});

test('getIndiaPeriodKey respects Asia/Kolkata month boundary across UTC midnight', () => {
  // 2026-04-30T19:00:00Z is 2026-05-01T00:30:00+05:30 in IST -> May 2026
  const istMay = new Date('2026-04-30T19:00:00.000Z');
  assert.equal(getIndiaPeriodKey(istMay), '2026-05');

  // 2026-04-30T18:29:59Z is 2026-04-30T23:59:59+05:30 in IST -> April 2026
  const istApril = new Date('2026-04-30T18:29:59.000Z');
  assert.equal(getIndiaPeriodKey(istApril), '2026-04');
});

test('computeLegacyDashboard computes billed, collected, outstanding, upcoming, and ratios accurately', () => {
  const s1 = { _id: 's1' };
  const s2 = { _id: 's2' };
  const s3 = { _id: 's3' }; // missing ledger -> flagged, NOT fabricated

  const ledgers = [
    {
      studentId: 's1',
      monthlyFees: [
        { month: 'April', amount: 1000, paidAmount: 1000, status: 'PAID', transportAmount: 500, transportPaidAmount: 500, transportStatus: 'PAID' },
        { month: 'May', amount: 1000, paidAmount: 400, status: 'PARTIAL', transportAmount: 500, transportPaidAmount: 0, transportStatus: 'DUE' },
        { month: 'June', amount: 1000, paidAmount: 0, status: 'UPCOMING', transportAmount: 0, transportPaidAmount: 0, transportStatus: 'EXEMPTED' },
      ],
      customFees: [
        { name: 'Exam Fee', amount: 250, paidAmount: 0 },
      ],
    },
    {
      studentId: 's2',
      monthlyFees: [
        { month: 'April', amount: 1200, paidAmount: 1200, status: 'PAID', transportAmount: 0, transportPaidAmount: 0, transportStatus: 'EXEMPTED' },
      ],
      customFees: [],
    },
  ];

  const transactions = [
    // Valid Paid in April IST
    { student: 's1', amount: 1500, status: 'Paid', paymentDate: new Date('2026-04-05T05:00:00.000Z') },
    // Valid Paid at UTC night that lands in May IST
    { student: 's1', amount: 400, status: 'Paid', paymentDate: new Date('2026-04-30T19:00:00.000Z') },
    // Valid Paid for s2 in April IST
    { student: 's2', amount: 1200, status: 'Paid', paymentDate: new Date('2026-04-12T06:00:00.000Z') },
    // Excluded Pending & Failed
    { student: 's1', amount: 999, status: 'Pending', paymentDate: new Date('2026-05-10T06:00:00.000Z') },
    { student: 's2', amount: 555, status: 'Failed', paymentDate: new Date('2026-05-10T06:00:00.000Z') },
  ];

  // Current date: May 15, 2026 IST (so April & May are due, June is upcoming)
  const now = new Date('2026-05-15T10:00:00.000+05:30');
  const result = computeLegacyDashboard({
    academicYear: '2026-2027',
    startYear: 2026,
    dueDateDay: 10,
    now,
    students: [s1, s2, s3],
    ledgers,
    transactions,
  });

  assert.equal(result.ledgerScope, 'LEGACY_RUPEES');
  assert.equal(result.studentCount, 3);
  assert.equal(result.ledgersFoundCount, 2);
  assert.equal(result.missingLedgerCount, 1);
  assert.equal(result.withDueCount, 1); // s1 has dues
  assert.equal(result.withoutDueCount, 1); // s2 is fully paid
  assert.equal(result.unknownDueStatusCount, 1); // s3 has no ledger

  // s1 billed: 1500 + 1500 + 1000 + 250 = 4250; s2 billed: 1200 -> total 5450
  assert.equal(result.totalBilled, 5450);
  assert.equal(result.expectedYearlyRevenue, 5450);
  assert.equal(result.expectedRevenueSupported, true);

  // Collected: 1500 + 400 + 1200 = 3100 (Pending & Failed excluded)
  assert.equal(result.totalCollected, 3100);
  assert.equal(result.paidTransactionCount, 3);
  assert.equal(result.pendingTransactionCount, 1);
  assert.equal(result.failedTransactionCount, 1);

  // Outstanding due till May 15 IST: s1 May (600 tuition + 500 transport = 1100) + custom 250 = 1350
  assert.equal(result.outstandingAmount, 1350);
  // Upcoming: s1 June 1000
  assert.equal(result.upcomingCollection, 1000);

  const april = result.monthlyData.find((m) => m.month === 'April');
  assert.equal(april.expected, 2700);
  assert.equal(april.collected, 2700);
  assert.equal(april.collectionRatio, 100);
  assert.equal(april.reportingStatus, 'FULLY_COLLECTED');

  const may = result.monthlyData.find((m) => m.month === 'May');
  assert.equal(may.expected, 1500);
  assert.equal(may.collected, 400);
  assert.equal(may.collectionRatio, 26.67);
  assert.equal(may.reportingStatus, 'PARTIAL');

  const june = result.monthlyData.find((m) => m.month === 'June');
  assert.equal(june.expected, 1000);
  assert.equal(june.collected, 0);
  assert.equal(june.collectionRatio, 0);
  assert.equal(june.reportingStatus, 'FUTURE');

  // Zero-denominator month (July has no expected, no collected) -> ratio MUST be null, never 100%
  const july = result.monthlyData.find((m) => m.month === 'July');
  assert.equal(july.expected, 0);
  assert.equal(july.collected, 0);
  assert.equal(july.collectionRatio, null);
  assert.equal(july.reportingStatus, 'NO_EXPECTED');

  // Anomaly for missing ledger s3
  assert.ok(result.anomalies.some((a) => a.code === 'MISSING_LEGACY_LEDGER' && a.count === 1));
});

test('computeLegacyDashboard never returns 100% for zero-expected month with payment and flags anomalies', () => {
  const s1 = { _id: 's1' };
  const result = computeLegacyDashboard({
    academicYear: '2026-2027',
    startYear: 2026,
    dueDateDay: 10,
    now: new Date('2026-08-15T10:00:00.000+05:30'),
    students: [s1],
    ledgers: [
      {
        studentId: 's1',
        monthlyFees: [
          { month: 'April', amount: 1000, paidAmount: 1500, status: 'PAID' }, // overpaid anomaly
          { month: 'May', amount: -200, paidAmount: 0, status: 'DUE' }, // negative anomaly
        ],
        customFees: [],
      },
    ],
    transactions: [
      // Missing paymentDate, falls back to createdAt in July 2026 (no expected in July)
      { student: 's1', amount: 500, status: 'Paid', paymentDate: null, createdAt: new Date('2026-07-05T06:00:00.000Z') },
    ],
  });

  const july = result.monthlyData.find((m) => m.month === 'July');
  assert.equal(july.expected, 0);
  assert.equal(july.collected, 500);
  assert.equal(july.collectionRatio, null);
  assert.equal(july.reportingStatus, 'NO_EXPECTED_WITH_COLLECTION');

  assert.ok(result.anomalies.some((a) => a.code === 'LEDGER_PAID_EXCEEDS_BILLED'));
  assert.ok(result.anomalies.some((a) => a.code === 'NEGATIVE_LEDGER_VALUE'));
  assert.ok(result.anomalies.some((a) => a.code === 'MISSING_PAYMENT_DATE'));
});

test('computeLegacyDashboard returns expectedRevenueSupported=false when no legacy ledgers exist', () => {
  const result = computeLegacyDashboard({
    academicYear: '2026-2027',
    startYear: 2026,
    now: new Date('2026-05-15T10:00:00.000+05:30'),
    students: [{ _id: 's1' }],
    ledgers: [],
    transactions: [],
  });
  assert.equal(result.expectedRevenueSupported, false);
  assert.equal(result.expectedYearlyRevenue, null);
  assert.equal(result.totalBilled, 0);
  assert.equal(result.totalCollected, 0);
  assert.equal(result.missingLedgerCount, 1);
});
