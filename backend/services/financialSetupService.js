const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const FeeHead = require('../models/FeeHead');
const FeeStructure = require('../models/FeeStructure');
const StudentFeeAssignment = require('../models/StudentFeeAssignment');
const TransportFeeAssignment = require('../models/TransportFeeAssignment');
const FeeLedger = require('../models/FeeLedger'); // Legacy-only compatibility and eligibility checks.
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeTransaction = require('../models/FeeTransaction');
const { resolveLedgerIdentity, createV2LedgerInSession } = require('./financialLedgerIdentityService');
const FeeAuditLog = require('../models/FeeAuditLog');
const Student = require('../models/Student');
const Class = require('../models/Class');
const { assertPaise, addPaise, percentageOfPaise } = require('../utils/money');
const { classifyFeeLedger } = require('./financialLedgerVersion');
const { transactionCapable } = require('./feePaymentV2Service');

const instituteKeyFor = (user) => String(user?.instituteKey || 'default');
const validId = (id, label) => {
  if (!mongoose.isValidObjectId(id)) throw new Error(label + ' is invalid');
  return new mongoose.Types.ObjectId(id);
};
const dateValue = (value, label) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw new Error(label + ' is required and must be a valid date');
  return date;
};
const audit = async ({ user, action, reason, previousValues = null, updatedValues = null, metadata = null, session = null }) => {
  const document = { instituteKey: instituteKeyFor(user), user: user?._id || null, action, reason, previousValues, updatedValues, metadata };
  if (session) {
    const [created] = await FeeAuditLog.create([document], { session });
    return created;
  }
  return FeeAuditLog.create(document);
};
const ensureSession = async (id, instituteKey, dbSession = null) => {
  let query = AcademicSession.findOne({ _id: validId(id, 'Academic session'), instituteKey });
  if (dbSession) query = query.session(dbSession);
  const session = await query;
  if (!session) throw new Error('Academic session not found');
  return session;
};
const ensureClass = async (id, instituteKey = null, dbSession = null) => {
  let query = Class.findById(validId(id, 'Class'));
  if (dbSession) query = query.session(dbSession);
  const value = await query;
  if (!value || value.isActive === false) throw new Error('Active class not found');
  if (instituteKey && value.instituteKey && String(value.instituteKey) !== String(instituteKey)) throw new Error('Class does not belong to this institute');
  return value;
};
const ensureStudentOwnership = (student, instituteKey) => {
  if (student?.instituteKey && String(student.instituteKey) !== String(instituteKey)) throw new Error('Student does not belong to this institute');
};
const ensureStudentClass = (student, classDoc) => {
  if (student.class && String(student.class) !== String(classDoc._id)) throw new Error('Selected class does not match the student current class');
  if (!student.class && String(student.className || '').trim().toLowerCase() !== String(classDoc.name || '').trim().toLowerCase()) throw new Error('Selected class does not match the student current class');
};
const enforceFeeHeadApplicability = (feeHead, student, classDoc) => {
  const rules = feeHead?.applicabilityRules || {};
  if (rules.classes?.length && !rules.classes.some((id) => String(id) === String(classDoc._id))) throw new Error('Fee head is not applicable to the selected class');
  if (rules.sections?.length && !rules.sections.includes(String(student.section || ''))) throw new Error('Fee head is not applicable to the student section');
  if (rules.studentStatuses?.length && !rules.studentStatuses.includes(String(student.status || ''))) throw new Error('Fee head is not applicable to the student status');
  if (rules.transportModes?.length && !rules.transportModes.includes(String(student.transportMode || ''))) throw new Error('Fee head is not applicable to the student transport mode');
};

const listSessions = (user) => AcademicSession.find({ instituteKey: instituteKeyFor(user) }).sort({ startDate: -1 }).lean();
const createSession = async (body, user) => {
  const instituteKey = instituteKeyFor(user);
  const startDate = dateValue(body.startDate, 'Session start date');
  const endDate = dateValue(body.endDate, 'Session end date');
  if (endDate <= startDate) throw new Error('Session end date must be after start date');
  const sessionName = String(body.sessionName || '').trim();
  if (!sessionName) throw new Error('Academic session name is required');
  if (await AcademicSession.exists({ instituteKey, sessionName })) throw new Error('Academic session name already exists in this institute');
  const session = await AcademicSession.create({
    instituteKey, sessionName, startDate, endDate,
    isActive: false, status: 'PLANNED', feeCollectionEnabled: false,
    billingConfig: body.billingConfig || {},
  });
  await audit({ user, action: 'ACADEMIC_SESSION_CREATED', reason: 'Academic session created', updatedValues: session.toObject() });
  return session;
};
const updateSession = async (id, body, user) => {
  const session = await ensureSession(id, instituteKeyFor(user));
  const hasFinancialRefs = await Promise.all([
    StudentFeeAssignment.exists({ academicSession: session._id }),
    TransportFeeAssignment.exists({ academicSession: session._id }),
    FeeStructure.exists({ academicSession: session._id }),
    FeeLedger.exists({ academicSession: session._id }),
    FinancialLedgerIdentity.exists({ academicSession: session._id }),
  ]);
  if (hasFinancialRefs.some(Boolean) && (body.startDate || body.endDate || body.sessionName)) throw new Error('Session identity and dates are locked after fee assignments or ledgers exist');
  const previous = session.toObject();
  if (body.sessionName != null) {
    const nextName = String(body.sessionName).trim();
    if (await AcademicSession.exists({ instituteKey: session.instituteKey, sessionName: nextName, _id: { $ne: session._id } })) throw new Error('Academic session name already exists in this institute');
    session.sessionName = nextName;
  }
  if (body.startDate) session.startDate = dateValue(body.startDate, 'Session start date');
  if (body.endDate) session.endDate = dateValue(body.endDate, 'Session end date');
  if (session.endDate <= session.startDate) throw new Error('Session end date must be after start date');
  if (body.feeCollectionEnabled === true && !session.isActive) throw new Error('Activate the academic session before enabling fee collection');
  if (body.feeCollectionEnabled != null) session.feeCollectionEnabled = Boolean(body.feeCollectionEnabled);
  if (body.billingConfig) session.billingConfig = { ...(session.billingConfig?.toObject?.() || session.billingConfig || {}), ...body.billingConfig };
  if (body.concessionApprovalPolicy) {
    const currentPolicy = session.concessionApprovalPolicy?.toObject?.() || session.concessionApprovalPolicy || {};
    const nextPolicy = { ...currentPolicy, ...body.concessionApprovalPolicy };
    if (Array.isArray(nextPolicy.allowedApproverRoles)) {
      nextPolicy.allowedApproverRoles = [...new Set(nextPolicy.allowedApproverRoles.map((role) => String(role).trim().toLowerCase()).filter(Boolean))];
      if (!nextPolicy.allowedApproverRoles.length || nextPolicy.allowedApproverRoles.some((role) => role !== 'admin')) throw new Error('Only supported admin approver roles may be configured');
    }
    session.concessionApprovalPolicy = nextPolicy;
  }
  await session.save();
  await audit({ user, action: 'ACADEMIC_SESSION_UPDATED', reason: 'Academic session details updated', previousValues: previous, updatedValues: session.toObject() });
  return session;
};
const activateSession = async (id, user) => {
  const session = await ensureSession(id, instituteKeyFor(user));
  const previous = await AcademicSession.findOne({ instituteKey: session.instituteKey, isActive: true }).lean();
  if (previous && String(previous._id) !== String(session._id)) await AcademicSession.updateOne({ _id: previous._id, isActive: true }, { $set: { isActive: false, status: 'COMPLETED', feeCollectionEnabled: false } });
  session.isActive = true; session.status = 'ACTIVE'; session.feeCollectionEnabled = true;
  await session.save();
  await audit({ user, action: 'ACADEMIC_SESSION_ACTIVATED', reason: 'Academic session activated', previousValues: previous, updatedValues: session.toObject() });
  return session;
};
const closeSession = async (id, user) => {
  const session = await ensureSession(id, instituteKeyFor(user));
  const previous = session.toObject();
  session.isActive = false; session.status = 'COMPLETED'; session.feeCollectionEnabled = false;
  await session.save();
  await audit({ user, action: 'ACADEMIC_SESSION_CLOSED', reason: 'Academic session closed', previousValues: previous, updatedValues: session.toObject() });
  return session;
};

const listFeeHeads = (user) => FeeHead.find({ instituteKey: instituteKeyFor(user) }).sort({ name: 1 }).lean();
const createFeeHead = async (body, user) => {
  const code = String(body.code || '').trim().toUpperCase();
  if (!code) throw new Error('Fee head code is required');
  if (await FeeHead.exists({ instituteKey: instituteKeyFor(user), code })) throw new Error('Fee head code already exists in this institute');
  const feeHead = await FeeHead.create({
    instituteKey: instituteKeyFor(user), name: String(body.name || '').trim(), code,
    category: body.category || 'OTHER', description: body.description || '', frequency: body.frequency || 'RECURRING',
    isMandatory: body.isMandatory !== false, isActive: true, applicabilityRules: body.applicabilityRules || {},
  });
  await audit({ user, action: 'FEE_HEAD_CREATED', reason: 'Fee head created', updatedValues: feeHead.toObject() });
  return feeHead;
};
const updateFeeHead = async (id, body, user) => {
  const feeHead = await FeeHead.findOne({ _id: validId(id, 'Fee head'), instituteKey: instituteKeyFor(user) });
  if (!feeHead) throw new Error('Fee head not found');
  const previous = feeHead.toObject();
  const referenced = await FeeStructure.exists({ feeHead: feeHead._id });
  if (referenced && (body.code || body.category)) throw new Error('Fee head code/category is locked after financial structures reference it; create a new fee head');
  for (const key of ['name', 'description', 'category', 'frequency', 'isMandatory', 'isActive', 'applicabilityRules']) if (body[key] !== undefined) feeHead[key] = body[key];
  if (body.code !== undefined) {
    const nextCode = String(body.code).trim().toUpperCase();
    if (nextCode !== feeHead.code && await FeeHead.exists({ instituteKey: instituteKeyFor(user), code: nextCode, _id: { $ne: feeHead._id } })) throw new Error('Fee head code already exists in this institute');
    feeHead.code = nextCode;
  }
  await feeHead.save();
  await audit({ user, action: feeHead.isActive ? 'FEE_HEAD_UPDATED' : 'FEE_HEAD_DEACTIVATED', reason: 'Fee head configuration updated', previousValues: previous, updatedValues: feeHead.toObject() });
  return feeHead;
};

const listStructures = async (user, query = {}) => {
  const filter = { instituteKey: instituteKeyFor(user) };
  if (query.academicSession) filter.academicSession = validId(query.academicSession, 'Academic session');
  if (query.classId) filter.class = validId(query.classId, 'Class');
  return FeeStructure.find(filter).populate('feeHead', 'name code category').populate('class', 'name').populate('academicSession', 'sessionName').sort({ version: -1 }).lean();
};
const previewStructure = async (body, user) => {
  const session = await ensureSession(body.academicSession, instituteKeyFor(user));
  const classDoc = await ensureClass(body.classId, instituteKeyFor(user));
  const entries = Array.isArray(body.entries) ? body.entries : [];
  if (!entries.length) throw new Error('Add at least one fee head to preview');
  const rows = [];
  const requestedHeadIds = entries.map((entry) => String(entry.feeHead || ''));
  if (new Set(requestedHeadIds).size !== requestedHeadIds.length) throw new Error('A fee head can appear only once in a class structure');
  for (const entry of entries) {
    const head = await FeeHead.findOne({ _id: validId(entry.feeHead, 'Fee head'), instituteKey: instituteKeyFor(user), isActive: true });
    if (!head) throw new Error('Active fee head not found');
    if (head.applicabilityRules?.classes?.length && !head.applicabilityRules.classes.some((id) => String(id) === String(classDoc._id))) throw new Error('Fee head is not applicable to the selected class');
    const amountPaise = assertPaise(Number(entry.amountPaise), 'amountPaise');
    const configuredDueDate = entry.dueDate || body.dueDate || null;
    if (configuredDueDate) {
      const dueDate = dateValue(configuredDueDate, 'Fee due date');
      if (dueDate < new Date(session.startDate) || dueDate > new Date(session.endDate)) throw new Error('Fee due date must fall within the academic session');
    }
    const frequency = entry.frequency || 'MONTHLY';
    const isOptional = Boolean(entry.isOptional ?? !head.isMandatory);
    const checkStructure = new FeeStructure({
      instituteKey: instituteKeyFor(user), academicSession: session._id, class: classDoc._id, feeHead: head._id,
      amountPaise, frequency, isOptional, installments: entry.installments || [],
      dueDate: entry.dueDate || null,
      effectiveFrom: dateValue(entry.effectiveFrom || body.effectiveFrom || session.startDate, 'Fee structure effective date'),
      version: 1,
    });
    await checkStructure.validate();
    rows.push({ feeHead: head._id, name: head.name, code: head.code, category: head.category, amountPaise, frequency, isOptional, installments: entry.installments || [], dueDate: entry.dueDate || null, notes: entry.notes || '' });
  }
  const totalsByFrequency = rows.reduce((totals, row) => {
    totals[row.frequency] = addPaise(totals[row.frequency] || 0, row.amountPaise);
    return totals;
  }, {});
  return {
    academicSession: session, class: classDoc, entries: rows, totalsByFrequency,
    totalMandatoryAmountPaise: addPaise(...rows.filter((r) => !r.isOptional).map((r) => r.amountPaise)),
    totalIncludingOptionalAmountPaise: addPaise(...rows.map((r) => r.amountPaise)),
  };
};
const createOrVersionStructures = async (body, user) => {
  const preview = await previewStructure(body, user);
  const instituteKey = instituteKeyFor(user);
  const effectiveFrom = dateValue(body.effectiveFrom || preview.academicSession.startDate, 'Effective from');
  if (effectiveFrom < new Date(preview.academicSession.startDate) || effectiveFrom > new Date(preview.academicSession.endDate)) throw new Error('Fee structure effective date must fall within the academic session');
  const created = [];
  for (const row of preview.entries) {
    const structureFilter = { academicSession: preview.academicSession._id, class: preview.class._id, feeHead: row.feeHead };
    const active = await FeeStructure.findOne({ ...structureFilter, isActive: true }).sort({ version: -1 });
    const latest = await FeeStructure.findOne(structureFilter).sort({ version: -1 });
    const version = (latest?.version || 0) + 1;
    const predecessor = active || latest;
    const structure = new FeeStructure({
      instituteKey, academicSession: preview.academicSession._id, class: preview.class._id, feeHead: row.feeHead,
      amountPaise: row.amountPaise, frequency: row.frequency, dueDate: row.dueDate || body.dueDate || null,
      installments: row.installments, effectiveFrom, effectiveUntil: null, version, isActive: true,
      isOptional: row.isOptional, supersedes: active?._id || latest?._id || null, notes: row.notes,
    });
    await structure.validate();
    if (predecessor) {
      predecessor.isActive = false;
      predecessor.effectiveUntil = new Date(effectiveFrom.getFullYear(), effectiveFrom.getMonth(), 0, 23, 59, 59, 999);
      await predecessor.save();
    }
    await structure.save();
    created.push(structure);
    await audit({ user, action: 'FEE_STRUCTURE_VERSION_CREATED', reason: 'New fee structure version created', previousValues: predecessor?.toObject?.() || null, updatedValues: structure.toObject() });
  }
  return { created, preview };
};

const createAssignment = async (payload, user) => {
  const instituteKey = instituteKeyFor(user);
  const student = await Student.findById(validId(payload.studentId, 'Student'));
  if (!student || student.status !== 'Active') throw new Error('Active student not found');
  ensureStudentOwnership(student, instituteKey);
  const session = await ensureSession(payload.academicSession, instituteKey);
  const classDoc = await ensureClass(payload.classId, instituteKey);
  ensureStudentClass(student, classDoc);
  const structure = await FeeStructure.findOne({ _id: validId(payload.feeStructure, 'Fee structure'), instituteKey, academicSession: session._id, class: classDoc._id, isActive: true }).populate('feeHead');
  if (!structure || !structure.feeHead?.isActive) throw new Error('Applicable active fee structure not found for this class and session');
  enforceFeeHeadApplicability(structure.feeHead, student, classDoc);
  const requestedEffectiveFrom = dateValue(payload.effectiveFrom || student.admissionDate || session.startDate, 'Assignment effective date');
  const effectiveFrom = new Date(Math.max(requestedEffectiveFrom.getTime(), new Date(session.startDate).getTime()));
  if (effectiveFrom > new Date(session.endDate)) throw new Error('Assignment effective date falls after the academic session');
  const assignmentFilter = { student: student._id, academicSession: session._id, feeHead: structure.feeHead._id };
  const existing = await StudentFeeAssignment.findOne({ ...assignmentFilter, status: 'ACTIVE' });
  const latestAssignment = await StudentFeeAssignment.findOne(assignmentFilter).sort({ version: -1 });
  if (existing && String(existing.class) === String(classDoc._id)) throw new Error('Student already has an active assignment for this fee head in this session');
  const discountPct = Number(payload.concession?.percentage ?? student.discountPercentage ?? 0);
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) throw new Error('Concession percentage must be between 0 and 100');
  if (payload.concession?.percentage > 0 && !String(payload.concession.reason || '').trim()) throw new Error('An approval reason is required for a new concession');
  const concession = discountPct > 0 ? {
    type: discountPct === 100 ? 'FULL' : 'PERCENTAGE', percentage: discountPct, amountPaise: 0,
    reason: String(payload.concession?.reason || 'Admission discount approved during fee assignment'), approvedBy: user._id, approvedAt: new Date(),
  } : { type: 'NONE', percentage: 0, amountPaise: 0 };
  const assignment = new StudentFeeAssignment({
    instituteKey, student: student._id, academicSession: session._id, class: classDoc._id,
    feeStructure: structure._id, feeHead: structure.feeHead._id, assignedAmountPaise: structure.amountPaise,
    concession, assignmentDate: new Date(), effectiveFrom,
    version: (latestAssignment?.version || 0) + 1, status: 'ACTIVE', supersedes: existing?._id || latestAssignment?._id || null, createdBy: user._id,
    snapshot: { studentName: student.fullName, admissionNumber: student.admissionNumber, className: classDoc.name, section: student.section || '', feeHeadName: structure.feeHead.name, feeStructureVersion: structure.version, sourceAmountPaise: structure.amountPaise },
  });
  await assignment.validate();
  if (existing) {
    existing.status = 'SUPERSEDED';
    existing.effectiveUntil = new Date(effectiveFrom.getFullYear(), effectiveFrom.getMonth(), 0, 23, 59, 59, 999);
    await existing.save();
  }
  await assignment.save();
  await audit({ user, action: 'STUDENT_FEE_ASSIGNED', reason: 'Student fee assignment created', updatedValues: assignment.toObject(), metadata: { sessionName: session.sessionName } });
  return assignment;
};
const bulkAssign = async (body, user) => {
  if (!Array.isArray(body.feeStructures) || !body.feeStructures.length) throw new Error('Select at least one active fee structure for bulk assignment');
  const classDoc = await ensureClass(body.classId, instituteKeyFor(user));
  const session = await ensureSession(body.academicSession, instituteKeyFor(user));
  const students = await Student.find({ status: 'Active', $or: [{ class: classDoc._id }, { class: { $exists: false }, className: classDoc.name }] }).select('_id');
  const results = [];
  for (const student of students) for (const feeStructure of (body.feeStructures || [])) {
    try {
      const assignment = await createAssignment({ studentId: student._id, academicSession: session._id, classId: classDoc._id, feeStructure, effectiveFrom: body.effectiveFrom }, user);
      results.push({ studentId: student._id, feeStructure, success: true, assignmentId: assignment._id });
    } catch (error) { results.push({ studentId: student._id, feeStructure, success: false, error: error.message }); }
  }
  return { classId: classDoc._id, academicSession: session._id, total: results.length, succeeded: results.filter((r) => r.success).length, failed: results.filter((r) => !r.success).length, results };
};

const listAssignments = async (user, query = {}) => {
  const filter = { instituteKey: instituteKeyFor(user) };
  if (query.studentId) filter.student = validId(query.studentId, 'Student');
  if (query.academicSession) filter.academicSession = validId(query.academicSession, 'Academic session');
  if (query.classId) filter.class = validId(query.classId, 'Class');
  if (query.status) filter.status = query.status;
  return StudentFeeAssignment.find(filter)
    .populate('student', 'fullName admissionNumber className')
    .populate('class', 'name')
    .populate('feeHead', 'name code category')
    .populate('feeStructure', 'amountPaise frequency version')
    .populate('academicSession', 'sessionName')
    .sort({ createdAt: -1 }).lean();
};
const getStudentAssignment = async (studentId, sessionId, user) => {
  const student = await Student.findById(validId(studentId, 'Student')).select('_id fullName admissionNumber instituteKey');
  if (!student) throw new Error('Student not found');
  ensureStudentOwnership(student, instituteKeyFor(user));
  const session = await ensureSession(sessionId, instituteKeyFor(user));
  return listAssignments(user, { studentId: student._id, academicSession: session._id });
};

const listTransportAssignments = async (user, query = {}) => {
  const filter = { instituteKey: instituteKeyFor(user) };
  if (query.studentId) filter.student = validId(query.studentId, 'Student');
  if (query.academicSession) filter.academicSession = validId(query.academicSession, 'Academic session');
  if (query.status) filter.status = query.status;
  return TransportFeeAssignment.find(filter)
    .populate('student', 'fullName admissionNumber className')
    .populate('class', 'name')
    .populate('feeHead', 'name code')
    .populate('academicSession', 'sessionName')
    .sort({ createdAt: -1 }).lean();
};

const saveTransportAssignment = async (body, user) => {
  if (!(await transactionCapable())) throw Object.assign(new Error('Transport assignment versioning requires MongoDB transactions; no sequential-write fallback is allowed'), { statusCode: 503 });
  const dbSession = await mongoose.startSession();
  try {
    let result;
    await dbSession.withTransaction(async () => {
      const student = await Student.findById(validId(body.studentId, 'Student')).session(dbSession);
      if (!student || student.status !== 'Active') throw new Error('Active student not found');
      ensureStudentOwnership(student, instituteKeyFor(user));
      const session = await ensureSession(body.academicSession, instituteKeyFor(user), dbSession);
      const classDoc = await ensureClass(body.classId, instituteKeyFor(user), dbSession);
      ensureStudentClass(student, classDoc);
      const feeHead = await FeeHead.findOne({ _id: validId(body.feeHead, 'Transport fee head'), instituteKey: instituteKeyFor(user), category: 'TRANSPORT', isActive: true }).session(dbSession);
      if (!feeHead) throw new Error('An active TRANSPORT fee head is required');
      enforceFeeHeadApplicability(feeHead, student, classDoc);
      const amountPaise = assertPaise(Number(body.amountPaise), 'amountPaise');
      if (body.isEnabled && amountPaise <= 0) throw new Error('Enabled transport facility requires a positive monthly amount');
      if (body.isEnabled && student.transportMode !== 'School Bus') throw new Error('Student is not eligible for transport: set the student transport mode to School Bus first');
      const requestedEffectiveFrom = dateValue(body.effectiveFrom || session.startDate, 'Transport effective date');
      const effectiveFrom = new Date(Math.max(requestedEffectiveFrom.getTime(), new Date(session.startDate).getTime()));
      if (effectiveFrom > new Date(session.endDate)) throw new Error('Transport effective date falls after the academic session');
      if (body.routeId || body.routeName) throw new Error('Route-wise transport is unavailable because this ERP has no route master yet');
      const reason = String(body.reason || '').trim();
      if (reason.length < 8) throw new Error('Transport amendment reason must contain at least 8 characters');
      const transportFilter = { student: student._id, academicSession: session._id };
      const previous = await TransportFeeAssignment.findOne({ ...transportFilter, status: 'ACTIVE' }).sort({ version: -1 }).session(dbSession);
      const latestTransport = await TransportFeeAssignment.findOne(transportFilter).sort({ version: -1 }).session(dbSession);
      if (previous && new Date(effectiveFrom) <= new Date(previous.effectiveFrom)) {
        throw new Error('Transport amendment effective date must be later than the active assignment start date');
      }
      const assignment = new TransportFeeAssignment({
        instituteKey: instituteKeyFor(user), student: student._id, academicSession: session._id, class: classDoc._id, feeHead: feeHead._id,
        isEnabled: Boolean(body.isEnabled), amountPaise, transportMode: student.transportMode || '',
        effectiveFrom, version: (latestTransport?.version || 0) + 1, status: 'ACTIVE',
        snapshot: { studentName: student.fullName, className: classDoc.name, routeName: '', routeId: null, amountPaise }, createdBy: user._id,
      });
      await assignment.validate();
      if (previous) {
        previous.status = 'SUPERSEDED';
        previous.effectiveUntil = new Date(effectiveFrom.getFullYear(), effectiveFrom.getMonth(), 0, 23, 59, 59, 999);
        await previous.save({ session: dbSession });
      }
      await assignment.save({ session: dbSession });
      await audit({
        user, action: 'TRANSPORT_FEE_AMENDED', reason,
        previousValues: previous?.toObject?.() || null, updatedValues: assignment.toObject(),
        metadata: { effectiveFrom, version: assignment.version }, session: dbSession,
      });
      result = assignment;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } catch (error) {
    if (error?.code === 11000) throw Object.assign(new Error('A concurrent transport assignment version was created; refresh and retry'), { statusCode: 409 });
    throw error;
  } finally {
    await dbSession.endSession();
  }
};

const monthKey = (date) => String(date.getFullYear()) + '-' + String(date.getMonth() + 1).padStart(2, '0');
const addMonths = (date, months) => new Date(date.getFullYear(), date.getMonth() + months, 1);
const endOfMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
const calendarDate = (value, endOfDay = false) => {
  const date = new Date(value);
  return new Date(
    date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),
    ...(endOfDay ? [23, 59, 59, 999] : [0, 0, 0, 0]),
  );
};
const dueDateFor = (periodStart, structure, session) => {
  const configuredDay = structure.dueDate ? new Date(structure.dueDate).getUTCDate() : Number(session.billingConfig?.dueDateDay || 10);
  return new Date(periodStart.getFullYear(), periodStart.getMonth(), Math.min(configuredDay, 28), 23, 59, 59, 999);
};
const makePeriods = (structure, session, effectiveFrom, admissionDate) => {
  const startTimestamp = Math.max(new Date(session.startDate).getTime(), new Date(effectiveFrom).getTime(), new Date(admissionDate || session.startDate).getTime());
  const start = calendarDate(startTimestamp);
  const end = calendarDate(session.endDate, true);
  if (start > end) return [];
  if (structure.frequency === 'CUSTOM' && structure.installments.length) return structure.installments.map((i) => {
    const dueDate = calendarDate(i.dueDate);
    return { key: 'INST-' + i.sequence, start: dueDate, periodEnd: dueDate, dueDate, amountPaise: i.amountPaise, label: i.name };
  }).filter((p) => p.dueDate >= start && p.dueDate <= end);
  if (['YEARLY', 'ONE_TIME'].includes(structure.frequency)) {
    const dueDate = structure.dueDate ? calendarDate(structure.dueDate) : start;
    return dueDate >= start && dueDate <= end ? [{ key: 'ONCE', start, periodEnd: dueDate, dueDate, amountPaise: structure.amountPaise, label: 'One-time', coverageMonths: ['SESSION'] }] : [];
  }
  const interval = ({ MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6 })[structure.frequency] || 1;
  const cycleStartMonth = Number(session.billingConfig?.cycleStartMonth || 4);
  let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const monthOffset = (cursor.getMonth() - (cycleStartMonth - 1) + 12) % 12;
  cursor = addMonths(cursor, -monthOffset);
  if (interval === 1) {
    while (endOfMonth(cursor) < start) cursor = addMonths(cursor, interval);
  } else {
    const firstEligibleMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor < firstEligibleMonth) cursor = addMonths(cursor, interval);
  }
  const periods = [];
  while (cursor <= end) {
    const periodEnd = endOfMonth(addMonths(cursor, interval - 1));
    if (periodEnd >= start) {
      const dueDate = new Date(Math.max(dueDateFor(cursor, structure, session).getTime(), start.getTime()));
      const suffix = interval === 1 ? monthKey(cursor) : monthKey(cursor) + '-' + monthKey(addMonths(cursor, interval - 1));
      const coverageMonths = Array.from({ length: interval }, (_, index) => monthKey(addMonths(cursor, index)));
      periods.push({ key: suffix, start: cursor, periodEnd, dueDate, amountPaise: structure.amountPaise, label: suffix, coverageMonths });
    }
    cursor = addMonths(cursor, interval);
  }
  return periods;
};
const buildStudentItems = async (student, session) => {
  const assignments = await StudentFeeAssignment.find({
    student: student._id, academicSession: session._id, status: { $in: ['ACTIVE', 'SUPERSEDED'] },
    effectiveFrom: { $lte: session.endDate },
    $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: session.startDate } }],
  }).populate('feeHead feeStructure').lean();
  const transportAssignments = await TransportFeeAssignment.find({
    student: student._id, academicSession: session._id, status: { $in: ['ACTIVE', 'SUPERSEDED'] },
    effectiveFrom: { $lte: session.endDate },
    $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: session.startDate } }],
  }).sort({ effectiveFrom: 1, version: 1 }).lean();
  for (const transport of transportAssignments.filter((item) => item.isEnabled)) {
    const transportHead = await FeeHead.findById(transport.feeHead).lean();
    if (transportHead) assignments.push({
      feeHead: transportHead,
      feeStructure: { _id: transport._id, amountPaise: transport.amountPaise, frequency: 'MONTHLY', dueDate: null, installments: [], effectiveFrom: transport.effectiveFrom, effectiveUntil: transport.effectiveUntil, version: transport.version },
      assignedAmountPaise: transport.amountPaise, effectiveFrom: transport.effectiveFrom,
      effectiveUntil: transport.effectiveUntil, concession: { percentage: 0 },
      _id: transport._id, snapshot: { transport: transport.snapshot },
    });
  }
  const items = [];
  for (const assignment of assignments) {
    if (!assignment.feeHead || !assignment.feeStructure) continue;
    const initial = assignment.feeStructure;
    const versions = assignment.snapshot?.transport
      ? [initial]
      : await FeeStructure.find({
          academicSession: session._id, class: assignment.class, feeHead: assignment.feeHead._id,
          effectiveFrom: { $lte: session.endDate },
          $or: [{ effectiveUntil: null }, { effectiveUntil: { $gte: session.startDate } }],
        }).sort({ effectiveFrom: 1, version: 1 }).lean();
    const applicableVersions = versions.length ? versions : [initial];
    for (const structure of applicableVersions) {
      const effectiveFrom = new Date(Math.max(
        new Date(assignment.effectiveFrom).getTime(),
        new Date(structure.effectiveFrom || assignment.effectiveFrom).getTime(),
      ));
      const periods = makePeriods(structure, session, effectiveFrom, student.admissionDate)
        .filter((period) => !structure.effectiveUntil || new Date(period.periodEnd || period.start) <= new Date(structure.effectiveUntil))
        .filter((period) => !assignment.effectiveUntil || new Date(period.periodEnd || period.start) <= new Date(assignment.effectiveUntil));
      for (const period of periods) {
        const amountPaise = assertPaise(Number(period.amountPaise), 'billing amount');
        const percentage = Number(assignment.concession?.percentage || 0);
        const discountPaise = Math.min(amountPaise, percentageOfPaise(amountPaise, percentage));
        const waivedAmountPaise = discountPaise === amountPaise && amountPaise > 0 ? amountPaise : 0;
        const effectiveDiscount = waivedAmountPaise ? 0 : discountPaise;
        const outstandingAmountPaise = amountPaise - effectiveDiscount - waivedAmountPaise;
        const dueDate = period.dueDate || dueDateFor(period.start, structure, session);
        items.push({
          itemKey: String(assignment.feeHead._id) + ':' + period.key, feeHead: assignment.feeHead._id,
          studentFeeAssignment: assignment.snapshot?.transport ? null : assignment._id,
          transportFeeAssignment: assignment.snapshot?.transport ? assignment._id : null,
          billingMonth: period.key, amountPaise,
          discountPaise: effectiveDiscount, waivedAmountPaise, paidAmountPaise: 0, outstandingAmountPaise, dueDate,
          billingStatus: waivedAmountPaise ? 'WAIVED' : (dueDate > new Date() ? 'UPCOMING' : 'UNPAID'),
          snapshot: { feeHeadName: assignment.feeHead.name, feeHeadCode: assignment.feeHead.code, structureId: structure._id, structureVersion: structure.version, frequency: structure.frequency, periodLabel: period.label, coverageMonths: period.coverageMonths || [period.key], concessionPercentage: percentage, sourceAmountPaise: amountPaise, transport: Boolean(assignment.snapshot?.transport) },
        });
      }
    }
  }
  return items;
};
const findLedgerForSession = async (studentId, session, dbSession = null) => {
  let identityQuery = FinancialLedgerIdentity.findOne({
    instituteKey: session.instituteKey, student: studentId, academicSession: session._id, ledgerVersion: 'V2_PAISE',
  });
  if (dbSession) identityQuery = identityQuery.session(dbSession);
  const identity = await identityQuery.lean();
  if (identity) {
    if (identity.ledgerModel !== 'FeeLedgerV2') throw new Error('V2 identity points to an invalid ledger model');
    let ledgerQuery = FeeLedgerV2.findOne({ _id: identity.ledgerDocumentId, ledgerIdentity: identity._id });
    if (dbSession) ledgerQuery = ledgerQuery.session(dbSession);
    const ledger = await ledgerQuery;
    if (!ledger) throw new Error('V2 ledger identity target is missing; billing is blocked');
    const classification = classifyFeeLedger(ledger);
    if (classification.version !== 'V2_PAISE') throw new Error('Registered V2 ledger is mixed/invalid (' + classification.reason + ')');
    return { ledger, identity };
  }
  const startYear = new Date(session.startDate).getFullYear();
  let legacyQuery = FeeLedger.find({ studentId, $or: [
    { academicSession: session._id },
    { academicYear: session.sessionName },
    { academicYear: new RegExp('^' + String(startYear) + '[-/]') },
  ] }).select('_id academicYear').lean();
  if (dbSession) legacyQuery = legacyQuery.session(dbSession);
  const possibleLegacy = await legacyQuery;
  if (possibleLegacy.length) {
    throw new Error('A legacy rupee ledger exists for this student/session. It remains unchanged; V2 billing requires an explicitly approved cutover and identity.');
  }
  return { ledger: null, identity: null };
};
const selectUnbilledItems = (candidates, existingItems = []) => {
  const occupied = new Map();
  for (const item of existingItems) {
    const headId = String(item.feeHead);
    if (!occupied.has(headId)) occupied.set(headId, new Set());
    const keys = item.snapshot?.coverageMonths || [item.billingMonth];
    for (const key of keys) occupied.get(headId).add(String(key));
  }
  const selected = [];
  for (const item of candidates) {
    const headId = String(item.feeHead);
    if (!occupied.has(headId)) occupied.set(headId, new Set());
    const keys = (item.snapshot?.coverageMonths || [item.billingMonth]).map(String);
    const used = occupied.get(headId);
    if (keys.some((key) => used.has(key))) continue;
    selected.push(item);
    for (const key of keys) used.add(key);
  }
  return selected;
};

const previewBilling = async (body, user) => {
  const session = await ensureSession(body.academicSession, instituteKeyFor(user));
  let students;
  if (body.studentId) {
    const student = await Student.findById(validId(body.studentId, 'Student'));
    if (!student || student.status !== 'Active') throw new Error('Active student not found');
    ensureStudentOwnership(student, instituteKeyFor(user));
    students = [student];
  } else {
    const filter = { status: 'Active' };
    if (body.classId) {
      const classDoc = await ensureClass(body.classId, instituteKeyFor(user));
      filter.$or = [{ class: classDoc._id }, { class: { $exists: false }, className: classDoc.name }];
    }
    students = await Student.find(filter);
  }
  const result = [];
  for (const student of students) {
    ensureStudentOwnership(student, instituteKeyFor(user));
    const items = await buildStudentItems(student, session);
    const { ledger } = await findLedgerForSession(student._id, session);
    const existingItems = ledger?.feeItems || [];
    const newItems = selectUnbilledItems(items, existingItems);
    result.push({ student: { _id: student._id, fullName: student.fullName, admissionNumber: student.admissionNumber, className: student.className }, existingItems: items.length - newItems.length, newItems, totalNewPaise: addPaise(...newItems.map((item) => item.outstandingAmountPaise)) });
  }
  return { academicSession: session.sessionName, students: result, totalStudents: result.length, totalNewPaise: addPaise(...result.map((r) => r.totalNewPaise)) };
};
const generateLedger = async (body, user) => {
  if (process.env.FEE_V2_FINANCIAL_WRITES_ENABLED !== 'true') throw new Error('V2 fee ledger generation is disabled by FEE_V2_FINANCIAL_WRITES_ENABLED');
  let transactionsAvailable = false;
  try { transactionsAvailable = await transactionCapable(); } catch (_) {}
  if (!transactionsAvailable) throw new Error('V2 fee ledger generation requires MongoDB replica-set or sharded-cluster transactions; no sequential-write fallback is allowed');
  const academicSession = await ensureSession(body.academicSession, instituteKeyFor(user));
  const dbSession = await mongoose.startSession();
  try {
    let response;
    await dbSession.withTransaction(async () => {
      let students;
      if (body.studentId) {
        const student = await Student.findById(validId(body.studentId, 'Student')).session(dbSession);
        if (!student || student.status !== 'Active') throw new Error('Active student not found');
        ensureStudentOwnership(student, instituteKeyFor(user));
        students = [student];
      } else {
        const filter = { status: 'Active' };
        if (body.classId) {
          const classDoc = await ensureClass(body.classId, instituteKeyFor(user));
          filter.$or = [{ class: classDoc._id }, { class: { $exists: false }, className: classDoc.name }];
        }
        students = await Student.find(filter).session(dbSession);
      }
      const results = [];
      for (const student of students) {
        ensureStudentOwnership(student, instituteKeyFor(user));
        const items = await buildStudentItems(student, academicSession);
        if (!items.length) { results.push({ studentId: student._id, created: 0, reason: 'No applicable fee assignments' }); continue; }
        const legacyTransaction = await FeeTransaction.findOne({
          student: student._id, academicYear: new RegExp('^' + new Date(academicSession.startDate).getFullYear() + '[-/]'),
          $or: [{ financialSchemaVersion: { $ne: 2 } }, { amountUnit: { $ne: 'PAISE' } }],
        }).select('_id').session(dbSession).lean();
        if (legacyTransaction) throw new Error('V2 billing blocked: legacy rupee transaction history exists for this student/session. No conversion or ledger overwrite was performed.');
        let { ledger, identity } = await findLedgerForSession(student._id, academicSession, dbSession);
        if (!ledger) {
          const created = await createV2LedgerInSession({
            instituteKey: instituteKeyFor(user), studentId: student._id, academicSessionId: academicSession._id,
            createdBy: user?._id || null, billingAuthority: 'NONE', session: dbSession,
          });
          ledger = created.ledger;
          identity = created.identity;
        }
        const pendingItems = selectUnbilledItems(items, ledger.feeItems || []);
        if (pendingItems.length) ledger.feeItems.push(...pendingItems);
        const totals = (ledger.feeItems || []).reduce((acc, item) => ({
          fee: acc.fee + item.amountPaise, paid: acc.paid + item.paidAmountPaise,
          discount: acc.discount + item.discountPaise, waived: acc.waived + item.waivedAmountPaise,
          outstanding: acc.outstanding + item.outstandingAmountPaise,
        }), { fee: 0, paid: 0, discount: 0, waived: 0, outstanding: 0 });
        for (const value of Object.values(totals)) if (!Number.isSafeInteger(value)) throw new Error('Ledger totals exceed safe integer paise range');
        ledger.totalFeePaise = totals.fee;
        ledger.totalPaidPaise = totals.paid;
        ledger.totalDiscountPaise = totals.discount;
        ledger.totalWaivedPaise = totals.waived;
        ledger.outstandingPaise = totals.outstanding;
        await ledger.save({ session: dbSession });
        results.push({ studentId: student._id, ledgerId: ledger._id, ledgerIdentityId: identity._id, ledgerVersion: 'V2_PAISE', created: pendingItems.length, existing: items.length - pendingItems.length });
      }
      await FeeAuditLog.create([{
        instituteKey: instituteKeyFor(user), user: user?._id || null, action: 'FEE_LEDGER_GENERATED', ledgerVersion: 'V2_PAISE',
        reason: 'Idempotent fee ledger generation completed',
        metadata: { academicSession: academicSession._id, results },
      }], { session: dbSession });
      response = { academicSession: academicSession.sessionName, totalStudents: results.length, totalItemsCreated: results.reduce((sum, row) => sum + (row.created || 0), 0), results };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return response;
  } finally {
    await dbSession.endSession();
  }
};
const withCurrentBillingStatuses = (ledger, now = new Date()) => {
  if (!ledger) return ledger;
  const value = ledger.toObject ? ledger.toObject() : { ...ledger };
  value.feeItems = (value.feeItems || []).map((item) => {
    const paid = Number(item.paidAmountPaise || 0);
    const waived = Number(item.waivedAmountPaise || 0);
    const outstanding = Number(item.outstandingAmountPaise || 0);
    let billingStatus;
    if (waived > 0 && outstanding === 0) billingStatus = 'WAIVED';
    else if (paid > 0 && outstanding === 0) billingStatus = 'PAID';
    else if (paid > 0) billingStatus = 'PARTIAL';
    else if (item.dueDate && new Date(item.dueDate) > now) billingStatus = 'UPCOMING';
    else billingStatus = 'UNPAID';
    return { ...item, billingStatus };
  });
  return value;
};

const getStudentLedger = async (studentId, sessionId, user) => {
  const student = await Student.findById(validId(studentId, 'Student'));
  if (!student) throw new Error('Student not found');
  ensureStudentOwnership(student, instituteKeyFor(user));
  const session = await ensureSession(sessionId, instituteKeyFor(user));
  const resolved = await findLedgerForSession(student._id, session);
  const ledger = resolved.ledger;
  if (ledger) {
    const classification = classifyFeeLedger(ledger);
    if (classification.version !== 'V2_PAISE') throw new Error('This ledger is ' + classification.version + ' (' + classification.reason + '). The V2 ledger view cannot interpret legacy rupee balances as paise.');
  }
  return ledger ? { ...withCurrentBillingStatuses(ledger), ledgerIdentity: resolved.identity?._id || null, ledgerVersion: 'V2_PAISE' } : null;
};
const getClassSummary = async (classId, sessionId, user) => {
  const session = await ensureSession(sessionId, instituteKeyFor(user));
  const classDoc = await ensureClass(classId, instituteKeyFor(user));
  const students = await Student.find({ status: 'Active', $or: [{ class: classDoc._id }, { className: classDoc.name }] }).select('_id fullName admissionNumber instituteKey');
  const rows = [];
  for (const student of students) {
    ensureStudentOwnership(student, instituteKeyFor(user));
    const resolved = await findLedgerForSession(student._id, session);
    const ledger = resolved.ledger;
    if (ledger) {
      const classification = classifyFeeLedger(ledger);
      if (classification.version !== 'V2_PAISE') throw new Error('Class summary blocked: one or more student ledgers are ' + classification.version + ' (' + classification.reason + '). Legacy rupee totals are not paise balances.');
    }
    rows.push({ student, ledgerId: ledger?._id || null, ledgerIdentityId: resolved.identity?._id || null, ledgerVersion: ledger ? 'V2_PAISE' : null, items: ledger?.feeItems?.length || 0, totalFeePaise: ledger?.totalFeePaise || 0, totalPaidPaise: ledger?.totalPaidPaise || 0, outstandingPaise: ledger?.outstandingPaise || 0 });
  }
  return { class: classDoc, academicSession: session, totalStudents: rows.length, totals: rows.reduce((a, r) => ({ feePaise: a.feePaise + r.totalFeePaise, paidPaise: a.paidPaise + r.totalPaidPaise, outstandingPaise: a.outstandingPaise + r.outstandingPaise }), { feePaise: 0, paidPaise: 0, outstandingPaise: 0 }), students: rows };
};

module.exports = {
  listSessions, createSession, updateSession, activateSession, closeSession,
  listFeeHeads, createFeeHead, updateFeeHead, listStructures, previewStructure,
  createOrVersionStructures, createAssignment, bulkAssign, saveTransportAssignment,
  previewBilling, generateLedger, getStudentLedger, getClassSummary,
  listAssignments, getStudentAssignment, listTransportAssignments, makePeriods, monthKey, selectUnbilledItems, withCurrentBillingStatuses,
};