/**
 * Announcement Model
 * 
 * Stores school announcements posted by administrators.
 */

const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      default: 'School Announcement',
      trim: true,
      maxlength: [150, 'Title cannot exceed 150 characters'],
    },
    content: {
      type: String,
      required: [true, 'Content is required'],
      trim: true,
      maxlength: [1000, 'Announcement content cannot exceed 1000 characters'],
    },
    audience: {
      type: String,
      enum: {
        values: ['teachers', 'students', 'all'],
        message: 'Audience must be teachers, students, or all',
      },
      default: 'teachers',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Auto-delete all announcements/notices after 24 hours (whether read or unread)
announcementSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.model('Announcement', announcementSchema);
