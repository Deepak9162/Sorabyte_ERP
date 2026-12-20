const mongoose = require('mongoose');

const financialLedgerIdentitySchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, immutable: true },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], required: true, immutable: true },
  ledgerModel: { type: String, enum: ['FeeLedger', 'FeeLedgerV2'], required: true, immutable: true },
  ledgerDocumentId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  identityKey: { type: String, required: true, immutable: true, trim: true },
  lifecycleStatus: { type: String, enum: ['ACTIVE', 'READ_ONLY', 'CLOSED'], default: 'ACTIVE', required: true },
  billingAuthority: { type: String, enum: ['PRIMARY', 'HISTORICAL', 'NONE'], default: 'NONE', required: true },
  billingEffectiveFrom: { type: Date, default: null },
  billingEffectiveUntil: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' });

financialLedgerIdentitySchema.pre('validate', function () {
  if (this.ledgerVersion === 'LEGACY_RUPEES' && this.ledgerModel !== 'FeeLedger') {
    this.invalidate('ledgerModel', 'LEGACY_RUPEES identity must target FeeLedger');
  }
  if (this.ledgerVersion === 'V2_PAISE' && this.ledgerModel !== 'FeeLedgerV2') {
    this.invalidate('ledgerModel', 'V2_PAISE identity must target FeeLedgerV2');
  }
  if (this.billingAuthority === 'PRIMARY') {
    if (this.lifecycleStatus !== 'ACTIVE') this.invalidate('lifecycleStatus', 'Primary billing authority must be ACTIVE');
    if (!this.billingEffectiveFrom) this.invalidate('billingEffectiveFrom', 'Primary billing authority requires an effective-from date');
    if (this.billingEffectiveUntil && this.billingEffectiveUntil <= this.billingEffectiveFrom) {
      this.invalidate('billingEffectiveUntil', 'Billing effective-until must be after effective-from');
    }
  }
  if (this.billingAuthority === 'HISTORICAL' && !['READ_ONLY', 'CLOSED'].includes(this.lifecycleStatus)) {
    this.invalidate('lifecycleStatus', 'Historical billing authority must be READ_ONLY or CLOSED');
  }
  if (this.lifecycleStatus === 'CLOSED' && this.billingAuthority === 'PRIMARY') {
    this.invalidate('billingAuthority', 'A closed identity cannot retain PRIMARY billing authority');
  }
});

financialLedgerIdentitySchema.index(
  { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 },
  { unique: true, name: 'uq_financial_ledger_identity_version' }
);
financialLedgerIdentitySchema.index(
  { instituteKey: 1, student: 1, academicSession: 1 },
  { unique: true, partialFilterExpression: { billingAuthority: 'PRIMARY' }, name: 'uq_financial_ledger_primary_billing_authority' }
);
financialLedgerIdentitySchema.index(
  { ledgerModel: 1, ledgerDocumentId: 1 },
  { unique: true, name: 'uq_financial_ledger_target_document' }
);
financialLedgerIdentitySchema.index(
  { instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 },
  { name: 'ix_financial_ledger_session_status_version' }
);

module.exports = mongoose.models.FinancialLedgerIdentity || mongoose.model('FinancialLedgerIdentity', financialLedgerIdentitySchema);
