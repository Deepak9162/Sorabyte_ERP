const service = require('../services/financialSetupService');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const run = (handler, message, status = 200) => async (req, res, next) => {
  try {
    const data = await handler(req, req.user);
    return successResponse(res, data, message, status);
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError' || error.code === 11000 || /required|invalid|not found|already|locked|must|cannot|does not match|add at least|between|applicable/i.test(error.message || '')) {
      return errorResponse(res, error.code === 11000 ? 'A matching financial configuration already exists' : error.message, error.code === 11000 ? 409 : 400);
    }
    return next(error);
  }
};

exports.listSessions = run((req, user) => service.listSessions(user), 'Academic sessions fetched');
exports.createSession = run((req, user) => service.createSession(req.body, user), 'Academic session created', 201);
exports.updateSession = run((req, user) => service.updateSession(req.params.sessionId, req.body, user), 'Academic session updated');
exports.activateSession = run((req, user) => service.activateSession(req.params.sessionId, user), 'Academic session activated');
exports.closeSession = run((req, user) => service.closeSession(req.params.sessionId, user), 'Academic session closed');
exports.listFeeHeads = run((req, user) => service.listFeeHeads(user), 'Fee heads fetched');
exports.createFeeHead = run((req, user) => service.createFeeHead(req.body, user), 'Fee head created', 201);
exports.updateFeeHead = run((req, user) => service.updateFeeHead(req.params.feeHeadId, req.body, user), 'Fee head updated');
exports.listStructures = run((req, user) => service.listStructures(user, req.query), 'Fee structures fetched');
exports.previewStructure = run((req, user) => service.previewStructure(req.body, user), 'Fee structure preview generated');
exports.saveStructures = run((req, user) => service.createOrVersionStructures(req.body, user), 'Fee structure versions saved', 201);
exports.createAssignment = run((req, user) => service.createAssignment(req.body, user), 'Student fee assigned', 201);
exports.bulkAssign = run((req, user) => service.bulkAssign(req.body, user), 'Bulk assignment completed');
exports.listAssignments = run((req, user) => service.listAssignments(user, req.query), 'Fee assignments fetched');
exports.getStudentAssignment = run((req, user) => service.getStudentAssignment(req.params.studentId, req.params.sessionId, user), 'Student fee assignments fetched');
exports.listTransport = run((req, user) => service.listTransportAssignments(user, req.query), 'Transport assignments fetched');
exports.saveTransport = run((req, user) => service.saveTransportAssignment(req.body, user), 'Transport configuration saved', 201);
exports.previewBilling = run((req, user) => service.previewBilling(req.body, user), 'Billing preview generated');
exports.generateLedger = run((req, user) => service.generateLedger(req.body, user), 'Fee ledger generation completed');
exports.getStudentLedger = run((req, user) => service.getStudentLedger(req.params.studentId, req.params.sessionId, user), 'Student ledger fetched');
exports.getClassSummary = run((req, user) => service.getClassSummary(req.params.classId, req.params.sessionId, user), 'Class billing summary fetched');
