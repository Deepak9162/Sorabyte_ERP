/**
 * Teacher Photo Upload Config (Multer)
 *
 * Stores teacher profile photos under backend/uploads/teachers/
 * Allows only JPEG, PNG, and WebP images up to 5 MB.
 */

const multer = require('multer');
const path = require('path');
const fs = require('fs');

const teacherUploadDir = path.join(__dirname, '../uploads/teachers');

if (!fs.existsSync(teacherUploadDir)) {
  fs.mkdirSync(teacherUploadDir, { recursive: true });
}

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, teacherUploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXT.has(ext) ? ext : '.jpg';
    const userId = String(req.user?._id || 'teacher').replace(/[^a-zA-Z0-9]/g, '');
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `teacher-${userId}-${uniqueSuffix}${safeExt}`);
  },
});

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ALLOWED_EXT.has(ext) && ALLOWED_MIME.has(String(file.mimetype || '').toLowerCase())) {
    cb(null, true);
  } else {
    cb(new Error('Only JPEG, PNG, and WebP image files are allowed.'), false);
  }
};

const teacherPhotoUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
});

const handleTeacherPhotoUpload = (req, res, next) => {
  teacherPhotoUpload.single('photo')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 5 MB or smaller.'
          : err.message || 'Failed to process uploaded image.';
      return res.status(400).json({ success: false, message: msg });
    }
    return next();
  });
};

const teacherPhotoMemoryUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
});

const { validateMemoryFile } = require('../utils/fileMagicBytes');

const handleTeacherPhotoMemoryUpload = (req, res, next) => {
  teacherPhotoMemoryUpload.single('photo')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 5 MB or smaller.'
          : err.message || 'Failed to process uploaded image.';
      return res.status(400).json({ success: false, message: msg });
    }
    if (req.file) {
      const check = validateMemoryFile(req.file);
      if (!check.valid) {
        return res.status(400).json({ success: false, message: check.reason });
      }
    }
    return next();
  });
};

module.exports = {
  teacherUploadDir,
  ALLOWED_EXT,
  handleTeacherPhotoUpload,
  handleTeacherPhotoMemoryUpload,
};
