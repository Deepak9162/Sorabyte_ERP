/**
 * Auth Controller
 *
 * Handles login, logout (with server-side tokenVersion revocation),
 * presence tracking, and progressive per-account brute-force lockout.
 */

const User = require('../models/User');
const generateToken = require('../utils/generateToken');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { logSecurityEvent } = require('../utils/securityAudit');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

const register = async (req, res) => {
  return errorResponse(
    res,
    'Public registration is disabled. Contact your school administrator for an account.',
    403
  );
};

const login = async (req, res, next) => {
  try {
    const rawLoginId = req.body?.loginId;
    const rawEmail = req.body?.email;
    const rawIdentifier = req.body?.identifier;
    const rawPassword = req.body?.password;

    const identifierInput =
      typeof rawLoginId === 'string' && rawLoginId.trim()
        ? rawLoginId.trim()
        : typeof rawEmail === 'string' && rawEmail.trim()
          ? rawEmail.trim()
          : typeof rawIdentifier === 'string' && rawIdentifier.trim()
            ? rawIdentifier.trim()
            : '';

    if (!identifierInput || typeof rawPassword !== 'string' || !rawPassword) {
      return errorResponse(res, 'Please provide valid login credentials', 400);
    }

    const isEmailInput = identifierInput.includes('@');
    const lookupQuery = isEmailInput
      ? { email: identifierInput.toLowerCase() }
      : { loginId: identifierInput.toUpperCase() };

    const user = await User.findOne(lookupQuery).select('+password +failedLoginAttempts +lockUntil');

    if (!user) {
      logSecurityEvent({
        event: 'LOGIN_FAILED',
        outcome: 'FAILURE',
        req,
        actorEmail: isEmailInput ? identifierInput.toLowerCase() : '',
        details: { reason: 'user_not_found', method: isEmailInput ? 'email' : 'loginId' },
      });
      return errorResponse(res, 'Invalid login credentials', 401);
    }

    if (!user.isActive) {
      logSecurityEvent({
        event: 'LOGIN_DISABLED_ACCOUNT',
        outcome: 'DENIED',
        req,
        user,
      });
      return errorResponse(res, 'Account has been deactivated. Contact admin.', 403);
    }

    // For student accounts, ensure linked Student record is still Active
    let studentDoc = null;
    if (user.role === 'student') {
      const Student = require('../models/Student');
      studentDoc = await Student.findOne({ user: user._id })
        .select('admissionNumber studentId fullName className section rollNumber session status studentPhoto photoUrl')
        .lean();
      if (!studentDoc || studentDoc.status !== 'Active') {
        logSecurityEvent({
          event: 'LOGIN_DISABLED_ACCOUNT',
          outcome: 'DENIED',
          req,
          user,
          details: { reason: 'student_inactive_or_unlinked' },
        });
        return errorResponse(res, 'Account has been deactivated. Contact admin.', 403);
      }
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const waitMins = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
      logSecurityEvent({
        event: 'LOGIN_BLOCKED_LOCKED',
        outcome: 'DENIED',
        req,
        user,
        details: { waitMinutes: waitMins },
      });
      return errorResponse(
        res,
        `Account temporarily locked due to multiple failed attempts. Try again in ${waitMins} minute(s).`,
        429
      );
    }

    const isMatch = await user.comparePassword(rawPassword);

    if (!isMatch) {
      const attempts = (user.failedLoginAttempts || 0) + 1;
      const update = { failedLoginAttempts: attempts };
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        update.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        update.failedLoginAttempts = 0;
      }
      await User.findByIdAndUpdate(user._id, update);

      logSecurityEvent({
        event: update.lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
        outcome: 'FAILURE',
        req,
        user,
        details: { reason: 'invalid_password', attempt: attempts },
      });

      return errorResponse(res, 'Invalid login credentials', 401);
    }

    await User.findByIdAndUpdate(user._id, {
      isOnline: true,
      lastSeen: new Date(),
      failedLoginAttempts: 0,
      lockUntil: null,
    });

    const token = generateToken(user);

    let photo = '';
    if (user.role === 'teacher') {
      const Teacher = require('../models/Teacher');
      const teacherDoc = await Teacher.findOne({ user: user._id }).select('photo').lean();
      photo = teacherDoc?.photo || '';
    } else if (user.role === 'student' && studentDoc) {
      photo = studentDoc.studentPhoto || studentDoc.photoUrl || '';
    }

    logSecurityEvent({
      event: 'LOGIN_SUCCESS',
      outcome: 'SUCCESS',
      req,
      user,
    });

    const responseUser = {
      id: user._id,
      name: user.name,
      email: user.email || undefined,
      loginId: user.loginId || undefined,
      role: user.role,
      photo,
    };

    if (user.role === 'student' && studentDoc) {
      responseUser.admissionNumber = studentDoc.admissionNumber;
      responseUser.studentId = studentDoc.studentId;
      responseUser.className = studentDoc.className;
      responseUser.section = studentDoc.section;
      responseUser.rollNumber = studentDoc.rollNumber;
      responseUser.session = studentDoc.session;
    }

    return successResponse(res, {
      user: responseUser,
      token,
    }, 'Login successful');
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    // Single-device logout by default so other logged-in laptops/phones stay active.
    // Pass { allDevices: true } to explicitly revoke ALL sessions across every device.
    // (Password resets, disables, and role changes still increment tokenVersion everywhere.)
    const logoutAll = req.body?.allDevices === true;
    const update = {
      isOnline: false,
      lastSeen: new Date(),
    };
    if (logoutAll) {
      update.$inc = { tokenVersion: 1 };
    }
    await User.findByIdAndUpdate(req.user._id, update);

    logSecurityEvent({
      event: logoutAll ? 'LOGOUT_ALL_DEVICES' : 'LOGOUT',
      outcome: 'SUCCESS',
      req,
      user: req.user,
    });

    return successResponse(
      res,
      null,
      logoutAll ? 'Logged out from all devices successfully' : 'Logged out successfully'
    );
  } catch (error) {
    next(error);
  }
};

const markOffline = async (req, res, next) => {
  try {
    // Presence-only update on tab hide/close; does NOT revoke tokenVersion
    await User.findByIdAndUpdate(req.user._id, {
      isOnline: false,
      lastSeen: new Date(),
    });
    return successResponse(res, null, 'Presence updated');
  } catch (error) {
    next(error);
  }
};

const heartbeat = async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user._id, {
      isOnline: true,
      lastSeen: new Date(),
    });

    return successResponse(res, null, 'Heartbeat received');
  } catch (error) {
    next(error);
  }
};

const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return errorResponse(res, 'User not found', 404);
    }

    const userObj = user.toObject ? user.toObject() : { ...user };
    if (userObj.role === 'teacher') {
      const Teacher = require('../models/Teacher');
      const teacherDoc = await Teacher.findOne({ user: user._id }).select('photo').lean();
      userObj.photo = teacherDoc?.photo || '';
    } else if (userObj.role === 'student') {
      const Student = require('../models/Student');
      const studentDoc = await Student.findOne({ user: user._id })
        .select('admissionNumber studentId fullName className section rollNumber session status studentPhoto photoUrl')
        .lean();
      if (studentDoc) {
        userObj.admissionNumber = studentDoc.admissionNumber;
        userObj.studentId = studentDoc.studentId;
        userObj.className = studentDoc.className;
        userObj.section = studentDoc.section;
        userObj.rollNumber = studentDoc.rollNumber;
        userObj.session = studentDoc.session;
        userObj.photo = studentDoc.studentPhoto || studentDoc.photoUrl || '';
      }
    }

    return successResponse(res, userObj, 'User profile fetched');
  } catch (error) {
    next(error);
  }
};

module.exports = { register, login, logout, markOffline, heartbeat, getMe };
