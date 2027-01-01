/**
 * Upload Middleware
 *
 * Intercepts incoming student photo uploads, enforces multer constraints,
 * uploads image files to Cloudinary (lbs-school/students) when configured,
 * and falls back cleanly to local /uploads/students/ storage otherwise.
 */

const fs = require('fs');
const path = require('path');
const uploadConfig = require('../config/multerConfig');
const { validateDiskFile } = require('../utils/fileMagicBytes');
const {
  isCloudinaryConfigured,
  uploadImageBufferToCloudinary,
} = require('../utils/cloudinaryUpload');

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const uploadFileToCloudinaryIfReady = async (file, folder = 'lbs-school/students') => {
  const localPath = `/uploads/students/${file.filename}`;
  const ext = path.extname(file.originalname || file.filename || '').toLowerCase();
  const isImage = IMAGE_EXTENSIONS.has(ext) && String(file.mimetype || '').startsWith('image/');

  if (!isCloudinaryConfigured() || !isImage) {
    return localPath;
  }

  try {
    const buffer = await fs.promises.readFile(file.path);
    const uploaded = await uploadImageBufferToCloudinary(buffer, {
      mimetype: file.mimetype || 'image/jpeg',
      folder,
      publicId: `student-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    });
    // Remove temporary local file after successful Cloudinary upload
    fs.unlink(file.path, () => {});
    return uploaded.secureUrl;
  } catch (err) {
    console.error('Cloudinary student photo upload failed, keeping local file:', err.message);
    return localPath;
  }
};

const uploadDataUrlToCloudinaryIfReady = async (dataUrl, folder = 'lbs-school/students') => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
  if (!isCloudinaryConfigured()) return dataUrl;

  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) return dataUrl;

  const mimetype = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) return dataUrl;

  try {
    const uploaded = await uploadImageBufferToCloudinary(buffer, {
      mimetype,
      folder,
      publicId: `student-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    });
    return uploaded.secureUrl;
  } catch (err) {
    console.error('Cloudinary base64 student photo upload failed:', err.message);
    return dataUrl;
  }
};

const studentPhotoUpload = (req, res, next) => {
  const uploadSingle = uploadConfig.single('studentPhoto');

  uploadSingle(req, res, async function (err) {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'An error occurred during file upload.',
      });
    }

    if (req.file) {
      const check = await validateDiskFile(req.file);
      if (!check.valid) {
        fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: check.reason });
      }
      req.body.studentPhoto = await uploadFileToCloudinaryIfReady(req.file, 'lbs-school/students');
    } else if (typeof req.body?.studentPhoto === 'string' && req.body.studentPhoto.startsWith('data:image/')) {
      req.body.studentPhoto = await uploadDataUrlToCloudinaryIfReady(req.body.studentPhoto, 'lbs-school/students');
    }

    return next();
  });
};

module.exports = {
  studentPhotoUpload,
  uploadFileToCloudinaryIfReady,
  uploadDataUrlToCloudinaryIfReady,
};
