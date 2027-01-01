/**
 * NoteChapter Model
 *
 * Chapter-wise study materials created by teachers with strict
 * session + class + subject + teacher scoping.
 *
 * Keeps working draft (`blocks`, `pdf`, `title`, `description`) separate
 * from `publishedSnapshot` so edits to a published chapter never expose
 * incomplete updates to students until the teacher clicks "Publish Updates".
 */

const mongoose = require('mongoose');

const noteImageSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true },
    filePath: { type: String, required: true, trim: true },
    publicId: { type: String, trim: true, default: '' },
    fileType: { type: String, trim: true, default: '' },
    fileSize: { type: Number, default: 0 },
  },
  { _id: false }
);

const notePdfSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true, trim: true },
    filePath: { type: String, required: true, trim: true },
    fileType: { type: String, trim: true, default: 'application/pdf' },
    fileSize: { type: Number, default: 0 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const noteBlockSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    type: {
      type: String,
      required: true,
      enum: [
        'explanation',
        'qa',
        'mcq',
        'true_false',
        'fill_blanks',
        'short_answer',
        'long_answer',
        'match',
      ],
    },
    title: { type: String, trim: true, default: '' },
    content: { type: String, default: '' },
    images: { type: [noteImageSchema], default: [] },
    items: { type: [mongoose.Schema.Types.Mixed], default: [] },
    collapsed: { type: Boolean, default: false },
  },
  { _id: false }
);

const noteReferenceLinkSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, maxlength: 120, default: '' },
    url: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false }
);

const publishedSnapshotSchema = new mongoose.Schema(
  {
    chapterNumber: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    blocks: { type: [noteBlockSchema], default: [] },
    referenceLinks: { type: [noteReferenceLinkSchema], default: [] },
    pdf: { type: notePdfSchema, default: null },
    publishedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const noteChapterSchema = new mongoose.Schema(
  {
    session: {
      type: String,
      required: [true, 'Academic session is required'],
      trim: true,
      index: true,
    },
    class: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: [true, 'Class is required'],
      index: true,
    },
    className: {
      type: String,
      required: true,
      trim: true,
    },
    section: {
      type: String,
      trim: true,
      default: '',
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: [true, 'Subject is required'],
      index: true,
    },
    subjectName: {
      type: String,
      required: true,
      trim: true,
    },
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Teacher',
      required: [true, 'Teacher reference is required'],
      index: true,
    },
    teacherName: {
      type: String,
      required: true,
      trim: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      index: true,
    },
    chapterNumber: {
      type: String,
      trim: true,
      maxlength: [10, 'Chapter number cannot exceed 10 characters'],
      default: '',
    },
    title: {
      type: String,
      required: [true, 'Chapter name is required'],
      trim: true,
      maxlength: [180, 'Chapter name cannot exceed 180 characters'],
    },
    titleNormalized: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: [600, 'Description cannot exceed 600 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'draft',
      index: true,
    },
    hasUnpublishedChanges: {
      type: Boolean,
      default: false,
    },
    blocks: {
      type: [noteBlockSchema],
      default: [],
    },
    referenceLinks: {
      type: [noteReferenceLinkSchema],
      default: [],
    },
    pdf: {
      type: notePdfSchema,
      default: null,
    },
    publishedSnapshot: {
      type: publishedSnapshotSchema,
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate chapter name within the same (session, class, subject, teacher)
noteChapterSchema.index(
  { session: 1, class: 1, subject: 1, teacher: 1, titleNormalized: 1 },
  { unique: true }
);

// Common query indexes for Teacher Dashboard and Admin Monitoring
noteChapterSchema.index({ session: 1, teacher: 1, class: 1, updatedAt: -1 });
noteChapterSchema.index({ session: 1, class: 1, subject: 1, status: 1 });
noteChapterSchema.index({ status: 1, updatedAt: -1 });

module.exports = mongoose.model('NoteChapter', noteChapterSchema);
