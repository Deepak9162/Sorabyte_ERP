const express = require('express');
const router = express.Router();
const { protect, isAdmin } = require('../middleware/auth');
const controller = require('../controllers/financialSetupController');

router.use(protect, isAdmin);

router.get('/sessions', controller.listSessions);
router.post('/sessions', controller.createSession);
router.patch('/sessions/:sessionId', controller.updateSession);
router.post('/sessions/:sessionId/activate', controller.activateSession);
router.post('/sessions/:sessionId/close', controller.closeSession);

router.get('/fee-heads', controller.listFeeHeads);
router.post('/fee-heads', controller.createFeeHead);
router.patch('/fee-heads/:feeHeadId', controller.updateFeeHead);

router.get('/structures', controller.listStructures);
router.post('/structures/preview', controller.previewStructure);
router.post('/structures', controller.saveStructures);

router.get('/assignments', controller.listAssignments);
router.get('/assignments/student/:studentId/session/:sessionId', controller.getStudentAssignment);
router.post('/assignments', controller.createAssignment);
router.post('/assignments/bulk', controller.bulkAssign);
router.get('/transport', controller.listTransport);
router.post('/transport', controller.saveTransport);

router.post('/billing/preview', controller.previewBilling);
router.post('/billing/generate', controller.generateLedger);
router.get('/ledger/student/:studentId/session/:sessionId', controller.getStudentLedger);
router.get('/ledger/class/:classId/session/:sessionId', controller.getClassSummary);

module.exports = router;
