/**
 * Authenticated Private File Access Routes
 *
 * Serves sensitive documents (receipts, admission KYC scans, homework attachments)
 * strictly after authentication and authorization checks.
 * Prevents path traversal via basename + canonical root verification.
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const { protect, isAdmin, authorize } = require('../middleware/auth');
const AdmissionRequest = require('../models/AdmissionRequest');
const Homework = require('../models/Homework');
const { getTeacherScope } = require('../middleware/authPolicy');
const { errorResponse } = require('../utils/apiResponse');

const UPLOADS_ROOT = path.resolve(__dirname, '../uploads');
const PRIVATE_ROOT = path.join(UPLOADS_ROOT, 'private');
const HOMEWORK_ROOT = path.join(UPLOADS_ROOT, 'homework');
const RECEIPTS_ROOT = path.join(UPLOADS_ROOT, 'receipts');
const STUDENTS_ROOT = path.join(UPLOADS_ROOT, 'students');

const resolveSafeFile = (rootDir, rawFilename) => {
  if (typeof rawFilename !== 'string' || !rawFilename.trim()) return null;
  const decoded = decodeURIComponent(rawFilename);
  // Reject separators or dot-segments outright
  if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('..') || decoded.includes('\0')) {
    return null;
  }
  const safeName = path.basename(decoded);
  const fullPath = path.resolve(rootDir, safeName);
  if (!fullPath.startsWith(rootDir + path.sep)) return null;
  return { safeName, fullPath };
};

const sendSafeFile = (res, fullPath, safeName) => {
  if (!fs.existsSync(fullPath)) {
    return errorResponse(res, 'File not found', 404);
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName.replace(/"/g, '')}"`);
  return res.sendFile(fullPath);
};

// Escape regex special chars for exact filename lookups
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.use(protect);

/**
 * Private admission/KYC documents (Admin OR teacher who created the admission request)
 */
router.get('/private/:filename', authorize('admin', 'teacher'), async (req, res, next) => {
  try {
    const resolved = resolveSafeFile(PRIVATE_ROOT, req.params.filename);
    if (!resolved) return errorResponse(res, 'Invalid filename', 400);

    if (req.user.role === 'teacher') {
      const pattern = new RegExp(`${escapeRegex(resolved.safeName)}$`);
      const owned = await AdmissionRequest.exists({
        createdBy: req.user._id,
        $or: [
          { 'documents.birthCertificate': pattern },
          { 'documents.transferCertificate': pattern },
          { 'documents.previousMarksheet': pattern },
          { 'documents.aadharCard': pattern },
          { 'documents.otherDocuments': pattern },
        ],
      });
      if (!owned) {
        return errorResponse(res, 'You are not authorized to access this document', 403);
      }
    }

    return sendSafeFile(res, resolved.fullPath, resolved.safeName);
  } catch (err) {
    return next(err);
  }
});

/**
 * Fee receipt PDFs (Admin only — teachers must never access fee documents)
 */
router.get('/receipts/:filename', isAdmin, (req, res) => {
  const resolved = resolveSafeFile(RECEIPTS_ROOT, req.params.filename);
  if (!resolved) return errorResponse(res, 'Invalid filename', 400);
  return sendSafeFile(res, resolved.fullPath, resolved.safeName);
});

/**
 * Homework attachments (Admin OR owning teacher / teacher assigned to that class)
 */
router.get('/homework/:filename', authorize('admin', 'teacher'), async (req, res, next) => {
  try {
    const resolved = resolveSafeFile(HOMEWORK_ROOT, req.params.filename);
    if (!resolved) return errorResponse(res, 'Invalid filename', 400);

    if (req.user.role === 'teacher') {
      const pattern = new RegExp(`${escapeRegex(resolved.safeName)}$`);
      const hw = await Homework.findOne({ 'attachment.filePath': pattern }).select('user teacher class').lean();
      if (!hw) {
        return errorResponse(res, 'File not found', 404);
      }
      const scope = await getTeacherScope(req.user._id);
      const isOwner = String(hw.user) === String(req.user._id) || (scope.teacher && String(hw.teacher) === String(scope.teacher._id));
      const inClass = hw.class && scope.assignedClassIdSet.has(String(hw.class));
      if (!isOwner && !inClass) {
        return errorResponse(res, 'You are not authorized to access this homework file', 403);
      }
    }

    return sendSafeFile(res, resolved.fullPath, resolved.safeName);
  } catch (err) {
    return next(err);
  }
});

/**
 * Legacy admission documents stored under uploads/students/ (Admin OR owning teacher)
 */
router.get('/students/:filename', authorize('admin', 'teacher'), async (req, res, next) => {
  try {
    const resolved = resolveSafeFile(STUDENTS_ROOT, req.params.filename);
    if (!resolved) return errorResponse(res, 'Invalid filename', 400);

    if (req.user.role === 'teacher') {
      const pattern = new RegExp(`${escapeRegex(resolved.safeName)}$`);
      const owned = await AdmissionRequest.exists({
        createdBy: req.user._id,
        $or: [
          { 'documents.birthCertificate': pattern },
          { 'documents.transferCertificate': pattern },
          { 'documents.previousMarksheet': pattern },
          { 'documents.aadharCard': pattern },
          { 'documents.otherDocuments': pattern },
        ],
      });
      if (!owned) {
        return errorResponse(res, 'You are not authorized to access this document', 403);
      }
    }

    return sendSafeFile(res, resolved.fullPath, resolved.safeName);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
