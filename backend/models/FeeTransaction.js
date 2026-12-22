/**
 * FeeTransaction Model
 * Tracks existing rupee-based legacy transactions and new paise-versioned transactions.
 */
const mongoose = require('mongoose');

const feeTransactionSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: [true, 'Student reference is required'] },
  // Legacy API/reporting field remains in rupees for existing consumers.
  amount: {
    type: Number,
    required: function () { return this.financialSchemaVersion !== 2; },
    min: [0, 'Amount cannot be negative'],
  },
  amountPaise: {
    type: Number,
    default: null,
    min: 0,
    validate: { validator: (value) => value == null || Number.isSafeInteger(value), message: 'amountPaise must be a non-negative safe integer' },
  },
  amountUnit: { type: String, enum: ['LEGACY_RUPEES', 'PAISE'], default: 'LEGACY_RUPEES' },
  financialSchemaVersion: { type: Number, enum: [1, 2], default: 1 },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null, index: true },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null, index: true },
  idempotencyKey: { type: String, trim: true, default: undefined, immutable: true },
  requestFingerprint: { type: String, trim: true, default: null, immutable: true },
  bankReference: { type: String, trim: true, default: '', immutable: true },
  collector: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  receiptSnapshot: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  // Exact rupee allocations captured at collection time; historical rows without this are not reversible automatically.
  legacyAllocationSnapshot: { type: [mongoose.Schema.Types.Mixed], default: undefined, immutable: true },
  legacyReceiptSummary: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  reversedAt: { type: Date, default: null },
  reversalReason: { type: String, trim: true, default: '' },
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  type: { type: String, required: [true, 'Fee type is required (e.g., Tuition, Transport, Exam)'], trim: true },
  status: {
    type: String,
    enum: { values: ['Paid', 'Pending', 'Failed', 'Reversed'], message: 'Status must be Paid, Pending, Failed, or Reversed' },
    required: [true, 'Payment status is required'],
    default: 'Pending',
  },
  paymentDate: { type: Date },
  dueDate: { type: Date, required: [true, 'Due date is required'] },
  transactionId: { type: String, unique: true, sparse: true },
  receiptNumber: { type: String, unique: true, sparse: true },
  month: { type: String, required: [true, 'Month name is required'] },
  academicYear: { type: String, required: [true, 'Academic year is required'] },
  remarks: { type: String, trim: true },
  paymentMode: { type: String, default: 'CASH' },
  // Legacy rupee sub-fields remain for old receipts; v2 consumers use the paise fields.
  transportAmount: { type: Number, default: 0 },
  transportAmountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Transport amount must be safe integer paise' } },
  customFees: [{
    customFeeId: { type: mongoose.Schema.Types.ObjectId },
    name: { type: String, trim: true },
    amount: { type: Number, default: 0 },
    amountPaise: { type: Number, default: null, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Custom fee amount must be safe integer paise' } },
    remarks: { type: String, trim: true },
  }],
}, { timestamps: true });

feeTransactionSchema.pre('validate', function () {
  if (this.financialSchemaVersion === 2) {
    if (!this.ledgerIdentity) this.invalidate('ledgerIdentity', 'V2 transaction requires a FinancialLedgerIdentity reference');
    if (this.amountUnit !== 'PAISE') this.invalidate('amountUnit', 'Financial schema v2 transactions must use PAISE');
    if (!Number.isSafeInteger(this.amountPaise) || this.amountPaise <= 0) this.invalidate('amountPaise', 'Version 2 transaction amount must be positive safe integer paise');
    if (!this.academicSession) this.invalidate('academicSession', 'V2 transactions require an academic session reference');
    if (this.amount != null && this.amount !== 0) this.invalidate('amount', 'V2 transactions cannot carry a legacy rupee amount');
    if (Number(this.transportAmount || 0) !== 0) this.invalidate('transportAmount', 'V2 transactions cannot carry a legacy rupee transport amount');
    if ((this.customFees || []).some((item) => Number(item.amount || 0) !== 0 || (item.amountPaise != null && (!Number.isSafeInteger(item.amountPaise) || item.amountPaise < 0)))) this.invalidate('customFees', 'V2 custom transaction items must not contain legacy rupee amounts');
    if (!this.idempotencyKey || !this.requestFingerprint) this.invalidate('idempotencyKey', 'V2 transactions require an idempotency key and request fingerprint');
  } else if (this.amountUnit !== 'LEGACY_RUPEES') {
    this.invalidate('amountUnit', 'Financial schema v1 transactions must retain LEGACY_RUPEES');
  }
});

feeTransactionSchema.index({ student: 1 });
feeTransactionSchema.index({ status: 1, paymentDate: 1 });
feeTransactionSchema.index({ status: 1, createdAt: 1 });
feeTransactionSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true, name: 'uq_fee_transaction_idempotency_key' });
feeTransactionSchema.index({ academicSession: 1, student: 1, paymentDate: -1 });
feeTransactionSchema.index({ ledgerIdentity: 1, paymentDate: -1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_fee_transaction_ledger_identity_date' });

module.exports = mongoose.models.FeeTransaction || mongoose.model('FeeTransaction', feeTransactionSchema);
