/**
 * User Model
 *
 * Represents an authenticated user in the School ERP system.
 * Supports role-based access: admin, teacher.
 * Passwords are automatically hashed before saving using bcrypt (salt 12).
 * Includes tokenVersion for server-side JWT revocation and progressive lockout fields.
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MIN_PASSWORD_LENGTH, validatePassword } = require('../utils/passwordPolicy');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`],
      validate: {
        validator: (value) => validatePassword(value) === null,
        message: (props) => validatePassword(props.value) || 'Password does not meet security requirements',
      },
      select: false, // Never return password in queries by default
    },
    role: {
      type: String,
      enum: {
        values: ['admin', 'teacher'],
        message: 'Role must be either admin or teacher',
      },
      default: 'teacher',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    lastSeen: {
      type: Date,
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Pre-save hook: Hash password before saving (Mongoose 9+ async hook)
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toJSON = function () {
  const user = this.toObject();
  delete user.password;
  delete user.failedLoginAttempts;
  delete user.lockUntil;
  delete user.tokenVersion;
  return user;
};

module.exports = mongoose.model('User', userSchema);
