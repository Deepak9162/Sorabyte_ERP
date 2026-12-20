# PHASE 05.5 — MongoDB Transaction, Index & Billing Authority Readiness Report

**Project:** LBS School ERP — Finance & Fee Management
**Architecture:** Option C — `FinancialLedgerIdentity` registry + `FeeLedgerV2`
**Phase:** 05.5 only
**Execution:** Local isolated replica-set integration testing, read-only school-database audits, local verification
**Final backend result:** 105 passed, 0 failed, 0 skipped

## 1. Scope and preservation

- Inspected the existing Git working tree before edits.
- Preserved the Phase 02–05.4 changes and existing `new_to_add/` directory.
- No `git reset`, `checkout`, `restore`, `clean`, destructive overwrite, commit, push or deployment.
- Existing user modifications in `frontend/src/pages/FeeReportsRegister.jsx` and `new_to_add/` were preserved.
- No frontend source files were changed in Phase 05.5.
- `git diff --check` completed without whitespace errors. Git emitted only line-ending conversion warnings for existing modified files.

## 2. Dedicated isolated MongoDB replica-set test environment

A separate local MongoDB 8.0 process was started for this phase:

- Bind address: `127.0.0.1` only.
- Port: `27019`.
- Replica-set name: `rs05_5`.
- Dedicated data directory: `%LOCALAPPDATA%\Temp\lbs-phase05-5-mongodb\data`.
- No school database was used by integration tests.
- Test URI validation refuses non-loopback hosts and requires the exact database name assigned to each test suite.

Separate test databases:

| Test suite | Isolated database |
|---|---|
| Phase 05.1 existing transaction tests | `lbs_phase05_1_test` |
| Phase 05.3 existing identity test | `lbs_phase05_3_test` |
| Phase 05.5 authority/index tests | `lbs_phase05_5_test` |

The integration suites create indexes only in these isolated test databases. They no longer drop a database. Cleanup deletes only records matching test-owned IDs, institute markers or test fixture keys.

After the final test run, all three test databases were checked. Every test-owned collection had **zero documents**. The isolated MongoDB process was shut down after verification. Test-created indexes remain only in the isolated test databases; no school-database index was created or dropped.

## 3. Replica-set test results

### Previously pending tests

The 12 integration tests that were previously NOT RUN were executed successfully:

| Suite | Tests | Passed | Failed |
|---|---:|---:|---:|
| Phase 05.1 replica-set financial relief | 11 | 11 | 0 |
| Phase 05.3 identity lifecycle | 1 | 1 | 0 |
| **Previously pending total** | **12** | **12** | **0** |

The Phase 05.1 integration fixtures were updated to use the Phase 05.3 identity-backed `FeeLedgerV2` architecture. Financial assertions were retained. Cleanup was changed to target only test-owned records.

The Phase 05.3 integration test no longer calls `dropDatabase()`; it removes only records created by its own fixtures.

### New Phase 05.5 integration tests

All 10 new replica-set integration tests passed:

1. Partial unique indexes exclude null/missing legacy idempotency keys and reject duplicate non-empty keys.
2. Concurrent PRIMARY assignment produces exactly one PRIMARY authority and one audit event.
3. Concurrent retirement produces one HISTORICAL / READ_ONLY transition and one event.
4. Injected authority-event insertion failure rolls back the identity update.
5. Failed transition leaves no partial event.
6. Cutover eligibility is revalidated inside the transaction.
7. Repeated transition request ID is idempotent and does not duplicate the event.
8. HISTORICAL / READ_ONLY identity cannot collect payment or receive relief.
9. Payment and relief previews reject an identity without ACTIVE PRIMARY authority.
10. LEGACY_RUPEES and V2_PAISE authorities cannot authorize each other's operations.

### Complete backend suite

Final command: `npm test` in `backend/`, with the three isolated replica-set test URIs configured.

| Result | Count |
|---|---:|
| Passed | **105** |
| Failed | **0** |
| Skipped / NOT RUN | **0** |

The complete suite includes the 12 formerly pending integration tests and all 10 new Phase 05.5 integration tests.

## 4. BillingAuthorityEvent integrity

### Event fields

The append-only event model stores:

- Related `FinancialLedgerIdentity`.
- Institute, student and academic session.
- Event type.
- Previous authority and new authority.
- Previous lifecycle and new lifecycle.
- Effective date.
- Actor ID.
- Mandatory reason.
- Optional request/idempotency identifier.
- Creation timestamp.

### Idempotency

- Added `requestId` to the event model.
- Added unique partial index `uq_billing_authority_event_request_id`.
- The partial filter includes only non-empty string request IDs.
- Authority transition and event insertion occur in the same MongoDB transaction.
- Repeating the same request ID and matching actor/operation/reason/effective date returns the existing identity result.
- Reusing a request ID for a different operation is rejected.
- Concurrent assignments/retirements are protected by transactional revalidation and the unique PRIMARY authority index.

### Append-only protections

Mongoose query middleware blocks ordinary update/replace/delete operations, including `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany` and `findOneAndDelete`. Document-level `deleteOne` is also blocked.

**Limitation:** Application middleware cannot prevent a privileged caller from bypassing Mongoose and issuing direct native MongoDB collection commands. Production database credentials and operational access must therefore restrict direct event mutation/deletion.

## 5. Implementation hardening discovered by integration tests

- Removed schema defaults from immutable `FeeLedgerV2.financialSchemaVersion` and `amountUnit` markers. The V2 ledger creator already writes the explicit values. This prevents Mongoose from trying to reapply immutable defaults while hydrating documents that do not contain those fields.
- Updated transactional multi-document `Model.create([...], { session })` calls in the relief service to pass `ordered: true`, so Mongoose executes the array insert through the supplied transaction session.
- Authority write readiness now checks the existing legacy FeeLedger unique index, registry session/status lookup index, registry uniqueness indexes, authority event lookup/idempotency indexes and the V2 ledger indexes before permitting a transition.
- The read-only index audit now includes registry/V2 lookup indexes, FeeWaiver/FeeSettlement identity lookups, PaymentAllocation legacy/V2 indexes, duplicate groups and null/missing idempotency-key counts.
- The Phase 05.1 replica-set test fixture now builds the identity-backed FeeLedgerV2 fixture instead of creating a V2-looking legacy FeeLedger. Its cleanup is limited to test-owned IDs and test marker values.
- The Phase 05.3 integration suite no longer drops its isolated database; it removes only its own fixture records.

## 6. Index preflight and isolated index verification

### School database — read-only inspection

Database: `little_flower_school_erp`

- Existing FeeLedger unique index `studentId_1_academicYear_1` matches the required legacy definition and remains unchanged.
- Existing PaymentAllocation legacy unique index `uq_payment_allocation_per_transaction_item` matches its model definition.
- Required registry, V2 ledger, authority-event and V2 reference indexes are missing.
- `billingauthorityevents` collection is absent.
- `financialledgeridentities` and `feeledgerv2` collections are present but contain zero records.
- Duplicate preflight groups: zero across all audited groups.
- No index creation/drop or collection creation occurred in this database.

### Isolated test database — index creation and behavior tests

The isolated replica set successfully created and verified the model indexes for:

- FinancialLedgerIdentity identity uniqueness, PRIMARY partial uniqueness, target uniqueness and session/status lookup.
- FeeLedger legacy uniqueness and FeeLedgerV2 student/session, identity and item lookup.
- BillingAuthorityEvent identity/date lookup and request ID uniqueness.
- FeeWaiver idempotency, pending/draft scope and identity lookup.
- FeeSettlement idempotency and identity lookup.
- PaymentAllocation legacy uniqueness, identity lookup, V2 identity/item uniqueness and identity/item/status lookup.

### Null/missing key behavior

The isolated test verified:

- Missing/null waiver idempotency keys do not enter the non-empty-string partial unique index.
- Missing/null settlement idempotency keys do not enter the non-empty-string partial unique index.
- Duplicate non-empty waiver or settlement request keys are rejected.
- Legacy PaymentAllocation rows without an ObjectId `ledgerIdentity` are excluded from the new V2 identity partial indexes.
- Duplicate V2 allocations with the same transaction, identity and fee item are rejected.

**Important legacy index interaction:** The existing `uq_payment_allocation_per_transaction_item` index is not partial. It still enforces uniqueness on `{ paymentTransaction, feeLedger, feeItemKey }`, including legacy rows where `feeLedger` is null. Therefore two legacy allocation rows using the same transaction, null FeeLedger and fee-item key can still conflict. This pre-existing legacy constraint must be considered in any future allocation/index migration; it was not changed in Phase 05.5.

The full exact index definitions and rollout gates are in:

`backend/docs/PHASE_05_5_INDEX_DEPLOYMENT_CHECKLIST.md`

## 7. Historical preservation and financial reference audit

The read-only local school-database audit reconfirmed:

| Record | Count |
|---|---:|
| Legacy FeeLedger records | 107 |
| Legacy FeeTransaction records | 103 |
| FinancialLedgerIdentity records | 0 |
| FeeLedgerV2 records | 0 |
| BillingAuthorityEvent records | 0 |

All 107 FeeLedger records and 103 FeeTransaction records remain classified as legacy rupee records. Financial reference audit found no invalid identity references, V2 records without identity or V2 records pointing to legacy FeeLedger.

Previously discovered anomalies remain unchanged:

- 10 orphan FeeLedger records.
- 3 orphan FeeTransaction records.
- 1 negative-pending FeeLedger.

No anomaly was repaired, deleted, reassigned or migrated. The negative-pending ledger and orphan records remain cutover blockers for affected sessions.

## 8. Feature flags and readiness state

Latest read-only school-database audit reports all three flags as unset:

- `FEE_V2_PAYMENTS_ENABLED`
- `FEE_V2_RELIEF_WRITES_ENABLED`
- `FEE_V2_FINANCIAL_WRITES_ENABLED`

No environment file was changed to activate them. The test suites that temporarily set existing flags for isolated transaction tests restore the previous process environment after each suite.

### Local school database topology

The local school database is a standalone MongoDB deployment:

- Replica set: none.
- Mongos: false.
- Transaction capable: false.

The isolated test replica set proves transaction behavior in the test environment; it does not change or establish the topology of the school database or production deployment.

## 9. Regression verification

| Check | Result |
|---|---|
| Complete backend tests | 105 passed, 0 failed, 0 skipped |
| Previously pending replica-set tests | 12 passed |
| New Phase 05.5 replica-set tests | 10 passed |
| Backend syntax | 272 JavaScript files passed `node --check` |
| Frontend production build | Passed |
| Historical read-only audit | Passed |
| Identity/reference audit | Passed; no invalid references |
| Index audit | Passed; exact readiness results reported above |
| Feature flags | All unset |
| Git diff whitespace check | No whitespace errors |

Vite emitted its existing large-chunk warning for `MarksheetPreview` (about 2.83 MB minified). The production build completed successfully.

## 10. Remaining blockers

1. **School database transactions:** The local school database is standalone. Authority writes remain unavailable until the target deployment is verified as a replica set or sharded cluster.
2. **Missing indexes:** Required identity, V2 ledger, authority-event, waiver, settlement and V2 allocation indexes are not installed in the school database.
3. **Authority event store:** `billingauthorityevents` is absent in the school database. Authority writes remain fail-closed.
4. **Historical anomalies:** 10 orphan ledgers, 3 orphan transactions and one negative-pending ledger remain unresolved and must not be automatically cut over.
5. **Production verification:** No production database connection, topology check or index audit was performed.
6. **Direct database event mutation:** Mongoose append-only middleware does not protect against privileged direct MongoDB collection operations; production DB permissions must enforce restricted access.
7. **Financial activation:** All financial flags remain unset. Phase 05.5 does not authorize V2 payment, relief or billing activation.

## 11. Phase 05.5 files

### Created

- `backend/tests/phase05_5_authority.integration.test.js`
- `backend/docs/PHASE_05_5_INDEX_DEPLOYMENT_CHECKLIST.md`
- `backend/docs/PHASE_05_5_TRANSACTION_INDEX_READINESS_REPORT.md`

### Modified for Phase 05.5

- `backend/models/BillingAuthorityEvent.js`
- `backend/models/FeeLedgerV2.js`
- `backend/services/billingAuthorityService.js`
- `backend/services/feeReliefV2Service.js`
- `backend/scripts/phase05_4_readonly_index_audit.js`
- `backend/docs/PHASE_05_4_INDEX_DEPLOYMENT_PLAN.md`
- `backend/tests/billing_authority.test.js`
- `backend/tests/phase05_1_replica_set.integration.test.js`
- `backend/tests/phase05_3_identity.integration.test.js`

### Preserved / unchanged by Phase 05.5

- Existing Phase 02–05.4 application and frontend work, except the specific backend verification hardening listed above.
- `frontend/src/pages/FeeReportsRegister.jsx` existing uncommitted modification.
- `new_to_add/` and its reference HTML file.
- Existing Git branch and uncommitted working tree; no commit or push was made.

## 12. Safety confirmation and stop point

- No historical financial data migration or modification.
- No production database writes.
- No school-database collection creation/drop.
- No school-database index creation/drop.
- No financial feature flag activation.
- No sequential-write fallback.
- No commit, push or deployment.
- Test writes and index creation were confined to the three isolated local replica-set databases.
- Test-owned records were removed; all test database document counts were verified as zero.
- Phase 05.5 is complete. No Phase 06 work has started.
