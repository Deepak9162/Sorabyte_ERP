const mongoose = require('mongoose');
const crypto = require('crypto');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const { resolveLedgerIdentity } = require('./financialLedgerIdentityService');
const FeeHead = require('../models/FeeHead');
const AcademicSession = require('../models/AcademicSession');
const Student = require('../models/Student');
const FeeAuditLog = require('../models/FeeAuditLog');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const { classifyFeeLedger, hasLegacyFinancialData } = require('./financialLedgerVersion');
const { transactionCapable } = require('./feePaymentV2Service');
const { percentageOfPaise } = require('../utils/money');

const fail = (message, statusCode = 400, code = 'VALIDATION_ERROR') => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};
const validId = (value, label) => {
  if (!mongoose.isValidObjectId(value)) fail('Invalid ' + label);
  return new mongoose.Types.ObjectId(value);
};
const safePaise = (value, label = 'amountPaise') => {
  if (!Number.isSafeInteger(value) || value <= 0) fail(label + ' must be a positive safe integer paise');
  return value;
};
const assertVerifiedV2Ledger = (ledger) => {
  const classification = classifyFeeLedger(ledger);
  if (classification.version === 'LEGACY_RUPEES') fail('This student has a legacy rupee fee ledger. V2 financial writes are not allowed on legacy ledgers.', 409, 'LEGACY_LEDGER_NOT_SUPPORTED');
  if (classification.version !== 'V2_PAISE') fail('Fee ledger is mixed or invalid (' + classification.reason + '). V2 financial writes are blocked.', 409, 'MIXED_LEDGER_FORMAT');
  return classification;
};
const assertNoLegacyTransactions = async (ledger, session = null) => {
  const yearPrefix = String(ledger.academicYear || '').match(/^(\d{4})/);
  const yearFilter = yearPrefix ? new RegExp('^' + yearPrefix[1] + '[-/]') : ledger.academicYear;
  const sessionScope = ledger.academicSession
    ? { $or: [{ academicSession: ledger.academicSession }, ...(yearFilter ? [{ academicYear: yearFilter }] : [])] }
    : { academicYear: yearFilter };
  let query = FeeTransaction.findOne({
    student: ledger.studentId,
    $and: [sessionScope, { $or: [{ financialSchemaVersion: { $ne: 2 } }, { amountUnit: { $ne: 'PAISE' } }] }],
  }).select('_id');
  if (session) query = query.session(session);
  const legacyTransaction = await query.lean();
  if (legacyTransaction) fail('Legacy rupee transaction history is attached to this fee ledger. V2 financial writes are blocked until a separately verified ledger history exists.', 409, 'MIXED_LEDGER_FORMAT');
};
const sumPaise = (values) => {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total) || total < 0) fail('Financial total exceeds the safe integer paise range', 409, 'PAISE_OVERFLOW');
  return total;
};
const instituteKeyFor = (user) => String(user?.instituteKey || 'default');
const assertOwnedSession = async (academicSessionId, user, session = null) => {
  let query = AcademicSession.exists({ _id: validId(academicSessionId, 'academicSessionId'), instituteKey: instituteKeyFor(user) });
  if (session) query = query.session(session);
  if (!await query) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
};
const fingerprint = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const requestKeyValid = (key) => /^[A-Za-z0-9._:-]{8,128}$/.test(String(key || ''));
const assertApprover = (user, requesterId, policy = {}) => {
  const role = String(user?.role || '').toLowerCase();
  const allowedRoles = policy.allowedApproverRoles || ['admin'];
  if (!allowedRoles.includes(role)) fail('Your role is not authorized to approve this concession', 403, 'APPROVAL_FORBIDDEN');
  if (policy.disallowSelfApproval !== false && String(requesterId) === String(user?._id)) fail('The requester cannot approve their own concession request', 403, 'SELF_APPROVAL_FORBIDDEN');
};

const REQUIRED_RELIEF_INDEXES = [
  ['feewaivers', 'uq_fee_waiver_request_idempotency'],
  ['feewaivers', 'uq_fee_waiver_pending_scope'],
  ['feewaivers', 'uq_fee_waiver_draft_scope'],
  ['feesettlements', 'uq_fee_settlement_request_idempotency'],
  ['feeledgers', 'studentId_1_academicYear_1'],
  ['feeledgers', 'uq_fee_ledger_student_session_v2'],
  ['financialledgeridentities', 'uq_financial_ledger_identity_version'],
  ['financialledgeridentities', 'uq_financial_ledger_primary_billing_authority'],
  ['financialledgeridentities', 'uq_financial_ledger_target_document'],
  ['feeledgerv2', 'uq_fee_ledger_v2_student_session'],
  ['feeledgerv2', 'uq_fee_ledger_v2_identity'],
];
const RELIEF_INDEX_EXPECTATIONS = {
  'feewaivers.uq_fee_waiver_request_idempotency': { key: { requestIdempotencyKey: 1 }, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
  'feewaivers.uq_fee_waiver_pending_scope': { key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'PENDING' } },
  'feewaivers.uq_fee_waiver_draft_scope': { key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'DRAFT' } },
  'feesettlements.uq_fee_settlement_request_idempotency': { key: { requestIdempotencyKey: 1 }, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
  'feeledgers.studentId_1_academicYear_1': { key: { studentId: 1, academicYear: 1 }, partialFilterExpression: null },
  'feeledgers.uq_fee_ledger_student_session_v2': { key: { academicSession: 1, studentId: 1 }, partialFilterExpression: { academicSession: { $type: 'objectId' } } },
  'financialledgeridentities.uq_financial_ledger_identity_version': { key: { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }, partialFilterExpression: null },
  'financialledgeridentities.uq_financial_ledger_primary_billing_authority': { key: { instituteKey: 1, student: 1, academicSession: 1 }, partialFilterExpression: { billingAuthority: 'PRIMARY' } },
  'financialledgeridentities.uq_financial_ledger_target_document': { key: { ledgerModel: 1, ledgerDocumentId: 1 }, partialFilterExpression: null },
  'feeledgerv2.uq_fee_ledger_v2_student_session': { key: { instituteKey: 1, studentId: 1, academicSession: 1 }, partialFilterExpression: null },
  'feeledgerv2.uq_fee_ledger_v2_identity': { key: { ledgerIdentity: 1 }, partialFilterExpression: null },
};
const checkReliefIndexes = async () => {
  if (mongoose.connection.readyState !== 1) return REQUIRED_RELIEF_INDEXES.map(([collection, name]) => collection + '.' + name);
  const missing = [];
  for (const [collection, name] of REQUIRED_RELIEF_INDEXES) {
    try {
      const indexes = await mongoose.connection.db.collection(collection).indexes();
      const actual = indexes.find((index) => index.name === name);
      const expected = RELIEF_INDEX_EXPECTATIONS[collection + '.' + name];
      const sameKey = actual && JSON.stringify(actual.key) === JSON.stringify(expected.key);
      const samePartial = actual && JSON.stringify(actual.partialFilterExpression || null) === JSON.stringify(expected.partialFilterExpression);
      if (!actual || actual.unique !== true || !sameKey || !samePartial) missing.push(collection + '.' + name + ' (definition mismatch)');
    } catch (_) {
      missing.push(collection + '.' + name + ' (collection/index unavailable)');
    }
  }
  return missing;
};
const assertReliefInfrastructure = async () => {
  if (process.env.FEE_V2_RELIEF_WRITES_ENABLED !== 'true') fail('V2 waiver and settlement writes are disabled by FEE_V2_RELIEF_WRITES_ENABLED', 503, 'V2_RELIEF_WRITES_DISABLED');
  let supported = false;
  try { supported = await transactionCapable(); } catch (_) { supported = false; }
  if (!supported) fail('Fee relief writes are disabled: MongoDB replica set or sharded-cluster transactions are required', 503, 'TRANSACTIONS_UNAVAILABLE');
  const missingIndexes = await checkReliefIndexes();
  if (missingIndexes.length) fail('Fee relief writes are disabled: required unique indexes are missing: ' + missingIndexes.join(', '), 503, 'RELIEF_INDEXES_MISSING');
};
const withFinancialTransaction = async (work) => {
  await assertReliefInfrastructure();
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } finally {
    await session.endSession();
  }
};
const getContext = async ({ studentId, academicSessionId, user, session }) => {
  const instituteKey = instituteKeyFor(user);
  const academicSession = await AcademicSession.findOne({
    _id: validId(academicSessionId, 'academicSessionId'),
    instituteKey,
  }).session(session);
  if (!academicSession) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const student = await Student.findById(validId(studentId, 'studentId')).session(session);
  if (!student || student.status !== 'Active') fail('Active student not found', 404, 'STUDENT_NOT_FOUND');
  if (student.instituteKey && String(student.instituteKey) !== instituteKey) fail('Student does not belong to this institute', 403, 'INSTITUTE_MISMATCH');
  const resolved = await resolveLedgerIdentity({ instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'V2_PAISE', session });
  if (!resolved.identity) {
    const legacy = await resolveLedgerIdentity({ instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'LEGACY_RUPEES', session });
    if (legacy.state === 'LEGACY_RUPEES' && legacy.ledger) fail('This student has a legacy rupee fee ledger. V2 relief is not allowed.', 409, 'LEGACY_LEDGER_NOT_SUPPORTED');
    fail('No registered V2 ledger exists for this student and session', 409, 'V2_LEDGER_NOT_READY');
  }
  require('./billingAuthorityService').assertPrimaryAuthority(resolved.identity, 'V2_PAISE');
  const ledger = await FeeLedgerV2.findOne({ _id: resolved.identity.ledgerDocumentId, ledgerIdentity: resolved.identity._id }).session(session);
  if (!ledger) fail('Registered V2 ledger target is missing', 409, 'MIXED_LEDGER_FORMAT');
  assertVerifiedV2Ledger(ledger);
  await assertNoLegacyTransactions(ledger, session);
  if (String(ledger.instituteKey) !== instituteKey || String(ledger.academicSession) !== String(academicSession._id)) fail('V2 ledger identity scope mismatch', 403, 'INSTITUTE_MISMATCH');
  return { student, academicSession, ledger, identity: resolved.identity };
};
const assertPaidAllocationsReconcile = async (ledger, items, session = null) => {
  const keys = items.map((item) => item.itemKey);
  if (!keys.length) return true;
  let aggregate = PaymentAllocation.aggregate([
    { $match: { ledgerIdentity: ledger.ledgerIdentity, feeItemKey: { $in: keys } } },
    { $group: {
      _id: '$feeItemKey',
      allocated: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'ALLOCATED'] }, { $eq: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      reversed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'REVERSED'] }, { $ne: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
    } },
  ]);
  if (session) aggregate = aggregate.session(session);
  const rows = await aggregate;
  const byKey = new Map(rows.map((row) => [String(row._id), row]));
  for (const item of items) {
    const row = byKey.get(item.itemKey);
    const net = (row?.allocated || 0) - (row?.reversed || 0);
    if (!Number.isSafeInteger(net) || net < 0 || net !== (item.paidAmountPaise || 0)) {
      fail('Payment allocations do not reconcile with fee item ' + item.itemKey + '; V2 relief is blocked.', 409, 'ALLOCATION_LEDGER_MISMATCH');
    }
  }
  return true;
};

const selectEligibleItems = async ({ body, context, session, user }) => {
  const { ledger } = context;
  const scopeType = String(body.scopeType || 'FEE_HEAD').toUpperCase();
  if (!['FEE_HEAD', 'FEE_ITEMS', 'STUDENT_SESSION', 'SESSION_WIDE'].includes(scopeType)) fail('Select a supported concession scope');
  let feeHead = null;
  let selected;
  if (scopeType === 'FEE_HEAD') {
    feeHead = await FeeHead.findOne({
      _id: validId(body.feeHeadId || body.feeHead, 'feeHeadId'),
      instituteKey: instituteKeyFor(user),
    }).session(session);
    if (!feeHead) fail('Fee head not found for this institute', 404, 'FEE_HEAD_NOT_FOUND');
    selected = ledger.feeItems.filter((item) => String(item.feeHead) === String(feeHead._id));
  } else if (scopeType === 'FEE_ITEMS') {
    if (!Array.isArray(body.feeItemKeys) || !body.feeItemKeys.length) fail('Select at least one fee item');
    const keys = body.feeItemKeys.map(String);
    if (new Set(keys).size !== keys.length) fail('Duplicate fee item selection');
    selected = keys.map((key) => ledger.feeItems.find((item) => item.itemKey === key));
    if (selected.some((item) => !item)) fail('A selected fee item does not belong to this student ledger');
  } else {
    selected = [...ledger.feeItems];
  }
  if (body.billingMonth) selected = selected.filter((item) => String(item.billingMonth) === String(body.billingMonth));
  if (!selected.length) fail('No fee items match the selected fee head, session or billing period');
  for (const item of selected) {
    const amount = item.amountPaise;
    const discount = item.discountPaise || 0;
    const waived = item.waivedAmountPaise || 0;
    const paid = item.paidAmountPaise || 0;
    const outstanding = item.outstandingAmountPaise;
    for (const [name, value] of Object.entries({ amountPaise: amount, discountPaise: discount, waivedAmountPaise: waived, paidAmountPaise: paid, outstandingAmountPaise: outstanding })) {
      if (!Number.isSafeInteger(value) || value < 0) fail('Invalid ' + name + ' on fee item ' + item.itemKey, 409, 'LEDGER_INTEGRITY_ERROR');
    }
    if (amount - discount - waived - paid !== outstanding) fail('Fee item balance does not reconcile: ' + item.itemKey, 409, 'LEDGER_INTEGRITY_ERROR');
  }
  await assertPaidAllocationsReconcile(ledger, selected, session);
  const eligible = selected.filter((item) => item.outstandingAmountPaise > 0);
  if (!eligible.length) fail('Selected fee items have no outstanding balance');
  return { scopeType, feeHead, items: eligible, outstandingPaise: sumPaise(eligible.map((item) => item.outstandingAmountPaise)) };
};
const calculateRequestedAmount = (body, outstandingPaise) => {
  const type = String(body.waiverType || 'FULL').toUpperCase();
  let amount;
  let percentage = 0;
  if (type === 'FULL') { amount = outstandingPaise; percentage = 100; }
  else if (type === 'PERCENTAGE' || type === 'PARTIAL') {
    percentage = Number(body.percentage);
    if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) fail('Percentage must be greater than 0 and at most 100');
    amount = percentageOfPaise(outstandingPaise, percentage);
  } else if (type === 'FIXED') {
    amount = safePaise(Number(body.amountPaise), 'amountPaise');
  } else fail('Waiver type must be FULL, PERCENTAGE or FIXED');
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > outstandingPaise) fail('Requested concession exceeds the eligible outstanding balance', 409, 'OVER_WAIVER');
  return { type: type === 'PARTIAL' ? 'PERCENTAGE' : type, percentage, amountPaise: amount };
};
const makePreview = ({ context, selection, calculation }) => ({
  student: { _id: context.student._id, fullName: context.student.fullName, admissionNumber: context.student.admissionNumber, className: context.student.className },
  academicSession: { _id: context.academicSession._id, sessionName: context.academicSession.sessionName },
  feeHead: selection.feeHead ? { _id: selection.feeHead._id, name: selection.feeHead.name, code: selection.feeHead.code, category: selection.feeHead.category } : null,
  scopeType: selection.scopeType,
  eligibleOutstandingPaise: selection.outstandingPaise,
  requestedAmountPaise: calculation.amountPaise,
  remainingPayablePaise: selection.outstandingPaise - calculation.amountPaise,
  feeItems: selection.items.map((item) => ({
    itemKey: item.itemKey, feeHead: item.feeHead, billingMonth: item.billingMonth,
    originalAmountPaise: item.amountPaise, discountPaise: item.discountPaise || 0,
    waivedAmountPaise: item.waivedAmountPaise || 0, paidAmountPaise: item.paidAmountPaise || 0,
    outstandingAmountPaise: item.outstandingAmountPaise,
  })),
});
const loadPreviewContext = async (body, user) => {
  const academicSession = await AcademicSession.findOne({ _id: validId(body.academicSessionId, 'academicSessionId'), instituteKey: instituteKeyFor(user) }).lean();
  if (!academicSession) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const student = await Student.findById(validId(body.studentId, 'studentId')).lean();
  if (!student || student.status !== 'Active') fail('Active student not found', 404, 'STUDENT_NOT_FOUND');
  if (student.instituteKey && String(student.instituteKey) !== instituteKeyFor(user)) fail('Student does not belong to this institute', 403, 'INSTITUTE_MISMATCH');
  const resolved = await resolveLedgerIdentity({ instituteKey: instituteKeyFor(user), studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'V2_PAISE' });
  if (!resolved.identity) {
    const legacy = await resolveLedgerIdentity({ instituteKey: instituteKeyFor(user), studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'LEGACY_RUPEES' });
    if (legacy.state === 'LEGACY_RUPEES' && legacy.ledger) fail('This student has a legacy rupee fee ledger. V2 relief is not allowed.', 409, 'LEGACY_LEDGER_NOT_SUPPORTED');
    fail('No registered V2 ledger exists for this student and session', 409, 'V2_LEDGER_NOT_READY');
  }
  require('./billingAuthorityService').assertPrimaryAuthority(resolved.identity, 'V2_PAISE');
  const ledger = await FeeLedgerV2.findOne({ _id: resolved.identity.ledgerDocumentId, ledgerIdentity: resolved.identity._id }).lean();
  if (!ledger) fail('Registered V2 ledger target is missing', 409, 'MIXED_LEDGER_FORMAT');
  assertVerifiedV2Ledger(ledger);
  await assertNoLegacyTransactions(ledger);
  const context = { student, academicSession, ledger, identity: resolved.identity };
  const selection = await selectEligibleItems({ body, context, session: null, user });
  return { context, selection };
};
const previewWaiver = async (body, user) => {
  const { context, selection } = await loadPreviewContext(body, user);
  const calculation = calculateRequestedAmount(body, selection.outstandingPaise);
  return makePreview({ context, selection, calculation });
};

const createWaiverRequest = async (body, user) => {
  const requestIdempotencyKey = String(body.requestIdempotencyKey || '').trim();
  if (!requestKeyValid(requestIdempotencyKey)) fail('A valid request idempotency key is required');
  const reason = String(body.reason || '').trim();
  if (reason.length < 8) fail('A meaningful concession reason of at least 8 characters is required');
  const requestFingerprint = fingerprint({
    studentId: String(body.studentId), academicSessionId: String(body.academicSessionId),
    feeHeadId: String(body.feeHeadId || body.feeHead || ''), scopeType: String(body.scopeType || 'FEE_HEAD'),
    feeItemKeys: [...(body.feeItemKeys || [])].map(String).sort(), billingMonth: String(body.billingMonth || ''),
    waiverType: String(body.waiverType || 'FULL'), percentage: Number(body.percentage || 0),
    amountPaise: Number(body.amountPaise || 0), reason, draft: body.draft === true,
  });
  return withFinancialTransaction(async (session) => {
    const existing = await FeeWaiver.findOne({ requestIdempotencyKey }).session(session);
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) fail('Request idempotency key was used for a different concession', 409, 'IDEMPOTENCY_CONFLICT');
      await assertOwnedSession(existing.academicSession, user, session);
      return existing;
    }
    const context = await getContext({ studentId: body.studentId, academicSessionId: body.academicSessionId, user, session });
    const selection = await selectEligibleItems({ body, context, session, user });
    const pendingOverlap = await FeeWaiver.findOne({
      amountUnit: 'PAISE', studentId: context.student._id, academicSession: context.academicSession._id,
      approvalStatus: { $in: ['DRAFT', 'PENDING'] }, feeItemKeys: { $in: selection.items.map((item) => item.itemKey) },
    }).session(session);
    if (pendingOverlap) fail('A draft or pending waiver request already covers one or more selected fee items', 409, 'DUPLICATE_PENDING_WAIVER');
    const calculation = calculateRequestedAmount(body, selection.outstandingPaise);
    const now = new Date();
    const policy = context.academicSession.concessionApprovalPolicy?.toObject?.() || context.academicSession.concessionApprovalPolicy || {};
    const [waiver] = await FeeWaiver.create([{
      studentId: context.student._id,
      academicYear: context.academicSession.sessionName,
      academicSession: context.academicSession._id,
      ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE',
      feeHead: selection.feeHead?._id || null,
      feeItemKeys: selection.items.map((item) => item.itemKey),
      scopeType: selection.scopeType,
      waiverType: calculation.type,
      percentage: calculation.percentage,
      amountUnit: 'PAISE',
      requestedAmountPaise: calculation.amountPaise,
      originalFeeAmountPaise: selection.outstandingPaise,
      payableAmountPaise: selection.outstandingPaise - calculation.amountPaise,
      approvalStatus: body.draft === true ? 'DRAFT' : 'PENDING',
      status: 'Inactive',
      reason,
      remarks: reason,
      effectiveFrom: now,
      requestedBy: user._id,
      requestedAt: now,
      createdBy: user._id,
      requestIdempotencyKey,
      requestFingerprint,
      approvalPolicySnapshot: { disallowSelfApproval: policy.disallowSelfApproval !== false, allowedApproverRoles: policy.allowedApproverRoles || ['admin'] },
    }], { session, ordered: true });
    await FeeAuditLog.create([{
      instituteKey: instituteKeyFor(user), action: body.draft === true ? 'FEE_WAIVER_DRAFT_SAVED' : 'FEE_WAIVER_REQUESTED', user: user._id,
      student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE', reason,
      previousValues: { outstandingPaise: selection.outstandingPaise },
      updatedValues: { requestedAmountPaise: calculation.amountPaise, status: body.draft === true ? 'DRAFT' : 'PENDING' },
      metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id, feeHead: selection.feeHead?._id || null, feeItemKeys: selection.items.map((item) => item.itemKey) },
    }], { session, ordered: true });
    return waiver;
  });
};

const recalculateLedgerTotals = (ledger) => {
  const totals = ledger.feeItems.reduce((acc, item) => {
    acc.fee += item.amountPaise; acc.discount += item.discountPaise || 0;
    acc.paid += item.paidAmountPaise || 0; acc.waived += item.waivedAmountPaise || 0;
    acc.outstanding += item.outstandingAmountPaise || 0;
    return acc;
  }, { fee: 0, discount: 0, paid: 0, waived: 0, outstanding: 0 });
  ledger.totalFeePaise = sumPaise([totals.fee]);
  ledger.totalDiscountPaise = sumPaise([totals.discount]);
  ledger.totalPaidPaise = sumPaise([totals.paid]);
  ledger.totalWaivedPaise = sumPaise([totals.waived]);
  ledger.outstandingPaise = sumPaise([totals.outstanding]);
  return totals;
};
const allocateReliefAcrossItems = (items, amountPaise, reference, user, applicationField) => {
  let remaining = amountPaise;
  const changes = [];
  for (const item of items) {
    if (!remaining) break;
    if ((item[applicationField] || []).some((entry) => String(entry.waiver || entry.settlement) === String(reference._id))) {
      fail('This relief request has already been applied to fee item ' + item.itemKey, 409, 'DUPLICATE_RELIEF_APPLICATION');
    }
    const available = item.outstandingAmountPaise;
    if (!Number.isSafeInteger(available) || available < 0) fail('Invalid fee item outstanding balance', 409, 'LEDGER_INTEGRITY_ERROR');
    if (available === 0) continue;
    const applied = Math.min(remaining, available);
    const previous = {
      amountPaise: item.amountPaise, discountPaise: item.discountPaise || 0,
      waivedAmountPaise: item.waivedAmountPaise || 0, paidAmountPaise: item.paidAmountPaise || 0,
      outstandingAmountPaise: item.outstandingAmountPaise,
    };
    item.waivedAmountPaise = (item.waivedAmountPaise || 0) + applied;
    item.outstandingAmountPaise -= applied;
    item[applicationField].push({
      [applicationField === 'waiverApplications' ? 'waiver' : 'settlement']: reference._id,
      amountPaise: applied, appliedAt: new Date(), approvedBy: user._id,
    });
    item.billingStatus = item.outstandingAmountPaise === 0
      ? (item.waivedAmountPaise > 0 ? 'WAIVED' : 'PAID')
      : (item.paidAmountPaise > 0 ? 'PARTIAL' : 'UNPAID');
    changes.push({
      feeItemKey: item.itemKey, feeHead: item.feeHead, billingMonth: item.billingMonth,
      previous, adjustmentPaise: applied,
      updated: {
        amountPaise: item.amountPaise, discountPaise: item.discountPaise || 0,
        waivedAmountPaise: item.waivedAmountPaise, paidAmountPaise: item.paidAmountPaise || 0,
        outstandingAmountPaise: item.outstandingAmountPaise, billingStatus: item.billingStatus,
      },
    });
    remaining -= applied;
  }
  if (remaining !== 0) fail('Approved relief exceeds the current eligible outstanding balance', 409, 'OVER_WAIVER');
  return changes;
};

const submitWaiverDraft = async (waiverId, user) => withFinancialTransaction(async (session) => {
  const waiver = await FeeWaiver.findOne({ _id: validId(waiverId, 'waiverId'), amountUnit: 'PAISE' }).session(session);
  if (!waiver) fail('V2 waiver draft not found', 404, 'WAIVER_NOT_FOUND');
  await assertOwnedSession(waiver.academicSession, user, session);
  if (waiver.approvalStatus !== 'DRAFT') fail('Only draft waiver requests can be submitted', 409, 'INVALID_WAIVER_STATE');
  if (String(waiver.requestedBy) !== String(user._id) && String(user.role).toLowerCase() !== 'admin') fail('Only the requester or an administrator may submit this draft', 403, 'SUBMIT_FORBIDDEN');
  waiver.approvalStatus = 'PENDING';
  waiver.requestedAt = new Date();
  await waiver.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_WAIVER_REQUESTED', user: user._id,
    student: waiver.studentId, academicSession: waiver.academicSession, ledgerIdentity: waiver.ledgerIdentity, ledgerVersion: 'V2_PAISE',
    reason: waiver.reason, updatedValues: { waiverId: waiver._id, status: 'PENDING' },
    metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id },
  }], { session, ordered: true });
  return waiver;
});

const approveWaiver = async (waiverId, body, user) => withFinancialTransaction(async (session) => {
  const waiver = await FeeWaiver.findOne({ _id: validId(waiverId, 'waiverId'), amountUnit: 'PAISE' }).session(session);
  if (!waiver) fail('V2 waiver request not found', 404, 'WAIVER_NOT_FOUND');
  await assertOwnedSession(waiver.academicSession, user, session);
  if (waiver.approvalStatus === 'APPLIED') return waiver;
  if (waiver.approvalStatus !== 'PENDING') fail('Only pending waiver requests can be approved', 409, 'INVALID_WAIVER_STATE');
  assertApprover(user, waiver.requestedBy, waiver.approvalPolicySnapshot || {});
  const context = await getContext({ studentId: waiver.studentId, academicSessionId: waiver.academicSession, user, session });
  if (String(context.identity._id) !== String(waiver.ledgerIdentity)) fail('The ledger identity linked to this waiver has changed', 409, 'LEDGER_REFERENCE_CHANGED');
  const currentSelection = await selectEligibleItems({ body: { scopeType: 'FEE_ITEMS', feeItemKeys: waiver.feeItemKeys }, context, session, user });
  const selected = currentSelection.items;
  if (!selected.length || selected.length !== waiver.feeItemKeys.length) fail('One or more requested fee items no longer have an eligible balance', 409, 'FEE_ITEM_MISSING');
  const currentOutstanding = currentSelection.outstandingPaise;
  const approvedAmountPaise = safePaise(Number(body?.approvedAmountPaise ?? waiver.requestedAmountPaise), 'approvedAmountPaise');
  if (approvedAmountPaise > waiver.requestedAmountPaise || approvedAmountPaise > currentOutstanding) fail('Approved waiver cannot exceed requested amount or current outstanding balance', 409, 'OVER_WAIVER');
  if (waiver.waiverType === 'FULL' && approvedAmountPaise !== currentOutstanding) fail('A full waiver must cover the entire current outstanding balance; create a fresh request after ledger changes', 409, 'STALE_FULL_WAIVER');
  const before = selected.map((item) => ({ feeItemKey: item.itemKey, outstandingAmountPaise: item.outstandingAmountPaise, waivedAmountPaise: item.waivedAmountPaise || 0, paidAmountPaise: item.paidAmountPaise || 0 }));
  waiver.approvalStatus = 'APPROVED'; waiver.approvedBy = user._id; waiver.approvedAt = new Date();
  waiver.approvedAmountPaise = approvedAmountPaise;
  await waiver.save({ session });
  const changes = allocateReliefAcrossItems(selected, approvedAmountPaise, waiver, user, 'waiverApplications');
  const totals = recalculateLedgerTotals(context.ledger);
  await context.ledger.save({ session });
  waiver.waivedAmountPaise = approvedAmountPaise;
  waiver.payableAmountPaise = Math.max(0, waiver.originalFeeAmountPaise - approvedAmountPaise);
  waiver.approvalStatus = 'APPLIED'; waiver.status = 'Active';
  await waiver.save({ session });
  await FeeAuditLog.create([
    {
      instituteKey: instituteKeyFor(user), action: 'FEE_WAIVER_APPROVED', user: user._id,
      student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE', reason: waiver.reason,
      previousValues: { outstandingPaise: currentOutstanding },
      updatedValues: { approvedAmountPaise, approvedBy: user._id },
      metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id },
    },
    {
      instituteKey: instituteKeyFor(user), action: 'FEE_WAIVER_APPLIED', user: user._id,
      student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE', reason: waiver.reason,
      previousValues: { items: before, outstandingPaise: currentOutstanding, paidPaise: totals.paid },
      updatedValues: { items: changes, outstandingPaise: totals.outstanding, paidPaise: totals.paid, waivedPaise: totals.waived },
      metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id },
    },
  ], { session, ordered: true });
  return waiver;
});
const rejectWaiver = async (waiverId, rejectionReason, user) => withFinancialTransaction(async (session) => {
  const waiver = await FeeWaiver.findOne({ _id: validId(waiverId, 'waiverId'), amountUnit: 'PAISE' }).session(session);
  if (!waiver) fail('V2 waiver request not found', 404, 'WAIVER_NOT_FOUND');
  await assertOwnedSession(waiver.academicSession, user, session);
  if (waiver.approvalStatus !== 'PENDING') fail('Only pending waiver requests can be rejected', 409, 'INVALID_WAIVER_STATE');
  const reason = String(rejectionReason || '').trim();
  if (reason.length < 8) fail('A meaningful rejection reason is required');
  if (String(waiver.requestedBy) === String(user._id)) fail('The requester cannot reject their own concession request', 403, 'SELF_APPROVAL_FORBIDDEN');
  waiver.approvalStatus = 'REJECTED'; waiver.rejectedBy = user._id; waiver.rejectedAt = new Date(); waiver.rejectionReason = reason;
  await waiver.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_WAIVER_REJECTED', user: user._id,
    student: waiver.studentId, academicSession: waiver.academicSession, ledgerIdentity: waiver.ledgerIdentity, ledgerVersion: 'V2_PAISE', reason,
    updatedValues: { waiverId: waiver._id, status: 'REJECTED' },
    metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id },
  }], { session, ordered: true });
  return waiver;
});
const cancelWaiver = async (waiverId, user) => withFinancialTransaction(async (session) => {
  const waiver = await FeeWaiver.findOne({ _id: validId(waiverId, 'waiverId'), amountUnit: 'PAISE' }).session(session);
  if (!waiver) fail('V2 waiver request not found', 404, 'WAIVER_NOT_FOUND');
  await assertOwnedSession(waiver.academicSession, user, session);
  if (!['DRAFT', 'PENDING'].includes(waiver.approvalStatus)) fail('Only draft or pending waiver requests can be cancelled', 409, 'INVALID_WAIVER_STATE');
  if (String(waiver.requestedBy) !== String(user._id) && String(user.role).toLowerCase() !== 'admin') fail('Only the requester or an administrator may cancel this request', 403, 'CANCEL_FORBIDDEN');
  waiver.approvalStatus = 'CANCELLED'; waiver.cancelledBy = user._id; waiver.cancelledAt = new Date();
  await waiver.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_WAIVER_CANCELLED', user: user._id,
    student: waiver.studentId, academicSession: waiver.academicSession, ledgerIdentity: waiver.ledgerIdentity, ledgerVersion: 'V2_PAISE', reason: 'Pending waiver request cancelled',
    updatedValues: { waiverId: waiver._id, status: 'CANCELLED' },
    metadata: { phase: 'PHASE_05', reliefType: 'WAIVER', waiverId: waiver._id },
  }], { session, ordered: true });
  return waiver;
});

const createSettlement = async (body, user) => {
  const requestIdempotencyKey = String(body.requestIdempotencyKey || '').trim();
  if (!requestKeyValid(requestIdempotencyKey)) fail('A valid settlement idempotency key is required');
  const reason = String(body.reason || '').trim();
  if (reason.length < 8) fail('A meaningful settlement reason of at least 8 characters is required');
  const requestFingerprint = fingerprint({
    studentId: String(body.studentId), academicSessionId: String(body.academicSessionId),
    feeHeadId: String(body.feeHeadId || ''), scopeType: String(body.scopeType || ''), feeItemKeys: [...(body.feeItemKeys || [])].map(String).sort(),
    billingMonth: String(body.billingMonth || ''), amountPaise: Number(body.amountPaise), reason,
    adjustmentType: String(body.adjustmentType || 'WRITE_OFF'), draft: body.draft === true,
  });
  return withFinancialTransaction(async (session) => {
    const existing = await FeeSettlement.findOne({ requestIdempotencyKey }).session(session);
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) fail('Settlement idempotency key was used for a different request', 409, 'IDEMPOTENCY_CONFLICT');
      await assertOwnedSession(existing.academicSession, user, session);
      return existing;
    }
    const context = await getContext({ studentId: body.studentId, academicSessionId: body.academicSessionId, user, session });
    const selection = await selectEligibleItems({ body: { ...body, scopeType: body.scopeType || (body.feeItemKeys?.length ? 'FEE_ITEMS' : 'FEE_HEAD') }, context, session, user });
    const amountPaise = safePaise(Number(body.amountPaise));
    if (amountPaise > selection.outstandingPaise) fail('Settlement exceeds selected outstanding balance', 409, 'OVER_SETTLEMENT');
    const reference = String(body.settlementReference || ('SET-' + new Date().getFullYear() + '-' + new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase())).trim();
    const [settlement] = await FeeSettlement.create([{
      student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE',
      feeHead: selection.feeHead?._id || null, feeItemKeys: selection.items.map((item) => item.itemKey),
      billingMonth: String(body.billingMonth || ''), adjustmentType: body.adjustmentType || 'WRITE_OFF',
      amountPaise, reason, status: body.draft === true ? 'DRAFT' : 'PENDING', requestedBy: user._id, requestedAt: new Date(),
      settlementReference: reference, requestIdempotencyKey, requestFingerprint,
      approvalPolicySnapshot: context.academicSession.concessionApprovalPolicy?.toObject?.() || context.academicSession.concessionApprovalPolicy || { disallowSelfApproval: true, allowedApproverRoles: ['admin'] },
    }], { session, ordered: true });
    await FeeAuditLog.create([{
      instituteKey: instituteKeyFor(user), action: body.draft === true ? 'FEE_SETTLEMENT_DRAFT_SAVED' : 'FEE_SETTLEMENT_REQUESTED', user: user._id,
      student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE', reason,
      previousValues: { outstandingPaise: selection.outstandingPaise },
      updatedValues: { amountPaise, status: body.draft === true ? 'DRAFT' : 'PENDING', settlementReference: reference },
      metadata: { phase: 'PHASE_05', reliefType: 'SETTLEMENT', settlementId: settlement._id, feeItemKeys: selection.items.map((item) => item.itemKey) },
    }], { session, ordered: true });
    return settlement;
  });
};
const submitSettlementDraft = async (settlementId, user) => withFinancialTransaction(async (session) => {
  const settlement = await FeeSettlement.findById(validId(settlementId, 'settlementId')).session(session);
  if (!settlement) fail('Settlement draft not found', 404, 'SETTLEMENT_NOT_FOUND');
  await assertOwnedSession(settlement.academicSession, user, session);
  if (settlement.status !== 'DRAFT') fail('Only draft settlements can be submitted', 409, 'INVALID_SETTLEMENT_STATE');
  if (String(settlement.requestedBy) !== String(user._id) && String(user.role).toLowerCase() !== 'admin') fail('Only the requester or an administrator may submit this draft', 403, 'SUBMIT_FORBIDDEN');
  settlement.status = 'PENDING';
  await settlement.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_SETTLEMENT_REQUESTED', user: user._id,
    student: settlement.student, academicSession: settlement.academicSession, ledgerIdentity: settlement.ledgerIdentity, ledgerVersion: 'V2_PAISE',
    reason: settlement.reason, updatedValues: { settlementId: settlement._id, status: 'PENDING' },
    metadata: { phase: 'PHASE_05', reliefType: 'SETTLEMENT', settlementId: settlement._id },
  }], { session, ordered: true });
  return settlement;
});

const approveSettlement = async (settlementId, body, user) => withFinancialTransaction(async (session) => {
  const settlement = await FeeSettlement.findById(validId(settlementId, 'settlementId')).session(session);
  if (!settlement) fail('Settlement request not found', 404, 'SETTLEMENT_NOT_FOUND');
  await assertOwnedSession(settlement.academicSession, user, session);
  if (settlement.status === 'APPLIED') return settlement;
  if (settlement.status !== 'PENDING' && settlement.status !== 'APPROVED') fail('Only pending settlement requests can be approved', 409, 'INVALID_SETTLEMENT_STATE');
  assertApprover(user, settlement.requestedBy, settlement.approvalPolicySnapshot || {});
  const context = await getContext({ studentId: settlement.student, academicSessionId: settlement.academicSession, user, session });
  if (String(context.identity._id) !== String(settlement.ledgerIdentity)) fail('The ledger identity linked to this settlement has changed', 409, 'LEDGER_REFERENCE_CHANGED');
  const currentSelection = await selectEligibleItems({ body: { scopeType: 'FEE_ITEMS', feeItemKeys: settlement.feeItemKeys }, context, session, user });
  const selected = currentSelection.items;
  if (!selected.length || selected.length !== settlement.feeItemKeys.length) fail('One or more settlement fee items no longer have an eligible balance', 409, 'FEE_ITEM_MISSING');
  const currentOutstanding = currentSelection.outstandingPaise;
  const approvedAmountPaise = safePaise(Number(body?.approvedAmountPaise ?? settlement.amountPaise), 'approvedAmountPaise');
  if (approvedAmountPaise > settlement.amountPaise || approvedAmountPaise > currentOutstanding) fail('Approved settlement exceeds requested or current outstanding amount', 409, 'OVER_SETTLEMENT');
  const before = selected.map((item) => ({ feeItemKey: item.itemKey, outstandingAmountPaise: item.outstandingAmountPaise, waivedAmountPaise: item.waivedAmountPaise || 0, paidAmountPaise: item.paidAmountPaise || 0 }));
  settlement.status = 'APPROVED'; settlement.approvedBy = user._id; settlement.approvedAt = new Date();
  settlement.approvedAmountPaise = approvedAmountPaise;
  await settlement.save({ session });
  const changes = allocateReliefAcrossItems(selected, approvedAmountPaise, settlement, user, 'settlementApplications');
  const totals = recalculateLedgerTotals(context.ledger);
  await context.ledger.save({ session });
  const [audit] = await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_SETTLEMENT_APPLIED', user: user._id,
    student: context.student._id, academicSession: context.academicSession._id, ledgerIdentity: context.identity._id, ledgerVersion: 'V2_PAISE', reason: settlement.reason,
    previousValues: { items: before, outstandingPaise: currentOutstanding, paidPaise: totals.paid },
    updatedValues: { items: changes, outstandingPaise: totals.outstanding, paidPaise: totals.paid, adjustedPaise: approvedAmountPaise },
    metadata: { phase: 'PHASE_05', reliefType: 'SETTLEMENT', settlementId: settlement._id, settlementReference: settlement.settlementReference },
  }], { session, ordered: true });
  settlement.status = 'APPLIED'; settlement.appliedAt = new Date(); settlement.auditLog = audit._id;
  await settlement.save({ session });
  return settlement;
});
const rejectSettlement = async (settlementId, rejectionReason, user) => withFinancialTransaction(async (session) => {
  const settlement = await FeeSettlement.findById(validId(settlementId, 'settlementId')).session(session);
  if (!settlement) fail('Settlement request not found', 404, 'SETTLEMENT_NOT_FOUND');
  await assertOwnedSession(settlement.academicSession, user, session);
  if (settlement.status !== 'PENDING') fail('Only pending settlement requests can be rejected');
  const reason = String(rejectionReason || '').trim();
  if (reason.length < 8) fail('A meaningful rejection reason is required');
  if (String(settlement.requestedBy) === String(user._id)) fail('The requester cannot reject their own settlement', 403, 'SELF_APPROVAL_FORBIDDEN');
  settlement.status = 'REJECTED'; settlement.rejectedBy = user._id; settlement.rejectedAt = new Date(); settlement.rejectionReason = reason;
  await settlement.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_SETTLEMENT_REJECTED', user: user._id,
    student: settlement.student, academicSession: settlement.academicSession, ledgerIdentity: settlement.ledgerIdentity, ledgerVersion: 'V2_PAISE', reason,
    updatedValues: { settlementId: settlement._id, status: 'REJECTED' },
    metadata: { phase: 'PHASE_05', reliefType: 'SETTLEMENT', settlementId: settlement._id },
  }], { session, ordered: true });
  return settlement;
});
const cancelSettlement = async (settlementId, user) => withFinancialTransaction(async (session) => {
  const settlement = await FeeSettlement.findById(validId(settlementId, 'settlementId')).session(session);
  if (!settlement) fail('Settlement request not found', 404, 'SETTLEMENT_NOT_FOUND');
  await assertOwnedSession(settlement.academicSession, user, session);
  if (!['DRAFT', 'PENDING'].includes(settlement.status)) fail('Only draft or pending settlement requests can be cancelled');
  if (String(settlement.requestedBy) !== String(user._id) && String(user.role).toLowerCase() !== 'admin') fail('Only the requester or an administrator may cancel this settlement', 403, 'CANCEL_FORBIDDEN');
  settlement.status = 'CANCELLED'; settlement.cancelledBy = user._id; settlement.cancelledAt = new Date();
  await settlement.save({ session });
  await FeeAuditLog.create([{
    instituteKey: instituteKeyFor(user), action: 'FEE_SETTLEMENT_CANCELLED', user: user._id,
    student: settlement.student, academicSession: settlement.academicSession, ledgerIdentity: settlement.ledgerIdentity, ledgerVersion: 'V2_PAISE', reason: 'Pending settlement request cancelled',
    updatedValues: { settlementId: settlement._id, status: 'CANCELLED' },
    metadata: { phase: 'PHASE_05', reliefType: 'SETTLEMENT', settlementId: settlement._id },
  }], { session, ordered: true });
  return settlement;
});

const listWaiverRequests = async (query = {}, user) => {
  const sessions = await AcademicSession.find({ instituteKey: instituteKeyFor(user), ...(query.academicSessionId ? { _id: validId(query.academicSessionId, 'academicSessionId') } : {}) }).select('_id').lean();
  const sessionIds = sessions.map((row) => row._id);
  if (query.academicSessionId && !sessionIds.length) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const filter = { amountUnit: 'PAISE', academicSession: { $in: sessionIds } };
  if (query.academicYear) filter.academicYear = String(query.academicYear);
  if (query.studentId) filter.studentId = validId(query.studentId, 'studentId');
  if (query.status) filter.approvalStatus = String(query.status).toUpperCase();
  return FeeWaiver.find(filter).populate('studentId', 'fullName admissionNumber className section').populate('feeHead', 'name code category').populate('requestedBy approvedBy rejectedBy cancelledBy', 'name fullName email').sort({ createdAt: -1 }).limit(Math.min(500, Number(query.limit) || 200)).lean();
};
const getWaiverDetails = async (waiverId, user) => {
  const waiver = await FeeWaiver.findOne({ _id: validId(waiverId, 'waiverId'), amountUnit: 'PAISE' })
    .populate('studentId', 'fullName admissionNumber className section')
    .populate('feeHead', 'name code category')
    .populate('requestedBy approvedBy rejectedBy cancelledBy', 'name fullName email').lean();
  if (!waiver) fail('Waiver request not found', 404, 'WAIVER_NOT_FOUND');
  const ownedSession = await AcademicSession.exists({ _id: waiver.academicSession, instituteKey: instituteKeyFor(user) });
  if (!ownedSession) fail('Waiver request not found', 404, 'WAIVER_NOT_FOUND');
  const audit = await FeeAuditLog.find({ 'metadata.waiverId': waiver._id }).sort({ occurredAt: 1 }).lean();
  return { waiver, audit };
};
const listSettlements = async (query = {}, user) => {
  const sessions = await AcademicSession.find({ instituteKey: instituteKeyFor(user), ...(query.academicSessionId ? { _id: validId(query.academicSessionId, 'academicSessionId') } : {}) }).select('_id').lean();
  const sessionIds = sessions.map((row) => row._id);
  if (query.academicSessionId && !sessionIds.length) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const filter = { academicSession: { $in: sessionIds } };
  if (query.studentId) filter.student = validId(query.studentId, 'studentId');
  if (query.status) filter.status = String(query.status).toUpperCase();
  return FeeSettlement.find(filter).populate('student', 'fullName admissionNumber className section').populate('feeHead', 'name code category').populate('requestedBy approvedBy rejectedBy cancelledBy', 'name fullName email').sort({ createdAt: -1 }).limit(Math.min(500, Number(query.limit) || 200)).lean();
};
const getStudentReliefHistory = async (studentId, academicSessionId, user) => {
  const studentObjectId = validId(studentId, 'studentId');
  const sessionFilter = { instituteKey: instituteKeyFor(user), ...(academicSessionId ? { _id: validId(academicSessionId, 'academicSessionId') } : {}) };
  const sessions = await AcademicSession.find(sessionFilter).select('_id').lean();
  const sessionIds = sessions.map((row) => row._id);
  if (academicSessionId && !sessionIds.length) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const studentDoc = await Student.findById(studentObjectId).select('instituteKey');
  if (!studentDoc || (studentDoc.instituteKey && String(studentDoc.instituteKey) !== instituteKeyFor(user))) fail('Student not found', 404, 'STUDENT_NOT_FOUND');
  let [waivers, settlements] = await Promise.all([
    FeeWaiver.find({ studentId: studentObjectId, amountUnit: 'PAISE', academicSession: { $in: sessionIds } }).populate('feeHead', 'name code category').sort({ createdAt: -1 }).lean(),
    FeeSettlement.find({ student: studentObjectId, academicSession: { $in: sessionIds } }).populate('feeHead', 'name code category').sort({ createdAt: -1 }).lean(),
  ]);
  const ledgerIds = [...new Set([
    ...waivers.map((row) => row.ledgerIdentity && String(row.ledgerIdentity)),
    ...settlements.map((row) => row.ledgerIdentity && String(row.ledgerIdentity)),
  ].filter(Boolean))];
  const ledgers = ledgerIds.length ? await FeeLedgerV2.find({ ledgerIdentity: { $in: ledgerIds } }).lean() : [];
  const validLedgerIds = new Set(ledgers.filter((row) => classifyFeeLedger(row).version === 'V2_PAISE').map((row) => String(row.ledgerIdentity)));
  const excludedInvalidWaivers = waivers.filter((row) => !validLedgerIds.has(String(row.ledgerIdentity))).length;
  const excludedInvalidSettlements = settlements.filter((row) => !validLedgerIds.has(String(row.ledgerIdentity))).length;
  waivers = waivers.filter((row) => validLedgerIds.has(String(row.ledgerIdentity)));
  settlements = settlements.filter((row) => validLedgerIds.has(String(row.ledgerIdentity)));
  return { waivers, settlements, excludedInvalidWaivers, excludedInvalidSettlements };
};
const getAdjustmentHistory = async (query = {}, user) => {
  const filter = { instituteKey: instituteKeyFor(user), action: { $in: [
    'FEE_WAIVER_DRAFT_SAVED', 'FEE_WAIVER_REQUESTED', 'FEE_WAIVER_APPROVED', 'FEE_WAIVER_APPLIED', 'FEE_WAIVER_REJECTED', 'FEE_WAIVER_CANCELLED',
    'FEE_SETTLEMENT_DRAFT_SAVED', 'FEE_SETTLEMENT_REQUESTED', 'FEE_SETTLEMENT_APPLIED', 'FEE_SETTLEMENT_REJECTED', 'FEE_SETTLEMENT_CANCELLED',
  ] } };
  if (query.studentId) filter.student = validId(query.studentId, 'studentId');
  if (query.academicSessionId) {
    const sessionId = validId(query.academicSessionId, 'academicSessionId');
    if (!await AcademicSession.exists({ _id: sessionId, instituteKey: instituteKeyFor(user) })) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
    filter.academicSession = sessionId;
  }
  if (query.from || query.to) filter.occurredAt = { ...(query.from ? { $gte: new Date(query.from) } : {}), ...(query.to ? { $lte: new Date(query.to) } : {}) };
  return FeeAuditLog.find(filter).populate('student', 'fullName admissionNumber className').populate('user', 'name fullName email').sort({ occurredAt: -1 }).limit(Math.min(1000, Number(query.limit) || 300)).lean();
};
const getReliefReport = async (query = {}, user) => {
  const sessionFilter = { instituteKey: instituteKeyFor(user), ...(query.academicSessionId ? { _id: validId(query.academicSessionId, 'academicSessionId') } : {}) };
  const sessions = await AcademicSession.find(sessionFilter).select('_id sessionName').lean();
  const sessionIds = sessions.map((row) => row._id);
  const sessionId = query.academicSessionId ? validId(query.academicSessionId, 'academicSessionId') : null;
  if (query.academicSessionId && !sessionIds.length) fail('Academic session not found', 404, 'SESSION_NOT_FOUND');
  const waiverFilter = { amountUnit: 'PAISE', academicSession: { $in: sessionIds } };
  const settlementFilter = { academicSession: { $in: sessionIds } };
  let [waivers, settlements] = await Promise.all([
    FeeWaiver.find(waiverFilter).populate('studentId', 'fullName className').populate('feeHead', 'name category').lean(),
    FeeSettlement.find(settlementFilter).populate('student', 'fullName className').populate('feeHead', 'name category').lean(),
  ]);
  const linkedLedgerIds = [...new Set([
    ...waivers.map((row) => row.ledgerIdentity && String(row.ledgerIdentity)),
    ...settlements.map((row) => row.ledgerIdentity && String(row.ledgerIdentity)),
  ].filter(Boolean))];
  const candidateLedgers = linkedLedgerIds.length ? await FeeLedgerV2.find({ ledgerIdentity: { $in: linkedLedgerIds } }).lean() : [];
  const invalidLedgerIds = candidateLedgers.filter((row) => classifyFeeLedger(row).version !== 'V2_PAISE').map((row) => String(row.ledgerIdentity));
  const validLedgerIds = new Set(candidateLedgers.filter((row) => classifyFeeLedger(row).version === 'V2_PAISE').map((row) => String(row.ledgerIdentity)));
  const invalidWaiverCount = waivers.filter((row) => !validLedgerIds.has(String(row.ledgerIdentity))).length;
  const invalidSettlementCount = settlements.filter((row) => !validLedgerIds.has(String(row.ledgerIdentity))).length;
  waivers = waivers.filter((row) => validLedgerIds.has(String(row.ledgerIdentity)));
  settlements = settlements.filter((row) => validLedgerIds.has(String(row.ledgerIdentity)));
  const appliedWaivers = waivers.filter((row) => row.approvalStatus === 'APPLIED');
  const pendingWaivers = waivers.filter((row) => row.approvalStatus === 'PENDING');
  const rejectedWaivers = waivers.filter((row) => row.approvalStatus === 'REJECTED');
  const appliedSettlements = settlements.filter((row) => row.status === 'APPLIED');
  const ledgers = candidateLedgers.filter((row) => validLedgerIds.has(String(row.ledgerIdentity)));
  const ledgerMap = new Map(ledgers.map((row) => [String(row.ledgerIdentity), row]));
  const feeHeadIds = [...new Set(ledgers.flatMap((ledger) => (ledger.feeItems || []).map((item) => String(item.feeHead))))];
  const heads = feeHeadIds.length ? await FeeHead.find({ _id: { $in: feeHeadIds }, instituteKey: instituteKeyFor(user) }).select('name code').lean() : [];
  const headMap = new Map(heads.map((row) => [String(row._id), row.name]));
  const byClass = {};
  const byFeeHead = {};
  const bySession = {};
  const studentWise = [];
  for (const row of appliedWaivers) {
    const amount = row.waivedAmountPaise || 0;
    const className = row.studentId?.className || 'Unknown';
    byClass[className] = sumPaise([byClass[className] || 0, amount]);
    studentWise.push({ studentId: row.studentId?._id, studentName: row.studentId?.fullName, className, feeHead: row.feeHead?.name || 'Multiple fee heads', amountPaise: amount, academicSession: row.academicYear });
    const ledger = ledgerMap.get(String(row.ledgerIdentity));
    for (const item of (ledger?.feeItems || [])) {
      const application = (item.waiverApplications || []).find((entry) => String(entry.waiver) === String(row._id));
      if (!application) continue;
      const name = headMap.get(String(item.feeHead)) || 'Unknown fee head';
      byFeeHead[name] = sumPaise([byFeeHead[name] || 0, application.amountPaise]);
    }
    const sessionKey = String(row.academicSession || row.academicYear);
    if (!bySession[sessionKey]) bySession[sessionKey] = { academicSessionId: row.academicSession, academicSession: row.academicYear, waiverPaise: 0, settlementPaise: 0 };
    bySession[sessionKey].waiverPaise = sumPaise([bySession[sessionKey].waiverPaise, amount]);
  }
  for (const row of appliedSettlements) {
    const sessionKey = String(row.academicSession);
    if (!bySession[sessionKey]) bySession[sessionKey] = { academicSessionId: row.academicSession, academicSession: '', waiverPaise: 0, settlementPaise: 0 };
    bySession[sessionKey].settlementPaise = sumPaise([bySession[sessionKey].settlementPaise, row.approvedAmountPaise || row.amountPaise]);
  }
  return {
    invalidLedgerIds,
    excludedInvalidWaiverRecords: invalidWaiverCount,
    excludedInvalidSettlementRecords: invalidSettlementCount,
    totalWaiverPaise: sumPaise(appliedWaivers.map((row) => row.waivedAmountPaise || 0)),
    approvedConcessionPaise: sumPaise(appliedWaivers.map((row) => row.approvedAmountPaise || 0)),
    pendingApprovalPaise: sumPaise(pendingWaivers.map((row) => row.requestedAmountPaise || 0)),
    rejectedRequests: rejectedWaivers.length + settlements.filter((row) => row.status === 'REJECTED').length,
    rejectedWaiverRequests: rejectedWaivers.length,
    rejectedSettlementRequests: settlements.filter((row) => row.status === 'REJECTED').length,
    appliedWaiverCount: appliedWaivers.length,
    appliedSettlementPaise: sumPaise(appliedSettlements.map((row) => row.approvedAmountPaise || row.amountPaise)),
    pendingSettlementPaise: sumPaise(settlements.filter((row) => row.status === 'PENDING').map((row) => row.amountPaise)),
    byClass: Object.entries(byClass).map(([className, amountPaise]) => ({ className, amountPaise })),
    byFeeHead: Object.entries(byFeeHead).map(([feeHead, amountPaise]) => ({ feeHead, amountPaise })),
    studentWise,
    sessionWise: Object.values(bySession),
  };
};
const getReliefStatus = async () => {
  let transactionSupport = false;
  try { transactionSupport = await transactionCapable(); } catch (_) {}
  const missingIndexes = await checkReliefIndexes();
  const featureFlagEnabled = process.env.FEE_V2_RELIEF_WRITES_ENABLED === 'true';
  const blockers = [];
  if (!featureFlagEnabled) blockers.push('FEE_V2_RELIEF_WRITES_ENABLED is disabled');
  if (!transactionSupport) blockers.push('MongoDB replica set or sharded-cluster transactions are required');
  if (missingIndexes.length) blockers.push('Required unique indexes are missing: ' + missingIndexes.join(', '));
  return { featureFlagEnabled, transactionSupport, missingIndexes, canWrite: blockers.length === 0, reason: blockers.length ? blockers.join('; ') + '; no sequential-write fallback is allowed' : null };
};

module.exports = {
  getReliefStatus, previewWaiver, createWaiverRequest, listWaiverRequests, getWaiverDetails,
  submitWaiverDraft, approveWaiver, rejectWaiver, cancelWaiver, getStudentReliefHistory, getReliefReport,
  createSettlement, submitSettlementDraft, approveSettlement, rejectSettlement, cancelSettlement, listSettlements, getAdjustmentHistory,
  calculateRequestedAmount, recalculateLedgerTotals, allocateReliefAcrossItems, assertReliefInfrastructure, checkReliefIndexes, assertApprover, assertVerifiedV2Ledger, assertNoLegacyTransactions, assertPaidAllocationsReconcile, hasLegacyFinancialData,
};
