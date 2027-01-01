/**
 * Homework Retention & Auto-Cleanup Service
 *
 * Keeps only the latest 7 IST calendar days of Homework records
 * (today + previous 6 days inclusive). Records strictly older than
 * the cutoff are permanently removed from MongoDB along with any
 * uploaded attachment file under `backend/uploads/homework`.
 */

const fs = require('fs');
const path = require('path');
const Homework = require('../models/Homework');
const { getStartOfDay } = require('../utils/dateUtils');

const HOMEWORK_RETENTION_DAYS = 7;
const HOMEWORK_ROOT = path.resolve(__dirname, '../uploads/homework');
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Returns the IST start-of-day cutoff Date for the last 7 calendar days (inclusive).
 * Example: On 1 Jan 2027, returns 26 Dec 2026 00:00:00.000 +05:30.
 */
const getHomeworkRetentionCutoff = (now = new Date(), retentionDays = HOMEWORK_RETENTION_DAYS) => {
  const startOfToday = getStartOfDay(now) || getStartOfDay(new Date());
  const daysBack = Math.max(retentionDays - 1, 0);
  return new Date(startOfToday.getTime() - daysBack * DAY_MS);
};

/**
 * Deletes homework documents older than `retentionDays` and safely removes
 * their attachment files from disk (path-traversal guarded).
 */
const purgeExpiredHomework = async (now = new Date(), retentionDays = HOMEWORK_RETENTION_DAYS) => {
  const cutoff = getHomeworkRetentionCutoff(now, retentionDays);

  const expiredDocs = await Homework.find({
    homeworkDate: { $lt: cutoff },
  })
    .select('_id attachment.filePath')
    .lean();

  if (!expiredDocs.length) {
    return { deletedCount: 0, filesDeleted: 0, cutoff };
  }

  let filesDeleted = 0;
  for (const doc of expiredDocs) {
    const rawPath = doc?.attachment?.filePath;
    if (!rawPath) continue;
    const safeName = path.basename(String(rawPath));
    const fullPath = path.resolve(HOMEWORK_ROOT, safeName);
    if (!fullPath.startsWith(HOMEWORK_ROOT + path.sep)) continue;
    try {
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
        filesDeleted += 1;
      }
    } catch {
      // Ignore file removal errors so DB cleanup stays resilient
    }
  }

  const ids = expiredDocs.map((d) => d._id);
  const res = await Homework.deleteMany({ _id: { $in: ids } });

  return {
    deletedCount: res?.deletedCount || 0,
    filesDeleted,
    cutoff,
  };
};

module.exports = {
  HOMEWORK_RETENTION_DAYS,
  getHomeworkRetentionCutoff,
  purgeExpiredHomework,
};
