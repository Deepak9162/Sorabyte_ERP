/**
 * Student Portal Routes (Strictly Self-Scoped Read-Only)
 *
 * All endpoints require:
 * 1. Valid non-revoked JWT (`protect`)
 * 2. `role === 'student'` (`isStudent`)
 * 3. Active linked Student document matching `User.loginId === Student.studentId` (`requireStudentSelf`)
 *
 * No route accepts a client-supplied `studentId` or `classId`.
 */

const express = require('express');
const router = express.Router();
const { protect, isStudent } = require('../middleware/auth');
const { requireStudentSelf } = require('../middleware/authPolicy');
const studentPortalController = require('../controllers/studentPortalController');

router.use(protect, isStudent, requireStudentSelf);

router.get('/me/profile', studentPortalController.getMyProfile);
router.get('/me/attendance', studentPortalController.getMyAttendance);

router.get('/me/homework', studentPortalController.getMyHomework);
router.get('/me/homework/:id/attachment', studentPortalController.downloadMyHomeworkAttachment);

router.get('/me/timetable', studentPortalController.getMyTimetable);
router.get('/me/timetable/pdf', studentPortalController.downloadMyTimetablePdf);

router.get('/me/exams', studentPortalController.getMyExams);
router.get('/me/exams/:examId/date-sheet/pdf', studentPortalController.downloadMyDateSheetPdf);
router.get('/me/exams/:examId/admit-card/pdf', studentPortalController.downloadMyAdmitCardPdf);

router.get('/me/results', studentPortalController.getMyPublishedResults);
router.get('/me/results/:examId', studentPortalController.getMyResultByExam);
router.get('/me/results/:examId/pdf', studentPortalController.downloadMyResultPdf);

router.get('/me/id-card', studentPortalController.getMyIdCard);
router.get('/me/announcements', studentPortalController.getMyAnnouncements);

router.get('/me/fees', studentPortalController.getMyFees);
router.get('/me/notes', studentPortalController.getMyNotes);
router.get('/me/notes/media/:filename', studentPortalController.downloadMyNoteMedia);

module.exports = router;
