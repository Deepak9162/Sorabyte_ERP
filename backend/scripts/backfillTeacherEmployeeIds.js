/**
 * One-time idempotent backfill script to assign unique sequential employeeId
 * (EMP-YYYY-001, EMP-YYYY-002, ...) to existing teachers who do not yet have one.
 *
 * Usage:
 *   node backend/scripts/backfillTeacherEmployeeIds.js
 *   node backend/scripts/backfillTeacherEmployeeIds.js --dry-run
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const Teacher = require('../models/Teacher');

const isDryRun = process.argv.includes('--dry-run');

async function run() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGO_URI / MONGODB_URI not found in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const teachersMissingId = await Teacher.find({
    $or: [
      { employeeId: { $exists: false } },
      { employeeId: null },
      { employeeId: '' },
    ],
  }).sort({ joiningDate: 1, createdAt: 1 });

  console.log(`Found ${teachersMissingId.length} teacher(s) without an employeeId.`);

  if (teachersMissingId.length === 0) {
    await mongoose.disconnect();
    return;
  }

  let updated = 0;
  for (const teacher of teachersMissingId) {
    if (isDryRun) {
      console.log(`[DRY RUN] Would assign employeeId to ${teacher.firstName} ${teacher.lastName} (${teacher.email})`);
      continue;
    }

    teacher.employeeId = await Teacher.generateEmployeeId(teacher.joiningDate || teacher.createdAt || new Date());
    await teacher.save();
    updated += 1;
    console.log(`Assigned ${teacher.employeeId} -> ${teacher.firstName} ${teacher.lastName} (${teacher.email})`);
  }

  console.log(isDryRun ? 'Dry run complete.' : `Backfill complete. Assigned ${updated} employee ID(s).`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Backfill failed:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore disconnect errors
  }
  process.exit(1);
});
