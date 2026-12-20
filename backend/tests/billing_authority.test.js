const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BillingAuthorityEvent = require('../models/BillingAuthorityEvent');
const FinancialLedgerIdentity = require('../models/FinancialLedgerIdentity');
const authorityService = require('../services/billingAuthorityService');

const id = () => new mongoose.Types.ObjectId();

test('billing authority routes are admin protected and expose preview, transition and history', () => {
  const router = require('../routes/billingAuthorityRoutes');
  const { isAdmin } = require('../middleware/auth');
  const paths = router.stack.filter(layer => layer.route).map(layer => layer.route.path);
  for (const path of ['/overview', '/eligibility/preview', '/legacy/register/preview', '/legacy/register', '/history', '/transition/preview', '/transition']) {
    assert.ok(paths.includes(path), 'missing billing authority route ' + path);
  }
  const response = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let teacherPassed = false;
  isAdmin({ user: { role: 'teacher' } }, response, () => { teacherPassed = true; });
  assert.equal(teacherPassed, false);
  assert.equal(response.statusCode, 403);
  let adminPassed = false;
  isAdmin({ user: { role: 'admin' } }, response, () => { adminPassed = true; });
  assert.equal(adminPassed, true);
});

test('BillingAuthorityEvent requires actor, reason and explicit previous/new states', async () => {
  const event = new BillingAuthorityEvent({
    identity: id(), instituteKey: 'default', student: id(), academicSession: id(),
    eventType: 'AUTHORITY_ASSIGNED', previousAuthority: 'NONE', newAuthority: 'PRIMARY',
    previousLifecycle: 'ACTIVE', newLifecycle: 'ACTIVE', effectiveAt: new Date(),
  });
  await assert.rejects(event.validate(), /actor|reason/);
});

test('historical authority must be read-only or closed', async () => {
  const identity = new FinancialLedgerIdentity({
    instituteKey: 'default', student: id(), academicSession: id(),
    ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger', ledgerDocumentId: id(),
    identityKey: 'legacy', billingAuthority: 'HISTORICAL', lifecycleStatus: 'ACTIVE',
  });
  await assert.rejects(identity.validate());
});

test('BillingAuthorityEvent rejects unsupported authority and lifecycle states', async () => {
  const event = new BillingAuthorityEvent({
    identity: id(), instituteKey: 'default', student: id(), academicSession: id(),
    eventType: 'AUTHORITY_ASSIGNED', previousAuthority: 'DISABLED', newAuthority: 'PRIMARY',
    previousLifecycle: 'ACTIVE', newLifecycle: 'ACTIVE', effectiveAt: new Date(),
    actor: id(), reason: 'Approved cutover',
  });
  await assert.rejects(event.validate());
});

test('FinancialLedgerIdentity does not allow PRIMARY without active lifecycle and effective date', async () => {
  const identity = new FinancialLedgerIdentity({
    instituteKey: 'default', student: id(), academicSession: id(),
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2', ledgerDocumentId: id(),
    identityKey: 'test', billingAuthority: 'PRIMARY', lifecycleStatus: 'READ_ONLY',
  });
  await assert.rejects(identity.validate());
});

test('new V2 ledger creation cannot assign PRIMARY outside the audited authority workflow', async () => {
  const identityService = require('../services/financialLedgerIdentityService');
  const previous = process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
  process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = 'true';
  try {
    await assert.rejects(
      identityService.createV2Ledger({ studentId: id(), academicSessionId: id(), billingAuthority: 'PRIMARY', billingEffectiveFrom: new Date() }),
      (error) => error.code === 'INVALID_BILLING_AUTHORITY'
    );
  } finally {
    if (previous == null) delete process.env.FEE_V2_FINANCIAL_WRITES_ENABLED;
    else process.env.FEE_V2_FINANCIAL_WRITES_ENABLED = previous;
  }
});

test('V2 payment and relief require an ACTIVE V2 PRIMARY identity', () => {
  const assertPrimary = authorityService.assertPrimaryAuthority;
  assert.equal(assertPrimary({ ledgerVersion: 'V2_PAISE', billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE' }, 'V2_PAISE'), true);
  for (const identity of [
    null,
    { ledgerVersion: 'V2_PAISE', billingAuthority: 'NONE', lifecycleStatus: 'ACTIVE' },
    { ledgerVersion: 'V2_PAISE', billingAuthority: 'HISTORICAL', lifecycleStatus: 'READ_ONLY' },
    { ledgerVersion: 'LEGACY_RUPEES', billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE' },
  ]) assert.throws(() => assertPrimary(identity, 'V2_PAISE'), (error) => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
});

test('legacy billing remains compatible without an identity, but registered identities require legacy PRIMARY', () => {
  assert.equal(authorityService.assertLegacyAuthorityState([]), true);
  assert.equal(authorityService.assertLegacyAuthorityState([{
    ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger',
    billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE',
  }]), true);
  assert.throws(() => authorityService.assertLegacyAuthorityState([{
    ledgerVersion: 'LEGACY_RUPEES', ledgerModel: 'FeeLedger',
    billingAuthority: 'HISTORICAL', lifecycleStatus: 'READ_ONLY',
  }]), (error) => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
  assert.throws(() => authorityService.assertLegacyAuthorityState([{
    ledgerVersion: 'V2_PAISE', ledgerModel: 'FeeLedgerV2',
    billingAuthority: 'PRIMARY', lifecycleStatus: 'ACTIVE',
  }]), (error) => error.code === 'BILLING_AUTHORITY_NOT_ACTIVE');
});

test('BillingAuthorityEvent records a request id and blocks ordinary update/delete APIs', async () => {
  const event = new BillingAuthorityEvent({
    identity: id(), instituteKey: 'default', student: id(), academicSession: id(),
    eventType: 'AUTHORITY_ASSIGNED', previousAuthority: 'NONE', newAuthority: 'PRIMARY',
    previousLifecycle: 'ACTIVE', newLifecycle: 'ACTIVE', effectiveAt: new Date(),
    actor: id(), reason: 'Approved transition', requestId: 'authority-request-123',
  });
  await event.validate();
  const indexes = BillingAuthorityEvent.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.requestId === 1 && options.unique && options.partialFilterExpression));
  await assert.rejects(BillingAuthorityEvent.updateOne({}, { $set: { reason: 'tampered' } }).exec(), /append-only/);
  await assert.rejects(BillingAuthorityEvent.deleteMany({}).exec(), /append-only/);
});

test('authority writes fail closed when transaction-capable database is unavailable', async () => {
  const previous = mongoose.connection.readyState;
  try {
    mongoose.connection.readyState = 0;
    await assert.rejects(authorityService.assertTransactions(), (error) => error.code === 'DB_UNAVAILABLE');
  } finally {
    mongoose.connection.readyState = previous;
  }
});
