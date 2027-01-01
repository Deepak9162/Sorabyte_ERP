/**
 * Idempotent Migration: Sync existing Student User.loginId -> Student.admissionNumber
 *
 * Ensures already-provisioned student accounts authenticate using their
 * Admission Number as the single login ID (without altering legacy Student.studentId
 * values on existing QR codes/barcodes).
 *
 * Usage:
 *   node backend/migrations/sync_login_id_to_admission_number.js --dry-run
 *   node backend/migrations/sync_login_id_to_admission_number.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const isDryRun = process.argv.includes('--dry-run');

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
  const conflicts = [];

  for (const u of studentUsers) {
    if (!u.student) {
      conflicts.push({ userId: u._id, loginId: u.loginId, reason: 'missing_student_ref' });
      continue;
    }
    const st = await students.findOne({ _id: u.student });
    if (!st || !st.admissionNumber) {
      conflicts.push({ userId: u._id, loginId: u.loginId, reason: 'missing_student_or_admissionNumber' });
      continue;
    }
    const targetLoginId = String(st.admissionNumber).trim().toUpperCase();
    if (String(u.loginId || '').trim().toUpperCase() === targetLoginId) {
      alreadySynced += 1;
      continue;
    }

    const collision = await users.findOne({
      _id: { $ne: u._id },
      loginId: targetLoginId,
    });
    if (collision) {
      conflicts.push({ userId: u._id, oldLoginId: u.loginId, targetLoginId, reason: 'collision' });
      continue;
    }

    console.log(`[SYNC] ${u.loginId} -> ${targetLoginId} (${st.fullName})`);
    if (!isDryRun) {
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

  console.log('[SYNC_SUMMARY]', { alreadySynced, updated, conflicts });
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
