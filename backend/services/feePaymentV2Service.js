const mongoose = require('mongoose');
const crypto = require('crypto');
const Student = require('../models/Student');
const FeeHead = require('../models/FeeHead');
const AcademicSession = require('../models/AcademicSession');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const { resolveLedgerIdentity } = require('./financialLedgerIdentityService');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const PaymentReversal = require('../models/PaymentReversal');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const FeeAuditLog = require('../models/FeeAuditLog');
const Counter = require('../models/Counter');
const { classifyFeeLedger } = require('./financialLedgerVersion');

const PAYMENT_METHODS = new Set(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'ONLINE']);
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

const fail = (message, statusCode = 400, code = 'VALIDATION_ERROR') => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};
const objectId = (value, label) => {
  if (!mongoose.isValidObjectId(value)) fail('Invalid ' + label, 400, 'INVALID_ID');
  return new mongoose.Types.ObjectId(value);
};
const paise = (value, label = 'amountPaise') => {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_SAFE) fail(label + ' must be a positive safe integer paise');
  return value;
};
const sumSafe = (values) => {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total) || total < 0) fail('Financial total exceeds safe integer paise range');
  return total;
};
const fingerprint = (body) => crypto.createHash('sha256').update(JSON.stringify({
  studentId: String(body.studentId),
  academicSessionId: String(body.academicSessionId),
  amountPaise: body.amountPaise,
  paymentMethod: body.paymentMethod,
  feeItemKeys: [...body.feeItemKeys].map(String).sort(),
  transactionReference: String(body.transactionReference || ''),
  bankReference: String(body.bankReference || ''),
  notes: String(body.notes || ''),
})).digest('hex');

const allocatePayment = (items, amountPaise) => {
  paise(amountPaise);
  const seen = new Set();
  const eligible = items.map((item) => {
    if (!item || !item.itemKey || seen.has(item.itemKey)) fail('Duplicate or invalid fee item selection');
    seen.add(item.itemKey);
    const amount = item.amountPaise;
    const discount = item.discountPaise || 0;
    const waived = item.waivedAmountPaise || 0;
    const paid = item.paidAmountPaise || 0;
    const outstanding = item.outstandingAmountPaise;
    for (const [name, value] of Object.entries({ amountPaise: amount, discountPaise: discount, waivedAmountPaise: waived, paidAmountPaise: paid, outstandingAmountPaise: outstanding })) {
      if (!Number.isSafeInteger(value) || value < 0) fail('Invalid ' + name + ' on selected fee item ' + item.itemKey, 409, 'LEDGER_INTEGRITY_ERROR');
    }
    const calculated = amount - discount - waived - paid;
    if (calculated < 0 || calculated !== outstanding) fail('Fee item balance does not reconcile for ' + item.itemKey, 409, 'LEDGER_INTEGRITY_ERROR');
    if (outstanding <= 0) fail('Selected fee item is already fully paid or waived: ' + item.itemKey);
    return { item, outstanding };
  });
  const available = sumSafe(eligible.map((entry) => entry.outstanding));
  if (amountPaise > available) fail('Payment exceeds selected fee items outstanding balance', 409, 'OVERPAYMENT');
  let remaining = amountPaise;
  const allocations = [];
  for (const entry of eligible) {
    if (!remaining) break;
    const allocatedAmountPaise = Math.min(remaining, entry.outstanding);
    allocations.push({
      item: entry.item,
      allocatedAmountPaise,
      originalAmountPaise: entry.item.amountPaise,
      payableAmountPaise: entry.item.amountPaise - (entry.item.discountPaise || 0) - (entry.item.waivedAmountPaise || 0),
    });
    remaining -= allocatedAmountPaise;
  }
  if (remaining !== 0 || sumSafe(allocations.map((item) => item.allocatedAmountPaise)) !== amountPaise) {
    fail('Payment allocation does not reconcile exactly', 409, 'ALLOCATION_MISMATCH');
  }
  return allocations;
};

const transactionCapable = async () => {
  if (mongoose.connection.readyState !== 1) return false;
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  return Boolean(hello.setName || hello.msg === 'isdbgrid');
};

const requiredIndexes = [
  { collection: 'feetransactions', name: 'uq_fee_transaction_idempotency_key', key: { idempotencyKey: 1 }, sparse: true },
  { collection: 'feetransactions', name: 'receiptNumber_1', key: { receiptNumber: 1 }, sparse: true },
  { collection: 'feetransactions', name: 'transactionId_1', key: { transactionId: 1 }, sparse: true },
  { collection: 'paymentallocations', name: 'uq_payment_allocation_identity_item', key: { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
  { collection: 'counters', name: 'name_1', key: { name: 1 } },
  { collection: 'paymentreversals', name: 'uq_payment_reversal_idempotency_key', key: { idempotencyKey: 1 } },
  { collection: 'feeledgerv2', name: 'uq_fee_ledger_v2_student_session', key: { instituteKey: 1, studentId: 1, academicSession: 1 } },
  { collection: 'feeledgerv2', name: 'uq_fee_ledger_v2_identity', key: { ledgerIdentity: 1 } },
  { collection: 'financialledgeridentities', name: 'uq_financial_ledger_identity_version', key: { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 } },
  { collection: 'financialledgeridentities', name: 'uq_financial_ledger_primary_billing_authority', key: { instituteKey: 1, student: 1, academicSession: 1 }, partialFilterExpression: { billingAuthority: 'PRIMARY' } },
];

const checkRequiredIndexes = async () => {
  const missing = [];
  for (const expected of requiredIndexes) {
    let indexes = [];
    try { indexes = await mongoose.connection.db.collection(expected.collection).indexes(); } catch (_) {}
    const actual = indexes.find((index) => index.name === expected.name);
    const sameKey = actual && JSON.stringify(actual.key) === JSON.stringify(expected.key);
    const samePartial = actual && JSON.stringify(actual.partialFilterExpression || null) === JSON.stringify(expected.partialFilterExpression || null);
    if (!actual || actual.unique !== true || !sameKey || !samePartial || Boolean(actual.sparse) !== Boolean(expected.sparse)) {
      missing.push(expected.collection + '.' + expected.name + ' (definition mismatch)');
    }
  }
  return missing;
};

const assertLedgerAllocationReconciles = async (ledger, items, session = null) => {
  const keys = items.map((item) => item.itemKey);
  if (!keys.length) return true;
  let aggregate = PaymentAllocation.aggregate([
    { $match: { ledgerIdentity: ledger.ledgerIdentity, feeItemKey: { $in: keys } } },
    { $group: {
      _id: '$feeItemKey',
      originalAllocated: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'ALLOCATED'] }, { $eq: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      reversed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'REVERSED'] }, { $ne: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
    } },
  ]);
  if (session) aggregate = aggregate.session(session);
  const rows = await aggregate;
  const totals = new Map(rows.map((row) => [String(row._id), row]));
  for (const item of items) {
    const row = totals.get(item.itemKey);
    const allocated = row?.originalAllocated || 0;
    const reversed = row?.reversed || 0;
    const net = allocated - reversed;
    if (!Number.isSafeInteger(net) || net < 0 || net !== (item.paidAmountPaise || 0)) {
      fail('Payment allocations do not reconcile with ledger fee item ' + item.itemKey, 409, 'ALLOCATION_LEDGER_MISMATCH');
    }
  }
  return true;
};

const getPaymentStatus = async () => {
  const enabledByFlag = process.env.FEE_V2_PAYMENTS_ENABLED === 'true';
  let transactionsAvailable = false;
  let missingIndexes = requiredIndexes.map(({ collection, name }) => collection + '.' + name);
  if (mongoose.connection.readyState === 1) {
    transactionsAvailable = await transactionCapable();
    missingIndexes = await checkRequiredIndexes();
  }
  const blockers = [];
  if (!enabledByFlag) blockers.push('V2 payment feature flag is disabled');
  if (!transactionsAvailable) blockers.push('MongoDB replica set or sharded cluster is required for atomic payment writes');
  if (missingIndexes.length) blockers.push('Required unique indexes are missing: ' + missingIndexes.join(', '));
  return {
    featureFlagEnabled: enabledByFlag,
    financialWritesEnabled: process.env.FEE_V2_FINANCIAL_WRITES_ENABLED === 'true',
    transactionCapable: transactionsAvailable,
    missingIndexes,
    canAcceptPayments: blockers.length === 0,
    reason: blockers.length ? blockers.join('; ') : null,
  };
};

const assertPaymentInfrastructure = async () => {
  const status = await getPaymentStatus();
  if (!status.canAcceptPayments) fail(status.reason || 'V2 payment infrastructure is not ready', 503, 'V2_PAYMENTS_DISABLED');
};

const assertUserInstitute = (identity, user) => {
  if (!identity || String(identity.instituteKey) !== String(user?.instituteKey || 'default')) {
    fail('Financial record is outside the authorized institute', 403, 'INSTITUTE_MISMATCH');
  }
};

const assertTenantMatch = (student, academicSession, ledger) => {
  const keys = [student?.instituteKey, academicSession?.instituteKey, ledger?.instituteKey].filter(Boolean).map(String);
  if (new Set(keys).size > 1) fail('Student, session and ledger institute ownership do not match', 403, 'INSTITUTE_MISMATCH');
  if (ledger?.academicSession && String(ledger.academicSession) !== String(academicSession._id)) {
    fail('Fee ledger is linked to a different academic session', 409, 'SESSION_LEDGER_MISMATCH');
  }
};
const assertVerifiedV2LedgerHistory = async (ledger, studentId, academicYear, session = null, ledgerIdentity = null) => {
  if (!ledger || !ledgerIdentity) fail('A registered V2 ledger identity is required', 409, 'V2_LEDGER_NOT_READY');
  if (String(ledger.ledgerIdentity) !== String(ledgerIdentity._id) || ledgerIdentity.ledgerVersion !== 'V2_PAISE' || ledgerIdentity.ledgerModel !== 'FeeLedgerV2') {
    fail('Ledger identity/version mismatch; V2 operation rejected', 409, 'MIXED_LEDGER_FORMAT');
  }
  const classification = classifyFeeLedger(ledger);
  if (classification.version === 'LEGACY_RUPEES') fail('This student has a legacy rupee fee ledger. V2 operations are not allowed on legacy ledgers.', 409, 'LEGACY_LEDGER_NOT_SUPPORTED');
  if (classification.version !== 'V2_PAISE') fail('Fee ledger is mixed or invalid (' + classification.reason + '). V2 operations are blocked.', 409, 'MIXED_LEDGER_FORMAT');
  const yearPrefix = String(academicYear || '').match(/^(\d{4})/);
  const yearFilter = yearPrefix ? new RegExp('^' + yearPrefix[1] + '[-/]') : academicYear;
  let query = FeeTransaction.findOne({ student: studentId, academicYear: yearFilter, $or: [{ financialSchemaVersion: { $ne: 2 } }, { amountUnit: { $ne: 'PAISE' } }] }).select('_id');
  if (session) query = query.session(session);
  if (await query.lean()) fail('Legacy rupee transaction history is attached to this V2 identity. V2 operations are blocked.', 409, 'MIXED_LEDGER_FORMAT');
};

const classifyStudentLedgerState = ({ hasV2Identity, hasLegacyLedger, legacyState, legacyReason } = {}) => {
  if (hasV2Identity && hasLegacyLedger) return { ledgerVersion: 'MIXED_OR_INVALID', reason: 'BOTH_LEDGER_VERSIONS_PRESENT' };
  if (hasV2Identity) return { ledgerVersion: 'V2_PAISE', reason: 'VERIFIED_V2_ONLY' };
  if (hasLegacyLedger) return {
    ledgerVersion: legacyState === 'LEGACY_RUPEES' ? 'LEGACY_RUPEES' : 'MIXED_OR_INVALID',
    reason: legacyReason || (legacyState === 'LEGACY_RUPEES' ? 'LEGACY_ONLY' : 'LEGACY_LEDGER_INVALID'),
  };
  return { ledgerVersion: 'UNREGISTERED', reason: 'NO_LEDGER_FOR_STUDENT_SESSION' };
};
const getStudentLedgerClassification = async (studentId, academicSessionId, user = {}) => {
  const instituteKey = String(user?.instituteKey || 'default');
  const student = await Student.findById(objectId(studentId, 'studentId')).select('_id instituteKey status').lean();
  if (!student || student.status !== 'Active') fail('Active student not found', 404, 'STUDENT_NOT_FOUND');
  if (student.instituteKey && String(student.instituteKey) !== instituteKey) fail('Student is outside the authorized institute', 403, 'INSTITUTE_MISMATCH');
  const academicSession = await AcademicSession.findOne({ _id: objectId(academicSessionId, 'academicSessionId'), instituteKey }).select('_id sessionName instituteKey').lean();
  if (!academicSession) fail('Academic session not found for this institute', 404, 'SESSION_NOT_FOUND');
  const [v2, legacy] = await Promise.all([
    resolveLedgerIdentity({ instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'V2_PAISE' }),
    resolveLedgerIdentity({ instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'LEGACY_RUPEES' }),
  ]);
  const presence = classifyStudentLedgerState({
    hasV2Identity: Boolean(v2.identity),
    hasLegacyLedger: Boolean(legacy.ledger),
    legacyState: legacy.state,
    legacyReason: legacy.reason,
  });
  if (presence.ledgerVersion !== 'V2_PAISE') return { ...presence, academicSession };
  const classification = classifyFeeLedger(v2.ledger);
  if (classification.version !== 'V2_PAISE' || v2.identity.ledgerModel !== 'FeeLedgerV2' || String(v2.ledger.ledgerIdentity) !== String(v2.identity._id)) {
    return { ledgerVersion: 'MIXED_OR_INVALID', reason: classification.reason || 'V2_IDENTITY_MISMATCH', academicSession };
  }
  return { ledgerVersion: 'V2_PAISE', reason: 'VERIFIED_V2_ONLY', academicSession };
};

const getStudentSessionLedger = async (studentId, academicSessionId, dbSession = null) => {
  let studentQuery = Student.findById(objectId(studentId, 'studentId')).populate('class', 'name');
  if (dbSession) studentQuery = studentQuery.session(dbSession);
  const student = await studentQuery;
  if (!student || student.status !== 'Active') fail('Active student not found', 404, 'STUDENT_NOT_FOUND');
  let academicSessionQuery = AcademicSession.findById(objectId(academicSessionId, 'academicSessionId'));
  if (dbSession) academicSessionQuery = academicSessionQuery.session(dbSession);
  const academicSession = await academicSessionQuery;
  if (!academicSession) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  if (student.instituteKey && String(student.instituteKey) !== String(academicSession.instituteKey)) fail('Student and session institute ownership do not match', 403, 'INSTITUTE_MISMATCH');
  const resolved = await resolveLedgerIdentity({
    instituteKey: academicSession.instituteKey, studentId: student._id, academicSessionId: academicSession._id,
    ledgerVersion: 'V2_PAISE', session: dbSession,
  });
  if (!resolved.identity) {
    const legacy = await resolveLedgerIdentity({ instituteKey: academicSession.instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'LEGACY_RUPEES', session: dbSession });
    if (legacy.state === 'LEGACY_RUPEES' && legacy.ledger) fail('This student has a legacy rupee fee ledger. V2 payments are not allowed.', 409, 'LEGACY_LEDGER_NOT_SUPPORTED');
    fail('No registered V2 ledger exists for this student/session', 409, 'V2_LEDGER_NOT_READY');
  }
  require('./billingAuthorityService').assertPrimaryAuthority(resolved.identity, 'V2_PAISE');
  let ledgerQuery = FeeLedgerV2.findById(resolved.identity.ledgerDocumentId);
  if (dbSession) ledgerQuery = ledgerQuery.session(dbSession);
  const ledger = await ledgerQuery;
  await assertVerifiedV2LedgerHistory(ledger, student._id, academicSession.sessionName, dbSession, resolved.identity);
  assertTenantMatch(student, academicSession, ledger);
  return { student, academicSession, ledger, identity: resolved.identity };
};

const previewPayment = async (body) => {
  if (!body || !Array.isArray(body.feeItemKeys) || !body.feeItemKeys.length) fail('Select at least one fee item');
  const amountPaise = paise(body.amountPaise);
  const paymentMethod = String(body.paymentMethod || '').toUpperCase();
  if (!PAYMENT_METHODS.has(paymentMethod)) fail('Select a valid payment method');
  const { student, academicSession, ledger, identity } = await getStudentSessionLedger(body.studentId, body.academicSessionId);
  const keys = body.feeItemKeys.map(String);
  if (new Set(keys).size !== keys.length) fail('Duplicate fee item selection');
  const selected = keys.map((key) => ledger.feeItems.find((item) => item.itemKey === key));
  if (selected.some((item) => !item)) fail('A selected fee item does not belong to this student ledger');
  await assertLedgerAllocationReconciles(ledger, selected);
  const allocations = allocatePayment(selected, amountPaise);
  return {
    student: { _id: student._id, fullName: student.fullName, admissionNumber: student.admissionNumber, rollNumber: student.rollNumber, className: student.class?.name || student.className },
    academicSession: { _id: academicSession._id, sessionName: academicSession.sessionName, startDate: academicSession.startDate, endDate: academicSession.endDate, feeCollectionEnabled: Boolean(academicSession.feeCollectionEnabled) },
    selectedItems: allocations.map(({ item, allocatedAmountPaise }) => ({
      itemKey: item.itemKey, feeHead: item.feeHead, billingMonth: item.billingMonth,
      originalAmountPaise: item.amountPaise, previouslyPaidPaise: item.paidAmountPaise || 0,
      waivedAmountPaise: item.waivedAmountPaise || 0, discountPaise: item.discountPaise || 0,
      outstandingAmountPaise: item.outstandingAmountPaise, proposedAllocationPaise: allocatedAmountPaise,
      remainingAfterPaymentPaise: item.outstandingAmountPaise - allocatedAmountPaise,
      dueDate: item.dueDate, snapshot: item.snapshot || null,
    })),
    amountPaise,
    paymentMethod,
    remainingSelectedBalancePaise: sumSafe(allocations.map(({ item, allocatedAmountPaise }) => item.outstandingAmountPaise - allocatedAmountPaise)),
    allocationTotalPaise: sumSafe(allocations.map((item) => item.allocatedAmountPaise)),
    onlineRequiresGatewayConfirmation: paymentMethod === 'ONLINE',
  };
};

const nextReceiptNumber = async (session) => {
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate(
    { name: 'receipt_' + year },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session, setDefaultsOnInsert: true },
  );
  return 'SCH-' + year + '-' + String(counter.seq).padStart(4, '0');
};

const getTransactionWithAllocations = async (transactionId, session = null) => {
  let query = FeeTransaction.findById(transactionId).populate('student', 'fullName admissionNumber rollNumber');
  if (session) query = query.session(session);
  const transaction = await query;
  if (!transaction) return null;
  let allocationsQuery = PaymentAllocation.find({ paymentTransaction: transaction._id }).sort({ allocatedAt: 1 });
  if (session) allocationsQuery = allocationsQuery.session(session);
  const allocations = await allocationsQuery.lean();
  return { transaction, allocations };
};

const recordPayment = async (body, user) => {
  await assertPaymentInfrastructure();
  if (!body || !/^[A-Za-z0-9._:-]{8,128}$/.test(String(body.idempotencyKey || ''))) fail('A valid idempotency key is required');
  const paymentMethod = String(body.paymentMethod || '').toUpperCase();
  if (!PAYMENT_METHODS.has(paymentMethod)) fail('Select a valid payment method');
  const amountPaise = paise(body.amountPaise);
  if (!Array.isArray(body.feeItemKeys) || !body.feeItemKeys.length) fail('Select at least one fee item');
  const requestFingerprint = fingerprint({ ...body, paymentMethod });
  const session = await mongoose.startSession();
  try {
    let response;
    await session.withTransaction(async () => {
      const prior = await FeeTransaction.findOne({ idempotencyKey: body.idempotencyKey }).session(session);
      if (prior) {
        if (prior.requestFingerprint !== requestFingerprint) fail('Idempotency key was already used with a different payment request', 409, 'IDEMPOTENCY_CONFLICT');
        response = await getTransactionWithAllocations(prior._id, session);
        return;
      }
      const studentId = objectId(body.studentId, 'studentId');
      const academicSessionId = objectId(body.academicSessionId, 'academicSessionId');
      const { student, academicSession, ledger, identity } = await getStudentSessionLedger(studentId, academicSessionId, session);
      if (!academicSession.feeCollectionEnabled) fail('V2 fee collection is not enabled for this academic session', 403, 'SESSION_COLLECTION_DISABLED');
      const keys = body.feeItemKeys.map(String);
      if (new Set(keys).size !== keys.length) fail('Duplicate fee item selection');
      const selected = keys.map((key) => ledger.feeItems.find((item) => item.itemKey === key));
      if (selected.some((item) => !item)) fail('A selected fee item does not belong to this student ledger');
      await assertLedgerAllocationReconciles(ledger, selected, session);
      const allocations = allocatePayment(selected, amountPaise);
      const paymentDate = new Date();
      const month = [...new Set(allocations.map((entry) => entry.item.billingMonth))].join(', ');
      const isOnline = paymentMethod === 'ONLINE';
      const transaction = new FeeTransaction({
        student: student._id,
        amountUnit: 'PAISE',
        financialSchemaVersion: 2,
        amountPaise,
        academicSession: academicSession._id,
        ledgerIdentity: identity._id,
        idempotencyKey: body.idempotencyKey,
        requestFingerprint,
        type: 'V2_FEE_COLLECTION',
        status: isOnline ? 'Pending' : 'Paid',
        paymentDate: isOnline ? undefined : paymentDate,
        dueDate: allocations.map((entry) => entry.item.dueDate).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || paymentDate,
        transactionId: String(body.transactionReference || ('V2-' + crypto.randomUUID().toUpperCase())),
        month: month || 'V2_FEE_ITEMS',
        academicYear: academicSession.sessionName,
        remarks: String(body.notes || '').slice(0, 1000),
        paymentMode: paymentMethod,
        bankReference: String(body.bankReference || '').slice(0, 120),
        collector: user?._id || null,
        receiptNumber: isOnline ? undefined : await nextReceiptNumber(session),
        receiptSnapshot: {
          student: { id: student._id, name: student.fullName, admissionNumber: student.admissionNumber, rollNumber: student.rollNumber, className: student.class?.name || student.className },
          academicSession: { id: academicSession._id, name: academicSession.sessionName },
          amountPaise, paymentMethod, paymentDate: isOnline ? null : paymentDate,
          collector: { id: user?._id || null, name: user?.name || user?.fullName || user?.email || '' },
          allocationItems: allocations.map(({ item, allocatedAmountPaise }) => ({
            itemKey: item.itemKey,
            feeHead: item.feeHead,
            billingMonth: item.billingMonth,
            amountPaise: allocatedAmountPaise,
            originalAmountPaise: item.amountPaise,
            discountPaise: item.discountPaise || 0,
            waivedAmountPaise: item.waivedAmountPaise || 0,
            previouslyPaidPaise: item.paidAmountPaise || 0,
            outstandingBeforePaymentPaise: item.outstandingAmountPaise,
            description: item.snapshot?.feeHeadName || item.snapshot?.name || '',
            isBackDue: ['DUE', 'PARTIAL'].includes(item.billingStatus),
          })),
          transactionReference: String(body.transactionReference || ''), bankReference: String(body.bankReference || ''),
          notes: String(body.notes || '').slice(0, 1000),
        },
      });
      await transaction.save({ session });
      if (isOnline) {
        await FeeAuditLog.create([{
          action: 'V2_ONLINE_PAYMENT_PENDING', user: user?._id, student: student._id, transaction: transaction._id,
          ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE', reason: 'Online payment recorded as pending; no gateway confirmation received',
          updatedValues: { amountPaise, paymentMode: 'ONLINE', status: 'Pending' },
        }], { session });
        response = { transaction, allocations: [], pendingGatewayConfirmation: true };
        return;
      }

      const allocationDocs = allocations.map(({ item, allocatedAmountPaise, originalAmountPaise, payableAmountPaise }) => ({
        paymentTransaction: transaction._id, student: student._id, academicSession: academicSession._id,
        ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE', billingMonth: item.billingMonth, feeHead: item.feeHead,
        feeItemKey: item.itemKey, originalAmountPaise, payableAmountPaise, allocatedAmountPaise,
      }));
      await PaymentAllocation.insertMany(allocationDocs, { session, ordered: true });
      for (const entry of allocations) {
        const ledgerItem = ledger.feeItems.find((item) => item.itemKey === entry.item.itemKey);
        ledgerItem.paidAmountPaise += entry.allocatedAmountPaise;
        ledgerItem.outstandingAmountPaise -= entry.allocatedAmountPaise;
        ledgerItem.billingStatus = ledgerItem.outstandingAmountPaise === 0
          ? (ledgerItem.waivedAmountPaise > 0 ? 'WAIVED' : 'PAID')
          : 'PARTIAL';
      }
      const totals = ledger.feeItems.reduce((acc, item) => {
        acc.fee += item.amountPaise; acc.discount += item.discountPaise || 0;
        acc.paid += item.paidAmountPaise || 0; acc.waived += item.waivedAmountPaise || 0;
        acc.outstanding += item.outstandingAmountPaise || 0; return acc;
      }, { fee: 0, discount: 0, paid: 0, waived: 0, outstanding: 0 });
      ledger.totalFeePaise = sumSafe([totals.fee]);
      ledger.totalPaidPaise = sumSafe([totals.paid]);
      ledger.totalDiscountPaise = sumSafe([totals.discount]);
      ledger.totalWaivedPaise = sumSafe([totals.waived]);
      ledger.outstandingPaise = sumSafe([totals.outstanding]);
      await ledger.save({ session });
      await assertLedgerAllocationReconciles(ledger, selected, session);
      for (const item of selected) await PaymentAllocation.assertV2FeeItemNotOverallocated(identity._id, item.itemKey, session);
      await PaymentAllocation.assertTransactionReconciles(transaction._id, session);
      await FeeAuditLog.create([{
        action: 'V2_PAYMENT_COLLECTED', user: user?._id, student: student._id, transaction: transaction._id,
        ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE', reason: 'V2 payment collected and allocated atomically',
        previousValues: { outstandingPaise: totals.outstanding + amountPaise, paidPaise: totals.paid - amountPaise },
        updatedValues: { outstandingPaise: totals.outstanding, paidPaise: totals.paid, amountPaise, paymentMode: paymentMethod },
        metadata: { idempotencyKey: body.idempotencyKey, allocationCount: allocationDocs.length },
      }], { session });
      response = { transaction, allocations: allocationDocs, pendingGatewayConfirmation: false };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return response;
  } catch (error) {
    if (error.code === 11000) {
      const existing = await FeeTransaction.findOne({ idempotencyKey: body.idempotencyKey });
      if (existing && existing.requestFingerprint === requestFingerprint) return getTransactionWithAllocations(existing._id);
      if (existing) fail('Idempotency key was already used with a different payment request', 409, 'IDEMPOTENCY_CONFLICT');
      fail('Duplicate transaction or receipt identity; payment was not confirmed', 409, 'DUPLICATE_PAYMENT');
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

const getStudentLedger = async (studentId, academicSessionId) => {
  const { student, academicSession, ledger, identity } = await getStudentSessionLedger(studentId, academicSessionId);
  return {
    student: { _id: student._id, fullName: student.fullName, admissionNumber: student.admissionNumber, rollNumber: student.rollNumber, className: student.class?.name || student.className },
    academicSession: { _id: academicSession._id, sessionName: academicSession.sessionName, startDate: academicSession.startDate, endDate: academicSession.endDate, feeCollectionEnabled: Boolean(academicSession.feeCollectionEnabled) },
    ledger: { _id: ledger._id, ledgerIdentityId: identity._id, ledgerVersion: 'V2_PAISE', totalFeePaise: ledger.totalFeePaise || 0, totalPaidPaise: ledger.totalPaidPaise || 0, totalDiscountPaise: ledger.totalDiscountPaise || 0, totalWaivedPaise: ledger.totalWaivedPaise || 0, outstandingPaise: ledger.outstandingPaise || 0, feeItems: ledger.feeItems || [] },
  };
};


const customFeeDetails = async (body, user, dbSession = null, requireCollectionEnabled = false) => {
  if (!body || !body.studentId || !body.academicSessionId || !body.feeHeadId) fail('Student, academic session and fee head are required');
  const amountPaise = paise(body.amountPaise, 'amountPaise');
  const description = String(body.description || '').trim();
  if (description.length < 3 || description.length > 240) fail('Custom fee description must contain 3 to 240 characters');
  const billingPeriod = String(body.billingPeriod || '').trim();
  if (!/^\d{4}-\d{2}$/.test(billingPeriod)) fail('Billing period must use YYYY-MM format');
  const idempotencyKey = String(body.idempotencyKey || '').trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) fail('Custom fee idempotency key must contain 16 to 128 safe characters');
  const dueDate = new Date(body.dueDate);
  if (!body.dueDate || Number.isNaN(dueDate.getTime())) fail('A valid custom fee due date is required');
  const { student, academicSession, ledger, identity } = await getStudentSessionLedger(body.studentId, body.academicSessionId, dbSession);
  if (requireCollectionEnabled && !academicSession.feeCollectionEnabled) fail('Fee collection is not enabled for this academic session', 409, 'SESSION_COLLECTION_DISABLED');
  if (dueDate < new Date(academicSession.startDate) || dueDate > new Date(academicSession.endDate)) fail('Custom fee due date must fall within the selected academic session');
  const [year, month] = billingPeriod.split('-').map(Number);
  if (month < 1 || month > 12 || year < new Date(academicSession.startDate).getUTCFullYear() - 1 || year > new Date(academicSession.endDate).getUTCFullYear() + 1) fail('Custom fee billing period is outside the selected academic session');
  if (dueDate.getUTCFullYear() !== year || dueDate.getUTCMonth() + 1 !== month) fail('Custom fee due date must fall within the selected billing period');
  if (String(identity.instituteKey) !== String(user?.instituteKey || 'default')) fail('Financial record is outside the authorized institute', 403, 'INSTITUTE_MISMATCH');
  let feeHeadQuery = FeeHead.findOne({ _id: objectId(body.feeHeadId, 'feeHeadId'), instituteKey: identity.instituteKey, isActive: true, category: { $in: ['OTHER', 'CUSTOM'] } });
  if (dbSession) feeHeadQuery = feeHeadQuery.session(dbSession);
  const feeHead = await feeHeadQuery.lean();
  if (!feeHead) fail('An active CUSTOM or OTHER fee head in the same institute is required', 404, 'CUSTOM_FEE_HEAD_NOT_FOUND');
  const details = { studentId: String(student._id), academicSessionId: String(academicSession._id), feeHeadId: String(feeHead._id), amountPaise, description, billingPeriod, dueDate: dueDate.toISOString() };
  const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify(details)).digest('hex');
  const keyHash = crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40);
  const itemKey = 'CUSTOM:' + keyHash;
  const existing = ledger.feeItems.find((item) => item.itemKey === itemKey);
  if (existing && existing.snapshot?.customFeeFingerprint !== requestFingerprint) fail('Custom fee idempotency key was reused with different details', 409, 'IDEMPOTENCY_CONFLICT');
  let priorAuditQuery = FeeAuditLog.findOne({ ledgerIdentity: identity._id, action: 'V2_CUSTOM_FEE_CREATED', 'metadata.idempotencyKey': idempotencyKey }).select('_id');
  if (dbSession) priorAuditQuery = priorAuditQuery.session(dbSession);
  const priorAudit = await priorAuditQuery.lean();
  if (priorAudit && !existing) fail('This custom fee idempotency key was already consumed by a cancelled fee', 409, 'IDEMPOTENCY_KEY_CONSUMED');
  return { student, academicSession, ledger, identity, feeHead, amountPaise, description, billingPeriod, dueDate, idempotencyKey, requestFingerprint, itemKey, existing };
};

const previewCustomFee = async (body, user) => {
  const details = await customFeeDetails(body, user);
  return {
    ledgerVersion: 'V2_PAISE', student: { _id: details.student._id, fullName: details.student.fullName, admissionNumber: details.student.admissionNumber },
    academicSession: { _id: details.academicSession._id, sessionName: details.academicSession.sessionName },
    feeHead: { _id: details.feeHead._id, name: details.feeHead.name, code: details.feeHead.code },
    amountPaise: details.amountPaise, description: details.description, billingPeriod: details.billingPeriod,
    dueDate: details.dueDate, itemKey: details.itemKey, alreadyCreated: Boolean(details.existing),
  };
};

const createCustomFee = async (body, user) => {
  if (process.env.FEE_V2_FINANCIAL_WRITES_ENABLED !== 'true') fail('V2 financial writes are disabled; custom fee was not created', 503, 'V2_FINANCIAL_WRITES_DISABLED');
  if (!(await transactionCapable())) fail('Custom fee creation requires MongoDB transactions; no sequential-write fallback is allowed', 503, 'TRANSACTIONS_REQUIRED');
  const dbSession = await mongoose.startSession();
  try {
    let result;
    await dbSession.withTransaction(async () => {
      const details = await customFeeDetails(body, user, dbSession, true);
      if (details.existing) {
        result = { item: details.existing, alreadyCreated: true };
        return;
      }
      const item = {
        itemKey: details.itemKey, feeHead: details.feeHead._id, studentFeeAssignment: null, transportFeeAssignment: null,
        billingMonth: details.billingPeriod, amountPaise: details.amountPaise, discountPaise: 0, waivedAmountPaise: 0,
        paidAmountPaise: 0, outstandingAmountPaise: details.amountPaise, dueDate: details.dueDate,
        billingStatus: details.dueDate > new Date() ? 'UPCOMING' : 'DUE',
        snapshot: {
          feeHeadName: details.feeHead.name, feeHeadCode: details.feeHead.code, frequency: 'ONE_TIME',
          periodLabel: details.billingPeriod, coverageMonths: [details.billingPeriod], customFee: true,
          customFeeDescription: details.description, customFeeIdempotencyKey: details.idempotencyKey,
          customFeeFingerprint: details.requestFingerprint, createdBy: String(user?._id || ''),
        },
      };
      details.ledger.feeItems.push(item);
      details.ledger.totalFeePaise = sumSafe(details.ledger.feeItems.map((row) => row.amountPaise));
      details.ledger.totalPaidPaise = sumSafe(details.ledger.feeItems.map((row) => row.paidAmountPaise || 0));
      details.ledger.totalDiscountPaise = sumSafe(details.ledger.feeItems.map((row) => row.discountPaise || 0));
      details.ledger.totalWaivedPaise = sumSafe(details.ledger.feeItems.map((row) => row.waivedAmountPaise || 0));
      details.ledger.outstandingPaise = sumSafe(details.ledger.feeItems.map((row) => row.outstandingAmountPaise));
      details.ledger.updatedBy = user?._id || null;
      await details.ledger.save({ session: dbSession });
      await FeeAuditLog.create([{
        instituteKey: details.identity.instituteKey, action: 'V2_CUSTOM_FEE_CREATED', user: user?._id || null,
        student: details.student._id, academicSession: details.academicSession._id, feeLedger: null,
        ledgerIdentity: details.identity._id, ledgerVersion: 'V2_PAISE',
        previousValues: { outstandingPaise: details.ledger.outstandingPaise - details.amountPaise },
        updatedValues: { outstandingPaise: details.ledger.outstandingPaise, itemKey: details.itemKey, amountPaise: details.amountPaise },
        reason: details.description, metadata: { feeHead: details.feeHead._id, billingPeriod: details.billingPeriod, dueDate: details.dueDate, idempotencyKey: details.idempotencyKey },
      }], { session: dbSession });
      result = { item: details.ledger.feeItems.find((row) => row.itemKey === details.itemKey), alreadyCreated: false };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } catch (error) {
    if (error?.code === 11000) fail('Concurrent custom fee request conflicted; refresh the ledger and retry with the same idempotency key', 409, 'CUSTOM_FEE_DUPLICATE');
    throw error;
  } finally {
    await dbSession.endSession();
  }
};

const cancelCustomFee = async (studentId, academicSessionId, itemKey, body, user) => {
  if (process.env.FEE_V2_FINANCIAL_WRITES_ENABLED !== 'true') fail('V2 financial writes are disabled; custom fee was not cancelled', 503, 'V2_FINANCIAL_WRITES_DISABLED');
  if (!(await transactionCapable())) fail('Custom fee cancellation requires MongoDB transactions', 503, 'TRANSACTIONS_REQUIRED');
  const reason = String(body?.reason || '').trim();
  if (reason.length < 8) fail('Custom fee cancellation reason must contain at least 8 characters');
  const dbSession = await mongoose.startSession();
  try {
    let result;
    await dbSession.withTransaction(async () => {
      const { student, academicSession, ledger, identity } = await getStudentSessionLedger(studentId, academicSessionId, dbSession);
      if (String(identity.instituteKey) !== String(user?.instituteKey || 'default')) fail('Financial record is outside the authorized institute', 403, 'INSTITUTE_MISMATCH');
      const item = ledger.feeItems.find((row) => row.itemKey === String(itemKey));
      if (!item || item.snapshot?.customFee !== true) fail('Custom V2 fee item not found', 404, 'CUSTOM_FEE_NOT_FOUND');
      if (item.paidAmountPaise || item.waivedAmountPaise || item.discountPaise) fail('A paid or concession-adjusted custom fee cannot be cancelled; use the approved financial correction workflow', 409, 'CUSTOM_FEE_ALREADY_ADJUSTED');
      const allocation = await PaymentAllocation.findOne({ ledgerIdentity: identity._id, feeItemKey: item.itemKey }).session(dbSession).lean();
      if (allocation) fail('A custom fee with payment allocation history cannot be cancelled', 409, 'CUSTOM_FEE_HAS_ALLOCATIONS');
      const previousOutstanding = ledger.outstandingPaise;
      ledger.feeItems = ledger.feeItems.filter((row) => row.itemKey !== item.itemKey);
      ledger.totalFeePaise = sumSafe(ledger.feeItems.map((row) => row.amountPaise));
      ledger.totalPaidPaise = sumSafe(ledger.feeItems.map((row) => row.paidAmountPaise || 0));
      ledger.totalDiscountPaise = sumSafe(ledger.feeItems.map((row) => row.discountPaise || 0));
      ledger.totalWaivedPaise = sumSafe(ledger.feeItems.map((row) => row.waivedAmountPaise || 0));
      ledger.outstandingPaise = sumSafe(ledger.feeItems.map((row) => row.outstandingAmountPaise));
      ledger.updatedBy = user?._id || null;
      await ledger.save({ session: dbSession });
      await FeeAuditLog.create([{
        instituteKey: identity.instituteKey, action: 'V2_CUSTOM_FEE_CANCELLED', user: user?._id || null,
        student: student._id, academicSession: academicSession._id, ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE',
        previousValues: { outstandingPaise: previousOutstanding, itemKey: item.itemKey },
        updatedValues: { outstandingPaise: ledger.outstandingPaise }, reason,
        metadata: { feeHead: item.feeHead, billingPeriod: item.billingMonth, amountPaise: item.amountPaise, idempotencyKey: item.snapshot?.customFeeIdempotencyKey || null },
      }], { session: dbSession });
      result = { itemKey: item.itemKey, cancelled: true, outstandingPaise: ledger.outstandingPaise };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } finally {
    await dbSession.endSession();
  }
};

const listStudentHistory = async (studentId, academicSessionId) => {
  const filter = { student: objectId(studentId, 'studentId'), financialSchemaVersion: 2 };
  if (academicSessionId) filter.academicSession = objectId(academicSessionId, 'academicSessionId');
  const transactions = await FeeTransaction.find(filter).populate('collector', 'name fullName email').sort({ paymentDate: -1, createdAt: -1 }).limit(200).lean();
  const ids = transactions.map((transaction) => transaction._id);
  const allocations = ids.length ? await PaymentAllocation.find({ paymentTransaction: { $in: ids } }).sort({ allocatedAt: 1 }).lean() : [];
  const byTransaction = new Map();
  for (const allocation of allocations) {
    const key = String(allocation.paymentTransaction);
    if (!byTransaction.has(key)) byTransaction.set(key, []);
    byTransaction.get(key).push(allocation);
  }
  return transactions.map((transaction) => ({ ...transaction, allocations: byTransaction.get(String(transaction._id)) || [] }));
};

const listStudentActivity = async (studentId, academicSessionId, query = {}, user = {}) => {
  const { student, academicSession, identity } = await getStudentSessionLedger(studentId, academicSessionId);
  if (String(identity.instituteKey) !== String(user?.instituteKey || 'default')) fail('Financial activity is outside the authorized institute', 403, 'INSTITUTE_MISMATCH');
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  const offset = Math.max(0, Number.parseInt(query.offset, 10) || 0);
  const [transactions, reversals, waivers, settlements, audits] = await Promise.all([
    FeeTransaction.find({ ledgerIdentity: identity._id, student: student._id, academicSession: academicSession._id, financialSchemaVersion: 2, amountUnit: 'PAISE' }).populate('collector', 'name fullName').sort({ paymentDate: -1, createdAt: -1 }).limit(500).lean(),
    PaymentReversal.find({ ledgerIdentity: identity._id, student: student._id, academicSession: academicSession._id, ledgerVersion: 'V2_PAISE' }).populate('originalTransaction', 'receiptNumber transactionId').populate('requestedBy', 'name fullName').populate('approvedBy', 'name fullName').sort({ createdAt: -1 }).limit(500).lean(),
    FeeWaiver.find({ ledgerIdentity: identity._id, studentId: student._id, academicSession: academicSession._id, ledgerVersion: 'V2_PAISE', amountUnit: 'PAISE' }).populate('feeHead', 'name code').populate('requestedBy', 'name fullName').populate('approvedBy', 'name fullName').sort({ createdAt: -1 }).limit(500).lean(),
    FeeSettlement.find({ ledgerIdentity: identity._id, student: student._id, academicSession: academicSession._id, ledgerVersion: 'V2_PAISE' }).populate('feeHead', 'name code').populate('requestedBy', 'name fullName').populate('approvedBy', 'name fullName').sort({ createdAt: -1 }).limit(500).lean(),
    FeeAuditLog.find({ ledgerIdentity: identity._id, student: student._id, academicSession: academicSession._id, ledgerVersion: 'V2_PAISE' }).populate('user', 'name fullName').sort({ occurredAt: -1, createdAt: -1 }).limit(500).lean(),
  ]);
  const transactionIds = transactions.map((row) => row._id);
  const allocations = transactionIds.length
    ? await PaymentAllocation.find({ ledgerIdentity: identity._id, paymentTransaction: { $in: transactionIds }, ledgerVersion: 'V2_PAISE' }).populate('feeHead', 'name code').sort({ allocatedAt: 1 }).lean()
    : [];
  const allocationsByTransaction = new Map();
  for (const allocation of allocations) {
    const key = String(allocation.paymentTransaction);
    if (!allocationsByTransaction.has(key)) allocationsByTransaction.set(key, []);
    allocationsByTransaction.get(key).push(allocation);
  }
  const events = [];
  for (const row of transactions) {
    const rows = allocationsByTransaction.get(String(row._id)) || [];
    events.push({
      id: 'payment:' + row._id, eventType: 'PAYMENT', eventStatus: row.status,
      student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
      academicSession: { _id: academicSession._id, name: academicSession.sessionName },
      feePeriods: [...new Set(rows.map((allocation) => allocation.billingMonth))],
      feeHeads: [...new Set(rows.map((allocation) => allocation.feeHead?.name || 'Fee'))],
      amountPaise: row.amountPaise, occurredAt: row.paymentDate || row.createdAt,
      actor: row.collector?.fullName || row.collector?.name || null,
      reference: row.receiptNumber || row.transactionId || String(row._id), reason: row.remarks || '',
      paymentMethod: row.paymentMethod || row.paymentMode || null,
    });
  }
  for (const row of reversals) events.push({
    id: 'reversal:' + row._id, eventType: 'PAYMENT_REVERSAL', eventStatus: row.status,
    student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
    academicSession: { _id: academicSession._id, name: academicSession.sessionName },
    feePeriods: [], feeHeads: [], amountPaise: row.amountPaise, occurredAt: row.processedAt || row.approvedAt || row.createdAt,
    actor: row.approvedBy?.fullName || row.approvedBy?.name || row.requestedBy?.fullName || row.requestedBy?.name || null,
    reference: row.originalTransaction?.receiptNumber || row.originalTransaction?.transactionId || String(row.originalTransaction?._id || row._id),
    reason: row.decisionReason || row.reason || '',
  });
  for (const row of waivers) events.push({
    id: 'waiver:' + row._id, eventType: 'WAIVER_CONCESSION', eventStatus: row.approvalStatus,
    student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
    academicSession: { _id: academicSession._id, name: academicSession.sessionName },
    feePeriods: row.feeItemKeys || [], feeHeads: row.feeHead?.name ? [row.feeHead.name] : [],
    amountPaise: row.waivedAmountPaise || row.approvedAmountPaise || row.requestedAmountPaise || 0,
    occurredAt: row.approvedAt || row.requestedAt || row.createdAt,
    actor: row.approvedBy?.fullName || row.approvedBy?.name || row.requestedBy?.fullName || row.requestedBy?.name || null,
    reference: String(row._id), reason: row.reason || row.rejectionReason || '',
  });
  for (const row of settlements) events.push({
    id: 'settlement:' + row._id, eventType: 'SETTLEMENT_WRITE_OFF', eventStatus: row.status,
    student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
    academicSession: { _id: academicSession._id, name: academicSession.sessionName },
    feePeriods: row.feeItemKeys || (row.billingMonth ? [row.billingMonth] : []), feeHeads: row.feeHead?.name ? [row.feeHead.name] : [],
    amountPaise: row.approvedAmountPaise || row.amountPaise, occurredAt: row.appliedAt || row.approvedAt || row.requestedAt || row.createdAt,
    actor: row.approvedBy?.fullName || row.approvedBy?.name || row.requestedBy?.fullName || row.requestedBy?.name || null,
    reference: row.settlementReference || String(row._id), reason: row.reason || row.rejectionReason || '',
  });
  const representedAuditActions = new Set(['V2_PAYMENT_COLLECTED', 'V2_PAYMENT_REVERSED', 'V2_RELIEF_APPLIED']);
  for (const row of audits) {
    if (representedAuditActions.has(row.action)) continue;
    events.push({
      id: 'audit:' + row._id, eventType: 'AUDIT_ADJUSTMENT', eventStatus: 'RECORDED',
      student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
      academicSession: { _id: academicSession._id, name: academicSession.sessionName },
      feePeriods: row.metadata?.billingPeriod ? [row.metadata.billingPeriod] : (row.metadata?.feeItemKey ? [row.metadata.feeItemKey] : []),
      feeHeads: row.metadata?.feeHeadName ? [row.metadata.feeHeadName] : [],
      amountPaise: row.updatedValues?.amountPaise || row.updatedValues?.waivedAmountPaise || row.metadata?.amountPaise || 0,
      occurredAt: row.occurredAt || row.createdAt, actor: row.user?.fullName || row.user?.name || null,
      reference: String(row._id), reason: row.reason || row.action,
    });
  }
  events.sort((a, b) => new Date(b.occurredAt || 0).getTime() - new Date(a.occurredAt || 0).getTime() || String(b.id).localeCompare(String(a.id)));
  return {
    student: { _id: student._id, name: student.fullName, admissionNumber: student.admissionNumber },
    academicSession: { _id: academicSession._id, name: academicSession.sessionName },
    items: events.slice(offset, offset + limit), total: events.length, limit, offset, hasMore: offset + limit < events.length,
  };
};

const findByReceipt = async (receiptNumber, user = null) => {
  const transaction = await FeeTransaction.findOne({ receiptNumber: String(receiptNumber || '').trim(), type: 'V2_FEE_COLLECTION', status: 'Paid', financialSchemaVersion: 2, amountUnit: 'PAISE' }).populate('student', 'fullName admissionNumber rollNumber').populate('collector', 'name fullName email');
  if (!transaction) fail('V2 receipt not found', 404, 'RECEIPT_NOT_FOUND');
  const identity = await FinancialLedgerIdentity.findById(transaction.ledgerIdentity).select('instituteKey ledgerVersion ledgerModel').lean();
  if (!identity || identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') fail('Receipt ledger identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
  if (user) assertUserInstitute(identity, user);
  const allocations = await PaymentAllocation.find({ paymentTransaction: transaction._id, ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE' }).sort({ allocatedAt: 1 }).lean();
  return { transaction, allocations, receiptSnapshot: transaction.receiptSnapshot || null };
};

const findPaymentByReference = async (reference, user = null) => {
  const value = String(reference || '').trim();
  if (!value || value.length > 100) fail('Invalid payment reference', 400, 'INVALID_REFERENCE');
  const transaction = await FeeTransaction.findOne({
    $or: [{ receiptNumber: value }, { transactionId: value }],
    type: 'V2_FEE_COLLECTION', status: 'Paid',
    financialSchemaVersion: 2, amountUnit: 'PAISE', ledgerIdentity: { $ne: null },
  }).populate('student', 'fullName admissionNumber rollNumber className section').lean();
  if (!transaction) fail('V2 payment not found', 404, 'PAYMENT_NOT_FOUND');
  const identity = await FinancialLedgerIdentity.findById(transaction.ledgerIdentity).select('instituteKey student academicSession ledgerVersion ledgerModel').lean();
  if (!identity || identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2' || String(identity.student) !== String(transaction.student?._id || transaction.student)) fail('V2 payment identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
  if (user) assertUserInstitute(identity, user);
  const allocations = await PaymentAllocation.find({ paymentTransaction: transaction._id, ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE' }).sort({ allocatedAt: 1 }).lean();
  return { transaction, allocations, instituteKey: identity.instituteKey };
};

const previewReversal = async (body, user) => {
  const originalTransactionId = objectId(body.originalTransactionId, 'originalTransactionId');
  const amountPaise = paise(body.amountPaise, 'amountPaise');
  const original = await FeeTransaction.findOne({
    _id: originalTransactionId, type: 'V2_FEE_COLLECTION', financialSchemaVersion: 2, amountUnit: 'PAISE', status: 'Paid',
  }).lean();
  if (!original) fail('Original successful V2 payment not found', 404, 'ORIGINAL_PAYMENT_NOT_FOUND');
  const identity = await FinancialLedgerIdentity.findById(original.ledgerIdentity).lean();
  if (!identity || identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') {
    fail('Original payment identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
  }
  assertUserInstitute(identity, user);
  await PaymentReversal.assertWithinOriginalPayment(original._id, amountPaise);
  const originalAllocations = await PaymentAllocation.find({
    paymentTransaction: original._id, status: 'ALLOCATED',
  }).populate('feeHead', 'name code').sort({ allocatedAt: -1, _id: -1 }).lean();
  const allocationIds = originalAllocations.map((item) => item._id);
  const reversedRows = allocationIds.length ? await PaymentAllocation.aggregate([
    { $match: { reversalOf: { $in: allocationIds }, status: 'REVERSED' } },
    { $group: { _id: '$reversalOf', total: { $sum: '$allocatedAmountPaise' } } },
  ]) : [];
  const reversedById = new Map(reversedRows.map((row) => [String(row._id), row.total]));
  const identityIds = [...new Set(originalAllocations.map((item) => String(item.ledgerIdentity)))];
  if (identityIds.length !== 1 || identityIds[0] !== String(identity._id)) {
    fail('Payment allocations do not share one V2 ledger identity', 409, 'MULTI_LEDGER_REVERSAL_UNSUPPORTED');
  }
  const ledger = await FeeLedgerV2.findOne({ _id: identity.ledgerDocumentId, ledgerIdentity: identity._id }).lean();
  await assertVerifiedV2LedgerHistory(ledger, original.student, original.academicYear, null, identity);
  const affectedKeys = [...new Set(originalAllocations.map((item) => item.feeItemKey))];
  const affectedItems = (ledger?.feeItems || []).filter((item) => affectedKeys.includes(item.itemKey));
  if (affectedItems.length !== affectedKeys.length) fail('Original payment allocation references a missing ledger item', 409, 'ALLOCATION_LEDGER_MISMATCH');
  await assertLedgerAllocationReconciles(ledger, affectedItems);
  let remaining = amountPaise;
  const impact = [];
  for (const allocation of originalAllocations) {
    if (!remaining) break;
    const alreadyReversedPaise = reversedById.get(String(allocation._id)) || 0;
    const availablePaise = allocation.allocatedAmountPaise - alreadyReversedPaise;
    if (availablePaise <= 0) continue;
    const reversalAmountPaise = Math.min(remaining, availablePaise);
    const item = ledger.feeItems.find((entry) => entry.itemKey === allocation.feeItemKey);
    if (!item || item.paidAmountPaise < reversalAmountPaise) fail('Ledger balance no longer supports this reversal', 409, 'REVERSAL_BALANCE_CONFLICT');
    impact.push({
      feeItemKey: allocation.feeItemKey,
      feeHead: allocation.feeHead?.name || allocation.feeHead?.code || 'Fee',
      period: allocation.billingMonth,
      originalAllocatedPaise: allocation.allocatedAmountPaise,
      alreadyReversedPaise,
      reversalAmountPaise,
    });
    remaining -= reversalAmountPaise;
  }
  if (remaining !== 0) fail('Reversal amount exceeds unreversed original allocations', 409, 'REVERSAL_ALLOCATION_MISMATCH');
  const alreadyReversedPaise = reversedRows.reduce((sum, row) => sum + row.total, 0);
  if (!Number.isSafeInteger(alreadyReversedPaise) || alreadyReversedPaise < 0 || alreadyReversedPaise > original.amountPaise) fail('Existing reversal allocations do not reconcile', 409, 'REVERSAL_ALLOCATION_MISMATCH');
  return {
    receiptNumber: original.receiptNumber,
    originalAmountPaise: original.amountPaise,
    requestedReversalPaise: amountPaise,
    alreadyReversedPaise,
    remainingReversiblePaise: original.amountPaise - alreadyReversedPaise,
    allocationImpact: impact,
    allocationImpactTotalPaise: impact.reduce((sum, item) => sum + item.reversalAmountPaise, 0),
  };
};

const requestReversal = async (body, user) => {
  await assertPaymentInfrastructure();
  const originalTransactionId = objectId(body.originalTransactionId, 'originalTransactionId');
  const amountPaise = paise(body.amountPaise, 'amountPaise');
  const reason = String(body.reason || '').trim();
  if (reason.length < 8) fail('A meaningful reversal reason is required');
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(String(body.idempotencyKey || ''))) fail('A valid reversal idempotency key is required');
  const session = await mongoose.startSession();
  try {
    let reversal;
    await session.withTransaction(async () => {
      const existing = await PaymentReversal.findOne({ idempotencyKey: body.idempotencyKey }).session(session);
      if (existing) {
        if (String(existing.originalTransaction) !== String(originalTransactionId) || existing.amountPaise !== amountPaise || existing.reason !== reason) fail('Reversal idempotency key was used for a different request', 409, 'IDEMPOTENCY_CONFLICT');
        reversal = existing;
        return;
      }
      const original = await FeeTransaction.findOne({ _id: originalTransactionId, type: 'V2_FEE_COLLECTION', financialSchemaVersion: 2, amountUnit: 'PAISE', status: 'Paid' }).session(session);
      if (!original) fail('Original successful V2 payment not found', 404, 'ORIGINAL_PAYMENT_NOT_FOUND');
      const originalIdentity = await FinancialLedgerIdentity.findById(original.ledgerIdentity).session(session);
      if (!originalIdentity || originalIdentity.ledgerVersion !== 'V2_PAISE' || originalIdentity.ledgerModel !== 'FeeLedgerV2') fail('Original payment identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
      assertUserInstitute(originalIdentity, user);
      await PaymentReversal.assertWithinOriginalPayment(original._id, amountPaise, session);
      const record = new PaymentReversal({
        originalTransaction: original._id, student: original.student, academicSession: original.academicSession,
        ledgerIdentity: original.ledgerIdentity, ledgerVersion: 'V2_PAISE', amountPaise, reason, status: 'REQUESTED', requestedBy: user._id, idempotencyKey: body.idempotencyKey,
      });
      await record.save({ session });
      await FeeAuditLog.create([{
        action: 'V2_PAYMENT_REVERSAL_REQUESTED', user: user._id, student: original.student, transaction: original._id,
        ledgerIdentity: original.ledgerIdentity, ledgerVersion: 'V2_PAISE', reason, updatedValues: { reversalId: record._id, amountPaise, status: 'REQUESTED' },
      }], { session });
      reversal = record;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return reversal;
  } catch (error) {
    if (error.code === 11000) {
      const existing = await PaymentReversal.findOne({ idempotencyKey: body.idempotencyKey });
      if (existing && String(existing.originalTransaction) === String(originalTransactionId) &&
          existing.amountPaise === amountPaise && existing.reason === reason) return existing;
      if (existing) fail('Reversal idempotency key was used for a different request', 409, 'IDEMPOTENCY_CONFLICT');
      fail('Duplicate reversal request', 409, 'DUPLICATE_REVERSAL');
    }
    throw error;
  } finally { await session.endSession(); }
};

const listReversals = async (query = {}, user = null) => {
  const identityIds = user ? await FinancialLedgerIdentity.find({ instituteKey: user.instituteKey || 'default', ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2' }).distinct('_id') : [];
  const filter = { ledgerVersion: 'V2_PAISE', ...(user ? { ledgerIdentity: { $in: identityIds } } : {}) };
  if (query.status) {
    const status = String(query.status).toUpperCase();
    if (!['REQUESTED', 'APPROVED', 'PROCESSED', 'REJECTED'].includes(status)) fail('Invalid reversal status filter');
    filter.status = status;
  }
  return PaymentReversal.find(filter)
    .populate('student', 'fullName admissionNumber className section')
    .populate('originalTransaction', 'receiptNumber transactionId amountPaise paymentMode paymentDate status')
    .populate('requestedBy', 'name fullName email')
    .populate('approvedBy', 'name fullName email')
    .populate('rejectedBy', 'name fullName email')
    .sort({ createdAt: -1 }).limit(200).lean();
};

const rejectReversal = async (reversalId, decisionReason, user) => {
  const reason = String(decisionReason || '').trim();
  if (reason.length < 8 || reason.length > 500) fail('A meaningful rejection reason of 8–500 characters is required');
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const reversal = await PaymentReversal.findById(objectId(reversalId, 'reversalId')).session(session);
      if (!reversal) fail('Reversal request not found', 404, 'REVERSAL_NOT_FOUND');
      const identity = await FinancialLedgerIdentity.findById(reversal.ledgerIdentity).session(session);
      if (!identity || identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') fail('Reversal identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
      assertUserInstitute(identity, user);
      if (reversal.status === 'REJECTED') { result = reversal; return; }
      if (reversal.status !== 'REQUESTED') fail('Only a requested reversal can be rejected', 409, 'INVALID_REVERSAL_STATE');
      reversal.status = 'REJECTED';
      reversal.rejectedBy = user._id;
      reversal.rejectedAt = new Date();
      reversal.decisionReason = reason;
      await reversal.save({ session });
      await FeeAuditLog.create([{
        action: 'V2_PAYMENT_REVERSAL_REJECTED', user: user._id, student: reversal.student,
        transaction: reversal.originalTransaction, ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE',
        reason, updatedValues: { reversalId: reversal._id, amountPaise: reversal.amountPaise, status: 'REJECTED' },
      }], { session });
      result = reversal;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } finally { await session.endSession(); }
};

const approveReversal = async (reversalId, user) => {
  await assertPaymentInfrastructure();
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const reversal = await PaymentReversal.findById(objectId(reversalId, 'reversalId')).session(session);
      if (!reversal) fail('Reversal request not found', 404, 'REVERSAL_NOT_FOUND');
      const reversalIdentity = await FinancialLedgerIdentity.findById(reversal.ledgerIdentity).session(session);
      if (!reversalIdentity || reversalIdentity.ledgerVersion !== 'V2_PAISE' || reversalIdentity.ledgerModel !== 'FeeLedgerV2') fail('Reversal identity is invalid', 409, 'INVALID_V2_LEDGER_REFERENCE');
      assertUserInstitute(reversalIdentity, user);
      if (reversal.status === 'PROCESSED') { result = reversal; return; }
      if (reversal.status !== 'REQUESTED') fail('Only a requested reversal can be approved');
      const original = await FeeTransaction.findOne({ _id: reversal.originalTransaction, type: 'V2_FEE_COLLECTION', financialSchemaVersion: 2, amountUnit: 'PAISE', status: 'Paid' }).session(session);
      if (!original) fail('Original successful V2 payment not found', 404, 'ORIGINAL_PAYMENT_NOT_FOUND');
      await PaymentReversal.assertWithinOriginalPayment(original._id, reversal.amountPaise, session);
      const originalAllocations = await PaymentAllocation.find({ paymentTransaction: original._id, status: 'ALLOCATED' }).sort({ allocatedAt: -1, _id: -1 }).session(session);
      const allocationIds = originalAllocations.map((item) => item._id);
      const reversedRows = allocationIds.length ? await PaymentAllocation.aggregate([
        { $match: { reversalOf: { $in: allocationIds }, status: 'REVERSED' } },
        { $group: { _id: '$reversalOf', total: { $sum: '$allocatedAmountPaise' } } },
      ]).session(session) : [];
      const reversedById = new Map(reversedRows.map((row) => [String(row._id), row.total]));
      let remaining = reversal.amountPaise;
      const identityIds = [...new Set(originalAllocations.map((item) => String(item.ledgerIdentity)))];
      if (identityIds.length !== 1 || identityIds[0] !== String(original.ledgerIdentity)) fail('Payment allocations do not share one V2 ledger identity', 409, 'MULTI_LEDGER_REVERSAL_UNSUPPORTED');
      const identity = await FinancialLedgerIdentity.findById(identityIds[0]).session(session);
      if (!identity || identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') fail('Reversal identity is not a verified V2 ledger', 409, 'INVALID_V2_LEDGER_REFERENCE');
      const ledger = await FeeLedgerV2.findOne({ _id: identity.ledgerDocumentId, ledgerIdentity: identity._id }).session(session);
      await assertVerifiedV2LedgerHistory(ledger, original.student, original.academicYear, session, identity);
      const affectedKeys = [...new Set(originalAllocations.map((item) => item.feeItemKey))];
      const affectedItems = ledger.feeItems.filter((item) => affectedKeys.includes(item.itemKey));
      if (affectedItems.length !== affectedKeys.length) fail('Original payment allocation references a missing ledger item', 409, 'ALLOCATION_LEDGER_MISMATCH');
      await assertLedgerAllocationReconciles(ledger, affectedItems, session);
      const reversalTransaction = new FeeTransaction({
        student: original.student, amountUnit: 'PAISE', financialSchemaVersion: 2,
        amountPaise: reversal.amountPaise, academicSession: original.academicSession, ledgerIdentity: identity._id,
        type: 'V2_PAYMENT_REVERSAL', status: 'Failed', dueDate: new Date(), month: original.month,
        academicYear: original.academicYear, paymentMode: 'REVERSAL',
        transactionId: 'REV-' + crypto.randomUUID().toUpperCase(),
        idempotencyKey: 'REVERSAL-' + String(reversal._id),
        requestFingerprint: crypto.createHash('sha256').update(String(original._id) + ':' + String(reversal._id) + ':' + reversal.amountPaise).digest('hex'),
        remarks: reversal.reason, collector: user._id,
      });
      await reversalTransaction.save({ session });
      const compensatingAllocations = [];
      for (const originalAllocation of originalAllocations) {
        if (!remaining) break;
        const alreadyReversed = reversedById.get(String(originalAllocation._id)) || 0;
        const available = originalAllocation.allocatedAmountPaise - alreadyReversed;
        if (available <= 0) continue;
        const amount = Math.min(remaining, available);
        const item = ledger.feeItems.find((entry) => entry.itemKey === originalAllocation.feeItemKey);
        if (!item || item.paidAmountPaise < amount) fail('Ledger balance no longer supports this reversal', 409, 'REVERSAL_BALANCE_CONFLICT');
        item.paidAmountPaise -= amount;
        item.outstandingAmountPaise += amount;
        item.billingStatus = item.paidAmountPaise > 0 ? 'PARTIAL' : 'UNPAID';
        compensatingAllocations.push({
          paymentTransaction: reversalTransaction._id, student: original.student, academicSession: original.academicSession,
          ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE', billingMonth: originalAllocation.billingMonth, feeHead: originalAllocation.feeHead,
          feeItemKey: originalAllocation.feeItemKey, originalAmountPaise: originalAllocation.originalAmountPaise,
          payableAmountPaise: originalAllocation.payableAmountPaise, allocatedAmountPaise: amount,
          status: 'REVERSED', reversalOf: originalAllocation._id,
        });
        remaining -= amount;
      }
      if (remaining !== 0) fail('Reversal amount exceeds unreversed original allocations', 409, 'REVERSAL_ALLOCATION_MISMATCH');
      if (compensatingAllocations.length) await PaymentAllocation.insertMany(compensatingAllocations, { session, ordered: true });
      const totals = ledger.feeItems.reduce((acc, item) => {
        acc.fee += item.amountPaise; acc.discount += item.discountPaise || 0;
        acc.paid += item.paidAmountPaise || 0; acc.waived += item.waivedAmountPaise || 0;
        acc.outstanding += item.outstandingAmountPaise || 0; return acc;
      }, { fee: 0, discount: 0, paid: 0, waived: 0, outstanding: 0 });
      ledger.totalFeePaise = sumSafe([totals.fee]); ledger.totalPaidPaise = sumSafe([totals.paid]);
      ledger.totalDiscountPaise = sumSafe([totals.discount]); ledger.totalWaivedPaise = sumSafe([totals.waived]);
      ledger.outstandingPaise = sumSafe([totals.outstanding]);
      await ledger.save({ session });
      const reversedItems = ledger.feeItems.filter((item) => compensatingAllocations.some((row) => row.feeItemKey === item.itemKey));
      await assertLedgerAllocationReconciles(ledger, reversedItems, session);
      for (const item of reversedItems) await PaymentAllocation.assertV2FeeItemNotOverallocated(identity._id, item.itemKey, session);
      reversal.status = 'PROCESSED'; reversal.approvedBy = user._id; reversal.approvedAt = new Date();
      reversal.reversalTransaction = reversalTransaction._id; reversal.processedAt = new Date();
      await reversal.save({ session });
      await FeeAuditLog.create([{
        action: 'V2_PAYMENT_REVERSAL_PROCESSED', user: user._id, student: original.student,
        transaction: original._id, ledgerIdentity: identity._id, ledgerVersion: 'V2_PAISE', reason: reversal.reason,
        previousValues: { paidPaise: totals.paid + reversal.amountPaise, outstandingPaise: totals.outstanding - reversal.amountPaise },
        updatedValues: { paidPaise: totals.paid, outstandingPaise: totals.outstanding, reversalAmountPaise: reversal.amountPaise },
        metadata: { reversalId: reversal._id, reversalTransaction: reversalTransaction._id },
      }], { session });
      result = reversal;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } finally { await session.endSession(); }
};

module.exports = {
  PAYMENT_METHODS, allocatePayment, classifyStudentLedgerState, getPaymentStatus, getStudentLedger, getStudentLedgerClassification, previewPayment, recordPayment,
  listStudentHistory, listStudentActivity, findByReceipt, findPaymentByReference, previewCustomFee, createCustomFee, cancelCustomFee,
  previewReversal, requestReversal, listReversals, rejectReversal, approveReversal,
  transactionCapable, checkRequiredIndexes,
};