/**
 * JWT Token Generator
 *
 * Creates a signed HS256 JSON Web Token with issuer, audience, and
 * tokenVersion (tv) for server-side revocation on logout/password reset.
 */

const jwt = require('jsonwebtoken');

const JWT_ISSUER = 'lfes-erp';
const JWT_AUDIENCE = 'lfes-erp-web';

const getJwtExpiry = (role) => {
  if (role === 'student') {
    return process.env.STUDENT_JWT_EXPIRES_IN || '24h';
  }
  return process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRE || '7d';
};

const generateToken = (user) => {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
      tv: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    },
    process.env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: getJwtExpiry(user.role),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
};

module.exports = generateToken;
module.exports.JWT_ISSUER = JWT_ISSUER;
module.exports.JWT_AUDIENCE = JWT_AUDIENCE;
module.exports.getJwtExpiry = getJwtExpiry;
