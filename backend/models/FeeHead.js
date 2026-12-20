const mongoose = require('mongoose');

const feeHeadSchema = new mongoose.Schema({
  instituteKey: { type: String, trim: true, required: true, default: 'default' },
  name: { type: String, trim: true, required: true },
  code: { type: String, trim: true, uppercase: true, required: true },
  category: {
    type: String,
    enum: ['TUITION', 'ADMISSION', 'EXAMINATION', 'TRANSPORT', 'DEVELOPMENT', 'LIBRARY', 'SPORTS', 'CUSTOM', 'OTHER'],
    default: 'OTHER',
    required: true,
  },
  description: { type: String, trim: true, default: '' },
  isActive: { type: Boolean, default: true, index: true },
  frequency: { type: String, enum: ['RECURRING', 'ONE_TIME'], required: true, default: 'RECURRING' },
  isMandatory: { type: Boolean, default: true },
  applicabilityRules: {
    classes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Class' }],
    sections: [{ type: String, trim: true }],
    studentStatuses: [{ type: String, trim: true }],
    transportModes: [{ type: String, trim: true }],
    admissionTypes: [{ type: String, trim: true }],
    custom: { type: mongoose.Schema.Types.Mixed, default: null },
  },
}, { timestamps: true });

feeHeadSchema.index({ instituteKey: 1, code: 1 }, { unique: true, name: 'uq_fee_head_code_per_institute' });
feeHeadSchema.index({ instituteKey: 1, isActive: 1, category: 1 });

module.exports = mongoose.models.FeeHead || mongoose.model('FeeHead', feeHeadSchema);
