/**
 * Notes Routes
 *
 * Protected routes for Teacher Notes Creation Module
 * and Admin Notes Monitoring Center.
 */

const express = require('express');
const router = express.Router();

const { protect, authorize, isAdmin, isTeacher } = require('../middleware/auth');
const { noteImageUpload } = require('../middleware/noteUpload');
const noteController = require('../controllers/noteController');

router.use(protect);

// Context (role-aware)
router.get('/context', authorize('admin', 'teacher'), noteController.getNotesContext);

// Admin Monitoring Center
router.get('/admin/overview', isAdmin, noteController.getAdminNotesOverview);

// Teacher Notes Dashboard
router.get('/teacher/chapters', isTeacher, noteController.getTeacherChapters);

// Chapter CRUD & Workflow
router.post('/chapters', isTeacher, noteController.createChapter);
router.get('/chapters/:id', authorize('admin', 'teacher'), noteController.getChapterById);
router.put('/chapters/:id', isTeacher, noteController.updateChapter);
router.post('/chapters/:id/publish', isTeacher, noteController.publishChapter);
router.post('/chapters/:id/unpublish', authorize('admin', 'teacher'), noteController.unpublishChapter);
router.delete('/chapters/:id', authorize('admin', 'teacher'), noteController.deleteChapter);

// Attachments (private, magic-byte verified images only — PDF upload disabled)
router.post('/chapters/:id/upload-image', isTeacher, noteImageUpload, noteController.uploadNoteImage);

module.exports = router;
