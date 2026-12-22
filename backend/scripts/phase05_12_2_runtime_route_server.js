const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const DB_NAME = 'lbs_phase05_12_2_route_test';
const PORT = Number(process.env.PHASE_05_12_2_API_PORT || 5002);
const URI = process.env.PHASE_05_12_2_MONGO_URI || '';
const JWT_SECRET = process.env.JWT_SECRET || '';

function assertSafeTarget() {
  let parsed;
  try { parsed = new URL(URI); } catch { throw new Error('PHASE_05_12_2_MONGO_URI is required'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) throw new Error('Unsupported MongoDB protocol');
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '::1') {
    throw new Error('Browser E2E server only permits loopback MongoDB');
  }
  if (parsed.pathname.replace(/^\//, '') !== DB_NAME) throw new Error('Phase 05.12.2 exact test database name mismatch');
  if (parsed.port !== '27037') throw new Error('Phase 05.12.2 MongoDB must use dedicated port 27037');
  if (process.env.PHASE_05_12_2_APPROVAL_ID !== 'LBS-PHASE05.12.2-LOCAL-ROUTE-VERIFY') throw new Error('Explicit Phase 05.12.2 approval ID required');
  if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('A dedicated test-only JWT_SECRET is required');
  for (const flag of ['FEE_V2_FINANCIAL_WRITES_ENABLED', 'FEE_V2_PAYMENTS_ENABLED', 'FEE_V2_RELIEF_WRITES_ENABLED']) {
    if (process.env[flag] === 'true') throw new Error('Financial feature flags must remain unset/disabled during Phase 05.12.2');
  }
}

async function main() {
  assertSafeTarget();
  await mongoose.connect(URI, { autoIndex: false, serverSelectionTimeoutMS: 8000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName || !hello.isWritablePrimary) throw new Error('Dedicated browser E2E MongoDB must be a replica-set primary');

  const User = require('../models/User');
  const Class = require('../models/Class');
  const Student = require('../models/Student');
  const modelsToIndex = [
    require('../models/AcademicSession'), require('../models/FeeHead'), require('../models/FeeStructure'),
    require('../models/StudentFeeAssignment'), require('../models/TransportFeeAssignment'),
    require('../models/FinancialLedgerIdentity'), require('../models/FeeLedgerV2'),
    require('../models/FeeTransaction'), require('../models/PaymentAllocation'),
    require('../models/PaymentReversal'), require('../models/BillingAuthorityEvent'),
    require('../models/FeeAuditLog'), require('../models/FeeWaiver'), require('../models/FeeSettlement'),
  ];
  await Promise.all(modelsToIndex.map((model) => model.createIndexes()));

  const email = process.env.PHASE_05_12_2_TEST_ADMIN_EMAIL;
  const password = process.env.PHASE_05_12_2_TEST_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) throw new Error('Dedicated test admin credentials are required');
  let admin = await User.findOne({ email });
  if (!admin) admin = await User.create({ name: 'Phase 05.12.2 Test Admin', email, password, role: 'admin', isActive: true });

  let teacher = await User.findOne({ email: 'phase05.11.teacher@example.test' });
  if (!teacher) teacher = await User.create({ name: 'Phase 05.12.2 Test Teacher', email: 'phase05.11.teacher@example.test', password: password, role: 'teacher', isActive: true });

  const classId = new mongoose.Types.ObjectId();
  const teacherId = teacher._id;
  const studentId = new mongoose.Types.ObjectId();
  let testClass = await Class.findOne({ name: 'E2E-CLASS-05122' });
  if (!testClass) {
    testClass = await Class.create({ _id: classId, name: 'E2E-CLASS-05122', section: 'A', teacher: teacherId, tuitionFee: 0, isActive: true, students: [studentId] });
  }
  const actualStudentId = testStudentId(testClass, studentId);
  const studentDoc = {
    _id: actualStudentId,
    fullName: 'Phase 05.12.2 Demo Student',
    admissionNumber: 'E2E-05122-001',
    studentId: 'E2E-STU-05122',
    rollNumber: '05122',
    gender: 'Other',
    dob: new Date('2015-01-01T00:00:00.000Z'),
    className: testClass.name,
    class: testClass._id,
    section: 'A',
    admissionDate: new Date('2026-04-01T00:00:00.000Z'),
    session: '2026-2027',
    fatherName: 'E2E Parent',
    motherName: 'E2E Parent',
    emergencyContact: '0000000000',
    status: 'Active',
    transportMode: 'Private',
    transportFee: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await Student.collection.updateOne({ _id: actualStudentId }, { $setOnInsert: studentDoc }, { upsert: true });

  const generateToken = require('../utils/generateToken');
  const jwt = require('jsonwebtoken');
  const fixture = {
    adminEmail: email,
    teacherId: String(teacher._id),
    teacherToken: generateToken(teacher),
    expiredAdminToken: jwt.sign({ id: admin._id, role: 'admin' }, JWT_SECRET, { expiresIn: -1 }),
    classId: String(testClass._id),
    className: testClass.name,
    studentId: String(actualStudentId),
    studentName: studentDoc.fullName,
    rollNumber: studentDoc.rollNumber,
  };

  const { protect, isAdmin } = require('../middleware/auth');
  const app = express();
  app.use(cors({ origin: ['http://127.0.0.1:5175', 'http://localhost:5175'], credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.get('/__e2e__/health', (req, res) => res.json({ ok: true, db: mongoose.connection.name, topology: hello.setName }));
  app.get('/__e2e__/fixture', (req, res) => res.json(fixture));
  app.use('/api/auth', require('../routes/authRoutes'));
  app.use('/api/finance-setup', require('../routes/financeSetupRoutes'));
  app.use('/api/finance/billing-authority', require('../routes/billingAuthorityRoutes'));
  app.use('/api/fees/v2', require('../routes/feePaymentV2Routes'));
  app.use('/api/fees/v2/relief', require('../routes/feeReliefV2Routes'));

  // Narrow, test-only adapters for the legacy student picker used to open the V2 workspace.
  app.get('/api/admin/classes', protect, isAdmin, (req, res) => res.json({ success: true, data: [{ _id: fixture.classId, name: fixture.className, section: 'A', students: [fixture.studentId], tuitionFee: 0 }] }));
  app.get('/api/admin/classes/:classId/students', protect, isAdmin, async (req, res) => {
    if (req.params.classId !== fixture.classId) return res.status(404).json({ success: false, message: 'Class not found' });
    const student = await Student.findById(fixture.studentId).lean();
    return res.json({ success: true, data: [student] });
  });
  app.get('/api/admin/classes/:classId/summary', protect, isAdmin, (req, res) => res.json({ success: true, data: { totalStudents: 1, totalFeesCollected: 0, pendingFees: 0 } }));
  app.get('/api/admin/stats', protect, isAdmin, (req, res) => res.json({ success: true, data: { totalFeesCollected: 0, totalStudents: 1 } }));
  app.get('/api/settings/fee-due-date', protect, isAdmin, (req, res) => res.json({ success: true, data: 10 }));
  app.get('/api/notifications/unread-count', protect, isAdmin, (req, res) => res.json({ success: true, data: { unreadCount: 0 } }));
  app.get('/api/notifications', protect, isAdmin, (req, res) => res.json({ success: true, data: { notifications: [] } }));
  app.get('/api/fees/pending-students', protect, isAdmin, (req, res) => res.json({ success: true, data: [] }));
  app.get('/api/fees/monthly-summary', protect, isAdmin, (req, res) => res.json({ success: true, data: { monthlyData: [] } }));
  app.get('/api/students', protect, isAdmin, (req, res) => res.json({ success: true, data: { students: [studentDoc] } }));
  app.get('/api/fees/:classId/:rollNumber', protect, isAdmin, (req, res) => {
    if (req.params.classId !== fixture.classId || req.params.rollNumber !== fixture.rollNumber) return res.status(404).json({ success: false, message: 'Student not found in this class' });
    return res.json({ success: true, data: {
      student: { id: fixture.studentId, _id: fixture.studentId, fullName: fixture.studentName, rollNumber: fixture.rollNumber, admissionNumber: 'E2E-05122-001', studentId: 'E2E-STU-05122', fatherName: 'E2E Parent', class: { name: fixture.className }, className: fixture.className, section: 'A', transportMode: 'Private' },
      feeSummary: { totalFee: 0, paidFee: 0, dueFee: 0, upcomingFee: 0 },
      ledger: { financialSchemaVersion: 2, monthlyBreakdown: [] },
      transactions: [],
    } });
  });

  app.use((req, res) => res.status(404).json({ success: false, message: 'Test API route not found' }));
  app.use((error, req, res, next) => {
    const status = Number(error.statusCode) || 500;
    res.status(status).json({ success: false, message: status >= 500 ? 'Internal test API error' : error.message });
  });

  const server = app.listen(PORT, '127.0.0.1', () => {
    process.stdout.write('PHASE_05_11_TEST_SERVER_READY ' + JSON.stringify({ port: PORT, db: mongoose.connection.name, replicaSet: hello.setName, fixture }) + '\\n');
  });
  const shutdown = async () => {
    server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function testStudentId(testClass, fallback) {
  return (testClass.students && testClass.students[0]) ? testClass.students[0] : fallback;
}

main().catch((error) => {
  process.stderr.write('PHASE_05_11_TEST_SERVER_BLOCKED ' + error.message + '\\n');
  process.exit(1);
});
