# PHASE 05.1 — V2 Financial Safety, Mixed-Ledger Compatibility & Database Integration Hardening

**Project:** LBS School ERP — Finance & Fee Management
**Status:** Local hardening implementation complete; database integration verification remains blocked.
**Scope:** Phase 02–05 preservation only. No feature expansion, historical conversion, production changes, commit, push or deployment.

## 1. Executive summary

Phase 05.1 adds explicit financial-format detection, blocks legacy/V2 mixed ledgers from V2 operations, closes the legacy-ledger promotion path in fee generation, hardens relief/payment allocation checks, adds a dedicated V2 relief-write feature flag, and adds read-only compatibility/index/invariant audit scripts.

The local LBS database was inspected read-only. It contains **107 legacy rupee ledgers and 103 legacy rupee transactions, with no verified V2 ledger or V2 payment history**. Waiver, settlement and payment-allocation collections contain no documents. Therefore the V2 ledger invariant audit has no V2 ledger to evaluate; its zero issue count is not evidence of a live V2 financial cycle.

All V2 write flags remain disabled. Local MongoDB is a standalone server, not a replica set. The 11 real database integration tests are implemented but explicitly **NOT RUN**.

## 2. Mixed-ledger compatibility

### Version rules enforced

A new shared classifier lives in backend/services/financialLedgerVersion.js.

| Classification | Rule | V2 write behavior |
|---|---|---|
| LEGACY_RUPEES | No V2 markers; legacy schema/unit or missing legacy version markers; no V2-only data | Reject with LEGACY_LEDGER_NOT_SUPPORTED |
| V2_PAISE | Schema version 2, unit PAISE, valid student/session/ObjectId references, paise-only fee items, integer-safe values, exact item and ledger totals, no legacy rupee arrays/totals | May proceed only after transaction, index, feature-flag, allocation and tenant checks |
| MIXED_OR_INVALID | Conflicting/incomplete version markers, legacy rupee arrays/totals, missing session/student identity, invalid fee-head references, non-integer/negative paise, duplicate item keys or balance mismatch | Reject with MIXED_LEDGER_FORMAT |

feeItems alone is never treated as proof of V2 format.

The classifier checks this invariant for each item:

outstandingAmountPaise = amountPaise - discountPaise - waivedAmountPaise - paidAmountPaise

It also verifies that the top-level paise totals equal the sums of the item values. Missing V2 totals, unsafe integers, negative values, incomplete session identity and mixed legacy fields are rejected.

### Service enforcement

- feeReliefV2Service and feePaymentV2Service now require a verified V2 ledger and reject legacy transaction history for the same student/session-year (including alternate year labels such as 2026-27 and 2026-2027).
- Waiver/settlement preview, request and approval paths verify that selected fee-item paid amounts reconcile to existing PaymentAllocation records.
- Waiver and settlement operations continue to change only the relief bucket and outstanding amount. They do not change paidAmountPaise or PaymentAllocation documents.
- financialSetupService no longer promotes an existing legacy ledger by setting V2 markers. It rejects existing legacy/mixed ledgers and also rejects ledger generation when legacy rupee transaction history exists for that student/session year.
- V2 ledger generation now requires FEE_V2_FINANCIAL_WRITES_ENABLED=true and MongoDB transaction support. It uses a transaction and no sequential-write fallback.
- FeeLedger schema validation now rejects V2 ledgers containing legacy rupee arrays/totals and requires the academic-session reference and all paise totals.
- FeeTransaction schema validation now rejects legacy rupee amounts on V2 transactions and requires an academic-session reference.

No legacy document was converted or updated.

## 3. Read-only compatibility audit

Script: backend/scripts/phase05_1_compatibility_audit.js

The script:
- Refuses non-loopback MongoDB URIs.
- Sets autoIndex:false.
- Reads collection existence, version markers, legacy arrays/totals, paise values and transaction history.
- Reports counts and affected ledger/transaction/waiver IDs without student names or personal details.
- Does not create indexes or write documents.

### Local result

Database inspected: little_flower_school_erp (local only).

| Record type | Total | Legacy rupees | Verified V2 | Mixed/invalid |
|---|---:|---:|---:|---:|
| FeeLedger | 107 | 107 | 0 | 0 |
| FeeTransaction | 103 | 103 | 0 | 0 |
| FeeWaiver | 0 | 0 | 0 | 0 |
| FeeSettlement | 0 | — | 0 | 0 |
| PaymentAllocation | 0 | — | 0 | 0 |
| PaymentReversal | 0 | — | 0 | 0 |

The compatibility script prints all affected legacy ledger IDs and any mixed/invalid record IDs when it runs. It does not print student names, admission numbers or contact details.

## 4. Idempotency and unique-index audit

Script: backend/scripts/phase05_1_index_audit.js

The audit checks collection existence, exact index key/options, unique constraints, duplicate groups, and missing/null/empty idempotency-key behavior. It is read-only and has autoIndex:false.

### Local index results

| Collection/index | Local result |
|---|---|
| feewaivers.uq_fee_waiver_request_idempotency | Missing |
| feewaivers.uq_fee_waiver_pending_scope | Missing |
| feewaivers.uq_fee_waiver_draft_scope | Missing |
| feesettlements.uq_fee_settlement_request_idempotency | Missing |
| feeledgers.studentId_1_academicYear_1 | Present; exact unique definition |
| feeledgers.uq_fee_ledger_student_session_v2 | Present; exact partial unique definition |
| FeeTransaction idempotency, receipt and transaction indexes | Present; definitions match |
| PaymentAllocation unique transaction/item index | Present; definition matches |
| Counter unique name index | Present; definition matches |
| PaymentReversal idempotency index | Present; definition matches |

All duplicate groups checked were empty: waiver/settlement/payment idempotency keys, receipt numbers, transaction IDs, pending/draft waiver fee-item scopes, PaymentAllocation transaction-item tuples, and FeeLedger student/session identities.

The local collections for FeeWaiver and FeeSettlement exist but are empty. There are no explicit null or empty idempotency keys in them. FeeTransaction has 103 documents with a missing idempotency key, zero explicit-null keys and zero empty-string keys; its current sparse unique index excludes those missing legacy keys.

### Exact future FeeWaiver/FeeSettlement index definitions

These are the definitions required by the current service/schema. They are documentation only; **no index was created in this phase**.

~~~javascript
db.feewaivers.createIndex(
  { requestIdempotencyKey: 1 },
  {
    unique: true,
    name: "uq_fee_waiver_request_idempotency",
    partialFilterExpression: {
      requestIdempotencyKey: { $type: "string", $gt: "" }
    }
  }
);

db.feewaivers.createIndex(
  { studentId: 1, academicSession: 1, feeItemKeys: 1 },
  {
    unique: true,
    name: "uq_fee_waiver_pending_scope",
    partialFilterExpression: {
      amountUnit: "PAISE",
      approvalStatus: "PENDING"
    }
  }
);

db.feewaivers.createIndex(
  { studentId: 1, academicSession: 1, feeItemKeys: 1 },
  {
    unique: true,
    name: "uq_fee_waiver_draft_scope",
    partialFilterExpression: {
      amountUnit: "PAISE",
      approvalStatus: "DRAFT"
    }
  }
);

db.feesettlements.createIndex(
  { requestIdempotencyKey: 1 },
  {
    unique: true,
    name: "uq_fee_settlement_request_idempotency",
    partialFilterExpression: {
      requestIdempotencyKey: { $type: "string", $gt: "" }
    }
  }
);
~~~

The partial string filters deliberately exclude missing, null and empty-string legacy idempotency values. The two waiver scope indexes add database-level protection against concurrent overlapping pending/draft fee-item requests. Do not run these commands until a controlled deployment preflight has confirmed duplicates, collection contents and production index definitions.

### Ledger identity limitation

The existing unique index { studentId: 1, academicYear: 1 } is present and valid. It prevents a separate V2 ledger from coexisting with a legacy ledger for the same student/year in the same collection. This is a structural blocker, not something to work around by converting or overwriting legacy records.

A separate V2 ledger collection or a formally versioned ledger identity needs to be designed and reviewed before existing students with legacy ledgers can receive V2 billing. The current code fails closed instead of changing old data.

## 5. Replica-set integration tests

Test file: backend/tests/phase05_1_replica_set.integration.test.js

The suite requires an explicitly configured PHASE_05_1_REPLICA_SET_URI, loopback host, and the isolated database name lbs_phase05_1_test. It refuses any other database. It creates required indexes only inside that isolated test database and cleans up only its own test fixtures.

Coverage implemented:
1. Waiver approval and ledger update atomicity.
2. Settlement approval and ledger update atomicity.
3. Rollback when ledger save fails.
4. Rollback when audit-log insertion fails.
5. Concurrent waiver approval attempts.
6. Duplicate waiver idempotency retry and conflicting key reuse.
7. Concurrent overlapping waiver scope requests.
8. Settlement idempotency retry and repeated approval protection.
9. Rejection/cancellation without ledger mutation.
10. V2-looking ledger rejection when legacy transaction history exists.
11. Legacy waiver history query includes missing amountUnit and excludes V2 paise records.

**NOT RUN:** The local MongoDB topology is standalone. No local MongoDB replica-set test endpoint was configured, and replica-set infrastructure was unavailable. These 11 tests are reported as skipped/not run, not passed. No live integration writes were attempted.

## 6. Financial invariant audit

Script: backend/scripts/phase05_1_invariant_audit.js

It checks verified V2 fee-item balances, integer/negative paise values, over-waiver, PaymentAllocation reconciliation, applied waiver/settlement audit references, and reports waiver and settlement totals separately.

Local result:
- V2 ledgers available for checking: 0.
- V2 fee-item invariant issues: 0.
- Applied V2 waiver total: 0 paise.
- Applied settlement total: 0 paise.

Because there are no V2 ledgers, these checks are **not applicable to a live V2 ledger**. They must be rerun after a dedicated replica-set test dataset exists. This audit does not clear or repair historical legacy anomalies.

The previous Phase 04 read-only reconciliation recorded 10 orphan legacy FeeLedger records, 3 orphan FeeTransaction records and 1 negative legacy pending balance. All remain untouched and still require a separately approved historical reconciliation plan.

## 7. Legacy reports and student history

Code review confirmed that legacy rupee consumers continue to use non-PAISE filters, including:
- Fee waiver listing/deactivation and 100% waiver reports.
- Student profile waiver history.
- Fee collection history and fee reports.
- Admin dashboard rupee collection calculations.
- WhatsApp recent-payment reconciliation.

The legacy filter amountUnit: { $ne: 'PAISE' } includes old documents where amountUnit is missing, while V2 paise records are excluded. V2 waiver/settlement history and reporting remain in the V2 service and validate the linked ledger before counting relief amounts. Mixed/invalid ledgers are excluded from V2 reports and returned as integrity diagnostics.

The replica-set regression test for missing-unit legacy waiver visibility is implemented but remains **NOT RUN** until the isolated replica-set database is available.

## 8. Feature flags and route safety

All three local flags were checked and remain false/unset:
- FEE_V2_PAYMENTS_ENABLED
- FEE_V2_RELIEF_WRITES_ENABLED
- FEE_V2_FINANCIAL_WRITES_ENABLED

Backend gates now require:
- V2 payment feature flag, transaction support and exact payment indexes.
- V2 waiver/settlement feature flag, transaction support and exact relief indexes.
- V2 ledger-generation feature flag and transaction support.

There is no sequential-write fallback. V2 payment, relief and finance setup routes remain authenticated/admin-protected. Preview/read endpoints do not create financial writes; every write operation is guarded in the backend service, so a frontend action cannot bypass the safety gate.

## 9. Final verification

| Check | Result |
|---|---|
| Backend test suite | 63 passed, 0 failed |
| Replica-set integration tests | 11 NOT RUN / skipped |
| Backend syntax checks | Passed |
| Frontend production build | Passed |
| Read-only compatibility audit | Passed; 107 legacy ledgers, 103 legacy transactions |
| Read-only index audit | Passed; missing indexes and duplicate preflight reported |
| Read-only V2 invariant audit | Passed; 0 V2 ledgers, so V2 live invariants not applicable |
| Phase 05.1 scoped diff check | Passed |
| Full existing working-tree diff check | Reports pre-existing trailing whitespace in backend/utils/marksheetPdfCompiler.js; file was left untouched |
| Working-tree review | Completed; existing changes preserved |

The frontend build still reports the existing large MarksheetPreview chunk warning; build succeeds.

## 10. Production blockers and recommended next steps

1. Provision an isolated localhost MongoDB replica set and run the 11 integration tests against only lbs_phase05_1_test.
2. Resolve the ledger identity design. The existing student/year unique key prevents legacy and V2 ledgers from coexisting; do not convert legacy records to work around this.
3. Inspect production topology and all production index definitions using a read-only audit before preparing any index migration.
4. Run duplicate/null/missing-key preflight on production and obtain approval before creating the four missing FeeWaiver/FeeSettlement indexes.
5. Re-run compatibility and invariant audits after test infrastructure and any separately approved schema design are in place.
6. Keep all V2 flags disabled until replica-set tests, production topology/index checks, ledger identity design and controlled deployment review have passed.
7. Handle previously identified legacy reconciliation anomalies through a separate approved plan. Do not mix that work into Phase 05.1.

## 11. Change and data-safety declaration

- No historical financial document was inserted, updated or deleted.
- No collection was dropped, reset or recreated.
- No production database was accessed or changed.
- No local index was created, dropped or modified.
- No V2 payment/relief/financial-write flag was enabled.
- Existing Phase 02–05 work and unrelated working-tree changes were preserved, including frontend/src/pages/FeeReportsRegister.jsx and new_to_add/.
- No Git commit, push or deployment was performed.
- Phase 06 was not started.
