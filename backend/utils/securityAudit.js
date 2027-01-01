/**
 * Security Audit Logger Helper
 *
 * Writes non-blocking structured security events to SecurityAuditLog and Winston.
 * Strictly strips sensitive keys (passwords, tokens, secrets, Aadhaar).
 */

const SecurityAuditLog = require('../models/SecurityAuditLog');
const logger = require('./logger');
const { redactVerificationUrl } = require('./identityToken');

const REDACTED_KEYS = /password|token|secret|authorization|cookie|aadhar|aadhaar|cvv|otp/i;

const sanitizeDetails = (input) => {
  if (!input || typeof input !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (REDACTED_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeDetails(v);
    } else {
      out[k] = v;
    }
  }
  return out;
};

const logSecurityEvent = async ({
  event,
  outcome = 'INFO',
  req = null,
  user = null,
  actorEmail = '',
  resourceType = '',
  resourceId = '',
  details = {},
}) => {
  try {
    const actor = user || req?.user || null;
    const rawPath = req?.originalUrl || req?.path || '';
    const safePath = redactVerificationUrl(String(rawPath).split('?')[0]).slice(0, 240);
    const entry = {
      event: String(event || 'UNKNOWN_EVENT').slice(0, 80),
      outcome,
      user: actor?._id || actor?.id || null,
      actorRole: actor?.role || 'anonymous',
      actorEmail: String(actor?.email || actorEmail || '').toLowerCase().slice(0, 120),
      resourceType: String(resourceType || '').slice(0, 60),
      resourceId: resourceId ? String(resourceId).slice(0, 80) : '',
      method: req?.method || '',
      path: safePath,
      ip: String(req?.ip || '').slice(0, 64),
      userAgent: String(req?.get?.('user-agent') || '').slice(0, 300),
      details: sanitizeDetails(details),
    };

    logger.info(
      `[SECURITY_AUDIT] event=${entry.event} outcome=${entry.outcome} role=${entry.actorRole} path=${entry.path} ip=${entry.ip}`
    );

    await SecurityAuditLog.create(entry);
  } catch (err) {
    // Never break user workflows if audit persistence encounters a transient error
    logger.error(`[SECURITY_AUDIT_WRITE_FAILED] ${err.message}`);
  }
};

module.exports = { logSecurityEvent, sanitizeDetails };
