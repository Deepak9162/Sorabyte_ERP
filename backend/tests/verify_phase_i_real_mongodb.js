/**
 * Phase I — Repeatable Real MongoDB Integration Test Harness
 *
 * SAFETY LOCK:
 * - Strictly restricted to host `127.0.0.1` and database `lbs_identity_phase_i_security_test`.
 * - Refuses to execute against any other host or database name.
 * - Creates real Mongoose indexes, runs service-level concurrent tests, verifies
 *   persisted DB documents & audit logs, and drops ONLY its own test database.
 *
 * Run when local MongoDB is started on 127.0.0.1:27017:
 *   node tests/verify_phase_i_real_mongodb.js
 */

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');

const ALLOWED_HOST = '127.0.0.1';
const ALLOWED_DB = 'lbs_identity_phase_i_security_test';
const TEST_URI = `mongodb://${ALLOWED_HOST}:27017/${ALLOWED_DB}`;

function assertSafeTarget(uriString) {
  const parsed = new URL(uriString);
  assert.strictEqual(parsed.hostname, ALLOWED_HOST, `Refusing non-loopback host: ${parsed.hostname}`);
  const dbName = parsed.pathname.replace(/^\//, '');
  assert.strictEqual(dbName, ALLOWED_DB, `Refusing non-test database: ${dbName}`);
}

async function run() {
  assertSafeTarget(TEST_URI);

  process.env.ID_VERIFY_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');
  process.env.IDENTITY_VERIFY_BASE_URL = 'https://verify.example.school';

  console.log(`\n=== Phase I Real MongoDB Integration Harness (${ALLOWED_DB}) ===\n`);

  try {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 2000 });
  } catch {
    console.log(`  BLOCKED  Local MongoDB unavailable at ${ALLOWED_HOST}:27017`);
    console.log('  INFO     No production/staging database was contacted.');
    console.log('  INFO     Start a local mongod instance on 127.0.0.1:27017 and re-run this script.\n');
    return;
  }

  // Double-check live connection target before any write or index build
  assert.strictEqual(mongoose.connection.name, ALLOWED_DB);
  assert.strictEqual(mongoose.connection.host, ALLOWED_HOST);

  const IdentityCard = require('../models/IdentityCard');
  const IdentityVerificationAuditLog = require('../models/IdentityVerificationAuditLog');
  const Teacher = require('../models/Teacher');
  const User = require('../models/User');
  const {
    issueCard,
    reissueCard,
    revokeCard,
    verifyIdentityToken,
  } = require('../services/identityCardService');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      passed += 1;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  FAIL  ${name}: ${err.message}`);
    }
  }

  try {
    await IdentityCard.createIndexes();
    await IdentityVerificationAuditLog.createIndexes();

    const user = await User.create({
      name: 'Phase I Test Admin',
      email: `phasei-${Date.now()}@test.local`,
      password: crypto.randomBytes(16).toString('base64url') + '!A1',
      role: 'admin',
    });

    const teacher = await Teacher.create({
      firstName: 'Test',
      lastName: 'Teacher',
      user: user._id,
      email: `teacher-${Date.now()}@test.local`,
      phone: '9000000001',
      subject: 'Science',
      isActive: true,
    });

    await test('Indexes exist: unique tokenHash, unique_active_card_per_subject, audit_log_ttl_365d', async () => {
      const cardIdx = await IdentityCard.collection.indexes();
      const auditIdx = await IdentityVerificationAuditLog.collection.indexes();
      assert.ok(cardIdx.some((i) => i.name === 'unique_active_card_per_subject' && i.unique === true));
      assert.ok(cardIdx.some((i) => i.key && i.key.tokenHash === 1 && i.unique === true));
      assert.ok(auditIdx.some((i) => i.name === 'audit_log_ttl_365d'));
    });

    let issued;
    await test('Concurrent issueCard creates exactly ONE active card in real MongoDB', async () => {
      const res = await Promise.allSettled([
        issueCard({ subjectType: 'teacher', subjectId: teacher._id, actorUser: user._id }),
        issueCard({ subjectType: 'teacher', subjectId: teacher._id, actorUser: user._id }),
      ]);
      const ok = res.filter((r) => r.status === 'fulfilled');
      const bad = res.filter((r) => r.status === 'rejected');
      assert.strictEqual(ok.length, 1);
      assert.strictEqual(bad.length, 1);
      assert.strictEqual(bad[0].reason.statusCode, 409);
      issued = ok[0].value;

      const activeDocs = await IdentityCard.find({ subjectType: 'teacher', subjectId: teacher._id, status: 'active' }).lean();
      assert.strictEqual(activeDocs.length, 1);
      assert.strictEqual(activeDocs[0].tokenHash, undefined, 'select:false must omit tokenHash in lean()');
    });

    await test('Concurrent reissueCard leaves exactly ONE active card and invalidates old token', async () => {
      const oldToken = issued.verificationUrl.split('#')[1];
      const res = await Promise.allSettled([
        reissueCard({ cardId: issued.card._id, reason: 'Race 1', actorUser: user._id }),
        reissueCard({ cardId: issued.card._id, reason: 'Race 2', actorUser: user._id }),
      ]);
      const ok = res.filter((r) => r.status === 'fulfilled');
      assert.strictEqual(ok.length, 1);

      const oldVerify = await verifyIdentityToken(oldToken);
      assert.strictEqual(oldVerify.status, 'REPLACED');

      const newToken = ok[0].value.verificationUrl.split('#')[1];
      const newVerify = await verifyIdentityToken(newToken);
      assert.strictEqual(newVerify.status, 'VERIFIED');
      issued = ok[0].value;
    });

    await test('Revoke invalidates token and persists audit log without raw token', async () => {
      const token = issued.verificationUrl.split('#')[1];
      await revokeCard({ cardId: issued.card._id, reason: 'Test revoke', actorUser: user._id });
      const verify = await verifyIdentityToken(token);
      assert.strictEqual(verify.status, 'REVOKED');

      const logs = await IdentityVerificationAuditLog.find({ identityCard: issued.card._id }).lean();
      assert.ok(logs.length >= 2);
      assert.ok(!JSON.stringify(logs).includes(token));
    });

    console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    // Drop ONLY the isolated test database created by this harness
    assert.strictEqual(mongoose.connection.name, ALLOWED_DB);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('Phase I real MongoDB harness error:', err);
  process.exit(1);
});
