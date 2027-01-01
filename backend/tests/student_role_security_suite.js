/**
 * Automated Security & Regression Test Suite — Student Role (Phase 02)
 *
 * Non-destructive suite verifying scenarios A–O against real Express routers
 * and in-memory Mongoose stubs (zero production database mutations).
 *
 * Usage: node backend/tests/student_role_security_suite.js
 */

const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');

const backendRoot = path.resolve(__dirname, '..');

process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'student_role_sec_test_ephemeral_secret_min_32_chars';

const User = require(path.join(backendRoot, 'models/User'));
const Student = require(path.join(backendRoot, 'models/Student'));
const Teacher = require(path.join(backendRoot, 'models/Teacher'));
const Class = require(path.join(backendRoot, 'models/Class'));
const Exam = require(path.join(backendRoot, 'models/Exam'));
const Counter = require(path.join(backendRoot, 'models/Counter'));
const SecurityAuditLog = require(path.join(backendRoot, 'models/SecurityAuditLog'));
const marksheetService = require(path.join(backendRoot, 'services/marksheetService'));
const generateToken = require(path.join(backendRoot, 'utils/generateToken'));
const { validatePassword, validateStudentPassword } = require(path.join(backendRoot, 'utils/passwordPolicy'));
const { sanitizeDetails } = require(path.join(backendRoot, 'utils/securityAudit'));
const errorHandler = require(path.join(backendRoot, 'middleware/errorHandler'));
const logger = require(path.join(backendRoot, 'utils/logger'));

// Silence offline audit DB buffering logs
const origErr = logger.error.bind(logger);
logger.error = (m, ...r) => (String(m).includes('SECURITY_AUDIT_WRITE_FAILED') ? undefined : origErr(m, ...r));
const origInfo = logger.info.bind(logger);
logger.info = (m, ...r) => (String(m).includes('[SECURITY_AUDIT]') ? undefined : origInfo(m, ...r));

// IDs
const ADMIN_UID = '600000000000000000000001';
const TEACHER_UID = '600000000000000000000002';
const CLASS_1A = '700000000000000000000001';
const CLASS_5A = '700000000000000000000005';
const STU_1_ID = '800000000000000000000001';
const STU_2_ID = '800000000000000000000002';
const STU_LEGACY_ID = '800000000000000000000003';
const STU_DISABLED_ID = '800000000000000000000004';
const EXAM_1A_PUB = '900000000000000000000001';
const EXAM_1A_DRAFT = '900000000000000000000002';
const EXAM_5A_PUB = '900000000000000000000005';

// In-memory stores
const usersStore = new Map();
const studentsStore = new Map();
let auditEvents = [];
let seqCounter = 50;

const resetStores = async () => {
  usersStore.clear();
  studentsStore.clear();
  auditEvents = [];

  const adminHash = await bcrypt.hash('AdminStrongPass!2027', 10);
  const teacherHash = await bcrypt.hash('TeacherStrongPass!2027', 10);

  usersStore.set(ADMIN_UID, {
    _id: ADMIN_UID,
    name: 'School Admin',
    email: 'admin@test.local',
    password: adminHash,
    role: 'admin',
    isActive: true,
    tokenVersion: 0,
    failedLoginAttempts: 0,
    lockUntil: null,
  });
  usersStore.set(TEACHER_UID, {
    _id: TEACHER_UID,
    name: 'School Teacher',
    email: 'teacher@test.local',
    password: teacherHash,
    role: 'teacher',
    isActive: true,
    tokenVersion: 0,
    failedLoginAttempts: 0,
    lockUntil: null,
  });

  studentsStore.set(STU_1_ID, {
    _id: STU_1_ID,
    studentId: 'STU-2026-0001',
    admissionNumber: 'ADM-0001',
    fullName: 'Aarav Kumar',
    class: CLASS_1A,
    className: 'Class 1-A',
    section: 'A',
    rollNumber: '1',
    session: '2026-2027',
    status: 'Active',
    aadhar: '123456789012',
    discountPercentage: 25,
    transportFee: 800,
    user: null,
    enrollmentHistory: [],
  });
  studentsStore.set(STU_2_ID, {
    _id: STU_2_ID,
    studentId: 'STU-2026-0002',
    admissionNumber: 'ADM-0002',
    fullName: 'Ananya Singh',
    class: CLASS_5A,
    className: 'Class 5-A',
    section: 'A',
    rollNumber: '2',
    session: '2026-2027',
    status: 'Active',
    aadhar: '999988887777',
    user: null,
    enrollmentHistory: [],
  });
  studentsStore.set(STU_LEGACY_ID, {
    _id: STU_LEGACY_ID,
    studentId: '',
    admissionNumber: 'ADM-LEG',
    fullName: 'Legacy Student',
    class: CLASS_1A,
    className: 'Class 1-A',
    section: 'A',
    rollNumber: '9',
    session: '2026-2027',
    status: 'Active',
    user: null,
    enrollmentHistory: [],
  });
  studentsStore.set(STU_DISABLED_ID, {
    _id: STU_DISABLED_ID,
    studentId: 'STU-2026-0004',
    admissionNumber: 'ADM-0004',
    fullName: 'Inactive Student',
    class: CLASS_1A,
    className: 'Class 1-A',
    section: 'A',
    rollNumber: '4',
    session: '2026-2027',
    status: 'Inactive',
    user: null,
    enrollmentHistory: [],
  });
};

const wrapUserDoc = (obj) => {
  if (!obj) return null;
  const copy = { ...obj };
  return {
    ...copy,
    comparePassword: (pw) => bcrypt.compare(pw, obj.password),
    toJSON() {
      const out = { ...this };
      delete out.password;
      delete out.failedLoginAttempts;
      delete out.lockUntil;
      delete out.tokenVersion;
      delete out.comparePassword;
      delete out.toJSON;
      delete out.toObject;
      delete out.save;
      return out;
    },
    toObject() {
      return this.toJSON();
    },
    async save() {
      const stored = usersStore.get(String(this._id)) || {};
      const next = { ...stored, ...this };
      delete next.comparePassword;
      delete next.toJSON;
      delete next.toObject;
      delete next.save;
      if (this.password && !/^\$2[aby]\$/.test(this.password)) {
        next.password = await bcrypt.hash(this.password, 10);
      }
      usersStore.set(String(this._id), next);
      return this;
    },
  };
};

const makeChain = (val) => ({
  select() { return this; },
  populate() { return this; },
  session() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean: async () => (val ? (Array.isArray(val) ? val.map((v) => ({ ...v })) : { ...val }) : null),
  then(resolve, reject) { return Promise.resolve(val).then(resolve, reject); },
});

const matchesFilter = (doc, filter = {}) => {
  if (!filter || Object.keys(filter).length === 0) return true;
  if (filter.$or) {
    if (!filter.$or.some((sub) => matchesFilter(doc, sub))) return false;
  }
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or') continue;
    if (v && typeof v === 'object' && !(v instanceof RegExp)) {
      if ('$exists' in v) {
        if (v.$exists === false && doc[k] !== undefined && doc[k] !== null) return false;
        if (v.$exists === true && (doc[k] === undefined || doc[k] === null)) return false;
      }
      if ('$in' in v && !v.$in.map(String).includes(String(doc[k]))) return false;
      continue;
    }
    if (v instanceof RegExp) {
      if (!v.test(String(doc[k] || ''))) return false;
    } else if (String(doc[k]) !== String(v)) {
      return false;
    }
  }
  return true;
};

// Stub Mongoose operations strictly in memory
const mongoose = require('mongoose');
mongoose.startSession = async () => ({
  withTransaction: async (fn) => {
    const err = new Error('Transaction numbers are only allowed on a replica set');
    err.code = 20;
    throw err;
  },
  endSession: async () => {},
});

SecurityAuditLog.create = async (entry) => {
  auditEvents.push(entry);
  return entry;
};

Counter.findOneAndUpdate = async () => {
  seqCounter += 1;
  return { name: 'studentId', seq: seqCounter };
};

let autoUserSeq = 10;
const originalUserSave = User.prototype.save;
User.prototype.save = async function () {
  if (!this._id) this._id = `6000000000000000000000${String(autoUserSeq++).padStart(2, '0')}`;
  // Enforce unique loginId / unique student constraints
  for (const existing of usersStore.values()) {
    if (String(existing._id) === String(this._id)) continue;
    if (this.loginId && existing.loginId === this.loginId) {
      const dup = new Error('E11000 duplicate loginId');
      dup.code = 11000;
      throw dup;
    }
    if (this.student && String(existing.student) === String(this.student)) {
      const dup = new Error('E11000 duplicate student');
      dup.code = 11000;
      throw dup;
    }
  }
  const hashed = this.password && !/^\$2[aby]\$/.test(this.password)
    ? await bcrypt.hash(this.password, 10)
    : this.password;
  const record = {
    _id: String(this._id),
    name: this.name,
    email: this.email,
    loginId: this.loginId ? String(this.loginId).trim().toUpperCase() : undefined,
    role: this.role,
    student: this.student ? String(this.student) : undefined,
    password: hashed,
    isActive: this.isActive !== false,
    tokenVersion: typeof this.tokenVersion === 'number' ? this.tokenVersion : 0,
    failedLoginAttempts: this.failedLoginAttempts || 0,
    lockUntil: this.lockUntil || null,
    passwordChangedAt: this.passwordChangedAt || null,
  };
  usersStore.set(record._id, record);
  return this;
};

User.findById = (id) => makeChain(wrapUserDoc(usersStore.get(String(id)) || null));
User.findOne = (filter = {}) => {
  for (const u of usersStore.values()) {
    if (matchesFilter(u, filter)) return makeChain(wrapUserDoc(u));
  }
  return makeChain(null);
};
User.findByIdAndUpdate = (id, update = {}, opts = {}) => {
  const existing = usersStore.get(String(id));
  if (!existing) return makeChain(null);
  const next = { ...existing };
  if (update.$set) Object.assign(next, update.$set);
  if (update.$inc) {
    for (const [k, v] of Object.entries(update.$inc)) next[k] = (next[k] || 0) + v;
  }
  for (const [k, v] of Object.entries(update)) {
    if (!k.startsWith('$')) next[k] = v;
  }
  usersStore.set(String(id), next);
  return makeChain(wrapUserDoc(opts.new !== false ? next : existing));
};
User.findOneAndUpdate = (filter, update, opts = {}) => {
  for (const u of usersStore.values()) {
    if (matchesFilter(u, filter)) return User.findByIdAndUpdate(u._id, update, opts);
  }
  return makeChain(null);
};
User.deleteOne = async (filter) => {
  if (filter?._id) usersStore.delete(String(filter._id));
};

Student.findById = (id) => makeChain(studentsStore.get(String(id)) || null);
Student.findOne = (filter = {}) => {
  for (const s of studentsStore.values()) {
    if (matchesFilter(s, filter)) return makeChain(s);
  }
  return makeChain(null);
};
Student.findOneAndUpdate = (filter, update = {}) => {
  for (const s of studentsStore.values()) {
    if (matchesFilter(s, filter)) {
      const next = { ...s };
      if (update.$set) Object.assign(next, update.$set);
      studentsStore.set(s._id, next);
      return makeChain(next);
    }
  }
  return makeChain(null);
};
Student.findByIdAndUpdate = (id, update = {}, opts = {}) => {
  const s = studentsStore.get(String(id));
  if (!s) return makeChain(null);
  const next = { ...s, ...update };
  studentsStore.set(s._id, next);
  return makeChain(opts.new !== false ? next : s);
};
Student.countDocuments = async () => studentsStore.size;
Student.find = () => makeChain(Array.from(studentsStore.values()));

Teacher.findOne = () => makeChain(null);
Class.findById = (id) => makeChain(String(id) === CLASS_1A ? { _id: CLASS_1A, name: 'Class 1-A' } : null);
Exam.findById = (id) => {
  if (String(id) === EXAM_1A_PUB) return makeChain({ _id: EXAM_1A_PUB, class: CLASS_1A, status: 'Published', scheduleStatus: 'Published', name: 'Annual' });
  if (String(id) === EXAM_1A_DRAFT) return makeChain({ _id: EXAM_1A_DRAFT, class: CLASS_1A, status: 'Draft', scheduleStatus: 'Draft', name: 'Draft Exam' });
  if (String(id) === EXAM_5A_PUB) return makeChain({ _id: EXAM_5A_PUB, class: CLASS_5A, status: 'Published', scheduleStatus: 'Published', name: 'Other Class Exam' });
  return makeChain(null);
};
Exam.find = () => makeChain([{ _id: EXAM_1A_PUB, class: CLASS_1A, status: 'Published', scheduleStatus: 'Published', name: 'Annual' }]);
marksheetService.getStudentResult = async (studentId, examId) => ({
  studentId,
  examId,
  percentage: 91.5,
  overallStatus: 'Pass',
});

// Mount REAL routers
const authRoutes = require(path.join(backendRoot, 'routes/authRoutes'));
const adminRoutes = require(path.join(backendRoot, 'routes/adminRoutes'));
const studentRoutes = require(path.join(backendRoot, 'routes/studentRoutes'));
const studentPortalRoutes = require(path.join(backendRoot, 'routes/studentPortalRoutes'));
const teacherRoutes = require(path.join(backendRoot, 'routes/teacherRoutes'));
const homeworkRoutes = require(path.join(backendRoot, 'routes/homeworkRoutes'));
const leaveRoutes = require(path.join(backendRoot, 'routes/leaveRoutes'));
const noteRoutes = require(path.join(backendRoot, 'routes/noteRoutes'));
const examRoutes = require(path.join(backendRoot, 'routes/examRoutes'));
const timetableRoutes = require(path.join(backendRoot, 'routes/timetableRoutes'));
const admissionRequestRoutes = require(path.join(backendRoot, 'routes/admissionRequestRoutes'));
const announcementRoutes = require(path.join(backendRoot, 'routes/announcementRoutes'));
const feeRoutes = require(path.join(backendRoot, 'routes/feeRoutes'));
const settingsRoutes = require(path.join(backendRoot, 'routes/settingsRoutes'));

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/student', studentPortalRoutes);
app.use('/api/teachers', teacherRoutes);
app.use('/api/homework', homeworkRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/admission-requests', admissionRequestRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

const req = (server, method, url, { token, body } = {}) =>
  new Promise((resolve, reject) => {
    const { port } = server.address();
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const r = http.request({ hostname: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: json, raw: data });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });

(async () => {
  await resetStores();
  const server = app.listen(0);
  const results = [];
  const pass = (code, label) => { results.push(`[PASS] ${code}: ${label}`); };

  try {
    const adminToken = generateToken(usersStore.get(ADMIN_UID));
    const teacherToken = generateToken(usersStore.get(TEACHER_UID));

    // D. Admin-only provisioning + public register blocked
    assert.strictEqual((await req(server, 'POST', '/api/auth/register', { body: { email: 'x@y.com', password: 'StrongPassword123!' } })).status, 403);
    assert.strictEqual((await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/provision`)).status, 401);
    assert.strictEqual((await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/provision`, { token: teacherToken })).status, 403);
    pass('D', 'Provisioning restricted to Admin only; public register blocked');

    // A + C. Provision existing Student.studentId directly as loginId + short CSPRNG password
    const prov1 = await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/provision`, { token: adminToken });
    assert.strictEqual(prov1.status, 201, JSON.stringify(prov1.body));
    assert.strictEqual(prov1.body.data.credentials.loginId, 'STU-2026-0001');
    assert.strictEqual(studentsStore.get(STU_1_ID).studentId, 'STU-2026-0001');
    assert.match(prov1.headers['cache-control'] || '', /no-store/);
    const initPw = prov1.body.data.credentials.initialPassword;
    assert.strictEqual(validateStudentPassword(initPw), null);
    assert.strictEqual(initPw.length, 6, `Expected 6-char student password, got ${initPw.length}`);
    assert.match(initPw, /[A-Z]/, 'Student password needs uppercase');
    assert.match(initPw, /[a-z]/, 'Student password needs lowercase');
    assert.match(initPw, /[0-9]/, 'Student password needs digit');
    assert.match(initPw, /[@#$%&*!]/, 'Student password needs 1 special char');
    // Admin/Teacher policy remains strictly 12+ chars
    assert.ok(validatePassword(initPw) !== null, 'Staff policy must still reject short passwords');
    assert.strictEqual(prov1.body.data.user.password, undefined);
    // Ensure audit log contains ZERO plaintext password
    const serializedAudit = JSON.stringify(auditEvents);
    assert.ok(!serializedAudit.includes(initPw), 'Plaintext password leaked in audit log!');
    pass('A', 'Existing Student.studentId reused 1:1 as immutable User.loginId');
    pass('C', 'Short CSPRNG password passes student policy, hashed at rest, never logged');

    // A (legacy student with missing studentId gets auto-generated STU-YYYY-XXXX as loginId)
    const provLegacy = await req(server, 'POST', `/api/admin/student-accounts/${STU_LEGACY_ID}/provision`, { token: adminToken });
    assert.strictEqual(provLegacy.status, 201);
    assert.match(provLegacy.body.data.credentials.loginId, /^STU-\d{4}-\d{4,}$/);

    // B. Concurrent provisioning for the same student (STU_2_ID) — exactly ONE succeeds
    const concurrent = await Promise.all([
      req(server, 'POST', `/api/admin/student-accounts/${STU_2_ID}/provision`, { token: adminToken }),
      req(server, 'POST', `/api/admin/student-accounts/${STU_2_ID}/provision`, { token: adminToken }),
      req(server, 'POST', `/api/admin/student-accounts/${STU_2_ID}/provision`, { token: adminToken }),
    ]);
    const okCount = concurrent.filter((r) => r.status === 201).length;
    const conflictCount = concurrent.filter((r) => r.status === 409).length;
    assert.strictEqual(okCount, 1);
    assert.strictEqual(conflictCount, 2);
    const linkedUsers = Array.from(usersStore.values()).filter((u) => String(u.student) === STU_2_ID);
    assert.strictEqual(linkedUsers.length, 1);
    pass('B', 'Concurrent provisioning creates exactly 1 account (duplicates -> 409)');

    // F. Student login success (trimmed + lowercase normalized) & failure (generic 401)
    const badLogin = await req(server, 'POST', '/api/auth/login', { body: { loginId: 'stu-2026-0001', password: 'wrongpassword' } });
    const unknownLogin = await req(server, 'POST', '/api/auth/login', { body: { loginId: 'STU-2026-9999', password: 'wrongpassword' } });
    assert.strictEqual(badLogin.status, 401);
    assert.strictEqual(unknownLogin.status, 401);
    assert.strictEqual(badLogin.body.message, unknownLogin.body.message);

    const goodLogin = await req(server, 'POST', '/api/auth/login', { body: { loginId: '  stu-2026-0001  ', password: initPw } });
    assert.strictEqual(goodLogin.status, 200, JSON.stringify(goodLogin.body));
    assert.strictEqual(goodLogin.body.data.user.role, 'student');
    assert.strictEqual(goodLogin.body.data.user.loginId, 'STU-2026-0001');
    const studentToken = goodLogin.body.data.token;
    pass('F', 'Student login normalized (trim + uppercase), generic 401 on failure');

    // H. Student access to own profile (Aadhaar masked, fees stripped)
    const myProfile = await req(server, 'GET', `/api/student/me/profile?studentId=${STU_2_ID}`, { token: studentToken });
    assert.strictEqual(myProfile.status, 200);
    assert.strictEqual(myProfile.body.data._id, STU_1_ID); // ignored spoofed ?studentId=
    assert.strictEqual(myProfile.body.data.aadhar, 'XXXX-XXXX-9012');
    assert.strictEqual(myProfile.body.data.discountPercentage, undefined);
    assert.strictEqual(myProfile.body.data.transportFee, undefined);
    pass('H', 'Own profile returned with masked Aadhaar & no fees; spoofed query ignored');

    // I. Student access to another student's profile rejected
    assert.strictEqual((await req(server, 'GET', `/api/students/${STU_2_ID}`, { token: studentToken })).status, 403);
    assert.strictEqual((await req(server, 'GET', `/api/students/${STU_2_ID}/profile`, { token: studentToken })).status, 403);
    pass('I', 'Cross-student profile access rejected (403)');

    // J. Own published result allowed; unpublished draft rejected
    const ownPub = await req(server, 'GET', `/api/student/me/results/${EXAM_1A_PUB}`, { token: studentToken });
    assert.strictEqual(ownPub.status, 200);
    assert.strictEqual(ownPub.body.data.studentId, STU_1_ID);
    assert.strictEqual((await req(server, 'GET', `/api/student/me/results/${EXAM_1A_DRAFT}`, { token: studentToken })).status, 403);
    pass('J', 'Own published result accessible; unpublished draft blocked (403)');

    // K. Other class / student result & admit card rejected
    assert.strictEqual((await req(server, 'GET', `/api/student/me/results/${EXAM_5A_PUB}`, { token: studentToken })).status, 403);
    assert.strictEqual((await req(server, 'GET', `/api/student/me/exams/${EXAM_5A_PUB}/admit-card/pdf`, { token: studentToken })).status, 403);
    assert.strictEqual((await req(server, 'GET', `/api/exams/results/student/${STU_2_ID}/exam/${EXAM_5A_PUB}`, { token: studentToken })).status, 403);
    pass('K', 'Cross-student/class results & admit cards rejected (403)');

    // L. Student access to Admin APIs rejected
    for (const [m, u] of [
      ['GET', '/api/admin/stats'],
      ['GET', '/api/admin/student-accounts'],
      ['GET', '/api/fees/reports'],
      ['GET', '/api/students'],
      ['GET', '/api/admission-requests'],
      ['POST', `/api/admin/student-accounts/${STU_2_ID}/provision`],
    ]) {
      assert.strictEqual((await req(server, m, u, { token: studentToken })).status, 403, `Expected 403 for ${m} ${u}`);
    }
    pass('L', 'Student blocked from all Admin & Admission & Fee APIs (403)');

    // M. Student access to Teacher APIs rejected
    for (const [m, u] of [
      ['GET', '/api/teachers/me'],
      ['GET', '/api/homework/dashboard-summary'],
      ['GET', '/api/homework/teacher/assigned-options'],
      ['POST', '/api/leaves'],
      ['GET', '/api/leaves/my'],
      ['GET', '/api/notes/teacher/chapters'],
      ['GET', '/api/exams'],
      ['GET', '/api/exams/options'],
      ['GET', '/api/exams/correction-requests'],
      ['GET', `/api/timetable/class/${CLASS_1A}`],
      ['GET', '/api/timetable/teacher/assigned-classes'],
      ['GET', '/api/announcements/latest'],
      ['GET', '/api/settings/fee-due-date'],
    ]) {
      assert.strictEqual((await req(server, m, u, { token: studentToken })).status, 403, `Expected 403 for ${m} ${u}`);
    }
    pass('M', 'Student blocked from all Teacher/Staff APIs including formerly fail-open routes (403)');

    // E + N. Admin-only password reset & immediate token revocation
    assert.strictEqual((await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/reset-password`, { token: teacherToken })).status, 403);
    assert.strictEqual((await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/reset-password`, { token: studentToken })).status, 403);
    const resetRes = await req(server, 'POST', `/api/admin/student-accounts/${STU_1_ID}/reset-password`, { token: adminToken });
    assert.strictEqual(resetRes.status, 200);
    assert.ok(resetRes.body.data.credentials.newPassword);
    assert.ok(resetRes.body.data.credentials.newPassword !== initPw);
    assert.match(resetRes.headers['cache-control'] || '', /no-store/);
    // Old token immediately revoked!
    assert.strictEqual((await req(server, 'GET', '/api/student/me/profile', { token: studentToken })).status, 401);
    pass('E', 'Password reset restricted to Admin only');
    pass('N', 'Old student JWT immediately revoked (401) after Admin password reset');

    // G. Disabled student account login rejection
    const disRes = await req(server, 'PATCH', `/api/admin/student-accounts/${STU_1_ID}/status`, { token: adminToken, body: { isActive: false } });
    assert.strictEqual(disRes.status, 200);
    const disLogin = await req(server, 'POST', '/api/auth/login', { body: { loginId: 'STU-2026-0001', password: resetRes.body.data.credentials.newPassword } });
    assert.strictEqual(disLogin.status, 403);
    // Inactive student cannot be provisioned
    assert.strictEqual((await req(server, 'POST', `/api/admin/student-accounts/${STU_DISABLED_ID}/provision`, { token: adminToken })).status, 409);
    pass('G', 'Disabled account rejected on login (403) & Inactive student cannot be provisioned (409)');

    // O. Admin & Teacher email login untouched + student update mass assignment blocked
    const admLogin = await req(server, 'POST', '/api/auth/login', { body: { email: 'admin@test.local', password: 'AdminStrongPass!2027' } });
    const tchLogin = await req(server, 'POST', '/api/auth/login', { body: { email: 'teacher@test.local', password: 'TeacherStrongPass!2027' } });
    assert.strictEqual(admLogin.status, 200);
    assert.strictEqual(tchLogin.status, 200);
    const massAssign = await req(server, 'PUT', `/api/students/${STU_1_ID}`, {
      token: adminToken,
      body: { fullName: 'Aarav Kumar', studentId: 'STU-HACK-9999', user: ADMIN_UID, qrCode: '/evil.png' },
    });
    assert.strictEqual(massAssign.status, 200);
    assert.strictEqual(studentsStore.get(STU_1_ID).studentId, 'STU-2026-0001');
    assert.notStrictEqual(String(studentsStore.get(STU_1_ID).user), ADMIN_UID);
    assert.notStrictEqual(studentsStore.get(STU_1_ID).qrCode, '/evil.png');
    assert.strictEqual(sanitizeDetails({ initialPassword: 'x', newPassword: 'y' }).initialPassword, '[REDACTED]');
    pass('O', 'Admin/Teacher login intact & updateStudent strips immutable/link fields');

    console.log(results.join('\n'));
    console.log(`\nSTUDENT_ROLE_SECURITY_SUITE_PASSED: ${results.length}/15`);
  } finally {
    User.prototype.save = originalUserSave;
    server.close();
  }
})().catch((err) => {
  console.error('SUITE_FAILED:', err);
  process.exit(1);
});
