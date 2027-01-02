/**
 * Fee Management Routes
 *
 * Security policy:
 * - Public ONLY: GET /receipt/:transactionId/share (HMAC-SHA256 signed + expiring link for WhatsApp receipts)
 * - ALL other financial reports, ledgers, receipts, share-link minting, waivers, and payments: ADMIN ONLY.
 *   (Teachers must never view or modify student fee information.)
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const receiptVerifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 20 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many verification attempts. Please wait a minute and try again.',
  },
});
const {
  getFeeDetails,
  recordPayment,
  getWhatsAppNotificationStatus,
  downloadReceipt,
  getReceiptShareLink,
  downloadSharedReceipt,
  getReceiptVerifyQr,
  verifyReceiptToken,
  getStudentFeesByMonth,
  getPendingFeesStudents,
  getDueLedger,
  getMonthlyFinancialSummary,
  updateTransportFee,
  getFeeReport,
  addCustomFee,
  deleteCustomFee,
  getFeeWaiverStudents,
  createFeeWaiver,
  deactivateFeeWaiver,
  waiveMonths,
  reverseReceipt,
} = require('../controllers/feeController');
const { protect, isAdmin } = require('../middleware/auth');

// Public signed receipt PDF link (HMAC-SHA256 + expiry — used for direct WhatsApp sharing)
router.get('/receipt/:transactionId/share', downloadSharedReceipt);

// Public live fee receipt QR verification (token in POST body — rate-limited, no-store)
router.post('/verify-receipt', receiptVerifyLimiter, verifyReceiptToken);

// All remaining fee routes require authenticated Administrator role
router.use(protect);
router.use(isAdmin);

// Read-only fee reports & summaries (Admin only)
router.get('/reports', getFeeReport);
router.get('/student/:studentId', getStudentFeesByMonth);
router.get('/receipt/:transactionId/share-link', getReceiptShareLink);
router.get('/receipt/:transactionId/verify-qr', getReceiptVerifyQr);
router.get('/receipt/:transactionId', downloadReceipt);
router.get('/whatsapp-status/:transactionId', getWhatsAppNotificationStatus);
router.get('/pending-students', getPendingFeesStudents);
router.get('/due-ledger', getDueLedger);
router.get('/monthly-summary', getMonthlyFinancialSummary);

// Waiver management (Admin only)
router.get('/waivers', getFeeWaiverStudents);
router.post('/waivers', createFeeWaiver);
router.patch('/waivers/:waiverId/deactivate', deactivateFeeWaiver);
router.post('/waive-months', waiveMonths);

// Custom Fee routes (Admin only)
router.post('/custom', addCustomFee);
router.delete('/custom/:studentId/:customFeeId', deleteCustomFee);

// Fetch summary using classId and rollNumber (Admin only)
router.get('/:classId/:rollNumber', getFeeDetails);

// Post a new payment (Admin only)
router.post('/pay', recordPayment);

// Atomic receipt reversal (Admin only, preserves immutable audit record)
router.post('/receipt/:transactionId/reverse', reverseReceipt);

// Update student transport fee (Admin only)
router.put('/student/:studentId/transport-fee', updateTransportFee);

module.exports = router;
