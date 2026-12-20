const mongoose = require('mongoose');

const safePaise = (value) => Number.isSafeInteger(value) && value >= 0;
const feeItemSchema = new mongoose.Schema({
  itemKey: { type: String, required: true, trim: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true },
  studentFeeAssignment: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentFeeAssignment', default: null },
  transportFeeAssignment: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportFeeAssignment', default: null },
  billingMonth: { type: String, required: true, trim: true },
  amountPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise, message: 'Original amount must be non-negative safe integer paise' } },
  discountPaise: { type: Number, default: 0, min: 0, validate: { validator: safePaise, message: 'Discount must be non-negative safe integer paise' } },
  waivedAmountPaise: { type: Number, default: 0, min: 0, validate: { validator: safePaise, message: 'Waiver must be non-negative safe integer paise' } },
  paidAmountPaise: { type: Number, default: 0, min: 0, validate: { validator: safePaise, message: 'Paid amount must be non-negative safe integer paise' } },
  outstandingAmountPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise, message: 'Outstanding must be non-negative safe integer paise' } },
  dueDate: { type: Date, default: null },
  billingStatus: { type: String, enum: ['UNPAID', 'UPCOMING', 'DUE', 'PARTIAL', 'PAID', 'WAIVED', 'EXEMPTED'], default: 'DUE' },
  snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  waiverApplications: [{ waiver: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeWaiver', required: true }, amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger } }, appliedAt: { type: Date, required: true }, approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true } }],
  settlementApplications: [{ settlement: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeSettlement', required: true }, amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger } }, appliedAt: { type: Date, required: true }, approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true } }],
}, { _id: true, strict: 'throw' });

feeItemSchema.pre('validate', function () {
  for (const field of ['amountPaise', 'discountPaise', 'waivedAmountPaise', 'paidAmountPaise', 'outstandingAmountPaise']) {
    if (!safePaise(this[field])) this.invalidate(field, 'Financial amounts must be non-negative safe integer paise');
  }
  const reductions = this.discountPaise + this.waivedAmountPaise + this.paidAmountPaise;
  if (!Number.isSafeInteger(reductions) || reductions > this.amountPaise) {
    this.invalidate('paidAmountPaise', 'Discount, waiver and paid amount cannot exceed original amount');
  }
  const expected = this.amountPaise - reductions;
  if (this.outstandingAmountPaise !== expected) this.invalidate('outstandingAmountPaise', 'Outstanding must equal original less discount, waiver and paid');
});

const feeLedgerV2Schema = new mongoose.Schema({
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', required: true, immutable: true },
  instituteKey: { type: String, required: true, trim: true, immutable: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, immutable: true },
  financialSchemaVersion: { type: Number, required: true, enum: [2], immutable: true },
  amountUnit: { type: String, required: true, enum: ['PAISE'], immutable: true },
  feeItems: { type: [feeItemSchema], default: [] },
  totalFeePaise: { type: Number, required: true, min: 0, validate: { validator: safePaise } },
  totalPaidPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise } },
  totalDiscountPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise } },
  totalWaivedPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise } },
  outstandingPaise: { type: Number, required: true, min: 0, validate: { validator: safePaise } },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, strict: 'throw' });

feeLedgerV2Schema.pre('validate', function () {
  const keys = (this.feeItems || []).map((item) => item.itemKey);
  if (keys.length !== new Set(keys).size) this.invalidate('feeItems', 'Duplicate fee item key in V2 ledger');
  const totals = (this.feeItems || []).reduce((acc, item) => {
    acc.fee += item.amountPaise; acc.paid += item.paidAmountPaise; acc.discount += item.discountPaise;
    acc.waived += item.waivedAmountPaise; acc.outstanding += item.outstandingAmountPaise; return acc;
  }, { fee: 0, paid: 0, discount: 0, waived: 0, outstanding: 0 });
  for (const [key, value] of Object.entries(totals)) if (!safePaise(value)) this.invalidate('feeItems', 'V2 ledger totals exceed safe integer paise range');
  const expected = { totalFeePaise: totals.fee, totalPaidPaise: totals.paid, totalDiscountPaise: totals.discount, totalWaivedPaise: totals.waived, outstandingPaise: totals.outstanding };
  for (const [field, value] of Object.entries(expected)) if (this[field] !== value) this.invalidate(field, 'Ledger total does not reconcile with fee items');
  if (totals.discount + totals.waived + totals.paid > totals.fee) this.invalidate('feeItems', 'Discount, waiver and paid amounts cannot exceed original fee');
  if (totals.outstanding < 0) this.invalidate('outstandingPaise', 'Outstanding cannot be negative');
});

feeLedgerV2Schema.index({ instituteKey: 1, studentId: 1, academicSession: 1 }, { unique: true, name: 'uq_fee_ledger_v2_student_session' });
feeLedgerV2Schema.index({ ledgerIdentity: 1 }, { unique: true, name: 'uq_fee_ledger_v2_identity' });
feeLedgerV2Schema.index({ studentId: 1, academicSession: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 }, { name: 'ix_fee_ledger_v2_student_session_item' });

module.exports = mongoose.models.FeeLedgerV2 || mongoose.model('FeeLedgerV2', feeLedgerV2Schema);
