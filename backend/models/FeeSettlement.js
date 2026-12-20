const mongoose = require('mongoose');

const feeSettlementSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
  feeLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeLedger', default: null, index: true },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null, index: true },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], default: undefined },
  paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', default: null, index: true },
  paymentAllocation: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentAllocation', default: null },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', default: null },
  feeItemKeys: [{ type: String, trim: true }],
  billingMonth: { type: String, trim: true, default: '' },
  settlementReference: { type: String, trim: true, default: '' },
  requestIdempotencyKey: { type: String, trim: true, default: null },
  requestFingerprint: { type: String, trim: true, default: null },
  approvalPolicySnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  approvedAmountPaise: { type: Number, default: null, min: 1, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Approved settlement must be safe integer paise' } },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectedAt: { type: Date, default: null },
  rejectionReason: { type: String, trim: true, default: '' },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledAt: { type: Date, default: null },
  adjustmentType: { type: String, enum: ['WAIVER', 'DISCOUNT', 'WRITE_OFF', 'CORRECTION', 'ROUNDING', 'OTHER'], required: true },
  amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Settlement amount must be positive safe integer paise' } },
  reason: { type: String, trim: true, required: true },
  status: { type: String, enum: ['DRAFT', 'PENDING', 'APPROVED', 'APPLIED', 'REJECTED', 'CANCELLED', 'REVERSED'], default: 'PENDING', index: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  requestedAt: { type: Date, default: Date.now, immutable: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  appliedAt: { type: Date, default: null },
  auditLog: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeAuditLog', default: null },
}, { timestamps: true });

feeSettlementSchema.pre('validate', function () {
  if (this.ledgerVersion === 'V2_PAISE') {
    if (!this.ledgerIdentity) this.invalidate('ledgerIdentity', 'V2 settlement requires a FinancialLedgerIdentity reference');
    if (this.feeLedger) this.invalidate('feeLedger', 'V2 settlement cannot reference legacy FeeLedger');
  } else if (this.ledgerVersion === 'LEGACY_RUPEES' || (!this.ledgerVersion && this.feeLedger && !this.ledgerIdentity)) {
    if (!this.feeLedger || this.ledgerIdentity) this.invalidate('feeLedger', 'Legacy settlement requires a FeeLedger reference and cannot use a V2 identity');
  } else {
    this.invalidate('ledgerVersion', 'Settlement must explicitly identify its financial ledger version');
  }
  if (!Number.isSafeInteger(this.amountPaise) || this.amountPaise <= 0) this.invalidate('amountPaise', 'Settlement amount must be a positive safe integer');
  if (['APPROVED', 'APPLIED'].includes(this.status)) {
    if (!this.approvedBy) this.invalidate('approvedBy', 'Approved settlement must identify the approver');
    if (!this.approvedAt) this.invalidate('approvedAt', 'Approved settlement must record the approval date');
    if (!Number.isSafeInteger(this.approvedAmountPaise) || this.approvedAmountPaise <= 0 || this.approvedAmountPaise > this.amountPaise) this.invalidate('approvedAmountPaise', 'Approved settlement must be positive and no greater than the requested amount');
  }
  if (this.status === 'APPLIED') {
    if (!this.appliedAt) this.invalidate('appliedAt', 'Applied settlement requires appliedAt');
    if (!this.auditLog) this.invalidate('auditLog', 'Applied settlement requires a related audit log');
  }
});
feeSettlementSchema.index({ student: 1, academicSession: 1, status: 1 });
feeSettlementSchema.index({ feeLedger: 1, createdAt: -1 });
// Partial string index excludes legacy null/missing idempotency fields while enforcing V2 request keys.
feeSettlementSchema.index({ requestIdempotencyKey: 1 }, { unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } }, name: 'uq_fee_settlement_request_idempotency' });
feeSettlementSchema.index({ academicSession: 1, status: 1, createdAt: -1 });
feeSettlementSchema.index({ ledgerIdentity: 1, status: 1, createdAt: -1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_fee_settlement_ledger_identity' });

module.exports = mongoose.models.FeeSettlement || mongoose.model('FeeSettlement', feeSettlementSchema);
