/**
 * Centralized Authorization Policy & Data Sanitization Helpers
 *
 * Single source of truth for server-side RBAC, teacher class scoping,
 * student ownership verification, and teacher-facing PII redaction.
 *
 * Security invariants:
 * - Never trust classId/studentId/role supplied by the client.
 * - Always derive teacher class assignments strictly from backend DB relations
 *   (Class.teacher, ClassSubject.teacher, Teacher.assignedClasses).
 * - Teachers receive read-only student data with Aadhaar and fee details stripped.
 */

const mongoose = require('mongoose');
const Teacher = require('../models/Teacher');
const Class = require('../models/Class');
const ClassSubject = require('../models/ClassSubject');
const Student = require('../models/Student');
const Exam = require('../models/Exam');
const { errorResponse } = require('../utils/apiResponse');

const FEE_FIELDS = new Set([
  'discountPercentage',
  'transportFee',
  'feeSummary',
  'feeWaiverDetails',
  'feeLedger',
  'totalFee',
  'totalPaid',
  'pendingAmount',
  'monthlyFees',
]);

const AADHAAR_KEYS = new Set([
  'aadhar',
  'aadhaar',
  'fatherAadhar',
  'motherAadhar',
  'aadharCard',
  'guardianAadhar',
]);

const isValidObjectId = (val) =>
  typeof val === 'string'
    ? /^[0-9a-fA-F]{24}$/.test(val)
    : mongoose.isValidObjectId(val);

/**
 * Derive a teacher's authorized classes strictly from MongoDB.
 * Returns empty arrays/sets if no active Teacher profile is linked to userId.
 */
const getTeacherScope = async (userId) => {
  const empty = {
    teacher: null,
    assignedClassIds: [],
    assignedClassIdSet: new Set(),
    assignedClassObjectIds: [],
    assignedClassNames: [],
  };

  if (!userId || !isValidObjectId(userId)) return empty;

  const teacher = await Teacher.findOne({ user: userId, isActive: { $ne: false } }).lean();
  if (!teacher) return empty;

  const [primaryClasses, subjectMappings] = await Promise.all([
    Class.find({
      $or: [{ teacher: teacher._id }, { teacher: teacher.user }],
      isActive: { $ne: false },
    })
      .select('_id name section')
      .lean(),
    ClassSubject.find({ teacher: teacher._id })
      .populate('class', '_id name section isActive')
      .select('class subject')
      .lean(),
  ]);

  let namedClasses = [];
  if (Array.isArray(teacher.assignedClasses) && teacher.assignedClasses.length > 0) {
    namedClasses = await Class.find({
      name: { $in: teacher.assignedClasses },
      isActive: { $ne: false },
    })
      .select('_id name section')
      .lean();
  }

  const classMap = new Map();
  const addClass = (cls) => {
    if (!cls || !cls._id) return;
    if (cls.isActive === false) return;
    classMap.set(String(cls._id), cls);
  };

  primaryClasses.forEach(addClass);
  subjectMappings.forEach((m) => addClass(m.class));
  namedClasses.forEach(addClass);

  const classes = Array.from(classMap.values());
  const assignedClassIds = classes.map((c) => String(c._id));
  const assignedClassIdSet = new Set(assignedClassIds);
  const assignedClassObjectIds = classes.map((c) => c._id);
  const assignedClassNames = Array.from(new Set(classes.map((c) => c.name).filter(Boolean)));

  return {
    teacher,
    assignedClassIds,
    assignedClassIdSet,
    assignedClassObjectIds,
    assignedClassNames,
  };
};

/**
 * Verify whether a teacher (by User ID) is assigned to the given Class ID.
 */
const isTeacherAssignedToClass = async (userId, classId) => {
  if (!classId || !isValidObjectId(String(classId))) return false;
  const scope = await getTeacherScope(userId);
  return scope.assignedClassIdSet.has(String(classId));
};

/**
 * Resolve a Student document by custom studentId (e.g., STU-2026-0001) or Mongo _id.
 */
const findStudentByIdentifier = async (identifier) => {
  if (!identifier || typeof identifier !== 'string') return null;
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  let student = await Student.findOne({ studentId: trimmed }).lean();
  if (!student && isValidObjectId(trimmed)) {
    student = await Student.findById(trimmed).lean();
  }
  return student;
};

/**
 * Check if a student document belongs to one of the teacher's assigned classes.
 */
const doesStudentBelongToScope = (studentDoc, scope) => {
  if (!studentDoc || !scope || !scope.teacher) return false;
  const studentClassId = studentDoc.class ? String(studentDoc.class._id || studentDoc.class) : '';
  if (studentClassId && scope.assignedClassIdSet.has(studentClassId)) {
    return true;
  }
  return false;
};

/**
 * Strip Aadhaar numbers and fee details from a student object returned to a Teacher.
 */
const sanitizeStudentForTeacher = (studentInput) => {
  if (!studentInput) return studentInput;
  const obj = typeof studentInput.toObject === 'function' ? studentInput.toObject() : { ...studentInput };

  for (const key of Object.keys(obj)) {
    if (FEE_FIELDS.has(key) || AADHAAR_KEYS.has(key)) {
      delete obj[key];
    }
  }

  if (obj.customFields && typeof obj.customFields === 'object') {
    const cleanCustom = { ...obj.customFields };
    for (const key of Object.keys(cleanCustom)) {
      if (FEE_FIELDS.has(key) || AADHAAR_KEYS.has(key)) {
        delete cleanCustom[key];
      }
    }
    obj.customFields = cleanCustom;
  }

  return obj;
};

/**
 * Sanitize a structured student profile payload (from getStudentProfile) for a Teacher.
 */
const sanitizeStudentProfileForTeacher = (profile) => {
  if (!profile) return profile;
  const personalDetails = { ...(profile.personalDetails || {}) };
  for (const key of Object.keys(personalDetails)) {
    if (FEE_FIELDS.has(key) || AADHAAR_KEYS.has(key)) {
      delete personalDetails[key];
    }
  }
  if (personalDetails.customFields && typeof personalDetails.customFields === 'object') {
    const cleanCustom = { ...personalDetails.customFields };
    for (const key of Object.keys(cleanCustom)) {
      if (FEE_FIELDS.has(key) || AADHAAR_KEYS.has(key)) {
        delete cleanCustom[key];
      }
    }
    personalDetails.customFields = cleanCustom;
  }

  return {
    _id: profile._id,
    personalDetails,
    academicDetails: profile.academicDetails,
    contactDetails: profile.contactDetails,
  };
};

/**
 * Express middleware: ensure Admin OR Teacher assigned to the requested Class.
 */
const requireClassReadAccess = (field = 'classId', source = 'params') => {
  return async (req, res, next) => {
    try {
      if (!req.user) return errorResponse(res, 'Not authorized', 401);
      if (req.user.role === 'admin') return next();
      if (req.user.role !== 'teacher') {
        return errorResponse(res, 'You are not authorized to access this resource', 403);
      }

      const rawId = req[source]?.[field];
      if (!rawId || !isValidObjectId(String(rawId))) {
        return errorResponse(res, 'Valid class ID is required', 400);
      }

      const allowed = await isTeacherAssignedToClass(req.user._id, rawId);
      if (!allowed) {
        return errorResponse(res, 'You are not authorized to access records for this class', 403);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Express middleware: ensure Admin OR Teacher assigned to the requested Student's class.
 */
const requireStudentReadAccess = (paramName = 'studentId') => {
  return async (req, res, next) => {
    try {
      if (!req.user) return errorResponse(res, 'Not authorized', 401);

      const identifier = req.params[paramName] || req.params.id || req.params.studentId;
      if (!identifier) {
        return errorResponse(res, 'Student identifier is required', 400);
      }

      if (req.user.role === 'admin') {
        return next();
      }

      if (req.user.role !== 'teacher') {
        return errorResponse(res, 'You are not authorized to access this student record', 403);
      }

      const student = await findStudentByIdentifier(String(identifier));
      if (!student) {
        return errorResponse(res, 'Student not found', 404);
      }

      const scope = await getTeacherScope(req.user._id);
      if (!doesStudentBelongToScope(student, scope)) {
        return errorResponse(res, 'You are not authorized to access this student record', 403);
      }

      req.authorizedStudent = student;
      req.teacherScope = scope;
      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Express middleware: ensure Admin OR Teacher assigned to the Exam's class.
 * For MONTHLY exams, verifies the teacher teaches the exam's configured subject(s).
 */
const requireExamReadAccess = (examParam = 'id') => {
  return async (req, res, next) => {
    try {
      if (!req.user) return errorResponse(res, 'Not authorized', 401);
      if (req.user.role === 'admin') return next();
      if (req.user.role !== 'teacher') {
        return errorResponse(res, 'You are not authorized to access this exam', 403);
      }

      const examId = req.params[examParam] || req.params.examId || req.params.id;
      if (!examId || !isValidObjectId(String(examId))) {
        return errorResponse(res, 'Valid exam ID is required', 400);
      }

      const exam = await Exam.findById(examId).select('examType class subjectsConfig.subject').lean();
      if (!exam) {
        return errorResponse(res, 'Exam not found', 404);
      }

      const scope = await getTeacherScope(req.user._id);
      if (!scope.teacher || !scope.assignedClassIdSet.has(String(exam.class))) {
        return errorResponse(res, 'You are not authorized to access this exam', 403);
      }

      if (exam.examType === 'MONTHLY') {
        const subjectIds = (exam.subjectsConfig || []).map((item) => String(item.subject));
        const hasSubjectMapping =
          subjectIds.length > 0 &&
          (await ClassSubject.exists({
            class: exam.class,
            subject: { $in: subjectIds },
            teacher: scope.teacher._id,
          }));
        if (!hasSubjectMapping) {
          return errorResponse(res, 'You are not authorized to access this monthly exam', 403);
        }
      }

      req.teacherScope = scope;
      req.authorizedExam = exam;
      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Express middleware: ensure Admin OR Teacher assigned to BOTH the requested student AND exam.
 */
const requireStudentAndExamReadAccess = (studentParam = 'studentId', examParam = 'examId') => {
  return async (req, res, next) => {
    try {
      if (!req.user) return errorResponse(res, 'Not authorized', 401);
      if (req.user.role === 'admin') return next();
      if (req.user.role !== 'teacher') {
        return errorResponse(res, 'You are not authorized to access this record', 403);
      }

      const studentIdentifier = req.params[studentParam];
      const examId = req.params[examParam];

      if (!studentIdentifier || !examId || !isValidObjectId(String(examId))) {
        return errorResponse(res, 'Valid student and exam identifiers are required', 400);
      }

      const [student, exam, scope] = await Promise.all([
        findStudentByIdentifier(String(studentIdentifier)),
        Exam.findById(examId).select('examType class subjectsConfig.subject').lean(),
        getTeacherScope(req.user._id),
      ]);

      if (!student) return errorResponse(res, 'Student not found', 404);
      if (!exam) return errorResponse(res, 'Exam not found', 404);

      if (!doesStudentBelongToScope(student, scope) || !scope.assignedClassIdSet.has(String(exam.class))) {
        return errorResponse(res, 'You are not authorized to access this student result', 403);
      }

      req.authorizedStudent = student;
      req.authorizedExam = exam;
      req.teacherScope = scope;
      next();
    } catch (error) {
      next(error);
    }
  };
};

const maskAadhaar = (val) => {
  const digits = String(val || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return 'XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
};

/**
 * Sanitize a Student document for self-service read-only Student Portal APIs.
 * - Masks Aadhaar number to last 4 digits.
 * - Strips fee details, WhatsApp consent audit history, and internal refs.
 */
const sanitizeStudentForSelf = (studentInput) => {
  if (!studentInput) return null;
  const obj = typeof studentInput.toObject === 'function' ? studentInput.toObject() : { ...studentInput };

  for (const key of Object.keys(obj)) {
    if (FEE_FIELDS.has(key)) {
      delete obj[key];
    }
  }

  delete obj.whatsappConsentHistory;
  delete obj.whatsappConsentSource;
  delete obj.whatsappConsentUpdatedBy;
  delete obj.whatsappConsent;
  delete obj.whatsappConsentAt;
  delete obj.customFields;
  delete obj.__v;

  if (obj.aadhar) {
    obj.aadhar = maskAadhaar(obj.aadhar);
  }
  for (const key of ['aadhaar', 'fatherAadhar', 'motherAadhar', 'aadharCard', 'guardianAadhar']) {
    if (obj[key]) obj[key] = maskAadhaar(obj[key]);
  }

  return obj;
};

/**
 * Express middleware: strictly resolves the authenticated Student's own record
 * from req.user._id (NEVER trusts studentId, userId, or classId from client).
 */
const requireStudentSelf = async (req, res, next) => {
  try {
    if (!req.user) {
      return errorResponse(res, 'Not authorized', 401);
    }
    if (req.user.role !== 'student') {
      return errorResponse(res, 'Student access only', 403);
    }

    const student = await Student.findOne({ user: req.user._id })
      .populate('class', '_id name section teacher isActive')
      .lean();

    if (!student) {
      return errorResponse(res, 'Student profile linked to this account was not found', 403);
    }

    if (student.status !== 'Active') {
      return errorResponse(res, 'Student account is inactive. Contact administration.', 403);
    }

    // Extra defense-in-depth: ensure User.loginId matches Student.admissionNumber (or legacy studentId)
    const expectedAdm = String(student.admissionNumber || '').trim().toUpperCase();
    const expectedLegacy = String(student.studentId || '').trim().toUpperCase();
    const actualLogin = String(req.user.loginId || '').trim().toUpperCase();
    if (actualLogin && actualLogin !== expectedAdm && actualLogin !== expectedLegacy) {
      return errorResponse(res, 'Account identity mismatch. Contact administration.', 403);
    }

    req.studentProfile = student;
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = {
  isValidObjectId,
  getTeacherScope,
  isTeacherAssignedToClass,
  findStudentByIdentifier,
  doesStudentBelongToScope,
  sanitizeStudentForTeacher,
  sanitizeStudentProfileForTeacher,
  maskAadhaar,
  sanitizeStudentForSelf,
  requireStudentSelf,
  requireClassReadAccess,
  requireStudentReadAccess,
  requireExamReadAccess,
  requireStudentAndExamReadAccess,
};
