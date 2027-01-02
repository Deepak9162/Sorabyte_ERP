const Timetable = require('../models/Timetable');
const Class = require('../models/Class');
const ClassSubject = require('../models/ClassSubject');
const Teacher = require('../models/Teacher');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const InstituteSettings = require('../models/InstituteSettings');
const mongoose = require('mongoose');
const { renderTimetableMatrixPDF } = require('./timetablePdf');

/**
 * Checks if a teacher (User ID) is assigned to a class
 * (Either as primary teacher or subject teacher)
 */
/**
 * Checks if a teacher (User ID) is assigned to a class
 * (Either as primary teacher or subject teacher)
 */
exports.isTeacherAssignedToClass = async (userId, classId) => {
  const assigned = await this.getTeacherAssignedClasses(userId);
  return assigned.some(c => c._id.toString() === classId.toString());
};

/**
 * Gets all classes assigned to a teacher
 */

exports.getTeacherAssignedClasses = async (userId) => {
  // Find teacher first
  const teacher = await Teacher.findOne({ user: userId });
  if (!teacher) return [];

  // 1. Get classes where teacher is primary (supports both User Account ID and Teacher Profile ID)
  const primaryClasses = await Class.find({
    $or: [
      { teacher: teacher._id },
      { teacher: teacher.user }
    ]
  }).select('name');

  // 2. Get classes from ClassSubject mappings
  const mappings = await ClassSubject.find({ teacher: teacher._id })
    .populate('class', 'name')
    .select('class');
  
  const mappingClasses = mappings.map(m => m.class).filter(c => !!c);

  // 3. Get classes by names from teacher.assignedClasses array
  let assignedClassesByName = [];
  if (teacher.assignedClasses && teacher.assignedClasses.length > 0) {
    assignedClassesByName = await Class.find({ name: { $in: teacher.assignedClasses } }).select('name');
  }

  // Merge and remove duplicates by ID
  const allClassIds = new Set();
  const uniqueClasses = [];

  [...primaryClasses, ...mappingClasses, ...assignedClassesByName].forEach(cls => {
    const idStr = cls._id.toString();
    if (!allClassIds.has(idStr)) {
      uniqueClasses.push({ _id: cls._id, name: cls.name });
      allClassIds.add(idStr);
    }
  });

  uniqueClasses.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  return uniqueClasses;
};


/**
 * Converts "HH:MM AM/PM" to minutes from midnight
... (rest of the timeToMinutes function)
 */
const makeHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Safely converts "09:00 AM", "09:00AM", "9:00 am", or "14:30" to minutes from midnight.
 * Returns null if unparseable.
 */
const timeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const cleaned = timeStr.trim().toUpperCase();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const modifier = match[3] || null;

  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes > 59) return null;

  if (modifier === 'PM' && hours < 12) hours += 12;
  if (modifier === 'AM' && hours === 12) hours = 0;
  if (!modifier && (hours < 0 || hours > 23)) return null;

  return hours * 60 + minutes;
};

const isOverlap = (start1, end1, start2, end2) => {
  const s1 = timeToMinutes(start1);
  const e1 = timeToMinutes(end1);
  const s2 = timeToMinutes(start2);
  const e2 = timeToMinutes(end2);
  if (s1 === null || e1 === null || s2 === null || e2 === null) return false;
  return s1 < e2 && s2 < e1;
};

const sanitizeWeeklySchedulePayload = (weeklySchedule) => {
  if (!Array.isArray(weeklySchedule)) return [];
  return weeklySchedule.map((daySchedule) => {
    const cleanDay = {
      day: String(daySchedule?.day || '').trim(),
      slots: (Array.isArray(daySchedule?.slots) ? daySchedule.slots : []).map((slot) => {
        const isBreak = slot?.type === 'Break';
        const rawSubj = isBreak ? null : slot?.subject?._id || slot?.subject || null;
        const rawTch = isBreak ? null : slot?.teacher?._id || slot?.teacher || null;
        const cleanSlot = {
          startTime: String(slot?.startTime || '').trim(),
          endTime: String(slot?.endTime || '').trim(),
          type: slot?.type || 'Theory',
          label: slot?.label ? String(slot.label).trim() : '',
          room: slot?.room ? String(slot.room).trim() : '',
          subjectCode: slot?.subjectCode ? String(slot.subjectCode).trim().toUpperCase() : '',
        };
        if (rawSubj && mongoose.isValidObjectId(String(rawSubj))) {
          cleanSlot.subject = rawSubj;
        }
        if (rawTch && mongoose.isValidObjectId(String(rawTch))) {
          cleanSlot.teacher = rawTch;
        }
        if (slot?._id && mongoose.isValidObjectId(String(slot._id))) {
          cleanSlot._id = slot._id;
        }
        return cleanSlot;
      }),
    };
    if (daySchedule?._id && mongoose.isValidObjectId(String(daySchedule._id))) {
      cleanDay._id = daySchedule._id;
    }
    return cleanDay;
  });
};

const checkTeacherClash = async (teacherId, day, startTime, endTime, classId) => {
  const query = {
    'weeklySchedule.day': day,
    isActive: true,
  };
  if (classId && mongoose.isValidObjectId(String(classId))) {
    query.class = { $ne: classId };
  }

  const otherTimetables = await Timetable.find(query).populate('class', 'name').lean();

  for (const tt of otherTimetables) {
    if (!tt.class) continue;
    const daySchedule = (tt.weeklySchedule || []).find((ds) => ds.day === day);
    if (!daySchedule || !Array.isArray(daySchedule.slots)) continue;
    for (const slot of daySchedule.slots) {
      if (slot.teacher && slot.teacher.toString() === teacherId.toString()) {
        if (isOverlap(startTime, endTime, slot.startTime, slot.endTime)) {
          return tt.class.name || 'another class';
        }
      }
    }
  }
  return null;
};

const validateSchedule = async (weeklySchedule, classId) => {
  if (!Array.isArray(weeklySchedule)) {
    throw makeHttpError('Weekly schedule must be an array.', 400);
  }

  for (const daySchedule of weeklySchedule) {
    const slots = Array.isArray(daySchedule.slots) ? daySchedule.slots : [];

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];

      if (slot.type === 'Break') {
        if (!slot.label) {
          throw makeHttpError(`Break label is required on ${daySchedule.day} at ${slot.startTime}`, 400);
        }
      } else {
        if (!slot.subject) {
          throw makeHttpError(`Subject is required for ${slot.type} slot on ${daySchedule.day} at ${slot.startTime}`, 400);
        }
        if (!slot.teacher) {
          throw makeHttpError(`Teacher is required for ${slot.type} slot on ${daySchedule.day} at ${slot.startTime}`, 400);
        }
      }

      for (let j = i + 1; j < slots.length; j++) {
        if (isOverlap(slot.startTime, slot.endTime, slots[j].startTime, slots[j].endTime)) {
          throw makeHttpError(`Overlap detected on ${daySchedule.day} between period ${i + 1} and period ${j + 1}`, 409);
        }
      }

      if (slot.teacher) {
        const clashClass = await checkTeacherClash(slot.teacher, daySchedule.day, slot.startTime, slot.endTime, classId);
        if (clashClass) {
          throw makeHttpError(
            `Teacher clash on ${daySchedule.day}: Faculty is already assigned to Class ${clashClass} during ${slot.startTime} - ${slot.endTime}`,
            409
          );
        }
      }
    }
  }
};

exports.createTimetable = async (timetableData) => {
  const cleanSchedule = sanitizeWeeklySchedulePayload(timetableData.weeklySchedule);
  const classId = timetableData.class?._id || timetableData.class;
  if (!classId || !mongoose.isValidObjectId(String(classId))) {
    throw makeHttpError('A valid class is required to save the timetable.', 400);
  }

  await validateSchedule(cleanSchedule, classId);

  const payload = {
    class: classId,
    academicYear: String(timetableData.academicYear || new Date().getFullYear()).trim(),
    semester: String(timetableData.semester || 'Annual Term').trim(),
    weeklySchedule: cleanSchedule,
    isActive: true,
  };

  // Timetable.class has unique: true — update & reactivate cleanly if an inactive/existing doc exists.
  const existingForClass = await Timetable.findOne({ class: classId });
  if (existingForClass) {
    existingForClass.academicYear = payload.academicYear;
    existingForClass.semester = payload.semester;
    existingForClass.weeklySchedule = payload.weeklySchedule;
    existingForClass.isActive = true;
    await existingForClass.save();
    return existingForClass;
  }

  const timetable = await Timetable.create(payload);
  return timetable;
};

exports.updateTimetable = async (id, updateData) => {
  if (!id || !mongoose.isValidObjectId(String(id))) {
    throw makeHttpError('Invalid timetable ID.', 400);
  }

  const existing = await Timetable.findById(id);
  if (!existing) {
    throw makeHttpError('Timetable not found', 404);
  }

  const classId = updateData.class?._id || updateData.class || existing.class;
  const patch = {};

  if (updateData.academicYear !== undefined) {
    patch.academicYear = String(updateData.academicYear).trim();
  }
  if (updateData.semester !== undefined) {
    patch.semester = String(updateData.semester).trim();
  }
  if (updateData.isActive !== undefined) {
    patch.isActive = Boolean(updateData.isActive);
  }
  if (updateData.weeklySchedule !== undefined) {
    const cleanSchedule = sanitizeWeeklySchedulePayload(updateData.weeklySchedule);
    await validateSchedule(cleanSchedule, classId);
    patch.weeklySchedule = cleanSchedule;
  }

  const timetable = await Timetable.findByIdAndUpdate(id, patch, {
    new: true,
    runValidators: true,
  });

  return timetable;
};

exports.getTimetableByClass = async (classId) => {
  const timetable = await Timetable.findOne({ class: classId, isActive: true })
    .populate({
      path: 'class',
      select: 'name section teacher',
      populate: { path: 'teacher', select: 'firstName lastName' },
    })
    .populate('weeklySchedule.slots.subject', 'name code')
    .populate('weeklySchedule.slots.teacher', 'firstName lastName');

  return timetable;
};

/**
 * Generates a professional A4 Landscape Weekly Matrix PDF for the timetable
 */
exports.generateTimetablePDF = async (classId, outStream, filterTeacherUserId = null) => {
  const timetable = await this.getTimetableByClass(classId);
  if (!timetable) throw new Error('Timetable not found');

  const plainTimetable = timetable.toObject ? timetable.toObject() : { ...timetable };
  let weeklySchedule = Array.isArray(plainTimetable.weeklySchedule)
    ? plainTimetable.weeklySchedule
    : [];

  let preparedBy = 'Academic Coordinator';
  if (filterTeacherUserId) {
    const teacher = await Teacher.findOne({ user: filterTeacherUserId });
    if (teacher) {
      preparedBy = `${teacher.firstName || ''} ${teacher.lastName || ''}`.trim() || preparedBy;
      weeklySchedule = weeklySchedule.map((dayData) => ({
        ...dayData,
        slots: (dayData.slots || []).filter((slot) => {
          if (String(slot.type || '').toLowerCase() === 'break') return true;
          const slotTid = slot.teacher?._id || slot.teacher;
          return slotTid && slotTid.toString() === teacher._id.toString();
        }),
      }));
    }
  }

  let settings = null;
  try {
    settings = await InstituteSettings.findOne().lean();
  } catch {
    settings = null;
  }

  const workingDays =
    settings && Array.isArray(settings.workingDays) && settings.workingDays.length > 0
      ? settings.workingDays
      : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return renderTimetableMatrixPDF(
    { ...plainTimetable, weeklySchedule },
    {
      settings: settings || {},
      workingDays,
      preparedBy,
    },
    outStream
  );
};

// ──────────────────────────────────────────────
// Timetable Copy & Replication System
// ──────────────────────────────────────────────

// Using existing timeToMinutes and isOverlap from earlier in the file

exports.previewCopyTimetable = async (timetableId, sourceDay, destinationDays) => {
  const timetable = await Timetable.findById(timetableId).populate('class');
  if (!timetable) throw new Error('Timetable not found');

  const sourceSchedule = timetable.weeklySchedule.find(d => d.day === sourceDay);
  if (!sourceSchedule || !sourceSchedule.slots || sourceSchedule.slots.length === 0) {
    throw new Error(`Source day ${sourceDay} has no periods to copy.`);
  }

  // Fetch all other active timetables for conflict detection
  const otherTimetables = await Timetable.find({
    _id: { $ne: timetableId },
    academicYear: timetable.academicYear,
    semester: timetable.semester,
    isActive: true
  });

  const conflicts = [];
  let existingDestinations = 0;

  for (const destDay of destinationDays) {
    const existingDest = timetable.weeklySchedule.find(d => d.day === destDay);
    if (existingDest && existingDest.slots && existingDest.slots.length > 0) {
      existingDestinations++;
    }

    for (const sourceSlot of sourceSchedule.slots) {
      // Check against other timetables on the destination day
      for (const other of otherTimetables) {
        const otherDestSchedule = other.weeklySchedule.find(d => d.day === destDay);
        if (!otherDestSchedule || !otherDestSchedule.slots) continue;

        for (const otherSlot of otherDestSchedule.slots) {
          if (isOverlap(sourceSlot.startTime, sourceSlot.endTime, otherSlot.startTime, otherSlot.endTime)) {
            // Teacher Conflict
            if (sourceSlot.teacher && otherSlot.teacher && sourceSlot.teacher.toString() === otherSlot.teacher.toString()) {
              conflicts.push(`Teacher conflict on ${destDay} at ${sourceSlot.startTime} - ${sourceSlot.endTime} (Already teaching in another class)`);
            }
            // Room Conflict
            if (sourceSlot.room && otherSlot.room && sourceSlot.room === otherSlot.room) {
              conflicts.push(`Room conflict on ${destDay} at ${sourceSlot.startTime} - ${sourceSlot.endTime} (Room ${sourceSlot.room} occupied)`);
            }
          }
        }
      }
    }
  }

  // Calculate distinct items
  const uniqueTeachers = new Set(sourceSchedule.slots.map(s => s.teacher?.toString()).filter(Boolean));
  const uniqueSubjects = new Set(sourceSchedule.slots.map(s => s.subject?.toString()).filter(Boolean));

  return {
    sourceDay,
    destinationDays,
    periodsCount: sourceSchedule.slots.length,
    teachersCount: uniqueTeachers.size,
    subjectsCount: uniqueSubjects.size,
    conflicts: [...new Set(conflicts)], // Unique conflicts
    hasExistingDestinations: existingDestinations > 0
  };
};

exports.copyTimetable = async (timetableId, sourceDay, destinationDays, overwriteMode, userId) => {
  // Standalone local MongoDB does not support multi-document transactions.
  // Keep transactions on replica sets/mongos and use guarded rollback locally.
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  const session = supportsTransactions ? await mongoose.startSession() : null;
  if (session) session.startTransaction();
  let timetable; let previousVersion; let savedTimetableVersion;
  try {
    const query = Timetable.findById(timetableId); if (session) query.session(session);
    timetable = await query; if (!timetable) throw new Error('Timetable not found');
    const sourceSchedule = timetable.weeklySchedule.find(d => d.day === sourceDay);
    if (!sourceSchedule || !sourceSchedule.slots || sourceSchedule.slots.length === 0) throw new Error('Source day ' + sourceDay + ' has no periods to copy.');
    if (!Array.isArray(destinationDays) || destinationDays.length === 0) throw new Error('Select at least one destination day.');
    if (destinationDays.includes(sourceDay) || new Set(destinationDays).size !== destinationDays.length) throw new Error('Destination days must be unique and cannot include the source day.');
    if (!['merge', 'replace'].includes(overwriteMode)) throw new Error('Invalid timetable copy mode.');
    previousVersion = JSON.parse(JSON.stringify(timetable.weeklySchedule));
    const sourceSlots = JSON.parse(JSON.stringify(sourceSchedule.slots));
    for (const destDay of destinationDays) {
      let destIndex = timetable.weeklySchedule.findIndex(d => d.day === destDay);
      if (destIndex === -1) { timetable.weeklySchedule.push({ day: destDay, slots: [] }); destIndex = timetable.weeklySchedule.length - 1; }
      const destSchedule = timetable.weeklySchedule[destIndex];
      if (overwriteMode === 'replace' || destSchedule.slots.length === 0) destSchedule.slots = sourceSlots.map(({ _id, ...rest }) => rest);
      else {
        const slotsToAdd = sourceSlots.filter(sourceSlot => !destSchedule.slots.some(destSlot => isOverlap(sourceSlot.startTime, sourceSlot.endTime, destSlot.startTime, destSlot.endTime))).map(({ _id, ...rest }) => rest);
        destSchedule.slots = [...destSchedule.slots, ...slotsToAdd].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      }
    }
    await timetable.save(session ? { session } : undefined); savedTimetableVersion = timetable.updatedAt;
    const auditLog = new TimetableAuditLog({ action: 'COPY_TIMETABLE', timetable: timetable._id, performedBy: userId, sourceDay, destinationDays, previousVersion, newVersion: timetable.weeklySchedule, details: 'Copied ' + sourceDay + ' to ' + destinationDays.join(', ') + ' with mode ' + overwriteMode });
    await auditLog.save(session ? { session } : undefined); if (session) await session.commitTransaction();
    return { timetable, auditLogId: auditLog._id };
  } catch (error) {
    if (session && session.inTransaction()) await session.abortTransaction();
    else if (!supportsTransactions && timetable && previousVersion && savedTimetableVersion) {
      try { await Timetable.updateOne({ _id: timetable._id, updatedAt: savedTimetableVersion }, { $set: { weeklySchedule: previousVersion } }); }
      catch (rollbackError) { error.message += '. Automatic rollback also failed: ' + rollbackError.message; }
    }
    throw error;
  } finally { if (session) await session.endSession(); }
};
exports.undoCopy = async (auditLogId, userId) => {
  const auditLog = await TimetableAuditLog.findById(auditLogId);
  if (!auditLog) throw new Error('Audit log not found');
  if (auditLog.action !== 'COPY_TIMETABLE') throw new Error('Invalid audit log action for undo');
  
  // Optional: Check if 30 seconds have passed
  const ageInSeconds = (new Date() - auditLog.createdAt) / 1000;
  if (ageInSeconds > 60) { // Giving 60s buffer on backend, UI will enforce 30s
    throw new Error('Undo window has expired');
  }

  const timetable = await Timetable.findById(auditLog.timetable);
  if (!timetable) throw new Error('Timetable not found');

  timetable.weeklySchedule = auditLog.previousVersion;
  await timetable.save();

  auditLog.action = 'UNDO_COPY';
  auditLog.details += ' (UNDONE)';
  await auditLog.save();

  return timetable;
};

