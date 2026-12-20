const service = require('../services/billingAuthorityService');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const wrap = (handler, message, status = 200) => async (req, res, next) => {
  try {
    const data = await handler(req);
    return successResponse(res, data, message, status);
  } catch (error) {
    if (error.statusCode) return errorResponse(res, error.message, error.statusCode);
    return next(error);
  }
};

exports.overview = wrap((req) => service.listOverview({ instituteKey: req.user?.instituteKey || 'default', limit: req.query.limit }), 'Billing authority overview fetched');
exports.assess = wrap((req) => service.assessEligibility({ ...req.body, instituteKey: req.user?.instituteKey || 'default' }), 'Cutover eligibility assessed');
exports.previewLegacyRegistration = wrap((req) => service.previewLegacyRegistration({ ...req.body, user: req.user }), 'Legacy billing authority registration preview generated');
exports.registerLegacyPrimary = wrap((req) => service.registerLegacyPrimary({ ...req.body, user: req.user }), 'Legacy billing authority registered');
exports.history = wrap((req) => service.listAuthorityHistory({ ...req.query, instituteKey: req.user?.instituteKey || 'default' }), 'Billing authority history fetched');
exports.preview = wrap((req) => service.previewTransition({ ...req.body, user: req.user }), 'Billing authority transition preview generated');
exports.transition = wrap((req) => service.transitionAuthority({ ...req.body, user: req.user }), 'Billing authority transition recorded');
