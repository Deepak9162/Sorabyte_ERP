const mongoose = require('mongoose');

const paymentReversalSchema = new mongoose.Schema({
  originalTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', required: true, index: true },
  reversalTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', default: null, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null, index: true },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null, index: true },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], default: undefined },
  amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Reversal amount must be positive safe integer paise' } },
  reason: { type: String, trim: true, required: true },
  status: { type: String, enum: ['REQUESTED', 'APPROVED', 'PROCESSED', 'REJECTED'], default: 'REQUESTED', index: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  rejectedAt: { type: Date, default: null },
  decisionReason: { type: String, trim: true, default: '' },
  processedAt: { type: Date, default: null },
  idempotencyKey: { type: String, trim: true, required: true, immutable: true },
}, { timestamps: true });

paymentReversalSchema.pre('validate', function () {
  if (!Number.isSafeInteger(this.amountPaise) || this.amountPaise <= 0) this.invalidate('amountPaise', 'Reversal amount must be a positive safe integer');
  if (this.ledgerVersion === 'V2_PAISE' && !this.ledgerIdentity) this.invalidate('ledgerIdentity', 'V2 reversal requires a FinancialLedgerIdentity reference');
  if (this.ledgerVersion === 'V2_PAISE' && this.ledgerIdentity && this.originalTransaction == null) this.invalidate('originalTransaction', 'V2 reversal requires an original transaction');
  if ((this.ledgerVersion === 'LEGACY_RUPEES' || !this.ledgerVersion) && this.ledgerIdentity) this.invalidate('ledgerIdentity', 'Legacy or unversioned reversal cannot reference a V2 identity');
  if (!this.ledgerVersion && this.ledgerIdentity) this.invalidate('ledgerVersion', 'Missing ledger version cannot be interpreted as V2');
  if (['APPROVED', 'PROCESSED'].includes(this.status)) {
    if (!this.approvedBy) this.invalidate('approvedBy', 'Approved reversal must identify the approver');
    if (!this.approvedAt) this.invalidate('approvedAt', 'Approved reversal must record the approval date');
  }
  if (this.status === 'REJECTED') {
    if (!this.rejectedBy) this.invalidate('rejectedBy', 'Rejected reversal must identify the rejecting approver');
    if (!this.rejectedAt) this.invalidate('rejectedAt', 'Rejected reversal must record the decision date');
    if (String(this.decisionReason || '').trim().length < 8) this.invalidate('decisionReason', 'A meaningful rejection reason is required');
  }
  if (this.status === 'PROCESSED') {
    if (!this.reversalTransaction) this.invalidate('reversalTransaction', 'Processed reversal requires a compensating transaction');
    if (!this.processedAt) this.invalidate('processedAt', 'Processed reversal must record its processing date');
  }
});
paymentReversalSchema.index({ originalTransaction: 1, status: 1 });
paymentReversalSchema.index({ idempotencyKey: 1 }, { unique: true, name: 'uq_payment_reversal_idempotency_key' });
paymentReversalSchema.index({ student: 1, createdAt: -1 });
paymentReversalSchema.index({ ledgerIdentity: 1, status: 1, createdAt: -1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_payment_reversal_ledger_identity' });

paymentReversalSchema.statics.assertWithinOriginalPayment = async function (originalTransactionId, proposedAmountPaise, session) {
  if (!Number.isSafeInteger(proposedAmountPaise) || proposedAmountPaise <= 0) {
    throw Object.assign(new Error('Proposed reversal must be a positive safe integer paise'), { statusCode: 400, code: 'INVALID_REVERSAL_AMOUNT' });
  }
  const FeeTransaction = mongoose.model('FeeTransaction');
  const query = FeeTransaction.findById(originalTransactionId);
  if (session) query.session(session);
  const original = await query.lean();
  if (!original || !Number.isSafeInteger(original.amountPaise)) {
    throw Object.assign(new Error('Original transaction has no authoritative paise amount'), { statusCode: 409, code: 'INVALID_ORIGINAL_PAYMENT' });
  }
  const match = { originalTransaction: original._id, status: { $in: ['APPROVED', 'PROCESSED'] } };
  let aggregate = this.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
  if (session) aggregate = aggregate.session(session);
  const [result] = await aggregate;
  const alreadyReversed = result?.total || 0;
  const total = alreadyReversed + proposedAmountPaise;
  if (!Number.isSafeInteger(total) || total > original.amountPaise) {
    throw Object.assign(new Error('Cumulative reversal amount cannot exceed the original payment amount'), { statusCode: 409, code: 'REVERSAL_LIMIT_EXCEEDED' });
  }
  return true;
};

module.exports = mongoose.models.PaymentReversal || mongoose.model('PaymentReversal', paymentReversalSchema);
