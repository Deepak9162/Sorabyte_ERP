const mongoose = require('mongoose');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const Student = require('../models/Student');
const Class = require('../models/Class');
const AcademicSession = require('../models/AcademicSession');
const PaymentReversal = require('../models/PaymentReversal');
const { paiseToRupees } = require('../utils/money');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const safeAdd = (a, b) => {
  const total = a + b;
  if (!Number.isSafeInteger(total) || total < 0) fail('Report total exceeds safe integer paise range', 409);
  return total;
};
const toInr = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) fail('Invalid paise amount in report', 409);
  return paiseToRupees(value);
};
const toSignedInr = (value) => {
  if (!Number.isSafeInteger(value)) fail('Invalid signed paise amount in report', 409);
  return (value < 0 ? '-' : '') + paiseToRupees(Math.abs(value));
};
const indiaDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
const indiaDayBoundary = (value, endOfDay = false) => {
  const raw = String(value).trim();
  let year; let month; let day;
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    year = Number(dateOnly[1]); month = Number(dateOnly[2]); day = Number(dateOnly[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return new Date(NaN);
  } else {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return date;
    const parts = Object.fromEntries(indiaDateFormatter.formatToParts(date).map((part) => [part.type, part.value]));
    year = Number(parts.year); month = Number(parts.month); day = Number(parts.day);
  }
  const indiaMidnightUtc = Date.UTC(year, month - 1, day) - (330 * 60 * 1000);
  return new Date(indiaMidnightUtc + (endOfDay ? 86400000 - 1 : 0));
};
const parseFilters = (query = {}, user = {}) => {
  const filter = { instituteKey: user.instituteKey || 'default' };
  if (query.academicSessionId) {
    if (!mongoose.isValidObjectId(query.academicSessionId)) fail('Invalid academicSessionId');
    filter.academicSession = new mongoose.Types.ObjectId(query.academicSessionId);
  }
  const from = query.from ? indiaDayBoundary(query.from) : null;
  const to = query.to ? indiaDayBoundary(query.to, true) : null;
  if ((query.from && Number.isNaN(from.getTime())) || (query.to && Number.isNaN(to.getTime()))) fail('Invalid report date');
  if (from && to && from > to) fail('Report start date must not be after end date');
  if (query.studentId) {
    if (!mongoose.isValidObjectId(query.studentId)) fail('Invalid studentId');
    filter.student = new mongoose.Types.ObjectId(query.studentId);
  }
  if (query.className) filter.className = String(query.className).trim().slice(0, 80);
  return { filter, from, to };
};
const dateMatch = (from, to, field = 'paymentDate') => {
  if (!from && !to) return {};
  return { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } };
};
const indiaMonthFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
});
const indiaMonthKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail('Invalid report date', 400);
  const parts = Object.fromEntries(indiaMonthFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return parts.year + '-' + parts.month;
};
const resolveIdentityScope = async (filter) => {
  const match = { instituteKey: filter.instituteKey, ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2' };
  if (filter.academicSession) match.academicSession = filter.academicSession;
  if (filter.student) match.student = filter.student;
  if (filter.className) {
    const studentFilter = { $expr: { $eq: [{ $toLower: '$className' }, filter.className.toLowerCase()] } };
    if (filter.student) studentFilter._id = filter.student;
    const students = await Student.find(studentFilter).select('_id').lean();
    match.student = { $in: students.map((item) => item._id) };
  }
  return (await FinancialLedgerIdentity.find(match).select('_id').lean()).map((item) => item._id);
};
const scopedTransactionFilter = (identityIds, from, to, status) => ({
  financialSchemaVersion: 2, amountUnit: 'PAISE', type: 'V2_FEE_COLLECTION',
  ledgerIdentity: { $in: identityIds.length ? identityIds : [new mongoose.Types.ObjectId()] },
  status, ...dateMatch(from, to),
});

const getCollectionSummary = async (query, user) => {
  const { filter, from, to } = parseFilters(query, user);
  const identityIds = await resolveIdentityScope(filter);
  const base = scopedTransactionFilter(identityIds, from, to, 'Paid');
  const payments = await FeeTransaction.find(base).select('_id amountPaise paymentMode paymentDate').lean();
  let grossPaise = 0;
  const methods = new Map();
  for (const payment of payments) {
    if (!Number.isSafeInteger(payment.amountPaise) || payment.amountPaise <= 0) fail('A successful V2 transaction has invalid amountPaise', 409);
    grossPaise = safeAdd(grossPaise, payment.amountPaise);
    const method = payment.paymentMode || 'UNKNOWN';
    methods.set(method, safeAdd(methods.get(method) || 0, payment.amountPaise));
  }
  const reversals = identityIds.length ? await PaymentReversal.find({
    ledgerVersion: 'V2_PAISE', status: 'PROCESSED', ledgerIdentity: { $in: identityIds },
    ...dateMatch(from, to, 'processedAt'),
  }).select('amountPaise').lean() : [];
  const reversedPaise = reversals.reduce((sum, item) => safeAdd(sum, item.amountPaise), 0);
  const pendingCount = await FeeTransaction.countDocuments(scopedTransactionFilter(identityIds, from, to, 'Pending'));
  const failedCount = await FeeTransaction.countDocuments(scopedTransactionFilter(identityIds, from, to, 'Failed'));
  return {
    unit: 'INR', sourceUnit: 'PAISE', grossCollection: toInr(grossPaise), reversedAmount: toInr(reversedPaise),
    netCollection: toSignedInr(grossPaise - reversedPaise), successfulPaymentCount: payments.length,
    pendingPaymentCount: pendingCount, failedPaymentCount: failedCount,
    byPaymentMethod: [...methods].map(([method, amount]) => ({ method, amount: toInr(amount) })),
  };
};

const getMonthlyCollection = async (query, user) => {
  const { filter, from, to } = parseFilters(query, user);
  const identityIds = await resolveIdentityScope(filter);
  const transactions = await FeeTransaction.find(scopedTransactionFilter(identityIds, from, to, 'Paid'))
    .select('_id amountPaise paymentDate').lean();
  const reversals = identityIds.length ? await PaymentReversal.find({
    ledgerVersion: 'V2_PAISE', status: 'PROCESSED', ledgerIdentity: { $in: identityIds },
    ...dateMatch(from, to, 'processedAt'),
  }).select('amountPaise processedAt').lean() : [];
  const monthMap = new Map();
  const ensure = (date) => {
    const key = indiaMonthKey(date);
    if (!monthMap.has(key)) monthMap.set(key, { month: key, grossPaise: 0, reversalPaise: 0, paymentCount: 0 });
    return monthMap.get(key);
  };
  for (const tx of transactions) {
    if (!Number.isSafeInteger(tx.amountPaise) || !tx.paymentDate) fail('Invalid successful V2 transaction in monthly report', 409);
    const row = ensure(tx.paymentDate); row.grossPaise = safeAdd(row.grossPaise, tx.amountPaise); row.paymentCount += 1;
  }
  for (const reversal of reversals) {
    if (!reversal.processedAt || !Number.isSafeInteger(reversal.amountPaise)) fail('Invalid processed V2 reversal in monthly report', 409);
    const row = ensure(reversal.processedAt); row.reversalPaise = safeAdd(row.reversalPaise, reversal.amountPaise);
  }
  return [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month)).map((row) => ({
    month: row.month, grossCollection: toInr(row.grossPaise), reversalAmount: toInr(row.reversalPaise),
    netCollection: toSignedInr(row.grossPaise - row.reversalPaise), paymentCount: row.paymentCount,
  }));
};

const getOutstanding = async (query, user) => {
  const { filter } = parseFilters(query, user);
  const identityIds = await resolveIdentityScope(filter);
  const identities = identityIds.length
    ? await FinancialLedgerIdentity.find({ _id: { $in: identityIds } }).select('ledgerDocumentId').lean()
    : [];
  const ledgerIds = identities.map((item) => item.ledgerDocumentId);
  const ledgers = ledgerIds.length ? await FeeLedgerV2.find({
    _id: { $in: ledgerIds }, instituteKey: filter.instituteKey, outstandingPaise: { $gt: 0 },
  })
    .populate('studentId', 'fullName admissionNumber className section')
    .populate('academicSession', 'sessionName')
    .populate('feeItems.feeHead', 'name code')
    .lean() : [];
  const rows = [];
  let total = 0;
  const byHead = new Map();
  for (const ledger of ledgers) {
    const student = ledger.studentId;
    if (!student || (filter.className && String(student.className || '').toLowerCase() !== filter.className.toLowerCase())) continue;
    const outstandingItems = (ledger.feeItems || []).filter((item) => Number.isSafeInteger(item.outstandingAmountPaise) && item.outstandingAmountPaise > 0);
    const studentTotal = outstandingItems.reduce((sum, item) => safeAdd(sum, item.outstandingAmountPaise), 0);
    if (!studentTotal) continue;
    total = safeAdd(total, studentTotal);
    rows.push({ studentId: String(student._id), studentName: student.fullName, admissionNumber: student.admissionNumber, className: student.className || '—', section: student.section || '—', academicSession: ledger.academicSession?.sessionName || '—', outstanding: toInr(studentTotal), outstandingPaise: studentTotal });
    for (const item of outstandingItems) {
      const head = item.feeHead?.name || item.feeHead?.code || 'Unlabelled fee head';
      byHead.set(head, safeAdd(byHead.get(head) || 0, item.outstandingAmountPaise));
    }
  }
  rows.sort((a, b) => b.outstandingPaise - a.outstandingPaise);
  return { totalOutstanding: toInr(total), totalOutstandingPaise: total, studentCount: rows.length, students: rows, byFeeHead: [...byHead].map(([feeHead, amount]) => ({ feeHead, outstanding: toInr(amount) })), dateRangeApplied: false, dateRangeNote: 'Outstanding is the current V2 ledger balance; historical as-of balances are not stored.' };
};

const summarizeDashboardRows = (identityRows, ledgerRows) => {
  const ledgerById = new Map(ledgerRows.map((ledger) => [String(ledger._id), ledger]));
  const studentIds = new Set();
  const studentsWithBackDue = new Set();
  let outstandingPaise = 0;
  for (const identity of identityRows) {
    const ledger = ledgerById.get(String(identity.ledgerDocumentId));
    if (!ledger) fail('A V2 dashboard identity references a missing ledger document', 409);
    const studentId = String(identity.student);
    if (studentIds.has(studentId)) fail('Duplicate V2 ledger identity found for a student in the selected dashboard scope', 409);
    studentIds.add(studentId);
    if (!Number.isSafeInteger(ledger.outstandingPaise) || ledger.outstandingPaise < 0) {
      fail('Invalid outstanding paise in V2 dashboard ledger', 409);
    }
    outstandingPaise = safeAdd(outstandingPaise, ledger.outstandingPaise);
    if (ledger.outstandingPaise > 0) studentsWithBackDue.add(studentId);
  }
  return {
    studentCount: studentIds.size,
    withBackDueCount: studentsWithBackDue.size,
    noBackDueCount: studentIds.size - studentsWithBackDue.size,
    outstandingPaise,
  };
};

const getDashboard = async (query, user) => {
  const { filter } = parseFilters(query, user);
  if (!filter.academicSession) fail('academicSessionId is required for the V2 dashboard', 400);
  if (filter.academicSession) {
    const session = await AcademicSession.findOne({ _id: filter.academicSession, instituteKey: filter.instituteKey }).select('_id').lean();
    if (!session) fail('Selected academic session does not exist in this institute', 404);
  }
  if (filter.className) {
    // Class currently has no instituteKey field; class names are globally unique in this ERP.
    // Institute isolation is enforced by resolveIdentityScope() against FinancialLedgerIdentity.
    const classDoc = await Class.findOne({ name: filter.className }).select('_id name').lean();
    if (!classDoc) fail('Selected class scope is invalid', 404);
  }
  const identityIds = await resolveIdentityScope(filter);
  const identityRows = identityIds.length
    ? await FinancialLedgerIdentity.find({ _id: { $in: identityIds } }).select('student ledgerDocumentId').lean()
    : [];
  const ledgerIds = identityRows.map((identity) => identity.ledgerDocumentId);
  const ledgerRows = ledgerIds.length
    ? await FeeLedgerV2.find({ _id: { $in: ledgerIds }, instituteKey: filter.instituteKey })
      .select('_id studentId outstandingPaise').lean()
    : [];
  const dashboard = summarizeDashboardRows(identityRows, ledgerRows);
  const studentRows = identityRows.length
    ? await Student.find({ _id: { $in: identityRows.map((identity) => identity.student) } })
      .select('fullName admissionNumber studentId rollNumber className section').lean()
    : [];
  const ledgerByStudent = new Map(ledgerRows.map((ledger) => [String(ledger.studentId), ledger]));
  const studentById = new Map(studentRows.map((student) => [String(student._id), student]));
  const roster = identityRows.map((identity) => {
    const student = studentById.get(String(identity.student));
    const ledger = ledgerByStudent.get(String(identity.student));
    if (!student || !ledger) fail('V2 dashboard identity has a missing student or ledger reference', 409);
    if (!Number.isSafeInteger(ledger.outstandingPaise) || ledger.outstandingPaise < 0) fail('Invalid V2 roster outstanding balance', 409);
    return {
      studentId: String(student._id), name: student.fullName || '', admissionNumber: student.admissionNumber || '',
      studentIdLabel: student.studentId || '', rollNumber: student.rollNumber || '', className: student.className || '',
      section: student.section || '', ledgerVersion: 'V2_PAISE', outstandingPaise: ledger.outstandingPaise,
      outstandingAmount: toInr(ledger.outstandingPaise), status: ledger.outstandingPaise > 0 ? 'DUE' : 'CLEAR',
    };
  }).sort((a, b) => String(a.className).localeCompare(String(b.className)) || String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true }));
  const collection = await getCollectionSummary(query, user);
  return {
    ledgerScope: 'V2_PAISE',
    instituteKey: filter.instituteKey,
    academicSessionId: filter.academicSession ? String(filter.academicSession) : null,
    className: filter.className || null,
    ...dashboard,
    students: roster,
    outstandingAmount: toInr(dashboard.outstandingPaise),
    grossCollection: collection.grossCollection,
    reversedAmount: collection.reversedAmount,
    netCollection: collection.netCollection,
    successfulPaymentCount: collection.successfulPaymentCount,
    pendingPaymentCount: collection.pendingPaymentCount,
    failedPaymentCount: collection.failedPaymentCount,
    scopeNote: 'Student counts include only registered V2_PAISE ledgers in the selected institute/session/class. Outstanding is the current ledger balance; collection is successful V2 payments less processed V2 reversals.',
  };
};

const getAllocations = async (query, user) => {
  const { filter, from, to } = parseFilters(query, user);
  const identityIds = await resolveIdentityScope(filter);
  const txs = await FeeTransaction.find(scopedTransactionFilter(identityIds, from, to, 'Paid'))
    .select('_id amountPaise paymentDate receiptNumber paymentMode').lean();
  const ids = txs.map((tx) => tx._id);
  if (!ids.length) return { allocationCount: 0, allocatedAmount: '0.00', allocations: [] };
  const allocations = await PaymentAllocation.find({ paymentTransaction: { $in: ids }, ledgerVersion: 'V2_PAISE', status: 'ALLOCATED', reversalOf: null })
    .populate('student', 'fullName admissionNumber className').populate('feeHead', 'name code').sort({ allocatedAt: -1 }).lean();
  const allocationIds = allocations.map((item) => item._id);
  const reversalAllocations = allocationIds.length ? await PaymentAllocation.find({ reversalOf: { $in: allocationIds }, ledgerVersion: 'V2_PAISE', status: 'REVERSED' }).select('reversalOf allocatedAmountPaise').lean() : [];
  const reversedByAllocation = new Map();
  for (const item of reversalAllocations) reversedByAllocation.set(String(item.reversalOf), safeAdd(reversedByAllocation.get(String(item.reversalOf)) || 0, item.allocatedAmountPaise));
  const txById = new Map(txs.map((tx) => [String(tx._id), tx]));
  const rows = allocations.map((allocation) => {
    const tx = txById.get(String(allocation.paymentTransaction));
    const reversedPaise = reversedByAllocation.get(String(allocation._id)) || 0;
    if (reversedPaise > allocation.allocatedAmountPaise) fail('Reversal allocation exceeds its original payment allocation', 409);
    return { receiptNumber: tx?.receiptNumber || '—', paymentDate: tx?.paymentDate || null, paymentMethod: tx?.paymentMode || '—', studentName: allocation.student?.fullName || '—', admissionNumber: allocation.student?.admissionNumber || '—', className: allocation.student?.className || '—', feeHead: allocation.feeHead?.name || allocation.feeHead?.code || '—', period: allocation.billingMonth, amount: toInr(allocation.allocatedAmountPaise), amountPaise: allocation.allocatedAmountPaise, reversedAmount: toInr(reversedPaise), reversedAmountPaise: reversedPaise, netAllocatedAmount: toInr(allocation.allocatedAmountPaise - reversedPaise), netAllocatedAmountPaise: allocation.allocatedAmountPaise - reversedPaise };
  });
  const allocated = rows.reduce((sum, row) => safeAdd(sum, row.amountPaise), 0);
  const reversed = rows.reduce((sum, row) => safeAdd(sum, row.reversedAmountPaise), 0);
  const netAllocated = allocated - reversed;
  const paymentTotal = txs.reduce((sum, tx) => safeAdd(sum, tx.amountPaise), 0);
  if (allocated !== paymentTotal || netAllocated < 0) fail('V2 payment allocations do not reconcile with successful transactions in the selected range', 409);
  return { allocationCount: rows.length, allocatedAmount: toInr(allocated), reversedAmount: toInr(reversed), netAllocatedAmount: toInr(netAllocated), unallocatedAmount: '0.00', allocations: rows };
};

module.exports = { parseFilters, indiaDayBoundary, indiaMonthKey, summarizeDashboardRows, getDashboard, getCollectionSummary, getMonthlyCollection, getOutstanding, getAllocations };
