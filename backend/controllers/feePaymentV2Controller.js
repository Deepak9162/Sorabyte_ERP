const service = require('../services/feePaymentV2Service');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const run = (handler, message, status = 200) => async (req, res, next) => {
  try {
    const data = await handler(req);
    return successResponse(res, data, message, status);
  } catch (error) {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    if (error.name === 'ValidationError' || error.name === 'CastError') return errorResponse(res, error.message, 400);
    if (error.code === 11000) return errorResponse(res, 'Duplicate payment or receipt identity; verify payment history before retrying', 409);
    return next(error);
  }
};

exports.getStatus = run(() => service.getPaymentStatus(), 'V2 payment readiness fetched');
exports.getStudentLedger = run((req) => service.getStudentLedger(req.params.studentId, req.params.academicSessionId), 'V2 student ledger fetched');
exports.previewPayment = run((req) => service.previewPayment(req.body), 'V2 payment preview generated');
exports.recordPayment = run((req) => service.recordPayment(req.body, req.user), 'V2 payment processed');
exports.getStudentHistory = run((req) => service.listStudentHistory(req.params.studentId, req.params.academicSessionId), 'V2 payment history fetched');
exports.findReceipt = run((req) => service.findByReceipt(req.params.receiptNumber, req.user), 'V2 receipt identity fetched');
exports.findPaymentByReference = run((req) => service.findPaymentByReference(req.params.reference, req.user), 'V2 payment fetched');
exports.downloadReceiptPdf = async (req, res, next) => {
  try {
    const { buffer, receiptNumber } = await require('../services/feeReceiptV2PdfService').buildReceiptPdf(req.params.receiptNumber, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', 'attachment; filename="v2_receipt_' + receiptNumber.replace(/[^A-Za-z0-9._-]/g, '_') + '.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(buffer);
  } catch (error) {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    return next(error);
  }
};
exports.previewReversal = run((req) => service.previewReversal(req.body, req.user), 'V2 reversal allocation preview generated');
exports.listReversals = run((req) => service.listReversals(req.query, req.user), 'V2 reversal requests fetched');
exports.requestReversal = run((req) => service.requestReversal(req.body, req.user), 'V2 reversal request created', 201);
exports.approveReversal = run((req) => service.approveReversal(req.params.reversalId, req.user), 'V2 payment reversal processed');
exports.rejectReversal = run((req) => service.rejectReversal(req.params.reversalId, req.body?.decisionReason, req.user), 'V2 reversal request rejected');
