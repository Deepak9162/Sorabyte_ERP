const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const identityService = require('../services/financialLedgerIdentityService');

const uri = process.env.PHASE_05_3_REPLICA_SET_URI || '';
let skipReason = 'NOT RUN: configure PHASE_05_3_REPLICA_SET_URI for an isolated localhost replica-set database named lbs_phase05_3_test';
try {
  const parsed = new URL(uri);
  const databaseName = decodeURIComponent(parsed.pathname.slice(1).split('/')[0] || '');
  if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) || databaseName !== 'lbs_phase05_3_test') {
    skipReason = 'NOT RUN: PHASE_05_3_REPLICA_SET_URI must target localhost database lbs_phase05_3_test only';
  } else {
    skipReason = false;
  }
} catch (_) {}

test('Phase 05.3 isolated replica-set identity concurrency and rollback', { skip: skipReason || false }, async () => {
  const previousFlag = process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  let ownedStudentIds = [];
  let ownedSessionId = null;
  process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = 'true';
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    mongoose.set('autoIndex', false);
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.ok(hello.setName || hello.msg === 'isdbgrid', 'replica-set/sharded transaction support is required');

    await FinancialLedgerIdentity.createIndexes();
    await FeeLedgerV2.createIndexes();

    const db = mongoose.connection.db;
    const studentCollection = db.collection('students');
    const sessionCollection = db.collection('academicsessions');
    const studentA = new mongoose.Types.ObjectId();
    const studentB = new mongoose.Types.ObjectId();
    const academicSession = new mongoose.Types.ObjectId();
    ownedStudentIds = [studentA, studentB];
    ownedSessionId = academicSession;
    const now = new Date();
    await studentCollection.insertMany([
      { _id: studentA, fullName: 'Phase 05.3 Integration A', admissionNumber: 'P053-A-' + studentA.toString(), rollNumber: 'P053-A', gender: 'Other', dob: new Date('2015-01-01'), className: 'Test', status: 'Active' },
      { _id: studentB, fullName: 'Phase 05.3 Integration B', admissionNumber: 'P053-B-' + studentB.toString(), rollNumber: 'P053-B', gender: 'Other', dob: new Date('2015-01-01'), className: 'Test', status: 'Active' },
    ]);
    await sessionCollection.insertOne({
      _id: academicSession, instituteKey: 'phase05_3_test', sessionName: '2099-2100',
      startDate: new Date('2099-04-01'), endDate: new Date('2100-03-31'),
      isActive: false, status: 'PLANNED', feeCollectionEnabled: false, createdAt: now, updatedAt: now,
    });

    const concurrent = await Promise.allSettled([
      identityService.createV2Ledger({
        instituteKey: 'phase05_3_test', studentId: studentA, academicSessionId: academicSession,
        billingAuthority: 'NONE',
      }),
      identityService.createV2Ledger({
        instituteKey: 'phase05_3_test', studentId: studentA, academicSessionId: academicSession,
        billingAuthority: 'NONE',
      }),
    ]);
    assert.equal(concurrent.filter((row) => row.status === 'fulfilled').length, 1);
    assert.equal(await FinancialLedgerIdentity.countDocuments({ instituteKey: 'phase05_3_test', student: studentA, academicSession }), 1);
    assert.equal(await FeeLedgerV2.countDocuments({ instituteKey: 'phase05_3_test', studentId: studentA, academicSession }), 1);
    assert.equal(await FinancialLedgerIdentity.countDocuments({ instituteKey: 'phase05_3_test', student: studentA, academicSession, billingAuthority: 'PRIMARY' }), 0);

    const session = await mongoose.startSession();
    try {
      await assert.rejects(session.withTransaction(async () => {
        await identityService.createV2LedgerInSession({
          instituteKey: 'phase05_3_test', studentId: studentB, academicSessionId: academicSession,
          createdBy: null, billingAuthority: 'NONE', session,
        });
        throw new Error('intentional integration rollback');
      }), /intentional integration rollback/);
    } finally {
      await session.endSession();
    }
    assert.equal(await FinancialLedgerIdentity.countDocuments({ instituteKey: 'phase05_3_test', student: studentB, academicSession }), 0);
    assert.equal(await FeeLedgerV2.countDocuments({ instituteKey: 'phase05_3_test', studentId: studentB, academicSession }), 0);
  } finally {
    if (mongoose.connection.readyState) {
      // Delete only records created by this test; never drop the isolated database.
      const db = mongoose.connection.db;
      if (ownedStudentIds.length) {
        await Promise.all([
          db.collection('financialledgeridentities').deleteMany({ student: { $in: ownedStudentIds }, instituteKey: 'phase05_3_test' }),
          db.collection('feeledgerv2').deleteMany({ studentId: { $in: ownedStudentIds }, instituteKey: 'phase05_3_test' }),
          db.collection('feeledgers').deleteMany({ studentId: { $in: ownedStudentIds } }),
          db.collection('feetransactions').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('paymentallocations').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('feewaivers').deleteMany({ studentId: { $in: ownedStudentIds } }),
          db.collection('feesettlements').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('feeauditlogs').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('paymentreversals').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('billingauthorityevents').deleteMany({ student: { $in: ownedStudentIds } }),
          db.collection('students').deleteMany({ _id: { $in: ownedStudentIds } }),
        ]);
      }
      if (ownedSessionId) await db.collection('academicsessions').deleteOne({ _id: ownedSessionId, instituteKey: 'phase05_3_test' });
      await mongoose.disconnect();
    }
    if (previousFlag == null) delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
    else process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = previousFlag;
  }
});