const express = require('express');
const router = express.Router();
const timetableController = require('../controllers/timetableController');
const { protect, authorize, isTeacher } = require('../middleware/auth');

// All staff timetable routes use explicit role allowlists (students use /api/student/me/timetable)
router.use(protect);

router.get('/class/:classId', authorize('admin', 'teacher'), timetableController.getTimetableByClass);
router.get('/download/:classId', authorize('admin', 'teacher'), timetableController.downloadTimetable);
router.get('/teacher/assigned-classes', isTeacher, timetableController.getTeacherAssignedClasses);


// Admin only routes
// Note: In server.js we can mount this at /api/admin/timetable
// But for the class-wise fetch, it's at /api/timetable/class
// So we might need two separate registrations or just one and use careful paths.

module.exports = router;
