/**
 * Admin Routes
 * 
 * All routes here require Admin privileges.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const credentialResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests. Please try again later.' },
});
const { 
  createClass,
  updateClass,
  deleteClass,
  createTeacher,
  createStudent, 
  getStudentsByClass, 
  getAllClasses,
  getClassSummary,
  getClassAttendanceReport,
  getStudentAttendanceReport,
  getStudentAttendanceAnalysis,
  getDashboardStats,
  getTodayCollectionStats,
  getStaffCredentials,
  resetStaffPassword,
  getAttendanceAnalytics,
  listStudentAccounts,
  provisionStudentAccount,
  resetStudentPassword,
  updateStudentAccountStatus,
  bulkProvisionClassStudents,
  bulkResetClassPasswords,
} = require('../controllers/adminController');
const { protect, authorize, isAdmin } = require('../middleware/auth');
const {
  requireClassReadAccess,
  requireStudentReadAccess,
} = require('../middleware/authPolicy');

// Apply protection to all routes
router.use(protect);

// Admin-only routes middleware
const adminOnly = isAdmin;
// Shared (Admin + Teacher) routes middleware
const sharedAccess = authorize('admin', 'teacher');

// Stats route (Admin only)
router.get('/stats', adminOnly, getDashboardStats);
router.get('/today-collection', adminOnly, getTodayCollectionStats);


// Attendance Analytics route (Admin only)
router.get('/attendance-analytics', adminOnly, getAttendanceAnalytics);

// Class routes (Shared access for viewing, Admin only for mutations)
router.post('/classes', adminOnly, createClass);
router.get('/classes', sharedAccess, getAllClasses);
router.put('/classes/:id', adminOnly, updateClass);
router.delete('/classes/:id', adminOnly, deleteClass);
router.get('/classes/:classId/students', sharedAccess, getStudentsByClass);
router.get('/classes/:id/summary', adminOnly, getClassSummary);

// Resource creation routes (Admin only — teachers must use admission requests workflow)
router.post('/teachers', adminOnly, createTeacher);
router.post('/students', adminOnly, createStudent);

// Staff credentials management (Admin only)
router.get('/staff-credentials', adminOnly, getStaffCredentials);
router.post('/staff-credentials/reset-password', adminOnly, credentialResetLimiter, resetStaffPassword);

// Student login account provisioning & lifecycle (Admin only — reuses Student.studentId)
router.get('/student-accounts', adminOnly, listStudentAccounts);
router.post('/student-accounts/bulk-provision', adminOnly, credentialResetLimiter, bulkProvisionClassStudents);
router.post('/student-accounts/bulk-reset', adminOnly, credentialResetLimiter, bulkResetClassPasswords);
router.post('/student-accounts/:studentId/provision', adminOnly, credentialResetLimiter, provisionStudentAccount);
router.post('/student-accounts/:studentId/reset-password', adminOnly, credentialResetLimiter, resetStudentPassword);
router.patch('/student-accounts/:studentId/status', adminOnly, credentialResetLimiter, updateStudentAccountStatus);

// Analytics routes (Admin or assigned Class/Subject Teacher only)
router.get('/attendance/class/:classId', requireClassReadAccess('classId', 'params'), getClassAttendanceReport);
router.get('/attendance/student/:studentId', requireStudentReadAccess('studentId'), getStudentAttendanceReport);
router.get('/attendance/analysis/student/:studentId', requireStudentReadAccess('studentId'), getStudentAttendanceAnalysis);

module.exports = router;
