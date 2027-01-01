/**
 * Authentication & Authorization Middleware
 *
 * protect   — Verifies HS256 JWT (issuer, audience, tokenVersion), attaches user to req.
 * authorize — Restricts access to specific roles and audit-logs denied attempts.
 * isAdmin   — Shortcut: only admins allowed.
 * isTeacher — Shortcut: only teachers allowed.
 */

const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { errorResponse } = require('../utils/apiResponse');
const { JWT_ISSUER, JWT_AUDIENCE } = require('../utils/generateToken');
const { logSecurityEvent } = require('../utils/securityAudit');

const protect = async (req, res, next) => {
  try {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      return errorResponse(res, 'Not authorized — no token provided', 401);
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    const user = await User.findById(decoded.id);

    if (!user) {
      return errorResponse(res, 'User belonging to this token no longer exists', 401);
    }

    if (!user.isActive) {
      logSecurityEvent({
        event: 'AUTH_INACTIVE_ACCOUNT_BLOCKED',
        outcome: 'DENIED',
        req,
        user,
      });
      return errorResponse(res, 'Account has been deactivated', 403);
    }

    // Server-side revocation check (invalidated on explicit logout / password reset / role change)
    const tokenVersion = typeof decoded.tv === 'number' ? decoded.tv : 0;
    const currentVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
    if (tokenVersion !== currentVersion) {
      return errorResponse(res, 'Session has been revoked — please log in again', 401);
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return errorResponse(res, 'Invalid token', 401);
    }
    if (error.name === 'TokenExpiredError') {
      return errorResponse(res, 'Token has expired — please log in again', 401);
    }
    next(error);
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return errorResponse(res, 'Not authorized', 401);
    }

    if (!roles.includes(req.user.role)) {
      logSecurityEvent({
        event: 'UNAUTHORIZED_ACCESS_DENIED',
        outcome: 'DENIED',
        req,
        user: req.user,
        details: { requiredRoles: roles },
      });
      return errorResponse(
        res,
        `Role '${req.user.role}' is not authorized to access this resource`,
        403
      );
    }

    next();
  };
};

const isAdmin = authorize('admin');
const isTeacher = authorize('teacher');
const isStudent = authorize('student');

module.exports = { protect, authorize, isAdmin, isTeacher, isStudent };
