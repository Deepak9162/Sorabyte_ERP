const mongoose = require('mongoose');
const { assertPaise } = require('../utils/money');

const installmentSchema = new mongoose.Schema({
  name: { type: String, trim: true, required: true },
  amountPaise: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: 'Installment amount must be safe integer paise' } },
  dueDate: { type: Date, required: true },
  sequence: { type: Number, min: 1, required: true },
}, { _id: true });

const feeStructureSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true, immutable: true },
  class: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true, index: true, immutable: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true, index: true, immutable: true },
  amountPaise: { type: Number, required: true, min: 0, immutable: true, validate: { validator: Number.isSafeInteger, message: 'Fee amount must be safe integer paise' } },
  frequency: { type: String, enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'ONE_TIME', 'CUSTOM'], required: true, default: 'MONTHLY', immutable: true },
  dueDate: { type: Date, default: null, immutable: true },
  installments: { type: [installmentSchema], default: [], immutable: true },
  effectiveFrom: { type: Date, required: true, immutable: true },
  effectiveUntil: { type: Date, default: null },
  version: { type: Number, min: 1, required: true, default: 1, immutable: true },
  isActive: { type: Boolean, default: true, index: true },
  isOptional: { type: Boolean, default: false, immutable: true },
  supersedes: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeStructure', default: null },
  notes: { type: String, trim: true, default: '' },
}, { timestamps: true });

feeStructureSchema.pre('validate', function () {
  try { assertPaise(this.amountPaise, 'amountPaise'); } catch (error) { this.invalidate('amountPaise', error.message); }
  if (this.effectiveUntil && this.effectiveUntil < this.effectiveFrom) this.invalidate('effectiveUntil', 'Effective end must not precede effective start');
  if (this.frequency === 'CUSTOM' && !this.installments.length) this.invalidate('installments', 'CUSTOM fee structures require at least one installment');
  if (this.frequency !== 'CUSTOM' && this.installments.length) this.invalidate('installments', 'Installments are supported only for CUSTOM fee structures');
  const sequences = this.installments.map((item) => item.sequence);
  if (sequences.some((sequence) => !Number.isInteger(sequence) || sequence < 1)) {
    this.invalidate('installments', 'Installment sequence numbers must be positive integers');
  }
  if (new Set(sequences).size !== sequences.length) this.invalidate('installments', 'Installment sequence numbers must be unique');
  const installmentTotal = this.installments.reduce((sum, item) => sum + (Number(item.amountPaise) || 0), 0);
  if (!Number.isSafeInteger(installmentTotal)) this.invalidate('installments', 'Installment total exceeds safe integer paise range');
  if (this.installments.length && installmentTotal !== this.amountPaise) this.invalidate('installments', 'Installment amounts must add up exactly to the fee structure amount');
});

feeStructureSchema.index(
  { academicSession: 1, class: 1, feeHead: 1, version: 1 },
  { unique: true, name: 'uq_fee_structure_version' }
);
feeStructureSchema.index(
  { academicSession: 1, class: 1, feeHead: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'uq_active_fee_structure_per_head_class_session' }
);
feeStructureSchema.index({ academicSession: 1, class: 1, isActive: 1 });

module.exports = mongoose.models.FeeStructure || mongoose.model('FeeStructure', feeStructureSchema);
