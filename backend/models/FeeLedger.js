const mongoose = require('mongoose');

const feeItemSchema = new mongoose.Schema({
  itemKey: { type: String, trim: true, required: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true },
  studentFeeAssignment: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentFeeAssignment', default: null },
  transportFeeAssignment: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportFeeAssignment', default: null },
  billingMonth: { type: String, trim: true, required: true },
  amountPaise: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: 'Amount must be safe integer paise' } },
  discountPaise: { type: Number, default: 0, min: 0, validate: { validator: Number.isSafeInteger, message: 'Discount must be safe integer paise' } },
  waivedAmountPaise: { type: Number, default: 0, min: 0, validate: { validator: Number.isSafeInteger, message: 'Waived amount must be safe integer paise' } },
  paidAmountPaise: { type: Number, default: 0, min: 0, validate: { validator: Number.isSafeInteger, message: 'Paid amount must be safe integer paise' } },
  outstandingAmountPaise: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: 'Outstanding amount must be safe integer paise' } },
  dueDate: { type: Date, default: null },
  billingStatus: { type: String, enum: ['UNPAID', 'UPCOMING', 'DUE', 'PARTIAL', 'PAID', 'WAIVED', 'EXEMPTED'], default: 'DUE' },
  snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  waiverApplications: [{
    waiver: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeWaiver', required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Waiver application must be safe integer paise' } },
    appliedAt: { type: Date, required: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  }],
  settlementApplications: [{
    settlement: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeSettlement', required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Settlement application must be safe integer paise' } },
    appliedAt: { type: Date, required: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  }],
}, { _id: true });

feeItemSchema.pre('validate', function () {
  const values = ['amountPaise', 'discountPaise', 'waivedAmountPaise', 'paidAmountPaise', 'outstandingAmountPaise'];
  for (const field of values) {
    const value = this[field];
    if (!Number.isSafeInteger(value) || value < 0) this.invalidate(field, 'Financial item amounts must be non-negative safe integer paise');
  }
  if (this.discountPaise + this.waivedAmountPaise + this.paidAmountPaise > this.amountPaise) {
    this.invalidate('paidAmountPaise', 'Discount, waiver and paid amount cannot exceed the original item amount');
  }
  const expectedOutstanding = this.amountPaise - this.discountPaise - this.waivedAmountPaise - this.paidAmountPaise;
  if (this.outstandingAmountPaise !== expectedOutstanding) {
    this.invalidate('outstandingAmountPaise', 'Outstanding amount must reconcile exactly with item amount, discount, waiver and paid amount');
  }
});

const feeLedgerSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'Student reference is required'],
      index: true,
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required (e.g., 2024-25)'],
      trim: true,
      index: true,
    },
    // v2 fields are optional so historical ledgers remain readable and unchanged.
    academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', default: null, index: true },
    financialSchemaVersion: { type: Number, enum: [1, 2], default: 1 },
    amountUnit: { type: String, enum: ['LEGACY_RUPEES', 'PAISE'], default: 'LEGACY_RUPEES' },
    feeItems: {
      type: [feeItemSchema],
      default: [],
      validate: {
        validator(items) {
          const keys = (items || []).map((item) => item.itemKey);
          return keys.length === new Set(keys).size;
        },
        message: 'Duplicate fee item billing key in the same ledger',
      },
    },
    totalFeePaise: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Total fee must be safe integer paise' } },
    totalPaidPaise: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Total paid must be safe integer paise' } },
    totalDiscountPaise: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Total discount must be safe integer paise' } },
    totalWaivedPaise: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Total waived must be safe integer paise' } },
    outstandingPaise: { type: Number, min: 0, validate: { validator: (v) => v == null || Number.isSafeInteger(v), message: 'Outstanding must be safe integer paise' } },
    monthlyFees: [
      {
        month: {
          type: String,
          required: [true, 'Month name is required'],
          enum: [
            'April', 'May', 'June', 'July', 'August', 'September',
            'October', 'November', 'December', 'January', 'February', 'March'
          ],
        },
        amount: { type: Number, required: [true, 'Fee amount is required'], min: [0, 'Amount cannot be negative'] },
        paidAmount: { type: Number, default: 0, min: [0, 'Paid amount cannot be negative'] },
        status: { type: String, enum: ["PAID", "PARTIAL", "UNPAID", "EXEMPTED"], default: "UNPAID" },
        paidOn: { type: Date },
        transportAmount: { type: Number, default: 0, min: [0, 'Transport amount cannot be negative'] },
        transportPaidAmount: { type: Number, default: 0, min: [0, 'Transport paid amount cannot be negative'] },
        transportStatus: { type: String, enum: ["PAID", "PARTIAL", "UNPAID", "EXEMPTED"], default: "UNPAID" },
      },
    ],
    customFees: [
      {
        name: { type: String, required: [true, 'Fee name is required'], trim: true },
        amount: { type: Number, required: [true, 'Fee amount is required'], min: [0.01, 'Amount must be greater than 0'] },
        paidAmount: { type: Number, default: 0, min: [0, 'Paid amount cannot be negative'] },
        status: { type: String, enum: ["PAID", "PARTIAL", "UNPAID"], default: "UNPAID" },
        remarks: { type: String, trim: true, default: '' },
        createdAt: { type: Date, default: Date.now },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    totalFee: { type: Number, default: 0 },
    totalPaid: { type: Number, default: 0 },
    pendingAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Existing identity remains authoritative for all current API/service lookups.
feeLedgerSchema.index({ studentId: 1, academicYear: 1 }, { unique: true });
feeLedgerSchema.index(
  { academicSession: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { academicSession: { $type: 'objectId' } }, name: 'uq_fee_ledger_student_session_v2' }
);
feeLedgerSchema.index({ studentId: 1, academicYear: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 });

feeLedgerSchema.pre('validate', function () {
  if (this.financialSchemaVersion === 2 && this.amountUnit !== 'PAISE') {
    this.invalidate('amountUnit', 'Financial schema v2 ledgers must use PAISE');
  }
  if (this.financialSchemaVersion === 1 && this.amountUnit !== 'LEGACY_RUPEES') {
    this.invalidate('amountUnit', 'Financial schema v1 ledgers must retain LEGACY_RUPEES');
  }
  if (this.financialSchemaVersion === 1 && this.feeItems?.length) {
    this.invalidate('feeItems', 'Paise fee items require financialSchemaVersion 2');
  }
  if (this.financialSchemaVersion === 2) {
    if (!this.academicSession) this.invalidate('academicSession', 'V2 paise ledgers require an academic session reference');
    const hasLegacyArrays = (this.monthlyFees?.length || 0) > 0 || (this.customFees?.length || 0) > 0;
    const hasLegacyTotals = ['totalFee', 'totalPaid', 'pendingAmount'].some((field) => Number(this[field] || 0) !== 0);
    if (hasLegacyArrays || hasLegacyTotals) this.invalidate('financialSchemaVersion', 'V2 paise ledgers cannot contain legacy rupee arrays or totals');
    const items = this.feeItems || [];
    const totals = items.reduce((acc, item) => {
      acc.fee += item.amountPaise || 0;
      acc.discount += item.discountPaise || 0;
      acc.paid += item.paidAmountPaise || 0;
      acc.waived += item.waivedAmountPaise || 0;
      acc.outstanding += item.outstandingAmountPaise || 0;
      return acc;
    }, { fee: 0, discount: 0, paid: 0, waived: 0, outstanding: 0 });
    for (const [key, value] of Object.entries(totals)) {
      if (!Number.isSafeInteger(value)) this.invalidate('feeItems', 'Ledger paise totals exceed safe integer range');
    }
    for (const field of ['totalFeePaise', 'totalPaidPaise', 'totalDiscountPaise', 'totalWaivedPaise', 'outstandingPaise']) {
      if (!Number.isSafeInteger(this[field]) || this[field] < 0) this.invalidate(field, 'V2 ledger totals must be non-negative safe integer paise');
    }
    if (this.totalFeePaise != null && this.totalFeePaise !== totals.fee) this.invalidate('totalFeePaise', 'Total fee paise must equal fee item totals');
    if (this.totalPaidPaise != null && this.totalPaidPaise !== totals.paid) this.invalidate('totalPaidPaise', 'Total paid paise must equal fee item totals');
    if (this.totalDiscountPaise != null && this.totalDiscountPaise !== totals.discount) this.invalidate('totalDiscountPaise', 'Total discount paise must equal fee item totals');
    if (this.totalWaivedPaise != null && this.totalWaivedPaise !== totals.waived) this.invalidate('totalWaivedPaise', 'Total waived paise must equal fee item totals');
    if (this.outstandingPaise != null && this.outstandingPaise !== totals.outstanding) this.invalidate('outstandingPaise', 'Outstanding paise must equal fee item totals');
  }
});

// Legacy rupee totals are recalculated only from legacy arrays. v2 paise totals are separate.
feeLedgerSchema.pre('save', async function () {
  let monthlyTotalFee = 0;
  let monthlyTotalPaid = 0;

  if (this.monthlyFees && this.monthlyFees.length > 0) {
    this.monthlyFees.forEach((month) => {
      if (month.status === "EXEMPTED") {
        month.amount = 0;
        month.paidAmount = 0;
      } else if (month.paidAmount > 0 && month.paidAmount >= month.amount) {
        month.status = "PAID";
      } else if (month.paidAmount > 0) {
        month.status = "PARTIAL";
      } else {
        month.status = "UNPAID";
      }

      if (month.transportStatus === "EXEMPTED") {
        month.transportAmount = 0;
        month.transportPaidAmount = 0;
      } else if (month.transportPaidAmount > 0 && month.transportPaidAmount >= month.transportAmount) {
        month.transportStatus = "PAID";
      } else if (month.transportPaidAmount > 0) {
        month.transportStatus = "PARTIAL";
      } else {
        month.transportStatus = "UNPAID";
      }
    });

    monthlyTotalFee = this.monthlyFees.reduce((acc, curr) => acc + curr.amount + (curr.transportAmount || 0), 0);
    monthlyTotalPaid = this.monthlyFees.reduce((acc, curr) => acc + (curr.paidAmount || 0) + (curr.transportPaidAmount || 0), 0);
  }

  let customTotalFee = 0;
  let customTotalPaid = 0;
  if (this.customFees && this.customFees.length > 0) {
    this.customFees.forEach((cf) => {
      if (cf.paidAmount >= cf.amount) cf.status = "PAID";
      else if (cf.paidAmount > 0) cf.status = "PARTIAL";
      else cf.status = "UNPAID";
      customTotalFee += cf.amount || 0;
      customTotalPaid += cf.paidAmount || 0;
    });
  }

  this.totalFee = monthlyTotalFee + customTotalFee;
  this.totalPaid = monthlyTotalPaid + customTotalPaid;
  this.pendingAmount = this.totalFee - this.totalPaid;
});

module.exports = mongoose.models.FeeLedger || mongoose.model('FeeLedger', feeLedgerSchema);
