const Announcement = require('../models/Announcement');
const AnnouncementReadReceipt = require('../models/AnnouncementReadReceipt');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const getActiveCutoff = () => new Date(Date.now() - TWENTY_FOUR_HOURS_MS);

/**
 * @desc    Get the latest announcement (active within last 24 hours)
 * @route   GET /api/announcements/latest
 */
const getLatestAnnouncement = async (req, res, next) => {
  try {
    const latest = await Announcement.findOne({ createdAt: { $gte: getActiveCutoff() } })
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 });

    if (!latest) {
      return successResponse(res, null, 'No school announcements are currently available');
    }

    return successResponse(res, latest);
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create/Post a new announcement
 * @route   POST /api/announcements
 */
const postAnnouncement = async (req, res, next) => {
  try {
    const { title, content, audience } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Announcement content is required',
      });
    }

    const allowedAudience = ['teachers', 'students', 'all'];
    const safeAudience = allowedAudience.includes(audience) ? audience : 'teachers';

    const announcement = await Announcement.create({
      title: title || 'School Announcement',
      content,
      audience: safeAudience,
      createdBy: req.user._id,
    });

    const populated = await Announcement.findById(announcement._id)
      .populate('createdBy', 'name email role');

    return successResponse(res, populated, 'Announcement posted successfully', 201);
  } catch (error) {
    next(error);
  }
};

/**
 * Teacher read-only feed. Existing announcements are published when the admin
 * creates them; the current schema has no audience, expiry, pin or attachment
 * metadata, so this endpoint deliberately does not invent those properties.
 */
const getTeacherAnnouncementFeed = async (req, res, next) => {
  try {
    const cutoff = getActiveCutoff();
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
    const announcements = await Announcement.find({ createdAt: { $gte: cutoff } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .populate('createdBy', 'name role')
      .lean();
    const ids = announcements.map((item) => item._id);
    const receipts = ids.length
      ? await AnnouncementReadReceipt.find({ teacher: req.user._id, announcement: { $in: ids } })
          .select('announcement')
          .lean()
      : [];
    const readIds = new Set(receipts.map((item) => String(item.announcement)));

    return successResponse(res, {
      notices: announcements.map((item) => ({
        id: String(item._id),
        title: item.title || 'School Announcement',
        body: item.content || '',
        publisher: item.createdBy?.name || 'School Administration',
        time: item.createdAt,
        unread: !readIds.has(String(item._id)),
        important: item.important === true,
        category: typeof item.category === 'string' && item.category.trim() ? item.category.trim() : null,
        files: [],
      })),
      capabilities: {
        categories: false,
        important: announcements.some((item) => item.important === true),
        attachments: false,
        audienceAndExpiryRules: false,
      },
    }, 'Teacher notices fetched successfully');
  } catch (error) {
    next(error);
  }
};

const getTeacherAnnouncementUnreadCount = async (req, res, next) => {
  try {
    const cutoff = getActiveCutoff();
    const announcementIds = await Announcement.distinct('_id', { createdAt: { $gte: cutoff } });
    const read = announcementIds.length
      ? await AnnouncementReadReceipt.countDocuments({ teacher: req.user._id, announcement: { $in: announcementIds } })
      : 0;
    return successResponse(res, { unreadCount: Math.max(0, announcementIds.length - read) }, 'Unread notices count fetched successfully');
  } catch (error) {
    next(error);
  }
};

const markTeacherAnnouncementRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[a-f\d]{24}$/i.test(String(id || ''))) {
      return errorResponse(res, 'Invalid announcement reference', 400);
    }
    const announcement = await Announcement.findById(id).select('_id').lean();
    if (!announcement) return errorResponse(res, 'This notice is no longer available', 404);

    const receiptId = `${req.user._id}:${announcement._id}`;
    await AnnouncementReadReceipt.updateOne(
      { _id: receiptId },
      { $setOnInsert: { _id: receiptId, announcement: announcement._id, teacher: req.user._id } },
      { upsert: true, runValidators: true }
    );
    return successResponse(res, { id: String(announcement._id), unread: false }, 'Notice marked as read');
  } catch (error) {
    if (error?.code === 11000) {
      return successResponse(res, { id: String(req.params.id), unread: false }, 'Notice already marked as read');
    }
    next(error);
  }
};

module.exports = {
  getLatestAnnouncement,
  postAnnouncement,
  getTeacherAnnouncementFeed,
  getTeacherAnnouncementUnreadCount,
  markTeacherAnnouncementRead,
};
