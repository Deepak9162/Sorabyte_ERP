const axios = require('axios');
const fs = require('fs');
const path = require('path');
const WhatsAppOutbox = require('../models/WhatsAppOutbox');
const FeeTransaction = require('../models/FeeTransaction');
const Student = require('../models/Student');
const feeService = require('./feeService');
const logger = require('../utils/logger');

const MAX_BATCH_SIZE = 5;
const LOCK_TIMEOUT_MS = 5 * 60 * 1000;

const getConfig = () => {
  const version = process.env.WHATSAPP_GRAPH_API_VERSION;
  return {
    enabled: process.env.WHATSAPP_ENABLED === 'true',
    token: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
    templateName: process.env.WHATSAPP_FEE_TEMPLATE_NAME,
    language: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en',
    version,
  };
};

const isConfigured = () => {
  const config = getConfig();
  return config.enabled &&
    Boolean(config.token && config.phoneNumberId && config.templateName) &&
    /^v\d+\.\d+$/.test(config.version || '');
};

const normalizeWhatsAppNumber = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length === 10) return /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : null;
  if (digits.length === 11 && digits.startsWith('0') && !raw.startsWith('+')) {
    const nationalNumber = digits.slice(1);
    return /^[6-9]\d{9}$/.test(nationalNumber) ? `91${nationalNumber}` : null;
  }
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
};

const enqueueFeeReceipt = async (transaction, student) => {
  if (!student || student.whatsappConsent !== true || !student.whatsappConsentAt) {
    return { queued: false, reason: 'parent_consent_not_recorded' };
  }
  const paymentDate = transaction.paymentDate || transaction.createdAt || new Date();
  if (new Date(student.whatsappConsentAt) > new Date(paymentDate)) {
    return { queued: false, reason: 'consent_recorded_after_payment' };
  }

  const recipient = normalizeWhatsAppNumber(student.whatsappNumber);
  if (!recipient) {
    return { queued: false, reason: 'valid_whatsapp_number_missing' };
  }

  const className = student.class?.name || student.className || 'N/A';
  const payload = {
    studentName: student.fullName || 'Student',
    className: student.section ? `${className} - ${student.section}` : className,
    receiptNumber: transaction.receiptNumber || String(transaction._id),
    amount: Number(transaction.amount || 0),
    paymentDate: transaction.paymentDate || transaction.createdAt || new Date(),
    paymentMode: transaction.paymentMode || 'CASH',
    feeMonths: transaction.month || '',
    academicYear: transaction.academicYear || '',
  };

  try {
    const job = await WhatsAppOutbox.findOneAndUpdate(
      { paymentId: transaction._id, notificationType: 'fee_payment_receipt' },
      {
        $setOnInsert: {
          paymentId: transaction._id,
          studentId: student._id,
          notificationType: 'fee_payment_receipt',
          recipient,
          payload,
          status: 'queued',
          nextAttemptAt: new Date(Date.now() + 30 * 1000),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return { queued: true, jobId: job._id, status: job.status };
  } catch (error) {
    if (error.code === 11000) {
      const existing = await WhatsAppOutbox.findOne({ paymentId: transaction._id, notificationType: 'fee_payment_receipt' });
      if (existing) return { queued: true, jobId: existing._id, status: existing.status };
    }
    throw error;
  }
};

const ensureReceiptPdf = async (job) => {
  const fileName = `Receipt_${job.payload.receiptNumber}.pdf`;
  const dirPath = path.join(__dirname, '../uploads/receipts');
  const filePath = path.join(dirPath, fileName);

  try {
    const stat = await fs.promises.stat(filePath);
    if (stat.isFile() && stat.size > 0) return filePath;
  } catch (_) {
    // Receipt is generated below when it does not exist on this server instance.
  }

  await fs.promises.mkdir(dirPath, { recursive: true });
  const transaction = await FeeTransaction.findById(job.paymentId);
  if (!transaction) throw new Error('Payment transaction for WhatsApp receipt was not found');

  await new Promise((resolve, reject) => {
    const stream = fs.createWriteStream(filePath);
    stream.once('finish', resolve);
    stream.once('error', reject);
    feeService.generateFeeReceiptPDF(transaction._id, stream).catch(reject);
  });

  const stat = await fs.promises.stat(filePath);
  if (!stat.size) throw new Error('Generated fee receipt PDF is empty');
  return filePath;
};

const uploadPdfToWhatsApp = async (filePath, config) => {
  const fileBuffer = await fs.promises.readFile(filePath);
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([fileBuffer], { type: 'application/pdf' }), path.basename(filePath));

  const response = await axios.post(
    `https://graph.facebook.com/${config.version}/${config.phoneNumberId}/media`,
    form,
    { headers: { Authorization: `Bearer ${config.token}` }, timeout: 45000 }
  );
  if (!response.data?.id) throw new Error('WhatsApp media upload did not return a media ID');
  return response.data.id;
};

const sendFeeReceipt = async (job) => {
  const config = getConfig();
  if (!isConfigured()) throw new Error('WhatsApp Cloud API is not enabled or configured');

  // Re-check consent and destination immediately before sending. This also cancels queued
  // jobs if an administrator revokes consent or changes the parent's WhatsApp number.
  const currentStudent = await Student.findById(job.studentId).select('whatsappConsent whatsappNumber whatsappConsentAt');
  const currentRecipient = normalizeWhatsAppNumber(currentStudent?.whatsappNumber);
  if (!currentStudent || currentStudent.whatsappConsent !== true || !currentStudent.whatsappConsentAt || new Date(currentStudent.whatsappConsentAt) > new Date(job.payload.paymentDate) || currentRecipient !== job.recipient) {
    const consentError = new Error('Parent WhatsApp consent was revoked or the destination number changed');
    consentError.code = 'WHATSAPP_CONSENT_REVOKED';
    throw consentError;
  }

  const receiptPath = await ensureReceiptPdf(job);
  const mediaId = await uploadPdfToWhatsApp(receiptPath, config);

  const bodyParameters = [
    job.payload.studentName,
    `INR ${Number(job.payload.amount).toLocaleString('en-IN')}`,
    job.payload.receiptNumber,
    job.payload.className,
    job.payload.feeMonths || 'Fee payment',
    new Date(job.payload.paymentDate).toLocaleDateString('en-IN'),
    job.payload.paymentMode,
  ].map((text) => ({ type: 'text', text: String(text || 'N/A') }));

  const response = await axios.post(
    `https://graph.facebook.com/${config.version}/${config.phoneNumberId}/messages`,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: job.recipient,
      type: 'template',
      template: {
        name: config.templateName,
        language: { code: config.language },
        components: [
          {
            type: 'header',
            parameters: [{ type: 'document', document: { id: mediaId, filename: path.basename(receiptPath) } }],
          },
          { type: 'body', parameters: bodyParameters },
        ],
      },
    },
    { headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' }, timeout: 30000 }
  );

  const messageId = response.data?.messages?.[0]?.id;
  if (!messageId) throw new Error('WhatsApp API accepted no message ID');
  return messageId;
};

const claimNextJob = async () => {
  const now = new Date();
  return WhatsAppOutbox.findOneAndUpdate(
    {
      $or: [
        { status: 'queued', nextAttemptAt: { $lte: now } },
        { status: 'failed', $expr: { $lt: ['$attempts', '$maxAttempts'] }, nextAttemptAt: { $lte: now } },
        { status: 'processing', lockedAt: { $lte: new Date(now.getTime() - LOCK_TIMEOUT_MS) } },
      ],
    },
    { $set: { status: 'processing', lockedAt: now, lastError: '' }, $inc: { attempts: 1 } },
    { new: true, sort: { createdAt: 1 } }
  );
};

const processPendingJobs = async () => {
  if (!isConfigured()) return { processed: 0, skipped: true };

  let processed = 0;
  for (let i = 0; i < MAX_BATCH_SIZE; i += 1) {
    const job = await claimNextJob();
    if (!job) break;

    try {
      const providerMessageId = await sendFeeReceipt(job);
      await WhatsAppOutbox.updateOne(
        { _id: job._id, status: 'processing' },
        {
          $set: {
            status: 'sent',
            providerMessageId,
            sentAt: new Date(),
            lockedAt: null,
            lastError: '',
          },
        }
      );
    } catch (error) {
      if (error.code === 'WHATSAPP_CONSENT_REVOKED') {
        await WhatsAppOutbox.updateOne(
          { _id: job._id, status: 'processing' },
          { $set: { status: 'skipped', lockedAt: null, lastError: error.message } }
        );
        processed += 1;
        continue;
      }
      const attempts = job.attempts || 1;
      const retryDelayMs = Math.min(6 * 60 * 60 * 1000, 60 * 1000 * (2 ** Math.max(0, attempts - 1)));
      await WhatsAppOutbox.updateOne(
        { _id: job._id, status: 'processing' },
        {
          $set: {
            status: 'failed',
            lockedAt: null,
            nextAttemptAt: new Date(Date.now() + retryDelayMs),
            lastError: String(error.response?.data?.error?.message || error.message || 'WhatsApp delivery failed').slice(0, 1000),
          },
        }
      );
      logger.error(`WhatsApp fee receipt job ${job._id} failed (attempt ${attempts}): ${error.message}`);
    }
    processed += 1;
  }
  return { processed, skipped: false };
};

const processWebhookPayload = async (payload) => {
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const updates = [];
  const statusMap = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' };

  for (const entry of entries) {
    for (const change of (entry.changes || [])) {
      const statuses = change.value?.statuses || [];
      for (const item of statuses) {
        const mappedStatus = statusMap[item.status];
        if (!mappedStatus || !item.id) continue;
        const timestamp = item.timestamp ? new Date(Number(item.timestamp) * 1000) : new Date();
        const update = { status: mappedStatus, lockedAt: null };
        if (mappedStatus === 'sent') update.sentAt = timestamp;
        if (mappedStatus === 'delivered') update.deliveredAt = timestamp;
        if (mappedStatus === 'read') update.readAt = timestamp;
        if (mappedStatus === 'failed') {
          const errorText = (item.errors || []).map((e) => e.title || e.message || e.code).filter(Boolean).join('; ');
          update.lastError = (errorText || 'WhatsApp provider reported delivery failure').slice(0, 1000);
        }
        updates.push(WhatsAppOutbox.updateOne({ providerMessageId: item.id }, { $set: update }));
      }
    }
  }

  if (updates.length) await Promise.all(updates);
  return { updated: updates.length };
};

const reconcileRecentPayments = async () => {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const transactions = await FeeTransaction.find({
    status: 'Paid',
    amountUnit: { $ne: 'PAISE' },
    financialSchemaVersion: { $ne: 2 },
    createdAt: { $gte: since },
  })
    .sort({ createdAt: 1 })
    .limit(500)
    .populate({ path: 'student', populate: { path: 'class', select: 'name' } });

  if (!transactions.length) return { scanned: 0, queued: 0 };
  const paymentIds = transactions.map((transaction) => transaction._id);
  const existingIds = await WhatsAppOutbox.distinct('paymentId', { paymentId: { $in: paymentIds } });
  const existing = new Set(existingIds.map((id) => String(id)));
  let queued = 0;

  for (const transaction of transactions) {
    if (existing.has(String(transaction._id)) || !transaction.student) continue;
    const result = await enqueueFeeReceipt(transaction, transaction.student);
    if (result.queued) queued += 1;
  }
  return { scanned: transactions.length, queued };
};

const getNotificationStatus = async (paymentId) => {
  return WhatsAppOutbox.findOne({ paymentId, notificationType: 'fee_payment_receipt' })
    .select('status recipient attempts maxAttempts providerMessageId sentAt deliveredAt readAt lastError createdAt updatedAt')
    .lean();
};

module.exports = {
  enqueueFeeReceipt,
  processPendingJobs,
  reconcileRecentPayments,
  getNotificationStatus,
  processWebhookPayload,
  isConfigured,
  normalizeWhatsAppNumber,
};
