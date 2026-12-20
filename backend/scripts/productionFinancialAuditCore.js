const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

const REQUIRED_INDEXES = {
  feeledgers: [
    { name: 'studentId_1_academicYear_1', key: { studentId: 1, academicYear: 1 }, unique: true, partialFilterExpression: null, preserve: true },
    { name: 'uq_fee_ledger_student_session_v2', key: { academicSession: 1, studentId: 1 }, unique: true, partialFilterExpression: { academicSession: { $type: 'objectId' } }, preserve: true, runtime: true },
  ],
  paymentallocations: [
    { name: 'uq_payment_allocation_per_transaction_item', key: { paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }, unique: true, partialFilterExpression: null, preserve: true },
    { name: 'ledgerIdentity_1', key: { ledgerIdentity: 1 }, unique: false, partialFilterExpression: null },
    { name: 'uq_payment_allocation_identity_item', key: { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, unique: true, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
    { name: 'ix_payment_allocation_identity_item_status', key: { ledgerIdentity: 1, feeItemKey: 1, status: 1 }, unique: false, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
  ],
  financialledgeridentities: [
    { name: 'uq_financial_ledger_identity_version', key: { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }, unique: true, partialFilterExpression: null },
    { name: 'uq_financial_ledger_primary_billing_authority', key: { instituteKey: 1, student: 1, academicSession: 1 }, unique: true, partialFilterExpression: { billingAuthority: 'PRIMARY' } },
    { name: 'uq_financial_ledger_target_document', key: { ledgerModel: 1, ledgerDocumentId: 1 }, unique: true, partialFilterExpression: null },
    { name: 'ix_financial_ledger_session_status_version', key: { instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }, unique: false, partialFilterExpression: null },
  ],
  feeledgerv2: [
    { name: 'uq_fee_ledger_v2_student_session', key: { instituteKey: 1, studentId: 1, academicSession: 1 }, unique: true, partialFilterExpression: null },
    { name: 'uq_fee_ledger_v2_identity', key: { ledgerIdentity: 1 }, unique: true, partialFilterExpression: null },
    { name: 'ix_fee_ledger_v2_student_session_item', key: { studentId: 1, academicSession: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 }, unique: false, partialFilterExpression: null },
  ],
  billingauthorityevents: [
    { name: 'ix_billing_authority_event_identity_date', key: { identity: 1, createdAt: -1 }, unique: false, partialFilterExpression: null },
    { name: 'uq_billing_authority_event_request_id', key: { requestId: 1 }, unique: true, partialFilterExpression: { requestId: { $type: 'string', $gt: '' } } },
  ],
  feewaivers: [
    { name: 'uq_fee_waiver_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
    { name: 'uq_fee_waiver_pending_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'PENDING' } },
    { name: 'uq_fee_waiver_draft_scope', key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, unique: true, partialFilterExpression: { amountUnit: 'PAISE', approvalStatus: 'DRAFT' } },
    { name: 'ix_fee_waiver_ledger_identity', key: { ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }, unique: false, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
  ],
  feesettlements: [
    { name: 'uq_fee_settlement_request_idempotency', key: { requestIdempotencyKey: 1 }, unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: 'string', $gt: '' } } },
    { name: 'ledgerIdentity_1', key: { ledgerIdentity: 1 }, unique: false, partialFilterExpression: null },
    { name: 'ix_fee_settlement_ledger_identity', key: { ledgerIdentity: 1, status: 1, createdAt: -1 }, unique: false, partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } },
  ],
};

const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
};
const same = (left, right) => JSON.stringify(stable(left ?? null)) === JSON.stringify(stable(right ?? null));

function compareIndex(actualIndexes, expected) {
  const actual = (actualIndexes || []).find((item) => item.name === expected.name);
  if (!actual) return { name: expected.name, status: 'MISSING' };
  const keyMatch = JSON.stringify(actual.key) === JSON.stringify(expected.key);
  const uniqueMatch = Boolean(actual.unique) === Boolean(expected.unique);
  const partialMatch = same(actual.partialFilterExpression, expected.partialFilterExpression);
  return {
    name: expected.name,
    status: keyMatch && uniqueMatch && partialMatch ? 'MATCH' : 'MISMATCH',
    keyMatch,
    uniqueMatch,
    partialFilterMatch: partialMatch,
  };
}

function validateConfig(env = process.env) {
  const required = (key) => {
    const value = env[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(key + ' is required and must not be blank');
    return value.trim();
  };
  const uri = required('PRODUCTION_FINANCIAL_AUDIT_URI');
  const approvedDb = required('PRODUCTION_FINANCIAL_AUDIT_DB');
  const allowlist = required('PRODUCTION_FINANCIAL_AUDIT_DB_ALLOWLIST').split(',').map((x) => x.trim()).filter(Boolean);
  if (!allowlist.length) throw new Error('PRODUCTION_FINANCIAL_AUDIT_DB_ALLOWLIST is required');
  if (!allowlist.includes(approvedDb)) throw new Error('Approved database is not present in the exact database allowlist');
  if (env.PRODUCTION_FINANCIAL_AUDIT_READ_ONLY !== 'true') throw new Error('PRODUCTION_FINANCIAL_AUDIT_READ_ONLY must be explicitly true');
  const approvalId = required('PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID');
  if (approvalId.length < 6) throw new Error('PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID must contain at least 6 non-whitespace characters');
  let parsed;
  try { parsed = new URL(uri); } catch (_) { throw new Error('Audit URI is invalid'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) throw new Error('Audit URI must use MongoDB protocol');
  const uriDb = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!uriDb || uriDb !== approvedDb) throw new Error('URI database name does not exactly match PRODUCTION_FINANCIAL_AUDIT_DB');
  if (!parsed.username.trim() || !parsed.password.trim()) throw new Error('Audit URI must use an authenticated read-only database identity');
  if (!parsed.searchParams.get('authSource')?.trim()) throw new Error('Audit URI must specify a non-empty authSource explicitly');
  const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname.replace(/^\[|\]$/g, ''));
  const tlsEnabled = parsed.protocol === 'mongodb+srv:' ||
    parsed.searchParams.get('tls') === 'true' || parsed.searchParams.get('ssl') === 'true';
  if (!isLoopback && !tlsEnabled) throw new Error('Remote audit URI must explicitly enable TLS');
  if (!isLoopback) {
    if (env.PRODUCTION_FINANCIAL_AUDIT_ALLOW_REMOTE !== 'true') throw new Error('Non-loopback audit target requires explicit remote approval safeguards');
    const remoteApproval = required('PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL');
    if (remoteApproval.length < 6) throw new Error('PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL must contain at least 6 non-whitespace characters');
  }
  return { uri, databaseName: approvedDb, approvalId, isLoopback };
}

function validateConnectionState(connectionStatus, hello, buildInfo, expectedDatabaseName) {
  const users = connectionStatus?.authInfo?.authenticatedUsers || [];
  if (!users.length) throw new Error('MongoDB connection is not authenticated; refusing audit');
  const privileges = connectionStatus?.authInfo?.authenticatedUserPrivileges;
  if (!Array.isArray(privileges) || !privileges.length) throw new Error('MongoDB read-only privileges could not be verified');
  // Fail closed: only the exact read actions used by this runner are accepted.
  const allowedActions = new Set(['find', 'listCollections', 'listIndexes']);
  const grantedActions = privileges.flatMap((entry) => {
    const resource = entry.resource || {};
    if (resource.anyResource === true || resource.cluster === true) {
      throw new Error('MongoDB audit identity has broad resource privileges; refusing audit');
    }
    if (expectedDatabaseName && (resource.db !== expectedDatabaseName || (resource.collection || '') !== '')) {
      throw new Error('MongoDB audit identity privileges are not scoped to the approved database; refusing audit');
    }
    return entry.actions || [];
  });
  if (grantedActions.some((action) => !allowedActions.has(action))) {
    throw new Error('MongoDB audit identity has unapproved privileges; refusing audit');
  }
  if (!grantedActions.includes('find')) throw new Error('MongoDB audit identity lacks read/find privilege');
  if (!hello?.setName && hello?.msg !== 'isdbgrid') throw new Error('MongoDB topology is unidentified or is not a replica set/sharded cluster');
  if (!buildInfo?.version) throw new Error('MongoDB server version could not be identified');
  return {
    authenticated: true,
    readOnlyPrivilegesVerified: true,
    topology: hello.msg === 'isdbgrid' ? 'SHARDED_CLUSTER' : 'REPLICA_SET',
    replicaSet: hello.setName || null,
    version: buildInfo.version,
  };
}

function duplicateCount(rows) {
  return (rows || []).reduce((total, row) => total + Number(row.count || 0), 0);
}

module.exports = { REQUIRED_INDEXES, compareIndex, validateConfig, validateConnectionState, duplicateCount };
