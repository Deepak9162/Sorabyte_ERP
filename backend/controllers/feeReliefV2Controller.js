const service = require('../services/feeReliefV2Service');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const run = (handler, message, status = 200) => async (req, res, next) => {
  try {
    const data = await handler(req);
    return successResponse(res, data, message, status);
  } catch (error) {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    if (error.name === 'ValidationError' || error.name === 'CastError' || error.code === 11000 ||
        /required|invalid|not found|already|must|cannot|exceeds|does not belong|does not match/i.test(error.message || '')) {
      const statusCode = error.code === 11000 ? 409 : 400;
      return errorResponse(res, error.code === 11000 ? 'Duplicate financial request identity' : error.message, statusCode);
    }
    return next(error);
  }
};

exports.getStatus = run(() => service.getReliefStatus(), 'Fee relief infrastructure status fetched');
exports.previewWaiver = run((req) => service.previewWaiver(req.body, req.user), 'Waiver preview generated');
exports.createWaiver = run((req) => service.createWaiverRequest(req.body, req.user), 'Waiver request submitted for approval', 201);
exports.listWaivers = run((req) => service.listWaiverRequests(req.query, req.user), 'Waiver requests fetched');
exports.getWaiver = run((req) => service.getWaiverDetails(req.params.waiverId, req.user), 'Waiver details fetched');
exports.submitWaiver = run((req) => service.submitWaiverDraft(req.params.waiverId, req.user), 'Waiver draft submitted');
exports.approveWaiver = run((req) => service.approveWaiver(req.params.waiverId, req.body, req.user), 'Waiver approved and applied');
exports.rejectWaiver = run((req) => service.rejectWaiver(req.params.waiverId, req.body.reason, req.user), 'Waiver request rejected');
exports.cancelWaiver = run((req) => service.cancelWaiver(req.params.waiverId, req.user), 'Waiver request cancelled');
exports.studentHistory = run((req) => service.getStudentReliefHistory(req.params.studentId, req.query.academicSessionId, req.user), 'Student fee relief history fetched');
exports.report = run((req) => service.getReliefReport(req.query, req.user), 'Fee relief report generated');

exports.createSettlement = run((req) => service.createSettlement(req.body, req.user), 'Settlement request submitted for approval', 201);
exports.listSettlements = run((req) => service.listSettlements(req.query, req.user), 'Settlement requests fetched');
exports.submitSettlement = run((req) => service.submitSettlementDraft(req.params.settlementId, req.user), 'Settlement draft submitted');
exports.approveSettlement = run((req) => service.approveSettlement(req.params.settlementId, req.body, req.user), 'Settlement approved and applied');
exports.rejectSettlement = run((req) => service.rejectSettlement(req.params.settlementId, req.body.reason, req.user), 'Settlement request rejected');
exports.cancelSettlement = run((req) => service.cancelSettlement(req.params.settlementId, req.user), 'Settlement request cancelled');
exports.adjustmentHistory = run((req) => service.getAdjustmentHistory(req.query, req.user), 'Fee adjustment history fetched');
