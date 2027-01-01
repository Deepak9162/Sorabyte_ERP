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
    const rawEmail = req.body?.email;
    const rawPassword = req.body?.password;

    if (typeof rawEmail !== 'string' || typeof rawPassword !== 'string' || !rawEmail.trim() || !rawPassword) {
      return errorResponse(res, 'Please provide a valid email and password', 400);
    }

    const email = rawEmail.trim().toLowerCase();
    const user = await User.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');

    if (!user) {
      logSecurityEvent({
        event: 'LOGIN_FAILED',
        outcome: 'FAILURE',
        req,
        actorEmail: email,
        details: { reason: 'user_not_found' },
      });
      return errorResponse(res, 'Invalid email or password', 401);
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

      return errorResponse(res, 'Invalid email or password', 401);
    }

    await User.findByIdAndUpdate(user._id, {
      isOnline: true,
      lastSeen: new Date(),
      failedLoginAttempts: 0,
      lockUntil: null,
    });

    const token = generateToken(user);

    let teacherPhoto = '';
    if (user.role === 'teacher') {
      const Teacher = require('../models/Teacher');
      const teacherDoc = await Teacher.findOne({ user: user._id }).select('photo').lean();
      teacherPhoto = teacherDoc?.photo || '';
    }

    logSecurityEvent({
      event: 'LOGIN_SUCCESS',
      outcome: 'SUCCESS',
      req,
      user,
    });

    return successResponse(res, {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        photo: teacherPhoto,
      },
      token,
    }, 'Login successful');
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    // Explicit logout revokes all tokens for this session server-side
    await User.findByIdAndUpdate(req.user._id, {
      isOnline: false,
      lastSeen: new Date(),
      $inc: { tokenVersion: 1 },
    });

    logSecurityEvent({
      event: 'LOGOUT',
      outcome: 'SUCCESS',
      req,
      user: req.user,
    });

    return successResponse(res, null, 'Logged out successfully');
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
    }

    return successResponse(res, userObj, 'User profile fetched');
  } catch (error) {
    next(error);
  }
};

module.exports = { register, login, logout, markOffline, heartbeat, getMe };
