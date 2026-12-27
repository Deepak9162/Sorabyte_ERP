const mongoose = require('mongoose');

const whatsappOutboxSchema = new mongoose.Schema({
  paymentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FeeTransaction',
    required: true,
    immutable: true,
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student',
    required: true,
    immutable: true,
  },
  notificationType: {
    type: String,
    enum: ['fee_payment_receipt'],
    default: 'fee_payment_receipt',
    required: true,
    immutable: true,
  },
  recipient: { type: String, required: true, trim: true },
  payload: {
    studentName: { type: String, required: true },
    className: { type: String, default: 'N/A' },
    receiptNumber: { type: String, required: true },
    amount: { type: Number, required: true },
    paymentDate: { type: Date, default: Date.now },
    paymentMode: { type: String, default: 'CASH' },
    feeMonths: { type: String, default: '' },
    academicYear: { type: String, default: '' },
  },
  status: {
    type: String,
    enum: ['queued', 'processing', 'sent', 'delivered', 'read', 'failed', 'skipped'],
    default: 'queued',
    index: true,
  },
  attempts: { type: Number, default: 0, min: 0 },
  maxAttempts: { type: Number, default: 5, min: 1 },
  nextAttemptAt: { type: Date, default: Date.now, index: true },
  lockedAt: { type: Date, default: null },
  providerMessageId: { type: String, default: '', index: true },
  sentAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
  lastError: { type: String, default: '' },
}, { timestamps: true });

whatsappOutboxSchema.index({ paymentId: 1, notificationType: 1 }, { unique: true });
whatsappOutboxSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });

module.exports = mongoose.model('WhatsAppOutbox', whatsappOutboxSchema);
