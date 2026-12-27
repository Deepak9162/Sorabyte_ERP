/**
 * Identity Card & Live Verification Routes
 *
 * - POST /api/identity/verify            → Public (strictly rate-limited, no-store)
 * - /api/identity/cards*                 → Authenticated Admin only
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, isAdmin, isTeacher } = require('../middleware/auth');
const {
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
} = require('../controllers/identityCardController');

const router = express.Router();

// Dedicated strict rate limiter for public verification endpoint
const verifyLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: process.env.NODE_ENV === 'production' ? 20 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many verification attempts. Please wait a minute and try again.',
  },
});

// Public live verification (token submitted in POST body — never in URL path)
router.post('/verify', verifyLimiter, verifyCard);

// Logged-in teacher's own active card metadata (never exposes tokenHash or others' cards)
router.get('/my-card', protect, isTeacher, getMyCard);

// Admin-only ID card lifecycle management
router.get('/cards', protect, isAdmin, listCards);
router.post('/cards', protect, isAdmin, issueCard);
router.post('/cards/bulk-issue', protect, isAdmin, bulkIssueCards);
router.get('/cards/active-qr', protect, isAdmin, getActiveCardQr);
router.post('/cards/batch-qr', protect, isAdmin, getBatchActiveQr);
router.get('/cards/:id', protect, isAdmin, getCardById);
router.post('/cards/:id/reissue', protect, isAdmin, reissueCard);
router.post('/cards/:id/revoke', protect, isAdmin, revokeCard);
router.get('/cards/:id/audit', protect, isAdmin, getCardAuditLogs);

module.exports = router;
