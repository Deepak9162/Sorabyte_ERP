/**
 * Fee Management Routes
 * 
 * Secured for Admin and Staff.
 */

const express = require('express');
const router = express.Router();
const { 
  getFeeDetails, 
  recordPayment,
  getWhatsAppNotificationStatus,
  downloadReceipt,
  getStudentFeesByMonth,
  getPendingFeesStudents,
  getMonthlyFinancialSummary,
  getLegacyDashboard,
  updateTransportFee,
  getFeeReport,
  addCustomFee,
  deleteCustomFee,
  getFeeWaiverStudents,
  createFeeWaiver,
  deactivateFeeWaiver,
  reverseLegacyPayment,
} = require('../controllers/feeController');
const { protect, isAdmin } = require('../middleware/auth');

// Protect all routes
router.use(protect);

// Isolated Read-Only Fee Report Endpoint
router.get('/reports', getFeeReport);

// GET /api/fees/student/:studentId → Month-wise fee status
router.get('/student/:studentId', getStudentFeesByMonth);

router.get('/receipt/:transactionId', downloadReceipt);
router.get('/whatsapp-status/:transactionId', getWhatsAppNotificationStatus);

router.get('/pending-students', getPendingFeesStudents);

router.get('/monthly-summary', getMonthlyFinancialSummary);

router.use(isAdmin); // Restrict to admin role for direct financial edits
router.get('/legacy-dashboard', getLegacyDashboard);
router.post('/legacy-transactions/:transactionId/reverse', reverseLegacyPayment);
router.get('/waivers', getFeeWaiverStudents);
router.post('/waivers', createFeeWaiver);
router.patch('/waivers/:waiverId/deactivate', deactivateFeeWaiver);

// Custom Fee routes (Admin restricted)
router.post('/custom', addCustomFee);
router.delete('/custom/:studentId/:customFeeId', deleteCustomFee);

// Fetch summary using classId and rollNumber
router.get('/:classId/:rollNumber', getFeeDetails);

// Post a new payment
router.post('/pay', recordPayment);

// Update student transport fee
router.put('/student/:studentId/transport-fee', updateTransportFee);

module.exports = router;
