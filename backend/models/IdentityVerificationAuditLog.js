/**
 * IdentityVerificationAuditLog Model
 *
 * Security audit log for identity card lifecycle actions and public verification attempts.
 * Never stores raw QR tokens, passwords, or private student/staff personal data.
 */

const mongoose = require('mongoose');

const AUDIT_EVENTS = Object.freeze([
  'card_issued',
  'card_regenerated',
  'card_revoked',
  'card_expired',
  'verify_success',
  'verify_invalid',
  'verify_revoked',
  'verify_expired',
]);

// Retain audit records for 365 days automatically via MongoDB TTL index
const DEFAULT_RETENTION_SECONDS = 365 * 24 * 60 * 60;

const identityVerificationAuditLogSchema = new mongoose.Schema(
  {
    eventType: {
      type: String,
      required: [true, 'eventType is required'],
      enum: {
        values: AUDIT_EVENTS,
        message: 'Invalid identity verification audit event type',
      },
      index: true,
    },
    identityCard: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IdentityCard',
      default: null,
      index: true,
    },
    subjectType: {
      type: String,
      enum: {
        values: ['teacher', 'student', 'unknown'],
        message: 'subjectType must be teacher, student, or unknown',
      },
      default: 'unknown',
      index: true,
    },
    actorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    // Non-reversible short prefix of the HMAC digest only (never a raw token)
    tokenHashPrefix: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^[a-f0-9]{0,16}$/, 'tokenHashPrefix must contain at most 16 hex characters'],
      default: '',
    },
    // Privacy-preserving HMAC hash of client IP (avoid storing raw client IPs if not required)
    ipHash: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^[a-f0-9]{0,64}$/, 'ipHash must be hex encoded'],
      default: '',
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: [256, 'userAgent cannot exceed 256 characters'],
      default: '',
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [240, 'reason cannot exceed 240 characters'],
      default: '',
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    versionKey: false,
  }
);

// Query & retention indexes
identityVerificationAuditLogSchema.index({ identityCard: 1, createdAt: -1 });
identityVerificationAuditLogSchema.index({ eventType: 1, createdAt: -1 });
identityVerificationAuditLogSchema.index({ subjectType: 1, createdAt: -1 });
identityVerificationAuditLogSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: DEFAULT_RETENTION_SECONDS,
    name: 'audit_log_ttl_365d',
  }
);

const IdentityVerificationAuditLog = mongoose.model(
  'IdentityVerificationAuditLog',
  identityVerificationAuditLogSchema
);

module.exports = IdentityVerificationAuditLog;
module.exports.AUDIT_EVENTS = AUDIT_EVENTS;
module.exports.DEFAULT_RETENTION_SECONDS = DEFAULT_RETENTION_SECONDS;
