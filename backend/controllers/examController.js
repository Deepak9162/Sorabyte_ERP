/**
 * Exam Controller
 * 
 * Express request handlers for Exam creation, listing, detail retrieval, updating,
 * subject configuration, and deletion.
 */

const examService = require('../services/examService');
const { successResponse, errorResponse } = require('../utils/apiResponse');

exports.getMarksEntryOptions = async (req, res, next) => {
  try {
    const options = await examService.getMarksEntryOptions(req.user);
    return successResponse(res, options, 'Marks entry options fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getApplicabilityStudents = async (req, res, next) => {
  try {
    const students = await examService.getApplicabilityStudents(req.query.classId);
    return successResponse(res, students, 'Applicability students fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.createExam = async (req, res, next) => {
  try {
    const exam = await examService.createExam(req.body, req.user._id);
    return successResponse(res, exam, 'Exam created successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.createMonthlyExam = async (req, res, next) => {
  try {
    const exam = await examService.createMonthlyExam(req.body, req.user);
    return successResponse(res, exam, 'Monthly subject test created successfully', 201);
  } catch (error) { next(error); }
};

exports.getAllExams = async (req, res, next) => {
  try {
    if (req.user && req.user.role === 'teacher') {
      const { getTeacherScope } = require('../middleware/authPolicy');
      const scope = await getTeacherScope(req.user._id);
      const requestedClassId = req.query.classId || req.query.class;
      if (requestedClassId && !scope.assignedClassIdSet.has(String(requestedClassId))) {
        return errorResponse(res, 'You are not authorized to view exams for this class', 403);
      }
      const exams = await examService.getAllExams(req.query);
      const scoped = Array.isArray(exams)
        ? exams.filter((ex) => {
            const cId = ex && ex.class ? (ex.class._id || ex.class) : null;
            return cId && scope.assignedClassIdSet.has(String(cId));
          })
        : exams;
      return successResponse(res, scoped, 'Exams retrieved successfully');
    }
    const exams = await examService.getAllExams(req.query);
    return successResponse(res, exams, 'Exams retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getExamById = async (req, res, next) => {
  try {
    const exam = await examService.getExamById(req.params.id);
    return successResponse(res, exam, 'Exam fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getExamManagementInfo = async (req, res, next) => {
  try {
    const info = await examService.getExamManagementInfo(req.params.id);
    return successResponse(res, info, 'Exam management information fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateExam = async (req, res, next) => {
  try {
    const exam = await examService.updateExam(req.params.id, req.body, req.user._id);
    return successResponse(res, exam, 'Exam updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.configureExamSubjects = async (req, res, next) => {
  try {
    const subjectsConfig = req.body.subjectsConfig || req.body.subjects;
    const exam = await examService.configureExamSubjects(
      req.params.id,
      subjectsConfig,
      req.user._id,
      { confirmExistingMarksImpact: req.body.confirmExistingMarksImpact === true }
    );
    return successResponse(res, exam, 'Exam subjects configured successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteExam = async (req, res, next) => {
  try {
    const result = await examService.deleteExam(req.params.id);
    return successResponse(res, result, 'Exam deleted successfully');
  } catch (error) {
    next(error);
  }
};

exports.finalizeExamResult = async (req, res, next) => {
  try {
    const exam = await examService.finalizeExamResult(req.params.id, req.user._id);
    return successResponse(res, exam, 'Exam result finalized successfully');
  } catch (error) {
    next(error);
  }
};

exports.publishExamResult = async (req, res, next) => {
  try {
    const exam = await examService.publishExamResult(req.params.id, req.user._id);
    return successResponse(res, exam, 'Exam result published successfully');
  } catch (error) {
    next(error);
  }
};

exports.reopenExamResult = async (req, res, next) => {
  try {
    const { reason } = req.body;
    const exam = await examService.reopenExamResult(req.params.id, reason, req.user._id);
    return successResponse(res, exam, 'Exam result reopened successfully');
  } catch (error) {
    next(error);
  }
};

exports.getExamAnalytics = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { classId, section } = req.query;
    const analytics = await examService.getExamAnalytics({ examId: id, classId, section });
    return successResponse(res, analytics, 'Exam analytics fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.checkExamReadiness = async (req, res, next) => {
  try {
    const readiness = await examService.checkExamReadiness(req.params.id);
    return successResponse(res, readiness, 'Exam readiness status checked successfully');
  } catch (error) {
    next(error);
  }
};

exports.copyExamConfiguration = async (req, res, next) => {
  try {
    const { sourceExamId } = req.body;
    const exam = await examService.copyExamConfiguration({
      sourceExamId,
      targetExamId: req.params.id,
      userId: req.user._id,
    });
    return successResponse(res, exam, 'Exam configuration copied successfully');
  } catch (error) {
    next(error);
  }
};

exports.saveExamSchedule = async (req, res, next) => {
  try {
    const { schedule, instructions } = req.body;
    const exam = await examService.saveExamSchedule({
      examId: req.params.id,
      schedule,
      instructions,
      userId: req.user._id,
    });
    return successResponse(res, exam, 'Exam date sheet schedule saved successfully');
  } catch (error) {
    next(error);
  }
};

exports.publishExamSchedule = async (req, res, next) => {
  try {
    const exam = await examService.publishExamSchedule(req.params.id, req.user._id);
    return successResponse(res, exam, 'Exam date sheet schedule published successfully');
  } catch (error) {
    next(error);
  }
};

exports.getExamSchedule = async (req, res, next) => {
  try {
    const scheduleData = await examService.getExamSchedule(req.params.id, req.user);
    return successResponse(res, scheduleData, 'Exam date sheet fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.generateDateSheetPdf = async (req, res, next) => {
  try {
    const { id } = req.params;
    const scheduleData = await examService.getExamSchedule(id, req.user);
    const admitCardPdfCompiler = require('../utils/admitCardPdfCompiler');

    const safeName = String(scheduleData.name || scheduleData.examType || 'Exam')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 60);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="DateSheet_${safeName}.pdf"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    await admitCardPdfCompiler.compileDateSheetPdf(scheduleData, res);
  } catch (error) {
    next(error);
  }
};

exports.generateBulkAdmitCardsPdf = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { classId, section, studentId } = req.query;
    const admitCardPdfCompiler = require('../utils/admitCardPdfCompiler');

    // Validate exam access and student availability before streaming PDF headers
    const scheduleData = await examService.getExamSchedule(id, req.user);
    const safeName = String(scheduleData.name || scheduleData.examType || 'Exam')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 50);

    const filename = studentId
      ? `AdmitCard_${safeName}.pdf`
      : `AdmitCards_${safeName}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');

    await admitCardPdfCompiler.compileBulkAdmitCardsPdf(
      { examId: id, classId, section, studentId },
      res
    );
  } catch (error) {
    next(error);
  }
};
