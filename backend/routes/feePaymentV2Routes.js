const express = require('express');
const router = express.Router();
const { protect, isAdmin } = require('../middleware/auth');
const controller = require('../controllers/feePaymentV2Controller');
const reports = require('../controllers/feeReportsV2Controller');

router.use(protect, isAdmin);

router.get('/status', controller.getStatus);
router.get('/ledger-classification/:studentId/:academicSessionId', controller.getStudentLedgerClassification);
router.post('/custom-fees/preview', controller.previewCustomFee);
router.post('/custom-fees', controller.createCustomFee);
router.post('/custom-fees/:studentId/:academicSessionId/:itemKey/cancel', controller.cancelCustomFee);
router.get('/ledger/:studentId/:academicSessionId', controller.getStudentLedger);
router.post('/preview', controller.previewPayment);
router.post('/collect', controller.recordPayment);
router.get('/history/:studentId/:academicSessionId', controller.getStudentHistory);
router.get('/activity/:studentId/:academicSessionId', controller.getStudentActivity);
router.get('/payment/:reference', controller.findPaymentByReference);
router.get('/receipt/:receiptNumber/pdf', controller.downloadReceiptPdf);
router.get('/receipt/:receiptNumber', controller.findReceipt);
router.get('/reversals', controller.listReversals);
router.post('/reversals/preview', controller.previewReversal);
router.post('/reversals', controller.requestReversal);
router.get('/reports/dashboard', reports.dashboard);
router.get('/reports/collection-summary', reports.collectionSummary);
router.get('/reports/monthly-collection', reports.monthlyCollection);
router.get('/reports/outstanding', reports.outstanding);
router.get('/reports/allocations', reports.allocations);
router.post('/reversals/:reversalId/approve', controller.approveReversal);
router.post('/reversals/:reversalId/reject', controller.rejectReversal);

module.exports = router;
