const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const DB_NAME = 'lbs_phase05_13_fee_collection_test';
const PORT = Number(process.env.PHASE_05_13_API_PORT || 5003);
const MONGO_PORT = String(process.env.PHASE_05_13_MONGO_PORT || '27038');
const URI = process.env.PHASE_05_13_MONGO_URI || '';
const JWT_SECRET = process.env.JWT_SECRET || '';

function assertSafeTarget() {
  let parsed;
  try { parsed = new URL(URI); } catch { throw new Error('PHASE_05_13_MONGO_URI is required'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) throw new Error('Unsupported MongoDB protocol');
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '::1') {
    throw new Error('Browser E2E server only permits loopback MongoDB');
  }
  if (parsed.pathname.replace(/^\//, '') !== DB_NAME) throw new Error('Phase 05.13 exact test database name mismatch');
  if (parsed.port !== MONGO_PORT) throw new Error('Phase 05.13 MongoDB port does not match the explicitly approved isolated test port');
  const writeMode = process.env.PHASE_05_13_ALLOW_ISOLATED_WRITES === 'true';
  const expectedApproval = writeMode
    ? 'LBS-PHASE05.13-ISOLATED-WRITE-APPROVAL'
    : 'LBS-PHASE05.13-ISOLATED-FEE-COLLECTION';
  if (process.env.PHASE_05_13_APPROVAL_ID !== expectedApproval) throw new Error('Explicit approval for this exact isolated Phase 05.13 test mode is required');
  if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('A dedicated test-only JWT_SECRET is required');
  const flags = ['FEE_V2_FINANCIAL_WRITES_ENABLED', 'FEE_V2_PAYMENTS_ENABLED', 'FEE_V2_RELIEF_WRITES_ENABLED'];
  if (writeMode && flags.some((flag) => process.env[flag] !== 'true')) throw new Error('Isolated write mode requires all three explicit process-local V2 test flags');
  if (!writeMode && flags.some((flag) => process.env[flag] === 'true')) throw new Error('Financial flags are forbidden in the read-only browser test mode');
  return writeMode;
}

async function main() {
  const writeMode = assertSafeTarget();
  await mongoose.connect(URI, { autoIndex: false, serverSelectionTimeoutMS: 8000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName || !hello.isWritablePrimary) throw new Error('Dedicated browser E2E MongoDB must be a replica-set primary');

  const User = require('../models/User');
  const Class = require('../models/Class');
  const Student = require('../models/Student');
  const AcademicSession = require('../models/AcademicSession');
  const FeeHead = require('../models/FeeHead');
  const TransportFeeAssignment = require('../models/TransportFeeAssignment');
  const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
  const FeeLedgerV2 = require('../models/FeeLedgerV2');
  const FeeTransaction = require('../models/FeeTransaction');
  const PaymentAllocation = require('../models/PaymentAllocation');
  const modelsToIndex = [
    require('../models/AcademicSession'), require('../models/FeeHead'), require('../models/FeeStructure'),
    require('../models/StudentFeeAssignment'), require('../models/TransportFeeAssignment'),
    require('../models/FinancialLedgerIdentity'), require('../models/FeeLedgerV2'),
    require('../models/FeeTransaction'), require('../models/PaymentAllocation'),
    require('../models/PaymentReversal'), require('../models/BillingAuthorityEvent'),
    require('../models/FeeAuditLog'), require('../models/FeeWaiver'), require('../models/FeeSettlement'),
  ];
  await Promise.all(modelsToIndex.map((model) => model.createIndexes()));

  const email = process.env.PHASE_05_13_TEST_ADMIN_EMAIL;
  const password = process.env.PHASE_05_13_TEST_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) throw new Error('Dedicated test admin credentials are required');
  let admin = await User.findOne({ email });
  if (!admin) admin = await User.create({ name: 'Phase 05.13 Test Admin', email, password, role: 'admin', isActive: true });

  let teacher = await User.findOne({ email: 'phase05.11.teacher@example.test' });
  if (!teacher) teacher = await User.create({ name: 'Phase 05.13 Test Teacher', email: 'phase05.11.teacher@example.test', password: password, role: 'teacher', isActive: true });

  const classId = new mongoose.Types.ObjectId();
  const teacherId = teacher._id;
  const studentId = new mongoose.Types.ObjectId();
  let testClass = await Class.findOne({ name: 'E2E-CLASS-0513' });
  if (!testClass) {
    testClass = await Class.create({ _id: classId, name: 'E2E-CLASS-0513', section: 'A', teacher: teacherId, tuitionFee: 0, isActive: true, students: [studentId] });
  }
  const actualStudentId = testStudentId(testClass, studentId);
  const studentDoc = {
    _id: actualStudentId,
    fullName: 'Phase 05.13 Demo Student',
    admissionNumber: 'E2E-0513-001',
    studentId: 'E2E-STU-0513',
    rollNumber: '0513',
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
  await Student.collection.updateOne({ _id: actualStudentId }, { $setOnInsert: studentDoc }, { upsert: true });
  const academicSession = await AcademicSession.create({
    sessionName: '2026-2027', startDate: new Date('2026-04-01T00:00:00.000Z'), endDate: new Date('2027-03-31T23:59:59.999Z'),
    isActive: true, status: 'ACTIVE', feeCollectionEnabled: writeMode,
  });
  const nextAcademicSession = await AcademicSession.create({
    sessionName: '2027-2028', startDate: new Date('2027-04-01T00:00:00.000Z'), endDate: new Date('2028-03-31T23:59:59.999Z'),
    isActive: false, status: 'PLANNED', feeCollectionEnabled: false,
  });
  const feeHead = await FeeHead.create({ name: 'E2E Tuition Fee', code: 'E2E-TUITION-0513', category: 'TUITION', frequency: 'RECURRING' });
  const customFeeHead = await FeeHead.create({ name: 'E2E Custom Fee', code: 'E2E-CUSTOM-0513', category: 'CUSTOM', frequency: 'ONE_TIME', isMandatory: false });
  const transportFeeHead = await FeeHead.create({ name: 'E2E Transport Fee', code: 'E2E-TRANSPORT-0513', category: 'TRANSPORT', frequency: 'RECURRING' });
  const transportAssignment = await TransportFeeAssignment.create({
    instituteKey: 'default', student: actualStudentId, academicSession: academicSession._id, class: testClass._id,
    feeHead: transportFeeHead._id, isEnabled: true, amountPaise: 10000, transportMode: 'School Bus',
    effectiveFrom: academicSession.startDate, version: 1, status: 'ACTIVE',
    snapshot: { studentName: studentDoc.fullName, className: testClass.name, amountPaise: 10000 }, createdBy: admin._id,
  });
  const identityId = new mongoose.Types.ObjectId();
  const ledgerId = new mongoose.Types.ObjectId();
  await FinancialLedgerIdentity.create({
    _id: identityId, instituteKey: 'default', student: actualStudentId, academicSession: academicSession._id,
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: ledgerId,
    identityKey: ['default', String(actualStudentId), String(academicSession._id), 'V2_PAISE'].join(':'),
    lifecycleStatus: 'ACTIVE', billingAuthority: 'PRIMARY', billingEffectiveFrom: new Date('2026-04-01T00:00:00.000Z'),
  });
  const v2Ledger = await FeeLedgerV2.create({
    _id: ledgerId, ledgerIdentity: identityId, instituteKey: 'default', studentId: actualStudentId,
    academicSession: academicSession._id, financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [
      { itemKey: 'E2E-TUITION-APR-2026', feeHead: feeHead._id, billingMonth: '2026-04', amountPaise: 20000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 5000, outstandingAmountPaise: 15000, billingStatus: 'PARTIAL', dueDate: new Date('2026-04-10T00:00:00.000Z'), snapshot: { feeHeadName: feeHead.name, coverageMonths: ['2026-04'] } },
      { itemKey: 'E2E-TRANSPORT-APR-2026', feeHead: transportFeeHead._id, transportFeeAssignment: transportAssignment._id, billingMonth: '2026-04', amountPaise: 10000, discountPaise: 0, waivedAmountPaise: 0, paidAmountPaise: 0, outstandingAmountPaise: 10000, billingStatus: 'DUE', dueDate: new Date('2026-04-10T00:00:00.000Z'), snapshot: { feeHeadName: transportFeeHead.name, transport: true, coverageMonths: ['2026-04'] } },
    ],
    totalFeePaise: 30000, totalPaidPaise: 5000, totalDiscountPaise: 0, totalWaivedPaise: 0, outstandingPaise: 25000,
  });
  const receiptNumber = 'E2E-0513-RECEIPT-001';
  const paymentTransaction = await FeeTransaction.create({
    student: actualStudentId, amount: 0, amountPaise: 5000, amountUnit: 'PAISE', financialSchemaVersion: 2,
    academicSession: academicSession._id, ledgerIdentity: identityId, idempotencyKey: 'E2E-0513-PAYMENT-001',
    requestFingerprint: 'phase0513-browser-fixture-payment', bankReference: '', collector: admin._id,
    receiptSnapshot: {
      student: { name: studentDoc.fullName, admissionNumber: studentDoc.admissionNumber, className: testClass.name },
      academicSession: { name: academicSession.sessionName }, amountPaise: 5000, paymentMethod: 'CASH',
      allocationItems: [{ itemKey: 'E2E-TUITION-APR-2026', amountPaise: 5000 }],
    },
    type: 'V2_FEE_COLLECTION', status: 'Paid', paymentDate: new Date('2026-12-20T08:00:00.000Z'),
    dueDate: new Date('2026-04-10T00:00:00.000Z'), transactionId: 'E2E-0513-TXN-001',
    receiptNumber, month: 'April 2026', academicYear: '2026-2027', paymentMode: 'CASH',
  });
  await PaymentAllocation.create({
    paymentTransaction: paymentTransaction._id, student: actualStudentId, academicSession: academicSession._id,
    ledgerIdentity: identityId, ledgerVersion: 'V2_PAISE', feeLedger: null, billingMonth: '2026-04',
    feeHead: feeHead._id, feeItemKey: 'E2E-TUITION-APR-2026', originalAmountPaise: 20000,
    payableAmountPaise: 20000, allocatedAmountPaise: 5000, status: 'ALLOCATED', reversalOf: null,
  });

  const generateToken = require('../utils/generateToken');
  const jwt = require('jsonwebtoken');
  const fixture = {
    adminEmail: email,
    writeMode,
    teacherId: String(teacher._id),
    teacherToken: generateToken(teacher),
    expiredAdminToken: jwt.sign({ id: admin._id, role: 'admin' }, JWT_SECRET, { expiresIn: -1 }),
    classId: String(testClass._id),
    className: testClass.name,
    studentId: String(actualStudentId),
    sessionId: String(academicSession._id),
    nextSessionId: String(nextAcademicSession._id),
    feeHeadId: String(feeHead._id),
    receiptNumber,
    customFeeHeadId: String(customFeeHead._id),
    studentName: studentDoc.fullName,
    rollNumber: studentDoc.rollNumber,
  };

  const { protect, isAdmin } = require('../middleware/auth');
  const app = express();
  app.use(cors({ origin: ['http://127.0.0.1:5176', 'http://localhost:5176'], credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.get('/__e2e__/health', (req, res) => res.json({ ok: true, db: mongoose.connection.name, topology: hello.setName }));
  app.get('/__e2e__/fixture', (req, res) => res.json(fixture));
  app.use('/api/auth', require('../routes/authRoutes'));
  app.use('/api/finance-setup', require('../routes/financeSetupRoutes'));
  app.use('/api/finance/billing-authority', require('../routes/billingAuthorityRoutes'));
  app.use('/api/fees/v2', require('../routes/feePaymentV2Routes'));
  app.use('/api/fees/v2/relief', require('../routes/feeReliefV2Routes'));

  // Use the actual ERP class and student routes. Only unrelated notification and
  // legacy dashboard polling endpoints are narrow test adapters.
  app.use('/api/admin', require('../routes/adminRoutes'));
  app.use('/api/students', require('../routes/studentRoutes'));
  app.get('/api/settings/fee-due-date', protect, isAdmin, (req, res) => res.json({ success: true, data: 10 }));
  app.get('/api/notifications/unread-count', protect, isAdmin, (req, res) => res.json({ success: true, data: { unreadCount: 0 } }));
  app.get('/api/notifications', protect, isAdmin, (req, res) => res.json({ success: true, data: { notifications: [] } }));
  app.get('/api/fees/pending-students', protect, isAdmin, (req, res) => res.json({ success: true, data: [] }));
  app.get('/api/fees/monthly-summary', protect, isAdmin, (req, res) => res.json({ success: true, data: { monthlyData: [] } }));

  app.use((req, res) => res.status(404).json({ success: false, message: 'Test API route not found' }));
  app.use((error, req, res, next) => {
    const status = Number(error.statusCode) || 500;
    res.status(status).json({ success: false, message: status >= 500 ? 'Internal test API error' : error.message });
  });

  const server = app.listen(PORT, '127.0.0.1', () => {
    process.stdout.write('PHASE_05_13_TEST_SERVER_READY ' + JSON.stringify({ port: PORT, db: mongoose.connection.name, replicaSet: hello.setName, fixture }) + '\\n');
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
  process.stderr.write('PHASE_05_13_TEST_SERVER_BLOCKED ' + error.message + '\\n');
  process.exit(1);
});
