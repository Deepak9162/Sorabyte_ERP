const express = require('express');
const router = express.Router();
const { protect, isAdmin } = require('../middleware/auth');
const controller = require('../controllers/feeReliefV2Controller');

router.use(protect, isAdmin);

router.get('/status', controller.getStatus);
router.post('/waivers/preview', controller.previewWaiver);
router.post('/waivers', controller.createWaiver);
router.get('/waivers', controller.listWaivers);
router.get('/waivers/:waiverId', controller.getWaiver);
router.post('/waivers/:waiverId/submit', controller.submitWaiver);
router.post('/waivers/:waiverId/approve', controller.approveWaiver);
router.post('/waivers/:waiverId/reject', controller.rejectWaiver);
router.post('/waivers/:waiverId/cancel', controller.cancelWaiver);
router.get('/students/:studentId/history', controller.studentHistory);
router.get('/reports', controller.report);

router.post('/settlements', controller.createSettlement);
router.get('/settlements', controller.listSettlements);
router.post('/settlements/:settlementId/submit', controller.submitSettlement);
router.post('/settlements/:settlementId/approve', controller.approveSettlement);
router.post('/settlements/:settlementId/reject', controller.rejectSettlement);
router.post('/settlements/:settlementId/cancel', controller.cancelSettlement);
router.get('/adjustments', controller.adjustmentHistory);

module.exports = router;
