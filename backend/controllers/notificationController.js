const Notification = require('../models/Notification');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const getActiveCutoff = () => new Date(Date.now() - TWENTY_FOUR_HOURS_MS);

exports.getNotifications = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;
    const cutoff = getActiveCutoff();

    // Auto-delete read notifications and any notification older than 24 hours
    await Notification.deleteMany({
      recipient: req.user._id,
      $or: [{ isRead: true }, { createdAt: { $lt: cutoff } }]
    });

    const count = await Notification.countDocuments({
      recipient: req.user._id,
      createdAt: { $gte: cutoff }
    });
    const notifications = await Notification.find({
      recipient: req.user._id,
      createdAt: { $gte: cutoff }
    })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return successResponse(res, {
      notifications,
      pagination: {
        total: count,
        page,
        pages: Math.ceil(count / limit)
      }
    }, 'Notifications fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getUnreadCount = async (req, res, next) => {
  try {
    const cutoff = getActiveCutoff();
    // Auto-delete read notifications and any notification older than 24 hours
    await Notification.deleteMany({
      recipient: req.user._id,
      $or: [{ isRead: true }, { createdAt: { $lt: cutoff } }]
    });

    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      createdAt: { $gte: cutoff }
    });
    return successResponse(res, { unreadCount }, 'Unread count fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.markAsRead = async (req, res, next) => {
  try {
    // Once read, delete notification automatically from database
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      recipient: req.user._id
    });

    if (!notification) {
      return errorResponse(res, 'Notification not found or unauthorized', 404);
    }

    return successResponse(res, notification, 'Notification read and deleted successfully');
  } catch (error) {
    next(error);
  }
};

exports.markAllAsRead = async (req, res, next) => {
  try {
    // Delete all notifications for the user
    await Notification.deleteMany({ recipient: req.user._id });
    return successResponse(res, null, 'All notifications read and deleted successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteNotification = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      recipient: req.user._id
    });

    if (!notification) {
      return errorResponse(res, 'Notification not found or unauthorized', 404);
    }

    return successResponse(res, null, 'Notification deleted successfully');
  } catch (error) {
    next(error);
  }
};
