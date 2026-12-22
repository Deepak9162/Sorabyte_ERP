const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const DB_NAME = 'lbs_phase05_12_financial_e2e_test';
const APPROVAL_ID = 'LBS-PHASE05.12-LOCAL-E2E-APPROVAL-2026-12-21';
const PORT = Number(process.env.PHASE_05_12_API_PORT || 5012);
const URI = process.env.PHASE_05_12_MONGO_URI || '';
const JWT_SECRET = process.env.PHASE_05_12_JWT_SECRET || '';

function assertSafeTarget() {
  let parsed;
  try { parsed = new URL(URI); } catch { throw new Error('PHASE_05_12_MONGO_URI is required'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) throw new Error('Unsupported MongoDB protocol');
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '::1') {
    throw new Error('Browser E2E server only permits loopback MongoDB');
  }
  if (parsed.pathname.replace(/^\//, '') !== DB_NAME) throw new Error('Phase 05.12 exact test database name mismatch');
  if (parsed.port !== '27035') throw new Error('Phase 05.12 MongoDB must use the dedicated test port 27035');
  if (process.env.PHASE_05_12_APPROVAL_ID !== APPROVAL_ID) throw new Error('Explicit Phase 05.12 local test approval ID is required');
  if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('A dedicated test-only JWT secret is required');
  for (const flag of ['FEE_V2_FINANCIAL_WRITES_ENABLED', 'FEE_V2_PAYMENTS_ENABLED', 'FEE_V2_RELIEF_WRITES_ENABLED']) {
    if (process.env[flag] === 'true') throw new Error('Ambient financial flags must not be enabled; test gate owns isolated process activation');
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
    require('../models/FeeTransaction'), require('../models/PaymentAllocation'), require('../models/Counter'),
    require('../models/PaymentReversal'), require('../models/BillingAuthorityEvent'),
    require('../models/FeeAuditLog'), require('../models/FeeWaiver'), require('../models/FeeSettlement'), require('../models/FeeLedger'),
  ];
  await Promise.all(modelsToIndex.map((model) => model.createIndexes()));

  // Activate only this isolated server process after database, topology and approval checks.
  process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = 'true';
  process.env.FEE_V2_PAYMENTS_ENABLED = 'true';
  process.env.FEE_V2_RELIEF_WRITES_ENABLED = 'true';

  const email = process.env.PHASE_05_12_TEST_ADMIN_EMAIL;
  const password = process.env.PHASE_05_12_TEST_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) throw new Error('Dedicated test admin credentials are required');
  let admin = await User.findOne({ email });
  if (!admin) admin = await User.create({ name: 'Phase 05.12 Test Admin', email, password, role: 'admin', isActive: true });
  else { admin.password = password; await admin.save(); }

  let teacher = await User.findOne({ email: 'phase05.12.teacher@example.test' });
  if (!teacher) teacher = await User.create({ name: 'Phase 05.12 Test Teacher', email: 'phase05.12.teacher@example.test', password: password, role: 'teacher', isActive: true });

  const classId = new mongoose.Types.ObjectId();
  const teacherId = teacher._id;
  const studentId = new mongoose.Types.ObjectId();
  let testClass = await Class.findOne({ name: 'E2E-CLASS-0512' });
  if (!testClass) {
    testClass = await Class.create({ _id: classId, name: 'E2E-CLASS-0512', section: 'A', teacher: teacherId, tuitionFee: 0, isActive: true, students: [studentId] });
  }
  const actualStudentId = testStudentId(testClass, studentId);
  const studentDoc = {
    _id: actualStudentId,
    fullName: 'Phase 05.12 Demo Student आरव कुमार',
    admissionNumber: 'E2E-0512-001',
    studentId: 'E2E-STU-0512',
    rollNumber: '0512',
    transportMode: 'School Bus',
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
    transportMode: 'School Bus',
    transportFee: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await Student.collection.updateOne({ _id: actualStudentId }, { $set: studentDoc }, { upsert: true });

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

  // Test-only control: enable collection only for a synthetic session in this exact isolated DB.
  app.post('/__e2e__/seed-failed/:sessionId', protect, isAdmin, async (req, res) => {
    const AcademicSession = require('../models/AcademicSession');
    const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
    const FeeTransaction = require('../models/FeeTransaction');
    const session = await AcademicSession.findById(req.params.sessionId);
    const identity = await FinancialLedgerIdentity.findOne({ _id: req.body.identityId, instituteKey: 'default', academicSession: req.params.sessionId, ledgerVersion: 'V2_PAISE' });
    if (!session || !String(session.sessionName).startsWith('E2E-0512-') || !identity) return res.status(404).json({ success: false, message: 'Synthetic V2 identity not found' });
    const reference = 'SCH-FAIL-0512-' + require('crypto').randomUUID();
    const transaction = await FeeTransaction.create({ student: fixture.studentId, amount: 0, amountPaise: 5000, amountUnit: 'PAISE', financialSchemaVersion: 2, academicSession: session._id, ledgerIdentity: identity._id, idempotencyKey: 'failed:' + reference, requestFingerprint: 'synthetic-failed-payment', type: 'V2_FEE_COLLECTION', status: 'Failed', paymentDate: new Date(), dueDate: new Date(), transactionId: 'V2-' + reference, receiptNumber: reference, month: 'Dec', academicYear: session.sessionName, paymentMode: 'ONLINE' });
    return res.status(201).json({ success: true, data: { transactionId: transaction._id, reference } });
  });

  app.get('/__e2e__/audit/:sessionId', protect, isAdmin, async (req, res) => {
    const AcademicSession = require('../models/AcademicSession');
    const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
    const FeeTransaction = require('../models/FeeTransaction');
    const PaymentReversal = require('../models/PaymentReversal');
    const PaymentAllocation = require('../models/PaymentAllocation');
    const FeeLedgerV2 = require('../models/FeeLedgerV2');
    const session = await AcademicSession.findById(req.params.sessionId).lean();
    if (!session || !String(session.sessionName).startsWith('E2E-0512-')) return res.status(404).json({ success: false, message: 'Synthetic test session not found' });
    const identities = await FinancialLedgerIdentity.find({ instituteKey: 'default', academicSession: session._id, ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2' }).select('_id').lean();
    const identityIds = identities.map(row => row._id);
    const transactions = await FeeTransaction.find({ ledgerIdentity: { $in: identityIds }, financialSchemaVersion: 2, amountUnit: 'PAISE' }).select('_id amountPaise status type').lean();
    const paid = transactions.filter(row => row.status === 'Paid');
    const pending = transactions.filter(row => row.status === 'Pending');
    const failed = transactions.filter(row => row.status === 'Failed' && row.type !== 'V2_PAYMENT_REVERSAL');
    const reversals = await PaymentReversal.find({ ledgerVersion: 'V2_PAISE', ledgerIdentity: { $in: identityIds }, status: 'PROCESSED' }).select('amountPaise').lean();
    const allocations = await PaymentAllocation.find({ paymentTransaction: { $in: paid.map(row => row._id) }, ledgerVersion: 'V2_PAISE', status: 'ALLOCATED', reversalOf: null }).select('_id allocatedAmountPaise').lean();
    const reversedAllocations = await PaymentAllocation.find({ reversalOf: { $in: allocations.map(row => row._id) }, ledgerVersion: 'V2_PAISE', status: 'REVERSED' }).select('allocatedAmountPaise').lean();
    const ledgers = await FeeLedgerV2.find({ ledgerIdentity: { $in: identityIds } }).select('outstandingPaise').lean();
    const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
    return res.json({ success: true, data: { grossPaidPaise: sum(paid, 'amountPaise'), pendingCount: pending.length, failedCount: failed.length, reversedPaise: sum(reversals, 'amountPaise'), allocatedPaise: sum(allocations, 'allocatedAmountPaise'), reversedAllocationPaise: sum(reversedAllocations, 'allocatedAmountPaise'), outstandingPaise: sum(ledgers, 'outstandingPaise'), paidCount: paid.length } });
  });
  app.get('/__e2e__/fault/500', protect, isAdmin, (req, res) => res.status(500).json({ success: false, message: 'Internal test API error' }));
  app.get('/__e2e__/fault/timeout', protect, isAdmin, (req, res) => setTimeout(() => res.json({ success: true }), 1500));
  app.post('/__e2e__/cross-institute/:sessionId', protect, isAdmin, async (req, res) => {
    const AcademicSession = require('../models/AcademicSession');
    const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
    const FeeTransaction = require('../models/FeeTransaction');
    const session = await AcademicSession.findById(req.params.sessionId);
    if (!session || !String(session.sessionName).startsWith('E2E-0512-')) return res.status(404).json({ success: false, message: 'Synthetic test session not found' });
    const reference = 'SCH-XINST-0512-' + require('crypto').randomUUID();
    const identity = await FinancialLedgerIdentity.create({ instituteKey: 'other-test-institute', student: fixture.studentId, academicSession: session._id, ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: new mongoose.Types.ObjectId(), identityKey: 'xinst:' + reference, lifecycleStatus: 'ACTIVE', billingAuthority: 'PRIMARY', billingEffectiveFrom: new Date(), createdBy: admin._id, approvedBy: admin._id, approvedAt: new Date() });
    await FeeTransaction.create({ student: fixture.studentId, amount: 0, amountPaise: 1000, amountUnit: 'PAISE', financialSchemaVersion: 2, academicSession: session._id, ledgerIdentity: identity._id, idempotencyKey: 'xinst:' + reference, requestFingerprint: 'synthetic-cross-institute', type: 'V2_FEE_COLLECTION', status: 'Paid', paymentDate: new Date(), dueDate: new Date(), transactionId: 'V2-' + reference, receiptNumber: reference, month: 'Dec', academicYear: session.sessionName, paymentMode: 'CASH' });
    return res.status(201).json({ success: true, data: { reference } });
  });

  app.patch('/__e2e__/sessions/:sessionId/enable-collection', protect, isAdmin, async (req, res) => {
    const AcademicSession = require('../models/AcademicSession');
    const session = await AcademicSession.findById(req.params.sessionId);
    if (!session || !String(session.sessionName).startsWith('E2E-0512-')) return res.status(404).json({ success: false, message: 'Synthetic test session not found' });
    session.feeCollectionEnabled = true;
    await session.save();
    return res.json({ success: true, data: { _id: session._id, feeCollectionEnabled: true } });
  });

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
      student: { id: fixture.studentId, _id: fixture.studentId, fullName: fixture.studentName, rollNumber: fixture.rollNumber, admissionNumber: 'E2E-0512-001', studentId: 'E2E-STU-0512', fatherName: 'E2E Parent', class: { name: fixture.className }, className: fixture.className, section: 'A', transportMode: 'Private' },
      feeSummary: { totalFee: 0, paidFee: 0, dueFee: 0, upcomingFee: 0 },
      ledger: { financialSchemaVersion: 2, monthlyBreakdown: [] },
      transactions: [],
    } });
  });

  app.use((req, res) => res.status(404).json({ success: false, message: 'Test API route not found' }));
  app.use((error, req, res, next) => {
    process.stderr.write('[Phase05.12 isolated API error] ' + String(error?.name || 'Error') + ': ' + String(error?.message || 'Unknown error') + '\\n');
    const status = Number(error.statusCode) || 500;
    res.status(status).json({ success: false, message: status >= 500 ? 'Internal test API error' : error.message });
  });

  const server = app.listen(PORT, '127.0.0.1', () => {
    process.stdout.write('PHASE_05_12_TEST_SERVER_READY ' + JSON.stringify({ port: PORT, db: mongoose.connection.name, replicaSet: hello.setName, fixture }) + '\\n');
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
  process.stderr.write('PHASE_05_12_TEST_SERVER_BLOCKED ' + error.message + '\\n');
  process.exit(1);
});
