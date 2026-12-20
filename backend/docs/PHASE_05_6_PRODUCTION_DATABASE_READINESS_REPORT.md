# PHASE 05.6 — Production Database Infrastructure Readiness Report

**Project:** LBS School ERP — Finance & Fee Management
**Phase:** 05.6 — Infrastructure assessment, deployment planning and safety hardening only
**Architecture:** Option C — `FinancialLedgerIdentity` registry + `FeeLedgerV2`
**Assessment date:** 2026-12-20
**Execution boundary:** Local configuration inspection, localhost read-only database audits, isolated localhost replica-set testing and documentation. No staging or production database was accessed.

## Executive summary

Phase 05.6 documents the infrastructure evidence available in the LBS School ERP workspace and defines a controlled future rollout. It does **not** authorize a production migration or index build.

The inspected local school database is MongoDB **8.0.13**, standalone on `localhost:27017`, with no replica-set name and no sharded-cluster response. It is not transaction-capable. Its local service is bound to loopback only. The local connection string has no username/password or TLS/replica-set parameters, and the local server reports no authenticated roles. This describes the local workstation only; it is **not evidence of production security or topology**.

The school database read-only audit reconfirmed:
- 107 legacy rupee FeeLedger records and 103 legacy rupee FeeTransaction records.
- 0 FinancialLedgerIdentity records, 0 FeeLedgerV2 records and no BillingAuthorityEvent collection.
- 10 orphan ledgers, 3 orphan transactions and 1 negative-pending ledger.
- The existing legacy FeeLedger unique index matches its required definition and is unchanged.
- Required Phase 05.5 registry/V2/event/reference indexes are missing; the existing PaymentAllocation legacy unique index matches.
- No duplicate groups were reported by the current preflight queries.
- All three V2 financial feature flags are unset.

No production endpoint, production database URI, staging URI, deployment database topology, backup provider or production access-control evidence was available in the inspected workspace. Production readiness therefore remains **unverified / blocked**.

## 1. Scope, Git preservation and safety

- Inspected Git status before starting work. Branch: `main`, tracking `origin/main`.
- The working tree already contained many uncommitted Phase 02–05.5 changes, an existing user edit to `frontend/src/pages/FeeReportsRegister.jsx`, the modified `backend/services/whatsappQueueService.js`, and untracked `new_to_add/`.
- Preserved all existing modifications and untracked content. No reset, checkout, restore, clean, stash, destructive overwrite or unrelated source edit was performed.
- Only this report was created by Phase 05.6.
- No historical financial document was updated, deleted, reassigned, converted or migrated.
- No school-database collection or index was created or dropped.
- No production/staging connection was attempted.
- No feature flag was enabled and no sequential-write fallback was introduced.
- No WhatsApp code, configuration or records were changed.
- No commit, push or deployment was performed.

## 2. Environment assessment

### 2.1 Local environment — observed facts

| Item | Observed result |
|---|---|
| Backend database target | `little_flower_school_erp` |
| Connection host | `localhost` |
| Port | `27017` |
| MongoDB server version | `8.0.13` |
| Topology | Standalone |
| Replica set | None |
| Sharded cluster / mongos | No |
| Multi-document transactions | Not supported on this topology |
| Local MongoDB Windows service | Running; Automatic start |
| Local bind address | `127.0.0.1` |
| Local URI username/password | Not configured |
| Explicit local authSource / TLS / replicaSet URI parameters | Not configured |
| Authenticated MongoDB roles in local connection | Empty |
| Mongoose connection autoIndex | `false` |
| mongosh | 2.4.0 available |
| mongodump / mongorestore | Not found on PATH or inspected standard MongoDB installation folders |

The local MongoDB service configuration has no `security.authorization` or `replication.replSetName` setting. Its bind address is loopback. Local connection success without credentials and an empty authenticated-role list is consistent with an unauthenticated local development instance. This must not be copied as a production configuration.

### 2.2 Staging environment

No staging MongoDB URI, deployment configuration, infrastructure manifest, topology record or backup procedure was found in the inspected project configuration and documentation. Staging status: **not configured / not evidenced in this workspace**. No staging connection was attempted.

### 2.3 Production environment

No production database URI, host, cluster name, Atlas/managed database project evidence, production topology, production MongoDB version, authentication configuration or backup policy was available locally. Production status: **unknown and not inspected**.

Do not infer production topology from localhost. Before rollout, the deployment owner must provide the exact target environment, approved database name, provider/cluster identity, connection method and read-only audit access. Credentials must be supplied through a secure secret channel and must never be copied into this report, Git or terminal logs.

### 2.4 Connection-string requirements

For a replica set, the production connection string must identify the replica-set members or managed cluster endpoint and include the correct `replicaSet` option where required by the provider. It must use TLS and an authenticated application identity. The database name and `authSource` must be explicit and verified. For a sharded cluster, use the provider's mongos/SRV endpoint and verify `hello.msg === "isdbgrid"`.

Before use, an operator must validate:
- Target host and database name against the written change approval.
- TLS certificate validation and allowed network paths.
- Authentication database and least-privilege account.
- Replica-set name or mongos response.
- No accidental fallback to localhost, staging or another school database.

The existing application connection code sets `autoIndex: false`; preserve that behavior in every deployment environment. Do not run `syncIndexes()` or enable automatic index builds against the school database.

## 3. Backup and restore readiness

### 3.1 Current evidence

- No documented owner for database backups or restores was found.
- No approved backup timestamp, retention policy, restore runbook, restore evidence, RPO or RTO was found.
- `mongodump` and `mongorestore` are not installed in the inspected local MongoDB installation/PATH.
- No production backup provider or Atlas Cloud Backup/PITR configuration was inspected.
- No backup or restore was executed in Phase 05.6.

Backup readiness: **NOT READY / evidence missing**. A backup must not be called verified until a restore into an isolated environment has been completed and reconciled.

### 3.2 Ownership and evidence required before rollout

The school/deployment owner must assign named people (not generic teams) for:

| Responsibility | Current assignment | Required evidence |
|---|---|---|
| Backup owner | Not assigned / unknown | Named primary and alternate |
| Restore / disaster-recovery owner | Not assigned / unknown | Named primary and alternate |
| Production change approver | Not assigned / unknown | Written approval and maintenance window |
| Database security owner | Not assigned / unknown | Approved role matrix and access review |

Every backup record must include:
- Environment, cluster and exact database name.
- Backup start/end timestamp in UTC and backup mechanism.
- Snapshot/archive identifier, checksum and storage location (do not place credentials in the record).
- Retention expiry and immutable/off-site copy status.
- MongoDB version and topology at backup time.
- Whether oplog/PITR consistency was captured.
- Restore test date, target environment, collection/document counts, index definitions and sample financial reconciliation results.

### 3.3 Proposed recovery objectives — approval required

No organization-approved RPO/RTO was found. The following are **proposed planning targets only**, not current service commitments:

- **RPO:** 15 minutes or better for production financial data, preferably continuous point-in-time recovery or a provider-supported equivalent.
- **RTO:** 4 hours or better for restoration of the ERP database service.
- **Retention proposal:** daily recoverable points for at least 30 days and a monthly archive for at least 12 months, subject to school policy, legal retention and storage-cost approval.

The school owner and deployment/operations owner must formally approve or replace these targets before rollout. The backup cadence and retention must be tested against the agreed RPO/RTO.

### 3.4 Backup procedure to approve

For a replica-set deployment using MongoDB Database Tools, a full replica-set dump can use an oplog-consistent archive. Example only; run only after the production topology, URI and backup destination are approved:

```powershell
# Install a supported MongoDB Database Tools release first.
# Use a replica-set URI without a database path for a full replica-set dump.
mongodump --uri="$env:APPROVED_REPLICA_SET_URI" --archive="$env:BACKUP_ARCHIVE_PATH" --gzip --oplog
```

For a sharded cluster, use the provider's coordinated cluster backup/PITR facility or its documented consistent-backup procedure. Do not assume a single mongodump command is a consistent sharded-cluster backup.

A restore rehearsal must target a separate isolated cluster/database, never the live school database:

```powershell
mongorestore --uri="$env:ISOLATED_RESTORE_URI" --archive="$env:BACKUP_ARCHIVE_PATH" --gzip --oplogReplay --stopOnError
```

The restore owner must verify collection counts, indexes, representative fee ledgers, transactions, receipts, allocations, waivers, settlements, authority events and aggregate balances against the backup manifest. If the dump type/provider does not support oplog replay, use its documented restore workflow instead. Do not restore over the live database as a rollback shortcut.

**Pre-index deployment gate:** a recent full, verified and restorable backup (or approved provider snapshot with PITR) is mandatory immediately before the maintenance window. Record the backup identifier and restore-test evidence in the change ticket.

## 4. Index deployment preflight

### 4.1 Current school database — read-only result

The Phase 05.4/05.5 read-only audit was run with Mongoose auto-indexing disabled and a localhost-only URI guard. It performed reads only.

| Collection / check | Result |
|---|---|
| `feeledgers.studentId_1_academicYear_1` | MATCH — unique `{ studentId: 1, academicYear: 1 }`; preserve unchanged |
| `feeledgers.uq_fee_ledger_student_session_v2` | Present in the independent Phase 05.3 index listing; unique partial `{ academicSession: 1, studentId: 1 }`, ObjectId session filter. This is also a runtime relief-service prerequisite, although it is not listed in the Phase 05.5 checklist. Preserve and explicitly verify it in future preflight. |
| `paymentallocations.uq_payment_allocation_per_transaction_item` | MATCH — existing legacy unique index; preserve unchanged |
| FinancialLedgerIdentity required indexes | Missing |
| FeeLedgerV2 required indexes | Missing |
| BillingAuthorityEvent collection/indexes | Collection absent; both indexes missing |
| FeeWaiver required indexes | Missing |
| FeeSettlement required indexes | Missing |
| PaymentAllocation V2 indexes | Missing |
| Duplicate groups returned by current audit | Zero in all audited groups |
| Null/missing request-key and V2 identity counts | Zero in the audited collections |
| New school-database indexes/collections created | No |

The zero duplicate/null-key results do not prove production cleanliness. They apply only to the local database and only to the fields/predicates covered by the current audit.

**Index plan gap identified:** the runtime relief service additionally requires `feeledgers.uq_fee_ledger_student_session_v2`. The Phase 05.5 deployment checklist does not list this index. The local school database already has it, but a future production preflight must verify it explicitly. A separate checklist/code-review update should be approved before production rollout; do not silently omit this runtime gate.

### 4.2 Exact required index definitions

The definitions below are taken from `backend/docs/PHASE_05_5_INDEX_DEPLOYMENT_CHECKLIST.md`. The existing legacy indexes are verification-only and must not be dropped or rebuilt.

**Preserve existing indexes**
- `feeledgers.studentId_1_academicYear_1`: unique `{ studentId: 1, academicYear: 1 }`.
- `paymentallocations.uq_payment_allocation_per_transaction_item`: unique `{ paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }`.

**FinancialLedgerIdentity**
- `uq_financial_ledger_identity_version`: unique `{ instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }`.
- `uq_financial_ledger_primary_billing_authority`: unique `{ instituteKey: 1, student: 1, academicSession: 1 }`, partial filter `{ billingAuthority: "PRIMARY" }`.
- `uq_financial_ledger_target_document`: unique `{ ledgerModel: 1, ledgerDocumentId: 1 }`.
- `ix_financial_ledger_session_status_version`: `{ instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }`.

**FeeLedgerV2**
- `uq_fee_ledger_v2_student_session`: unique `{ instituteKey: 1, studentId: 1, academicSession: 1 }`.
- `uq_fee_ledger_v2_identity`: unique `{ ledgerIdentity: 1 }`.
- `ix_fee_ledger_v2_student_session_item`: `{ studentId: 1, academicSession: 1, feeItems.billingMonth: 1, feeItems.feeHead: 1 }`.

**BillingAuthorityEvent**
- `ix_billing_authority_event_identity_date`: `{ identity: 1, createdAt: -1 }`.
- `uq_billing_authority_event_request_id`: unique `{ requestId: 1 }`, partial filter `{ requestId: { $type: "string", $gt: "" } }`.

**FeeWaiver**
- `uq_fee_waiver_request_idempotency`: unique `{ requestIdempotencyKey: 1 }`, partial filter non-empty string.
- `uq_fee_waiver_pending_scope`: unique `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }`, partial filter `{ amountUnit: "PAISE", approvalStatus: "PENDING" }`.
- `uq_fee_waiver_draft_scope`: unique `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }`, partial filter `{ amountUnit: "PAISE", approvalStatus: "DRAFT" }`.
- `ix_fee_waiver_ledger_identity`: `{ ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }`, partial filter ObjectId `ledgerIdentity`.

**FeeSettlement**
- `uq_fee_settlement_request_idempotency`: unique `{ requestIdempotencyKey: 1 }`, partial filter non-empty string.
- `ledgerIdentity_1`: `{ ledgerIdentity: 1 }`.
- `ix_fee_settlement_ledger_identity`: `{ ledgerIdentity: 1, status: 1, createdAt: -1 }`, partial filter ObjectId `ledgerIdentity`.

**PaymentAllocation**
- Preserve legacy `uq_payment_allocation_per_transaction_item` unchanged.
- `ledgerIdentity_1`: `{ ledgerIdentity: 1 }`.
- `uq_payment_allocation_identity_item`: unique `{ paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }`, partial filter ObjectId `ledgerIdentity`.
- `ix_payment_allocation_identity_item_status`: `{ ledgerIdentity: 1, feeItemKey: 1, status: 1 }`, partial filter ObjectId `ledgerIdentity`.

For non-empty idempotency keys, duplicates are a hard stop. Missing/null/empty/non-string keys must be evaluated against the exact partial filter. Registry and FeeLedgerV2 uniqueness indexes are not partial: missing identity fields or duplicate groups require manual review. Never add a partial filter merely to make an index build succeed.

**Legacy PaymentAllocation caveat:** the existing non-partial legacy unique index also applies to rows where `feeLedger` is null. Two legacy allocation rows with the same transaction, null FeeLedger and fee-item key can conflict. Preserve this index and include this behavior in any future allocation migration review.

### 4.3 Ordered deployment command plan — NOT EXECUTED

The following is a planning template for a separately approved maintenance window. It is deliberately not run in Phase 05.6. Use a dedicated index-operator identity and a reviewed target URI stored in a secret environment variable. Do not paste credentials into the script or ticket.

**Step 1 — connect only to the approved target and assert the database name**

```javascript
// Run in mongosh after setting the approved target URI securely.
const expectedDbName = "REPLACE_WITH_WRITTEN_APPROVED_DB_NAME";
if (db.getName() !== expectedDbName) {
  throw new Error("Wrong database: refusing index deployment");
}
const hello = db.adminCommand({ hello: 1 });
if (!hello.setName && hello.msg !== "isdbgrid") {
  throw new Error("Target must be a replica set or sharded cluster");
}
```

**Step 2 — verify collections and preserve existing indexes**

```javascript
const names = db.getCollectionNames();
for (const name of [
  "feeledgers", "feetransactions", "financialledgeridentities",
  "feeledgerv2", "feewaivers", "feesettlements", "paymentallocations"
]) {
  if (!names.includes(name)) throw new Error("Required collection missing: " + name);
}
const legacyFeeLedger = db.feeledgers.getIndexes()
  .find(x => x.name === "studentId_1_academicYear_1");
if (!legacyFeeLedger ||
    legacyFeeLedger.unique !== true ||
    EJSON.stringify(legacyFeeLedger.key) !== EJSON.stringify({studentId: 1, academicYear: 1})) {
  throw new Error("Legacy FeeLedger index mismatch — stop");
}
const legacyAllocation = db.paymentallocations.getIndexes()
  .find(x => x.name === "uq_payment_allocation_per_transaction_item");
if (!legacyAllocation || legacyAllocation.unique !== true) {
  throw new Error("Legacy PaymentAllocation index missing/mismatch — stop");
}
const feeLedgerSession = db.feeledgers.getIndexes()
  .find(x => x.name === "uq_fee_ledger_student_session_v2");
if (!feeLedgerSession || feeLedgerSession.unique !== true ||
    EJSON.stringify(feeLedgerSession.key) !== EJSON.stringify({academicSession: 1, studentId: 1}) ||
    EJSON.stringify(feeLedgerSession.partialFilterExpression) !==
      EJSON.stringify({academicSession: {$type: "objectId"}})) {
  throw new Error("FeeLedger V2-session runtime prerequisite missing/mismatch — stop");
}
```

**Step 3 — create the missing authority event store explicitly**

The local audit found this collection absent. Creation is a separate production write and must occur only after backup, approvals and duplicate/index preflight. Do not let an index command implicitly create it.

```javascript
if (!db.getCollectionNames().includes("billingauthorityevents")) {
  db.createCollection("billingauthorityevents");
}
```

**Step 4 — build indexes in controlled collection batches**

Run each batch only after its collection-specific duplicate/null-key preflight returns clean. Verify exact definitions after each batch. Stop on the first error; do not continue to later batches.

```javascript
db.financialledgeridentities.createIndexes([
  { key: { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }, name: "uq_financial_ledger_identity_version", unique: true },
  { key: { instituteKey: 1, student: 1, academicSession: 1 }, name: "uq_financial_ledger_primary_billing_authority", unique: true, partialFilterExpression: { billingAuthority: "PRIMARY" } },
  { key: { ledgerModel: 1, ledgerDocumentId: 1 }, name: "uq_financial_ledger_target_document", unique: true },
  { key: { instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }, name: "ix_financial_ledger_session_status_version" }
]);

db.feeledgerv2.createIndexes([
  { key: { instituteKey: 1, studentId: 1, academicSession: 1 }, name: "uq_fee_ledger_v2_student_session", unique: true },
  { key: { ledgerIdentity: 1 }, name: "uq_fee_ledger_v2_identity", unique: true },
  { key: { studentId: 1, academicSession: 1, "feeItems.billingMonth": 1, "feeItems.feeHead": 1 }, name: "ix_fee_ledger_v2_student_session_item" }
]);

db.billingauthorityevents.createIndexes([
  { key: { identity: 1, createdAt: -1 }, name: "ix_billing_authority_event_identity_date" },
  { key: { requestId: 1 }, name: "uq_billing_authority_event_request_id", unique: true, partialFilterExpression: { requestId: { $type: "string", $gt: "" } } }
]);

db.feewaivers.createIndexes([
  { key: { requestIdempotencyKey: 1 }, name: "uq_fee_waiver_request_idempotency", unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: "string", $gt: "" } } },
  { key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, name: "uq_fee_waiver_pending_scope", unique: true, partialFilterExpression: { amountUnit: "PAISE", approvalStatus: "PENDING" } },
  { key: { studentId: 1, academicSession: 1, feeItemKeys: 1 }, name: "uq_fee_waiver_draft_scope", unique: true, partialFilterExpression: { amountUnit: "PAISE", approvalStatus: "DRAFT" } },
  { key: { ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }, name: "ix_fee_waiver_ledger_identity", partialFilterExpression: { ledgerIdentity: { $type: "objectId" } } }
]);

db.feesettlements.createIndexes([
  { key: { requestIdempotencyKey: 1 }, name: "uq_fee_settlement_request_idempotency", unique: true, partialFilterExpression: { requestIdempotencyKey: { $type: "string", $gt: "" } } },
  { key: { ledgerIdentity: 1 }, name: "ledgerIdentity_1" },
  { key: { ledgerIdentity: 1, status: 1, createdAt: -1 }, name: "ix_fee_settlement_ledger_identity", partialFilterExpression: { ledgerIdentity: { $type: "objectId" } } }
]);

db.paymentallocations.createIndexes([
  { key: { ledgerIdentity: 1 }, name: "ledgerIdentity_1" },
  { key: { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, name: "uq_payment_allocation_identity_item", unique: true, partialFilterExpression: { ledgerIdentity: { $type: "objectId" } } },
  { key: { ledgerIdentity: 1, feeItemKey: 1, status: 1 }, name: "ix_payment_allocation_identity_item_status", partialFilterExpression: { ledgerIdentity: { $type: "objectId" } } }
]);
```

Do not run the batches as a single blind paste. The maintenance operator must record the result of each batch, stop on duplicate/index-option errors and obtain a new review before proceeding. Do not create the two existing legacy indexes listed in Step 2; verify and preserve them. The additional `feeledgers.uq_fee_ledger_student_session_v2` runtime prerequisite is also verification-only because it already exists locally and is not part of the Phase 05.5 checklist's create list.

**Step 5 — exact post-build verification**

```javascript
for (const [collection, names] of Object.entries({
  financialledgeridentities: [
    "uq_financial_ledger_identity_version",
    "uq_financial_ledger_primary_billing_authority",
    "uq_financial_ledger_target_document",
    "ix_financial_ledger_session_status_version"
  ],
  feeledgerv2: [
    "uq_fee_ledger_v2_student_session",
    "uq_fee_ledger_v2_identity",
    "ix_fee_ledger_v2_student_session_item"
  ],
  billingauthorityevents: [
    "ix_billing_authority_event_identity_date",
    "uq_billing_authority_event_request_id"
  ],
  feewaivers: [
    "uq_fee_waiver_request_idempotency",
    "uq_fee_waiver_pending_scope",
    "uq_fee_waiver_draft_scope",
    "ix_fee_waiver_ledger_identity"
  ],
  feesettlements: [
    "uq_fee_settlement_request_idempotency",
    "ledgerIdentity_1",
    "ix_fee_settlement_ledger_identity"
  ],
  paymentallocations: [
    "ledgerIdentity_1",
    "uq_payment_allocation_identity_item",
    "ix_payment_allocation_identity_item_status"
  ]
})) {
  const actual = db.getCollection(collection).getIndexes();
  for (const name of names) {
    if (!actual.some(index => index.name === name)) {
      throw new Error("Index not verified: " + collection + "." + name);
    }
  }
}
```

This final presence check is only a skeleton. The production operator must compare each full key, `unique` value and `partialFilterExpression` to the exact definitions in Section 4.2, then run duplicate/reference/null-key audits and record the full output. A name-only match is insufficient.

### 4.4 Production audit tooling blocker

The existing `backend/scripts/phase05_4_readonly_index_audit.js` intentionally refuses non-loopback MongoDB URIs. It is safe for the current localhost audit but cannot be pointed at a remote production cluster. Do not remove that guard or bypass it during this phase. Before a future production preflight, create and review a separate read-only production audit runner with:
- An explicit target database allowlist and exact database-name assertion.
- A dedicated read-only MongoDB role.
- `autoIndex: false` and no model `createIndexes()` calls.
- Read-only commands only; no collection creation, index creation or document writes.
- Sanitized output with no connection strings, credentials or student personal data.
- Duplicate, partial-filter/null-key, index-definition, reference and historical-anomaly checks.

## 5. BillingAuthorityEvent security and database access controls

### 5.1 Application-layer protections

The current `BillingAuthorityEvent` Mongoose model marks event fields immutable and blocks ordinary Mongoose update/replace/delete query APIs, including `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany` and `findOneAndDelete`. Document-level `deleteOne` is also blocked. Authority transition and event insertion are designed to occur in one MongoDB transaction.

These are application-layer guardrails only. They do **not** provide database-level immutability. A privileged caller using native collection methods, a direct MongoDB shell, another service or an account with update/remove privileges can bypass Mongoose middleware.

### 5.2 Required least-privilege role design

Do not grant the ERP runtime a broad built-in `readWrite`, `dbOwner` or `root` role on the financial database if that role permits update/delete of the authority-event collection. Prefer custom roles with collection-specific privileges and no inherited broad role that reintroduces event mutation.

| Identity | Required access | Explicitly excluded |
|---|---|---|
| ERP application runtime | Only the required find/insert/update/remove actions on operational collections; on `billingauthorityevents`, **insert + find only** | Event update/remove/replace; create/drop collection; create/drop index; user/role administration; cluster administration |
| Read-only audit operator | find, listCollections/listIndexes and required metadata/statistics reads | insert, update, remove, create/drop index, create/drop collection |
| Index deployment operator (time-limited) | find, listIndexes, createIndex and, only for the approved missing event store, createCollection | document insert/update/remove; dropIndex; dropCollection; user/role administration |
| Database administrator / break-glass | Separate named, MFA-protected, time-limited administrative access with approval and audit trail | Shared application credentials; routine application use |

MongoDB RBAC does not provide a universal deny that overrides inherited grants. Therefore:
- Do not inherit `readWrite`, `dbOwner` or other broad grants on the event collection through another role.
- Test the runtime role in staging: event insert/find must succeed; update/delete must fail at the server authorization layer, including direct native collection attempts.
- Keep index deployment credentials separate from application credentials and revoke the temporary role after the maintenance window.
- Restrict direct shell/network access, require MFA/just-in-time approval for privileged operators, log administrative commands, alert on event update/delete attempts and retain logs off-cluster.
- Use provider-supported immutable backups or external retention controls for tamper-evident recovery; database roles do not stop a sufficiently privileged DBA from changing data.

### 5.3 Current access-control status

The local MongoDB config has no authorization setting, the local URI contains no username/password, and the local connection reports no authenticated roles. This is local-only evidence. Production authentication, TLS, network restrictions, roles, auditing and backup immutability remain **unknown / unverified**. Do not modify production credentials or permissions in Phase 05.6.

## 6. Historical reconciliation plan — investigation only

The following anomalies remain preserved in the local school database:
- **10 orphan FeeLedger records** whose student references do not resolve.
- **3 orphan FeeTransaction records** whose student references do not resolve.
- **1 negative-pending FeeLedger**.

No records were changed in Phase 05.6. These cases must not be auto-repaired and must not be considered eligible for V2 authority cutover.

### Manual investigation workflow

1. Produce a read-only case register containing each source document ID, collection, academic year/session, missing reference or arithmetic anomaly, and an evidence status. Keep student details out of general reports.
2. Assign a named finance investigator and independent reviewer to each case.
3. For orphan ledgers, compare original admission/enrolment registers, archived student records, approved student deletion history, prior database backups and import/restore logs. Do not match by name alone.
4. For orphan transactions, trace receipt number, transaction reference, payment mode/date, cashier/actor and bank/cashbook evidence. Determine whether a matching ledger exists and whether the original student reference was removed or transformed.
5. For the negative-pending ledger, independently recompute fee, discount/waiver, paid, reversal and pending totals from source receipts and ledger history. Investigate unit mismatch, duplicate imports, repeated payment postings, reversals and arithmetic overflow. Do not change balances to make totals appear consistent.
6. Preserve all original records and evidence. Do not delete, reassign, merge, rewrite, convert or bulk-update any anomaly.
7. Record a documented finding, supporting evidence, reviewer approval and a separately approved remediation proposal for each case.
8. Only a later approved reconciliation phase may implement a case-specific correction with before/after snapshots, transactional audit history and post-change reconciliation.
9. Until resolved and approved, exclude affected records/sessions from V2 eligibility. Never auto-assign PRIMARY authority to an affected student or ledger.

## 7. Proposed deployment sequence

The controlled sequence for a future separately approved rollout is:

1. **Verified backup:** confirm recent full backup/PITR, immutable copy and successful isolated restore rehearsal.
2. **Target topology confirmation:** verify exact production database, server version, replica set or mongos topology, transaction support, shard-key constraints and connection/security settings.
3. **Duplicate and null-key preflight:** run the reviewed production read-only audit using a read-only account; resolve all duplicates and inspect partial-index membership.
4. **Controlled index installation:** during an approved maintenance window, create only missing indexes from Section 4.2 in collection batches; explicitly create the missing BillingAuthorityEvent store first; preserve all legacy indexes.
5. **Exact index verification:** compare full key, uniqueness and partial filters; verify the legacy FeeLedger and PaymentAllocation indexes are unchanged.
6. **Application compatibility verification:** deploy/verify compatible code with all financial writes still disabled; test health, read paths, legacy fee collection, receipt/report access and monitoring.
7. **Authority-event store readiness:** verify append-only runtime RBAC, event indexes, request-ID uniqueness, event insert/find and server-side denial of update/delete.
8. **Replica-set integration verification:** run transaction/concurrency/rollback tests in isolated staging against the same MongoDB major version and compatible topology. Do not run destructive integration fixtures against production.
9. **Separate billing-authority cutover approval:** perform read-only eligibility review, resolve historical blockers, approve an explicitly scoped cohort/session and obtain a separate written authorization.
10. **Financial feature activation:** only after all gates pass and explicit written authorization, activate the minimum required financial flags under a separately monitored change. Phase 05.6 does not grant that authorization.

WhatsApp is out of scope and must not be included in this rollout.

## 8. Rollback strategy

### Before financial activation

- If a preflight, backup, topology, duplicate, index or security check fails, stop immediately. Leave financial flags disabled.
- If an index build fails, stop later batches and retain the error output. Do not run `syncIndexes()`, drop existing indexes, alter legacy indexes or repair records to force the build.
- Indexes are additive infrastructure. Prefer leaving successfully created new indexes in place while the failure is investigated. Dropping a newly created index is a separate approved operation and is allowed only after proving it was created by that maintenance change and is not used by the application.
- Never drop `feeledgers.studentId_1_academicYear_1` or `paymentallocations.uq_payment_allocation_per_transaction_item`.
- If application compatibility fails, roll back the application deployment to the last compatible build while keeping financial flags disabled. Do not reverse database records.
- Do not restore a backup over the live database as a routine application rollback.

### After a separately approved authority/financial cutover

A later cutover must have its own rollback plan. Rollback should first stop new V2 writes by disabling the approved feature gate and routing new operations to a compatible safe path only if explicitly designed and tested. Preserve already committed transactions and their audit events. Reconcile in-flight operations before resuming. A restored backup is disaster recovery, not a way to erase valid post-backup receipts or payments. Any data correction/reversal requires a separately approved, auditable compensating transaction.

## 9. Phase 05.6 verification results

| Check | Actual result |
|---|---|
| Git status before edits | Inspected; existing changes preserved |
| Local MongoDB server version | 8.0.13 |
| Local school DB topology | Standalone; not transaction-capable |
| Production/staging topology | Not inspected; no evidence available |
| Backup/restore tooling | mongodump/mongorestore not found in inspected locations |
| Read-only historical/index audit | Passed; local school DB only |
| Identity/reference audit | Passed; 0 identity records, 0 V2 ledgers, no invalid V2 references |
| Historical anomalies | 10 orphan ledgers, 3 orphan transactions, 1 negative-pending ledger; unchanged |
| Required index audit | Existing legacy indexes match; required Phase 05.5 indexes missing locally |
| Feature flags | All three unset |
| Backend tests, initial run without replica-set URIs | 83 passed, 0 failed, 22 skipped |
| Backend tests, isolated replica-set run without legacy FeeLedger test indexes pre-provisioned | 96 passed, 9 failed, 0 skipped; Phase 05.1 relief tests stopped by missing/mismatched FeeLedger prerequisite indexes |
| Backend tests, isolated replica-set run after creating those two prerequisite indexes only in `lbs_phase05_1_test` | **105 passed, 0 failed, 0 skipped** |
| Phase 05.1 isolated test DB cleanup | All test-owned document counts verified zero |
| Phase 05.3 isolated test DB cleanup | All test-owned document counts verified zero |
| Phase 05.5 isolated test DB cleanup | All test-owned document counts verified zero |
| Isolated replica-set process | Stopped after tests |
| Backend JavaScript syntax | 272 files passed `node --check` |
| Frontend production build | Passed; existing large MarksheetPreview chunk warning (~2.83 MB minified) |
| `git diff --check` | Passed; Git emitted only existing LF/CRLF conversion warnings |
| Feature flag verification | `FEE_V2_PAYMENTS_ENABLED`, `FEE_V2_RELIEF_WRITES_ENABLED`, `FEE_V2_FINANCIAL_WRITES_ENABLED` all unset |
| Production writes / index builds | None |
| WhatsApp changes | None |

**Test caveat:** The first isolated replica-set attempt exposed that the Phase 05.1 integration fixture does not provision the two `FeeLedger` prerequisite indexes checked by `feeReliefV2Service`. The tests passed after those exact indexes were provisioned manually in the isolated test database only. No source/test file was changed to hide this fixture gap. A future test-hardening change should make the fixture explicitly create and verify these prerequisite indexes in its isolated database before the relief tests run.

## 10. Remaining blockers

1. Production MongoDB provider, host, version, database name and topology are unknown.
2. Staging environment and staging parity are not evidenced.
3. Production authentication, TLS, RBAC, network allowlists and database auditing are unverified.
4. Backup tooling, backup owner, restore owner, retention, restore evidence, RPO and RTO are not established.
5. The existing read-only index audit is intentionally localhost-only; a separate production-safe read-only audit runner is required.
6. Required registry, V2, event and financial-reference indexes are missing from the local school DB; production state is unknown.
7. BillingAuthorityEvent collection is absent from the local school DB; production state is unknown.
8. Historical anomalies (10 orphan ledgers, 3 orphan transactions, 1 negative-pending ledger) remain unresolved and are cutover blockers for affected records/sessions.
9. The Phase 05.5 checklist omits the additional `feeledgers.uq_fee_ledger_student_session_v2` runtime prerequisite; production preflight must verify it explicitly.
10. The Phase 05.1 replica-set test fixture needs a separately approved test-only setup improvement to provision the FeeLedger prerequisite indexes itself.
11. All financial flags remain unset. No billing-authority cutover or V2 financial activation is approved.

## 11. Final safety confirmation and stop point

- No production or staging database connection was made.
- No school-database document, collection or index was modified.
- No historical financial migration or reconciliation was performed.
- No backup or restore was executed.
- No production credential or permission was changed.
- No feature flag was activated.
- No sequential-write fallback was introduced.
- No WhatsApp integration/configuration was changed.
- No commit, push or deployment was performed.
- Existing Phase 02–05.5 work, `new_to_add/` and unrelated working-tree changes were preserved.
- Phase 05.6 assessment and planning report is complete. Stop here; no Phase 06 or production rollout has started.
