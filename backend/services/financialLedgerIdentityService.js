const mongoose = require('mongoose');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const AcademicSession = require('../models/AcademicSession');
const Student = require('../models/Student');
const { classifyFeeLedger } = require('./financialLedgerVersion');

const makeError = (message, code, statusCode = 409) => Object.assign(new Error(message), { code, statusCode });
const id = (value, label) => {
  if (!mongoose.isValidObjectId(value)) throw makeError('Invalid ' + label, 'INVALID_ID', 400);
  return new mongoose.Types.ObjectId(value);
};
const identityKeyFor = ({ instituteKey, studentId, academicSessionId, ledgerVersion }) =>
  [String(instituteKey), String(studentId), String(academicSessionId), String(ledgerVersion)].join(':');

const assertTransactionSupport = async () => {
  if (mongoose.connection.readyState !== 1) throw makeError('MongoDB connection is unavailable', 'DB_UNAVAILABLE', 503);
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!(hello.setName || hello.msg === 'isdbgrid')) throw makeError('Ledger identity creation requires MongoDB transactions; no sequential-write fallback is allowed', 'TRANSACTIONS_UNAVAILABLE', 503);
};

const validateStudentSession = async ({ instituteKey, studentId, academicSessionId, session }) => {
  const student = await Student.findById(id(studentId, 'studentId')).session(session);
  if (!student || student.status !== 'Active') throw makeError('Active student not found', 'STUDENT_NOT_FOUND', 404);
  if (student.instituteKey && String(student.instituteKey) !== String(instituteKey)) throw makeError('Student does not belong to this institute', 'INSTITUTE_MISMATCH', 403);
  const academicSession = await AcademicSession.findOne({ _id: id(academicSessionId, 'academicSessionId'), instituteKey: String(instituteKey) }).session(session);
  if (!academicSession) throw makeError('Academic session not found for this institute', 'SESSION_NOT_FOUND', 404);
  return { student, academicSession };
};

const resolveLedgerIdentity = async ({ instituteKey = 'default', studentId, academicSessionId, ledgerVersion, session = null }) => {
  if (!['LEGACY_RUPEES', 'V2_PAISE'].includes(ledgerVersion)) throw makeError('An explicit ledgerVersion is required; missing version is never treated as V2', 'LEDGER_VERSION_REQUIRED', 400);
  const filter = { instituteKey: String(instituteKey), student: id(studentId, 'studentId'), academicSession: id(academicSessionId, 'academicSessionId'), ledgerVersion };
  let query = FinancialLedgerIdentity.findOne(filter);
  if (session) query = query.session(session);
  const identity = await query.lean();
  if (identity) {
    const Model = identity.ledgerModel === 'FeeLedgerV2' ? FeeLedgerV2 : identity.ledgerModel === 'FeeLedger' ? FeeLedger : null;
    if (!Model || (ledgerVersion === 'V2_PAISE' && identity.ledgerModel !== 'FeeLedgerV2') || (ledgerVersion === 'LEGACY_RUPEES' && identity.ledgerModel !== 'FeeLedger')) {
      throw makeError('Ledger identity has an invalid model/version pairing', 'LEDGER_IDENTITY_MISMATCH');
    }
    let targetQuery = Model.findById(identity.ledgerDocumentId);
    if (session) targetQuery = targetQuery.session(session);
    const target = await targetQuery.lean();
    if (!target) throw makeError('Ledger identity target document is missing', 'LEDGER_TARGET_MISSING');
    if (String(target.studentId || target.student) !== String(identity.student) ||
        String(target.academicSession || '') !== String(identity.academicSession)) {
      throw makeError('Ledger target does not match its registered student/session identity', 'LEDGER_IDENTITY_MISMATCH');
    }
    if (ledgerVersion === 'V2_PAISE') {
      const expectedKey = identityKeyFor({ instituteKey: identity.instituteKey, studentId: identity.student, academicSessionId: identity.academicSession, ledgerVersion: 'V2_PAISE' });
      if (String(target.ledgerIdentity || '') !== String(identity._id) || String(target.instituteKey || '') !== String(identity.instituteKey) || identity.identityKey !== expectedKey) {
        throw makeError('V2 ledger target or deterministic identity key does not match its registry record', 'LEDGER_IDENTITY_MISMATCH');
      }
      if (target.amountUnit !== 'PAISE' || target.financialSchemaVersion !== 2) throw makeError('V2 ledger format markers are invalid', 'MIXED_OR_INVALID');
    } else if (classifyFeeLedger(target).version !== 'LEGACY_RUPEES') {
      throw makeError('Legacy identity target is not a legacy rupee ledger', 'MIXED_OR_INVALID');
    }
    return { identity, ledger: target, ledgerVersion, state: ledgerVersion, registered: true };
  }

  if (ledgerVersion === 'V2_PAISE') return { identity: null, ledger: null, ledgerVersion, state: 'V2_PAISE', registered: false };
  const { academicSession } = await validateStudentSession({ instituteKey, studentId, academicSessionId, session });
  let legacyQuery = FeeLedger.findOne({ studentId: id(studentId, 'studentId'), $or: [
    { academicSession: academicSession._id }, { academicYear: academicSession.sessionName },
  ] });
  if (session) legacyQuery = legacyQuery.session(session);
  const legacy = await legacyQuery.lean();
  if (!legacy) return { identity: null, ledger: null, ledgerVersion, state: 'LEGACY_RUPEES', registered: false };
  const classification = classifyFeeLedger(legacy);
  if (classification.version !== 'LEGACY_RUPEES') return { identity: null, ledger: legacy, ledgerVersion: 'MIXED_OR_INVALID', state: 'MIXED_OR_INVALID', registered: false, reason: classification.reason };
  return { identity: null, ledger: legacy, ledgerVersion: 'LEGACY_RUPEES', state: 'LEGACY_RUPEES', registered: false };
};

const createV2LedgerInSession = async ({ instituteKey = 'default', studentId, academicSessionId, createdBy = null, billingAuthority = 'NONE', billingEffectiveFrom = null, session }) => {
  if (process.env.FEE_V2_FINANCIAL_WRITES_ENABLED !== 'true') throw makeError('V2 financial writes are disabled by FEE_V2_FINANCIAL_WRITES_ENABLED', 'V2_FINANCIAL_WRITES_DISABLED', 503);
  if (!session || !session.inTransaction?.()) throw makeError('An active MongoDB transaction session is required', 'TRANSACTION_SESSION_REQUIRED', 503);
  if (billingAuthority !== 'NONE') throw makeError('New V2 identities must start with NONE authority; PRIMARY can only be assigned through the audited billing-authority workflow.', 'INVALID_BILLING_AUTHORITY', 400);
  const { student, academicSession } = await validateStudentSession({ instituteKey, studentId, academicSessionId, session });
  const existingLegacy = await FeeLedger.findOne({ studentId: student._id, $or: [
    { academicSession: academicSession._id },
    { academicYear: academicSession.sessionName },
    { academicYear: new RegExp('^' + new Date(academicSession.startDate).getFullYear() + '[-/]') },
  ] }).session(session).lean();
  const registeredLegacyIdentity = await FinancialLedgerIdentity.findOne({
    instituteKey: String(instituteKey), student: student._id, academicSession: academicSession._id,
    ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger',
  }).session(session).lean();
  if (registeredLegacyIdentity && !existingLegacy) {
    throw makeError('A registered legacy identity has no matching legacy FeeLedger target; V2 cutover is blocked.', 'MISSING_LEGACY_LEDGER_TARGET');
  }
  if (existingLegacy) {
    const state = classifyFeeLedger(existingLegacy);
    if (state.version !== 'LEGACY_RUPEES') throw makeError('Existing FeeLedger record is mixed/invalid; V2 creation is blocked', 'MIXED_OR_INVALID');
    const legacyIdentity = registeredLegacyIdentity &&
      String(registeredLegacyIdentity.ledgerDocumentId) === String(existingLegacy._id) &&
      registeredLegacyIdentity.billingAuthority === 'HISTORICAL' &&
      ['READ_ONLY', 'CLOSED'].includes(registeredLegacyIdentity.lifecycleStatus)
      ? registeredLegacyIdentity : null;
    const zeroOutstanding = Number(existingLegacy.pendingAmount || 0) === 0 &&
      Math.abs(Number(existingLegacy.totalFee || 0) - Number(existingLegacy.totalPaid || 0)) <= 0.01;
    if (!legacyIdentity?.billingEffectiveUntil || !zeroOutstanding) {
      throw makeError('Legacy ledger exists; V2 creation requires a registered retired legacy authority and fully reconciled zero outstanding balance. No balance migration is performed.', 'LEGACY_BILLING_AUTHORITY_EXISTS');
    }
    const laterLegacyPayment = await FeeTransaction.findOne({
      student: student._id,
      $and: [
        { $or: [{ academicSession: academicSession._id }, { academicYear: academicSession.sessionName }] },
        { $or: [
          { paymentDate: { $gt: legacyIdentity.billingEffectiveUntil } },
          { createdAt: { $gt: legacyIdentity.billingEffectiveUntil } },
        ] },
      ],
    }).session(session).lean();
    if (laterLegacyPayment) throw makeError('Legacy payment activity exists after authority retirement; V2 cutover is blocked.', 'LEGACY_PAYMENT_AFTER_RETIREMENT');
  }
  const existingV2 = await FinancialLedgerIdentity.findOne({ instituteKey: String(instituteKey), student: student._id, academicSession: academicSession._id, ledgerVersion: 'V2_PAISE' }).session(session);
  if (existingV2) throw makeError('V2 ledger identity already exists for this student/session', 'DUPLICATE_LEDGER_IDENTITY');
  const identityKey = identityKeyFor({ instituteKey, studentId: student._id, academicSessionId: academicSession._id, ledgerVersion: 'V2_PAISE' });
  const [identity] = await FinancialLedgerIdentity.create([{
    instituteKey: String(instituteKey), student: student._id, academicSession: academicSession._id,
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: new mongoose.Types.ObjectId(),
    identityKey, lifecycleStatus: 'ACTIVE', billingAuthority,
    billingEffectiveFrom: billingEffectiveFrom ? new Date(billingEffectiveFrom) : null,
    createdBy: createdBy || null, approvedBy: billingAuthority === 'PRIMARY' ? createdBy : null,
    approvedAt: billingAuthority === 'PRIMARY' ? new Date() : null,
  }], { session });
  const [ledger] = await FeeLedgerV2.create([{
    _id: identity.ledgerDocumentId, ledgerIdentity: identity._id, instituteKey: String(instituteKey),
    studentId: student._id, academicSession: academicSession._id, financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [], totalFeePaise: 0, totalPaidPaise: 0, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 0,
    createdBy: createdBy || null, updatedBy: createdBy || null,
  }], { session });
  return { identity, ledger };
};

const createV2Ledger = async ({ instituteKey = 'default', studentId, academicSessionId, createdBy = null, billingAuthority = 'NONE', billingEffectiveFrom = null }) => {
  if (process.env.FEE_V2_FINANCIAL_WRITES_ENABLED !== 'true') throw makeError('V2 financial writes are disabled by FEE_V2_FINANCIAL_WRITES_ENABLED', 'V2_FINANCIAL_WRITES_DISABLED', 503);
  if (billingAuthority !== 'NONE') throw makeError('New V2 identities must start with NONE authority; PRIMARY can only be assigned through the audited billing-authority workflow.', 'INVALID_BILLING_AUTHORITY', 400);
  await assertTransactionSupport();
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await createV2LedgerInSession({ instituteKey, studentId, academicSessionId, createdBy, billingAuthority, billingEffectiveFrom, session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } catch (error) {
    if (error?.code === 11000) throw makeError('Duplicate ledger identity or billing authority already exists', 'DUPLICATE_LEDGER_IDENTITY');
    throw error;
  } finally {
    await session.endSession();
  }
};

const assertV2Reference = async ({ ledgerIdentityId, instituteKey, studentId, academicSessionId, session = null }) => {
  const resolved = await resolveLedgerIdentity({ instituteKey, studentId, academicSessionId, ledgerVersion: 'V2_PAISE', session });
  if (!resolved.identity || String(resolved.identity._id) !== String(ledgerIdentityId)) throw makeError('V2 financial record must reference a registered V2_PAISE ledger identity', 'INVALID_V2_LEDGER_REFERENCE');
  if (resolved.identity.ledgerModel !== 'FeeLedgerV2') throw makeError('V2 financial record cannot reference a legacy FeeLedger', 'LEGACY_LEDGER_REFERENCE_FORBIDDEN');
  return resolved;
};

module.exports = { identityKeyFor, validateStudentSession, resolveLedgerIdentity, createV2Ledger, createV2LedgerInSession, assertV2Reference, assertTransactionSupport };
