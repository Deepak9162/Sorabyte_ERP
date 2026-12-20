const express = require('express');
const router = express.Router();
const { protect, isAdmin } = require('../middleware/auth');
const controller = require('../controllers/billingAuthorityController');

router.use(protect, isAdmin);
router.get('/overview', controller.overview);
router.post('/eligibility/preview', controller.assess);
router.post('/legacy/register/preview', controller.previewLegacyRegistration);
router.post('/legacy/register', controller.registerLegacyPrimary);
router.get('/history', controller.history);
router.post('/transition/preview', controller.preview);
router.post('/transition', controller.transition);

module.exports = router;
