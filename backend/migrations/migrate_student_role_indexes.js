/**
 * Safe, Idempotent Index Migration — Student Role (STU-YYYY-XXXX Login)
 *
 * Required because production MongoDB connection uses `autoIndex: false`.
 *
 * What this script does:
 * 1. Runs read-only preflight duplicate checks (aborts safely on conflicts).
 * 2. Replaces legacy non-sparse `User.email_1` unique index with sparse unique index
 *    so students without email addresses can be provisioned safely.
 * 3. Creates unique sparse index `unique_user_login_id` on `User.loginId`.
 * 4. Creates unique partial index `unique_user_per_student` on `User.student`.
 * 5. Creates unique partial index `unique_student_user_link` on `Student.user`.
 *
 * Usage:
 *   node backend/migrations/migrate_student_role_indexes.js --dry-run
 *   node backend/migrations/migrate_student_role_indexes.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const isDryRun = process.argv.includes('--dry-run');

async function run() {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is required');
  }

  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    serverSelectionTimeoutMS: 10000,
  });

  const db = mongoose.connection.db;
  const users = db.collection('users');
  const students = db.collection('students');

  console.log(`[MIGRATION] Connected (dryRun=${isDryRun})`);

  // 1. Preflight checks (read-only)
  const [dupEmails, dupLoginIds, dupUserStudents, dupStudentUsers, dupStudentIds, missingStudentIds] =
    await Promise.all([
      users
        .aggregate([
          { $match: { email: { $type: 'string', $ne: '' } } },
          { $group: { _id: { $toLower: '$email' }, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray(),
      users
        .aggregate([
          { $match: { loginId: { $type: 'string', $ne: '' } } },
          { $group: { _id: { $toUpper: '$loginId' }, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray(),
      users
        .aggregate([
          { $match: { student: { $type: 'objectId' } } },
          { $group: { _id: '$student', count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray(),
      students
        .aggregate([
          { $match: { user: { $type: 'objectId' } } },
          { $group: { _id: '$user', count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray(),
      students
        .aggregate([
          { $match: { studentId: { $type: 'string', $ne: '' } } },
          { $group: { _id: { $toUpper: '$studentId' }, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray(),
      students.countDocuments({
        $or: [{ studentId: { $exists: false } }, { studentId: null }, { studentId: '' }],
      }),
    ]);

  console.log('[PREFLIGHT]', {
    duplicateUserEmails: dupEmails.length,
    duplicateUserLoginIds: dupLoginIds.length,
    duplicateUserStudentLinks: dupUserStudents.length,
    duplicateStudentUserLinks: dupStudentUsers.length,
    duplicateStudentIds: dupStudentIds.length,
    legacyStudentsMissingStudentId: missingStudentIds,
  });

  if (
    dupEmails.length ||
    dupLoginIds.length ||
    dupUserStudents.length ||
    dupStudentUsers.length ||
    dupStudentIds.length
  ) {
    throw new Error('Preflight detected duplicate keys. Resolve duplicates before migrating indexes.');
  }

  const userIndexes = await users.indexes();
  const emailIdx = userIndexes.find((idx) => idx.name === 'email_1');
  console.log('[CURRENT] User.email_1:', emailIdx || 'missing');

  if (isDryRun) {
    console.log('[DRY-RUN] Preflight passed. No indexes modified.');
    return;
  }

  // 2. Replace non-sparse email_1 index with sparse unique index
  if (emailIdx && (!emailIdx.sparse || !emailIdx.unique)) {
    await users.dropIndex('email_1');
    console.log('[MIGRATION] Dropped legacy non-sparse User.email_1');
  }
  await users.createIndex({ email: 1 }, { name: 'email_1', unique: true, sparse: true });
  console.log('[MIGRATION] Ensured sparse unique User.email_1');

  // 3. Create unique sparse index on User.loginId
  await users.createIndex({ loginId: 1 }, { name: 'unique_user_login_id', unique: true, sparse: true });
  console.log('[MIGRATION] Ensured unique_user_login_id');

  // 4. Create unique partial index on User.student
  await users.createIndex(
    { student: 1 },
    {
      name: 'unique_user_per_student',
      unique: true,
      partialFilterExpression: { student: { $type: 'objectId' } },
    }
  );
  console.log('[MIGRATION] Ensured unique_user_per_student');

  // 5. Create unique partial index on Student.user
  await students.createIndex(
    { user: 1 },
    {
      name: 'unique_student_user_link',
      unique: true,
      partialFilterExpression: { user: { $type: 'objectId' } },
    }
  );
  console.log('[MIGRATION] Ensured unique_student_user_link');

  console.log('[MIGRATION] Complete.');
}

run()
  .catch((err) => {
    console.error('[MIGRATION_FAILED]', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
