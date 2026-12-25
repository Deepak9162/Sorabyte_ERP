/**
 * Teacher profile photo upload: JPEG, PNG and WebP, maximum 5 MB.
 * Files are stored in the Sorabyte backend's own uploads directory.
 */
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const teacherUploadDir = path.join(__dirname, '../uploads/teachers');
if (!fs.existsSync(teacherUploadDir)) fs.mkdirSync(teacherUploadDir, { recursive: true });

const allowed = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const mimeAllowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, teacherUploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = allowed.has(ext) ? ext : '.jpg';
    const userId = String(req.user?._id || 'teacher').replace(/[^a-zA-Z0-9]/g, '');
    cb(null, `teacher-${userId}-${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`);
  },
});
const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowed.has(ext) && mimeAllowed.has(String(file.mimetype || '').toLowerCase())) cb(null, true);
    else cb(new Error('Only JPEG, PNG, and WebP image files are allowed.'), false);
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});
const handleTeacherPhotoUpload = (req, res, next) => upload.single('photo')(req, res, (err) => {
  if (err) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller.' : (err.message || 'Failed to process uploaded image.');
    return res.status(400).json({ success: false, message });
  }
  next();
});
module.exports = { teacherUploadDir, handleTeacherPhotoUpload };
