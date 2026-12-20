const mongoose = require('mongoose');
const { assertPaise } = require('../utils/money');

const paymentAllocationSchema = new mongoose.Schema({
  paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', required: true, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
  academicSession: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession', required: true, index: true },
  feeLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeLedger', default: null, index: true },
  ledgerIdentity: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialLedgerIdentity', default: null, index: true },
  ledgerVersion: { type: String, enum: ['LEGACY_RUPEES', 'V2_PAISE'], default: 'LEGACY_RUPEES' },
  billingMonth: { type: String, trim: true, required: true },
  feeHead: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeHead', required: true },
  feeItemKey: { type: String, trim: true, required: true },
  originalAmountPaise: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: 'Original amount must be safe integer paise' } },
  payableAmountPaise: { type: Number, required: true, min: 0, validate: { validator: Number.isSafeInteger, message: 'Payable amount must be safe integer paise' } },
  allocatedAmountPaise: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Allocated amount must be positive safe integer paise' } },
  status: { type: String, enum: ['ALLOCATED', 'REVERSED', 'ADJUSTED'], default: 'ALLOCATED', index: true },
  allocatedAt: { type: Date, default: Date.now },
  reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentAllocation', default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true });

paymentAllocationSchema.pre('validate', function () {
  if (this.ledgerVersion === 'V2_PAISE') {
    if (!this.ledgerIdentity) this.invalidate('ledgerIdentity', 'V2 allocation requires a FinancialLedgerIdentity reference');
    if (this.feeLedger) this.invalidate('feeLedger', 'V2 allocation cannot use a legacy FeeLedger reference');
  } else if (!this.feeLedger || this.ledgerIdentity) {
    this.invalidate('feeLedger', 'Legacy allocation requires its FeeLedger reference and cannot use a V2 identity');
  }
  try { assertPaise(this.originalAmountPaise, 'originalAmountPaise'); } catch (error) { this.invalidate('originalAmountPaise', error.message); }
  try { assertPaise(this.payableAmountPaise, 'payableAmountPaise'); } catch (error) { this.invalidate('payableAmountPaise', error.message); }
  try { assertPaise(this.allocatedAmountPaise, 'allocatedAmountPaise'); } catch (error) { this.invalidate('allocatedAmountPaise', error.message); }
  if (this.payableAmountPaise > this.originalAmountPaise) this.invalidate('payableAmountPaise', "Payable amount cannot exceed the fee item's original amount");
  if (this.allocatedAmountPaise > this.payableAmountPaise) this.invalidate('allocatedAmountPaise', "Allocation cannot exceed the fee item's payable amount");
});

paymentAllocationSchema.index(
  { paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 },
  { unique: true, name: 'uq_payment_allocation_per_transaction_item' }
);
paymentAllocationSchema.index({ student: 1, academicSession: 1, billingMonth: 1, feeHead: 1 });
paymentAllocationSchema.index({ feeLedger: 1, feeItemKey: 1, status: 1 });
paymentAllocationSchema.index({ paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, { unique: true, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'uq_payment_allocation_identity_item' });
paymentAllocationSchema.index({ ledgerIdentity: 1, feeItemKey: 1, status: 1 }, { partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }, name: 'ix_payment_allocation_identity_item_status' });

paymentAllocationSchema.statics.assertTransactionReconciles = async function (transactionId, session) {
  const FeeTransaction = mongoose.model('FeeTransaction');
  const transaction = await FeeTransaction.findById(transactionId).session(session || null).lean();
  if (!transaction) throw new Error('Payment transaction not found');
  if (transaction.financialSchemaVersion !== 2 || transaction.amountUnit !== 'PAISE' || !transaction.ledgerIdentity) {
    throw new Error('V2 allocation reconciliation requires a versioned transaction with FinancialLedgerIdentity');
  }
  if (!Number.isSafeInteger(transaction.amountPaise)) throw new Error('Transaction has no authoritative amountPaise value');
  const match = { paymentTransaction: transaction._id, ledgerIdentity: transaction.ledgerIdentity, ledgerVersion: 'V2_PAISE', feeLedger: null, status: { $ne: 'REVERSED' } };
  let aggregate = this.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: '$allocatedAmountPaise' } } }]);
  if (session) aggregate = aggregate.session(session);
  const [result] = await aggregate;
  const allocated = result?.total || 0;
  if (!Number.isSafeInteger(allocated) || allocated !== transaction.amountPaise) {
    throw new Error(`Payment allocation mismatch: transaction=${transaction.amountPaise}, allocated=${allocated}`);
  }
  return true;
};

paymentAllocationSchema.statics.assertV2FeeItemNotOverallocated = async function (ledgerIdentityId, feeItemKey, session) {
  const match = { ledgerIdentity: ledgerIdentityId, feeItemKey };
  let aggregate = this.aggregate([
    { $match: match },
    { $group: {
      _id: null,
      allocated: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'ALLOCATED'] }, { $eq: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      reversed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'REVERSED'] }, { $ne: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      payableMin: { $min: '$payableAmountPaise' }, payableMax: { $max: '$payableAmountPaise' },
    } },
  ]);
  if (session) aggregate = aggregate.session(session);
  const [result] = await aggregate;
  if (!result) return true;
  const net = result.allocated - result.reversed;
  if (!Number.isSafeInteger(net) || net < 0 || result.payableMin !== result.payableMax || net > result.payableMax) {
    throw new Error('V2 fee item allocation exceeds its payable amount or has inconsistent allocation values');
  }
  return true;
};

paymentAllocationSchema.statics.assertFeeItemNotOverallocated = async function (feeLedgerId, feeItemKey, session) {
  const match = { feeLedger: feeLedgerId, feeItemKey };
  let aggregate = this.aggregate([
    { $match: match },
    { $group: {
      _id: null,
      allocated: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'ALLOCATED'] }, { $eq: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      reversed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'REVERSED'] }, { $ne: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
      payableMin: { $min: '$payableAmountPaise' },
      payableMax: { $max: '$payableAmountPaise' },
    } },
  ]);
  if (session) aggregate = aggregate.session(session);
  const [result] = await aggregate;
  if (!result) return true;
  const netAllocated = result.allocated - result.reversed;
  if (!Number.isSafeInteger(netAllocated) || netAllocated < 0 || result.payableMin !== result.payableMax || netAllocated > result.payableMax) {
    throw new Error(`Fee item over-allocation or inconsistent payable amount: netAllocated=${netAllocated}, payableRange=${result.payableMin}-${result.payableMax}`);
  }
  return true;
};

module.exports = mongoose.models.PaymentAllocation || mongoose.model('PaymentAllocation', paymentAllocationSchema);
