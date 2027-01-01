/**
 * Teacher & Admin Notes Controller
 *
 * Implements:
 * - Teacher-scoped chapter & study material CRUD (8 content block types)
 * - Auto-assigned subject & class-wise authorization strictly from MongoDB
 * - Safe draft/publish workflow using `publishedSnapshot`
 * - Private authenticated image & PDF attachments
 * - Admin Notes Monitoring Center (teacher-wise counts + quality inspection)
 */

const fs = require('fs');
const path = require('path');
const NoteChapter = require('../models/NoteChapter');
const Teacher = require('../models/Teacher');
const Class = require('../models/Class');
const ClassSubject = require('../models/ClassSubject');
const Subject = require('../models/Subject');
const InstituteSettings = require('../models/InstituteSettings');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const {
  sanitizePlainText,
  sanitizeBlocks,
  sanitizeReferenceLinks,
  SAFE_NOTE_FILE_PATH,
} = require('../utils/noteSanitizer');
const { NOTES_UPLOAD_DIR } = require('../middleware/noteUpload');
const { isValidObjectId } = require('../middleware/authPolicy');
const {
  isCloudinaryConfigured,
  uploadImageBufferToCloudinary,
  deleteCloudinaryImage,
} = require('../utils/cloudinaryUpload');

/**
 * Derive current Indian academic session label (April–March).
 * e.g., Jan 2027 -> "2026-27", Apr 2027 -> "2027-28".
 */
const getCurrentAcademicSession = (date = new Date()) => {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed: 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endShort = String(startYear + 1).slice(-2);
  return `${startYear}-${endShort}`;
};

const formatClassLabel = (cls) => {
  if (!cls) return '';
  const name = String(cls.name || '').trim();
  const section = String(cls.section || '').trim();
  if (!section) return name;
  if (new RegExp(`[-\\s]${section}$`, 'i').test(name)) return name;
  return `${name} - ${section}`;
};

const unlinkNoteFileSafely = (filePath) => {
  if (!filePath || !/^\/api\/files\/notes\/[a-zA-Z0-9._-]+$/.test(filePath)) return;
  const filename = path.basename(filePath);
  const fullPath = path.resolve(NOTES_UPLOAD_DIR, filename);
  if (!fullPath.startsWith(NOTES_UPLOAD_DIR + path.sep)) return;
  fs.unlink(fullPath, () => {});
};

const collectChapterFilePaths = (chapterDoc) => {
  const paths = new Set();
  const collect = (source) => {
    if (!source) return;
    if (source.pdf?.filePath) paths.add(source.pdf.filePath);
    if (Array.isArray(source.blocks)) {
      source.blocks.forEach((b) => {
        if (Array.isArray(b.images)) {
          b.images.forEach((img) => {
            if (img?.filePath) paths.add(img.filePath);
          });
        }
      });
    }
  };
  collect(chapterDoc);
  collect(chapterDoc?.publishedSnapshot);
  return paths;
};

/**
 * Derive a teacher's authorized classes and mapped subjects strictly from DB.
 */
const resolveTeacherNotesScope = async (userId) => {
  const teacher = await Teacher.findOne({ user: userId, isActive: { $ne: false } }).lean();
  if (!teacher) return null;

  const [subjectMappings, primaryClasses, allSubjects] = await Promise.all([
    ClassSubject.find({ teacher: teacher._id })
      .populate('class', '_id name section isActive')
      .populate('subject', '_id name isActive')
      .lean(),
    Class.find({
      $or: [{ teacher: teacher._id }, { teacher: teacher.user }],
      isActive: { $ne: false },
    })
      .select('_id name section')
      .lean(),
    Subject.find({ isActive: { $ne: false } }).select('_id name').lean(),
  ]);

  let namedClasses = [];
  if (Array.isArray(teacher.assignedClasses) && teacher.assignedClasses.length > 0) {
    namedClasses = await Class.find({
      name: { $in: teacher.assignedClasses },
      isActive: { $ne: false },
    })
      .select('_id name section')
      .lean();
  }

  // Fallback subject matching Teacher.subject name when ClassSubject rows don't exist yet
  const teacherSubjectNorm = String(teacher.subject || '').trim().toLowerCase();
  const fallbackSubject = teacherSubjectNorm
    ? allSubjects.find((s) => String(s.name || '').trim().toLowerCase() === teacherSubjectNorm) || null
    : null;

  const classMap = new Map();
  const subjectMap = new Map();

  const ensureClass = (cls) => {
    if (!cls || !cls._id || cls.isActive === false) return null;
    const key = String(cls._id);
    if (!classMap.has(key)) {
      classMap.set(key, {
        _id: key,
        name: cls.name,
        section: cls.section || '',
        label: formatClassLabel(cls),
        subjects: [],
      });
    }
    return classMap.get(key);
  };

  subjectMappings.forEach((m) => {
    if (!m.class || m.class.isActive === false || !m.subject || m.subject.isActive === false) return;
    const entry = ensureClass(m.class);
    const subjId = String(m.subject._id);
    const subjObj = { _id: subjId, name: m.subject.name };
    subjectMap.set(subjId, subjObj);
    if (entry && !entry.subjects.some((s) => s._id === subjId)) {
      entry.subjects.push(subjObj);
    }
  });

  // Ensure primary/named classes appear with fallback subject if no mapping exists
  [...primaryClasses, ...namedClasses].forEach((cls) => {
    const entry = ensureClass(cls);
    if (entry && entry.subjects.length === 0 && fallbackSubject) {
      const subjId = String(fallbackSubject._id);
      const subjObj = { _id: subjId, name: fallbackSubject.name };
      subjectMap.set(subjId, subjObj);
      entry.subjects.push(subjObj);
    }
  });

  const assignments = Array.from(classMap.values()).sort((a, b) =>
    String(a.label).localeCompare(String(b.label), undefined, { numeric: true })
  );
  const subjects = Array.from(subjectMap.values()).sort((a, b) =>
    String(a.name).localeCompare(String(b.name))
  );

  // If teacher has a single assigned subject across all classes, mark it auto-assigned
  const autoAssignedSubject =
    subjects.length === 1
      ? subjects[0]
      : fallbackSubject && subjects.length === 0
        ? { _id: String(fallbackSubject._id), name: fallbackSubject.name }
        : null;

  return {
    teacher,
    assignments,
    assignedClassIdSet: new Set(assignments.map((c) => c._id)),
    subjects: subjects.length > 0 ? subjects : autoAssignedSubject ? [autoAssignedSubject] : [],
    subjectIdSet: new Set(
      (subjects.length > 0 ? subjects : autoAssignedSubject ? [autoAssignedSubject] : []).map((s) => s._id)
    ),
    autoAssignedSubject,
  };
};

const buildSchoolMeta = async () => {
  const settings = await InstituteSettings.findOne().select('schoolName address phone email logo').lean();
  return {
    schoolName: settings?.schoolName || 'Sorabyte Public School',
    address: settings?.address || 'City, State',
    phone: settings?.phone || '',
    email: settings?.email || '',
    logo: settings?.logo || '/schoollogo.png',
  };
};

const buildTeacherChapterKpis = (chapters) => {
  const totalChapters = chapters.length;
  let totalBlocks = 0;
  let publishedCount = 0;
  let draftCount = 0;
  let updatedCount = 0;

  chapters.forEach((ch) => {
    totalBlocks += Array.isArray(ch.blocks) ? ch.blocks.length : 0;
    if (ch.status === 'published') {
      publishedCount += 1;
      if (ch.hasUnpublishedChanges) updatedCount += 1;
    } else {
      draftCount += 1;
    }
  });

  return {
    totalChapters,
    totalBlocks,
    publishedCount,
    draftCount,
    updatedCount,
  };
};

const serializeChapter = (ch) => {
  if (!ch) return null;
  const obj = typeof ch.toObject === 'function' ? ch.toObject() : ch;
  return {
    _id: String(obj._id),
    session: obj.session,
    classId: String(obj.class?._id || obj.class),
    className: obj.className,
    section: obj.section || '',
    classLabel: formatClassLabel({ name: obj.className, section: obj.section }),
    subjectId: String(obj.subject?._id || obj.subject),
    subjectName: obj.subjectName,
    teacherId: String(obj.teacher?._id || obj.teacher),
    teacherName: obj.teacherName,
    chapterNumber: obj.chapterNumber || '',
    title: obj.title,
    description: obj.description || '',
    status: obj.status,
    hasUnpublishedChanges: Boolean(obj.hasUnpublishedChanges),
    blocks: Array.isArray(obj.blocks) ? obj.blocks : [],
    referenceLinks: Array.isArray(obj.referenceLinks) ? obj.referenceLinks : [],
    pdf: obj.pdf || null,
    publishedAt: obj.publishedAt || null,
    hasPublishedSnapshot: Boolean(obj.publishedSnapshot),
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

const isOwnerTeacher = (chapter, scope) => {
  if (!chapter || !scope?.teacher) return false;
  return (
    String(chapter.teacher) === String(scope.teacher._id) &&
    scope.assignedClassIdSet.has(String(chapter.class))
  );
};

// ─────────────────────────────────────────────────────────────────────────
// TEACHER ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────

/**
 * GET /api/notes/context
 */
const getNotesContext = async (req, res, next) => {
  try {
    const session = String(req.query.session || getCurrentAcademicSession()).trim();
    const school = await buildSchoolMeta();

    if (req.user.role === 'admin') {
      return successResponse(
        res,
        {
          role: 'admin',
          session,
          school,
        },
        'Notes context fetched successfully'
      );
    }

    const scope = await resolveTeacherNotesScope(req.user._id);
    if (!scope) {
      return errorResponse(res, 'Active teacher profile not found for this account.', 403);
    }

    return successResponse(
      res,
      {
        role: 'teacher',
        session,
        school,
        teacher: {
          _id: String(scope.teacher._id),
          employeeId: scope.teacher.employeeId || '',
          name: `${scope.teacher.firstName || ''} ${scope.teacher.lastName || ''}`.trim(),
          subject: scope.teacher.subject || '',
          email: scope.teacher.email || '',
        },
        assignments: scope.assignments,
        subjects: scope.subjects,
        autoAssignedSubject: scope.autoAssignedSubject,
      },
      'Teacher notes context fetched successfully'
    );
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/notes/teacher/chapters
 */
const getTeacherChapters = async (req, res, next) => {
  try {
    const scope = await resolveTeacherNotesScope(req.user._id);
    if (!scope) {
      return errorResponse(res, 'Active teacher profile not found.', 403);
    }

    const session = String(req.query.session || getCurrentAcademicSession()).trim();
    const { classId, subjectId, status, chapterId, search } = req.query;

    const baseFilter = {
      teacher: scope.teacher._id,
      session,
      class: { $in: Array.from(scope.assignedClassIdSet) },
    };

    if (classId && classId !== 'all') {
      if (!isValidObjectId(String(classId)) || !scope.assignedClassIdSet.has(String(classId))) {
        return errorResponse(res, 'You are not authorized to view notes for this class.', 403);
      }
      baseFilter.class = classId;
    }

    if (subjectId && subjectId !== 'all') {
      if (!isValidObjectId(String(subjectId)) || !scope.subjectIdSet.has(String(subjectId))) {
        return errorResponse(res, 'You are not authorized to view notes for this subject.', 403);
      }
      baseFilter.subject = subjectId;
    }

    // Fetch all scoped chapters for this class/subject first so KPIs & chapter dropdown stay accurate
    const allScoped = await NoteChapter.find(baseFilter)
      .sort({ chapterNumber: 1, updatedAt: -1 })
      .lean();

    const kpis = buildTeacherChapterKpis(allScoped);

    let filtered = allScoped;
    if (chapterId && chapterId !== 'all') {
      filtered = filtered.filter((ch) => String(ch._id) === String(chapterId));
    }
    if (status === 'published') {
      filtered = filtered.filter((ch) => ch.status === 'published');
    } else if (status === 'draft') {
      filtered = filtered.filter((ch) => ch.status === 'draft');
    } else if (status === 'updated') {
      filtered = filtered.filter((ch) => ch.status === 'published' && ch.hasUnpublishedChanges);
    } else if (status === 'draft_or_updated') {
      filtered = filtered.filter((ch) => ch.status === 'draft' || ch.hasUnpublishedChanges);
    }

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      filtered = filtered.filter(
        (ch) =>
          String(ch.title || '').toLowerCase().includes(q) ||
          String(ch.chapterNumber || '').toLowerCase().includes(q) ||
          String(ch.description || '').toLowerCase().includes(q)
      );
    }

    return successResponse(
      res,
      {
        session,
        kpis,
        chapterOptions: allScoped.map((ch) => ({
          _id: String(ch._id),
          chapterNumber: ch.chapterNumber || '',
          title: ch.title,
        })),
        chapters: filtered.map(serializeChapter),
      },
      'Teacher notes fetched successfully'
    );
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/notes/chapters
 */
const createChapter = async (req, res, next) => {
  try {
    const scope = await resolveTeacherNotesScope(req.user._id);
    if (!scope) {
      return errorResponse(res, 'Active teacher profile not found.', 403);
    }

    const session = String(req.body.session || getCurrentAcademicSession()).trim();
    const classId = String(req.body.classId || '').trim();
    const requestedSubjectId = String(req.body.subjectId || '').trim();
    const chapterNumber = sanitizePlainText(req.body.chapterNumber || '', 10);
    const title = sanitizePlainText(req.body.title || '', 180);
    const description = sanitizePlainText(req.body.description || '', 600);

    if (!classId || !isValidObjectId(classId) || !scope.assignedClassIdSet.has(classId)) {
      return errorResponse(res, 'Please select a valid class assigned to you.', 403);
    }
    if (!title) {
      return errorResponse(res, 'Chapter name is required.', 400);
    }

    const classEntry = scope.assignments.find((c) => c._id === classId);
    let subjectObj = null;
    if (classEntry && classEntry.subjects.length === 1) {
      // Auto-assigned single subject for this class — ignore untrusted client overrides
      subjectObj = classEntry.subjects[0];
    } else if (requestedSubjectId && isValidObjectId(requestedSubjectId)) {
      subjectObj = classEntry?.subjects.find((s) => s._id === requestedSubjectId) || null;
      if (!subjectObj) {
        return errorResponse(res, 'You are not assigned to this subject for the selected class.', 403);
      }
    } else if (scope.autoAssignedSubject) {
      subjectObj = scope.autoAssignedSubject;
    }

    if (!subjectObj) {
      return errorResponse(
        res,
        'No assigned subject found for your account in this class. Please contact Admin.',
        400
      );
    }

    const titleNormalized = title.toLowerCase();

    // Duplicate prevention: same chapter name OR same non-empty chapter number
    const dupQuery = {
      session,
      class: classId,
      subject: subjectObj._id,
      teacher: scope.teacher._id,
      $or: [{ titleNormalized }],
    };
    if (chapterNumber) {
      dupQuery.$or.push({ chapterNumber: new RegExp(`^${chapterNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    }

    const existingDup = await NoteChapter.findOne(dupQuery).select('_id title chapterNumber').lean();
    if (existingDup) {
      return errorResponse(
        res,
        `A chapter already exists in this class (${existingDup.chapterNumber ? `Ch. ${existingDup.chapterNumber} — ` : ''}${existingDup.title}). Open it from Existing Chapters instead.`,
        409
      );
    }

    const teacherName = `${scope.teacher.firstName || ''} ${scope.teacher.lastName || ''}`.trim();

    const chapter = await NoteChapter.create({
      session,
      class: classEntry._id,
      className: classEntry.name,
      section: classEntry.section || '',
      subject: subjectObj._id,
      subjectName: subjectObj.name,
      teacher: scope.teacher._id,
      teacherName,
      user: req.user._id,
      chapterNumber,
      title,
      titleNormalized,
      description,
      status: 'draft',
      hasUnpublishedChanges: false,
      blocks: [],
      pdf: null,
      lastEditedBy: req.user._id,
    });

    return successResponse(
      res,
      serializeChapter(chapter),
      'Chapter created successfully',
      201
    );
  } catch (err) {
    if (err?.code === 11000) {
      return errorResponse(res, 'A chapter with this name already exists for this class and subject.', 409);
    }
    return next(err);
  }
};

/**
 * GET /api/notes/chapters/:id
 */
const getChapterById = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const chapter = await NoteChapter.findById(req.params.id).lean();
    if (!chapter) {
      return errorResponse(res, 'Chapter not found.', 404);
    }

    if (req.user.role !== 'admin') {
      const scope = await resolveTeacherNotesScope(req.user._id);
      if (!isOwnerTeacher(chapter, scope)) {
        return errorResponse(res, 'You are not authorized to access this chapter.', 403);
      }
    }

    return successResponse(res, serializeChapter(chapter), 'Chapter fetched successfully');
  } catch (err) {
    return next(err);
  }
};

/**
 * PUT /api/notes/chapters/:id
 */
const updateChapter = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const scope = await resolveTeacherNotesScope(req.user._id);
    if (!scope) return errorResponse(res, 'Active teacher profile not found.', 403);

    const chapter = await NoteChapter.findById(req.params.id);
    if (!chapter) return errorResponse(res, 'Chapter not found.', 404);

    if (!isOwnerTeacher(chapter, scope)) {
      return errorResponse(res, 'You are not authorized to edit this chapter.', 403);
    }

    let modified = false;

    if (req.body.chapterNumber !== undefined) {
      const nextNum = sanitizePlainText(req.body.chapterNumber, 10);
      if (nextNum && nextNum.toLowerCase() !== String(chapter.chapterNumber || '').toLowerCase()) {
        const dupNum = await NoteChapter.findOne({
          _id: { $ne: chapter._id },
          session: chapter.session,
          class: chapter.class,
          subject: chapter.subject,
          teacher: chapter.teacher,
          chapterNumber: new RegExp(`^${nextNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        }).select('_id title').lean();
        if (dupNum) {
          return errorResponse(res, `Chapter number "${nextNum}" is already used by "${dupNum.title}".`, 409);
        }
      }
      chapter.chapterNumber = nextNum;
      modified = true;
    }

    if (req.body.title !== undefined) {
      const nextTitle = sanitizePlainText(req.body.title, 180);
      if (!nextTitle) {
        return errorResponse(res, 'Chapter name cannot be empty.', 400);
      }
      const nextNorm = nextTitle.toLowerCase();
      if (nextNorm !== chapter.titleNormalized) {
        const dupTitle = await NoteChapter.findOne({
          _id: { $ne: chapter._id },
          session: chapter.session,
          class: chapter.class,
          subject: chapter.subject,
          teacher: chapter.teacher,
          titleNormalized: nextNorm,
        }).select('_id').lean();
        if (dupTitle) {
          return errorResponse(res, 'Another chapter with this name already exists in this class.', 409);
        }
      }
      chapter.title = nextTitle;
      chapter.titleNormalized = nextNorm;
      modified = true;
    }

    if (req.body.description !== undefined) {
      chapter.description = sanitizePlainText(req.body.description, 600);
      modified = true;
    }

    if (req.body.blocks !== undefined) {
      // Collect previously referenced images in working draft (not snapshot) for orphan cleanup
      const oldDraftImgs = new Map();
      (chapter.blocks || []).forEach((b) =>
        (b.images || []).forEach((img) => {
          if (img?.filePath) oldDraftImgs.set(img.filePath, img.publicId || '');
        })
      );

      const cleanBlocks = sanitizeBlocks(req.body.blocks);
      chapter.blocks = cleanBlocks;
      modified = true;

      // Remove images that are no longer referenced anywhere (neither new draft nor live snapshot)
      const keptPaths = collectChapterFilePaths(chapter);
      oldDraftImgs.forEach((publicId, p) => {
        if (!keptPaths.has(p)) {
          if (publicId) {
            deleteCloudinaryImage(publicId).catch(() => {});
          } else {
            unlinkNoteFileSafely(p);
          }
        }
      });
    }

    if (req.body.referenceLinks !== undefined) {
      chapter.referenceLinks = sanitizeReferenceLinks(req.body.referenceLinks);
      modified = true;
    }

    if (modified) {
      chapter.lastEditedBy = req.user._id;
      if (chapter.status === 'published') {
        chapter.hasUnpublishedChanges = true;
      }
      await chapter.save();
    }

    return successResponse(res, serializeChapter(chapter), 'Draft saved successfully');
  } catch (err) {
    if (err?.code === 11000) {
      return errorResponse(res, 'A chapter with this name already exists for this class and subject.', 409);
    }
    return next(err);
  }
};

/**
 * POST /api/notes/chapters/:id/publish
 */
const publishChapter = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const scope = await resolveTeacherNotesScope(req.user._id);
    if (!scope) return errorResponse(res, 'Active teacher profile not found.', 403);

    const chapter = await NoteChapter.findById(req.params.id);
    if (!chapter) return errorResponse(res, 'Chapter not found.', 404);

    if (!isOwnerTeacher(chapter, scope)) {
      return errorResponse(res, 'You are not authorized to publish this chapter.', 403);
    }

    const hasBlocks = Array.isArray(chapter.blocks) && chapter.blocks.length > 0;
    if (!hasBlocks) {
      return errorResponse(
        res,
        'Add at least one content block before publishing.',
        400
      );
    }

    const previousSnapshotPaths = new Set();
    if (chapter.publishedSnapshot) {
      if (chapter.publishedSnapshot.pdf?.filePath) previousSnapshotPaths.add(chapter.publishedSnapshot.pdf.filePath);
      (chapter.publishedSnapshot.blocks || []).forEach((b) =>
        (b.images || []).forEach((img) => img?.filePath && previousSnapshotPaths.add(img.filePath))
      );
    }

    const now = new Date();
    chapter.status = 'published';
    chapter.hasUnpublishedChanges = false;
    chapter.publishedAt = now;
    chapter.lastEditedBy = req.user._id;
    chapter.publishedSnapshot = {
      chapterNumber: chapter.chapterNumber,
      title: chapter.title,
      description: chapter.description,
      blocks: chapter.blocks,
      referenceLinks: Array.isArray(chapter.referenceLinks) ? chapter.referenceLinks : [],
      pdf: chapter.pdf,
      publishedAt: now,
    };

    await chapter.save();

    // Clean up any files removed in the previous snapshot revision
    const activePaths = collectChapterFilePaths(chapter);
    previousSnapshotPaths.forEach((p) => {
      if (!activePaths.has(p)) unlinkNoteFileSafely(p);
    });

    return successResponse(
      res,
      serializeChapter(chapter),
      'Notes published successfully'
    );
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/notes/chapters/:id/unpublish
 * Allowed for Admin (moderation) OR owning Teacher.
 */
const unpublishChapter = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const chapter = await NoteChapter.findById(req.params.id);
    if (!chapter) return errorResponse(res, 'Chapter not found.', 404);

    if (req.user.role !== 'admin') {
      const scope = await resolveTeacherNotesScope(req.user._id);
      if (!isOwnerTeacher(chapter, scope)) {
        return errorResponse(res, 'You are not authorized to unpublish this chapter.', 403);
      }
    }

    chapter.status = 'draft';
    chapter.hasUnpublishedChanges = false;
    chapter.lastEditedBy = req.user._id;
    await chapter.save();

    return successResponse(
      res,
      serializeChapter(chapter),
      'Chapter moved back to drafts'
    );
  } catch (err) {
    return next(err);
  }
};

/**
 * DELETE /api/notes/chapters/:id
 * Allowed for Admin OR owning Teacher.
 */
const deleteChapter = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const chapter = await NoteChapter.findById(req.params.id);
    if (!chapter) return errorResponse(res, 'Chapter not found.', 404);

    if (req.user.role !== 'admin') {
      const scope = await resolveTeacherNotesScope(req.user._id);
      if (!isOwnerTeacher(chapter, scope)) {
        return errorResponse(res, 'You are not authorized to delete this chapter.', 403);
      }
    }

    const filesToDelete = collectChapterFilePaths(chapter);
    const cloudinaryIds = new Set();
    const collectPublicIds = (src) => {
      if (!src || !Array.isArray(src.blocks)) return;
      src.blocks.forEach((b) =>
        (b.images || []).forEach((img) => {
          if (img?.publicId) cloudinaryIds.add(img.publicId);
        })
      );
    };
    collectPublicIds(chapter);
    collectPublicIds(chapter?.publishedSnapshot);

    await chapter.deleteOne();
    filesToDelete.forEach((p) => unlinkNoteFileSafely(p));
    cloudinaryIds.forEach((pid) => deleteCloudinaryImage(pid).catch(() => {}));

    return successResponse(res, { _id: String(chapter._id) }, 'Chapter deleted successfully');
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/notes/chapters/:id/upload-image
 * Uploads strictly to Cloudinary. Fails hard if Cloudinary is missing or rejects upload
 * (NO local disk fallback and NO MongoDB binary fallback).
 */
const uploadNoteImage = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return errorResponse(res, 'Invalid chapter ID.', 400);
    }

    const scope = await resolveTeacherNotesScope(req.user._id);
    const chapter = await NoteChapter.findById(req.params.id).select('teacher class').lean();
    if (!chapter) {
      return errorResponse(res, 'Chapter not found.', 404);
    }
    if (!isOwnerTeacher(chapter, scope)) {
      return errorResponse(res, 'You are not authorized to upload to this chapter.', 403);
    }

    if (!isCloudinaryConfigured()) {
      return errorResponse(
        res,
        'Cloudinary is not configured on the server. Note image upload is disabled — image was not saved.',
        503
      );
    }

    let uploaded;
    try {
      uploaded = await uploadImageBufferToCloudinary(req.file.buffer, {
        mimetype: req.file.mimetype,
        folder: 'lbs-school/notes',
      });
    } catch (cloudErr) {
      return errorResponse(
        res,
        `Cloudinary upload failed: ${cloudErr?.message || 'Unable to upload image'}. Image was not saved.`,
        502
      );
    }

    if (!uploaded?.secureUrl) {
      return errorResponse(
        res,
        'Cloudinary did not return a valid image URL. Image was not saved.',
        502
      );
    }

    return successResponse(
      res,
      {
        id: `img-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
        fileName: path.basename(String(req.file.originalname || 'image')).slice(0, 180),
        filePath: uploaded.secureUrl,
        publicId: uploaded.publicId || '',
        fileType: req.file.mimetype,
        fileSize: req.file.size,
      },
      'Image uploaded to Cloudinary successfully',
      201
    );
  } catch (err) {
    return next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────
// ADMIN MONITORING ENDPOINTS (kisne kitne notes banaya + kiska kaisa notes)
// ─────────────────────────────────────────────────────────────────────────

/**
 * GET /api/notes/admin/overview
 */
const getAdminNotesOverview = async (req, res, next) => {
  try {
    const requestedSession = req.query.session ? String(req.query.session).trim() : '';
    const { teacherId, classId, subjectId, status, search } = req.query;

    const [teachers, classes, subjects, allChapters, distinctSessions, school] = await Promise.all([
      Teacher.find({ isActive: { $ne: false } })
        .select('_id employeeId firstName lastName email subject photo assignedClasses')
        .sort({ firstName: 1, lastName: 1 })
        .lean(),
      Class.find({ isActive: { $ne: false } })
        .select('_id name section')
        .sort({ name: 1 })
        .lean(),
      Subject.find({ isActive: { $ne: false } })
        .select('_id name')
        .sort({ name: 1 })
        .lean(),
      NoteChapter.find(requestedSession && requestedSession !== 'all' ? { session: requestedSession } : {})
        .sort({ updatedAt: -1 })
        .lean(),
      NoteChapter.distinct('session'),
      buildSchoolMeta(),
    ]);

    const currentSession = getCurrentAcademicSession();
    const sessions = Array.from(new Set([currentSession, ...distinctSessions].filter(Boolean))).sort().reverse();

    // Build complete teacher-wise statistics (including teachers with 0 notes)
    const teacherStatsMap = new Map();
    teachers.forEach((t) => {
      const id = String(t._id);
      teacherStatsMap.set(id, {
        teacherId: id,
        employeeId: t.employeeId || '',
        name: `${t.firstName || ''} ${t.lastName || ''}`.trim(),
        email: t.email || '',
        subject: t.subject || '',
        photo: t.photo || '',
        assignedClasses: Array.isArray(t.assignedClasses) ? t.assignedClasses : [],
        totalChapters: 0,
        publishedCount: 0,
        draftCount: 0,
        updatedCount: 0,
        totalBlocks: 0,
        pdfCount: 0,
        subjectsUsed: new Set(),
        classesUsed: new Set(),
        lastUpdated: null,
      });
    });

    allChapters.forEach((ch) => {
      const tid = String(ch.teacher);
      if (!teacherStatsMap.has(tid)) {
        teacherStatsMap.set(tid, {
          teacherId: tid,
          employeeId: '',
          name: ch.teacherName || 'Teacher',
          email: '',
          subject: ch.subjectName || '',
          photo: '',
          assignedClasses: [],
          totalChapters: 0,
          publishedCount: 0,
          draftCount: 0,
          updatedCount: 0,
          totalBlocks: 0,
          pdfCount: 0,
          subjectsUsed: new Set(),
          classesUsed: new Set(),
          lastUpdated: null,
        });
      }
      const stat = teacherStatsMap.get(tid);
      stat.totalChapters += 1;
      if (ch.status === 'published') {
        stat.publishedCount += 1;
        if (ch.hasUnpublishedChanges) stat.updatedCount += 1;
      } else {
        stat.draftCount += 1;
      }
      stat.totalBlocks += Array.isArray(ch.blocks) ? ch.blocks.length : 0;
      if (ch.pdf?.filePath) stat.pdfCount += 1;
      if (ch.subjectName) stat.subjectsUsed.add(ch.subjectName);
      if (ch.className) stat.classesUsed.add(formatClassLabel({ name: ch.className, section: ch.section }));
      if (!stat.lastUpdated || new Date(ch.updatedAt) > new Date(stat.lastUpdated)) {
        stat.lastUpdated = ch.updatedAt;
      }
    });

    const teacherStats = Array.from(teacherStatsMap.values())
      .map((s) => ({
        ...s,
        subjectsUsed: Array.from(s.subjectsUsed),
        classesUsed: Array.from(s.classesUsed),
      }))
      .sort((a, b) => b.totalChapters - a.totalChapters || a.name.localeCompare(b.name));

    const kpis = buildTeacherChapterKpis(allChapters);
    const activeTeachersCount = teacherStats.filter((t) => t.totalChapters > 0).length;

    // Filter chapters for Admin Notes Registry
    let filteredChapters = allChapters;
    if (teacherId && teacherId !== 'all') {
      filteredChapters = filteredChapters.filter((ch) => String(ch.teacher) === String(teacherId));
    }
    if (classId && classId !== 'all') {
      filteredChapters = filteredChapters.filter((ch) => String(ch.class) === String(classId));
    }
    if (subjectId && subjectId !== 'all') {
      filteredChapters = filteredChapters.filter((ch) => String(ch.subject) === String(subjectId));
    }
    if (status === 'published') {
      filteredChapters = filteredChapters.filter((ch) => ch.status === 'published');
    } else if (status === 'draft') {
      filteredChapters = filteredChapters.filter((ch) => ch.status === 'draft');
    } else if (status === 'updated') {
      filteredChapters = filteredChapters.filter((ch) => ch.status === 'published' && ch.hasUnpublishedChanges);
    }
    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      filteredChapters = filteredChapters.filter(
        (ch) =>
          String(ch.title || '').toLowerCase().includes(q) ||
          String(ch.chapterNumber || '').toLowerCase().includes(q) ||
          String(ch.teacherName || '').toLowerCase().includes(q) ||
          String(ch.subjectName || '').toLowerCase().includes(q) ||
          String(ch.className || '').toLowerCase().includes(q)
      );
    }

    return successResponse(
      res,
      {
        session: requestedSession || 'all',
        currentSession,
        sessions,
        school,
        kpis: {
          ...kpis,
          activeTeachersCount,
          totalTeachersCount: teachers.length,
        },
        teacherStats,
        filters: {
          teachers: teacherStats.map((t) => ({ _id: t.teacherId, name: t.name, count: t.totalChapters })),
          classes: classes.map((c) => ({ _id: String(c._id), label: formatClassLabel(c) })),
          subjects: subjects.map((s) => ({ _id: String(s._id), name: s.name })),
        },
        chapters: filteredChapters.map(serializeChapter),
      },
      'Admin notes overview fetched successfully'
    );
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getNotesContext,
  getTeacherChapters,
  createChapter,
  getChapterById,
  updateChapter,
  publishChapter,
  unpublishChapter,
  deleteChapter,
  uploadNoteImage,
  getAdminNotesOverview,
  getCurrentAcademicSession,
};
