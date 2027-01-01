/**
 * Leave Routes
 * 
 * Defines endpoints for teacher leave requests and admin approvals.
 */

const express = require('express');
const router = express.Router();
const {
  applyLeave,
  getMyLeaves,
  getAdminLeaves,
  approveLeave,
  rejectLeave,
  cancelLeave,
} = require('../controllers/leaveController');
const { protect, authorize, isAdmin, isTeacher } = require('../middleware/auth');

// All routes require authentication
router.use(protect);

// Teacher routes
router.post('/', isTeacher, applyLeave);
router.get('/my', isTeacher, getMyLeaves);

// Admin routes
router.get('/admin', isAdmin, getAdminLeaves);
router.put('/:id/approve', isAdmin, approveLeave);
router.put('/:id/reject', isAdmin, rejectLeave);

// Shared route (Teacher or Admin)
router.put('/:id/cancel', authorize('admin', 'teacher'), cancelLeave);

module.exports = router;
