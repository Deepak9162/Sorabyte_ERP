/**
 * Teacher Controller
 * 
 * Full CRUD operations for the Teacher resource.
 * Errors are forwarded to the centralized error handler via next().
 */

const Teacher = require('../models/Teacher');
const Class = require('../models/Class');
const Student = require('../models/Student');
const Attendance = require('../models/Attendance');
const { successResponse, errorResponse } = require('../utils/apiResponse');

/**
 * @desc    Get all teachers (with optional filters)
 * @route   GET /api/teachers
 * @access  Public
 */
const getAllTeachers = async (req, res, next) => {
  try {
    const { subject, isActive, page = 1, limit = 20 } = req.query;

    // Build filter object
    const filter = {};
    if (subject) filter.subject = subject;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [teachers, total] = await Promise.all([
      Teacher.find(filter)
        .populate('user', 'isOnline lastSeen isActive name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      Teacher.countDocuments(filter),
    ]);

    return successResponse(res, {
      teachers,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    }, 'Teachers fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get a single teacher by ID
 * @route   GET /api/teachers/:id
 * @access  Public
 */
const getTeacherById = async (req, res, next) => {
  try {
    const teacher = await Teacher.findById(req.params.id);

    if (!teacher) {
      return errorResponse(res, 'Teacher not found', 404);
    }

    return successResponse(res, teacher, 'Teacher fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create a new teacher (supports single & bulk)
 * @route   POST /api/teachers
 * @access  Public
 */
const createTeacher = async (req, res, next) => {
  try {
    const data = req.body;

    // 🔹 BULK INSERT SUPPORT
    if (Array.isArray(data)) {
      if (!data.length) {
        return errorResponse(res, "Teacher array is empty", 400);
      }

      for (const teacher of data) {
        if (!teacher.user) {
          return errorResponse(res, "Missing user in one of the teacher records", 400);
        }
        if (!teacher.employeeId || !String(teacher.employeeId).trim()) {
          teacher.employeeId = await Teacher.generateEmployeeId(teacher.joiningDate || new Date());
        }
      }

      const teachers = await Teacher.insertMany(data);
      return successResponse(res, {
        teachers,
        count: teachers.length
      }, 'Teachers added successfully', 201);
    }

    // 🔹 SINGLE INSERT SUPPORT
    if (!data.user) {
      return errorResponse(res, "Missing user or teacher data", 400);
    }

    const teacher = await Teacher.create(data);
    return successResponse(res, teacher, 'Teacher created successfully', 201);

  } catch (error) {
    console.error("Create teacher error:", error);
    next(error);
  }
};

/**
 * @desc    Update a teacher
 * @route   PUT /api/teachers/:id
 * @access  Public
 */
const updateTeacher = async (req, res, next) => {
  try {
    const updatePayload = { ...req.body };
    // Never overwrite an auto-generated employeeId with an empty/null value
    if (updatePayload.employeeId === undefined || updatePayload.employeeId === null || !String(updatePayload.employeeId).trim()) {
      delete updatePayload.employeeId;
    }
    if (updatePayload.bloodGroup !== undefined) {
      updatePayload.bloodGroup = updatePayload.bloodGroup ? String(updatePayload.bloodGroup).trim() : '';
    }

    const teacher = await Teacher.findByIdAndUpdate(req.params.id, updatePayload, {
      new: true,
      runValidators: true,
    });

    if (!teacher) {
      return errorResponse(res, 'Teacher not found', 404);
    }

    return successResponse(res, teacher, 'Teacher updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a teacher (permanently deletes teacher and associated user account)
 * @route   DELETE /api/teachers/:id
 * @access  Public
 */
const deleteTeacher = async (req, res, next) => {
  try {
    const teacher = await Teacher.findById(req.params.id);

    if (!teacher) {
      return errorResponse(res, 'Teacher not found', 404);
    }

    const mongoose = require('mongoose');
    // Delete the associated User account if it exists (handles both populated object and unpopulated ID)
    const userId = teacher.user && (teacher.user._id || teacher.user);
    if (userId) {
      await mongoose.model('User').findByIdAndDelete(userId);
    }

    // Also delete any User account with the same email as a fallback (case-insensitive)
    if (teacher.email) {
      await mongoose.model('User').findOneAndDelete({ email: teacher.email.toLowerCase() });
    }

    // Clean up associated class-subject mappings
    await mongoose.model('ClassSubject').deleteMany({ teacher: req.params.id });

    // Delete the Teacher document
    await Teacher.findByIdAndDelete(req.params.id);

    return successResponse(res, null, 'Teacher and associated user account deleted successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get dashboard stats for logged-in teacher
 * @route   GET /api/teachers/dashboard/stats
 * @access  Private (Teacher)
 */
const getTeacherDashboardStats = async (req, res, next) => {
  try {
    const teacher = await Teacher.findOne({ user: req.user._id });
    if (!teacher) {
      return errorResponse(res, 'Teacher profile not found', 404);
    }

    // Robustly fetch all unique classes assigned to this teacher
    const timetableService = require('../services/timetableService');
    const assignedClassesList = await timetableService.getTeacherAssignedClasses(req.user._id);
    const classIds = assignedClassesList.map(c => c._id);

    // Fetch full Class documents for the assigned classes to calculate student counts
    const mongoose = require('mongoose');
    const rawClasses = await Class.find({ _id: { $in: classIds } });
    
    // Find class(es) where this teacher is the Class Teacher
    const rawClassTeacherClasses = await Class.find({ teacher: teacher._id, isActive: true })
      .select('name'); // We don't need the static students field

    const allQueryClassIds = [
      ...new Set([
        ...classIds.map(id => id.toString()),
        ...rawClassTeacherClasses.map(c => c._id.toString())
      ])
    ].map(id => new mongoose.Types.ObjectId(id));
    
    const studentGroups = await Student.aggregate([
      { $match: { class: { $in: allQueryClassIds }, status: 'Active' } },
      { $group: { _id: '$class', studentIds: { $push: '$_id' } } }
    ]);

    const studentMap = new Map();
    studentGroups.forEach(g => {
      if (g._id) {
        studentMap.set(g._id.toString(), g.studentIds);
      }
    });

    const classes = rawClasses.map(c => {
      const cObj = c.toObject();
      cObj.students = studentMap.get(c._id.toString()) || [];
      return cObj;
    });
    classes.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const classTeacherClasses = rawClassTeacherClasses.map(c => {
      const cObj = c.toObject();
      cObj.students = studentMap.get(c._id.toString()) || [];
      return cObj;
    });
    classTeacherClasses.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    // Total Students across all assigned classes
    const totalStudents = classes.reduce((acc, c) => acc + (c.students ? c.students.length : 0), 0);

    // Today's attendance summary — scoped to Class Teacher classes only
    const classTeacherIds = classTeacherClasses.map(c => c._id);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayAttendance = await Attendance.find({
      class: { $in: classTeacherIds.length > 0 ? classTeacherIds : classIds },
      date: { $gte: today, $lt: tomorrow }
    }).select('status student class');

    let presentCount = 0;
    let absentCount = 0;
    todayAttendance.forEach(att => {
      if (att.status === 'Present') presentCount++;
      else if (att.status === 'Absent') absentCount++;
    });

    const extendedAbsenceService = require('../services/extendedAbsenceService');
    let extendedAbsenceAlerts = { available: true, totalAlertCount: 0, criticalCount: 0, warningCount: 0, students: [] };
    try {
      extendedAbsenceAlerts = await extendedAbsenceService.getExtendedAbsenceAlerts({
        classIds: allQueryClassIds,
        threshold: 8
      });
    } catch (e) {
      console.error('Failed to attach extendedAbsenceAlerts to teacher dashboard stats:', e);
    }

    return successResponse(res, {
      photo: teacher.photo || null,
      totalClasses: classes.length,
      totalStudents,
      attendanceSummary: {
        present: presentCount,
        absent: absentCount,
        totalMarked: todayAttendance.length
      },
      assignedClasses: classes.map(c => ({
        id: c._id,
        name: c.name,
        studentCount: c.students ? c.students.length : 0
      })),
      // Class Teacher specific data
      classTeacherOf: classTeacherClasses.map(c => ({
        id: c._id,
        name: c.name,
        studentCount: c.students ? c.students.length : 0
      })),
      extendedAbsenceAlerts
    }, 'Teacher stats fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get the class(es) where the logged-in teacher is the Class Teacher
 * @route   GET /api/teachers/my-class
 * @access  Private (Teacher)
 */
const getMyClass = async (req, res, next) => {
  try {
    const teacher = await Teacher.findOne({ user: req.user._id });
    if (!teacher) {
      return errorResponse(res, 'Teacher profile not found', 404);
    }

    const classes = await Class.find({ teacher: teacher._id, isActive: true })
      .populate('teacher', 'firstName lastName')
      .select('name section students teacher tuitionFee isActive');

    classes.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    return successResponse(res, classes, 'Class Teacher assignment fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get profile for the currently logged-in teacher
 * @route   GET /api/teachers/me
 * @access  Private (Teacher)
 */
const getMyProfile = async (req, res, next) => {
  try {
    const teacher = await Teacher.findOne({ user: req.user._id }).lean();
    if (!teacher) {
      return errorResponse(res, 'Teacher profile not found', 404);
    }

    const timetableService = require('../services/timetableService');
    const identityCardService = require('../services/identityCardService');
    const Class = require('../models/Class');
    const [assignedClassesList, classTeacherDocs, activeCardResult] = await Promise.all([
      timetableService.getTeacherAssignedClasses(req.user._id),
      Class.find({ teacher: teacher._id }).select('_id name section').lean(),
      identityCardService
        .getActiveCardQr({ subjectType: 'teacher', subjectId: teacher._id })
        .catch(() => ({ card: null, qrDataUrl: '' })),
    ]);

    const activeCard = activeCardResult?.card || null;
    const activeQrDataUrl = activeCardResult?.qrDataUrl || '';

    const ctSet = new Set(classTeacherDocs.map((c) => String(c._id)));
    const assignedClasses = (assignedClassesList || []).map((c) => ({
      id: c._id,
      name: c.name,
      section: c.section || '',
      isClassTeacher: ctSet.has(String(c._id)),
    }));

    return successResponse(res, {
      id: teacher._id,
      employeeId: teacher.employeeId || activeCard?.cardNumber || null,
      cardNumber: activeCard?.cardNumber || null,
      bloodGroup: teacher.bloodGroup || null,
      firstName: teacher.firstName,
      lastName: teacher.lastName,
      fullName: `${teacher.firstName} ${teacher.lastName}`.trim(),
      email: teacher.email || null,
      phone: teacher.phone || null,
      subject: teacher.subject || null,
      qualification: teacher.qualification || null,
      joiningDate: teacher.joiningDate || null,
      photo: teacher.photo || null,
      isActive: teacher.isActive,
      idCard: activeCard
        ? {
            cardNumber: activeCard.cardNumber,
            status: activeCard.status,
            version: activeCard.version,
            issuedAt: activeCard.issuedAt || null,
            expiresAt: activeCard.expiresAt || null,
            qrDataUrl: activeQrDataUrl,
          }
        : null,
      assignedClasses,
      classTeacherOf: classTeacherDocs.map((c) => ({
        id: c._id,
        name: c.name,
        section: c.section || '',
      })),
    }, 'Teacher profile fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Upload/update profile photo for the currently logged-in teacher
 * @route   POST /api/teachers/me/photo
 * @access  Private (Teacher)
 */
const updateMyPhoto = async (req, res, next) => {
  const fs = require('fs');
  const path = require('path');
  const { teacherUploadDir, ALLOWED_EXT } = require('../config/teacherPhotoUpload');
  const {
    isCloudinaryConfigured,
    uploadImageBufferToCloudinary,
    deleteCloudinaryImage,
  } = require('../utils/cloudinaryUpload');

  const removeLocalPhoto = (localPath) => {
    if (!localPath || !localPath.startsWith('/uploads/teachers/')) return;
    const oldFilename = path.basename(localPath);
    const oldFilePath = path.resolve(teacherUploadDir, oldFilename);
    const safeDir = path.resolve(teacherUploadDir);
    if (oldFilePath.startsWith(safeDir + path.sep)) {
      fs.unlink(oldFilePath, () => {});
    }
  };

  try {
    if (!req.file) {
      return errorResponse(res, 'Please select an image file to upload.', 400);
    }

    const teacher = await Teacher.findOne({ user: req.user._id });
    if (!teacher) {
      if (req.file.path) fs.unlink(req.file.path, () => {});
      return errorResponse(res, 'Teacher profile not found', 404);
    }

    const previousPhoto = teacher.photo || '';
    const previousPublicId = teacher.photoPublicId || '';
    let nextPhotoPath = '';
    let nextPublicId = '';
    let storageProvider = 'local';

    if (isCloudinaryConfigured() && req.file.buffer) {
      const uploaded = await uploadImageBufferToCloudinary(req.file.buffer, {
        mimetype: req.file.mimetype || 'image/jpeg',
        folder: 'lbs-school/teachers',
        publicId: `teacher-${String(req.user._id)}-${Date.now()}`,
      });
      nextPhotoPath = uploaded.secureUrl;
      nextPublicId = uploaded.publicId;
      storageProvider = 'cloudinary';
    } else if (req.file.buffer) {
      // Fallback to local disk storage when Cloudinary env keys are not configured yet
      const ext = path.extname(req.file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_EXT.has(ext) ? ext : '.jpg';
      const userId = String(req.user._id || 'teacher').replace(/[^a-zA-Z0-9]/g, '');
      const filename = `teacher-${userId}-${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`;
      fs.writeFileSync(path.join(teacherUploadDir, filename), req.file.buffer);
      nextPhotoPath = `/uploads/teachers/${filename}`;
    } else if (req.file.filename) {
      nextPhotoPath = `/uploads/teachers/${req.file.filename}`;
    }

    teacher.photo = nextPhotoPath;
    teacher.photoPublicId = nextPublicId;
    await teacher.save();

    // Clean up replaced image
    if (previousPublicId && previousPublicId !== nextPublicId) {
      await deleteCloudinaryImage(previousPublicId);
    }
    if (previousPhoto !== nextPhotoPath) {
      removeLocalPhoto(previousPhoto);
    }

    return successResponse(
      res,
      { photo: nextPhotoPath, storage: storageProvider },
      'Profile photo updated successfully'
    );
  } catch (error) {
    if (req.file?.path) {
      fs.unlink(req.file.path, () => {});
    }
    next(error);
  }
};

module.exports = {
  getAllTeachers,
  getTeacherById,
  createTeacher,
  updateTeacher,
  deleteTeacher,
  getTeacherDashboardStats,
  getMyClass,
  getMyProfile,
  updateMyPhoto,
};




