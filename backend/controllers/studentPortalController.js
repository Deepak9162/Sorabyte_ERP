/**
 * Student Portal Controller (Self-Scoped Read-Only APIs)
 *
 * Security invariants:
 * - Every handler relies strictly on `req.studentProfile` resolved server-side
 *   from the verified JWT (`req.user._id`) via `requireStudentSelf`.
 * - NEVER reads `studentId`, `userId`, or `classId` from `req.params`, `req.query`, or `req.body`.
 * - Students only ever receive published exams/schedules/results, approved homework,
 *   masked Aadhaar, and zero fee ledger / staff PII data.
 */

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const Homework = require('../models/Homework');
const IdentityCard = require('../models/IdentityCard');
const Announcement = require('../models/Announcement');
const Holiday = require('../models/Holiday');
const FeeLedger = require('../models/FeeLedger');
const FeeTransaction = require('../models/FeeTransaction');
const NoteChapter = require('../models/NoteChapter');
const adminService = require('../services/adminService');
const holidayService = require('../services/holidayService');
const { getHomeworkRetentionCutoff } = require('../services/homeworkCleanupService');
const { formatDateString, getStartOfDay } = require('../utils/dateUtils');
const timetableService = require('../services/timetableService');
const examService = require('../services/examService');
const marksheetService = require('../services/marksheetService');
const admitCardPdfCompiler = require('../utils/admitCardPdfCompiler');
const { sanitizeStudentForSelf } = require('../middleware/authPolicy');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const HOMEWORK_ROOT = path.resolve(__dirname, '../uploads/homework');
const NOTES_ROOT = path.resolve(__dirname, '../uploads/notes');

const getAuthorizedClassIdSet = (student) => {
  const ids = new Set();
  if (student?.class) {
    ids.add(String(student.class._id || student.class));
  }
  if (Array.isArray(student?.enrollmentHistory)) {
    for (const entry of student.enrollmentHistory) {
      if (entry?.class) ids.add(String(entry.class._id || entry.class));
    }
  }
  return ids;
};

const getCurrentClassId = (student) => (student?.class ? String(student.class._id || student.class) : null);

/**
 * @route GET /api/student/me/profile
 */
exports.getMyProfile = async (req, res, next) => {
  try {
    const safeProfile = sanitizeStudentForSelf(req.studentProfile);
    return successResponse(res, safeProfile, 'Student profile fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/attendance
 */
exports.getMyAttendance = async (req, res, next) => {
  try {
    const studentId = String(req.studentProfile._id);
    const [report, analysis, activeHolidays] = await Promise.all([
      adminService.getStudentAttendanceReport(studentId),
      adminService.getStudentAttendanceAnalysis(studentId),
      holidayService.getActiveHolidays(null, null, 'Students'),
    ]);

    const holidays = (activeHolidays || [])
      .map((h) => ({
        name: h.name || 'Holiday',
        type: h.type || 'School Holiday',
        startDate: formatDateString(h.startDate),
        endDate: formatDateString(h.endDate),
      }))
      .filter((h) => h.startDate && h.endDate);

    return successResponse(
      res,
      {
        report,
        analysis,
        holidays,
        admissionDate: formatDateString(req.studentProfile.admissionDate) || null,
        today: formatDateString(new Date()),
      },
      'Attendance fetched successfully'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/homework
 */
exports.getMyHomework = async (req, res, next) => {
  try {
    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return successResponse(res, [], 'No class assigned');
    }

    const section = String(req.studentProfile.section || '').trim();
    const retentionCutoff = getHomeworkRetentionCutoff();
    const filter = {
      class: classId,
      status: 'Approved',
      homeworkDate: { $gte: retentionCutoff },
    };
    if (section) {
      filter.$or = [{ section: '' }, { section: null }, { section: new RegExp(`^${section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }];
    }

    const items = await Homework.find(filter)
      .select('class className section subject subjectName teacherName homeworkDate submissionDate title description attachment referenceLinks homeworkType priority status createdAt')
      .sort({ homeworkDate: -1, createdAt: -1 })
      .limit(100)
      .lean();

    const safeItems = items.map((hw) => {
      const out = { ...hw };
      if (hw.attachment && hw.attachment.fileName) {
        out.attachment = {
          fileName: hw.attachment.fileName,
          fileType: hw.attachment.fileType,
          fileSize: hw.attachment.fileSize,
          downloadUrl: `/api/student/me/homework/${hw._id}/attachment`,
        };
      } else {
        out.attachment = null;
      }
      return out;
    });

    return successResponse(res, safeItems, 'Homework fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/homework/:id/attachment
 */
exports.downloadMyHomeworkAttachment = async (req, res, next) => {
  try {
    const hwId = req.params.id;
    if (!mongoose.isValidObjectId(String(hwId))) {
      return errorResponse(res, 'Invalid homework ID', 400);
    }

    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return errorResponse(res, 'Not authorized to access this attachment', 403);
    }

    const hw = await Homework.findById(hwId).select('class section status attachment').lean();
    if (!hw || !hw.attachment?.filePath) {
      return errorResponse(res, 'Attachment not found', 404);
    }

    if (String(hw.class) !== classId || hw.status !== 'Approved') {
      return errorResponse(res, 'You are not authorized to access this homework attachment', 403);
    }

    const safeName = path.basename(String(hw.attachment.filePath));
    const fullPath = path.resolve(HOMEWORK_ROOT, safeName);
    if (!fullPath.startsWith(HOMEWORK_ROOT + path.sep) || !fs.existsSync(fullPath)) {
      return errorResponse(res, 'File not found', 404);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName.replace(/"/g, '')}"`);
    return res.sendFile(fullPath);
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/timetable
 */
exports.getMyTimetable = async (req, res, next) => {
  try {
    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return errorResponse(res, 'No class assigned', 404);
    }

    const timetable = await timetableService.getTimetableByClass(classId);
    if (!timetable) {
      return errorResponse(res, 'Timetable not found for your class', 404);
    }

    const obj = typeof timetable.toObject === 'function' ? timetable.toObject() : { ...timetable };
    if (Array.isArray(obj.weeklySchedule)) {
      obj.weeklySchedule = obj.weeklySchedule.map((day) => ({
        ...day,
        slots: (day.slots || []).map((slot) => ({
          ...slot,
          teacher: slot.teacher
            ? {
                _id: slot.teacher._id,
                firstName: slot.teacher.firstName,
                lastName: slot.teacher.lastName,
                fullName: slot.teacher.fullName || `${slot.teacher.firstName || ''} ${slot.teacher.lastName || ''}`.trim(),
              }
            : null,
        })),
      }));
    }

    return successResponse(res, obj, 'Timetable fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/timetable/pdf
 */
exports.downloadMyTimetablePdf = async (req, res, next) => {
  try {
    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return errorResponse(res, 'No class assigned', 404);
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="My_Timetable.pdf"');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    await timetableService.generateTimetablePDF(classId, res, null);
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/exams
 */
exports.getMyExams = async (req, res, next) => {
  try {
    const classIds = Array.from(getAuthorizedClassIdSet(req.studentProfile));
    if (classIds.length === 0) {
      return successResponse(res, [], 'No published exams found');
    }

    const exams = await Exam.find({
      class: { $in: classIds },
      $or: [{ scheduleStatus: 'Published' }, { status: 'Published' }],
    })
      .populate('class', 'name section')
      .populate('schedule.subject', 'name type')
      .select('name examType session class section startDate endDate status scheduleStatus schedule instructions publishedAt')
      .sort({ startDate: -1, createdAt: -1 })
      .lean();

    // Hide unpublished schedules inside exams that only published results (and vice versa)
    const sanitized = exams.map((ex) => ({
      _id: ex._id,
      name: ex.name,
      examType: ex.examType,
      session: ex.session,
      class: ex.class,
      section: ex.section,
      startDate: ex.startDate,
      endDate: ex.endDate,
      schedulePublished: ex.scheduleStatus === 'Published',
      resultPublished: ex.status === 'Published',
      schedule: ex.scheduleStatus === 'Published' ? ex.schedule : [],
      instructions: ex.scheduleStatus === 'Published' ? ex.instructions : '',
      publishedAt: ex.publishedAt || null,
    }));

    return successResponse(res, sanitized, 'Published exams fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/exams/:examId/date-sheet/pdf
 */
exports.downloadMyDateSheetPdf = async (req, res, next) => {
  try {
    const { examId } = req.params;
    if (!mongoose.isValidObjectId(String(examId))) {
      return errorResponse(res, 'Invalid exam ID', 400);
    }

    const exam = await Exam.findById(examId).select('class scheduleStatus name examType').lean();
    if (!exam) return errorResponse(res, 'Exam not found', 404);

    const allowedClasses = getAuthorizedClassIdSet(req.studentProfile);
    if (!allowedClasses.has(String(exam.class))) {
      return errorResponse(res, 'You are not authorized to access this exam', 403);
    }
    if (exam.scheduleStatus !== 'Published') {
      return errorResponse(res, 'Exam date sheet has not been published yet', 403);
    }

    const scheduleData = await examService.getExamSchedule(examId, { role: 'admin' });
    const safeName = String(exam.name || exam.examType || 'Exam').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="DateSheet_${safeName}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    await admitCardPdfCompiler.compileDateSheetPdf(scheduleData, res);
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/exams/:examId/admit-card/pdf
 */
exports.downloadMyAdmitCardPdf = async (req, res, next) => {
  try {
    const { examId } = req.params;
    if (!mongoose.isValidObjectId(String(examId))) {
      return errorResponse(res, 'Invalid exam ID', 400);
    }

    const exam = await Exam.findById(examId).select('class scheduleStatus name examType').lean();
    if (!exam) return errorResponse(res, 'Exam not found', 404);

    const allowedClasses = getAuthorizedClassIdSet(req.studentProfile);
    if (!allowedClasses.has(String(exam.class))) {
      return errorResponse(res, 'You are not authorized to access this admit card', 403);
    }
    if (exam.scheduleStatus !== 'Published') {
      return errorResponse(res, 'Admit card is not available until the exam schedule is published', 403);
    }

    const safeName = String(exam.name || exam.examType || 'Exam').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 50);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="AdmitCard_${safeName}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    await admitCardPdfCompiler.compileBulkAdmitCardsPdf(
      {
        examId,
        classId: exam.class,
        studentId: req.studentProfile._id,
      },
      res
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/results
 */
exports.getMyPublishedResults = async (req, res, next) => {
  try {
    const classIds = Array.from(getAuthorizedClassIdSet(req.studentProfile));
    if (classIds.length === 0) {
      return successResponse(res, [], 'No published results found');
    }

    const exams = await Exam.find({
      class: { $in: classIds },
      status: 'Published',
    })
      .populate('class', 'name section')
      .select('name examType session class section publishedAt startDate endDate')
      .sort({ publishedAt: -1, createdAt: -1 })
      .lean();

    return successResponse(res, exams, 'Published results list fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/results/:examId
 */
exports.getMyResultByExam = async (req, res, next) => {
  try {
    const { examId } = req.params;
    if (!mongoose.isValidObjectId(String(examId))) {
      return errorResponse(res, 'Invalid exam ID', 400);
    }

    const exam = await Exam.findById(examId).select('class status').lean();
    if (!exam) return errorResponse(res, 'Exam not found', 404);

    const allowedClasses = getAuthorizedClassIdSet(req.studentProfile);
    if (!allowedClasses.has(String(exam.class))) {
      return errorResponse(res, 'You are not authorized to access this result', 403);
    }
    if (exam.status !== 'Published') {
      return errorResponse(res, 'Result has not been published yet', 403);
    }

    const result = await marksheetService.getStudentResult(String(req.studentProfile._id), String(examId));
    return successResponse(res, result, 'Result fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/results/:examId/pdf
 */
exports.downloadMyResultPdf = async (req, res, next) => {
  try {
    const { examId } = req.params;
    if (!mongoose.isValidObjectId(String(examId))) {
      return errorResponse(res, 'Invalid exam ID', 400);
    }

    const exam = await Exam.findById(examId).select('class status name examType').lean();
    if (!exam) return errorResponse(res, 'Exam not found', 404);

    const allowedClasses = getAuthorizedClassIdSet(req.studentProfile);
    if (!allowedClasses.has(String(exam.class))) {
      return errorResponse(res, 'You are not authorized to access this marksheet', 403);
    }
    if (exam.status !== 'Published') {
      return errorResponse(res, 'Marksheet is not available until the result is published', 403);
    }

    const resultData = await marksheetService.getStudentResult(String(req.studentProfile._id), String(examId));
    const marksheetPdfCompiler = require('../utils/marksheetPdfCompiler');
    const safeName = String(exam.name || exam.examType || 'Result').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 50);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Marksheet_${safeName}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    await marksheetPdfCompiler.compileStudentMarksheetPdf(resultData, res);
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/id-card
 * Reuses identityCardService.getActiveCardQr to return the student's own active
 * card metadata + scannable verification QR image (never exposes tokenHash/tokenEncrypted).
 */
exports.getMyIdCard = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');

    const identityCardService = require('../services/identityCardService');
    const { card, qrDataUrl } = await identityCardService.getActiveCardQr({
      subjectType: 'student',
      subjectId: req.studentProfile._id,
    });

    if (!card) {
      return successResponse(res, null, 'No active ID card issued');
    }

    return successResponse(
      res,
      { ...card, qrDataUrl: qrDataUrl || '' },
      'Active ID card fetched'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/announcements
 */
exports.getMyAnnouncements = async (req, res, next) => {
  try {
    const now = new Date();
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const startOfToday = getStartOfDay(now) || now;

    const [announcements, upcomingHolidays] = await Promise.all([
      Announcement.find({
        createdAt: { $gte: cutoff },
        audience: { $in: ['students', 'all'] },
      })
        .populate('createdBy', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Holiday.find({
        status: 'Active',
        applicableTo: { $in: ['Students', 'Both'] },
        endDate: { $gte: startOfToday },
      })
        .sort({ startDate: 1 })
        .limit(20)
        .lean(),
    ]);

    const formatIstShort = (d) =>
      new Date(d).toLocaleDateString('en-US', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });

    const seenHolidayTitles = new Set();
    const safeAnnouncements = announcements.map((item) => {
      const title = item.title || 'School Announcement';
      if (title.toLowerCase().startsWith('upcoming holiday:')) {
        seenHolidayTitles.add(title.trim().toLowerCase());
      }
      return {
        _id: item._id,
        title,
        content: item.content || '',
        publisher: item.createdBy?.name || 'School Administration',
        createdAt: item.createdAt,
      };
    });

    // Always include active upcoming/ongoing student holidays (even if older than 24h or missing audience)
    const holidayNotices = [];
    for (const h of upcomingHolidays) {
      const title = `Upcoming Holiday: ${h.name}`;
      if (seenHolidayTitles.has(title.trim().toLowerCase())) continue;
      seenHolidayTitles.add(title.trim().toLowerCase());

      const startKey = formatDateString(h.startDate);
      const endKey = formatDateString(h.endDate);
      const dateStr =
        startKey && endKey && startKey === endKey
          ? formatIstShort(h.startDate)
          : `${formatIstShort(h.startDate)} to ${formatIstShort(h.endDate)}`;
      const targetStr = h.applicableTo === 'Both' ? 'Students and Staff' : h.applicableTo;

      holidayNotices.push({
        _id: `holiday-${h._id}`,
        title,
        content: `School will remain closed for ${targetStr} on ${dateStr} due to ${h.name}.`,
        publisher: 'School Administration',
        createdAt: h.createdAt || h.startDate,
      });
    }

    const merged = [...safeAnnouncements, ...holidayNotices].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return successResponse(res, merged, 'Announcements fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/fees
 * Strictly read-only fee ledger & non-reversed payment history for the authenticated student only.
 * Never exposes write operations or other students' financial records.
 */
exports.getMyFees = async (req, res, next) => {
  try {
    const studentObjId = req.studentProfile._id;
    const ledgers = await FeeLedger.find({ studentId: studentObjId })
      .sort({ academicYear: -1 })
      .lean();

    const transactions = await FeeTransaction.find({
      student: studentObjId,
      status: { $ne: 'Reversed' },
    })
      .select('amount type status paymentDate receiptNumber month academicYear paymentMode transportAmount customFees allocations balanceDueAfterPayment')
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean();

    const sessions = ledgers.map((l) => l.academicYear).filter(Boolean);
    if (sessions.length === 0 && req.studentProfile.session) {
      sessions.push(req.studentProfile.session);
    }

    const bySession = {};
    for (const ledger of ledgers) {
      const year = ledger.academicYear;
      const months = (ledger.monthlyFees || []).map((m) => {
        const tuitionAmt = Number(m.amount) || 0;
        const transportAmt = Number(m.transportAmount) || 0;
        const fee = tuitionAmt + transportAmt;
        const waived = Number(m.waivedAmount) || 0;
        const received = (Number(m.paidAmount) || 0) + (Number(m.transportPaidAmount) || 0);
        const due = Math.max(0, fee - received - (m.manualWaived ? Math.max(0, fee - received) : waived));
        let status = 'Unpaid';
        if (m.status === 'EXEMPTED' || m.manualWaived || (fee > 0 && due === 0)) status = 'Paid';
        else if (received > 0) status = 'Partially Paid';
        return {
          month: m.month,
          fee,
          tuitionAmount: tuitionAmt,
          transportAmount: transportAmt,
          waivedAmount: m.manualWaived ? Math.max(0, fee - received) : waived,
          received,
          due,
          status,
          paidOn: m.paidOn || null,
          isWaived: Boolean(m.manualWaived || m.status === 'EXEMPTED'),
        };
      });

      const customFees = (ledger.customFees || []).map((c) => {
        const amt = Number(c.amount) || 0;
        const paid = Number(c.paidAmount) || 0;
        return {
          _id: c._id,
          name: c.name,
          amount: amt,
          paidAmount: paid,
          due: Math.max(0, amt - paid),
          status: c.status === 'PAID' || paid >= amt ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid',
        };
      });

      const payments = transactions
        .filter((t) => t.academicYear === year && t.status === 'Paid')
        .map((t) => ({
          _id: t._id,
          receiptNumber: t.receiptNumber || String(t._id),
          amount: Number(t.amount) || 0,
          paymentDate: t.paymentDate || null,
          month: t.month || '',
          paymentMode: t.paymentMode || 'CASH',
          allocations: Array.isArray(t.allocations)
            ? t.allocations.map((a) => ({
                month: a.month,
                amount: (Number(a.tuitionAmount) || 0) + (Number(a.transportAmount) || 0),
              }))
            : [],
          customFees: Array.isArray(t.customFees)
            ? t.customFees.map((c) => ({ name: c.name, amount: Number(c.amount) || 0 }))
            : [],
        }));

      const totalFee =
        months.reduce((s, m) => s + m.fee, 0) + customFees.reduce((s, c) => s + c.amount, 0);
      const totalPaid =
        months.reduce((s, m) => s + m.received, 0) + customFees.reduce((s, c) => s + c.paidAmount, 0);
      const totalDue =
        months.reduce((s, m) => s + m.due, 0) + customFees.reduce((s, c) => s + c.due, 0);

      bySession[year] = {
        academicYear: year,
        classLabel: req.studentProfile.className
          ? `${req.studentProfile.className}${req.studentProfile.section ? `-${req.studentProfile.section}` : ''}`
          : '',
        summary: {
          total: totalFee,
          paid: totalPaid,
          due: totalDue,
        },
        months,
        customFees,
        payments,
      };
    }

    return successResponse(res, { sessions, bySession }, 'Student fees fetched successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/notes
 * Strictly returns Teacher-published study notes (`status: 'published'`, `publishedSnapshot` only)
 * for the authenticated student's own class. Zero drafts or unpublished edits ever exposed.
 */
exports.getMyNotes = async (req, res, next) => {
  try {
    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return successResponse(res, { subjects: [] }, 'No class assigned');
    }

    const section = String(req.studentProfile.section || '').trim();
    const filter = {
      class: classId,
      status: 'published',
      publishedSnapshot: { $ne: null },
    };
    if (section) {
      filter.$or = [
        { section: '' },
        { section: null },
        { section: new RegExp(`^${section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      ];
    }

    const chapters = await NoteChapter.find(filter)
      .select('subject subjectName teacherName section publishedAt updatedAt publishedSnapshot')
      .sort({ subjectName: 1, publishedAt: -1 })
      .lean();

    const subjectMap = new Map();
    for (const ch of chapters) {
      const snap = ch.publishedSnapshot;
      if (!snap) continue;
      const subId = String(ch.subject);
      if (!subjectMap.has(subId)) {
        subjectMap.set(subId, {
          id: subId,
          name: ch.subjectName || 'Subject',
          chapters: [],
        });
      }

      const safeBlocks = (Array.isArray(snap.blocks) ? snap.blocks : []).map((b) => ({
        id: b.id,
        type: b.type,
        title: b.title || '',
        content: b.content || '',
        items: Array.isArray(b.items) ? b.items : [],
        images: (Array.isArray(b.images) ? b.images : []).map((img) => {
          const rawPath = String(img.filePath || '').trim();
          const isCloudinary = /^https:\/\/res\.cloudinary\.com\//i.test(rawPath);
          const fname = isCloudinary ? '' : path.basename(rawPath);
          return {
            id: img.id,
            fileName: img.fileName || fname || 'Note image',
            url: isCloudinary
              ? rawPath
              : fname
                ? `/api/student/me/notes/media/${encodeURIComponent(fname)}`
                : '',
          };
        }),
      }));

      subjectMap.get(subId).chapters.push({
        id: String(ch._id),
        chapterNumber: snap.chapterNumber || '',
        title: snap.title || 'Untitled Chapter',
        description: snap.description || '',
        teacherName: ch.teacherName || 'Teacher',
        publishedAt: snap.publishedAt || ch.publishedAt || ch.updatedAt,
        hasText: safeBlocks.length > 0,
        blocks: safeBlocks,
        referenceLinks: Array.isArray(snap.referenceLinks) ? snap.referenceLinks : [],
      });
    }

    return successResponse(
      res,
      { subjects: Array.from(subjectMap.values()) },
      'Published notes fetched successfully'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @route GET /api/student/me/notes/media/:filename
 * Serves note image strictly if referenced inside a PUBLISHED snapshot for the student's own class.
 */
exports.downloadMyNoteMedia = async (req, res, next) => {
  try {
    const rawFilename = req.params.filename;
    if (typeof rawFilename !== 'string' || !rawFilename.trim()) {
      return errorResponse(res, 'Invalid filename', 400);
    }
    const decoded = decodeURIComponent(rawFilename);
    if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('..') || decoded.includes('\0')) {
      return errorResponse(res, 'Invalid filename', 400);
    }
    const safeName = path.basename(decoded);
    const fullPath = path.resolve(NOTES_ROOT, safeName);
    if (!fullPath.startsWith(NOTES_ROOT + path.sep)) {
      return errorResponse(res, 'Invalid filename', 400);
    }

    const classId = getCurrentClassId(req.studentProfile);
    if (!classId) {
      return errorResponse(res, 'Unauthorized', 403);
    }

    const apiPath = `/api/files/notes/${safeName}`;
    const authorized = await NoteChapter.exists({
      class: classId,
      status: 'published',
      'publishedSnapshot.blocks.images.filePath': apiPath,
    });
    if (!authorized) {
      return errorResponse(res, 'You are not authorized to access this note image', 403);
    }

    if (!fs.existsSync(fullPath)) {
      return errorResponse(res, 'File not found', 404);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Content-Disposition', `inline; filename="${safeName.replace(/"/g, '')}"`);
    return res.sendFile(fullPath);
  } catch (error) {
    next(error);
  }
};
