/**
 * Identity Card & Live Verification Service
 *
 * Centralized, backend-authoritative engine for issuing, reissuing, revoking,
 * listing, auditing, and publicly verifying Student & Teacher ID cards.
 *
 * Security guarantees:
 * - Raw 256-bit opaque tokens are NEVER stored in MongoDB or written to logs.
 * - All token lookups use HMAC-SHA256 digests derived from ID_VERIFY_HMAC_SECRET.
 * - All card read queries explicitly exclude `tokenHash`.
 * - Public verification responses return strict minimal allowlisted DTOs
 *   (no phone, email, DOB, parent names, address, MongoDB IDs, or credentials).
 */

const crypto = require('crypto');
const QRCode = require('qrcode');
const mongoose = require('mongoose');

const IdentityCard = require('../models/IdentityCard');
const IdentityVerificationAuditLog = require('../models/IdentityVerificationAuditLog');
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const InstituteSettings = require('../models/InstituteSettings');

const {
  generateIdentityToken,
  isValidTokenFormat,
  hashIdentityToken,
  getTokenHashPrefix,
  getHmacSecret,
  encryptIdentityToken,
  decryptIdentityToken,
} = require('../utils/identityToken');

const PUBLIC_CARD_PROJECTION =
  'subjectType subjectModel subjectId cardNumber tokenVersion status issuedAt expiresAt issuedBy revokedAt revokedBy revokeReason createdAt updatedAt';

/**
 * Resolve configured public frontend base URL for QR verification links.
 * Never hardcodes a guessed production domain.
 */
function getVerificationBaseUrl() {
  const configured =
    process.env.IDENTITY_VERIFY_BASE_URL ||
    process.env.FRONTEND_URL ||
    (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',')[0].trim() : '');

  if (configured) {
    let parsed;
    try {
      parsed = new URL(configured);
    } catch {
      const err = new Error('IDENTITY_VERIFY_BASE_URL must be a valid URL');
      err.statusCode = 500;
      err.code = 'INVALID_VERIFY_BASE_URL';
      throw err;
    }

    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      const err = new Error('IDENTITY_VERIFY_BASE_URL must use HTTPS in production');
      err.statusCode = 500;
      err.code = 'INSECURE_VERIFY_BASE_URL';
      throw err;
    }

    return parsed.origin;
  }

  if (process.env.NODE_ENV === 'production') {
    const err = new Error('IDENTITY_VERIFY_BASE_URL or FRONTEND_URL must be configured in production');
    err.statusCode = 500;
    err.code = 'MISSING_VERIFY_BASE_URL';
    throw err;
  }

  return 'http://localhost:5173';
}

/**
 * Build the fragment-based verification URL so browsers never auto-send the
 * raw token in HTTP GET request paths, access logs, or Referer headers.
 */
function buildVerificationUrl(rawToken) {
  return `${getVerificationBaseUrl()}/verify/id#${rawToken}`;
}

/**
 * Privacy-preserving HMAC hash of client IP for audit/abuse analytics.
 */
function hashClientIp(ip) {
  if (!ip || typeof ip !== 'string') return '';
  try {
    const secret = getHmacSecret();
    return crypto.createHmac('sha256', secret).update(`ip:${ip.trim()}`, 'utf8').digest('hex');
  } catch {
    return '';
  }
}

/**
 * Mask identifiers partially for public display while preserving authenticity check.
 */
function maskIdentifier(value) {
  if (!value || typeof value !== 'string') return '—';
  const clean = value.trim();
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 2)}${'*'.repeat(Math.max(2, clean.length - 5))}${clean.slice(-3)}`;
}

/**
 * Fetch safe, public school branding metadata from InstituteSettings.
 */
async function getPublicSchoolInfo() {
  try {
    const settings = await InstituteSettings.findOne({})
      .select('schoolName address website logo phone')
      .lean();

    if (!settings) {
      return {
        name: 'Sorabyte Public School',
        location: 'City, State',
        website: '',
      };
    }

    return {
      name: settings.schoolName || 'Sorabyte Public School',
      location: settings.address || '',
      website: settings.website || '',
    };
  } catch {
    return {
      name: 'Sorabyte Public School',
      location: 'City, State',
      website: '',
    };
  }
}

/**
 * Generate a high-contrast QR PNG data URL server-side (no third-party API calls).
 */
async function generateQrDataUrl(verificationUrl) {
  return QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 360,
    color: {
      dark: '#2A0711',
      light: '#FFFFFF',
    },
  });
}

/**
 * Write an audit record safely without ever crashing the caller on log failure
 * and without storing raw tokens or personal data.
 */
async function recordAuditEvent({
  eventType,
  identityCard = null,
  subjectType = 'unknown',
  actorUser = null,
  tokenHash = '',
  ip = '',
  userAgent = '',
  reason = '',
}) {
  try {
    await IdentityVerificationAuditLog.create({
      eventType,
      identityCard,
      subjectType,
      actorUser,
      tokenHashPrefix: getTokenHashPrefix(tokenHash, 12),
      ipHash: hashClientIp(ip),
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 256) : '',
      reason: typeof reason === 'string' ? reason.slice(0, 240) : '',
    });
  } catch {
    // Audit logging must not leak secrets or crash responses
  }
}

/**
 * Load and confirm linked Teacher or Student record exists.
 */
async function loadSubject(subjectType, subjectId) {
  if (!mongoose.Types.ObjectId.isValid(subjectId)) {
    const err = new Error('Invalid subject ID');
    err.statusCode = 400;
    throw err;
  }

  if (subjectType === 'teacher') {
    const teacher = await Teacher.findById(subjectId)
      .select('firstName lastName subject isActive photo bloodGroup')
      .lean();
    if (!teacher) {
      const err = new Error('Teacher not found');
      err.statusCode = 404;
      throw err;
    }
    return {
      doc: teacher,
      isActive: Boolean(teacher.isActive),
      defaultCardPrefix: 'SBY-T',
    };
  }

  if (subjectType === 'student') {
    const student = await Student.findById(subjectId)
      .select('fullName admissionNumber className section session status fatherName emergencyContact address studentPhoto photoUrl')
      .lean();
    if (!student) {
      const err = new Error('Student not found');
      err.statusCode = 404;
      throw err;
    }
    return {
      doc: student,
      isActive: student.status === 'Active',
      defaultCardPrefix: 'SBY-S',
    };
  }

  const err = new Error('subjectType must be either teacher or student');
  err.statusCode = 400;
  throw err;
}

/**
 * Generate a unique non-sensitive display card serial number.
 */
function buildCardNumber(prefix, version = 1) {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}-V${version}`;
}

/**
 * Issue a brand-new active ID card for a Teacher or Student.
 * Fails with 409 if an active card already exists (caller must use reissue).
 * Returns the raw token, fragment verification URL, and QR data URL ONCE.
 */
async function issueCard({
  subjectType,
  subjectId,
  expiresAt = null,
  cardNumber = '',
  actorUser = null,
  ip = '',
  userAgent = '',
}) {
  const normalizedType = String(subjectType || '').toLowerCase().trim();
  const { isActive, defaultCardPrefix } = await loadSubject(normalizedType, subjectId);

  if (!isActive) {
    const err = new Error(`Cannot issue an active ID card for an inactive ${normalizedType}`);
    err.statusCode = 400;
    throw err;
  }

  const existingActive = await IdentityCard.findOne({
    subjectType: normalizedType,
    subjectId,
    status: 'active',
  })
    .select('_id cardNumber')
    .lean();

  if (existingActive) {
    const err = new Error('An active ID card already exists for this person. Use reissue instead.');
    err.statusCode = 409;
    throw err;
  }

  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  if (parsedExpiry && (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry.getTime() <= Date.now())) {
    const err = new Error('expiresAt must be a valid future date');
    err.statusCode = 400;
    throw err;
  }

  const rawToken = generateIdentityToken();
  const tokenHash = hashIdentityToken(rawToken);
  const tokenEncrypted = encryptIdentityToken(rawToken);
  const resolvedCardNumber =
    cardNumber && String(cardNumber).trim()
      ? String(cardNumber).trim().slice(0, 64)
      : buildCardNumber(defaultCardPrefix, 1);

  let created;
  try {
    created = await IdentityCard.create({
      subjectType: normalizedType,
      subjectId,
      cardNumber: resolvedCardNumber,
      tokenHash,
      tokenEncrypted,
      tokenVersion: 1,
      status: 'active',
      issuedAt: new Date(),
      expiresAt: parsedExpiry,
      issuedBy: actorUser || null,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      const conflict = new Error('An active ID card already exists for this person. Use reissue instead.');
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  }

  const verificationUrl = buildVerificationUrl(rawToken);
  const qrDataUrl = await generateQrDataUrl(verificationUrl);

  await recordAuditEvent({
    eventType: 'card_issued',
    identityCard: created._id,
    subjectType: normalizedType,
    actorUser,
    tokenHash,
    ip,
    userAgent,
    reason: 'Initial card issued',
  });

  return {
    card: created.toJSON(),
    verificationUrl,
    qrDataUrl,
    // Raw token returned once on issuance only — NEVER stored in DB
    issuedOnce: true,
  };
}

/**
 * Reissue an existing ID card: marks old card as `replaced` and creates a new
 * active card with incremented `tokenVersion` and a brand-new 256-bit token.
 */
async function reissueCard({
  cardId,
  reason = 'Card reissued',
  expiresAt = null,
  actorUser = null,
  ip = '',
  userAgent = '',
}) {
  if (!mongoose.Types.ObjectId.isValid(cardId)) {
    const err = new Error('Invalid card ID');
    err.statusCode = 400;
    throw err;
  }

  const existing = await IdentityCard.findById(cardId).select(PUBLIC_CARD_PROJECTION).lean();
  if (!existing) {
    const err = new Error('Identity card not found');
    err.statusCode = 404;
    throw err;
  }

  const { isActive, defaultCardPrefix } = await loadSubject(existing.subjectType, existing.subjectId);
  if (!isActive) {
    const err = new Error(`Cannot reissue card for an inactive ${existing.subjectType}`);
    err.statusCode = 400;
    throw err;
  }

  const parsedExpiry = expiresAt ? new Date(expiresAt) : existing.expiresAt || null;
  if (parsedExpiry && (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry.getTime() <= Date.now())) {
    const err = new Error('expiresAt must be a valid future date');
    err.statusCode = 400;
    throw err;
  }

  // Compute highest existing tokenVersion for this subject so versions never collide
  const latestCard = await IdentityCard.findOne({
    subjectType: existing.subjectType,
    subjectId: existing.subjectId,
  })
    .sort({ tokenVersion: -1 })
    .select('tokenVersion')
    .lean();

  const previousActive = await IdentityCard.find({
    subjectType: existing.subjectType,
    subjectId: existing.subjectId,
    status: 'active',
  })
    .select('_id')
    .lean();
  const previousActiveIds = previousActive.map((doc) => doc._id);

  // Mark any active cards for this subject as replaced and wipe encrypted QR recall copy
  if (previousActiveIds.length > 0) {
    await IdentityCard.updateMany(
      { _id: { $in: previousActiveIds }, status: 'active' },
      {
        $set: {
          status: 'replaced',
          tokenEncrypted: '',
          revokedAt: new Date(),
          revokedBy: actorUser || null,
          revokeReason: String(reason || 'Superseded by reissued card').slice(0, 240),
        },
      }
    );
  }

  const nextVersion = Math.max(existing.tokenVersion || 1, latestCard?.tokenVersion || 1) + 1;
  const rawToken = generateIdentityToken();
  const tokenHash = hashIdentityToken(rawToken);
  const tokenEncrypted = encryptIdentityToken(rawToken);
  const newCardNumber = buildCardNumber(defaultCardPrefix, nextVersion);

  let created;
  try {
    created = await IdentityCard.create({
      subjectType: existing.subjectType,
      subjectId: existing.subjectId,
      cardNumber: newCardNumber,
      tokenHash,
      tokenEncrypted,
      tokenVersion: nextVersion,
      status: 'active',
      issuedAt: new Date(),
      expiresAt: parsedExpiry,
      issuedBy: actorUser || null,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      // Another concurrent reissue already created the active card — NEVER restore old card.
      const conflict = new Error('Concurrent reissue conflict detected. Please refresh and try again.');
      conflict.statusCode = 409;
      conflict.code = 'CONCURRENT_REISSUE_CONFLICT';
      throw conflict;
    }

    // FAIL-CLOSED: NEVER reactivate a card once it has been marked `replaced`.
    // A TOCTOU window between `exists()` and `updateMany()` could resurrect an obsolete
    // credential (e.g. if a newer card was concurrently issued and then revoked).
    // Admin can safely issue a fresh active card on retry.
    const wrapped = new Error(
      'Failed to create replacement ID card. Previous card remains replaced for security; please issue a new card.'
    );
    wrapped.statusCode = err?.statusCode || 500;
    wrapped.code = 'REISSUE_CREATION_FAILED';
    throw wrapped;
  }

  const verificationUrl = buildVerificationUrl(rawToken);
  const qrDataUrl = await generateQrDataUrl(verificationUrl);

  await recordAuditEvent({
    eventType: 'card_regenerated',
    identityCard: created._id,
    subjectType: existing.subjectType,
    actorUser,
    tokenHash,
    ip,
    userAgent,
    reason: String(reason || 'Card reissued').slice(0, 240),
  });

  return {
    card: created.toJSON(),
    previousCardId: existing._id,
    verificationUrl,
    qrDataUrl,
    issuedOnce: true,
  };
}

/**
 * Revoke an ID card immediately.
 */
async function revokeCard({
  cardId,
  reason = 'Revoked by administrator',
  actorUser = null,
  ip = '',
  userAgent = '',
}) {
  if (!mongoose.Types.ObjectId.isValid(cardId)) {
    const err = new Error('Invalid card ID');
    err.statusCode = 400;
    throw err;
  }

  const trimmedReason = String(reason || '').trim().slice(0, 240);
  if (!trimmedReason) {
    const err = new Error('A revocation reason is required');
    err.statusCode = 400;
    throw err;
  }

  const updated = await IdentityCard.findOneAndUpdate(
    { _id: cardId, status: { $in: ['active', 'expired'] } },
    {
      $set: {
        status: 'revoked',
        tokenEncrypted: '',
        revokedAt: new Date(),
        revokedBy: actorUser || null,
        revokeReason: trimmedReason,
      },
    },
    { new: true, projection: PUBLIC_CARD_PROJECTION }
  ).lean();

  if (!updated) {
    const err = new Error('Identity card not found or already revoked/replaced');
    err.statusCode = 404;
    throw err;
  }

  await recordAuditEvent({
    eventType: 'card_revoked',
    identityCard: updated._id,
    subjectType: updated.subjectType,
    actorUser,
    ip,
    userAgent,
    reason: trimmedReason,
  });

  return updated;
}

/**
 * List identity cards with safe explicit projection (never exposes tokenHash).
 */
async function listCards({ subjectType = '', status = '', page = 1, limit = 20 } = {}) {
  const filter = {};
  if (subjectType && ['teacher', 'student'].includes(subjectType)) {
    filter.subjectType = subjectType;
  }
  if (status && ['active', 'revoked', 'expired', 'replaced'].includes(status)) {
    filter.status = status;
  }

  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    IdentityCard.find(filter)
      .select(PUBLIC_CARD_PROJECTION)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    IdentityCard.countDocuments(filter),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.ceil(total / safeLimit),
    },
  };
}

/**
 * Get a single identity card by ID (explicitly excluding tokenHash).
 */
async function getCardById(cardId) {
  if (!mongoose.Types.ObjectId.isValid(cardId)) {
    const err = new Error('Invalid card ID');
    err.statusCode = 400;
    throw err;
  }

  const card = await IdentityCard.findById(cardId).select(PUBLIC_CARD_PROJECTION).lean();
  if (!card) {
    const err = new Error('Identity card not found');
    err.statusCode = 404;
    throw err;
  }
  return card;
}

/**
 * Get audit logs for a specific identity card.
 */
async function getCardAuditLogs(cardId, limit = 50) {
  if (!mongoose.Types.ObjectId.isValid(cardId)) {
    const err = new Error('Invalid card ID');
    err.statusCode = 400;
    throw err;
  }

  const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  return IdentityVerificationAuditLog.find({ identityCard: cardId })
    .select('eventType subjectType actorUser tokenHashPrefix userAgent reason createdAt')
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();
}

/**
 * Build strictly allowlisted public identity payload.
 * Never returns phone, email, DOB, address, parent names, MongoDB IDs, or fees.
 */
function resolveSafePortraitUrl(...candidates) {
  for (const raw of candidates) {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (!val) continue;
    if (/^https?:\/\//i.test(val) || val.startsWith('data:image/')) return val;
    if (val.startsWith('/uploads/students/') || val.startsWith('/uploads/teachers/')) {
      return val;
    }
  }
  return '';
}

function buildPublicIdentityDto(subjectType, subjectDoc, card) {
  if (subjectType === 'teacher') {
    const displayName = [subjectDoc.firstName, subjectDoc.lastName].filter(Boolean).join(' ').trim();
    return {
      type: 'teacher',
      displayName: displayName || 'Faculty Member',
      designation: 'Teaching Staff',
      subject: subjectDoc.subject || '',
      employeeIdMasked: maskIdentifier(card.cardNumber),
      cardNumber: card.cardNumber,
      validUntil: card.expiresAt ? card.expiresAt.toISOString() : null,
      photo: resolveSafePortraitUrl(subjectDoc.photo),
    };
  }

  return {
    type: 'student',
    displayName: subjectDoc.fullName || 'Student',
    fatherName: subjectDoc.fatherName || '',
    admissionNumberMasked: maskIdentifier(subjectDoc.admissionNumber),
    classLabel: [subjectDoc.className, subjectDoc.section].filter(Boolean).join(' - '),
    session: subjectDoc.session || '',
    emergencyContact: subjectDoc.emergencyContact || '',
    address: subjectDoc.address || '',
    cardNumber: card.cardNumber,
    validUntil: card.expiresAt ? card.expiresAt.toISOString() : null,
    // Return portrait only for verified active cards with valid 256-bit token
    photo: resolveSafePortraitUrl(subjectDoc.studentPhoto, subjectDoc.photoUrl),
  };
}

/**
 * Public live verification engine.
 * Always validates against live DB state and logs audit event without raw token.
 */
async function verifyIdentityToken(rawToken, { ip = '', userAgent = '' } = {}) {
  const verifiedAt = new Date().toISOString();
  const school = await getPublicSchoolInfo();

  if (!isValidTokenFormat(rawToken)) {
    await recordAuditEvent({
      eventType: 'verify_invalid',
      subjectType: 'unknown',
      ip,
      userAgent,
      reason: 'Malformed verification token',
    });
    return {
      status: 'INVALID',
      message: 'UNABLE TO VERIFY – THIS ID CARD COULD NOT BE AUTHENTICATED.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  const tokenHash = hashIdentityToken(rawToken);
  const card = await IdentityCard.findOne({ tokenHash })
    .select(PUBLIC_CARD_PROJECTION)
    .lean();

  if (!card) {
    await recordAuditEvent({
      eventType: 'verify_invalid',
      subjectType: 'unknown',
      tokenHash,
      ip,
      userAgent,
      reason: 'No matching verification record',
    });
    return {
      status: 'NOT_FOUND',
      message: 'UNABLE TO VERIFY – THIS ID CARD COULD NOT BE AUTHENTICATED.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  if (card.status === 'revoked') {
    await recordAuditEvent({
      eventType: 'verify_revoked',
      identityCard: card._id,
      subjectType: card.subjectType,
      tokenHash,
      ip,
      userAgent,
      reason: 'Card is revoked',
    });
    return {
      status: 'REVOKED',
      message: 'REVOKED – THIS ID CARD IS NO LONGER VALID.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  if (card.status === 'replaced') {
    await recordAuditEvent({
      eventType: 'verify_revoked',
      identityCard: card._id,
      subjectType: card.subjectType,
      tokenHash,
      ip,
      userAgent,
      reason: 'Card replaced by newer version',
    });
    return {
      status: 'REPLACED',
      message: 'REVOKED – A NEWER ID CARD HAS BEEN ISSUED.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  if (
    card.status === 'expired' ||
    (card.expiresAt && new Date(card.expiresAt).getTime() <= Date.now())
  ) {
    await recordAuditEvent({
      eventType: 'verify_expired',
      identityCard: card._id,
      subjectType: card.subjectType,
      tokenHash,
      ip,
      userAgent,
      reason: 'Card expired',
    });
    return {
      status: 'EXPIRED',
      message: 'EXPIRED – PLEASE CONTACT THE SCHOOL.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  // Verify linked Teacher/Student record is still active in live DB
  let subjectInfo;
  try {
    subjectInfo = await loadSubject(card.subjectType, card.subjectId);
  } catch {
    await recordAuditEvent({
      eventType: 'verify_invalid',
      identityCard: card._id,
      subjectType: card.subjectType,
      tokenHash,
      ip,
      userAgent,
      reason: 'Linked record missing',
    });
    return {
      status: 'INACTIVE',
      message: 'INACTIVE – PLEASE CONTACT THE SCHOOL OFFICE.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  if (!subjectInfo.isActive) {
    await recordAuditEvent({
      eventType: 'verify_invalid',
      identityCard: card._id,
      subjectType: card.subjectType,
      tokenHash,
      ip,
      userAgent,
      reason: 'Linked record is inactive',
    });
    return {
      status: 'INACTIVE',
      message: 'INACTIVE – PLEASE CONTACT THE SCHOOL OFFICE.',
      verifiedAt,
      school,
      identity: null,
    };
  }

  await recordAuditEvent({
    eventType: 'verify_success',
    identityCard: card._id,
    subjectType: card.subjectType,
    tokenHash,
    ip,
    userAgent,
  });

  return {
    status: 'VERIFIED',
    message: 'VERIFIED – AUTHENTIC ID CARD',
    verifiedAt,
    school,
    identity: buildPublicIdentityDto(card.subjectType, subjectInfo.doc, card),
  };
}

/**
 * Fetch active card metadata + decrypted server-generated QR image for authorized display/printing.
 */
async function getActiveCardQr({ subjectType, subjectId }) {
  const normalizedType = String(subjectType || '').toLowerCase().trim();
  if (!['student', 'teacher'].includes(normalizedType) || !mongoose.Types.ObjectId.isValid(subjectId)) {
    return { card: null, qrDataUrl: '' };
  }

  const cardDoc = await IdentityCard.findOne({
    subjectType: normalizedType,
    subjectId,
    status: 'active',
  })
    .select(`${PUBLIC_CARD_PROJECTION} +tokenEncrypted`)
    .lean();

  if (!cardDoc) return { card: null, qrDataUrl: '' };

  const encrypted = cardDoc.tokenEncrypted || '';
  delete cardDoc.tokenEncrypted;

  let qrDataUrl = '';
  if (encrypted) {
    const rawToken = decryptIdentityToken(encrypted);
    if (rawToken) {
      qrDataUrl = await generateQrDataUrl(buildVerificationUrl(rawToken));
    }
  }

  return { card: cardDoc, qrDataUrl };
}

/**
 * Fetch active QR data URLs in batch for authorized Bulk ID Card printing.
 */
async function getBatchActiveQr({ subjectType, subjectIds = [] }) {
  const normalizedType = String(subjectType || '').toLowerCase().trim();
  if (!['student', 'teacher'].includes(normalizedType) || !Array.isArray(subjectIds)) {
    return {};
  }

  const validIds = subjectIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).slice(0, 200);
  if (validIds.length === 0) return {};

  const cards = await IdentityCard.find({
    subjectType: normalizedType,
    subjectId: { $in: validIds },
    status: 'active',
  })
    .select('subjectId tokenEncrypted +tokenEncrypted')
    .lean();

  const map = {};
  for (const c of cards) {
    if (!c.tokenEncrypted) continue;
    const rawToken = decryptIdentityToken(c.tokenEncrypted);
    if (rawToken) {
      map[String(c.subjectId)] = await generateQrDataUrl(buildVerificationUrl(rawToken));
    }
  }
  return map;
}

/**
 * Fetch the logged-in teacher's own active ID card metadata + QR image (no tokenHash or ciphertext).
 */
async function getMyTeacherCard(userId) {
  const teacher = await Teacher.findOne({ user: userId }).select('_id').lean();
  if (!teacher) return null;
  const { card, qrDataUrl } = await getActiveCardQr({ subjectType: 'teacher', subjectId: teacher._id });
  if (!card) return null;
  return { ...card, qrDataUrl };
}

/**
 * Bulk-issue active ID cards for all active students/teachers who do NOT yet
 * have an active card. Skips anyone with an existing active card safely.
 * Cap per call: 500 records.
 */
async function bulkIssueMissingCards({
  subjectType,
  subjectIds = null,
  expiresAt = null,
  actorUser = null,
  ip = '',
  userAgent = '',
}) {
  const normalizedType = String(subjectType || '').toLowerCase().trim();
  if (!['student', 'teacher'].includes(normalizedType)) {
    const err = new Error('subjectType must be either student or teacher');
    err.statusCode = 400;
    throw err;
  }

  let targets = [];
  if (Array.isArray(subjectIds) && subjectIds.length > 0) {
    targets = subjectIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).slice(0, 500);
  } else if (normalizedType === 'student') {
    const activeStudents = await Student.find({ status: 'Active' })
      .select('_id')
      .limit(500)
      .lean();
    targets = activeStudents.map((s) => s._id);
  } else {
    const activeTeachers = await Teacher.find({ isActive: true })
      .select('_id')
      .limit(500)
      .lean();
    targets = activeTeachers.map((t) => t._id);
  }

  const existingActive = await IdentityCard.find({
    subjectType: normalizedType,
    subjectId: { $in: targets },
    status: 'active',
  })
    .select('subjectId')
    .lean();
  const activeSet = new Set(existingActive.map((c) => String(c.subjectId)));

  let issuedCount = 0;
  let skippedAlreadyActive = 0;
  let failedCount = 0;
  const issuedCards = [];

  for (const subjectId of targets) {
    if (activeSet.has(String(subjectId))) {
      skippedAlreadyActive += 1;
      continue;
    }
    try {
      const result = await issueCard({
        subjectType: normalizedType,
        subjectId,
        expiresAt,
        actorUser,
        ip,
        userAgent,
      });
      issuedCount += 1;
      issuedCards.push({
        subjectId: String(subjectId),
        cardNumber: result.card?.cardNumber,
        qrDataUrl: result.qrDataUrl,
      });
    } catch (err) {
      if (err && err.statusCode === 409) {
        skippedAlreadyActive += 1;
      } else {
        failedCount += 1;
      }
    }
  }

  return {
    subjectType: normalizedType,
    totalScanned: targets.length,
    issuedCount,
    skippedAlreadyActive,
    failedCount,
    issuedCards,
  };
}

module.exports = {
  PUBLIC_CARD_PROJECTION,
  getVerificationBaseUrl,
  buildVerificationUrl,
  maskIdentifier,
  buildPublicIdentityDto,
  issueCard,
  reissueCard,
  revokeCard,
  listCards,
  getCardById,
  getCardAuditLogs,
  getMyTeacherCard,
  getActiveCardQr,
  getBatchActiveQr,
  bulkIssueMissingCards,
  verifyIdentityToken,
};
