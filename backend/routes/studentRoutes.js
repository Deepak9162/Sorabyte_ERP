/**
 * Student Routes
 *
 * RESTful CRUD endpoints for the Student resource.
 * Security policy:
 * - Admin: Full authorized access to all students.
 * - Teacher: Read-only access ONLY to students in their assigned classes
 *   (Aadhaar and fee details stripped server-side).
 * - Unauthenticated / unauthorized requests are rejected with 401 / 403.
 */

const express = require('express');
const router = express.Router();
const {
  getAllStudents,
  getStudentById,
  getStudentProfile,
  updateStudentWhatsAppContact,
  createStudent,
  updateStudent,
  deleteStudent,
  permanentlyDeleteStudent,
  getLatestAdmissionStats,
  getNextRollNumberPreview,
  bulkMigrateStudents,
} = require('../controllers/studentController');

const { studentPhotoUpload } = require('../middleware/upload');
const { protect, authorize, isAdmin } = require('../middleware/auth');
const { requireStudentReadAccess } = require('../middleware/authPolicy');

// All student endpoints require authentication
router.use(protect);

// Static endpoints registered before /:id to avoid ObjectId casting.
router.get('/roll-number/next', isAdmin, getNextRollNumberPreview);
router.get('/fee-waivers', isAdmin, getAllStudents);
router.get('/stats/latest-admission', isAdmin, getLatestAdmissionStats);
router.post('/create', isAdmin, studentPhotoUpload, createStudent);
router.put('/bulk-migrate', isAdmin, bulkMigrateStudents);

// Collection endpoints
// GET: Admin sees all; Teacher sees assigned classes only (read-only, sanitized)
// POST: Admin only
router
  .route('/')
  .get(authorize('admin', 'teacher'), getAllStudents)
  .post(isAdmin, studentPhotoUpload, createStudent);

// WhatsApp contact/consent can only be managed by an authenticated administrator.
router.patch('/:id/whatsapp-contact', isAdmin, updateStudentWhatsAppContact);

// Student profile (Admin: full, Teacher: assigned class read-only, no Aadhaar/fees)
router.get('/:studentId/profile', requireStudentReadAccess('studentId'), getStudentProfile);

// Permanent delete (Admin only)
router.delete('/:id/permanent', isAdmin, permanentlyDeleteStudent);

// Individual student record
router
  .route('/:id')
  .get(requireStudentReadAccess('id'), getStudentById)
  .put(isAdmin, studentPhotoUpload, updateStudent)
  .delete(isAdmin, deleteStudent);

module.exports = router;
