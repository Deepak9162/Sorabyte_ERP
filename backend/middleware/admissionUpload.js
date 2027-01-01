const path = require('path');
const fs = require('fs');
const uploadConfig = require('../config/multerConfig');
const { validateDiskFile } = require('../utils/fileMagicBytes');
const {
  uploadFileToCloudinaryIfReady,
  uploadDataUrlToCloudinaryIfReady,
} = require('./upload');

const PRIVATE_DOC_DIR = path.resolve(__dirname, '../uploads/private');

const moveToPrivateStorage = async (file) => {
  if (!fs.existsSync(PRIVATE_DOC_DIR)) {
    fs.mkdirSync(PRIVATE_DOC_DIR, { recursive: true });
  }
  const safeName = path.basename(file.filename);
  const destPath = path.join(PRIVATE_DOC_DIR, safeName);
  try {
    await fs.promises.rename(file.path, destPath);
  } catch {
    await fs.promises.copyFile(file.path, destPath);
    await fs.promises.unlink(file.path).catch(() => {});
  }
  return `/api/files/private/${safeName}`;
};

const admissionUpload = (req, res, next) => {
  const uploadFields = uploadConfig.fields([
    { name: 'studentPhoto', maxCount: 1 },
    { name: 'birthCertificate', maxCount: 1 },
    { name: 'transferCertificate', maxCount: 1 },
    { name: 'previousMarksheet', maxCount: 1 },
    { name: 'aadharCard', maxCount: 1 },
    { name: 'studentPhotograph', maxCount: 1 },
    { name: 'parentPhotograph', maxCount: 1 },
    { name: 'otherDocuments', maxCount: 1 },
  ]);

  uploadFields(req, res, async function (err) {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'An error occurred during file upload.',
      });
    }

    // Initialize document/photo objects in req.body if not present
    if (!req.body.studentInfo) req.body.studentInfo = {};
    if (!req.body.documents) req.body.documents = {};

    // If text fields are JSON strings, parse them
    const jsonFields = [
      'studentInfo',
      'parentInfo',
      'address',
      'emergencyContact',
      'medicalInfo',
      'transport',
      'hostel',
      'additionalNotes',
    ];
    jsonFields.forEach((field) => {
      if (req.body[field] && typeof req.body[field] === 'string') {
        try {
          req.body[field] = JSON.parse(req.body[field]);
        } catch {
          // Keep as string or handle error if required
        }
      }
    });

    // Validate magic bytes for every uploaded file before moving or uploading
    if (req.files) {
      const allFiles = Object.values(req.files).flat();
      for (const f of allFiles) {
        const check = await validateDiskFile(f);
        if (!check.valid) {
          for (const cleanupFile of allFiles) {
            fs.unlink(cleanupFile.path, () => {});
          }
          return res.status(400).json({ success: false, message: check.reason });
        }
      }
    }

    // Populate file paths — upload images to Cloudinary (lbs-school/students) when configured
    if (req.files) {
      if (req.files.studentPhoto) {
        req.body.studentInfo.studentPhoto = await uploadFileToCloudinaryIfReady(
          req.files.studentPhoto[0],
          'lbs-school/students'
        );
      }
      if (req.files.studentPhotograph) {
        req.body.documents.studentPhotograph = await uploadFileToCloudinaryIfReady(
          req.files.studentPhotograph[0],
          'lbs-school/students'
        );
      }
      if (req.files.parentPhotograph) {
        req.body.documents.parentPhotograph = await uploadFileToCloudinaryIfReady(
          req.files.parentPhotograph[0],
          'lbs-school/students'
        );
      }
      if (req.files.birthCertificate) {
        req.body.documents.birthCertificate = await moveToPrivateStorage(req.files.birthCertificate[0]);
      }
      if (req.files.transferCertificate) {
        req.body.documents.transferCertificate = await moveToPrivateStorage(req.files.transferCertificate[0]);
      }
      if (req.files.previousMarksheet) {
        req.body.documents.previousMarksheet = await moveToPrivateStorage(req.files.previousMarksheet[0]);
      }
      if (req.files.aadharCard) {
        req.body.documents.aadharCard = await moveToPrivateStorage(req.files.aadharCard[0]);
      }
      if (req.files.otherDocuments) {
        req.body.documents.otherDocuments = await moveToPrivateStorage(req.files.otherDocuments[0]);
      }
    }

    // Handle base64 data URL photos sent inside JSON body (e.g. Direct Admission / Add Student)
    if (
      typeof req.body.studentInfo?.studentPhoto === 'string' &&
      req.body.studentInfo.studentPhoto.startsWith('data:image/')
    ) {
      req.body.studentInfo.studentPhoto = await uploadDataUrlToCloudinaryIfReady(
        req.body.studentInfo.studentPhoto,
        'lbs-school/students'
      );
    }

    return next();
  });
};

module.exports = admissionUpload;
