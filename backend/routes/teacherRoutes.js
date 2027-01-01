/**
 * Teacher Routes
 * 
 * RESTful CRUD endpoints for the Teacher resource.
 */

const express = require('express');
const router = express.Router();
const {
  getAllTeachers,
  getTeacherById,
  createTeacher,
  updateTeacher,
  deleteTeacher,
  getTeacherDashboardStats,
  getMyClass,
  getMyProfile,
  updateMyPhoto,
} = require('../controllers/teacherController');
const { protect, authorize, isAdmin } = require('../middleware/auth');
const { handleTeacherPhotoMemoryUpload } = require('../config/teacherPhotoUpload');

// All teacher endpoints require authentication
router.use(protect);

// Logged-in teacher's own read-only profile & photo upload (Cloudinary when configured, local fallback otherwise)
router.get('/me', authorize('teacher'), getMyProfile);
router.post('/me/photo', authorize('teacher'), handleTeacherPhotoMemoryUpload, updateMyPhoto);

// Dashboard stats for the current logged-in teacher
router.get('/dashboard/stats', authorize('teacher', 'admin'), getTeacherDashboardStats);

// Get the class(es) where the logged-in teacher is the Class Teacher
router.get('/my-class', authorize('teacher'), getMyClass);

// Admin-only teacher registry CRUD
router.route('/').get(isAdmin, getAllTeachers).post(isAdmin, createTeacher);

router
  .route('/:id')
  .get(isAdmin, getTeacherById)
  .put(isAdmin, updateTeacher)
  .delete(isAdmin, deleteTeacher);

module.exports = router;
