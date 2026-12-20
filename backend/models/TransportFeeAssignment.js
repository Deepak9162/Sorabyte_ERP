const mongoose = require('mongoose');
const { assertPaise } = require('../utils/money');

const transportFeeAssignmentSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true, immutable: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true, immutable: true },
  class: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true, immutable: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true, immutable: true },
  isEnabled: { type: Boolean, required: true, default: false, immutable: true },
  amountPaise: { type: Number, required: true, min: 0, immutable: true, validate: { validator: Number.isSafeInteger, message: 'Transport amount must be safe integer paise' } },
  transportMode: { type: String, trim: true, default: '', immutable: true },
  effectiveFrom: { type: Date, required: true, immutable: true },
  effectiveUntil: { type: Date, default: null },
  version: { type: Number, min: 1, required: true, default: 1, immutable: true },
  status: { type: String, enum: ['ACTIVE', 'SUPERSEDED', 'CANCELLED'], default: 'ACTIVE', index: true },
  snapshot: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

transportFeeAssignmentSchema.pre('validate', function () {
  try { assertPaise(this.amountPaise, 'amountPaise'); } catch (error) { this.invalidate('amountPaise', error.message); }
  if (this.effectiveUntil && this.effectiveUntil < this.effectiveFrom) this.invalidate('effectiveUntil', 'Transport effective end must not precede start');
});
transportFeeAssignmentSchema.index({ student: 1, academicSession: 1, version: 1 }, { unique: true, name: 'uq_transport_assignment_version' });
transportFeeAssignmentSchema.index({ student: 1, academicSession: 1 }, { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'uq_active_transport_assignment' });

module.exports = mongoose.models.TransportFeeAssignment || mongoose.model('TransportFeeAssignment', transportFeeAssignmentSchema);
