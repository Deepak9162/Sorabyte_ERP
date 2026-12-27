const express = require('express');
const router = express.Router();
const { getLatestAnnouncement, postAnnouncement, getTeacherAnnouncementFeed, getTeacherAnnouncementUnreadCount, markTeacherAnnouncementRead } = require('../controllers/announcementController');
const { protect, isAdmin, isTeacher } = require('../middleware/auth');

// Apply protection to all routes
router.use(protect);

// Shared route: both admin and teacher can see the latest announcement
router.get('/latest', getLatestAnnouncement);

// Teacher-only, read-only feed and per-teacher read receipts.
router.get('/feed', isTeacher, getTeacherAnnouncementFeed);
router.get('/unread-count', isTeacher, getTeacherAnnouncementUnreadCount);
router.put('/:id/read', isTeacher, markTeacherAnnouncementRead);

// Admin-only route: only admins can post announcements
router.post('/', isAdmin, postAnnouncement);

module.exports = router;
