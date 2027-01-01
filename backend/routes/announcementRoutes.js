const express = require('express');
const router = express.Router();
const { getLatestAnnouncement, postAnnouncement, getTeacherAnnouncementFeed, getTeacherAnnouncementUnreadCount, markTeacherAnnouncementRead } = require('../controllers/announcementController');
const { protect, authorize, isAdmin, isTeacher } = require('../middleware/auth');

// Apply protection to all routes
router.use(protect);

// Shared route: admin and teacher can see the latest staff announcement (students use /api/student/me/announcements)
router.get('/latest', authorize('admin', 'teacher'), getLatestAnnouncement);

// Teacher-only, read-only feed and per-teacher read receipts.
router.get('/feed', isTeacher, getTeacherAnnouncementFeed);
router.get('/unread-count', isTeacher, getTeacherAnnouncementUnreadCount);
router.put('/:id/read', isTeacher, markTeacherAnnouncementRead);

// Admin-only route: only admins can post announcements
router.post('/', isAdmin, postAnnouncement);

module.exports = router;
