const mongoose = require('mongoose');

const feeWaiverSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  academicYear: { type: String, required: true, trim: true, index: true },
  // FULL/100 remains the default for legacy callers; new types are opt-in.
  waiverType: { type: String, enum: ['FULL', 'PARTIAL', 'FIXED', 'PERCENTAGE'], default: 'FULL', required: true },
  percentage: { type: Number, min: 0, max: 100, default: 100 },
  feeHeads: [{ type: String, enum: ['tuition', 'transport', 'customFees', 'admission', 'examination', 'development', 'library', 'sports', 'other'] }],
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', default: null },
  amountUnit: { type: String, enum: ['LEGACY_RUPEES', 'PAISE'], default: 'LEGACY_RUPEES' },
  requestedAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Requested amount must be safe integer paise' } },
  approvedAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Approved amount must be safe integer paise' } },
  originalFeeAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Original fee amount must be safe integer paise' } },
  waivedAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Waived amount must be safe integer paise' } },
  payableAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Payable amount must be safe integer paise' } },
  approvalStatus: { type: String, enum: ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'APPLIED'], default: 'APPROVED', index: true },
  reason: { type: String, trim: true, default: '' },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null },
  relatedFeeLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeLedger', default: null },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], default: 'LEGACY_RUPEES' },
  scopeType: { type: String, enum: ['FEE_HEAD', 'FEE_ITEMS', 'STUDENT_SESSION', 'SESSION_WIDE'], default: 'FEE_HEAD' },
  feeItemKeys: [{ type: String, trim: true }],
  requestIdempotencyKey: { type: String, trim: true, default: null },
  requestFingerprint: { type: String, trim: true, default: null },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  requestedAt: { type: Date, default: null },
  rejectedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  rejectionReason: { type: String, trim: true, default: '' },
  approvalPolicySnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  // Required for legacy rupee-based waiver records; optional for paise v2 records.
  originalFeeAmount: { type: Number, required: function () { return this.amountUnit !== 'PAISE'; }, min: 0 },
  waivedAmount: { type: Number, required: function () { return this.amountUnit !== 'PAISE'; }, min: 0 },
  payableAmount: { type: Number, required: function () { return this.amountUnit !== 'PAISE'; }, min: 0 },
  effectiveFrom: { type: Date, required: true },
  effectiveUntil: { type: Date, default: null },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
  remarks: { type: String, trim: true, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

feeWaiverSchema.index({ studentId: 1, academicYear: 1, status: 1, effectiveFrom: 1, effectiveUntil: 1 });
feeWaiverSchema.index({ academicYear: 1, status: 1, percentage: 1 });
feeWaiverSchema.index({ academicSession: 1, studentId: 1, approvalStatus: 1 });
// Partial string index excludes legacy null/missing idempotency fields while enforcing V2 request keys.
feeWaiverSchema.index({ requestIdempotencyKey: 1 }, { unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } }, name: 'uq_fee_waiver_request_idempotency' });
feeWaiverSchema.index({ studentId: 1, academicSession: 1, feeItemKeys: 1 }, { unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'PENDING' }, name: 'uq_fee_waiver_pending_scope' });
feeWaiverSchema.index({ studentId: 1, academicSession: 1, feeItemKeys: 1 }, { unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'DRAFT' }, name: 'uq_fee_waiver_draft_scope' });
feeWaiverSchema.index({ academicSession: 1, approvalStatus: 1, createdAt: -1 });
feeWaiverSchema.index({ ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_fee_waiver_ledger_identity' });
feeWaiverSchema.index({ studentId: 1, academicSession: 1, createdAt: -1 });
feeWaiverSchema.pre('validate', function () {
  if (this.waiverType === 'FULL' && this.percentage !== 100) {
    this.invalidate('percentage', 'FULL waiver requires 100 percent');
  }
  if (this.waiverType === 'PERCENTAGE' && (this.percentage <= 0 || this.percentage > 100)) {
    this.invalidate('percentage', 'Percentage waiver must be greater than 0 and at most 100');
  }
  if (this.amountUnit === 'PAISE') {
    if (!this.ledgerIdentity) this.invalidate('ledgerIdentity', 'V2 paise waiver requires a FinancialLedgerIdentity reference');
    if (this.relatedFeeLedger) this.invalidate('relatedFeeLedger', 'V2 paise waiver cannot reference legacy FeeLedger');
    if (this.ledgerVersion !== 'V2_PAISE') this.invalidate('ledgerVersion', 'Paise waiver must explicitly reference V2_PAISE identity');
    for (const field of ['requestedAmountPaise', 'approvedAmountPaise', 'originalFeeAmountPaise', 'waivedAmountPaise', 'payableAmountPaise']) {
      const value = this[field];
      if (value != null && (!Number.isSafeInteger(value) || value < 0)) this.invalidate(field, 'Amount must be a non-negative safe integer paise');
    }
    if (this.originalFeeAmountPaise != null && this.waivedAmountPaise != null &&
        this.waivedAmountPaise > this.originalFeeAmountPaise) {
      this.invalidate('waivedAmountPaise', 'Waived amount cannot exceed original fee amount');
    }
    if (this.originalFeeAmountPaise != null && this.waivedAmountPaise != null && this.payableAmountPaise != null &&
        this.payableAmountPaise !== this.originalFeeAmountPaise - this.waivedAmountPaise) {
      this.invalidate('payableAmountPaise', 'Payable amount must reconcile with original fee less waived amount');
    }
    if (this.waiverType === 'FULL' && this.originalFeeAmountPaise != null &&
        this.waivedAmountPaise != null && this.waivedAmountPaise !== this.originalFeeAmountPaise) {
      this.invalidate('waivedAmountPaise', 'FULL waiver must waive the full original fee amount');
    }
    if (!String(this.reason || '').trim()) this.invalidate('reason', 'A reason is required for a new paise-based waiver');
    if (['APPROVED', 'APPLIED'].includes(this.approvalStatus)) {
      if (!Number.isSafeInteger(this.approvedAmountPaise) || this.approvedAmountPaise <= 0) {
        this.invalidate('approvedAmountPaise', 'An approved paise waiver requires a positive approved amount');
      }
      if (!this.approvedBy) this.invalidate('approvedBy', 'Approved waiver must identify the approver');
      if (!this.approvedAt) this.invalidate('approvedAt', 'Approved waiver must record the approval date');
    }
    if (this.waiverType === 'FIXED' && this.approvalStatus === 'APPROVED' && !this.approvedAmountPaise) {
      this.invalidate('approvedAmountPaise', 'FIXED waiver requires an approved amount');
    }
    if (this.waiverType === 'PARTIAL' && this.approvalStatus === 'APPROVED' &&
        !(this.approvedAmountPaise > 0 || (this.percentage > 0 && this.percentage < 100))) {
      this.invalidate('approvedAmountPaise', 'PARTIAL waiver requires a positive fixed amount or percentage below 100');
    }
  }
});

module.exports = mongoose.model('FeeWaiver', feeWaiverSchema);
