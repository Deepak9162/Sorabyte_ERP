const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const uri = process.env.PHASE_05_5_REPLICA_SET_URI || '';
const databaseName = 'lbs_phase05_5_test';
let skipReason = 'NOT RUN: configure PHASE_05_5_REPLICA_SET_URI for an isolated localhost replica-set database named ' + databaseName;
try {
  const parsed = new URL(uri);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) || dbName !== databaseName) {
    skipReason = 'NOT RUN: PHASE_05_5_REPLICA_SET_URI must use loopback and database ' + databaseName;
  } else skipReason = false;
} catch (_) {}

const AcademicSession = require('../models/AcademicSession');
const FeeLedger = require('../models/FeeLedger');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const FeeLedgerV2 = require('../models/FeeLedgerV2');
const BillingAuthorityEvent = require('../models/BillingAuthorityEvent');
const FeeWaiver = require('../models/FeeWaiver');
const FeeSettlement = require('../models/FeeSettlement');
const PaymentAllocation = require('../models/PaymentAllocation');
const Student = require('../models/Student');
const service = require('../services/billingAuthorityService');
const paymentService = require('../services/feePaymentV2Service');
const reliefService = require('../services/feeReliefV2Service');
const id = () => new mongoose.Types.ObjectId();
const admin = () => ({ _id: id(), role: 'admin', instituteKey: 'phase05_5_test' });

test.before(async () => {
  if (skipReason) return;
  await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 5000 });
  mongoose.set('autoIndex', false);
  const db = mongoose.connection.db;
  if (db.databaseName !== databaseName) throw new Error('Refusing non-test database');
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('NOT RUN: MongoDB replica-set transaction support is unavailable');
  await Promise.all([
    FinancialLedgerIdentity.createIndexes(),
    FeeLedger.createIndexes(),
    FeeLedgerV2.createIndexes(),
    BillingAuthorityEvent.createIndexes(),
    FeeWaiver.createIndexes(),
    FeeSettlement.createIndexes(),
    PaymentAllocation.createIndexes(),
  ]);
});

test.after(async () => {
  if (mongoose.connection.readyState) await mongoose.disconnect();
});

async function withV2Fixture(callback, { authority = 'NONE' } = {}) {
  const suffix = id().toString();
  const studentId = id();
  const sessionId = id();
  const identityId = id();
  const ledgerId = id();
  const actor = admin();
  const now = new Date();
  await Student.collection.insertOne({
    _id: studentId, fullName: 'Phase 05.5 isolated test student', admissionNumber: 'P055-' + suffix,
    className: 'TEST', status: 'Active', instituteKey: 'phase05_5_test', createdAt: now, updatedAt: now,
  });
  await AcademicSession.create({
    _id: sessionId, instituteKey: 'phase05_5_test', sessionName: '2098-2099-' + suffix.slice(-5),
    startDate: new Date('2098-04-01'), endDate: new Date('2099-03-31'),
    status: 'PLANNED', isActive: false, feeCollectionEnabled: false,
  });
  await FinancialLedgerIdentity.create({
    _id: identityId, instituteKey: 'phase05_5_test', student: studentId, academicSession: sessionId,
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: ledgerId,
    identityKey: 'phase05_5_test:' + studentId + ':' + sessionId + ':V2_PAISE',
    lifecycleStatus: 'ACTIVE', billingAuthority: authority,
    billingEffectiveFrom: authority === 'PRIMARY' ? new Date('2098-04-01') : null,
  });
  await FeeLedgerV2.create({
    _id: ledgerId, ledgerIdentity: identityId, instituteKey: 'phase05_5_test',
    studentId, academicSession: sessionId, financialSchemaVersion: 2, amountUnit: 'PAISE',
    feeItems: [], totalFeePaise: 0, totalPaidPaise: 0, totalDiscountPaise: 0,
    totalWaivedPaise: 0, outstandingPaise: 0,
  });
  const fixture = { studentId, sessionId, identityId, ledgerId, actor, now };
  try { await callback(fixture); }
  finally {
    const db = mongoose.connection.db;
    await Promise.all([
      db.collection('billingauthorityevents').deleteMany({ identity: identityId }),
      db.collection('feeledgerv2').deleteOne({ _id: ledgerId, ledgerIdentity: identityId }),
      db.collection('financialledgeridentities').deleteOne({ _id: identityId, instituteKey: 'phase05_5_test' }),
      db.collection('students').deleteOne({ _id: studentId }),
      db.collection('academicsessions').deleteOne({ _id: sessionId, instituteKey: 'phase05_5_test' }),
    ]);
  }
}

const transition = (f, operation, requestId, effectiveAt = new Date(Date.now() + 1000)) => service.transitionAuthority({
  identityId: f.identityId, operation, effectiveAt, reason: 'Phase 05.5 verified integration transition',
  requestId, user: f.actor,
});

test('partial unique indexes exclude null legacy keys but reject duplicate in-scope keys', { skip: skipReason }, async () => {
  const db = mongoose.connection.db;
  const waiverIds = [id(), id(), id(), id()];
  const settlementIds = [id(), id(), id(), id()];
  const allocationIds = [id(), id(), id(), id()];
  const transactionId = id();
  const identityId = id();
  const studentId = id();
  const sessionId = id();
  try {
    await db.collection('feewaivers').insertMany([
      { _id: waiverIds[0], studentId, academicYear: 'legacy', requestIdempotencyKey: null },
      { _id: waiverIds[1], studentId, academicYear: 'legacy' },
    ]);
    await db.collection('feewaivers').insertOne({ _id: waiverIds[2], studentId, academicYear: 'test', requestIdempotencyKey: 'phase05_5_unique_waiver' });
    await assert.rejects(
      db.collection('feewaivers').insertOne({ _id: waiverIds[3], studentId, academicYear: 'test', requestIdempotencyKey: 'phase05_5_unique_waiver' }),
      error => error.code === 11000
    );

    await db.collection('feesettlements').insertMany([
      { _id: settlementIds[0], student: studentId, academicSession: sessionId, requestIdempotencyKey: null },
      { _id: settlementIds[1], student: studentId, academicSession: sessionId },
    ]);
    await db.collection('feesettlements').insertOne({ _id: settlementIds[2], student: studentId, academicSession: sessionId, requestIdempotencyKey: 'phase05_5_unique_settlement' });
    await assert.rejects(
      db.collection('feesettlements').insertOne({ _id: settlementIds[3], student: studentId, academicSession: sessionId, requestIdempotencyKey: 'phase05_5_unique_settlement' }),
      error => error.code === 11000
    );

    await db.collection('paymentallocations').insertMany([
      { _id: allocationIds[0], paymentTransaction: transactionId, student: studentId, academicSession: sessionId, feeItemKey: 'legacy-item' },
      { _id: allocationIds[1], paymentTransaction: id(), student: studentId, academicSession: sessionId, feeItemKey: 'legacy-item' },
    ]);
    await db.collection('paymentallocations').insertOne({
      _id: allocationIds[2], paymentTransaction: transactionId, student: studentId, academicSession: sessionId,
      ledgerIdentity: identityId, feeItemKey: 'v2-item',
    });
    await assert.rejects(
      db.collection('paymentallocations').insertOne({
        _id: allocationIds[3], paymentTransaction: transactionId, student: studentId, academicSession: sessionId,
        ledgerIdentity: identityId, feeItemKey: 'v2-item',
      }),
      error => error.code === 11000
    );
  } finally {
    await Promise.all([
      db.collection('feewaivers').deleteMany({ _id: { $in: waiverIds } }),
      db.collection('feesettlements').deleteMany({ _id: { $in: settlementIds } }),
      db.collection('paymentallocations').deleteMany({ _id: { $in: allocationIds } }),
    ]);
  }
});

test('concurrent PRIMARY assignment creates exactly one authority and one immutable event', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const results = await Promise.allSettled([
      transition(f, 'ASSIGN_PRIMARY', 'assign-' + id()),
      transition(f, 'ASSIGN_PRIMARY', 'assign-' + id()),
    ]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    assert.equal(await FinancialLedgerIdentity.countDocuments({ _id: f.identityId, billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE' }), 1);
    const events = await BillingAuthorityEvent.find({ identity: f.identityId }).lean();
    assert.equal(events.length, 1);
    assert.equal(events[0].previousAuthority, 'NONE');
    assert.equal(events[0].newAuthority, 'PRIMARY');
    assert.ok(events[0].actor && events[0].reason && events[0].effectiveAt && events[0].requestId);
  });
});

test('concurrent authority retirement produces one HISTORICAL READ_ONLY event', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const results = await Promise.allSettled([
      transition(f, 'RETIRE_AUTHORITY', 'retire-' + id()),
      transition(f, 'RETIRE_AUTHORITY', 'retire-' + id()),
    ]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    const current = await FinancialLedgerIdentity.findById(f.identityId).lean();
    assert.equal(current.billingAuthority, 'HISTORICAL');
    assert.equal(current.lifecycleStatus, 'READ_ONLY');
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: f.identityId, eventType: 'AUTHORITY_RETIRED' }), 1);
  }, { authority: 'PRIMARY' });
});

test('authority event insertion failure rolls back identity transition', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const original = BillingAuthorityEvent.create;
    BillingAuthorityEvent.create = async () => { throw new Error('Injected authority event insert failure'); };
    try {
      await assert.rejects(transition(f, 'ASSIGN_PRIMARY', 'rollback-' + id()), /Injected authority event insert failure/);
    } finally { BillingAuthorityEvent.create = original; }
    const current = await FinancialLedgerIdentity.findById(f.identityId).lean();
    assert.equal(current.billingAuthority, 'NONE');
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: f.identityId }), 0);
  });
});

test('failed transition leaves no partial audit event', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    await assert.rejects(transition(f, 'RETIRE_AUTHORITY', 'invalid-' + id()), error => error.code === 'INVALID_AUTHORITY_TRANSITION');
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: f.identityId }), 0);
    assert.equal((await FinancialLedgerIdentity.findById(f.identityId).lean()).billingAuthority, 'NONE');
  });
});

test('cutover eligibility is revalidated inside the transaction before PRIMARY assignment', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const originalAggregate = FeeLedger.aggregate;
    let calls = 0;
    FeeLedger.aggregate = function (...args) {
      calls += 1;
      if (calls === 2) return Promise.resolve([{ _id: f.studentId, count: 2 }]);
      return originalAggregate.apply(this, args);
    };
    try {
      await assert.rejects(
        transition(f, 'ASSIGN_PRIMARY', 'revalidate-' + id()),
        error => error.code === 'CUTOVER_REVALIDATION_FAILED'
      );
    } finally { FeeLedger.aggregate = originalAggregate; }
    assert.equal((await FinancialLedgerIdentity.findById(f.identityId).lean()).billingAuthority, 'NONE');
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: f.identityId }), 0);
  });
});

test('duplicate transition request id is idempotent and does not duplicate the event', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const requestId = 'idempotent-' + id();
    const effectiveAt = new Date(Date.now() + 1000);
    const first = await transition(f, 'ASSIGN_PRIMARY', requestId, effectiveAt);
    const retry = await transition(f, 'ASSIGN_PRIMARY', requestId, effectiveAt);
    assert.equal(String(first._id), String(retry._id));
    assert.equal(await BillingAuthorityEvent.countDocuments({ identity: f.identityId, requestId }), 1);
  });
});

test('READ_ONLY and HISTORICAL V2 identities cannot collect or receive relief', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    await FinancialLedgerIdentity.updateOne({ _id: f.identityId }, { $set: { billingAuthority: 'HISTORICAL', lifecycleStatus: 'READ_ONLY' } });
    const identity = await FinancialLedgerIdentity.findById(f.identityId).lean();
    assert.throws(() => service.assertPrimaryAuthority(identity, 'V2_PAISE'), error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
    await assert.rejects(
      paymentService.previewPayment({
        studentId: String(f.studentId), academicSessionId: String(f.sessionId),
        feeItemKeys: ['not-a-valid-item'], amountPaise: 100, paymentMethod: 'CASH',
      }),
      error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE'
    );
    await assert.rejects(
      reliefService.previewWaiver({
        studentId: String(f.studentId), academicSessionId: String(f.sessionId),
        scopeType: 'SESSION_WIDE', waiverType: 'FULL', reason: 'Historical authority must not receive relief',
      }, f.actor),
      error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE'
    );
  });
});

test('V2 payment and relief previews reject a ledger without ACTIVE PRIMARY authority', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    await assert.rejects(
      paymentService.previewPayment({
        studentId: String(f.studentId), academicSessionId: String(f.sessionId),
        feeItemKeys: ['not-a-valid-item'], amountPaise: 100, paymentMethod: 'CASH',
      }),
      error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE'
    );
    await assert.rejects(
      reliefService.previewWaiver({
        studentId: String(f.studentId), academicSessionId: String(f.sessionId),
        scopeType: 'SESSION_WIDE', waiverType: 'FULL', reason: 'Phase 05.5 blocked preview',
      }, f.actor),
      error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE'
    );
  });
});

test('legacy and V2 billing authority versions cannot authorize each other', { skip: skipReason }, async () => {
  await withV2Fixture(async f => {
    const legacy = {
      ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger',
      billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE',
    };
    assert.equal(service.assertLegacyAuthorityState([legacy]), true);
    const v2 = await FinancialLedgerIdentity.findById(f.identityId).lean();
    assert.throws(() => service.assertPrimaryAuthority(v2, 'V2_PAISE'), error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
    assert.throws(() => service.assertLegacyAuthorityState([v2]), error => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
  });
});
