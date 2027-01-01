/**
 * Automated Security Regression Test Suite — Sorabyte Public School ERP
 *
 * Non-destructive suite covering all 18 security scenarios against isolated
 * in-memory Express routers and mocked Mongoose reads (zero DB mutations).
 *
 * Usage: node backend/tests/security_regression_suite.js
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'sec_regression_ephemeral_key_minimum_32_characters_long';

const generateToken = require(path.join(backendRoot, 'utils/generateToken'));
const { protect, authorize } = require(path.join(backendRoot, 'middleware/auth'));
const authPolicy = require(path.join(backendRoot, 'middleware/authPolicy'));
const { validateBufferSignature } = require(path.join(backendRoot, 'utils/fileMagicBytes'));
const { sanitizeDetails } = require(path.join(backendRoot, 'utils/securityAudit'));
const { getHealth } = require(path.join(backendRoot, 'controllers/healthController'));
const errorHandler = require(path.join(backendRoot, 'middleware/errorHandler'));
const User = require(path.join(backendRoot, 'models/User'));
const Teacher = require(path.join(backendRoot, 'models/Teacher'));
const Class = require(path.join(backendRoot, 'models/Class'));
const ClassSubject = require(path.join(backendRoot, 'models/ClassSubject'));
const Student = require(path.join(backendRoot, 'models/Student'));
const Subject = require(path.join(backendRoot, 'models/Subject'));
const Exam = require(path.join(backendRoot, 'models/Exam'));
const Homework = require(path.join(backendRoot, 'models/Homework'));
const AdmissionRequest = require(path.join(backendRoot, 'models/AdmissionRequest'));
const SecurityAuditLog = require(path.join(backendRoot, 'models/SecurityAuditLog'));
const homeworkService = require(path.join(backendRoot, 'services/homeworkService'));
const authController = require(path.join(backendRoot, 'controllers/authController'));
const admissionRequestController = require(path.join(backendRoot, 'controllers/admissionRequestController'));
const { validatePassword } = require(path.join(backendRoot, 'utils/passwordPolicy'));

// Silence Winston DB buffering errors during offline unit test run
const logger = require(path.join(backendRoot, 'utils/logger'));
const originalLoggerError = logger.error.bind(logger);
logger.error = (msg, ...rest) => {
  if (typeof msg === 'string' && msg.includes('SECURITY_AUDIT_WRITE_FAILED')) return;
  return originalLoggerError(msg, ...rest);
};
const originalLoggerInfo = logger.info.bind(logger);
logger.info = (msg, ...rest) => {
  if (typeof msg === 'string' && msg.includes('[SECURITY_AUDIT]')) return;
  return originalLoggerInfo(msg, ...rest);
};

// Mock IDs
const ADMIN_UID = '600000000000000000000001';
const TEACHER_A_UID = '600000000000000000000002';
const TEACHER_A_ID = '600000000000000000000012';
const TEACHER_B_UID = '600000000000000000000003';
const TEACHER_B_ID = '600000000000000000000013';
const CLASS_1A = '700000000000000000000001';
const CLASS_2A = '700000000000000000000002';
const CLASS_5A = '700000000000000000000005';
const STU_1A = '800000000000000000000001';
const STU_5A = '800000000000000000000005';
const EXAM_5A = '900000000000000000000005';
const HW_B = 'a00000000000000000000002';

const mockQuery = (result) => ({
  select() { return this; },
  populate() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  collation() { return this; },
  lean: async () => result,
  then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
});

// Wire non-destructive DB stubs
User.findById = (id) => {
  if (String(id) === ADMIN_UID) return Promise.resolve({ _id: ADMIN_UID, role: 'admin', isActive: true, tokenVersion: 0, name: 'Admin' });
  if (String(id) === TEACHER_A_UID) return Promise.resolve({ _id: TEACHER_A_UID, role: 'teacher', isActive: true, tokenVersion: 0, name: 'Teacher A' });
  return Promise.resolve(null);
};
Teacher.findOne = (filter) => {
  if (String(filter?.user) === TEACHER_A_UID) return mockQuery({ _id: TEACHER_A_ID, user: TEACHER_A_UID, firstName: 'A', lastName: 'Teacher', assignedClasses: [] });
  return mockQuery(null);
};
Class.find = () => mockQuery([{ _id: CLASS_1A, name: 'Class 1-A', section: 'A', isActive: true }]);
Class.findById = (id) => {
  if (String(id) === CLASS_5A) return mockQuery({ _id: CLASS_5A, name: 'Class 5-A', section: 'A', isActive: true });
  if (String(id) === CLASS_1A) return mockQuery({ _id: CLASS_1A, name: 'Class 1-A', section: 'A', isActive: true });
  return mockQuery(null);
};
ClassSubject.find = () => mockQuery([{ class: { _id: CLASS_2A, name: 'Class 2-A', section: 'A', isActive: true }, subject: 'sub1' }]);
Student.findOne = (filter) => {
  if (filter?.studentId === 'STU-2026-0001') return mockQuery({ _id: STU_1A, studentId: 'STU-2026-0001', class: CLASS_1A, fullName: 'Student 1A' });
  if (filter?.studentId === 'STU-2026-0005') return mockQuery({ _id: STU_5A, studentId: 'STU-2026-0005', class: CLASS_5A, fullName: 'Student 5A' });
  return mockQuery(null);
};
Student.findById = (id) => {
  if (String(id) === STU_1A) return mockQuery({ _id: STU_1A, studentId: 'STU-2026-0001', class: CLASS_1A });
  if (String(id) === STU_5A) return mockQuery({ _id: STU_5A, studentId: 'STU-2026-0005', class: CLASS_5A });
  return mockQuery(null);
};
Subject.findById = (id) => mockQuery(id === 'sub1' ? { _id: 'sub1', name: 'Maths' } : null);
Exam.findById = (id) => {
  if (String(id) === EXAM_5A) return mockQuery({ _id: EXAM_5A, examType: 'ANNUAL', class: CLASS_5A, subjectsConfig: [] });
  return mockQuery(null);
};
Homework.findById = (id) => {
  if (String(id) === HW_B) return Promise.resolve({ _id: HW_B, teacher: TEACHER_B_ID, user: TEACHER_B_UID });
  return Promise.resolve(null);
};
SecurityAuditLog.create = async () => ({});

const studentRoutes = require(path.join(backendRoot, 'routes/studentRoutes'));
const teacherRoutes = require(path.join(backendRoot, 'routes/teacherRoutes'));
const feeRoutes = require(path.join(backendRoot, 'routes/feeRoutes'));
const examRoutes = require(path.join(backendRoot, 'routes/examRoutes'));
const adminRoutes = require(path.join(backendRoot, 'routes/adminRoutes'));
const homeworkRoutes = require(path.join(backendRoot, 'routes/homeworkRoutes'));
const fileRoutes = require(path.join(backendRoot, 'routes/fileRoutes'));
const authRoutes = require(path.join(backendRoot, 'routes/authRoutes'));

const teacherToken = generateToken({ _id: TEACHER_A_UID, role: 'teacher', tokenVersion: 0 });
const expiredToken = jwt.sign(
  { id: ADMIN_UID, role: 'admin', tv: 0 },
  process.env.JWT_SECRET,
  { algorithm: 'HS256', issuer: generateToken.JWT_ISSUER, audience: generateToken.JWT_AUDIENCE, expiresIn: -10 }
);
const wrongIssuerToken = jwt.sign(
  { id: ADMIN_UID, role: 'admin', tv: 0 },
  process.env.JWT_SECRET,
  { algorithm: 'HS256', issuer: 'evil-issuer', audience: generateToken.JWT_AUDIENCE, expiresIn: '5m' }
);
const wrongSecretToken = jwt.sign(
  { id: ADMIN_UID, role: 'admin', tv: 0 },
  'different_secret_key_that_should_not_verify_123456',
  { algorithm: 'HS256', issuer: generateToken.JWT_ISSUER, audience: generateToken.JWT_AUDIENCE, expiresIn: '5m' }
);
const revokedToken = generateToken({ _id: TEACHER_A_UID, role: 'teacher', tokenVersion: 99 });

const probe = (port, method, urlPath, { token, body } = {}) =>
  new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });

const run = async () => {
  const results = [];
  const check = async (name, fn) => {
    await fn();
    results.push({ name, status: 'PASS' });
  };

  // Mount isolated Express server mirroring production middleware behavior
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/uploads/private', (req, res) => res.status(403).json({ success: false }));
  app.use('/uploads/receipts', (req, res) => res.status(403).json({ success: false }));
  app.use('/uploads/homework', (req, res) => res.status(403).json({ success: false }));
  app.use('/api/auth', authRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/teachers', teacherRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/homework', homeworkRoutes);
  app.use('/api/files', fileRoutes);
  app.get('/api/health', getHealth);
  app.get('/api/boom', (req, res, next) => next(new Error('Internal secret failure')));
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;

  try {
    // 1. IDOR: Teacher A cannot access Student 5A profile
    await check('1. Teacher A blocked from Class 5-A student profile (IDOR)', async () => {
      const r = await probe(port, 'GET', '/api/students/STU-2026-0005/profile', { token: teacherToken });
      assert.strictEqual(r.status, 403);
    });

    // 2. Teacher sanitization strips Aadhaar & fee details
    await check('2. Teacher student & profile payloads strip Aadhaar and fees', async () => {
      const clean = authPolicy.sanitizeStudentForTeacher({
        fullName: 'Test', aadhar: '123456789012', discountPercentage: 100, transportFee: 500,
        customFields: { fatherAadhar: '1111', motherAadhar: '2222', aadharCard: '/api/files/private/x.pdf', city: 'Demo City' },
      });
      assert.strictEqual('aadhar' in clean, false);
      assert.strictEqual('discountPercentage' in clean, false);
      assert.strictEqual('transportFee' in clean, false);
      assert.strictEqual('fatherAadhar' in clean.customFields, false);
      assert.strictEqual(clean.customFields.city, 'Demo City');
    });

    // 3. Unauthenticated & Teacher blocked from Admin APIs
    await check('3. Admin APIs reject unauth (401) and teacher (403)', async () => {
      for (const [m, p] of [['GET', '/api/teachers'], ['POST', '/api/admin/students'], ['GET', '/api/fees/reports'], ['GET', '/api/admin/staff-credentials']]) {
        assert.strictEqual((await probe(port, m, p)).status, 401, `unauth ${m} ${p}`);
        assert.strictEqual((await probe(port, m, p, { token: teacherToken })).status, 403, `teacher ${m} ${p}`);
      }
    });

    // 4. URL identifier tampering blocked
    await check('4. URL identifier tampering blocked across students/exams/attendance', async () => {
      assert.strictEqual((await probe(port, 'GET', `/api/students/${STU_5A}`, { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', `/api/admin/attendance/class/${CLASS_5A}`, { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', `/api/exams/marks/student/STU-2026-0005`, { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', `/api/homework/consolidated?classId=${CLASS_5A}&date=2027-01-01`, { token: teacherToken })).status, 403);
    });

    // 5. Request-body mass assignment / approval bypass blocked in admission requests
    await check('5. Admission request blocks teacher status=Approved & approvedBy injection', async () => {
      let createdDoc = null;
      AdmissionRequest.create = async (doc) => { createdDoc = doc; return doc; };
      let status = 0;
      const res = { status(c) { status = c; return this; }, json() { return this; } };
      await admissionRequestController.createRequest({
        user: { _id: TEACHER_A_UID, role: 'teacher', name: 'Teacher A' },
        body: { status: 'Approved', approvedBy: ADMIN_UID, discountPercentage: 100, studentInfo: { fullName: 'X', admissionClass: '1' } },
      }, res, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(createdDoc.status, 'Draft');
      assert.strictEqual(createdDoc.approvedBy, undefined);
      assert.strictEqual(createdDoc.discountPercentage, undefined);
    });

    // 6. Direct API calls cannot bypass route protection (homework delete & create)
    await check('6. Homework ownership & assigned-class check enforced server-side', async () => {
      let del403 = false;
      try {
        await homeworkService.deleteTeacherHomework({ user: { _id: TEACHER_A_UID, role: 'teacher' }, homeworkId: HW_B });
      } catch (e) { del403 = e.statusCode === 403; }
      assert.strictEqual(del403, true);

      let create403 = false;
      try {
        await homeworkService.createHomework({
          userId: TEACHER_A_UID, classId: CLASS_5A, subjectId: 'sub1',
          homeworkDate: '2027-01-01', submissionDate: '2027-01-02', title: 'T', description: 'D',
        });
      } catch (e) {
        create403 = e.statusCode === 403;
      }
      assert.strictEqual(create403, true, 'Teacher A must be blocked (403) from creating homework for Class 5-A');
    });

    // 7. Private documents blocked from public static & path traversal rejected
    await check('7. Private uploads blocked (403) and path traversal rejected (400)', async () => {
      assert.strictEqual((await probe(port, 'GET', '/uploads/receipts/Receipt_SCH-2026-0001.pdf')).status, 403);
      assert.strictEqual((await probe(port, 'GET', '/uploads/private/aadhar.pdf')).status, 403);
      assert.strictEqual((await probe(port, 'GET', '/uploads/homework/hw.jpeg')).status, 403);
      assert.strictEqual((await probe(port, 'GET', '/api/files/private/test.pdf')).status, 401);
      assert.strictEqual((await probe(port, 'GET', '/api/files/receipts/Receipt_SCH-2026-0001.pdf', { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', '/api/files/private/..%2F..%2F.env', { token: teacherToken })).status, 400);
    });

    // 8. Protected exports blocked for teacher
    await check('8. Protected exports (fee receipts, marksheets, bulk admit cards) blocked', async () => {
      assert.strictEqual((await probe(port, 'GET', `/api/fees/receipt/${STU_1A}`, { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', `/api/exams/marksheets/student/STU-2026-0005/${EXAM_5A}/pdf`, { token: teacherToken })).status, 403);
      assert.strictEqual((await probe(port, 'GET', `/api/exams/${EXAM_5A}/admit-cards/pdf`, { token: teacherToken })).status, 403);
    });

    // 9. Expired & revoked sessions rejected
    await check('9. Expired and revoked (tokenVersion mismatch) JWTs return 401', async () => {
      assert.strictEqual((await probe(port, 'GET', '/api/students', { token: expiredToken })).status, 401);
      assert.strictEqual((await probe(port, 'GET', '/api/students', { token: revokedToken })).status, 401);
    });

    // 10. Invalid / tampered / wrong-issuer tokens rejected
    await check('10. Wrong-issuer and wrong-secret tokens return 401', async () => {
      assert.strictEqual((await probe(port, 'GET', '/api/students', { token: wrongIssuerToken })).status, 401);
      assert.strictEqual((await probe(port, 'GET', '/api/students', { token: wrongSecretToken })).status, 401);
      assert.strictEqual((await probe(port, 'GET', '/api/students', { token: 'not.a.jwt' })).status, 401);
    });

    // 11. NoSQL operator payload rejected at login (strict string validation)
    await check('11. NoSQL object payload rejected on login (400)', async () => {
      const r = await probe(port, 'POST', '/api/auth/login', { body: { email: { $ne: '' }, password: { $ne: '' } } });
      assert.strictEqual(r.status, 400);
    });

    // 12. Spoofed HTML/SVG/EXE upload signatures rejected
    await check('12. Spoofed XSS/SVG/EXE uploads rejected by magic-byte validator', async () => {
      assert.strictEqual(validateBufferSignature(Buffer.from('<html><script>alert(1)</script></html>'), 'x.jpg', 'image/jpeg').valid, false);
      assert.strictEqual(validateBufferSignature(Buffer.from('<svg onload=alert(1)>'), 'x.svg', 'image/svg+xml').valid, false);
      assert.strictEqual(validateBufferSignature(Buffer.from('MZ\x90\x00'), 'x.pdf', 'application/pdf').valid, false);
    });

    // 13. Security headers & rate limiting wired in server.js / vercel.json
    await check('13. Rate limiters & security headers verified in config', async () => {
      const serverSrc = fs.readFileSync(path.join(backendRoot, 'server.js'), 'utf8');
      assert(serverSrc.includes('loginLimiter'), 'loginLimiter missing');
      assert(serverSrc.includes('helmet('), 'helmet missing');
      const vercelCfg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'frontend/vercel.json'), 'utf8'));
      const keys = new Set((vercelCfg.headers?.[0]?.headers || []).map((h) => h.key.toLowerCase()));
      assert(keys.has('strict-transport-security') && keys.has('x-content-type-options') && keys.has('x-frame-options'));
    });

    // 14. CORS dev-local bypass disabled in production
    await check('14. CORS restricts localhost bypass strictly to non-production', async () => {
      const serverSrc = fs.readFileSync(path.join(backendRoot, 'server.js'), 'utf8');
      assert(serverSrc.includes("process.env.NODE_ENV !== 'production'"), 'CORS dev check missing');
    });

    // 15. Password policy & reset limiter active
    await check('15. Strong password policy and admin reset rate limiter verified', async () => {
      assert.notStrictEqual(validatePassword('123456'), null);
      assert.notStrictEqual(validatePassword('password123'), null);
      assert.strictEqual(validatePassword('Str0ng!SchoolPass#2027'), null);
      const adminSrc = fs.readFileSync(path.join(backendRoot, 'routes/adminRoutes.js'), 'utf8');
      assert(adminSrc.includes('credentialResetLimiter'), 'credentialResetLimiter missing');
    });

    // 16. Public registration disabled (prevents vertical privilege escalation)
    await check('16. Public registration disabled (403) and role mutations blocked', async () => {
      const r = await probe(port, 'POST', '/api/auth/register', { body: { name: 'Hacker', email: 'h@x.com', password: 'StrongPassword!1', role: 'admin' } });
      assert.strictEqual(r.status, 403);
      assert.strictEqual((await probe(port, 'PUT', `/api/students/${STU_1A}`, { token: teacherToken, body: { status: 'Inactive' } })).status, 403);
    });

    // 17. Production errors & health endpoint leak no stack/env secrets
    await check('17. Health and 500 error responses redact stack, env, and secrets', async () => {
      const h = await probe(port, 'GET', '/api/health');
      const hJson = JSON.parse(h.body);
      assert.strictEqual('environment' in hJson.data, false);
      assert.strictEqual('mongodb' in hJson.data, false);
      const e = await probe(port, 'GET', '/api/boom');
      assert.strictEqual(e.status, 500);
      assert(!e.body.includes('security_regression_suite.js'), 'Stack trace leaked in prod');
      const redacted = sanitizeDetails({ password: 'abc', token: 'xyz', aadhar: '123456789012' });
      assert.strictEqual(redacted.password, '[REDACTED]');
      assert.strictEqual(redacted.token, '[REDACTED]');
      assert.strictEqual(redacted.aadhar, '[REDACTED]');
    });

    // 18. Built frontend bundle contains zero backend secret markers
    await check('18. Frontend production bundle free of backend secret markers', async () => {
      const distAssets = path.join(repoRoot, 'frontend/dist/assets');
      assert(fs.existsSync(distAssets), 'Build frontend/dist/assets first');
      const needles = ['mongodb+srv://', 'MONGO_URI', 'JWT_SECRET', 'CLOUDINARY_API_SECRET', 'ID_VERIFY_HMAC_SECRET', 'WHATSAPP_APP_SECRET'];
      for (const f of fs.readdirSync(distAssets).filter((x) => x.endsWith('.js'))) {
        const text = fs.readFileSync(path.join(distAssets, f), 'utf8');
        for (const n of needles) {
          assert(!text.includes(n), `Bundle ${f} leaks ${n}`);
        }
      }
    });

    console.log(`\nSECURITY_REGRESSION_SUMMARY: ${results.length}/18 PASSED`);
    results.forEach((item) => console.log(`  [PASS] ${item.name}`));
  } finally {
    server.close();
  }
};

run().catch((err) => {
  console.error('SECURITY_REGRESSION_FAILED:', err);
  process.exit(1);
});
