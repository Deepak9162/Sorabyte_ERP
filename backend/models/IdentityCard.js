/**
 * IdentityCard Model
 *
 * Stores metadata and hashed QR verification tokens for Teacher and Student ID cards.
 * Raw verification tokens are NEVER persisted in this collection.
 */

const mongoose = require('mongoose');

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

const SUBJECT_MODEL_MAP = Object.freeze({
  teacher: 'Teacher',
  student: 'Student',
});

const identityCardSchema = new mongoose.Schema(
  {
    subjectType: {
      type: String,
      required: [true, 'Subject type is required'],
      enum: {
        values: ['teacher', 'student'],
        message: 'Subject type must be either teacher or student',
      },
      lowercase: true,
      trim: true,
      index: true,
    },
    subjectModel: {
      type: String,
      required: true,
      enum: {
        values: ['Teacher', 'Student'],
        message: 'Subject model must be either Teacher or Student',
      },
      default: function () {
        return SUBJECT_MODEL_MAP[this.subjectType];
      },
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Subject ID is required'],
      refPath: 'subjectModel',
      index: true,
    },
    cardNumber: {
      type: String,
      required: [true, 'Card number is required'],
      trim: true,
      maxlength: [64, 'Card number cannot exceed 64 characters'],
    },
    tokenHash: {
      type: String,
      required: [true, 'Token hash is required'],
      unique: true,
      select: false,
      trim: true,
      lowercase: true,
      match: [SHA256_HEX_REGEX, 'tokenHash must be a valid 64-character lowercase hex HMAC-SHA256 digest'],
    },
    // AES-256-GCM encrypted token for authorized QR recall/printing ONLY.
    // Never returned by default queries, toJSON, toObject, or public APIs.
    tokenEncrypted: {
      type: String,
      select: false,
      default: '',
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 1,
      min: [1, 'tokenVersion must be at least 1'],
    },
    status: {
      type: String,
      required: [true, 'Card status is required'],
      enum: {
        values: ['active', 'revoked', 'expired', 'replaced'],
        message: 'Status must be one of: active, revoked, expired, replaced',
      },
      default: 'active',
      index: true,
    },
    issuedAt: {
      type: Date,
      required: [true, 'issuedAt timestamp is required'],
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
      validate: {
        validator: function (value) {
          if (!value || !this.issuedAt) return true;
          return value.getTime() > this.issuedAt.getTime();
        },
        message: 'expiresAt must be later than issuedAt',
      },
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    revokeReason: {
      type: String,
      trim: true,
      maxlength: [240, 'Revoke reason cannot exceed 240 characters'],
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Keep subjectModel synchronized with subjectType before validation
identityCardSchema.pre('validate', function () {
  if (this.subjectType && SUBJECT_MODEL_MAP[this.subjectType]) {
    this.subjectModel = SUBJECT_MODEL_MAP[this.subjectType];
  }
});

// Strip tokenHash & tokenEncrypted from default JSON/object serialization to minimize exposure
identityCardSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.tokenHash;
    delete ret.tokenEncrypted;
    return ret;
  },
});

identityCardSchema.set('toObject', {
  transform: (_doc, ret) => {
    delete ret.tokenHash;
    delete ret.tokenEncrypted;
    return ret;
  },
});

// Compound indexes for efficient admin & verification lookups
identityCardSchema.index({ subjectType: 1, subjectId: 1, status: 1 });
identityCardSchema.index({ subjectType: 1, cardNumber: 1 });
identityCardSchema.index({ status: 1, expiresAt: 1 });

// Partial unique index: at most ONE active card per (subjectType, subjectId)
identityCardSchema.index(
  { subjectType: 1, subjectId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
    name: 'unique_active_card_per_subject',
  }
);

module.exports = mongoose.model('IdentityCard', identityCardSchema);
