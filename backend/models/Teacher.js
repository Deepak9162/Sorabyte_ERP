/**
 * Teacher Model
 * 
 * Represents a teacher in the School ERP system.
 */

const mongoose = require('mongoose');
const Counter = require('./Counter');

const teacherSchema = new mongoose.Schema(
  {
    employeeId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    firstName: {
      type: String,
      required: [true, 'First name is required'],
      trim: true,
      maxlength: [50, 'First name cannot exceed 50 characters'],
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Teacher must be linked to a User account'],
      index: true,
    },
    lastName: {

      type: String,
      required: [true, 'Last name is required'],
      trim: true,
      maxlength: [50, 'Last name cannot exceed 50 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
      match: [/^\d{10}$/, 'Phone number must be 10 digits'],
    },
    subject: {
      type: String,
      required: [true, 'Subject is required'],
      trim: true,
    },
    qualification: {
      type: String,
      trim: true,
    },
    bloodGroup: {
      type: String,
      trim: true,
      enum: {
        values: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'],
        message: '{VALUE} is not a valid blood group',
      },
      default: '',
    },
    joiningDate: {
      type: Date,
      default: Date.now,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    assignedClasses: [
      {
        type: String,
        trim: true,
      },
    ],
    photo: {
      type: String,
      trim: true,
      default: '',
    },
    photoPublicId: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Static atomic employee ID generator shared by pre-save hook, bulk insert, and backfill script
teacherSchema.statics.generateEmployeeId = async function (referenceDate = new Date()) {
  const { extractYearMonth } = require('../utils/dateUtils');
  const ym = extractYearMonth(referenceDate);
  const year = ym ? ym.year : new Date().getFullYear();

  const counter = await Counter.findOneAndUpdate(
    { name: 'employeeId' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );

  const sequence = String(counter.seq).padStart(3, '0');
  return `EMP-${year}-${sequence}`;
};

// Auto-generate employeeId for every newly created teacher lacking one
teacherSchema.pre('save', async function () {
  if (!this.employeeId) {
    this.employeeId = await this.constructor.generateEmployeeId(this.joiningDate || new Date());
  }
});

// Virtual for full name
teacherSchema.virtual('fullName').get(function () {
  return `${this.firstName} ${this.lastName}`;
});

// Ensure virtuals are included in JSON output
teacherSchema.set('toJSON', { virtuals: true });
teacherSchema.set('toObject', { virtuals: true });

module.exports = mongoose.model('Teacher', teacherSchema);
