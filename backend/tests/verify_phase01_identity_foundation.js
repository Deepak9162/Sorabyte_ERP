/**
 * Phase 01 — Backend Foundation Verification Suite
 * Tests IdentityCard, IdentityVerificationAuditLog, and identityToken utilities.
 *
 * SAFETY: Never touches remote/production databases. Live partial-unique-index
 * tests run ONLY against a local loopback MongoDB instance if available.
 */

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');

const {
  EXPECTED_TOKEN_LENGTH,
  getHmacSecret,
  generateIdentityToken,
  isValidTokenFormat,
  hashIdentityToken,
  safeCompareHashes,
  getTokenHashPrefix,
  redactVerificationUrl,
} = require('../utils/identityToken');

const IdentityCard = require('../models/IdentityCard');
const IdentityVerificationAuditLog = require('../models/IdentityVerificationAuditLog');
const { AUDIT_EVENTS, DEFAULT_RETENTION_SECONDS } = IdentityVerificationAuditLog;

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ name, error: err.message });
    console.error(`  FAIL  ${name}: ${err.message}`);
  }
}

async function run() {
  console.log('\n=== Phase 01: Secure Identity Verification Foundation ===\n');

  const testSecret = crypto.randomBytes(48).toString('base64url');
  const altSecret = crypto.randomBytes(48).toString('base64url');
  const prevEnvSecret = process.env.ID_VERIFY_HMAC_SECRET;
  const prevJwtSecret = process.env.JWT_SECRET;

  // ── 1. Token Utility Tests ──
  await test('Token generation returns 43-char URL-safe 256-bit token', () => {
    const token = generateIdentityToken();
    assert.strictEqual(typeof token, 'string');
    assert.strictEqual(token.length, EXPECTED_TOKEN_LENGTH);
    assert.strictEqual(isValidTokenFormat(token), true);
    assert.ok(!/[+/=]/.test(token), 'Token must be URL-safe base64url without + / =');
  });

  await test('Token uniqueness across 1,000 generated tokens', () => {
    const seen = new Set();
    for (let i = 0; i < 1000; i += 1) {
      seen.add(generateIdentityToken());
    }
    assert.strictEqual(seen.size, 1000);
  });

  await test('Invalid token formats are rejected', () => {
    const invalidTokens = [
      '',
      null,
      undefined,
      12345,
      'short',
      'a'.repeat(42),
      'a'.repeat(44),
      'a'.repeat(42) + '+',
      'a'.repeat(42) + '/',
      'a'.repeat(42) + '=',
      'a'.repeat(20) + ' ' + 'b'.repeat(22),
      '{"$ne":""}',
      'STU-2026-0001',
    ];
    for (const candidate of invalidTokens) {
      assert.strictEqual(isValidTokenFormat(candidate), false, `Expected invalid: ${String(candidate)}`);
      assert.throws(() => hashIdentityToken(candidate, testSecret), (err) => err.code === 'INVALID_TOKEN_FORMAT');
    }
  });

  await test('HMAC-SHA256 hashing is deterministic and secret-dependent', () => {
    const token = generateIdentityToken();
    const h1 = hashIdentityToken(token, testSecret);
    const h2 = hashIdentityToken(token, testSecret);
    const h3 = hashIdentityToken(token, altSecret);

    assert.match(h1, /^[a-f0-9]{64}$/);
    assert.strictEqual(h1, h2);
    assert.notStrictEqual(h1, h3);
    assert.notStrictEqual(h1, token);
    assert.strictEqual(safeCompareHashes(h1, h2), true);
    assert.strictEqual(safeCompareHashes(h1, h3), false);
    assert.strictEqual(safeCompareHashes(h1, 'not-a-hash'), false);
    assert.strictEqual(getTokenHashPrefix(h1, 12), h1.slice(0, 12));
  });

  await test('Missing secret handling throws MISSING_HMAC_SECRET', () => {
    delete process.env.ID_VERIFY_HMAC_SECRET;
    assert.throws(() => getHmacSecret(), (err) => err.code === 'MISSING_HMAC_SECRET');
    assert.throws(() => getHmacSecret(''), (err) => err.code === 'MISSING_HMAC_SECRET');
    assert.throws(() => getHmacSecret('   '), (err) => err.code === 'MISSING_HMAC_SECRET');
  });

  await test('Weak and placeholder secrets throw WEAK_HMAC_SECRET', () => {
    assert.throws(() => getHmacSecret('too-short-secret'), (err) => err.code === 'WEAK_HMAC_SECRET');
    assert.throws(() => getHmacSecret('your_super_secret_placeholder_key_123456'), (err) => err.code === 'WEAK_HMAC_SECRET');
    assert.throws(() => getHmacSecret('change_me_' + 'x'.repeat(32)), (err) => err.code === 'WEAK_HMAC_SECRET');
  });

  await test('Reusing JWT_SECRET throws SECRET_REUSE_FORBIDDEN', () => {
    process.env.JWT_SECRET = testSecret;
    assert.throws(() => getHmacSecret(testSecret), (err) => err.code === 'SECRET_REUSE_FORBIDDEN');
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
  });

  await test('redactVerificationUrl strips raw token segments', () => {
    const token = generateIdentityToken();
    const staffUrl = `/api/public/verify/staff/${token}?source=qr`;
    const studentUrl = `/verify/student/${token}`;
    assert.ok(!redactVerificationUrl(staffUrl).includes(token));
    assert.ok(redactVerificationUrl(staffUrl).includes('/api/public/verify/staff/[REDACTED]'));
    assert.ok(!redactVerificationUrl(studentUrl).includes(token));
    assert.ok(redactVerificationUrl(studentUrl).includes('/verify/student/[REDACTED]'));
  });

  // ── 2. IdentityCard Schema & Index Tests ──
  await test('IdentityCard validates teacher and student docs and syncs subjectModel', async () => {
    const raw = generateIdentityToken();
    const tokenHash = hashIdentityToken(raw, testSecret);
    const teacherCard = new IdentityCard({
      subjectType: 'teacher',
      subjectId: new mongoose.Types.ObjectId(),
      cardNumber: 'SBY-T-2026-0001',
      tokenHash,
      expiresAt: new Date(Date.now() + 86400000),
    });
    await teacherCard.validate();
    assert.strictEqual(teacherCard.subjectModel, 'Teacher');
    assert.strictEqual(teacherCard.status, 'active');
    assert.strictEqual(teacherCard.tokenVersion, 1);

    const serialized = teacherCard.toJSON();
    assert.strictEqual(serialized.tokenHash, undefined, 'toJSON must strip tokenHash');

    const studentCard = new IdentityCard({
      subjectType: 'student',
      subjectId: new mongoose.Types.ObjectId(),
      cardNumber: 'SBY-S-2026-0001',
      tokenHash: hashIdentityToken(generateIdentityToken(), testSecret),
    });
    await studentCard.validate();
    assert.strictEqual(studentCard.subjectModel, 'Student');
  });

  await test('IdentityCard rejects invalid subjectType, status, raw token, and bad expiry', async () => {
    const base = {
      subjectType: 'teacher',
      subjectId: new mongoose.Types.ObjectId(),
      cardNumber: 'SBY-T-2026-0002',
      tokenHash: hashIdentityToken(generateIdentityToken(), testSecret),
    };

    await assert.rejects(() => new IdentityCard({ ...base, subjectType: 'parent' }).validate());
    await assert.rejects(() => new IdentityCard({ ...base, status: 'pending' }).validate());
    await assert.rejects(() => new IdentityCard({ ...base, tokenHash: generateIdentityToken() }).validate());
    await assert.rejects(
      () =>
        new IdentityCard({
          ...base,
          issuedAt: new Date('2026-06-01T00:00:00Z'),
          expiresAt: new Date('2026-05-01T00:00:00Z'),
        }).validate()
    );
  });

  await test('IdentityCard declares unique tokenHash (select:false) and partial unique active-card index', () => {
    const indexes = IdentityCard.schema.indexes();
    const tokenHashPath = IdentityCard.schema.path('tokenHash');
    assert.strictEqual(tokenHashPath.options.unique, true, 'tokenHash must be unique');
    assert.strictEqual(tokenHashPath.options.select, false, 'tokenHash must use select: false');

    const activeUnique = indexes.find(([, opts]) => opts && opts.name === 'unique_active_card_per_subject');
    assert.ok(activeUnique, 'unique_active_card_per_subject index must exist');
    assert.deepStrictEqual(activeUnique[0], { subjectType: 1, subjectId: 1 });
    assert.strictEqual(activeUnique[1].unique, true);
    assert.deepStrictEqual(activeUnique[1].partialFilterExpression, { status: 'active' });
  });

  await test('getVerificationBaseUrl enforces HTTPS in production', () => {
    const { getVerificationBaseUrl } = require('../services/identityCardService');
    const prevNodeEnv = process.env.NODE_ENV;
    const prevBase = process.env.IDENTITY_VERIFY_BASE_URL;

    process.env.NODE_ENV = 'production';
    process.env.IDENTITY_VERIFY_BASE_URL = 'http://erp.example.school';
    assert.throws(() => getVerificationBaseUrl(), (err) => err.code === 'INSECURE_VERIFY_BASE_URL');

    process.env.IDENTITY_VERIFY_BASE_URL = 'https://erp.example.school';
    assert.strictEqual(getVerificationBaseUrl(), 'https://erp.example.school');

    delete process.env.IDENTITY_VERIFY_BASE_URL;
    const prevFront = process.env.FRONTEND_URL;
    const prevOrigins = process.env.ALLOWED_ORIGINS;
    delete process.env.FRONTEND_URL;
    delete process.env.ALLOWED_ORIGINS;
    assert.throws(() => getVerificationBaseUrl(), (err) => err.code === 'MISSING_VERIFY_BASE_URL');

    if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
    if (prevBase === undefined) delete process.env.IDENTITY_VERIFY_BASE_URL; else process.env.IDENTITY_VERIFY_BASE_URL = prevBase;
    if (prevFront === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFront;
    if (prevOrigins === undefined) delete process.env.ALLOWED_ORIGINS; else process.env.ALLOWED_ORIGINS = prevOrigins;
  });

  // ── 3. Audit Log Schema & TTL Index Tests ──
  await test('IdentityVerificationAuditLog accepts all 8 events and rejects unknown events', async () => {
    const hash = hashIdentityToken(generateIdentityToken(), testSecret);
    for (const eventType of AUDIT_EVENTS) {
      const log = new IdentityVerificationAuditLog({
        eventType,
        subjectType: 'teacher',
        tokenHashPrefix: getTokenHashPrefix(hash, 12),
      });
      await log.validate();
    }

    await assert.rejects(
      () => new IdentityVerificationAuditLog({ eventType: 'unknown_event' }).validate()
    );

    await assert.rejects(
      () =>
        new IdentityVerificationAuditLog({
          eventType: 'verify_invalid',
          tokenHashPrefix: hash, // 64 chars > max 16 chars
        }).validate()
    );
  });

  await test('IdentityVerificationAuditLog defines 365-day TTL retention index', () => {
    const indexes = IdentityVerificationAuditLog.schema.indexes();
    const ttlIndex = indexes.find(([, opts]) => opts && opts.name === 'audit_log_ttl_365d');
    assert.ok(ttlIndex, 'TTL index must exist');
    assert.strictEqual(ttlIndex[1].expireAfterSeconds, DEFAULT_RETENTION_SECONDS);
  });

  // ── 4. Optional Live Local MongoDB Index Constraint Test ──
  const localMongoUri = 'mongodb://127.0.0.1:27017/lfes_phase01_verify_tmp';
  let liveDbTested = false;
  try {
    const conn = await mongoose.createConnection(localMongoUri, {
      serverSelectionTimeoutMS: 2000,
    }).asPromise();
    liveDbTested = true;
    const TestCard = conn.model('IdentityCard', IdentityCard.schema);
    await TestCard.createIndexes();

    const ownerId = new mongoose.Types.ObjectId();
    const hash1 = hashIdentityToken(generateIdentityToken(), testSecret);
    const hash2 = hashIdentityToken(generateIdentityToken(), testSecret);
    const hash3 = hashIdentityToken(generateIdentityToken(), testSecret);

    await TestCard.create({
      subjectType: 'teacher',
      subjectId: ownerId,
      cardNumber: 'TEST-T-001',
      tokenHash: hash1,
      status: 'active',
    });

    await test('MongoDB rejects duplicate tokenHash (E11000)', async () => {
      await assert.rejects(
        () =>
          TestCard.create({
            subjectType: 'student',
            subjectId: new mongoose.Types.ObjectId(),
            cardNumber: 'TEST-S-001',
            tokenHash: hash1,
            status: 'active',
          }),
        (err) => err && err.code === 11000
      );
    });

    await test('MongoDB partial unique index rejects second active card for same owner', async () => {
      await assert.rejects(
        () =>
          TestCard.create({
            subjectType: 'teacher',
            subjectId: ownerId,
            cardNumber: 'TEST-T-002',
            tokenHash: hash2,
            status: 'active',
          }),
        (err) => err && err.code === 11000
      );
    });

    await test('MongoDB allows revoked/replaced historical card alongside active card', async () => {
      const revoked = await TestCard.create({
        subjectType: 'teacher',
        subjectId: ownerId,
        cardNumber: 'TEST-T-000',
        tokenHash: hash3,
        status: 'revoked',
        revokeReason: 'Test rotation',
      });
      assert.strictEqual(revoked.status, 'revoked');
    });

    await conn.dropDatabase();
    await conn.close();
  } catch (err) {
    if (!liveDbTested) {
      console.log('  SKIP  Live local MongoDB index test (127.0.0.1:27017 unavailable)');
    } else {
      throw err;
    }
  }

  // Restore env
  if (prevEnvSecret === undefined) delete process.env.ID_VERIFY_HMAC_SECRET;
  else process.env.ID_VERIFY_HMAC_SECRET = prevEnvSecret;
  if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = prevJwtSecret;

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  if (!liveDbTested) {
    console.log('Note: Live MongoDB partial-unique-index check was skipped because no local MongoDB is running at 127.0.0.1:27017.');
  }

  if (failed > 0) {
    console.error('Failures:', failures);
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unexpected test error:', err);
  process.exit(1);
});
