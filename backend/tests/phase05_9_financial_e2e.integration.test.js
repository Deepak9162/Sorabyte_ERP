const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const uri = process.env.PHASE_05_9_E2E_REPLICA_SET_URI || '';
const databaseName = 'lbs_phase05_9_e2e_test';
let skipReason = uri ? false : 'NOT RUN: PHASE_05_9_E2E_REPLICA_SET_URI is not configured';
if (uri) {
  let parsed;
  try { parsed = new URL(uri); } catch (_) { throw new Error('Phase 05.9 E2E URI is invalid'); }
  const targetDatabase = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname) || targetDatabase !== databaseName) {
    throw new Error('Phase 05.9 E2E tests require loopback and exact database ' + databaseName);
  }
}

const AcademicSession = require('../models/AcademicSession');
const FeeHead = require('../models/FeeHead');
const FeeStructure = require('../models/FeeStructure');
const StudentFeeAssignment = require('../models/StudentFeeAssignment');
const TransportFeeAssignment = require('../models/TransportFeeAssignment');
const FeeLedger = require('../models/FeeLedger');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeTransaction = require('../models/FeeTransaction');
const PaymentAllocation = require('../models/PaymentAllocation');
const PaymentReversal = require('../models/PaymentReversal');
const FeeAuditLog = require('../models/FeeAuditLog');
const BillingAuthorityEvent = require('../models/BillingAuthorityEvent');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const Counter = require('../models/Counter');
const Student = require('../models/Student');
const Class = require('../models/Class');
require('../models/User'); // Register populate targets used by receipt and payment-history queries.

const setup = require('../services/financialSetupService');
const payments = require('../services/feePaymentV2Service');
const { buildReceiptPdf } = require('../services/feeReceiptV2PdfService');
const v2Reports = require('../services/feeReportsV2Service');
const relief = require('../services/feeReliefV2Service');
const authority = require('../services/billingAuthorityService');
const feeService = require('../services/feeService');
const { PassThrough } = require('node:stream');

const id = () => new mongoose.Types.ObjectId();
const originalFlags = {};
const flagNames = ['FEE_V2_FINANCIAL_WRITES_ENABLED', 'FEE_V2_PAYMENTS_ENABLED', 'FEE_V2_RELIEF_WRITES_ENABLED'];
const tenant = 'phase05_9_e2e';
const now = new Date();
const receiptCounterName = 'receipt_' + now.getFullYear();
let initialReceiptCounter = null;
let owned = null;

const adminUser = { _id: id(), role: 'admin', instituteKey: tenant, name: 'Phase 05.9 Test Admin' };
const requesterUser = { _id: id(), role: 'accountant', instituteKey: tenant, name: 'Phase 05.9 Test Accountant' };

async function createRequiredIndexes() {
  const models = [
    AcademicSession, FeeHead, FeeStructure, StudentFeeAssignment, TransportFeeAssignment,
    FeeLedger, FeeLedgerV2, FinancialLedgerIdentity, FeeTransaction, PaymentAllocation,
    PaymentReversal, FeeAuditLog, BillingAuthorityEvent, FeeWaiver, FeeSettlement,
    Counter, Class,
  ];
  await Promise.all(models.map((model) => model.createIndexes()));
  const feeLedgers = mongoose.connection.db.collection('feeledgers');
  await feeLedgers.createIndex(
    { studentId: 1, academicYear: 1 },
    { name: 'studentId_1_academicYear_1', unique: true }
  );
  await feeLedgers.createIndex(
    { academicSession: 1, studentId: 1 },
    {
      name: 'uq_fee_ledger_student_session_v2',
      unique: true,
      partialFilterExpression: { academicSession: { $type: 'objectId' } },
    }
  );
}

async function cleanupOwnedRecords() {
  if (!owned || mongoose.connection.readyState !== 1) return;
  const db = mongoose.connection.db;
  const studentId = owned.studentId;
  const sessionId = owned.sessionId;
  const identityId = owned.identityId;
  const classId = owned.classId;
  const feeHeadIds = [owned.feeHeadId, owned.transportFeeHeadId, owned.customFeeHeadId].filter(Boolean);
  const studentIds = studentId ? [studentId] : [];
  const sessionIds = [sessionId, owned.secondSessionId].filter(Boolean);
  await Promise.all([
    db.collection('billingauthorityevents').deleteMany({ student: { $in: studentIds }, instituteKey: tenant }),
    db.collection('feeauditlogs').deleteMany({ $or: [{ student: { $in: studentIds } }, { user: { $in: [adminUser._id, requesterUser._id] } }] }),
    db.collection('paymentreversals').deleteMany({ student: { $in: studentIds } }),
    db.collection('paymentallocations').deleteMany({ student: { $in: studentIds } }),
    db.collection('feetransactions').deleteMany({ student: { $in: studentIds } }),
    db.collection('feewaivers').deleteMany({ studentId: { $in: studentIds } }),
    db.collection('feesettlements').deleteMany({ student: { $in: studentIds } }),
    db.collection('feeledgerv2').deleteMany({ studentId: { $in: studentIds }, instituteKey: tenant }),
    db.collection('financialledgeridentities').deleteMany({ student: { $in: studentIds }, instituteKey: tenant }),
    db.collection('feeledgers').deleteMany({ studentId: { $in: studentIds } }),
    db.collection('studentfeeassignments').deleteMany({ student: { $in: studentIds }, instituteKey: tenant }),
    db.collection('transportfeeassignments').deleteMany({ student: { $in: studentIds }, instituteKey: tenant }),
    db.collection('feestructures').deleteMany({ class: classId, instituteKey: tenant }),
    db.collection('students').deleteMany({ _id: { $in: studentIds } }),
    db.collection('classes').deleteMany({ _id: classId }),
    db.collection('feeheads').deleteMany({ _id: { $in: feeHeadIds }, instituteKey: tenant }),
    db.collection('academicsessions').deleteMany({ _id: { $in: sessionIds }, instituteKey: tenant }),
  ]);
  if (initialReceiptCounter == null) {
    await db.collection('counters').deleteOne({ name: receiptCounterName });
  }
}

test.before(async () => {
  if (skipReason) return;
  for (const name of flagNames) originalFlags[name] = process.env[name];
  process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = 'true';
  process.env.FEE_V2_PAYMENTS_ENABLED = 'true';
  process.env.FEE_V2_RELIEF_WRITES_ENABLED = 'true';

  await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 10000 });
  mongoose.set('autoIndex', false);
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, databaseName, 'Refusing to run outside the dedicated Phase 05.9 database');
  const hello = await db.admin().command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid', 'A replica-set or sharded topology is mandatory');
  assert.equal(hello.isWritablePrimary, true, 'Dedicated local replica-set primary is required');
  initialReceiptCounter = await Counter.findOne({ name: receiptCounterName }).lean();
  await createRequiredIndexes();
});

test.after(async () => {
  try {
    await cleanupOwnedRecords();
  } finally {
    if (mongoose.connection.readyState) await mongoose.disconnect();
    for (const name of flagNames) {
      if (originalFlags[name] === undefined) delete process.env[name];
      else process.env[name] = originalFlags[name];
    }
  }
});

test('Phase 05.9 local financial E2E: setup, billing, authority, payment, receipt, relief, reversal, reconciliation and cleanup', { skip: skipReason }, async () => {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  owned = {
    studentId: id(),
    sessionId: null,
    secondSessionId: null,
    identityId: null,
    classId: id(),
    feeHeadId: id(),
    transportFeeHeadId: null,
  };
  const db = mongoose.connection.db;
  try {
    // Academic session and fee setup.
    const session = await setup.createSession({
      sessionName: '2026-2027',
      startDate: '2026-04-01T00:00:00.000Z',
      endDate: '2027-03-31T23:59:59.999Z',
      billingConfig: { cycleStartMonth: 4, cycleMonths: 12, dueDateDay: 10, allowMidSessionAdmission: true },
    }, adminUser);
    owned.sessionId = session._id;
    assert.equal(session.status, 'PLANNED');
    const nextSession = await setup.createSession({
      sessionName: '2027-2028', startDate: '2027-04-01T00:00:00.000Z', endDate: '2028-03-31T23:59:59.999Z',
    }, adminUser);
    owned.secondSessionId = nextSession._id;
    await assert.rejects(
      setup.createSession({
        sessionName: session.sessionName,
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2027-03-31T23:59:59.999Z',
      }, adminUser),
      /already exists/i
    );
    await assert.rejects(
      setup.createSession({ sessionName: 'INVALID_' + suffix, startDate: '2027-04-01', endDate: '2026-04-01' }, adminUser),
      /end date must be after/i
    );

    const classDoc = await Class.create({
      _id: owned.classId, name: 'P059-' + suffix, teacher: id(), tuitionFee: 120,
      isActive: true,
    });
    const feeHead = await setup.createFeeHead({
      name: 'Phase 05.9 Tuition ' + suffix, code: 'P59' + suffix.slice(-8),
      category: 'TUITION', frequency: 'RECURRING', isMandatory: true,
      applicabilityRules: { classes: [classDoc._id] },
    }, adminUser);
    owned.feeHeadId = feeHead._id;
    const transportFeeHead = await setup.createFeeHead({
      name: 'Phase 05.9 Transport ' + suffix, code: 'P59T' + suffix.slice(-7),
      category: 'TRANSPORT', frequency: 'RECURRING', isMandatory: false,
    }, adminUser);
    owned.transportFeeHeadId = transportFeeHead._id;
    const customFeeHead = await setup.createFeeHead({
      name: 'Phase 05.9 Custom Materials ' + suffix, code: 'CSTM59' + suffix.slice(-8),
      category: 'CUSTOM', frequency: 'ONE_TIME', isMandatory: false,
    }, adminUser);
    owned.customFeeHeadId = customFeeHead._id;
    const structureResult = await setup.createOrVersionStructures({
      academicSession: session._id,
      classId: classDoc._id,
      effectiveFrom: session.startDate,
      entries: [{ feeHead: feeHead._id, amountPaise: 12000, frequency: 'MONTHLY', isOptional: false }],
    }, adminUser);
    assert.equal(structureResult.created.length, 1);
    assert.equal(structureResult.created[0].amountPaise, 12000);

    // Test-owned student record; direct collection insert avoids unrelated student-number hooks.
    await Student.collection.insertOne({
      _id: owned.studentId,
      fullName: String.fromCharCode(0x0930, 0x0940, 0x092E, 0x093E) + ' Phase 05.9 E2E Student ' + suffix,
      admissionNumber: 'P059-' + suffix,
      rollNumber: 'P059-1',
      gender: 'Other',
      dob: new Date('2015-01-01T00:00:00.000Z'),
      class: classDoc._id,
      className: classDoc.name,
      section: 'A',
      transportMode: 'School Bus',
      admissionDate: new Date('2026-04-01T00:00:00.000Z'),
      status: 'Active',
      instituteKey: tenant,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const assignment = await setup.createAssignment({
      studentId: owned.studentId,
      academicSession: session._id,
      classId: classDoc._id,
      feeStructure: structureResult.created[0]._id,
      effectiveFrom: session.startDate,
    }, adminUser);
    assert.equal(assignment.status, 'ACTIVE');
    assert.equal(assignment.assignedAmountPaise, 12000);
    const transportAssignment = await setup.saveTransportAssignment({
      studentId: owned.studentId, academicSession: session._id, classId: classDoc._id,
      feeHead: transportFeeHead._id, amountPaise: 6000, effectiveFrom: session.startDate, isEnabled: true, reason: 'Initial transport assignment for test',
    }, adminUser);
    assert.equal(transportAssignment.amountPaise, 6000);
    assert.equal(transportAssignment.isEnabled, true);

    await setup.activateSession(session._id, adminUser);
    const preview = await setup.previewBilling({ academicSession: session._id, studentId: owned.studentId }, adminUser);
    assert.equal(preview.totalStudents, 1);
    assert.equal(preview.students[0].newItems.length, 24);
    assert.equal(preview.students[0].totalNewPaise, 216000);

    const generated = await setup.generateLedger({ academicSession: session._id, studentId: owned.studentId }, adminUser);
    assert.equal(generated.totalItemsCreated, 24);
    const ledgerClassification = await payments.getStudentLedgerClassification(owned.studentId, session._id, adminUser);
    assert.equal(ledgerClassification.ledgerVersion, 'V2_PAISE');
    const ledgerBeforeTransportAmendment = await FeeLedgerV2.findOne({ studentId: owned.studentId, academicSession: session._id }).lean();
    const oldTransportItem = ledgerBeforeTransportAmendment.feeItems.find((item) => String(item.transportFeeAssignment) === String(transportAssignment._id));
    assert.ok(oldTransportItem);
    assert.equal(oldTransportItem.amountPaise, 6000);
    const amendedTransport = await setup.saveTransportAssignment({
      studentId: owned.studentId, academicSession: session._id, classId: classDoc._id,
      feeHead: transportFeeHead._id, amountPaise: 8000, effectiveFrom: new Date('2027-01-01'),
      isEnabled: true, reason: 'Annual transport rate amendment',
    }, adminUser);
    assert.equal(amendedTransport.version, 2);
    const supersededTransport = await TransportFeeAssignment.findById(transportAssignment._id).lean();
    assert.equal(supersededTransport.status, 'SUPERSEDED');
    assert.ok(supersededTransport.effectiveUntil);
    const ledgerAfterTransportAmendment = await FeeLedgerV2.findOne({ studentId: owned.studentId, academicSession: session._id }).lean();
    const preservedTransportItem = ledgerAfterTransportAmendment.feeItems.find((item) => String(item._id) === String(oldTransportItem._id));
    assert.equal(preservedTransportItem.amountPaise, 6000, 'transport amendment must not rewrite previously billed fee items');
    const repeatedGeneration = await setup.generateLedger({ academicSession: session._id, studentId: owned.studentId }, adminUser);
    assert.equal(repeatedGeneration.totalItemsCreated, 0, 'Repeated billing must not duplicate periods');

    const identity = await FinancialLedgerIdentity.findOne({
      instituteKey: tenant, student: owned.studentId, academicSession: session._id, ledgerVersion: 'V2_PAISE',
    }).lean();
    assert.ok(identity);
    owned.identityId = identity._id;
    assert.equal(identity.billingAuthority, 'NONE');
    const ledger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.equal(ledger.feeItems.length, 24);
    assert.equal(ledger.totalFeePaise, 216000);
    assert.equal(ledger.outstandingPaise, 216000);
    assert.equal(ledger.feeItems.filter((item) => item.snapshot?.transport).length, 12);
    assert.ok(ledger.feeItems.filter((item) => item.snapshot?.transport).every((item) => item.amountPaise === 6000));
    assert.equal(await FeeLedger.countDocuments({ studentId: owned.studentId }), 0, 'V2 billing must not create or promote a legacy ledger');

    // Explicit isolated-test authority transition.
    const primary = await authority.transitionAuthority({
      identityId: identity._id,
      operation: 'ASSIGN_PRIMARY',
      effectiveAt: new Date('2026-04-01T00:00:00.000Z'),
      reason: 'Phase 05.9 isolated E2E authority assignment',
      requestId: 'P059-AUTH-' + suffix,
      user: adminUser,
    });
    assert.equal(primary.billingAuthority, 'PRIMARY');
    assert.equal(primary.lifecycleStatus, 'ACTIVE');
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: identity._id, eventType: 'AUTHORITY_ASSIGNED' }), 1);

    // Payment preview, all supported methods, partial allocation and receipt snapshot.
    const feeItems = ledger.feeItems;
    const successfulMethods = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'];
    const paymentResults = [];
    for (let index = 0; index < successfulMethods.length; index += 1) {
      const item = feeItems[index];
      const body = {
        studentId: String(owned.studentId),
        academicSessionId: String(session._id),
        amountPaise: 3000,
        paymentMethod: successfulMethods[index],
        feeItemKeys: [item.itemKey],
        idempotencyKey: 'P059-PAY-' + suffix + '-' + index,
      };
      const paymentPreview = await payments.previewPayment(body);
      assert.equal(paymentPreview.amountPaise, 3000);
      assert.equal(paymentPreview.allocationTotalPaise, 3000);
      const recorded = await payments.recordPayment(body, adminUser);
      assert.equal(recorded.pendingGatewayConfirmation, false);
      assert.equal(recorded.transaction.amountPaise, 3000);
      assert.equal(recorded.allocations.reduce((sum, row) => sum + row.allocatedAmountPaise, 0), 3000);
      paymentResults.push(recorded);
    }

    // ONLINE is intentionally pending until a gateway confirms; it must not mutate paid balances.
    const onlineBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      amountPaise: 3000, paymentMethod: 'ONLINE', feeItemKeys: [feeItems[4].itemKey],
      idempotencyKey: 'P059-ONLINE-' + suffix,
    };
    const beforeOnline = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const online = await payments.recordPayment(onlineBody, adminUser);
    assert.equal(online.pendingGatewayConfirmation, true);
    assert.equal(online.transaction.status, 'Pending');
    assert.equal(online.allocations.length, 0);
    const afterOnline = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.equal(afterOnline.totalPaidPaise, beforeOnline.totalPaidPaise);
    await assert.rejects(
      payments.findPaymentByReference(online.transaction.transactionId, adminUser),
      (error) => error.statusCode === 404 && error.code === 'PAYMENT_NOT_FOUND',
      'Pending ONLINE transactions must never be eligible for V2 reversal lookup',
    );

    // Idempotent retry and conflicting reuse.
    const retryBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      amountPaise: 2000, paymentMethod: 'UPI', feeItemKeys: [feeItems[5].itemKey],
      idempotencyKey: 'P059-RETRY-' + suffix,
    };
    const firstRetryPayment = await payments.recordPayment(retryBody, adminUser);
    const secondRetryPayment = await payments.recordPayment(retryBody, adminUser);
    assert.equal(String(firstRetryPayment.transaction._id), String(secondRetryPayment.transaction._id));
    assert.equal(await FeeTransaction.countDocuments({ idempotencyKey: retryBody.idempotencyKey }), 1);
    await assert.rejects(
      payments.recordPayment({ ...retryBody, amountPaise: 2100 }, adminUser),
      (error) => error.code === 'IDEMPOTENCY_CONFLICT'
    );

    await assert.rejects(payments.recordPayment({ ...retryBody, idempotencyKey: 'P059-ZERO-' + suffix, amountPaise: 0 }, adminUser), /positive safe integer paise/i);
    await assert.rejects(payments.recordPayment({ ...retryBody, idempotencyKey: 'P059-NEG-' + suffix, amountPaise: -1 }, adminUser), /positive safe integer paise/i);
    await assert.rejects(payments.recordPayment({ ...retryBody, idempotencyKey: 'P059-OVER-' + suffix, amountPaise: 12001 }, adminUser), (error) => error.code === 'OVERPAYMENT');
    await assert.rejects(payments.recordPayment({ ...retryBody, idempotencyKey: 'P059-MISSING-' + suffix, feeItemKeys: ['not-a-ledger-item'] }, adminUser), /does not belong/i);

    // Concurrent collection on different fee items of the same ledger.
    const concurrentBodies = [6, 7].map((index) => ({
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      amountPaise: 2500, paymentMethod: 'CASH', feeItemKeys: [feeItems[index].itemKey],
      idempotencyKey: 'P059-CONCURRENT-' + suffix + '-' + index,
    }));
    const concurrentResults = await Promise.allSettled(concurrentBodies.map((body) => payments.recordPayment(body, adminUser)));
    assert.equal(concurrentResults.filter((result) => result.status === 'fulfilled').length, 2);
    const concurrentLedger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    for (const index of [6, 7]) {
      const item = concurrentLedger.feeItems.find((row) => row.itemKey === feeItems[index].itemKey);
      assert.equal(item.paidAmountPaise, 2500);
      assert.equal(item.outstandingAmountPaise, 9500);
    }

    // Inject an audit-log failure after transaction/allocation/ledger work; transaction must roll back.
    const rollbackBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      amountPaise: 1500, paymentMethod: 'CASH', feeItemKeys: [feeItems[8].itemKey],
      idempotencyKey: 'P059-ROLLBACK-' + suffix,
    };
    const beforeRollbackLedger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const beforeRollbackTransactions = await FeeTransaction.countDocuments({ student: owned.studentId });
    const beforeRollbackAllocations = await PaymentAllocation.countDocuments({ student: owned.studentId });
    const originalAuditCreate = FeeAuditLog.create;
    FeeAuditLog.create = async function (documents, ...args) {
      const rows = Array.isArray(documents) ? documents : [documents];
      if (rows.some((row) => row.action === 'V2_PAYMENT_COLLECTED')) throw new Error('PHASE_05_9_INJECTED_AUDIT_FAILURE');
      return originalAuditCreate.call(this, documents, ...args);
    };
    try {
      await assert.rejects(payments.recordPayment(rollbackBody, adminUser), /PHASE_05_9_INJECTED_AUDIT_FAILURE/);
    } finally {
      FeeAuditLog.create = originalAuditCreate;
    }
    const afterRollbackLedger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.equal(afterRollbackLedger.totalPaidPaise, beforeRollbackLedger.totalPaidPaise);
    assert.equal(afterRollbackLedger.outstandingPaise, beforeRollbackLedger.outstandingPaise);
    assert.equal(await FeeTransaction.countDocuments({ student: owned.studentId }), beforeRollbackTransactions);
    assert.equal(await PaymentAllocation.countDocuments({ student: owned.studentId }), beforeRollbackAllocations);

    // Retry after rollback must succeed without a consumed request/receipt identity.
    const rollbackRetry = await payments.recordPayment(rollbackBody, adminUser);
    assert.equal(rollbackRetry.transaction.amountPaise, 1500);
    const multiAllocationPayment = await payments.recordPayment({
      studentId: String(owned.studentId), academicSessionId: String(session._id), amountPaise: 12000,
      paymentMethod: 'CASH', feeItemKeys: [feeItems[8].itemKey, feeItems[12].itemKey],
      idempotencyKey: 'P059-MULTI-HEAD-PERIOD-' + suffix,
    }, adminUser);
    assert.equal(multiAllocationPayment.allocations.length, 2);
    assert.equal(multiAllocationPayment.allocations.reduce((sum, row) => sum + row.allocatedAmountPaise, 0), 12000);

    // Receipt identity and immutable receipt snapshot.
    const receiptNumber = paymentResults[0].transaction.receiptNumber;
    assert.ok(receiptNumber);
    const receipt = await payments.findByReceipt(receiptNumber, adminUser);
    assert.equal(receipt.transaction.amountPaise, 3000);
    const paymentLookup = await payments.findPaymentByReference(receiptNumber, adminUser);
    assert.equal(String(paymentLookup.transaction._id), String(paymentResults[0].transaction._id));
    await assert.rejects(payments.findPaymentByReference(receiptNumber, { ...adminUser, instituteKey: 'another-institute' }), (error) => error.statusCode === 403);
    assert.equal(receipt.receiptSnapshot.amountPaise, 3000);
    assert.equal(receipt.receiptSnapshot.paymentMethod, 'CASH');
    assert.equal(receipt.allocations.reduce((sum, row) => sum + row.allocatedAmountPaise, 0), 3000);
    assert.equal(await FeeTransaction.countDocuments({ receiptNumber }), 1);
    const pdf = await buildReceiptPdf(receiptNumber, adminUser);
    assert.ok(Buffer.isBuffer(pdf.buffer));
    assert.ok(pdf.buffer.subarray(0, 5).toString('ascii') === '%PDF-', 'PDF output must have a valid PDF signature');
    assert.ok(pdf.buffer.length > 1000, 'V2 receipt PDF should contain a complete document');
    const multiPdf = await buildReceiptPdf(multiAllocationPayment.transaction.receiptNumber, adminUser);
    assert.ok(multiPdf.buffer.subarray(0, 5).toString('ascii') === '%PDF-');
    assert.ok(multiPdf.buffer.length > 1000, 'Multi-fee-head/month receipt PDF should contain a complete document');
    await assert.rejects(buildReceiptPdf(receiptNumber, { instituteKey: 'another-institute' }), (error) => error.statusCode === 403);
    await assert.rejects(buildReceiptPdf('../invalid', adminUser), (error) => error.statusCode === 400);
    await assert.rejects(buildReceiptPdf('NO-RECEIPT-' + suffix, adminUser), (error) => error.statusCode === 404);
    await db.collection('feetransactions').updateOne({ _id: paymentResults[0].transaction._id }, { $set: { amountPaise: 3001 } });
    try {
      await assert.rejects(buildReceiptPdf(receiptNumber, adminUser), (error) => error.statusCode === 409);
    } finally {
      await db.collection('feetransactions').updateOne({ _id: paymentResults[0].transaction._id }, { $set: { amountPaise: 3000 } });
    }
    await assert.rejects(buildReceiptPdf('MISSING-' + suffix, adminUser), (error) => error.statusCode === 404);
    await assert.rejects(
      feeService.generateFeeReceiptPDF(paymentResults[0].transaction._id, new PassThrough()),
      /V2 paise receipts are not supported by the legacy rupee PDF renderer/i,
      'The legacy PDF renderer must never misinterpret V2 paise receipts'
    );
    const history = await payments.listStudentHistory(owned.studentId, session._id);
    assert.ok(history.some((row) => row.receiptNumber === receiptNumber));

    // Reversal request, duplicate request, approval and ledger/allocation reconciliation.
    const originalPaid = paymentResults[0].transaction;
    const reversalPreview = await payments.previewReversal({ originalTransactionId: String(originalPaid._id), amountPaise: 1000 }, adminUser);
    assert.equal(reversalPreview.allocationImpactTotalPaise, 1000);
    assert.equal(reversalPreview.requestedReversalPaise, 1000);
    await assert.rejects(payments.previewReversal({ originalTransactionId: String(originalPaid._id), amountPaise: 1000 }, { ...adminUser, instituteKey: 'another-institute' }), (error) => error.statusCode === 403);
    const reversalBody = {
      originalTransactionId: String(originalPaid._id), amountPaise: 1000,
      reason: 'Phase 05.9 verified partial reversal', idempotencyKey: 'P059-REV-' + suffix,
    };
    const reversal = await payments.requestReversal(reversalBody, adminUser);
    const reversalRetry = await payments.requestReversal(reversalBody, adminUser);
    assert.equal(String(reversal._id), String(reversalRetry._id));
    const processed = await payments.approveReversal(reversal._id, adminUser);
    assert.equal(processed.status, 'PROCESSED');
    const repeatedApproval = await payments.approveReversal(reversal._id, adminUser);
    assert.equal(repeatedApproval.status, 'PROCESSED');
    const reversalTransaction = await FeeTransaction.findById(processed.reversalTransaction).lean();
    await assert.rejects(
      payments.findPaymentByReference(reversalTransaction.transactionId, adminUser),
      (error) => error.statusCode === 404 && error.code === 'PAYMENT_NOT_FOUND',
      'Compensating reversal transactions must not be accepted as original payments for another reversal',
    );
    const afterReversalLedger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const reversedItem = afterReversalLedger.feeItems.find((row) => row.itemKey === feeItems[0].itemKey);
    assert.equal(reversedItem.paidAmountPaise, 2000);
    assert.equal(reversedItem.outstandingAmountPaise, 10000);
    assert.equal(await PaymentAllocation.countDocuments({ reversalOf: { $exists: true, $ne: null }, student: owned.studentId, status: 'REVERSED' }), 1);
    const rejectedRequest = await payments.requestReversal({
      originalTransactionId: String(originalPaid._id), amountPaise: 500,
      reason: 'Phase 05.10 rejection test request', idempotencyKey: 'P059-REV-REJECT-' + suffix,
    }, adminUser);
    const ledgerBeforeRejection = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const rejected = await payments.rejectReversal(rejectedRequest._id, 'Phase 05.10 rejection verified', adminUser);
    assert.equal(rejected.status, 'REJECTED');
    const ledgerAfterRejection = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.equal(ledgerAfterRejection.totalPaidPaise, ledgerBeforeRejection.totalPaidPaise);
    const reversalQueue = await payments.listReversals({}, adminUser);
    assert.ok(reversalQueue.some((row) => String(row._id) === String(rejected._id)));
    assert.deepEqual(await payments.listReversals({}, { ...adminUser, instituteKey: 'another-institute' }), []);
    const fullReversalRequest = await payments.requestReversal({
      originalTransactionId: String(paymentResults[1].transaction._id), amountPaise: 3000,
      reason: 'Phase 05.10 full reversal verification', idempotencyKey: 'P059-REV-FULL-' + suffix,
    }, adminUser);
    const fullReversal = await payments.approveReversal(fullReversalRequest._id, adminUser);
    assert.equal(fullReversal.status, 'PROCESSED');

    // Waiver preview/request/approval: it must reduce outstanding, never increase paid.
    const waiverItem = feeItems[9];
    const waiverBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      scopeType: 'FEE_ITEMS', feeItemKeys: [waiverItem.itemKey], waiverType: 'FIXED',
      amountPaise: 2000, reason: 'Phase 05.9 approved hardship waiver',
      requestIdempotencyKey: 'P059-WVR-' + suffix,
    };
    const waiverPreview = await relief.previewWaiver(waiverBody, requesterUser);
    assert.equal(waiverPreview.requestedAmountPaise, 2000);
    const waiver = await relief.createWaiverRequest(waiverBody, requesterUser);
    assert.equal(waiver.approvalStatus, 'PENDING');
    const paidBeforeWaiver = (await FeeLedgerV2.findById(identity.ledgerDocumentId).lean()).totalPaidPaise;
    const appliedWaiver = await relief.approveWaiver(waiver._id, {}, adminUser);
    assert.equal(appliedWaiver.approvalStatus, 'APPLIED');
    const afterWaiver = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const waivedItem = afterWaiver.feeItems.find((row) => row.itemKey === waiverItem.itemKey);
    assert.equal(waivedItem.waivedAmountPaise, 2000);
    assert.equal(waivedItem.outstandingAmountPaise, 10000);
    assert.equal(afterWaiver.totalPaidPaise, paidBeforeWaiver);

    // Settlement approval and separate settlement/audit trail.
    const settlementItem = feeItems[10];
    const settlementBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id),
      scopeType: 'FEE_ITEMS', feeItemKeys: [settlementItem.itemKey], amountPaise: 1000,
      adjustmentType: 'WRITE_OFF', reason: 'Phase 05.9 approved settlement adjustment',
      requestIdempotencyKey: 'P059-SET-' + suffix,
    };
    const settlement = await relief.createSettlement(settlementBody, requesterUser);
    const settlementRetry = await relief.createSettlement(settlementBody, requesterUser);
    assert.equal(String(settlement._id), String(settlementRetry._id));
    const appliedSettlement = await relief.approveSettlement(settlement._id, {}, adminUser);
    assert.equal(appliedSettlement.status, 'APPLIED');
    const afterSettlement = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    const settledItem = afterSettlement.feeItems.find((row) => row.itemKey === settlementItem.itemKey);
    assert.equal(settledItem.waivedAmountPaise, 1000);
    assert.equal(settledItem.outstandingAmountPaise, 11000);

    const activityFeed = await payments.listStudentActivity(owned.studentId, session._id, { limit: 2, offset: 0 }, adminUser);
    assert.equal(activityFeed.items.length, 2);
    assert.equal(activityFeed.hasMore, true);
    const nextActivityPage = await payments.listStudentActivity(owned.studentId, session._id, { limit: 2, offset: 2 }, adminUser);
    assert.ok(nextActivityPage.items.every((row) => !activityFeed.items.some((existing) => existing.id === row.id)));
    const allActivityEvents = await payments.listStudentActivity(owned.studentId, session._id, { limit: 100, offset: 0 }, adminUser);
    assert.ok(allActivityEvents.items.some((row) => row.eventType === 'PAYMENT'));
    assert.ok(allActivityEvents.items.some((row) => row.eventType === 'PAYMENT_REVERSAL'));
    assert.ok(allActivityEvents.items.some((row) => row.eventType === 'WAIVER_CONCESSION'));
    assert.ok(allActivityEvents.items.some((row) => row.eventType === 'SETTLEMENT_WRITE_OFF'));
    await assert.rejects(payments.listStudentActivity(owned.studentId, session._id, {}, { ...adminUser, instituteKey: 'another-institute' }), (error) => error.statusCode === 403);

    // Governed V2 custom fee preview, idempotent creation and safe cancellation.
    const customFeeBody = {
      studentId: String(owned.studentId), academicSessionId: String(session._id), feeHeadId: String(customFeeHead._id),
      amountPaise: 4500, description: 'One-time examination materials', billingPeriod: '2026-12',
      dueDate: '2026-12-15T00:00:00.000Z', idempotencyKey: 'P059-CUSTOM-FEE-' + suffix,
    };
    const customFeePreview = await payments.previewCustomFee(customFeeBody, adminUser);
    assert.equal(customFeePreview.ledgerVersion, 'V2_PAISE');
    assert.equal(customFeePreview.amountPaise, 4500);
    const customFeeCreated = await payments.createCustomFee(customFeeBody, adminUser);
    assert.equal(customFeeCreated.alreadyCreated, false);
    const customFeeRetry = await payments.createCustomFee(customFeeBody, adminUser);
    assert.equal(customFeeRetry.alreadyCreated, true);
    assert.equal(customFeeRetry.item.itemKey, customFeeCreated.item.itemKey);
    const ledgerWithCustomFee = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.ok(ledgerWithCustomFee.feeItems.some((item) => item.itemKey === customFeeCreated.item.itemKey));
    const cancelledCustomFee = await payments.cancelCustomFee(
      owned.studentId, session._id, customFeeCreated.item.itemKey,
      { reason: 'Duplicate one-time materials charge' }, adminUser,
    );
    assert.equal(cancelledCustomFee.cancelled, true);
    await assert.rejects(
      payments.createCustomFee(customFeeBody, adminUser),
      (error) => error.statusCode === 409 && error.code === 'IDEMPOTENCY_KEY_CONSUMED',
    );

    // Legacy reports must exclude V2 paise payments/relief rather than mixing units.
    const legacyReport = await feeService.getFeeReportData({
      academicYear: '2026-2027', classId: String(classDoc._id), studentId: String(owned.studentId),
    });
    assert.equal(legacyReport.summary.totalStudents, 1);
    assert.equal(legacyReport.summary.totalCollected, 0);
    assert.equal(legacyReport.details[0].paidAmount, 0);
    assert.equal(legacyReport.transactionsList[0].transactionAmount, 0);
    assert.equal(legacyReport.feeWaivers.length, 0);
    await FeeTransaction.create({
      student: owned.studentId, amount: 125, amountUnit: 'LEGACY_RUPEES', financialSchemaVersion: 1,
      type: 'Legacy Tuition', status: 'Paid', paymentDate: new Date(), dueDate: new Date(),
      transactionId: 'P059-LEGACY-' + suffix, month: 'December', academicYear: session.sessionName, paymentMode: 'CASH',
    });
    await FeeTransaction.create({
      student: owned.studentId, amountUnit: 'PAISE', financialSchemaVersion: 2, amountPaise: 900,
      academicSession: session._id, ledgerIdentity: identity._id, idempotencyKey: 'P059-FAILED-' + suffix,
      requestFingerprint: 'phase059-failed-fixture-' + suffix, type: 'V2_FEE_COLLECTION', status: 'Failed',
      dueDate: new Date(), transactionId: 'P059-FAILED-TXN-' + suffix, month: 'December',
      academicYear: session.sessionName, paymentMode: 'UPI',
    });
    await assert.rejects(payments.findPaymentByReference('P059-LEGACY-' + suffix, adminUser), (error) => error.statusCode === 404);
    await assert.rejects(payments.findPaymentByReference('P059-FAILED-TXN-' + suffix, adminUser), (error) => error.statusCode === 404);

    const reliefReport = await relief.getReliefReport({ academicSessionId: String(session._id) }, adminUser);
    assert.equal(reliefReport.totalWaiverPaise, 2000);
    assert.equal(reliefReport.appliedSettlementPaise, 1000);

    // V2 collection, monthly, outstanding and allocation reports reconcile to test-owned records.
    const reportFilters = { academicSessionId: String(session._id) };
    const collectionReport = await v2Reports.getCollectionSummary(reportFilters, adminUser);
    assert.equal(collectionReport.grossCollection, '325.00');
    assert.equal(collectionReport.reversedAmount, '40.00');
    assert.equal(collectionReport.netCollection, '285.00');
    assert.equal(collectionReport.successfulPaymentCount, 9);
    assert.equal(collectionReport.pendingPaymentCount, 1);
    assert.equal(collectionReport.failedPaymentCount, 1);
    const monthlyReport = await v2Reports.getMonthlyCollection(reportFilters, adminUser);
    assert.equal(monthlyReport.length, 1);
    assert.equal(monthlyReport[0].grossCollection, '325.00');
    assert.equal(monthlyReport[0].reversalAmount, '40.00');
    assert.equal(monthlyReport[0].netCollection, '285.00');
    const filteredCollection = await v2Reports.getCollectionSummary({ ...reportFilters, studentId: String(owned.studentId), className: classDoc.name }, adminUser);
    assert.equal(filteredCollection.netCollection, '285.00');
    const futureCollection = await v2Reports.getCollectionSummary({ ...reportFilters, from: '2099-01-01' }, adminUser);
    assert.equal(futureCollection.grossCollection, '0.00');
    const emptyTenantUser = { ...adminUser, instituteKey: 'phase05_10_empty_tenant' };
    const emptyTenantCollection = await v2Reports.getCollectionSummary({}, emptyTenantUser);
    assert.equal(emptyTenantCollection.successfulPaymentCount, 0);
    assert.deepEqual(await v2Reports.getMonthlyCollection({}, emptyTenantUser), []);
    assert.equal((await v2Reports.getOutstanding({}, emptyTenantUser)).totalOutstanding, '0.00');
    assert.equal((await v2Reports.getAllocations({}, emptyTenantUser)).allocationCount, 0);
    const secondSessionCollection = await v2Reports.getCollectionSummary({ academicSessionId: String(owned.secondSessionId) }, adminUser);
    assert.equal(secondSessionCollection.successfulPaymentCount, 0);
    const outstandingReport = await v2Reports.getOutstanding(reportFilters, adminUser);
    assert.equal(outstandingReport.studentCount, 1);
    assert.equal(outstandingReport.totalOutstandingPaise, 184500);
    const allocationReport = await v2Reports.getAllocations(reportFilters, adminUser);
    assert.equal(allocationReport.allocatedAmount, '325.00');
    assert.equal(allocationReport.reversedAmount, '40.00');
    assert.equal(allocationReport.netAllocatedAmount, '285.00');
    assert.equal(allocationReport.unallocatedAmount, '0.00');
    assert.equal(allocationReport.allocationCount, 10);

    // Final database reconciliation: allocations net of reversals equal paid ledger amounts.
    const finalLedger = await FeeLedgerV2.findById(identity.ledgerDocumentId).lean();
    assert.equal(finalLedger.totalFeePaise, finalLedger.totalPaidPaise + finalLedger.totalDiscountPaise + finalLedger.totalWaivedPaise + finalLedger.outstandingPaise);
    assert.ok(finalLedger.feeItems.every((item) => item.outstandingAmountPaise >= 0));
    for (const item of finalLedger.feeItems) {
      const rows = await PaymentAllocation.aggregate([
        { $match: { ledgerIdentity: identity._id, feeItemKey: item.itemKey } },
        { $group: {
          _id: null,
          allocated: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'ALLOCATED'] }, { $eq: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
          reversed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'REVERSED'] }, { $ne: [{ $ifNull: ['$reversalOf', null] }, null] }] }, '$allocatedAmountPaise', 0] } },
        } },
      ]);
      assert.equal((rows[0]?.allocated || 0) - (rows[0]?.reversed || 0), item.paidAmountPaise);
    }
    assert.equal(await FeeAuditLog.countDocuments({ student: owned.studentId, action: 'V2_PAYMENT_COLLECTED' }), 9);
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: identity._id }), 1);
  } finally {
    await cleanupOwnedRecords();
    owned = null;
  }
});
