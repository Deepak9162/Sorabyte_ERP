/**
 * Backend Identity Verification Engine — Security & Privacy Test Suite
 * Runs completely isolated with in-memory model stubs (never touches any DB).
 */

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');

process.env.ID_VERIFY_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');
process.env.IDENTITY_VERIFY_BASE_URL = 'https://verify.example.school';

const IdentityCard = require('../models/IdentityCard');
const IdentityVerificationAuditLog = require('../models/IdentityVerificationAuditLog');
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const InstituteSettings = require('../models/InstituteSettings');

const { generateIdentityToken, hashIdentityToken } = require('../utils/identityToken');
const {
  PUBLIC_CARD_PROJECTION,
  buildVerificationUrl,
  maskIdentifier,
  verifyIdentityToken,
} = require('../services/identityCardService');

let passed = 0;
let failed = 0;
const auditEvents = [];

// Helper to create chainable mongoose-like query stubs
function stubQuery(value) {
  return {
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => value,
  };
}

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

async function run() {
  console.log('\n=== Identity Verification Engine Security & Privacy Tests ===\n');

  const teacherId = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();

  const teacherActiveToken = generateIdentityToken();
  const studentActiveToken = generateIdentityToken();
  const revokedToken = generateIdentityToken();
  const replacedToken = generateIdentityToken();
  const expiredToken = generateIdentityToken();
  const inactiveStudentToken = generateIdentityToken();
  const inactiveTeacherToken = generateIdentityToken();

  const cardsByHash = new Map([
    [
      hashIdentityToken(teacherActiveToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'teacher',
        subjectId: teacherId,
        cardNumber: 'SBY-T-2026-AAA1-V1',
        status: 'active',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
    [
      hashIdentityToken(studentActiveToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'student',
        subjectId: studentId,
        cardNumber: 'SBY-S-2026-BBB1-V1',
        status: 'active',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
    [
      hashIdentityToken(revokedToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'student',
        subjectId: studentId,
        cardNumber: 'SBY-S-2026-REV1-V1',
        status: 'revoked',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
    [
      hashIdentityToken(replacedToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'teacher',
        subjectId: teacherId,
        cardNumber: 'SBY-T-2026-OLD1-V1',
        status: 'replaced',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
    [
      hashIdentityToken(expiredToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'student',
        subjectId: studentId,
        cardNumber: 'SBY-S-2026-EXP1-V1',
        status: 'active',
        expiresAt: new Date(Date.now() - 86400000),
      },
    ],
    [
      hashIdentityToken(inactiveStudentToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'student',
        subjectId: new mongoose.Types.ObjectId(),
        cardNumber: 'SBY-S-2026-INA1-V1',
        status: 'active',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
    [
      hashIdentityToken(inactiveTeacherToken),
      {
        _id: new mongoose.Types.ObjectId(),
        subjectType: 'teacher',
        subjectId: new mongoose.Types.ObjectId(),
        cardNumber: 'SBY-T-2026-INA1-V1',
        status: 'active',
        expiresAt: new Date(Date.now() + 86400000 * 30),
      },
    ],
  ]);

  const inactiveStuId = cardsByHash.get(hashIdentityToken(inactiveStudentToken)).subjectId;
  const inactiveTeaId = cardsByHash.get(hashIdentityToken(inactiveTeacherToken)).subjectId;

  // Stub DB calls
  InstituteSettings.findOne = () =>
    stubQuery({
      schoolName: 'Sorabyte Public School',
      address: 'City, State',
      website: 'www.sorabyte.in',
    });

  IdentityCard.findOne = (filter) => stubQuery(cardsByHash.get(filter.tokenHash) || null);

  Teacher.findById = (id) => {
    if (String(id) === String(teacherId)) {
      return stubQuery({
        firstName: 'Prince',
        lastName: 'Kumar',
        subject: 'Physics',
        isActive: true,
        email: 'secret@example.com',
        phone: '9999999999',
        photo: 'https://res.cloudinary.com/demo/image/upload/teacher.jpg',
      });
    }
    if (String(id) === String(inactiveTeaId)) {
      return stubQuery({ firstName: 'Former', lastName: 'Staff', subject: 'Math', isActive: false });
    }
    return stubQuery(null);
  };

  Student.findById = (id) => {
    if (String(id) === String(studentId)) {
      return stubQuery({
        fullName: 'Aarav Sharma',
        admissionNumber: 'ADM-2026-0042',
        className: 'Class 4',
        section: 'A',
        session: '2026-2027',
        status: 'Active',
        phone: '8888888888',
        fatherName: 'Private Father',
        motherName: 'Private Mother',
        address: 'Private Home Address',
        dob: '2016-05-01',
        aadhar: '123456789012',
        studentPhoto: 'https://res.cloudinary.com/demo/image/upload/student.jpg',
      });
    }
    if (String(id) === String(inactiveStuId)) {
      return stubQuery({ fullName: 'Inactive Student', status: 'Inactive' });
    }
    return stubQuery(null);
  };

  IdentityVerificationAuditLog.create = async (entry) => {
    auditEvents.push(entry);
    return entry;
  };

  // ── Tests ──
  await test('PUBLIC_CARD_PROJECTION explicitly excludes tokenHash', () => {
    assert.ok(!PUBLIC_CARD_PROJECTION.split(/\s+/).includes('tokenHash'));
  });

  await test('buildVerificationUrl uses URL fragment (#token)', () => {
    const token = generateIdentityToken();
    const url = buildVerificationUrl(token);
    assert.strictEqual(url, `https://verify.example.school/verify/id#${token}`);
  });

  await test('maskIdentifier partially masks admission/employee IDs', () => {
    assert.strictEqual(maskIdentifier('ADM-2026-0042'), 'AD********042');
    assert.strictEqual(maskIdentifier('123'), '123');
  });

  await test('Valid student QR verifies with strict zero-PII DTO', async () => {
    const res = await verifyIdentityToken(studentActiveToken, { ip: '127.0.0.1', userAgent: 'TestAgent' });
    assert.strictEqual(res.status, 'VERIFIED');
    assert.strictEqual(res.identity.type, 'student');
    assert.strictEqual(res.identity.displayName, 'Aarav Sharma');
    assert.strictEqual(res.identity.photo, '', 'Student photo must not leak on public verify');
    assert.strictEqual(res.identity.fatherName, 'Private Father');
    assert.strictEqual(res.identity.address, 'Private Home Address');
    assert.strictEqual(res.identity.phone, undefined);
    assert.strictEqual(res.identity.motherName, undefined);
    assert.strictEqual(res.identity.dob, undefined);
    assert.strictEqual(res.identity.aadhar, undefined);
    assert.ok(!JSON.stringify(res).includes(studentActiveToken), 'Raw token must not appear in response');
    assert.ok(!JSON.stringify(res).includes('ADM-2026-0042'), 'Full admission number must be masked');
  });

  await test('Valid teacher QR verifies with minimal DTO and zero private fields', async () => {
    const res = await verifyIdentityToken(teacherActiveToken, { ip: '127.0.0.1', userAgent: 'TestAgent' });
    assert.strictEqual(res.status, 'VERIFIED');
    assert.strictEqual(res.identity.type, 'teacher');
    assert.strictEqual(res.identity.displayName, 'Prince Kumar');
    assert.strictEqual(res.identity.email, undefined);
    assert.strictEqual(res.identity.phone, undefined);
    assert.ok(!JSON.stringify(res).includes('secret@example.com'));
    assert.ok(!JSON.stringify(res).includes('9999999999'));
    assert.ok(!JSON.stringify(res).includes(teacherActiveToken));
  });

  await test('Invalid / malformed / NoSQL injection tokens return INVALID', async () => {
    for (const bad of ['', null, 'short', { $ne: '' }, 'STU-2026-0001']) {
      const res = await verifyIdentityToken(bad);
      assert.strictEqual(res.status, 'INVALID');
      assert.strictEqual(res.identity, null);
    }
  });

  await test('Random unknown valid-format token returns NOT_FOUND', async () => {
    const res = await verifyIdentityToken(generateIdentityToken());
    assert.strictEqual(res.status, 'NOT_FOUND');
    assert.strictEqual(res.identity, null);
  });

  await test('Revoked card returns REVOKED and hides identity', async () => {
    const res = await verifyIdentityToken(revokedToken);
    assert.strictEqual(res.status, 'REVOKED');
    assert.strictEqual(res.identity, null);
  });

  await test('Replaced (old reissued) card returns REPLACED and hides identity', async () => {
    const res = await verifyIdentityToken(replacedToken);
    assert.strictEqual(res.status, 'REPLACED');
    assert.strictEqual(res.identity, null);
  });

  await test('Expired card returns EXPIRED and hides identity', async () => {
    const res = await verifyIdentityToken(expiredToken);
    assert.strictEqual(res.status, 'EXPIRED');
    assert.strictEqual(res.identity, null);
  });

  await test('Inactive student returns INACTIVE and hides identity', async () => {
    const res = await verifyIdentityToken(inactiveStudentToken);
    assert.strictEqual(res.status, 'INACTIVE');
    assert.strictEqual(res.identity, null);
  });

  await test('Inactive teacher returns INACTIVE and hides identity', async () => {
    const res = await verifyIdentityToken(inactiveTeacherToken);
    assert.strictEqual(res.status, 'INACTIVE');
    assert.strictEqual(res.identity, null);
  });

  await test('Audit logs never store any raw verification tokens', () => {
    assert.ok(auditEvents.length >= 10);
    const serialized = JSON.stringify(auditEvents);
    for (const raw of [
      teacherActiveToken,
      studentActiveToken,
      revokedToken,
      replacedToken,
      expiredToken,
      inactiveStudentToken,
      inactiveTeacherToken,
    ]) {
      assert.ok(!serialized.includes(raw), 'Raw token leaked into audit log!');
    }
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Unexpected test error:', err);
  process.exit(1);
});
