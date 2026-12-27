const mongoose = require('mongoose');

const feeWaiverSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  academicYear: { type: String, required: true, trim: true, index: true },
  waiverType: { type: String, enum: ['FULL'], default: 'FULL', required: true },
  percentage: { type: Number, enum: [100], default: 100, required: true },
  feeHeads: [{ type: String, enum: ['tuition', 'transport', 'customFees'] }],
  originalFeeAmount: { type: Number, required: true, min: 0 },
  waivedAmount: { type: Number, required: true, min: 0 },
  payableAmount: { type: Number, required: true, min: 0 },
  effectiveFrom: { type: Date, required: true },
  effectiveUntil: { type: Date, default: null },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
  remarks: { type: String, trim: true, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

feeWaiverSchema.index({ studentId: 1, academicYear: 1, status: 1, effectiveFrom: 1, effectiveUntil: 1 });
feeWaiverSchema.index({ academicYear: 1, status: 1, percentage: 1 });

module.exports = mongoose.model('FeeWaiver', feeWaiverSchema);
