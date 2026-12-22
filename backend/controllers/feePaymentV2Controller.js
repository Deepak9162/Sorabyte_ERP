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
exports.getStudentLedgerClassification = run((req) => service.getStudentLedgerClassification(req.params.studentId, req.params.academicSessionId, req.user), 'Student ledger version classified');
exports.previewPayment = run((req) => service.previewPayment(req.body), 'V2 payment preview generated');
exports.recordPayment = run((req) => service.recordPayment(req.body, req.user), 'V2 payment processed');
exports.getStudentHistory = run((req) => service.listStudentHistory(req.params.studentId, req.params.academicSessionId), 'V2 payment history fetched');
exports.getStudentActivity = run((req) => service.listStudentActivity(req.params.studentId, req.params.academicSessionId, req.query, req.user), 'V2 student financial activity fetched');
exports.previewCustomFee = run((req) => service.previewCustomFee(req.body, req.user), 'V2 custom fee preview generated');
exports.createCustomFee = run((req) => service.createCustomFee(req.body, req.user), 'V2 custom fee created', 201);
exports.cancelCustomFee = run((req) => service.cancelCustomFee(req.params.studentId, req.params.academicSessionId, req.params.itemKey, req.body, req.user), 'V2 custom fee cancelled');
exports.findReceipt = run((req) => service.findByReceipt(req.params.receiptNumber, req.user), 'V2 receipt identity fetched');
exports.findPaymentByReference = run((req) => {
  if (req.query?.class !== undefined) {
    const error = new Error('V2 payment lookup does not accept a payment class; use ledgerVersion=V2_PAISE.');
    error.statusCode = 400;
    error.code = 'INVALID_PAYMENT_CLASS';
    throw error;
  }
  if (req.query?.ledgerVersion !== undefined && req.query.ledgerVersion !== 'V2_PAISE') {
    const error = new Error('Invalid ledgerVersion; V2 payment lookup requires V2_PAISE.');
    error.statusCode = 400;
    error.code = 'INVALID_LEDGER_VERSION';
    throw error;
  }
  return service.findPaymentByReference(req.params.reference, req.user);
}, 'V2 payment fetched');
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
