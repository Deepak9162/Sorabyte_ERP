const mongoose = require('mongoose');

const academicSessionSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  sessionName: { type: String, trim: true, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  isActive: { type: Boolean, default: false, index: true },
  status: { type: String, enum: ['PLANNED', 'ACTIVE', 'COMPLETED', 'ARCHIVED'], default: 'PLANNED', required: true },
  feeCollectionEnabled: { type: Boolean, default: false },
  billingConfig: {
    cycleStartMonth: { type: Number, min: 1, max: 12, default: 4 },
    cycleMonths: { type: Number, min: 1, max: 12, default: 12 },
    dueDateDay: { type: Number, min: 1, max: 28, default: null },
    allowMidSessionAdmission: { type: Boolean, default: true },
  },
  concessionApprovalPolicy: {
    disallowSelfApproval: { type: Boolean, default: true },
    allowedApproverRoles: { type: [String], default: ['admin'] },
  },
}, { timestamps: true });

academicSessionSchema.pre('validate', function () {
  if (this.startDate && this.endDate && this.endDate <= this.startDate) {
    this.invalidate('endDate', 'Academic session end date must be after start date');
  }
  if (this.isActive && this.status !== 'ACTIVE') {
    this.invalidate('status', 'An active session must have ACTIVE status');
  }
  if (!this.isActive && this.status === 'ACTIVE') {
    this.invalidate('isActive', 'ACTIVE status requires isActive=true');
  }
});

academicSessionSchema.index({ instituteKey: 1, sessionName: 1 }, { unique: true, name: 'uq_session_name_per_institute' });
academicSessionSchema.index(
  { instituteKey: 1, isActive: 1 },
  { unique: true, partialFilterExpression: { isActive: true }, name: 'uq_one_active_session_per_institute' }
);
academicSessionSchema.index({ instituteKey: 1, startDate: -1 });

module.exports = mongoose.models.AcademicSession || mongoose.model('AcademicSession', academicSessionSchema);
