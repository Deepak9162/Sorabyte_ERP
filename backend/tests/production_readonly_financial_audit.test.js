const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  REQUIRED_INDEXES,
  compareIndex,
  validateConfig,
  validateConnectionState,
  duplicateCount,
} = require('../scripts/productionFinancialAuditCore');
const { runAudit } = require('../scripts/production_readonly_financial_audit');

const validEnv = () => ({
  PRODUCTION_FINANCIAL_AUDIT_URI: 'mongodb://audit_user:a_secret@db.example.test:27017/little_flower_school_erp?replicaSet=rs0&tls=true&authSource=admin',
  PRODUCTION_FINANCIAL_AUDIT_DB: 'little_flower_school_erp',
  PRODUCTION_FINANCIAL_AUDIT_DB_ALLOWLIST: 'little_flower_school_erp,another_school_db',
  PRODUCTION_FINANCIAL_AUDIT_READ_ONLY: 'true',
  PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID: 'CHG-2026-0007',
  PRODUCTION_FINANCIAL_AUDIT_ALLOW_REMOTE: 'true',
  PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL: 'SEC-APPROVAL-91',
});

test('production audit rejects a URI whose database differs from the approved target', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_URI = env.PRODUCTION_FINANCIAL_AUDIT_URI.replace('/little_flower_school_erp?', '/wrong_db?');
  assert.throws(() => validateConfig(env), /URI database name does not exactly match/);
});

test('production audit rejects a missing database allowlist', () => {
  const env = validEnv();
  delete env.PRODUCTION_FINANCIAL_AUDIT_DB_ALLOWLIST;
  assert.throws(() => validateConfig(env), /DB_ALLOWLIST is required/);
});

test('production audit rejects whitespace-only approval and database values', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID = '       ';
  assert.throws(() => validateConfig(env), /APPROVAL_ID is required/);
  const second = validEnv();
  second.PRODUCTION_FINANCIAL_AUDIT_DB = '   ';
  assert.throws(() => validateConfig(second), /DB is required/);
});

test('production audit rejects an empty authSource', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_URI = env.PRODUCTION_FINANCIAL_AUDIT_URI.replace('authSource=admin', 'authSource=%20%20');
  assert.throws(() => validateConfig(env), /non-empty authSource/);
});

test('production audit rejects whitespace-only remote approval', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL = '       ';
  assert.throws(() => validateConfig(env), /REMOTE_APPROVAL is required/);
});

test('production audit rejects unapproved user and role administration privileges', () => {
  for (const action of ['createUser', 'updateUser', 'createRole', 'updateRole', 'dropRole', 'grantRole', 'revokeRole', 'anyAction', 'anyResource']) {
    assert.throws(() => validateConnectionState(
      { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ actions: ['find', action] }] } },
      { setName: 'rs0' },
      { version: '8.0.13' },
    ), /unapproved privileges/);
  }
});

test('production audit rejects wildcard and cluster-scoped privilege resources', () => {
  for (const resource of [{ anyResource: true }, { cluster: true }]) {
    assert.throws(() => validateConnectionState(
      { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ resource, actions: ['find'] }] } },
      { setName: 'rs0' },
      { version: '8.0.13' },
    ), /broad resource privileges/);
  }
});

test('production audit rejects privileges outside the approved database scope', () => {
  assert.throws(() => validateConnectionState(
    { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ resource: { db: 'another_school', collection: '' }, actions: ['find'] }] } },
    { setName: 'rs0' },
    { version: '8.0.13' },
    'approved_school',
  ), /not scoped to the approved database/);
});

test('production audit accepts only the exact read actions required by the runner', () => {
  assert.equal(validateConnectionState(
    { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ actions: ['find', 'listCollections', 'listIndexes'] }] } },
    { setName: 'rs0' },
    { version: '8.0.13' },
  ).readOnlyPrivilegesVerified, true);
});

test('audit runner validates security before listing collections', async () => {
  let collectionListingAttempted = false;
  const db = {
    databaseName: 'approved_db',
    admin: () => ({ command: async (command) => {
      if (command.connectionStatus) return { authInfo: { authenticatedUsers: [], authenticatedUserPrivileges: [] } };
      if (command.hello) return { setName: 'rs0' };
      if (command.buildInfo) return { version: '8.0.13' };
      throw new Error('unexpected');
    } }),
    listCollections: () => { collectionListingAttempted = true; throw new Error('must not list'); },
  };
  await assert.rejects(runAudit(db, db.admin(), 'approved_db'), /not authenticated/);
  assert.equal(collectionListingAttempted, false);
});

test('audit runner failure output never serializes sensitive driver error details', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/production_readonly_financial_audit.js'), 'utf8');
  assert.match(source, /sensitive details suppressed/);
  assert.doesNotMatch(source, /error\.message|error\.stack/);
});

test('production audit rejects an approved database not in the allowlist', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_DB = 'unapproved_school';
  assert.throws(() => validateConfig(env), /not present in the exact database allowlist/);
});

test('production audit requires explicit read-only mode', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_READ_ONLY = 'false';
  assert.throws(() => validateConfig(env), /READ_ONLY must be explicitly true/);
});

test('production audit requires a change approval identifier', () => {
  const env = validEnv();
  delete env.PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID;
  assert.throws(() => validateConfig(env), /APPROVAL_ID is required/);
});

test('production audit refuses a non-loopback target without secure remote approval', () => {
  const env = validEnv();
  delete env.PRODUCTION_FINANCIAL_AUDIT_ALLOW_REMOTE;
  delete env.PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL;
  assert.throws(() => validateConfig(env), /Non-loopback audit target requires explicit remote approval/);
});

test('production audit requires TLS on remote targets', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_URI = env.PRODUCTION_FINANCIAL_AUDIT_URI.replace('&tls=true', '');
  assert.throws(() => validateConfig(env), /must explicitly enable TLS/);
});

test('production audit requires explicit authSource', () => {
  const env = validEnv();
  env.PRODUCTION_FINANCIAL_AUDIT_URI = env.PRODUCTION_FINANCIAL_AUDIT_URI.replace('&authSource=admin', '');
  assert.throws(() => validateConfig(env), /authSource explicitly/);
});

test('production audit accepts a remote target only with explicit approval safeguards', () => {
  const config = validateConfig(validEnv());
  assert.equal(config.isLoopback, false);
  assert.equal(config.databaseName, 'little_flower_school_erp');
});

test('production audit rejects unauthenticated MongoDB connection', () => {
  assert.throws(() => validateConnectionState(
    { authInfo: { authenticatedUsers: [], authenticatedUserPrivileges: [] } },
    { setName: 'rs0' },
    { version: '8.0.13' },
  ), /not authenticated/);
});

test('production audit rejects an identity with write-capable MongoDB privileges', () => {
  assert.throws(() => validateConnectionState(
    { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ actions: ['find', 'update'] }] } },
    { setName: 'rs0' },
    { version: '8.0.13' },
  ), /unapproved privileges/);
});

test('production audit rejects unknown or standalone topology', () => {
  assert.throws(() => validateConnectionState(
    { authInfo: { authenticatedUsers: [{ user: 'audit', db: 'admin' }], authenticatedUserPrivileges: [{ actions: ['find'] }] } },
    { isWritablePrimary: true },
    { version: '8.0.13' },
  ), /topology is unidentified/);
});

test('FeeLedger runtime prerequisite is exact and mismatches are detected', () => {
  const expected = REQUIRED_INDEXES.feeledgers.find((index) => index.name === 'uq_fee_ledger_student_session_v2');
  assert.deepEqual(expected.key, { academicSession: 1, studentId: 1 });
  assert.equal(expected.unique, true);
  assert.deepEqual(expected.partialFilterExpression, { academicSession: { $type: 'objectId' } });
  assert.equal(compareIndex([{
    name: expected.name, key: expected.key, unique: true,
    partialFilterExpression: expected.partialFilterExpression,
  }], expected).status, 'MATCH');
  assert.equal(compareIndex([{
    name: expected.name, key: { studentId: 1, academicSession: 1 }, unique: true,
    partialFilterExpression: expected.partialFilterExpression,
  }], expected).status, 'MISMATCH');
  assert.equal(compareIndex([{
    name: expected.name, key: expected.key, unique: false,
    partialFilterExpression: expected.partialFilterExpression,
  }], expected).status, 'MISMATCH');
  assert.equal(compareIndex([{
    name: expected.name, key: expected.key, unique: true,
    partialFilterExpression: null,
  }], expected).status, 'MISMATCH');
  assert.equal(compareIndex([], expected).status, 'MISSING');
});

test('duplicate group count is reported without returning duplicate keys or documents', () => {
  assert.equal(duplicateCount([{ count: 2 }, { count: 3 }]), 5);
});

test('read-only audit runner reports historical anomalies and never invokes write-capable collection methods', async () => {
  const allowedMethods = new Set(['indexes', 'countDocuments', 'aggregate']);
  const operations = [];
  const collection = new Proxy({}, {
    get(_target, property) {
      if (!allowedMethods.has(property)) throw new Error('Unexpected non-read-only collection operation: ' + String(property));
      return (...args) => {
        operations.push(String(property));
        if (property === 'indexes') return [];
        if (property === 'countDocuments') return 0;
        if (property === 'aggregate') return { toArray: async () => [{ count: 2 }] };
        throw new Error('Unexpected operation');
      };
    },
  });
  const names = [
    'feeledgers', 'feetransactions', 'financialledgeridentities', 'feeledgerv2',
    'billingauthorityevents', 'feewaivers', 'feesettlements', 'paymentallocations',
    'students',
  ];
  const db = {
    databaseName: 'approved_test_db',
    admin: () => ({
      command: async (command) => {
        if (command.connectionStatus) return {
          authInfo: {
            authenticatedUsers: [{ user: 'audit', db: 'admin' }],
            authenticatedUserPrivileges: [{ resource: { db: 'approved_test_db', collection: '' }, actions: ['find', 'listCollections', 'listIndexes'] }],
          },
        };
        if (command.hello) return { setName: 'rs-audit' };
        if (command.buildInfo) return { version: '8.0.13' };
        throw new Error('Unexpected admin command');
      },
    }),
    listCollections: (filter) => ({
      hasNext: async () => names.includes(filter.name),
      toArray: async () => names.map((name) => ({ name })),
    }),
    collection: () => collection,
  };
  const report = await runAudit(db, db.admin(), 'approved_test_db');
  assert.equal(report.historicalAnomalies.orphanLedgerCount, 2);
  assert.equal(report.historicalAnomalies.orphanTransactionCount, 2);
  assert.equal(report.historicalAnomalies.negativePendingCount, 0);
  assert.equal(report.duplicatePreflight.identityVersion, 2);
  const runtimeIndex = report.indexReadiness.feeledgers.indexes.find((row) => row.name === 'uq_fee_ledger_student_session_v2');
  assert.equal(runtimeIndex.status, 'MISSING');
  assert.equal(runtimeIndex.runtimeDependency, true);
  assert.equal(report.readOnly, true);
  assert.ok(operations.every((method) => allowedMethods.has(method)));
  assert.ok(!operations.some((method) => /insert|update|delete|create|drop|replace/i.test(method)));
});

test('read-only audit refuses a database-name mismatch before querying collections', async () => {
  let queried = false;
  const db = {
    databaseName: 'wrong_db',
    listCollections: () => { queried = true; throw new Error('must not query'); },
  };
  await assert.rejects(runAudit(db, {}, 'approved_db'), /does not match the approved database name/);
  assert.equal(queried, false);
});

test('audit runner source contains no write APIs, index creation or database-drop operations', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/production_readonly_financial_audit.js'), 'utf8');
  assert.doesNotMatch(source, /\.insertOne\s*\(|\.insertMany\s*\(|\.updateOne\s*\(|\.updateMany\s*\(|\.deleteOne\s*\(|\.deleteMany\s*\(|\.replaceOne\s*\(|\.createIndex(?:es)?\s*\(|\.syncIndexes\s*\(|\.createCollection\s*\(|\.dropDatabase\s*\(/);
});
