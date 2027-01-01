/**
 * Examination & Marksheet Routes
 *
 * Defines RESTful endpoints for Exam management, Subject Configuration,
 * Single & Bulk Marks Entry, Class Monthly Reports, and Individual Student Marksheet Data.
 *
 * Security policy:
 * - All routes require authentication.
 * - Admins have full authorized access.
 * - Teachers may access ONLY exams, marks, results, admit cards, and marksheets
 *   for classes/subjects assigned to them in the backend database.
 */

const express = require('express');
const router = express.Router();

const examController = require('../controllers/examController');
const marksheetController = require('../controllers/marksheetController');
const { protect, authorize, isAdmin } = require('../middleware/auth');
const { verifyExamTeacherAccess } = require('../middleware/examTeacherAuth');
const {
  requireStudentReadAccess,
  requireExamReadAccess,
  requireStudentAndExamReadAccess,
} = require('../middleware/authPolicy');

const multer = require('multer');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
});

// All exam routes require authentication
router.use(protect);

// ──────────────────────────────────────────────
// Filter Options & Roster Loading Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.get('/options', authorize('admin', 'teacher'), examController.getMarksEntryOptions);
router.get('/applicability/students', verifyExamTeacherAccess('query', null), examController.getApplicabilityStudents);
router.get('/roster', verifyExamTeacherAccess('query', 'query'), marksheetController.getClassSubjectRoster);

// ──────────────────────────────────────────────
// Marks Correction & Rechecking Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.post('/correction-requests', authorize('admin', 'teacher'), marksheetController.createCorrectionRequest);
router.get('/correction-requests', authorize('admin', 'teacher'), marksheetController.getCorrectionRequests);
router.post('/correction-requests/:id/approve', isAdmin, marksheetController.approveCorrectionRequest);
router.post('/correction-requests/:id/reject', isAdmin, marksheetController.rejectCorrectionRequest);
router.post('/correction-requests/:id/cancel', authorize('admin', 'teacher'), marksheetController.cancelCorrectionRequest);

// ──────────────────────────────────────────────
// Marks Entry & Management Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.patch('/marks/applicability', verifyExamTeacherAccess('body', 'body'), marksheetController.updateStudentSubjectApplicability);
router.post('/marks', verifyExamTeacherAccess('body', 'body'), marksheetController.enterSingleMark);
router.post('/marks/bulk', verifyExamTeacherAccess('body', null), marksheetController.bulkEnterMarks);
router.get('/marks/template', verifyExamTeacherAccess('query', 'query'), marksheetController.generateMarksTemplate);
router.post('/marks/import/validate', upload.single('file'), verifyExamTeacherAccess('body', 'body'), marksheetController.validateMarksImport);
router.get('/marks/student/:studentId', requireStudentReadAccess('studentId'), marksheetController.getStudentMarks);
router.get('/marks/class/:classId/exam/:examId', verifyExamTeacherAccess('params', null), marksheetController.getClassMarks);

// ──────────────────────────────────────────────
// Results & Marksheet Reporting Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.get('/results/monthly/class/:classId/exam/:examId', verifyExamTeacherAccess('params', null), marksheetController.getMonthlyClassResult);
router.get('/results/student/:studentId/exam/:examId', requireStudentAndExamReadAccess('studentId', 'examId'), marksheetController.getStudentResult);

// ──────────────────────────────────────────────
// Streaming PDF Generation Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.get('/marksheets/student/:studentId/:examId/pdf', requireStudentAndExamReadAccess('studentId', 'examId'), marksheetController.generateStudentMarksheetPdf);
router.get('/results/monthly/class/:classId/exam/:examId/pdf', verifyExamTeacherAccess('params', null), marksheetController.generateClassMonthlyResultPdf);
router.get('/marksheets/class/:classId/:examId/bulk-data', verifyExamTeacherAccess('params', null), marksheetController.getBulkClassMarksheetData);
router.get('/marksheets/class/:classId/:examId/bulk-pdf', verifyExamTeacherAccess('params', null), marksheetController.generateBulkClassMarksheetPdf);

// ──────────────────────────────────────────────
// Academic History & Promotion Readiness Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.get('/students/:studentId/academic-history', requireStudentReadAccess('studentId'), marksheetController.getStudentAcademicHistory);
router.get('/promotion-readiness/class/:classId/exam/:examId', isAdmin, marksheetController.getPromotionReadiness);

// ──────────────────────────────────────────────
// Remarks & Co-Scholastic Routes (STATIC FIRST)
// ──────────────────────────────────────────────
router.post('/remarks/bulk', verifyExamTeacherAccess('body', null), marksheetController.bulkSaveTeacherRemarks);
router.post('/co-scholastic/bulk', verifyExamTeacherAccess('body', null), marksheetController.bulkSaveCoScholasticGrades);

// ──────────────────────────────────────────────
// Base Exam CRUD Routes (STATIC / FIRST)
// ──────────────────────────────────────────────
router.post('/monthly', verifyExamTeacherAccess('body', 'body'), examController.createMonthlyExam);
router.post('/', isAdmin, examController.createExam);
router.get('/', authorize('admin', 'teacher'), examController.getAllExams);

// ──────────────────────────────────────────────
// Exam Parameterized Routes (/:id AT THE END)
// ──────────────────────────────────────────────
router.get('/:id/management-info', isAdmin, examController.getExamManagementInfo);
router.get('/:id', requireExamReadAccess('id'), examController.getExamById);
router.put('/:id', isAdmin, examController.updateExam);
router.delete('/:id', isAdmin, examController.deleteExam);
router.post('/:id/subjects', isAdmin, examController.configureExamSubjects);
router.post('/:id/finalize', isAdmin, examController.finalizeExamResult);
router.post('/:id/publish', isAdmin, examController.publishExamResult);
router.post('/:id/reopen', isAdmin, examController.reopenExamResult);
router.get('/:id/analytics', verifyExamTeacherAccess('params', 'query'), examController.getExamAnalytics);
router.get('/:id/readiness', requireExamReadAccess('id'), examController.checkExamReadiness);
router.post('/:id/copy-config', isAdmin, examController.copyExamConfiguration);
router.get('/:id/schedule', requireExamReadAccess('id'), examController.getExamSchedule);
router.post('/:id/schedule', isAdmin, examController.saveExamSchedule);
router.post('/:id/schedule/publish', isAdmin, examController.publishExamSchedule);
router.get('/:id/date-sheet/pdf', requireExamReadAccess('id'), examController.generateDateSheetPdf);
router.get('/:id/admit-cards/pdf', requireExamReadAccess('id'), examController.generateBulkAdmitCardsPdf);

// ──────────────────────────────────────────────
// Result Versioning & Audit History Routes (/:id SUBPATHS AT THE END)
// ──────────────────────────────────────────────
router.get('/:id/student/:studentId/versions', requireStudentAndExamReadAccess('studentId', 'id'), marksheetController.getResultVersionHistory);
router.get('/:id/student/:studentId/versions/:version', requireStudentAndExamReadAccess('studentId', 'id'), marksheetController.getStudentResultByVersion);
router.get('/:id/student/:studentId/versions/:version/pdf', requireStudentAndExamReadAccess('studentId', 'id'), marksheetController.generateVersionPdf);

module.exports = router;
