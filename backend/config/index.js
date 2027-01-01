/**
 * Centralized Application Configuration
 *
 * Pulls from environment variables with safe defaults and startup checks.
 */

const config = {
  env: process.env.NODE_ENV || 'development',
  port: process.env.PORT || 5000,
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpire: process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRE || '7d',

  // API Documentation (disabled by default in production unless explicitly enabled)
  swagger: {
    enabled: process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true',
    endpoint: '/api-docs',
  },

  // Storage
  uploadPath: process.env.UPLOAD_PATH || 'uploads',
};

// Validate critical config
if (!config.mongoUri) {
  console.error('[CRITICAL] MONGO_URI is not defined in environment');
}

if (!config.jwtSecret) {
  console.error('[CRITICAL] JWT_SECRET is not defined in environment');
} else if (config.jwtSecret.trim().length < 32) {
  console.error('[CRITICAL] JWT_SECRET should be at least 32 characters long');
}

module.exports = config;
