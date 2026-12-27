const mongoose = require('mongoose');

const announcementReadReceiptSchema = new mongoose.Schema({
  _id: { type: String },
  announcement: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Announcement',
    required: true,
  },
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model('AnnouncementReadReceipt', announcementReadReceiptSchema);
