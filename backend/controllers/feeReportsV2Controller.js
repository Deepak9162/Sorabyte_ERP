const service = require('../services/feeReportsV2Service');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const run = (method, message) => async (req, res, next) => {
  try {
    const data = await service[method](req.query, req.user);
    return successResponse(res, data, message);
  } catch (error) {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    if (error.name === 'CastError' || error.name === 'ValidationError') return errorResponse(res, error.message, 400);
    return next(error);
  }
};

exports.dashboard = run('getDashboard', 'V2 fee collection dashboard fetched');
exports.collectionSummary = run('getCollectionSummary', 'V2 collection summary fetched');
exports.monthlyCollection = run('getMonthlyCollection', 'V2 monthly collection fetched');
exports.outstanding = run('getOutstanding', 'V2 outstanding report fetched');
exports.allocations = run('getAllocations', 'V2 payment allocations fetched');
