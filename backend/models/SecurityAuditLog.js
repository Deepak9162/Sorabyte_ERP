/**
 * Security Audit Log Model (Append-Only)
 *
 * Records authentication, authorization, credential, and sensitive
 * administrative events without ever storing passwords, tokens,
 * database credentials, or full Aadhaar numbers.
 */

const mongoose = require('mongoose');

const securityAuditLogSchema = new mongoose.Schema(
  {
    event: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    outcome: {
      type: String,
      enum: ['SUCCESS', 'FAILURE', 'DENIED', 'INFO'],
      default: 'INFO',
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorRole: {
      type: String,
      default: 'anonymous',
      trim: true,
    },
    actorEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    resourceType: {
      type: String,
      default: '',
      trim: true,
    },
    resourceId: {
      type: String,
      default: '',
      trim: true,
    },
    method: {
      type: String,
      default: '',
      trim: true,
    },
    path: {
      type: String,
      default: '',
      trim: true,
    },
    ip: {
      type: String,
      default: '',
      trim: true,
    },
    userAgent: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

securityAuditLogSchema.index({ createdAt: -1 });
securityAuditLogSchema.index({ event: 1, createdAt: -1 });

// Prevent accidental mutation/deletion through standard Mongoose document hooks
securityAuditLogSchema.pre('findOneAndUpdate', function () {
  throw new Error('Security audit logs are append-only and cannot be modified.');
});
securityAuditLogSchema.pre('updateOne', function () {
  throw new Error('Security audit logs are append-only and cannot be modified.');
});

module.exports = mongoose.model('SecurityAuditLog', securityAuditLogSchema);
