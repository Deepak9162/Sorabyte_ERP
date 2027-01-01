/**
 * User Model
 *
 * Represents an authenticated user in the School ERP system.
 * Supports role-based access: admin, teacher, student.
 * Passwords are automatically hashed before saving using bcrypt (salt 12).
 * Students authenticate using immutable loginId (copied 1:1 from Student.studentId).
 * Includes tokenVersion for server-side JWT revocation and progressive lockout fields.
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { validatePassword, validateStudentPassword } = require('../utils/passwordPolicy');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    loginId: {
      type: String,
      trim: true,
      uppercase: true,
      immutable: true,
      default: undefined,
    },
    email: {
      type: String,
      required: [
        function () {
          return this.role !== 'student';
        },
        'Email is required',
      ],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
      default: undefined,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      validate: {
        validator: function (value) {
          return this.role === 'student'
            ? validateStudentPassword(value) === null
            : validatePassword(value) === null;
        },
        message: function (props) {
          return (
            (this.role === 'student'
              ? validateStudentPassword(props.value)
              : validatePassword(props.value)) || 'Password does not meet security requirements'
          );
        },
      },
      select: false, // Never return password in queries by default
    },
    role: {
      type: String,
      enum: {
        values: ['admin', 'teacher', 'student'],
        message: 'Role must be admin, teacher, or student',
      },
      default: 'teacher',
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      immutable: true,
      default: undefined,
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

// Ensure email uniqueness only for non-empty string emails (students may have no email)
userSchema.index(
  { email: 1 },
  {
    unique: true,
    sparse: true,
    name: 'email_1',
  }
);

// Unique immutable Student Login ID (exact copy of Student.studentId)
userSchema.index(
  { loginId: 1 },
  {
    unique: true,
    sparse: true,
    name: 'unique_user_login_id',
  }
);

// Strict 1:1 link: at most ONE User account per Student document
userSchema.index(
  { student: 1 },
  {
    unique: true,
    partialFilterExpression: { student: { $type: 'objectId' } },
    name: 'unique_user_per_student',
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
