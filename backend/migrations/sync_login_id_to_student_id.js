/**
 * Idempotent Migration: Sync existing Student User.loginId -> Student.studentId
 *
 * Ensures already-provisioned student accounts authenticate using their
 * Student ID (e.g., STU-2026-0001) instead of Admission Number (e.g., 95, 104).
 * If a legacy Student record is missing `studentId`, safely allocates a new
 * `STU-YYYY-XXXX` via the atomic `counters` collection.
 *
 * Usage:
 *   node backend/migrations/sync_login_id_to_student_id.js --dry-run
 *   node backend/migrations/sync_login_id_to_student_id.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const { extractYearMonth } = require('../utils/dateUtils');

const isDryRun = process.argv.includes('--dry-run');

async function allocateNextStudentId(db) {
  const res = await db.collection('counters').findOneAndUpdate(
    { name: 'studentId' },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  const seq = res?.seq ?? res?.value?.seq;
  if (!seq) throw new Error('Failed to allocate next studentId from counters');
  const ym = extractYearMonth(new Date());
  const year = ym ? ym.year : new Date().getFullYear();
  return `STU-${year}-${String(seq).padStart(4, '0')}`;
}

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');

  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    serverSelectionTimeoutMS: 10000,
  });

  const db = mongoose.connection.db;
  const users = db.collection('users');
  const students = db.collection('students');

  const studentUsers = await users.find({ role: 'student' }).toArray();
  console.log(`[SYNC] Found ${studentUsers.length} student User account(s) (dryRun=${isDryRun})`);

  let updated = 0;
  let alreadySynced = 0;
  let generatedStudentIds = 0;
  const conflicts = [];

  for (const u of studentUsers) {
    if (!u.student) {
      conflicts.push({ userId: u._id, loginId: u.loginId, reason: 'missing_student_ref' });
      continue;
    }
    const st = await students.findOne({ _id: u.student });
    if (!st) {
      conflicts.push({ userId: u._id, loginId: u.loginId, reason: 'missing_student' });
      continue;
    }

    let targetLoginId = String(st.studentId || '').trim().toUpperCase();
    let needsStudentIdWrite = false;
    if (!targetLoginId) {
      if (isDryRun) {
        targetLoginId = '<AUTO_GEN_STU_ID>';
      } else {
        targetLoginId = await allocateNextStudentId(db);
      }
      needsStudentIdWrite = true;
      generatedStudentIds += 1;
    }

    if (
      !needsStudentIdWrite &&
      String(u.loginId || '').trim().toUpperCase() === targetLoginId
    ) {
      alreadySynced += 1;
      continue;
    }

    if (!isDryRun) {
      const collision = await users.findOne({
        _id: { $ne: u._id },
        loginId: targetLoginId,
      });
      if (collision) {
        conflicts.push({ userId: u._id, oldLoginId: u.loginId, targetLoginId, reason: 'collision' });
        continue;
      }
    }

    console.log(`[SYNC] ${u.loginId} -> ${targetLoginId} (${st.fullName})`);
    if (!isDryRun) {
      if (needsStudentIdWrite) {
        await students.updateOne({ _id: st._id }, { $set: { studentId: targetLoginId } });
      }
      await users.updateOne(
        { _id: u._id },
        {
          $set: { loginId: targetLoginId },
          $inc: { tokenVersion: 1 },
        }
      );
    }
    updated += 1;
  }

  console.log('[SYNC_SUMMARY]', { alreadySynced, updated, generatedStudentIds, conflicts });
  if (conflicts.length > 0) {
    throw new Error(`Encountered ${conflicts.length} conflict(s)`);
  }
}

run()
  .catch((err) => {
    console.error('[SYNC_FAILED]', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
