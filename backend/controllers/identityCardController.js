/**
 * Identity Card & Live Verification Controller
 *
 * Sets strict no-store cache headers and no-referrer policy on verification
 * responses and never echoes raw tokens back in errors or logs.
 */

const { successResponse, errorResponse } = require('../utils/apiResponse');
const identityCardService = require('../services/identityCardService');

function applyNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

/**
 * POST /api/identity/verify (Public — strictly rate-limited)
 */
const verifyCard = async (req, res) => {
  applyNoCacheHeaders(res);

  try {
    const rawToken = req.body && typeof req.body.token === 'string' ? req.body.token.trim() : '';

    const result = await identityCardService.verifyIdentityToken(rawToken, {
      ip: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });

    return successResponse(res, result, result.message, 200);
  } catch (err) {
    if (err && (err.code === 'MISSING_HMAC_SECRET' || err.code === 'WEAK_HMAC_SECRET' || err.code === 'SECRET_REUSE_FORBIDDEN')) {
      return errorResponse(res, 'Verification service temporarily unavailable', 503);
    }
    return errorResponse(res, 'Verification service temporarily unavailable', 500);
  }
};

/**
 * POST /api/identity/cards (Admin only)
 */
const issueCard = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { subjectType, subjectId, expiresAt, cardNumber } = req.body || {};
    if (!subjectType || !subjectId) {
      return errorResponse(res, 'subjectType and subjectId are required', 400);
    }

    const result = await identityCardService.issueCard({
      subjectType,
      subjectId,
      expiresAt,
      cardNumber,
      actorUser: req.user._id,
      ip: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });

    return successResponse(res, result, 'Identity card issued successfully', 201);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/identity/cards (Admin only)
 */
const listCards = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { subjectType, status, page, limit } = req.query || {};
    const data = await identityCardService.listCards({ subjectType, status, page, limit });
    return successResponse(res, data, 'Identity cards fetched successfully', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/identity/cards/:id (Admin only)
 */
const getCardById = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const card = await identityCardService.getCardById(req.params.id);
    return successResponse(res, card, 'Identity card fetched successfully', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/identity/cards/:id/reissue (Admin only)
 */
const reissueCard = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { reason, expiresAt } = req.body || {};
    const result = await identityCardService.reissueCard({
      cardId: req.params.id,
      reason,
      expiresAt,
      actorUser: req.user._id,
      ip: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });

    return successResponse(res, result, 'Identity card reissued successfully', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/identity/cards/:id/revoke (Admin only)
 */
const revokeCard = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { reason } = req.body || {};
    const card = await identityCardService.revokeCard({
      cardId: req.params.id,
      reason,
      actorUser: req.user._id,
      ip: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });

    return successResponse(res, card, 'Identity card revoked successfully', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/identity/cards/:id/audit (Admin only)
 */
const getCardAuditLogs = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const logs = await identityCardService.getCardAuditLogs(req.params.id, req.query.limit);
    return successResponse(res, logs, 'Audit logs fetched successfully', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/identity/cards/bulk-issue (Admin only)
 */
const bulkIssueCards = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { subjectType, subjectIds, expiresAt } = req.body || {};
    if (!subjectType) {
      return errorResponse(res, 'subjectType is required', 400);
    }

    const result = await identityCardService.bulkIssueMissingCards({
      subjectType,
      subjectIds,
      expiresAt,
      actorUser: req.user._id,
      ip: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });

    return successResponse(
      res,
      result,
      `Bulk issue complete: ${result.issuedCount} issued, ${result.skippedAlreadyActive} skipped, ${result.failedCount} failed`,
      200
    );
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/identity/my-card (Teacher only — returns own active card metadata)
 */
const getMyCard = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const card = await identityCardService.getMyTeacherCard(req.user._id);
    return successResponse(res, card, card ? 'Active ID card found' : 'No active ID card issued yet', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/identity/cards/active-qr?subjectType=&subjectId= (Admin only)
 */
const getActiveCardQr = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { subjectType, subjectId } = req.query || {};
    if (!subjectType || !subjectId) {
      return errorResponse(res, 'subjectType and subjectId are required', 400);
    }
    const result = await identityCardService.getActiveCardQr({ subjectType, subjectId });
    return successResponse(res, result, result.card ? 'Active QR loaded' : 'No active card found', 200);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/identity/cards/batch-qr (Admin only)
 */
const getBatchActiveQr = async (req, res, next) => {
  applyNoCacheHeaders(res);

  try {
    const { subjectType, subjectIds } = req.body || {};
    if (!subjectType || !Array.isArray(subjectIds)) {
      return errorResponse(res, 'subjectType and subjectIds array are required', 400);
    }
    const map = await identityCardService.getBatchActiveQr({ subjectType, subjectIds });
    return successResponse(res, { qrMap: map }, 'Batch QR map loaded', 200);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  verifyCard,
  issueCard,
  bulkIssueCards,
  listCards,
  getCardById,
  reissueCard,
  revokeCard,
  getCardAuditLogs,
  getMyCard,
  getActiveCardQr,
  getBatchActiveQr,
};
