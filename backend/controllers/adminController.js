/**
 * Admin Controller
 * 
 * Handles Admin API requests. Calls AdminService for business logic.
 */

const adminService = require('../services/adminService');
const {
  sanitizeStudentForTeacher,
} = require('../middleware/authPolicy');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { createNotification } = require('../utils/notificationHelper');
const { getTodayDateString } = require('../utils/dateUtils');
const { validatePassword } = require('../utils/passwordPolicy');
const Class = require('../models/Class');
const Teacher = require('../models/Teacher');

/**
 * @desc    Create a new class
 * @route   POST /api/admin/classes
 */
const createClass = async (req, res, next) => {
  try {
    const newClass = await adminService.createClass(req.body);
    return successResponse(res, newClass, 'Class created successfully', 201);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update an existing class
 * @route   PUT /api/admin/classes/:id
 */
const updateClass = async (req, res, next) => {
  try {
    // Detect Class Teacher change for notifications
    const existingClass = await Class.findById(req.params.id).populate('teacher', 'firstName lastName user');
    const oldTeacherId = existingClass ? (existingClass.teacher?._id?.toString() || null) : null;
    const newTeacherId = req.body.teacher || null;

    const updatedClass = await adminService.updateClass(req.params.id, req.body);

    // If the Class Teacher was changed, send notifications
    if (oldTeacherId && newTeacherId && oldTeacherId !== newTeacherId) {
      const className = updatedClass.name || existingClass?.name || 'Unknown';

      // Notify previous teacher (removal)
      if (existingClass?.teacher?.user) {
        await createNotification({
          recipientUserId: existingClass.teacher.user,
          senderUserId: req.user._id,
          title: 'Class Teacher Assignment Removed',
          message: `You have been removed as the Class Teacher of ${className}. Your attendance marking privileges for this class have been revoked.`,
          type: 'warning',
          link: '/dashboard',
        });
      }

      // Notify new teacher (assignment)
      const newTeacher = await Teacher.findById(newTeacherId);
      if (newTeacher?.user) {
        await createNotification({
          recipientUserId: newTeacher.user,
          senderUserId: req.user._id,
          title: 'Class Teacher Assignment',
          message: `You have been assigned as the Class Teacher of ${className}. You can now manage attendance for this class.`,
          type: 'success',
          link: '/attendance',
        });
      }
    }

    return successResponse(res, updatedClass, 'Class updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a class
 * @route   DELETE /api/admin/classes/:id
 */
const deleteClass = async (req, res, next) => {
  try {
    await adminService.deleteClass(req.params.id);
    return successResponse(res, null, 'Class deleted successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create a new teacher (and user account)
 * @route   POST /api/admin/teachers
 */
const createTeacher = async (req, res, next) => {
  try {
    const { user: userData, teacher: teacherData } = req.body;
    if (!userData || !teacherData) {
      console.error('Missing user or teacher data in request');
      return res.status(400).json({ success: false, message: 'Missing user or teacher data' });
    }
    const result = await adminService.createTeacher(userData, teacherData);
    const { user, teacher, temporaryPassword } = result;
    return successResponse(res, { user, teacher, credentials: { email: user.email, temporaryPassword } }, 'Teacher created successfully. Share the temporary password securely.', 201);
  } catch (error) {
    console.error('AdminController: Error creating teacher:', error);
    next(error);
  }
};

/**
 * @desc    Create a new student
 * @route   POST /api/admin/students
 */
const createStudent = async (req, res, next) => {
  try {
    const student = await adminService.createStudent(req.body);
    return successResponse(res, student, 'Student created successfully', 201);
  } catch (error) {
    next(error);
  }
};

const getStudentsByClass = async (req, res, next) => {
  try {
    const { classId } = req.params;
    const { date } = req.query;
    if (req.user.role === 'teacher') {
      const timetableService = require('../services/timetableService');
      const isAssigned = await timetableService.isTeacherAssignedToClass(req.user._id, classId);
      if (!isAssigned) {
        return errorResponse(res, 'You are not authorized to view students of this class', 403);
      }
    }
    const students = await adminService.getStudentsByClass(classId, date);
    const payload =
      req.user.role === 'teacher'
        ? (Array.isArray(students) ? students.map((s) => sanitizeStudentForTeacher(s)) : students)
        : students;
    return successResponse(res, payload, 'Students fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Fetch all classes
 * @route   GET /api/admin/classes
 */
const getAllClasses = async (req, res, next) => {
  try {
    if (req.user.role === 'teacher') {
      const timetableService = require('../services/timetableService');
      const classes = await timetableService.getTeacherAssignedClasses(req.user._id);
      return successResponse(res, classes, 'Assigned classes fetched successfully');
    }
    const classes = await adminService.getAllClasses();
    return successResponse(res, classes, 'Classes fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get attendance report for a class
 * @route   GET /api/admin/attendance/class/:classId
 */
const getClassAttendanceReport = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const report = await adminService.getClassAttendanceReport(req.params.classId, startDate, endDate);
    return successResponse(res, report, 'Class attendance report fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get detailed attendance report for a student
 * @route   GET /api/admin/attendance/student/:studentId
 */
const getStudentAttendanceReport = async (req, res, next) => {
  try {
    const report = await adminService.getStudentAttendanceReport(req.params.studentId);
    return successResponse(res, report, 'Student attendance report fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get attendance analysis for a student
 * @route   GET /api/admin/attendance/analysis/student/:studentId
 */
const getStudentAttendanceAnalysis = async (req, res, next) => {
  try {
    const analysis = await adminService.getStudentAttendanceAnalysis(req.params.studentId);
    return successResponse(res, analysis, 'Student attendance analysis fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get overall dashboard statistics
 * @route   GET /api/admin/stats
 */
const getDashboardStats = async (req, res, next) => {
  try {
    const stats = await adminService.getDashboardStats();
    return successResponse(res, stats, 'Dashboard stats fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get today's fee collection statistics
 * @route   GET /api/dashboard/today-collection
 */
const getTodayCollectionStats = async (req, res, next) => {
  try {
    const data = await adminService.getTodayCollection(req.query.date);
    return successResponse(res, data, 'Today fee collection fetched successfully');
  } catch (error) {
    next(error);
  }
};


/**
 * @desc    Get dynamic summary for a specific class
 * @route   GET /api/admin/classes/:id/summary
 */
const getClassSummary = async (req, res, next) => {
  try {
    const summary = await adminService.getClassSummary(req.params.id);
    return successResponse(res, summary, 'Class summary fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get all staff (teachers) populated with their User credentials
 * @route   GET /api/admin/staff-credentials
 */
const getStaffCredentials = async (req, res, next) => {
  try {
    const Teacher = require('../models/Teacher');
    const teachers = await Teacher.find()
      .populate('user', 'name email role isActive isOnline lastSeen')
      .sort({ firstName: 1 });
    
    return successResponse(res, teachers, 'Staff credentials fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Reset password or recreate User credentials for a staff member
 * @route   POST /api/admin/staff-credentials/reset-password
 */
const resetStaffPassword = async (req, res, next) => {
  try {
    const { teacherId, newPassword } = req.body;
    if (!teacherId || !newPassword) {
      return res.status(400).json({ success: false, message: 'teacherId and newPassword are required' });
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }

    const Teacher = require('../models/Teacher');
    const User = require('../models/User');

    const teacher = await Teacher.findById(teacherId);
    if (!teacher) {
      return res.status(404).json({ success: false, message: 'Teacher profile not found' });
    }

    let user;
    if (teacher.user) {
      user = await User.findById(teacher.user);
    }

    if (!user) {
      // Re-create user account if it doesn't exist or is desynced
      user = await User.create({
        name: `${teacher.firstName} ${teacher.lastName}`,
        email: teacher.email,
        password: newPassword,
        role: 'teacher'
      });
      teacher.user = user._id;
      await teacher.save();
    } else {
      // Use the User model hook so hashing and validation stay centralized.
      user.password = newPassword;
      user.passwordChangedAt = new Date();
      user.tokenVersion = (user.tokenVersion || 0) + 1; // Revoke all old JWT sessions
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
      await user.save();
    }

    const { logSecurityEvent } = require('../utils/securityAudit');
    logSecurityEvent({
      event: 'STAFF_PASSWORD_RESET',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'User',
      resourceId: user._id,
      details: { targetTeacherId: teacher._id, targetRole: user.role },
    });

    return successResponse(res, null, `Password reset successfully for ${teacher.firstName} ${teacher.lastName}`);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get live, real-time optimized attendance analytics for students & teachers today
 * @route   GET /api/admin/attendance-analytics
 */
const getAttendanceAnalytics = async (req, res, next) => {
  try {
    const { date } = req.query;

    let dateStr = date;
    if (!dateStr) {
      dateStr = getTodayDateString();
    }

    const instituteId = req.user?.institute || req.user?.instituteId || null;

    const analytics = await adminService.getAttendanceAnalytics(dateStr, instituteId);
    return successResponse(res, analytics, 'Attendance analytics fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    List student records with their account provisioning status
 * @route   GET /api/admin/student-accounts
 */
const listStudentAccounts = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const data = await studentAccountService.listStudentAccounts(req.query);
    return successResponse(res, data, 'Student accounts fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Provision an existing student record into a student login account (Admin only)
 *          Reuses existing Student.studentId as User.loginId and returns initialPassword ONCE.
 * @route   POST /api/admin/student-accounts/:studentId/provision
 */
const provisionStudentAccount = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const { logSecurityEvent } = require('../utils/securityAudit');

    const result = await studentAccountService.provisionStudentAccount(req.params.studentId);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    logSecurityEvent({
      event: 'STUDENT_ACCOUNT_PROVISIONED',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'User',
      resourceId: result.user._id,
      details: {
        targetStudentId: result.student._id,
        loginId: result.user.loginId,
        targetRole: 'student',
      },
    });

    return successResponse(
      res,
      {
        student: {
          _id: result.student._id,
          studentId: result.student.studentId,
          fullName: result.student.fullName,
          className: result.student.className,
          section: result.student.section,
        },
        user: result.user,
        credentials: {
          loginId: result.user.loginId,
          initialPassword: result.initialPassword,
        },
      },
      'Student login account provisioned successfully. Save the initial password now — it will not be shown again.',
      201
    );
  } catch (error) {
    if (error?.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

/**
 * @desc    Reset a student login account password (Admin only)
 *          Revokes all existing student JWTs and returns newPassword ONCE.
 * @route   POST /api/admin/student-accounts/:studentId/reset-password
 */
const resetStudentPassword = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const { logSecurityEvent } = require('../utils/securityAudit');

    const result = await studentAccountService.resetStudentPassword(req.params.studentId);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    logSecurityEvent({
      event: 'STUDENT_PASSWORD_RESET',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'User',
      resourceId: result.user._id,
      details: {
        targetStudentId: result.student._id,
        loginId: result.user.loginId,
        targetRole: 'student',
        sessionsRevoked: true,
      },
    });

    return successResponse(
      res,
      {
        user: result.user,
        credentials: {
          loginId: result.user.loginId,
          newPassword: result.newPassword,
        },
      },
      'Student password reset successfully. All active sessions have been revoked.'
    );
  } catch (error) {
    if (error?.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

/**
 * @desc    Enable or disable a student login account (Admin only)
 * @route   PATCH /api/admin/student-accounts/:studentId/status
 */
const updateStudentAccountStatus = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const { logSecurityEvent } = require('../utils/securityAudit');
    const { isActive } = req.body || {};

    const result = await studentAccountService.setStudentAccountStatus(req.params.studentId, isActive);

    logSecurityEvent({
      event: isActive ? 'STUDENT_ACCOUNT_ENABLED' : 'STUDENT_ACCOUNT_DISABLED',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'User',
      resourceId: result.user._id,
      details: {
        targetStudentId: result.student._id,
        loginId: result.user.loginId,
        isActive,
      },
    });

    return successResponse(
      res,
      { user: result.user },
      isActive ? 'Student login account enabled' : 'Student login account disabled and active sessions revoked'
    );
  } catch (error) {
    if (error?.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

/**
 * @desc    Bulk provision unprovisioned Active students in a class (Admin only)
 * @route   POST /api/admin/student-accounts/bulk-provision
 */
const bulkProvisionClassStudents = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const { logSecurityEvent } = require('../utils/securityAudit');
    const { classId } = req.body || {};

    const result = await studentAccountService.bulkProvisionClassStudents(classId);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    logSecurityEvent({
      event: 'STUDENT_ACCOUNTS_BULK_PROVISIONED',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'Class',
      resourceId: String(classId || ''),
      details: {
        provisionedCount: result.provisioned.length,
        skippedCount: result.skipped.length,
      },
    });

    return successResponse(
      res,
      result,
      `Provisioned ${result.provisioned.length} student account(s). Save or print passwords now — they will not be shown again.`
    );
  } catch (error) {
    if (error?.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

/**
 * @desc    Bulk reset passwords for all provisioned Active students in a class (Admin only)
 * @route   POST /api/admin/student-accounts/bulk-reset
 */
const bulkResetClassPasswords = async (req, res, next) => {
  try {
    const studentAccountService = require('../services/studentAccountService');
    const { logSecurityEvent } = require('../utils/securityAudit');
    const { classId } = req.body || {};

    const result = await studentAccountService.bulkResetClassPasswords(classId);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    logSecurityEvent({
      event: 'STUDENT_ACCOUNTS_BULK_RESET',
      outcome: 'SUCCESS',
      req,
      user: req.user,
      resourceType: 'Class',
      resourceId: String(classId || ''),
      details: {
        resetCount: result.reset.length,
        skippedCount: result.skipped.length,
      },
    });

    return successResponse(
      res,
      result,
      `Reset ${result.reset.length} student password(s). All previous sessions were revoked.`
    );
  } catch (error) {
    if (error?.statusCode) {
      return errorResponse(res, error.message, error.statusCode);
    }
    next(error);
  }
};

module.exports = {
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
};
