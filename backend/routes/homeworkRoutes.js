/**
 * Homework Routes
 * 
 * Express routes for Homework Management Module.
 */

const express = require('express');
const router = express.Router();

const { protect, authorize, isAdmin, isTeacher } = require('../middleware/auth');
const { requireClassReadAccess } = require('../middleware/authPolicy');
const homeworkUpload = require('../middleware/homeworkUpload');
const homeworkController = require('../controllers/homeworkController');

// All routes require authentication
router.use(protect);

// Shared / General routes
router.get('/dashboard-summary', authorize('admin', 'teacher'), homeworkController.getDashboardSummary);
router.get('/consolidated', requireClassReadAccess('classId', 'query'), homeworkController.getConsolidatedHomework);

// Teacher & Shared routes
router.post('/', isTeacher, homeworkUpload, homeworkController.createHomework);
router.get('/teacher/assigned-options', isTeacher, homeworkController.getTeacherAssignedOptions);
router.get('/teacher/my-homework', isTeacher, homeworkController.getTeacherMyHomework);
router.put('/:id', isTeacher, homeworkUpload, homeworkController.updateTeacherHomework);
router.delete('/:id', authorize('admin', 'teacher'), homeworkController.deleteTeacherHomework);

// Class Incharge / Class Teacher routes
router.get('/class-teacher/consolidated', isTeacher, homeworkController.getClassTeacherConsolidatedHomework);
router.get('/incharge/class-homework', isTeacher, homeworkController.getInchargeClassHomework);
router.put('/incharge/:id/status', isTeacher, homeworkController.inchargeApproveOrReject);

// Admin routes
router.get('/admin/all', isAdmin, homeworkController.getAllAdminHomework);
router.put('/admin/bulk-status', isAdmin, homeworkController.adminBulkStatusUpdate);
router.put('/admin/:id/status', isAdmin, homeworkController.adminApproveOrReject);

module.exports = router;
