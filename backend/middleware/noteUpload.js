/**
 * Note Upload Middleware
 *
 * Handles private image uploads for Teacher Notes Module:
 * - Block images: .jpg, .jpeg, .png, .webp (max 5 MB)
 * (Direct chapter PDF uploads are intentionally disabled to protect storage.)
 *
 * Enforces server-generated filenames and magic-byte header verification.
 */

const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { validateDiskFile } = require('../utils/fileMagicBytes');

const NOTES_UPLOAD_DIR = path.resolve(__dirname, '../uploads/notes');

if (!fs.existsSync(NOTES_UPLOAD_DIR)) {
  fs.mkdirSync(NOTES_UPLOAD_DIR, { recursive: true });
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const createStorage = (prefix) =>
  multer.diskStorage({
    destination: (req, file, cb) => cb(null, NOTES_UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      const token = crypto.randomBytes(6).toString('hex');
      const chId = req.params?.id && /^[0-9a-fA-F]{24}$/.test(String(req.params.id)) ? `${String(req.params.id).toLowerCase()}-` : '';
      cb(null, `${prefix}-${chId}${Date.now()}-${token}${ext}`);
    },
  });

const imageMulter = multer({
  storage: createStorage('note-img'),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) {
      return cb(new Error('Invalid image type. Allowed: JPG, JPEG, PNG, WEBP.'), false);
    }
    return cb(null, true);
  },
});

const noteImageUpload = (req, res, next) => {
  imageMulter.single('image')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Image upload failed.',
      });
    }
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided.',
      });
    }

    const check = await validateDiskFile(req.file);
    if (!check.valid) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({
        success: false,
        message: check.reason || 'Invalid image content.',
      });
    }

    req.noteFile = {
      fileName: path.basename(String(req.file.originalname || 'image')).slice(0, 180),
      filePath: `/api/files/notes/${req.file.filename}`,
      fileType: req.file.mimetype,
      fileSize: req.file.size,
    };
    return next();
  });
};

module.exports = {
  noteImageUpload,
  NOTES_UPLOAD_DIR,
};
