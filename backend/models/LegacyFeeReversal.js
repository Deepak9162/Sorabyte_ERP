const mongoose = require('mongoose');

const legacyFeeReversalSchema = new mongoose.Schema({
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeTransaction', required: true, unique: true, immutable: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  feeLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeLedger', required: true, immutable: true },
  academicYear: { type: String, required: true, immutable: true },
  amount: { type: Number, required: true, min: 0.01, immutable: true },
  reason: { type: String, required: true, trim: true, minlength: 8, maxlength: 500, immutable: true },
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reversedAt: { type: Date, required: true, default: Date.now, immutable: true },
  allocationSnapshot: { type: [mongoose.Schema.Types.Mixed], required: true, immutable: true },
}, { timestamps: true, strict: 'throw' });

module.exports = mongoose.models.LegacyFeeReversal || mongoose.model('LegacyFeeReversal', legacyFeeReversalSchema);
