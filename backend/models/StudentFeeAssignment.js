const mongoose = require('mongoose');
const { assertPaise } = require('../utils/money');

const concessionSchema = new mongoose.Schema({
  type: { type: String, enum: ['NONE', 'FIXED', 'PERCENTAGE', 'FULL'], default: 'NONE' },
  amountPaise: { type: Number, default: 0, min: 0, validate: { validator: Number.isSafeInteger, message: 'Concession amount must be safe integer paise' } },
  percentage: { type: Number, min: 0, max: 100, default: 0 },
  reason: { type: String, trim: true, default: '' },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
}, { _id: false });

const studentFeeAssignmentSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true, immutable: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true, immutable: true },
  class: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true, immutable: true },
  feeStructure: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeStructure', required: true, immutable: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true, immutable: true },
  assignedAmountPaise: { type: Number, required: true, min: 0, immutable: true, validate: { validator: Number.isSafeInteger, message: 'Assigned amount must be safe integer paise' } },
  concession: { type: concessionSchema, default: () => ({}), immutable: true },
  transportSnapshot: {
    mode: { type: String, trim: true, default: '' },
    routeId: { type: mongoose.Schema.Types.ObjectId, default: null },
    routeName: { type: String, trim: true, default: '' },
    amountPaise: { type: Number, default: 0, min: 0, validate: { validator: Number.isSafeInteger, message: 'Transport amount must be safe integer paise' } },
  },
  assignmentDate: { type: Date, required: true, default: Date.now },
  effectiveFrom: { type: Date, required: true, default: Date.now, immutable: true },
  effectiveUntil: { type: Date, default: null },
  version: { type: Number, min: 1, required: true, default: 1, immutable: true },
  status: { type: String, enum: ['ACTIVE', 'SUPERSEDED', 'CANCELLED'], default: 'ACTIVE', index: true },
  snapshot: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  supersedes: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentFeeAssignment', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

studentFeeAssignmentSchema.pre('validate', function () {
  try { assertPaise(this.assignedAmountPaise, 'assignedAmountPaise'); } catch (error) { this.invalidate('assignedAmountPaise', error.message); }
  if (this.effectiveUntil && this.effectiveUntil < this.effectiveFrom) this.invalidate('effectiveUntil', 'Assignment end must not precede start');
  if (this.concession?.type === 'FULL' && this.concession.percentage !== 100) this.invalidate('concession.percentage', 'FULL concession requires 100 percent');
});

studentFeeAssignmentSchema.index(
  { student: 1, academicSession: 1, feeHead: 1, version: 1 },
  { unique: true, name: 'uq_student_fee_assignment_version' }
);
studentFeeAssignmentSchema.index(
  { student: 1, academicSession: 1, feeHead: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'uq_active_student_fee_assignment' }
);
studentFeeAssignmentSchema.index({ student: 1, academicSession: 1, status: 1 });
studentFeeAssignmentSchema.index({ feeStructure: 1, student: 1 });

module.exports = mongoose.models.StudentFeeAssignment || mongoose.model('StudentFeeAssignment', studentFeeAssignmentSchema);
