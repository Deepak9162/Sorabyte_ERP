const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const BillingAuthorityEvent = require('../models/BillingAuthorityEvent');
const FeeLedger = require('../models/FeeLedger');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FeeTransaction = require('../models/FeeTransaction');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const PaymentAllocation = require('../models/PaymentAllocation');
const Student = require('../models/Student');
const AcademicSession = require('../models/AcademicSession');
const { classifyFeeLedger } = require('./financialLedgerVersion');

const fail = (message, code, statusCode = 409) => { throw Object.assign(new Error(message), { code, statusCode }); };
const validId = (value, label) => {
  if (!mongoose.isValidObjectId(value)) fail('Invalid ' + label, 'INVALID_ID', 400);
  return new mongoose.Types.ObjectId(value);
};
const instituteFor = (user) => String(user?.instituteKey || 'default');

function assertPrimaryAuthority(identity, expectedVersion) {
  if (!identity || identity.ledgerVersion !== expectedVersion || identity.billingAuthority !== 'PRIMARY' || identity.lifecycleStatus !== 'ACTIVE') {
    fail('Financial operation requires an ACTIVE PRIMARY billing authority for the matching ledger version.', 'BILLING_AUTHORITY_NOT_ACTIVE');
  }
  return true;
}

function assertLegacyAuthorityState(identities = []) {
  if (!identities.length) return true; // preserve pre-registry legacy billing compatibility
  const legacyPrimary = identities.find((identity) =>
    identity.ledgerVersion === 'LEGACY_RUPEES' &&
    identity.ledgerModel === 'FeeLedger' &&
    identity.billingAuthority === 'PRIMARY' &&
    identity.lifecycleStatus === 'ACTIVE'
  );
  const competingPrimary = identities.some((identity) =>
    identity.billingAuthority === 'PRIMARY' &&
    (identity.ledgerVersion !== 'LEGACY_RUPEES' || identity.lifecycleStatus !== 'ACTIVE')
  );
  if (!legacyPrimary || competingPrimary) fail('Legacy fee collection is blocked because this student/session no longer has an ACTIVE LEGACY_RUPEES PRIMARY billing authority.', 'BILLING_AUTHORITY_NOT_ACTIVE');
  return true;
}

async function assertTransactions() {
  if (mongoose.connection.readyState !== 1) fail('MongoDB connection unavailable', 'DB_UNAVAILABLE', 503);
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!(hello.setName || hello.msg === 'isdbgrid')) fail('Billing authority changes require MongoDB transactions; sequential fallback is forbidden', 'TRANSACTIONS_UNAVAILABLE', 503);
}

async function assessEligibility({ studentId, academicSessionId, instituteKey = 'default' }) {
  const studentObjectId = validId(studentId, 'studentId');
  const sessionObjectId = validId(academicSessionId, 'academicSessionId');
  const [student, academicSession] = await Promise.all([
    Student.findById(studentObjectId).lean(),
    AcademicSession.findOne({ _id: sessionObjectId, instituteKey: String(instituteKey) }).lean(),
  ]);
  const reasons = [];
  const refs = { student: studentObjectId, academicSession: sessionObjectId, legacyLedgers: [], legacyTransactions: [], waivers: [], settlements: [], identities: [] };
  if (!student || student.status !== 'Active') reasons.push({ code: 'STUDENT_INVALID', message: 'Student is missing or inactive.' });
  if (!academicSession) reasons.push({ code: 'SESSION_INVALID', message: 'Academic session is missing or not owned by this institute.' });
  if (student?.instituteKey && String(student.instituteKey) !== String(instituteKey)) reasons.push({ code: 'INSTITUTE_MISMATCH', message: 'Student belongs to a different institute.' });
  if (!student || !academicSession) return { classification: 'BLOCKED_MISSING_DATA', eligible: false, reasons, references: refs };

  const sessionLedgerFilter = { $or: [{ academicSession: sessionObjectId }, { academicYear: academicSession.sessionName }] };
  const sessionTransactionFilter = { $or: [{ academicSession: sessionObjectId }, { academicYear: academicSession.sessionName }] };
  const [ledgers, identities, transactions, waivers, settlements, allocations, sessionLedgers, sessionTransactions] = await Promise.all([
    FeeLedger.find({ studentId: studentObjectId, ...sessionLedgerFilter }).lean(),
    FinancialLedgerIdentity.find({ instituteKey: String(instituteKey), student: studentObjectId, academicSession: sessionObjectId }).lean(),
    FeeTransaction.find({ student: studentObjectId, ...sessionTransactionFilter }).lean(),
    FeeWaiver.find({ studentId: studentObjectId, $or: [{ academicSession: sessionObjectId }, { academicYear: academicSession.sessionName }] }).lean(),
    FeeSettlement.find({ student: studentObjectId, academicSession: sessionObjectId }).lean(),
    PaymentAllocation.find({ student: studentObjectId, academicSession: sessionObjectId }).lean(),
    FeeLedger.find(sessionLedgerFilter).select('_id studentId').lean(),
    FeeTransaction.find(sessionTransactionFilter).select('_id student').lean(),
  ]);
  const ledgerStudentIds = [...new Set(sessionLedgers.map(x => String(x.studentId || '')).filter(Boolean))];
  const transactionStudentIds = [...new Set(sessionTransactions.map(x => String(x.student || '')).filter(Boolean))];
  const [knownLedgerStudents, knownTransactionStudents] = await Promise.all([
    Student.find({ _id: { $in: ledgerStudentIds } }).select('_id').lean(),
    Student.find({ _id: { $in: transactionStudentIds } }).select('_id').lean(),
  ]);
  const knownLedgerSet = new Set(knownLedgerStudents.map(x => String(x._id)));
  const knownTransactionSet = new Set(knownTransactionStudents.map(x => String(x._id)));
  const orphanLedgerIds = sessionLedgers.filter(x => !x.studentId || !knownLedgerSet.has(String(x.studentId))).map(x => x._id);
  const orphanTransactionIds = sessionTransactions.filter(x => !x.student || !knownTransactionSet.has(String(x.student))).map(x => x._id);
  refs.legacyLedgers = ledgers.map(x => x._id);
  refs.legacyTransactions = transactions.map(x => x._id);
  refs.waivers = waivers.map(x => x._id);
  refs.settlements = settlements.map(x => x._id);
  refs.paymentAllocations = allocations.map(x => x._id);
  refs.identities = identities.map(x => x._id);

  const ledgerDuplicates = await FeeLedger.aggregate([
    { $match: { studentId: studentObjectId, $or: [{ academicSession: sessionObjectId }, { academicYear: academicSession.sessionName }] } },
    { $group: { _id: '$studentId', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } },
  ]);
  const primaries = await FinancialLedgerIdentity.countDocuments({ instituteKey: String(instituteKey), student: studentObjectId, academicSession: sessionObjectId, billingAuthority: 'PRIMARY' });
  if (ledgers.length > 1 || ledgerDuplicates.length) reasons.push({ code: 'DUPLICATE_LEGACY_LEDGER', message: 'More than one legacy ledger matches this student/session.' });
  if (primaries > 1) reasons.push({ code: 'DUPLICATE_PRIMARY_AUTHORITY', message: 'Multiple PRIMARY authority records exist.' });
  if (ledgers.some(x => classifyFeeLedger(x).version !== 'LEGACY_RUPEES')) reasons.push({ code: 'MIXED_LEDGER', message: 'A legacy ledger contains mixed or invalid financial structure.' });
  if (ledgers.some(x => Number(x.pendingAmount) < 0 || Number(x.totalPaid) > Number(x.totalFee))) reasons.push({ code: 'NEGATIVE_BALANCE', message: 'Legacy ledger contains a negative pending balance or paid amount above total fee.' });
  if (orphanLedgerIds.length) {
    refs.orphanLedgers = orphanLedgerIds;
    reasons.push({ code: 'ORPHAN_LEDGER', message: 'Orphan legacy ledger references exist in this academic session; manual cutover is blocked.' });
  }
  if (orphanTransactionIds.length) {
    refs.orphanTransactions = orphanTransactionIds;
    reasons.push({ code: 'ORPHAN_TRANSACTION', message: 'Orphan legacy transaction references exist in this academic session; manual cutover is blocked.' });
  }
  if (identities.some(x => x.ledgerVersion === 'V2_PAISE' && x.ledgerModel !== 'FeeLedgerV2')) reasons.push({ code: 'IDENTITY_MISMATCH', message: 'An identity points to an unexpected ledger model.' });
  if (identities.some(x => x.billingAuthority === 'PRIMARY' && x.lifecycleStatus !== 'ACTIVE')) reasons.push({ code: 'INCONSISTENT_AUTHORITY', message: 'A PRIMARY identity is not ACTIVE.' });
  if (ledgers.some(x => Math.abs(Number(x.pendingAmount || 0) - (Number(x.totalFee || 0) - Number(x.totalPaid || 0))) > 0.01)) {
    reasons.push({ code: 'LEDGER_BALANCE_MISMATCH', message: 'Legacy pending balance does not reconcile with total fee less total paid.' });
  }
  if (transactions.some(x => x.financialSchemaVersion === 2 && (!x.ledgerIdentity || !identities.some(i => String(i._id) === String(x.ledgerIdentity))))) {
    reasons.push({ code: 'V2_TRANSACTION_REFERENCE_MISMATCH', message: 'V2 transaction history has a missing or mismatched ledger identity.' });
  }
  if (waivers.some(x => x.amountUnit === 'PAISE' && (!x.ledgerIdentity || !identities.some(i => String(i._id) === String(x.ledgerIdentity))))) {
    reasons.push({ code: 'WAIVER_REFERENCE_MISMATCH', message: 'V2 waiver history has a missing or mismatched ledger identity.' });
  }
  if (settlements.some(x => x.ledgerVersion === 'V2_PAISE' && (!x.ledgerIdentity || !identities.some(i => String(i._id) === String(x.ledgerIdentity))))) {
    reasons.push({ code: 'SETTLEMENT_REFERENCE_MISMATCH', message: 'V2 settlement history has a missing or mismatched ledger identity.' });
  }
  if (waivers.some(x => x.relatedFeeLedger && !ledgers.some(l => String(l._id) === String(x.relatedFeeLedger)))) {
    reasons.push({ code: 'WAIVER_LEDGER_ORPHAN', message: 'A legacy waiver references a missing or out-of-session FeeLedger.' });
  }
  if (settlements.some(x => x.ledgerVersion !== 'V2_PAISE' && x.feeLedger && !ledgers.some(l => String(l._id) === String(x.feeLedger)))) {
    reasons.push({ code: 'SETTLEMENT_LEDGER_ORPHAN', message: 'A legacy settlement references a missing or out-of-session FeeLedger.' });
  }
  if (allocations.some(x => x.ledgerVersion !== 'V2_PAISE' && x.feeLedger && !ledgers.some(l => String(l._id) === String(x.feeLedger)))) {
    reasons.push({ code: 'ALLOCATION_LEDGER_ORPHAN', message: 'A legacy payment allocation references a missing or out-of-session FeeLedger.' });
  }
  const allocationTransactionIds = [...new Set(allocations.map(x => String(x.paymentTransaction)))];
  const allocationTransactions = await FeeTransaction.find({ _id: { $in: allocationTransactionIds } }).select('_id').lean();
  if (allocationTransactions.length !== allocationTransactionIds.length) {
    reasons.push({ code: 'ALLOCATION_TRANSACTION_ORPHAN', message: 'One or more payment allocations reference a missing transaction.' });
  }
  if (allocations.some(x => x.ledgerVersion === 'V2_PAISE' && (!x.ledgerIdentity || !identities.some(i => String(i._id) === String(x.ledgerIdentity))))) {
    reasons.push({ code: 'ALLOCATION_IDENTITY_MISMATCH', message: 'A V2 payment allocation has a missing or mismatched ledger identity.' });
  }
  if (identities.some(x => x.ledgerVersion === 'V2_PAISE')) {
    const v2 = await FeeLedgerV2.find({ ledgerIdentity: { $in: identities.filter(x => x.ledgerVersion === 'V2_PAISE').map(x => x._id) } }).lean();
    if (v2.length !== identities.filter(x => x.ledgerVersion === 'V2_PAISE').length) reasons.push({ code: 'MISSING_V2_TARGET', message: 'A V2 identity target ledger is missing.' });
  }
  const hasLegacyHistory = ledgers.length > 0 || transactions.length > 0 || waivers.length > 0 || settlements.length > 0;
  const legacyIdentity = identities.find(x => x.ledgerVersion === 'LEGACY_RUPEES');
  const v2Identity = identities.find(x => x.ledgerVersion === 'V2_PAISE');
  if (v2Identity && hasLegacyHistory) {
    const retiredLegacy = legacyIdentity &&
      legacyIdentity.billingAuthority === 'HISTORICAL' &&
      ['READ_ONLY', 'CLOSED'].includes(legacyIdentity.lifecycleStatus) &&
      legacyIdentity.billingEffectiveUntil;
    const zeroOutstanding = ledgers.length > 0 && ledgers.every(x =>
      Number(x.pendingAmount || 0) === 0 &&
      Math.abs(Number(x.totalFee || 0) - Number(x.totalPaid || 0)) <= 0.01
    );
    const postRetirementPayments = retiredLegacy && transactions.some(x =>
      new Date(x.paymentDate || x.createdAt || 0) > new Date(legacyIdentity.billingEffectiveUntil)
    );
    if (!retiredLegacy || !zeroOutstanding || postRetirementPayments) {
      reasons.push({ code: 'LEGACY_V2_CUTOVER_NOT_SAFE', message: 'Legacy financial history exists. V2 cutover requires a registered LEGACY identity retired to HISTORICAL/READ_ONLY, zero reconciled legacy outstanding balance, and no payments after retirement.' });
    }
  }
  if (v2Identity && hasLegacyHistory && !ledgers.length) {
    reasons.push({ code: 'LEGACY_HISTORY_WITHOUT_LEDGER', message: 'Legacy transactions, waivers or settlements exist without a matching legacy ledger.' });
  }
  const negative = reasons.some(x => x.code === 'NEGATIVE_BALANCE');
  const orphan = reasons.some(x => x.code.includes('ORPHAN'));
  const duplicate = reasons.some(x => x.code === 'DUPLICATE_PRIMARY_AUTHORITY');
  const inconsistent = reasons.some(x => !['STUDENT_INVALID','SESSION_INVALID','INSTITUTE_MISMATCH','DUPLICATE_PRIMARY_AUTHORITY','NEGATIVE_BALANCE','ORPHAN_LEDGER','ORPHAN_TRANSACTION','ORPHAN_LEDGER_REFERENCE','ORPHAN_TRANSACTION_REFERENCE'].includes(x.code));
  let classification = 'ELIGIBLE_FOR_MANUAL_CUTOVER';
  if (orphan) classification = 'BLOCKED_ORPHAN';
  else if (negative) classification = 'BLOCKED_NEGATIVE_BALANCE';
  else if (duplicate) classification = 'BLOCKED_DUPLICATE_AUTHORITY';
  else if (inconsistent) classification = 'BLOCKED_INCONSISTENT_HISTORY';
  else if (reasons.length) classification = 'BLOCKED_MISSING_DATA';
  else if (hasLegacyHistory && !identities.some(x => x.ledgerVersion === 'V2_PAISE')) classification = 'LEGACY_ONLY';
  else if (!identities.some(x => x.ledgerVersion === 'V2_PAISE')) {
    reasons.push({ code: 'V2_IDENTITY_REQUIRED', message: 'A separately approved V2 ledger must already exist; this assessment never creates or migrates one.' });
    classification = 'LEGACY_ONLY';
  }
  return { classification, eligible: classification === 'ELIGIBLE_FOR_MANUAL_CUTOVER', reasons, references: refs, summary: { legacyLedgerCount: ledgers.length, legacyTransactionCount: transactions.length, waiverCount: waivers.length, settlementCount: settlements.length, identityCount: identities.length, outstandingRupees: ledgers.reduce((sum, row) => sum + Number(row.pendingAmount || 0), 0) } };
}

async function previewTransition({ identityId, operation, effectiveAt, reason, requestId, user }) {
  const identity = await FinancialLedgerIdentity.findById(validId(identityId, 'identityId')).lean();
  if (!identity) fail('Financial ledger identity not found', 'IDENTITY_NOT_FOUND', 404);
  const at = new Date(effectiveAt);
  if (!effectiveAt || Number.isNaN(at.getTime()) || !String(reason || '').trim()) fail('Effective date and reason are required', 'TRANSITION_DETAILS_REQUIRED', 400);
  const next = { billingAuthority: identity.billingAuthority, lifecycleStatus: identity.lifecycleStatus };
  if (operation === 'ASSIGN_PRIMARY') {
    const assessment = await assessEligibility({ studentId: identity.student, academicSessionId: identity.academicSession, instituteKey: identity.instituteKey });
    if (!assessment.eligible) return { allowed: false, identity, assessment, reasons: assessment.reasons };
    if (identity.ledgerVersion !== 'V2_PAISE' || identity.ledgerModel !== 'FeeLedgerV2') fail('Only an existing verified V2 identity can be assigned PRIMARY in this workflow.', 'V2_IDENTITY_REQUIRED');
    if (identity.lifecycleStatus !== 'ACTIVE' || identity.billingAuthority === 'HISTORICAL' || identity.billingAuthority === 'PRIMARY') fail('Identity is not eligible for PRIMARY assignment.', 'INVALID_AUTHORITY_TRANSITION');
    const priorAuthorities = await FinancialLedgerIdentity.find({
      instituteKey: identity.instituteKey, student: identity.student, academicSession: identity.academicSession,
      billingAuthority: 'HISTORICAL', billingEffectiveUntil: { $ne: null },
    }).select('billingEffectiveUntil').lean();
    if (priorAuthorities.some(row => row.billingEffectiveUntil && new Date(row.billingEffectiveUntil) > at)) {
      fail('New PRIMARY effective date overlaps a previously retired billing authority.', 'BILLING_AUTHORITY_DATE_OVERLAP');
    }
    next.billingAuthority = 'PRIMARY';
    next.lifecycleStatus = 'ACTIVE';
  } else if (operation === 'RETIRE_AUTHORITY') {
    if (identity.billingAuthority !== 'PRIMARY') fail('Only the current PRIMARY authority can be retired.', 'INVALID_AUTHORITY_TRANSITION');
    next.billingAuthority = 'HISTORICAL';
    next.lifecycleStatus = 'READ_ONLY';
  } else if (operation === 'SET_READ_ONLY') {
    if (identity.lifecycleStatus !== 'ACTIVE') fail('Only ACTIVE identities can be changed to READ_ONLY.', 'INVALID_LIFECYCLE_TRANSITION');
    next.lifecycleStatus = 'READ_ONLY';
    if (next.billingAuthority === 'PRIMARY') next.billingAuthority = 'HISTORICAL';
  } else if (operation === 'CLOSE') {
    if (identity.lifecycleStatus === 'CLOSED') fail('Closed identities cannot be reactivated or closed again.', 'INVALID_LIFECYCLE_TRANSITION');
    next.lifecycleStatus = 'CLOSED';
    if (next.billingAuthority === 'PRIMARY') next.billingAuthority = 'HISTORICAL';
  } else fail('Unsupported authority operation.', 'INVALID_OPERATION', 400);
  const writeReadiness = { ready: false, blockers: [] };
  try {
    await assertTransactions();
    await assertAuthorityWriteReadiness({ requireV2: operation === 'ASSIGN_PRIMARY' });
    writeReadiness.ready = true;
  } catch (error) {
    writeReadiness.blockers.push({ code: error.code || 'WRITE_NOT_READY', message: error.message });
  }
  return { allowed: true, writeReadiness, requestId: String(requestId || randomUUID()), identity, previous: { billingAuthority: identity.billingAuthority, lifecycleStatus: identity.lifecycleStatus }, next, effectiveAt: at, reason: String(reason).trim() };
}

async function assertAuthorityWriteReadiness({ requireV2 = false } = {}) {
  const db = mongoose.connection.db;
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(row => row.name));
  if (!names.has('financialledgeridentities') || !names.has('billingauthorityevents')) {
    fail('Billing authority registry/history collections and their indexes must be deployed separately before any transition.', 'AUTHORITY_STORE_NOT_READY', 503);
  }
  const [identityIndexes, eventIndexes, legacyIndexes] = await Promise.all([
    db.collection('financialledgeridentities').indexes(),
    db.collection('billingauthorityevents').indexes(),
    db.collection('feeledgers').indexes(),
  ]);
  const identityKey = identityIndexes.find(x => x.name === 'uq_financial_ledger_identity_version');
  const identitySessionKey = identityIndexes.find(x => x.name === 'ix_financial_ledger_session_status_version');
  const primaryKey = identityIndexes.find(x => x.name === 'uq_financial_ledger_primary_billing_authority');
  const targetKey = identityIndexes.find(x => x.name === 'uq_financial_ledger_target_document');
  const eventKey = eventIndexes.find(x => x.name === 'ix_billing_authority_event_identity_date');
  const eventRequestKey = eventIndexes.find(x => x.name === 'uq_billing_authority_event_request_id');
  const legacyStudentYearKey = legacyIndexes.find(x => x.name === 'studentId_1_academicYear_1');
  const v2Indexes = requireV2 && names.has('feeledgerv2') ? await db.collection('feeledgerv2').indexes() : [];
  const v2StudentIndex = v2Indexes.find(x => x.name === 'uq_fee_ledger_v2_student_session');
  const v2IdentityIndex = v2Indexes.find(x => x.name === 'uq_fee_ledger_v2_identity');
  if (!identityKey?.unique ||
      JSON.stringify(identityKey.key) !== JSON.stringify({ instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }) ||
      !identitySessionKey ||
      JSON.stringify(identitySessionKey.key) !== JSON.stringify({ instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }) ||
      !primaryKey?.unique ||
      JSON.stringify(primaryKey.key) !== JSON.stringify({ instituteKey: 1, student: 1, academicSession: 1 }) ||
      JSON.stringify(primaryKey.partialFilterExpression || null) !== JSON.stringify({ billingAuthority: 'PRIMARY' }) ||
      !targetKey?.unique ||
      JSON.stringify(targetKey.key) !== JSON.stringify({ ledgerModel: 1, ledgerDocumentId: 1 }) ||
      !eventKey ||
      !eventRequestKey?.unique ||
      JSON.stringify(eventRequestKey.key) !== JSON.stringify({ requestId: 1 }) ||
      JSON.stringify(eventRequestKey.partialFilterExpression || null) !== JSON.stringify({ requestId: { $type: 'string', $gt: '' } }) ||
      !legacyStudentYearKey?.unique ||
      JSON.stringify(legacyStudentYearKey.key) !== JSON.stringify({ studentId: 1, academicYear: 1 }) ||
      (requireV2 && (!v2StudentIndex?.unique || JSON.stringify(v2StudentIndex.key) !== JSON.stringify({ instituteKey: 1, studentId: 1, academicSession: 1 }) || !v2IdentityIndex?.unique || JSON.stringify(v2IdentityIndex.key) !== JSON.stringify({ ledgerIdentity: 1 })))) {
    fail('Required identity, PRIMARY authority and append-only event indexes are not ready.', 'AUTHORITY_INDEXES_NOT_READY', 503);
  }
  const duplicates = await db.collection('financialledgeridentities').aggregate([
    { $match: { billingAuthority: 'PRIMARY' } },
    { $group: { _id: { instituteKey: '$instituteKey', student: '$student', academicSession: '$academicSession' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();
  if (duplicates.length) fail('Duplicate PRIMARY authority records exist; no transition is allowed until reviewed.', 'DUPLICATE_PRIMARY_AUTHORITY', 409);
}

async function previewLegacyRegistration({ studentId, academicSessionId, effectiveAt, reason, requestId, user }) {
  if (!user?._id || user.role !== 'admin') fail('Admin authorization is required.', 'FORBIDDEN', 403);
  const at = new Date(effectiveAt);
  if (!effectiveAt || Number.isNaN(at.getTime()) || !String(reason || '').trim()) fail('Effective date and reason are required.', 'TRANSITION_DETAILS_REQUIRED', 400);
  const instituteKey = instituteFor(user);
  const assessment = await assessEligibility({ studentId, academicSessionId, instituteKey });
  const allowed = assessment.classification === 'LEGACY_ONLY' &&
    assessment.reasons.length === 0 &&
    assessment.summary?.legacyLedgerCount === 1 &&
    assessment.summary?.identityCount === 0;
  const writeReadiness = { ready: false, blockers: [] };
  try {
    await assertTransactions();
    await assertAuthorityWriteReadiness();
    writeReadiness.ready = true;
  } catch (error) {
    writeReadiness.blockers.push({ code: error.code || 'WRITE_NOT_READY', message: error.message });
  }
  return {
    allowed, assessment, writeReadiness, effectiveAt: at, reason: String(reason).trim(), requestId: String(requestId || randomUUID()),
    blockedReason: allowed ? null : 'Legacy record must have exactly one reconciled ledger, no orphan/inconsistent history, and no existing identity.',
  };
}

async function registerLegacyPrimary({ studentId, academicSessionId, effectiveAt, reason, requestId, user }) {
  if (!user?._id || user.role !== 'admin') fail('Admin authorization is required.', 'FORBIDDEN', 403);
  const effectiveRequestId = String(requestId || randomUUID());
  const priorEvent = await BillingAuthorityEvent.findOne({ requestId: effectiveRequestId }).lean();
  if (priorEvent) {
    if (String(priorEvent.actor) !== String(user._id) || priorEvent.eventType !== 'AUTHORITY_ASSIGNED' ||
        String(priorEvent.reason) !== String(reason || '').trim() ||
        new Date(priorEvent.effectiveAt).getTime() !== new Date(effectiveAt).getTime()) {
      fail('Request identifier was already used for a different authority operation.', 'IDEMPOTENCY_CONFLICT', 409);
    }
    return FinancialLedgerIdentity.findById(priorEvent.identity).lean();
  }
  const preview = await previewLegacyRegistration({ studentId, academicSessionId, effectiveAt, reason, requestId: effectiveRequestId, user });
  if (!preview.allowed) fail(preview.blockedReason || 'Legacy authority registration is blocked by eligibility.', 'CUTOVER_BLOCKED', 409);
  if (!preview.writeReadiness.ready) fail(preview.writeReadiness.blockers[0]?.message || 'Authority store is not ready.', preview.writeReadiness.blockers[0]?.code || 'AUTHORITY_STORE_NOT_READY', 503);
  const instituteKey = instituteFor(user);
  await assertTransactions();
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const fresh = await assessEligibility({ studentId, academicSessionId, instituteKey });
      if (fresh.classification !== 'LEGACY_ONLY' || fresh.reasons.length || fresh.summary?.legacyLedgerCount !== 1 || fresh.summary?.identityCount !== 0) {
        fail('Legacy authority eligibility changed during approval; registration cancelled.', 'CUTOVER_REVALIDATION_FAILED');
      }
      const studentObjectId = validId(studentId, 'studentId');
      const sessionObjectId = validId(academicSessionId, 'academicSessionId');
      const ledger = await FeeLedger.findOne({
        studentId: studentObjectId,
        $or: [{ academicSession: sessionObjectId }, { academicYear: (await AcademicSession.findById(sessionObjectId).session(session).lean())?.sessionName }],
      }).session(session);
      if (!ledger || classifyFeeLedger(ledger).version !== 'LEGACY_RUPEES') fail('A valid legacy rupee ledger is required.', 'LEGACY_LEDGER_NOT_FOUND');
      const existing = await FinancialLedgerIdentity.findOne({
        instituteKey, student: studentObjectId, academicSession: sessionObjectId,
      }).session(session).lean();
      if (existing) fail('A billing identity already exists; refresh and review it.', 'DUPLICATE_LEDGER_IDENTITY');
      const identityKey = [instituteKey, studentObjectId, sessionObjectId, 'LEGACY_RUPEES'].join(':');
      const [identity] = await FinancialLedgerIdentity.create([{
        instituteKey, student: studentObjectId, academicSession: sessionObjectId,
        ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger', ledgerDocumentId: ledger._id,
        identityKey, lifecycleStatus: 'ACTIVE', billingAuthority: 'PRIMARY',
        billingEffectiveFrom: preview.effectiveAt, createdBy: user._id, approvedBy: user._id, approvedAt: new Date(),
      }], { session });
      await BillingAuthorityEvent.create([{
        identity: identity._id, instituteKey, student: studentObjectId, academicSession: sessionObjectId,
        eventType: 'AUTHORITY_ASSIGNED', previousAuthority: 'NONE', newAuthority: 'PRIMARY',
        previousLifecycle: 'ACTIVE', newLifecycle: 'ACTIVE',
        effectiveAt: preview.effectiveAt, actor: user._id, reason: preview.reason, requestId: preview.requestId,
      }], { session });
      result = identity.toObject();
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } catch (error) {
    if (error?.code === 11000) {
      const replay = await BillingAuthorityEvent.findOne({ requestId: preview.requestId }).lean();
      if (replay && String(replay.actor) === String(user._id) && replay.eventType === 'AUTHORITY_ASSIGNED' &&
          String(replay.reason) === preview.reason && new Date(replay.effectiveAt).getTime() === preview.effectiveAt.getTime()) {
        return FinancialLedgerIdentity.findById(replay.identity).lean();
      }
      fail('A concurrent billing identity/PRIMARY authority already exists.', 'DUPLICATE_PRIMARY_AUTHORITY');
    }
    throw error;
  } finally { await session.endSession(); }
}

async function transitionAuthority({ identityId, operation, effectiveAt, reason, requestId, user }) {
  if (!user?._id || user.role !== 'admin') fail('Admin authorization is required.', 'FORBIDDEN', 403);
  const effectiveRequestId = String(requestId || randomUUID());
  const priorEvent = await BillingAuthorityEvent.findOne({ requestId: effectiveRequestId }).lean();
  const expectedEventType = operation === 'ASSIGN_PRIMARY' ? 'AUTHORITY_ASSIGNED' : operation === 'RETIRE_AUTHORITY' ? 'AUTHORITY_RETIRED' : 'LIFECYCLE_CHANGED';
  if (priorEvent) {
    if (String(priorEvent.identity) !== String(identityId) || String(priorEvent.actor) !== String(user._id) ||
        priorEvent.eventType !== expectedEventType || String(priorEvent.reason) !== String(reason || '').trim() ||
        new Date(priorEvent.effectiveAt).getTime() !== new Date(effectiveAt).getTime()) {
      fail('Request identifier was already used for a different authority operation.', 'IDEMPOTENCY_CONFLICT', 409);
    }
    return FinancialLedgerIdentity.findById(priorEvent.identity).lean();
  }
  const preview = await previewTransition({ identityId, operation, effectiveAt, reason, requestId: effectiveRequestId, user });
  if (!preview.allowed) fail('Authority transition is blocked by cutover eligibility.', 'CUTOVER_BLOCKED', 409);
  await assertTransactions();
  await assertAuthorityWriteReadiness({ requireV2: operation === 'ASSIGN_PRIMARY' });
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const identity = await FinancialLedgerIdentity.findById(validId(identityId, 'identityId')).session(session);
      if (!identity) fail('Financial ledger identity not found', 'IDENTITY_NOT_FOUND', 404);
      if (identity.billingAuthority !== preview.previous.billingAuthority || identity.lifecycleStatus !== preview.previous.lifecycleStatus) fail('Identity changed after preview; refresh and preview again.', 'STALE_AUTHORITY_PREVIEW', 409);
      if (operation === 'ASSIGN_PRIMARY') {
        const fresh = await assessEligibility({ studentId: identity.student, academicSessionId: identity.academicSession, instituteKey: identity.instituteKey });
        if (!fresh.eligible) fail('Cutover eligibility changed during approval; transition cancelled.', 'CUTOVER_REVALIDATION_FAILED');
        const other = await FinancialLedgerIdentity.findOne({ _id: { $ne: identity._id }, instituteKey: identity.instituteKey, student: identity.student, academicSession: identity.academicSession, billingAuthority: 'PRIMARY' }).session(session).lean();
        if (other) fail('Another PRIMARY authority already exists.', 'DUPLICATE_PRIMARY_AUTHORITY');
      }
      const oldAuthority = identity.billingAuthority;
      const oldLifecycle = identity.lifecycleStatus;
      identity.billingAuthority = preview.next.billingAuthority;
      identity.lifecycleStatus = preview.next.lifecycleStatus;
      identity.billingEffectiveFrom = operation === 'ASSIGN_PRIMARY' ? preview.effectiveAt : identity.billingEffectiveFrom;
      identity.billingEffectiveUntil = ['RETIRE_AUTHORITY','SET_READ_ONLY','CLOSE'].includes(operation) ? preview.effectiveAt : identity.billingEffectiveUntil;
      identity.approvedBy = user._id;
      identity.approvedAt = new Date();
      await identity.save({ session, validateBeforeSave: true });
      await BillingAuthorityEvent.create([{
        identity: identity._id, instituteKey: identity.instituteKey, student: identity.student, academicSession: identity.academicSession,
        eventType: operation === 'ASSIGN_PRIMARY' ? 'AUTHORITY_ASSIGNED' : operation === 'RETIRE_AUTHORITY' ? 'AUTHORITY_RETIRED' : 'LIFECYCLE_CHANGED',
        previousAuthority: oldAuthority, newAuthority: identity.billingAuthority,
        previousLifecycle: oldLifecycle, newLifecycle: identity.lifecycleStatus,
        effectiveAt: preview.effectiveAt, actor: user._id, reason: preview.reason, requestId: preview.requestId,
      }], { session });
      result = identity.toObject();
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } catch (error) {
    if (error?.code === 11000) {
      const replay = await BillingAuthorityEvent.findOne({ requestId: preview.requestId }).lean();
      if (replay && String(replay.identity) === String(identityId) && String(replay.actor) === String(user._id) &&
          replay.eventType === expectedEventType && String(replay.reason) === String(reason || '').trim() &&
          new Date(replay.effectiveAt).getTime() === new Date(effectiveAt).getTime()) {
        return FinancialLedgerIdentity.findById(replay.identity).lean();
      }
      fail('Concurrent PRIMARY authority assignment detected.', 'DUPLICATE_PRIMARY_AUTHORITY');
    }
    throw error;
  } finally { await session.endSession(); }
}

async function listAuthorityHistory({ identityId, studentId, academicSessionId, instituteKey = 'default' }) {
  const filter = {};
  if (identityId) filter.identity = validId(identityId, 'identityId');
  else {
    if (!studentId || !academicSessionId) fail('Provide identityId or studentId and academicSessionId.', 'MISSING_FILTER', 400);
    filter.student = validId(studentId, 'studentId');
    filter.academicSession = validId(academicSessionId, 'academicSessionId');
    filter.instituteKey = String(instituteKey);
  }
  return BillingAuthorityEvent.find(filter).sort({ createdAt: -1 }).limit(200).lean();
}

async function listOverview({ instituteKey = 'default', limit = 200 }) {
  const rows = await FinancialLedgerIdentity.find({ instituteKey: String(instituteKey) })
    .sort({ updatedAt: -1 }).limit(Math.min(Math.max(Number(limit) || 200, 1), 500))
    .populate('student', 'fullName admissionNumber rollNumber')
    .populate('academicSession', 'sessionName status')
    .lean();
  return rows;
}

module.exports = { assessEligibility, previewTransition, transitionAuthority, previewLegacyRegistration, registerLegacyPrimary, listAuthorityHistory, listOverview, assertTransactions, assertLegacyAuthorityState, assertPrimaryAuthority, assertAuthorityWriteReadiness };
