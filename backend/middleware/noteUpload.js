/**
 * Note Upload Middleware (Cloudinary-Only Memory Upload)
 *
 * Handles note block image uploads strictly in memory for direct Cloudinary upload:
 * - Allowed: .jpg, .jpeg, .png, .webp (max 5 MB)
 * - ZERO local disk writes and ZERO MongoDB binary storage.
 * - Enforces magic-byte header verification before reaching the controller.
 */

const multer = require('multer');
const path = require('path');
const { validateMemoryFile } = require('../utils/fileMagicBytes');

// Kept only for reading/deleting legacy pre-Cloudinary local note files
const NOTES_UPLOAD_DIR = path.resolve(__dirname, '../uploads/notes');

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const imageMulter = multer({
  storage: multer.memoryStorage(),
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
  imageMulter.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Image upload failed.',
      });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided.',
      });
    }

    const check = validateMemoryFile(req.file);
    if (!check.valid) {
      return res.status(400).json({
        success: false,
        message: check.reason || 'Invalid image content.',
      });
    }

    return next();
  });
};

module.exports = {
  noteImageUpload,
  NOTES_UPLOAD_DIR,
};
