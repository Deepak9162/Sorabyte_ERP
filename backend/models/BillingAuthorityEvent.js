const mongoose = require('mongoose');

const billingAuthorityEventSchema = new mongoose.Schema({
  identity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', required: true, immutable: true },
  instituteKey: { type: String, required: true, immutable: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, immutable: true },
  eventType: { type: String, enum: ['AUTHORITY_ASSIGNED', 'AUTHORITY_RETIRED', 'LIFECYCLE_CHANGED'], required: true, immutable: true },
  previousAuthority: { type: String, enum: ['NONE', 'PRIMARY', 'HISTORICAL'], required: true, immutable: true },
  newAuthority: { type: String, enum: ['NONE', 'PRIMARY', 'HISTORICAL'], required: true, immutable: true },
  previousLifecycle: { type: String, enum: ['ACTIVE', 'READ_ONLY', 'CLOSED'], required: true, immutable: true },
  newLifecycle: { type: String, enum: ['ACTIVE', 'READ_ONLY', 'CLOSED'], required: true, immutable: true },
  effectiveAt: { type: Date, required: true, immutable: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reason: { type: String, required: true, trim: true, immutable: true, maxlength: 1000 },
  requestId: { type: String, trim: true, immutable: true, default: null },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { versionKey: false, strict: 'throw' });

billingAuthorityEventSchema.index({ identity: 1, createdAt: -1 }, { name: 'ix_billing_authority_event_identity_date' });
billingAuthorityEventSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string', $gt: '' } }, name: 'uq_billing_authority_event_request_id' });
for (const operation of ['update', 'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'findByIdAndDelete']) {
  billingAuthorityEventSchema.pre(operation, function () {
    throw new Error('Billing authority history is append-only; events cannot be updated or deleted.');
  });
}
billingAuthorityEventSchema.pre('deleteOne', { document: true, query: false }, function () {
  throw new Error('Billing authority history is append-only; events cannot be updated or deleted.');
});

module.exports = mongoose.models.BillingAuthorityEvent || mongoose.model('BillingAuthorityEvent', billingAuthorityEventSchema);
