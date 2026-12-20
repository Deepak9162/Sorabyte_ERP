const mongoose = require('mongoose');

const feeAuditLogSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  action: { type: String, trim: true, required: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', default: null, index: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null, index: true },
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', default: null, index: true },
  feeLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeLedger', default: null },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], default: null },
  previousValues: { type: mongoose.Schema.Types.Mixed, default: null },
  updatedValues: { type: mongoose.Schema.Types.Mixed, default: null },
  reason: { type: String, trim: true, required: true },
  occurredAt: { type: Date, required: true, default: Date.now, immutable: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true, strict: true });

feeAuditLogSchema.index({ student: 1, occurredAt: -1 });
feeAuditLogSchema.index({ transaction: 1, occurredAt: -1 });
feeAuditLogSchema.index({ instituteKey: 1, action: 1, occurredAt: -1 });
feeAuditLogSchema.index({ ledgerIdentity: 1, occurredAt: -1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_fee_audit_ledger_identity_time' });

// Audit records are append-only. Corrections must be new audit events, never edits/deletes.
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  feeAuditLogSchema.pre(operation, function () {
    throw new Error('FeeAuditLog is append-only; create a compensating audit event instead');
  });
}
feeAuditLogSchema.pre('deleteOne', { document: true, query: false }, function () {
  throw new Error('FeeAuditLog is append-only; create a compensating audit event instead');
});

module.exports = mongoose.models.FeeAuditLog || mongoose.model('FeeAuditLog', feeAuditLogSchema);
