/**
 * Student Account Provisioning & Lifecycle Service
 *
 * Single source of truth:
 * - Reuses existing `Student.studentId` directly as immutable `User.loginId`
 *   (only generates a new `STU-YYYY-XXXX` via atomic Counter for legacy records missing `studentId`).
 * - Enforces strict 1:1 bidirectional linkage (`User.student` <-> `Student.user`).
 * - Uses MongoDB transactions when available, with duplicate-key (11000) protection
 *   and compensating rollback fallback for standalone MongoDB instances.
 * - Generates short CSPRNG student passwords (5 alphanumeric + 1 special char; never logged).
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { extractYearMonth } = require('../utils/dateUtils');

// Accepts existing Student.studentId values (e.g., STU-2026-0001, DEMO-STU-0001, LFES-01)
const STUDENT_ID_REGEX = /^[A-Z0-9][A-Z0-9/_-]{1,39}$/;

const normalizeLoginId = (value) => String(value || '').trim().toUpperCase();

/**
 * Generates a concise, easy-to-share random Student password using CSPRNG (`crypto.randomInt`):
 * 5 unambiguous alphanumeric chars (at least 1 uppercase, 1 lowercase, 1 digit) + 1 special char = 6 chars total.
 * Admin & Teacher accounts remain strictly on the 12+ char policy in `passwordPolicy.js`.
 */
const generateSecurePassword = () => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const specials = '@#$%&*!';
  const alphaNum = upper + lower + digits;

  const pick = (charset) => charset[crypto.randomInt(0, charset.length)];
  const chars = [
    pick(upper),
    pick(lower),
    pick(digits),
    pick(alphaNum),
    pick(alphaNum),
    pick(specials),
  ];

  // CSPRNG Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
};

const makeHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const isTransactionUnsupportedError = (err) => {
  const msg = String(err?.message || '');
  return (
    err?.code === 20 ||
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('sessions are not supported')
  );
};

/**
 * Find a student by Student ID, Admission Number, OR Mongo `_id`.
 */
const resolveStudentDoc = async (identifier, session = null) => {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  const upper = normalizeLoginId(raw);

  let query = Student.findOne({ studentId: upper });
  if (session) query = query.session(session);
  let student = await query.lean();

  if (!student) {
    let byAdm = Student.findOne({ admissionNumber: upper });
    if (session) byAdm = byAdm.session(session);
    student = await byAdm.lean();
  }

  if (!student && mongoose.isValidObjectId(raw)) {
    let byId = Student.findById(raw);
    if (session) byId = byId.session(session);
    student = await byId.lean();
  }
  return student;
};

/**
 * Provision a single existing student record into a student login account.
 * Returns { student, user, initialPassword } — caller returns initialPassword ONCE.
 */
const provisionStudentAccount = async (studentIdentifier) => {
  const temporaryPassword = generateSecurePassword();

  const executeProvision = async (session = null) => {
    const student = await resolveStudentDoc(studentIdentifier, session);
    if (!student) {
      throw makeHttpError('Student record not found', 404);
    }
    if (student.status !== 'Active') {
      throw makeHttpError(
        `Cannot provision account for student with status '${student.status}'. Student must be Active.`,
        409
      );
    }

    // Refuse duplicate account creation cleanly
    if (student.user) {
      throw makeHttpError('A login account already exists for this student', 409);
    }

    const existingUserQuery = User.findOne({ student: student._id }).select('_id loginId');
    if (session) existingUserQuery.session(session);
    const existingByStudent = await existingUserQuery.lean();
    if (existingByStudent) {
      throw makeHttpError('A login account already exists for this student', 409);
    }

    // Reuse existing Student.studentId directly as loginId (never overwrite existing IDs).
    // Only generate a STU-YYYY-XXXX ID for legacy records genuinely missing studentId.
    let loginId = normalizeLoginId(student.studentId);
    const updateStudentFields = {};
    if (!loginId) {
      const counterOpts = { new: true, upsert: true };
      if (session) counterOpts.session = session;
      const counter = await Counter.findOneAndUpdate(
        { name: 'studentId' },
        { $inc: { seq: 1 } },
        counterOpts
      );
      const ym = extractYearMonth(new Date());
      const year = ym ? ym.year : new Date().getFullYear();
      loginId = `STU-${year}-${String(counter.seq).padStart(4, '0')}`;
      updateStudentFields.studentId = loginId;
    }

    if (!STUDENT_ID_REGEX.test(loginId)) {
      throw makeHttpError(`Student ID '${loginId}' is not a valid login ID format`, 400);
    }

    const existingByLoginQuery = User.findOne({ loginId }).select('_id');
    if (session) existingByLoginQuery.session(session);
    const existingByLogin = await existingByLoginQuery.lean();
    if (existingByLogin) {
      throw makeHttpError(`Login ID '${loginId}' is already provisioned to another account`, 409);
    }

    // Create User document with hashed password (bcrypt salt 12 via User pre-save hook)
    const userDoc = new User({
      name: student.fullName,
      loginId,
      role: 'student',
      student: student._id,
      password: temporaryPassword,
      isActive: true,
      tokenVersion: 0,
      failedLoginAttempts: 0,
      lockUntil: null,
    });

    await userDoc.save(session ? { session } : undefined);

    // Atomically link Student.user only if still unset (guards concurrent provisioning even without replica set)
    const linkOpts = { new: true };
    if (session) linkOpts.session = session;
    const linkedStudent = await Student.findOneAndUpdate(
      {
        _id: student._id,
        $or: [{ user: { $exists: false } }, { user: null }],
      },
      { $set: { user: userDoc._id, ...updateStudentFields } },
      linkOpts
    ).lean();

    if (!linkedStudent) {
      // Compensating rollback when running without transactions
      if (!session) {
        await User.deleteOne({ _id: userDoc._id }).catch(() => {});
      }
      throw makeHttpError('A login account already exists for this student', 409);
    }

    return {
      student: linkedStudent,
      user: userDoc.toJSON(),
      initialPassword: temporaryPassword,
    };
  };

  let session;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await executeProvision(session);
    });
    return result;
  } catch (err) {
    if (err?.code === 11000) {
      throw makeHttpError('A login account already exists for this student or Student ID', 409);
    }
    if (isTransactionUnsupportedError(err)) {
      try {
        return await executeProvision(null);
      } catch (fallbackErr) {
        if (fallbackErr?.code === 11000) {
          throw makeHttpError('A login account already exists for this student or Student ID', 409);
        }
        throw fallbackErr;
      }
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
};

/**
 * Admin-only password reset for a student login account.
 * Generates a fresh CSPRNG password, hashes via User hook, revokes ALL active JWTs
 * by incrementing tokenVersion, and clears lockout counters.
 */
const resetStudentPassword = async (studentIdentifier) => {
  const student = await resolveStudentDoc(studentIdentifier);
  if (!student) {
    throw makeHttpError('Student record not found', 404);
  }
  if (!student.user) {
    throw makeHttpError('Student does not have a provisioned login account yet', 404);
  }

  const user = await User.findOne({ _id: student.user, role: 'student' });
  if (!user) {
    throw makeHttpError('Linked student login account not found', 404);
  }

  const newPassword = generateSecurePassword();
  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (typeof user.tokenVersion === 'number' ? user.tokenVersion : 0) + 1;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  return {
    student,
    user: user.toJSON(),
    newPassword,
  };
};

/**
 * Admin-only enable/disable for a student login account.
 * Disabling revokes ALL existing JWTs immediately while preserving academic history.
 */
const setStudentAccountStatus = async (studentIdentifier, isActive) => {
  if (typeof isActive !== 'boolean') {
    throw makeHttpError('isActive must be a boolean', 400);
  }

  const student = await resolveStudentDoc(studentIdentifier);
  if (!student) {
    throw makeHttpError('Student record not found', 404);
  }
  if (!student.user) {
    throw makeHttpError('Student does not have a provisioned login account yet', 404);
  }

  if (isActive && student.status !== 'Active') {
    throw makeHttpError(
      `Cannot enable login account while student status is '${student.status}'`,
      409
    );
  }

  const update = isActive
    ? { $set: { isActive: true, failedLoginAttempts: 0, lockUntil: null } }
    : { $set: { isActive: false, isOnline: false }, $inc: { tokenVersion: 1 } };

  const user = await User.findOneAndUpdate(
    { _id: student.user, role: 'student' },
    update,
    { new: true }
  );

  if (!user) {
    throw makeHttpError('Linked student login account not found', 404);
  }

  return {
    student,
    user: user.toJSON(),
  };
};

/**
 * Admin paginated registry listing student records with their account provisioning status.
 * NEVER exposes password hashes or sensitive tokens.
 */
const listStudentAccounts = async ({ page = 1, limit = 100, classId, status, accountStatus: filterAcctStatus, search } = {}) => {
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
  const skip = (safePage - 1) * safeLimit;

  const filter = {};
  if (classId && mongoose.isValidObjectId(String(classId))) {
    filter.class = classId;
  }
  if (status && ['Active', 'Inactive', 'Suspended', 'Alumni'].includes(String(status))) {
    filter.status = String(status);
  }
  if (search && String(search).trim()) {
    const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ fullName: regex }, { studentId: regex }, { admissionNumber: regex }];
  }

  const [total, students] = await Promise.all([
    Student.countDocuments(filter),
    Student.find(filter)
      .select('studentId fullName admissionNumber className section rollNumber session status user')
      .populate('user', 'loginId role isActive isOnline lastSeen passwordChangedAt lockUntil')
      .sort({ className: 1, rollNumber: 1, fullName: 1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
  ]);

  const now = Date.now();
  let provisionedCount = 0;
  let activeCount = 0;
  let disabledCount = 0;
  let notProvisionedCount = 0;

  const allRows = students.map((s) => {
    const u = s.user || null;
    let accountStatus = 'not_provisioned';
    if (u) {
      provisionedCount += 1;
      if (!u.isActive) {
        accountStatus = 'disabled';
        disabledCount += 1;
      } else if (u.lockUntil && new Date(u.lockUntil).getTime() > now) {
        accountStatus = 'locked';
        activeCount += 1;
      } else {
        accountStatus = 'active';
        activeCount += 1;
      }
    } else {
      notProvisionedCount += 1;
    }
    return {
      _id: s._id,
      studentId: s.studentId || '',
      fullName: s.fullName,
      admissionNumber: s.admissionNumber,
      className: s.className,
      section: s.section,
      rollNumber: s.rollNumber,
      session: s.session,
      studentStatus: s.status,
      hasAccount: Boolean(u),
      loginId: u?.loginId || null,
      accountStatus,
      isOnline: Boolean(u?.isOnline),
      lastSeen: u?.lastSeen || null,
      passwordChangedAt: u?.passwordChangedAt || null,
    };
  });

  const rows =
    filterAcctStatus && ['active', 'disabled', 'locked', 'not_provisioned'].includes(String(filterAcctStatus))
      ? allRows.filter((r) => r.accountStatus === String(filterAcctStatus))
      : allRows;

  return {
    accounts: rows,
    summary: {
      total,
      provisioned: provisionedCount,
      active: activeCount,
      disabled: disabledCount,
      notProvisioned: notProvisionedCount,
    },
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      pages: Math.ceil(total / safeLimit),
    },
  };
};

/**
 * Class-wise bulk provisioning for all unprovisioned Active students in a class.
 * Returns generated credentials ONCE for Admin to copy/print.
 */
const bulkProvisionClassStudents = async (classId) => {
  if (!classId || !mongoose.isValidObjectId(String(classId))) {
    throw makeHttpError('Valid classId is required', 400);
  }

  const students = await Student.find({
    class: classId,
    status: 'Active',
    $or: [{ user: { $exists: false } }, { user: null }],
  })
    .select('_id studentId fullName className section rollNumber')
    .sort({ rollNumber: 1, fullName: 1 })
    .lean();

  const provisioned = [];
  const skipped = [];

  for (const s of students) {
    try {
      const res = await provisionStudentAccount(s._id);
      provisioned.push({
        _id: res.student._id,
        studentId: res.student.studentId,
        fullName: res.student.fullName,
        className: res.student.className,
        section: res.student.section,
        rollNumber: res.student.rollNumber,
        loginId: res.user.loginId,
        password: res.initialPassword,
      });
    } catch (err) {
      skipped.push({
        _id: s._id,
        studentId: s.studentId,
        fullName: s.fullName,
        reason: err.message,
      });
    }
  }

  return { provisioned, skipped };
};

/**
 * Class-wise bulk password reset for all provisioned Active students in a class.
 * Immediately revokes all old sessions and returns fresh passwords ONCE.
 */
const bulkResetClassPasswords = async (classId) => {
  if (!classId || !mongoose.isValidObjectId(String(classId))) {
    throw makeHttpError('Valid classId is required', 400);
  }

  const students = await Student.find({
    class: classId,
    status: 'Active',
    user: { $type: 'objectId' },
  })
    .select('_id studentId fullName className section rollNumber user')
    .sort({ rollNumber: 1, fullName: 1 })
    .lean();

  const reset = [];
  const skipped = [];

  for (const s of students) {
    try {
      const res = await resetStudentPassword(s._id);
      reset.push({
        _id: res.student._id,
        studentId: res.student.studentId,
        fullName: res.student.fullName,
        className: res.student.className,
        section: res.student.section,
        rollNumber: res.student.rollNumber,
        loginId: res.user.loginId,
        password: res.newPassword,
      });
    } catch (err) {
      skipped.push({
        _id: s._id,
        studentId: s.studentId,
        fullName: s.fullName,
        reason: err.message,
      });
    }
  }

  return { reset, skipped };
};

module.exports = {
  STUDENT_ID_REGEX,
  normalizeLoginId,
  generateSecurePassword,
  provisionStudentAccount,
  resetStudentPassword,
  setStudentAccountStatus,
  listStudentAccounts,
  bulkProvisionClassStudents,
  bulkResetClassPasswords,
};
