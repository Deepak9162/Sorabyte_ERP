# PHASE 05.4 — Billing Authority, Cutover Safety & V2 Readiness Report

**Project:** LBS School ERP — Finance & Fee Management
**Architecture:** Phase 05.2 Option C — FinancialLedgerIdentity registry + separate FeeLedgerV2
**Execution:** Local code implementation and read-only verification completed; authority writes remain fail-closed
**Stop boundary:** Phase 05.4 only. No Phase 05.5 or Phase 06 work started.

## 1. Recovery and preservation

- Inspected the Git working tree before edits.
- Preserved the existing Phase 02–05.3 worktree, including earlier uncommitted files and the untracked `new_to_add/` reference folder.
- No reset, checkout, restore, clean, destructive overwrite, commit, push or deployment was performed.
- No school database documents, collections or indexes were written, created, altered or dropped in this phase.
- No environment flag was enabled.

## 2. Authority lifecycle implemented

### Supported states

Authority:
- `NONE`
- `PRIMARY`
- `HISTORICAL`

Lifecycle:
- `ACTIVE`
- `READ_ONLY`
- `CLOSED`

### Controlled operations

1. **Register an existing legacy authority:** Admin can explicitly register one verified legacy FeeLedger as `LEGACY_RUPEES / PRIMARY / ACTIVE`. The operation writes only the identity registry and an audit event; it does not modify the legacy ledger, payments, waivers or settlements.
2. **Assign V2 PRIMARY:** Only an existing V2 identity can be assigned PRIMARY. The V2 identity must be active, eligible, have no unsafe legacy overlap, and pass transaction/index readiness checks. Newly created V2 identities are forced to start as `NONE`; direct PRIMARY creation through the V2 ledger-generation service is rejected.
3. **Retire PRIMARY:** A current PRIMARY becomes `HISTORICAL / READ_ONLY`, with an effective-until date. The old authority must be retired before another can become PRIMARY.
4. **Set READ_ONLY:** An ACTIVE identity can be made READ_ONLY. If it was PRIMARY, it is simultaneously changed to HISTORICAL.
5. **Close:** An identity can be closed. A CLOSED identity cannot be silently reactivated by the transition workflow.

The model rejects PRIMARY unless lifecycle is ACTIVE and an effective-from date is present. HISTORICAL must be READ_ONLY or CLOSED. Authority transitions require actor, reason, effective date, previous state and new state.

### Immutable transition history

Created `BillingAuthorityEvent` as an append-only audit model. It stores:
- Identity, institute, student and academic session.
- Event type.
- Previous/new authority.
- Previous/new lifecycle.
- Effective date.
- Actor and mandatory reason.
- Creation timestamp.

Normal update/delete query operations are blocked by model middleware. Authority writes require the history collection and its required index to exist already; the service never creates the collection or indexes implicitly.

## 3. Cutover eligibility and legacy protection

Created a read-only eligibility assessment in `billingAuthorityService.js`.

It checks:
- Student active status and academic-session validity/institute ownership.
- Matching legacy FeeLedger records and duplicate ledgers.
- Legacy FeeTransaction history.
- Waiver and settlement history.
- PaymentAllocation and financial-reference consistency.
- Outstanding balance, negative pending values and ledger arithmetic.
- Orphan ledger/transaction references in the academic session.
- Existing identity records and duplicate PRIMARY authority.
- V2 identity-to-ledger target consistency.
- Legacy/V2 overlap and post-retirement legacy payments.

Classification values:
- `ELIGIBLE_FOR_MANUAL_CUTOVER`
- `LEGACY_ONLY`
- `BLOCKED_ORPHAN`
- `BLOCKED_NEGATIVE_BALANCE`
- `BLOCKED_DUPLICATE_AUTHORITY`
- `BLOCKED_INCONSISTENT_HISTORY`
- `BLOCKED_MISSING_DATA`

Every assessment returns reasons and supporting record IDs. Orphan records in the relevant academic session block cutover.

### No automatic balance migration

A legacy ledger can only be followed by V2 ledger creation after:
- Its LEGACY identity has been explicitly registered.
- The legacy PRIMARY has been retired to HISTORICAL and READ_ONLY/CLOSED.
- The legacy ledger has a fully reconciled zero outstanding balance.
- No legacy payment exists after the retirement effective date.

The new V2 ledger starts with NONE authority and no migrated balance. No historical financial values are copied, rewritten or deleted. V2 PRIMARY is a separate explicit admin transition.

This is intentionally conservative. Students with legacy financial history and no registered legacy identity remain LEGACY_ONLY until an admin explicitly registers and reviews the existing ledger.

## 4. Duplicate-billing prevention

- Added shared `assertPrimaryAuthority` checks used by V2 payment and V2 relief/settlement services.
- V2 payment and relief require matching `V2_PAISE / PRIMARY / ACTIVE`.
- Legacy collection remains compatible for students with no identity record. Once an identity exists, legacy collection requires `LEGACY_RUPEES / PRIMARY / ACTIVE`; HISTORICAL, NONE, READ_ONLY, CLOSED or V2 PRIMARY identities cannot collect through the legacy endpoint.
- New V2 identity creation cannot directly set PRIMARY.
- Authority assignment checks for an existing PRIMARY within the transaction and relies on the partial unique PRIMARY index for concurrency safety.
- A new PRIMARY effective date cannot overlap a previously retired authority's effective-until date.
- All authority writes require MongoDB transaction support. No sequential-write fallback exists.

## 5. Admin API and frontend

All endpoints are mounted under `/api/finance/billing-authority` and protected by authentication plus admin-role middleware.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/overview` | Billing identity overview |
| POST | `/eligibility/preview` | Read-only student/session eligibility |
| POST | `/legacy/register/preview` | Preview explicit legacy authority registration |
| POST | `/legacy/register` | Transactional legacy PRIMARY registration |
| GET | `/history` | View authority event history |
| POST | `/transition/preview` | Preview authority/lifecycle transition and write readiness |
| POST | `/transition` | Transactional authority/lifecycle transition |

Added admin UI at `/fees/billing-authority`, with sidebar navigation:
- Billing authority overview.
- Student/session eligibility assessment and blocked reasons.
- Legacy authority registration preview/confirmation.
- PRIMARY assignment, retirement, READ_ONLY and close previews.
- Explicit confirmation before a transition.
- Authority history.
- Write-readiness blockers displayed before confirmation.

The page does not expose payment collection actions. Existing V2 payment/relief workspaces remain gated by their existing readiness checks and flags.

## 6. Index deployment plan and read-only audit

Created:
- `backend/scripts/phase05_4_readonly_index_audit.js`
- `backend/docs/PHASE_05_4_INDEX_DEPLOYMENT_PLAN.md`

The audit:
- Connects only to the configured loopback/local MongoDB URI.
- Sets `autoIndex=false`.
- Uses native read operations.
- Checks duplicates before recommending unique indexes.
- Checks the existing FeeLedger index.
- Checks identity, PRIMARY, FeeLedgerV2, waiver, settlement, allocation and authority-event index readiness.
- Does not create collections or indexes.

### Current local database results

Database: `little_flower_school_erp`

| Check | Result |
|---|---:|
| Legacy FeeLedger records | 107 |
| Legacy FeeTransaction records | 103 |
| FinancialLedgerIdentity records | 0 |
| FeeLedgerV2 records | 0 |
| BillingAuthorityEvent records | 0 |
| Existing FeeLedger unique index | MATCH |
| Duplicate identity groups | 0 |
| Duplicate PRIMARY groups | 0 |
| Duplicate FeeLedgerV2 groups | 0 |
| Duplicate waiver/settlement idempotency groups | 0 |

Existing legacy unique index preserved:
- `studentId_1_academicYear_1`
- Unique key: `{ studentId: 1, academicYear: 1 }`

The current database contains the `financialledgeridentities` and `feeledgerv2` collection names, but both contain zero documents. The prior Phase 05.3 report recorded those collections as absent; this Phase 05.4 read-only inspection now observes them present and empty. This phase did not create them, and their origin is not inferred. The `billingauthorityevents` collection is absent.

Required registry, V2, waiver, settlement and payment-allocation indexes are missing. The write service checks index readiness and fails closed. No index was created or modified.

## 7. Historical anomaly protection

The latest native read-only audit reconfirmed:
- **10 orphan FeeLedger records**
- **3 orphan FeeTransaction records**
- **1 negative-pending FeeLedger**

The negative-pending ledger remains:
- ID: `6a591aec2b41165b6165c916`
- Total fee: ₹9,000
- Total paid: ₹2,00,02,000
- Pending: -₹1,99,93,000

All anomaly records remain unchanged. No repair, delete, reassignment, migration or automatic cutover was performed. The orphan references cause eligibility to be blocked for affected academic sessions.

## 8. Tests and verification

### Backend suite

Final command: `npm test` in `backend/`.

| Result | Count |
|---|---:|
| Passed | 82 |
| Failed | 0 |
| Skipped / NOT RUN | 12 |
| Total | 94 |

New unit coverage includes:
- Admin-only route registration.
- Mandatory authority event actor/reason/state fields.
- Historical lifecycle validation.
- No direct PRIMARY assignment during V2 ledger creation.
- V2 PRIMARY requirement for payment/relief.
- Legacy compatibility without identity and PRIMARY enforcement once registered.
- Transaction-unavailable fail-closed behavior.

### Replica-set integration

**NOT RUN.** Local MongoDB topology audit returned:
- Replica set: `null`
- Mongos: `false`
- Transaction-capable: `false`

The 12 skipped tests are inherited Phase 05.1 and Phase 05.3 replica-set tests. The Phase 05.4 transactional integration scenarios are also NOT RUN:
- Authority assignment atomicity.
- Authority retirement atomicity.
- Concurrent PRIMARY assignment.
- Failed-transition rollback.
- Cutover eligibility revalidation inside the transaction.
- Duplicate PRIMARY prevention under concurrency.
- Payment rejection without PRIMARY.
- Legacy payment with LEGACY PRIMARY.
- V2 payment rejection without V2 PRIMARY.
- Transaction-unavailable fail-closed integration behavior.

The transaction-unavailable fail-closed behaviour has a passing unit test, but no replica-set integration result is claimed.

### Syntax

Passed: `node --check` for 271 backend JavaScript files (excluding node_modules).

### Frontend production build

Passed: `npm run build` in `frontend/`.

Vite emitted the existing large-chunk warning for MarksheetPreview (about 2.83 MB minified). Build completed successfully.

## 9. Feature flags

Latest read-only audit reports all three flags as unset:
- `FEE_V2_PAYMENTS_ENABLED`
- `FEE_V2_RELIEF_WRITES_ENABLED`
- `FEE_V2_FINANCIAL_WRITES_ENABLED`

No environment file was changed to activate them.

## 10. Remaining blockers

1. **Replica-set infrastructure:** all transactional/concurrency integration scenarios remain NOT RUN.
2. **Index rollout:** required identity, PRIMARY, V2, waiver, settlement and allocation indexes are missing. A separately approved index deployment is required.
3. **Authority event store:** `billingauthorityevents` collection and its index are absent. Authority writes are intentionally blocked until separately provisioned.
4. **Existing anomalies:** 10 orphan ledgers, 3 orphan transactions and one negative-pending ledger remain unresolved. Affected sessions are not eligible for cutover.
5. **Legacy identity onboarding:** legacy students without a registry identity continue on the legacy compatibility path until an admin explicitly registers the existing ledger as LEGACY PRIMARY. No automatic promotion occurs.
6. **Production readiness:** no production topology/index audit was performed. Local findings do not establish production readiness.
7. **V2 activation:** all financial flags remain unset; payment and relief writes remain disabled.

## 11. Phase 05.4 files

### Created for Phase 05.4
- `backend/models/BillingAuthorityEvent.js`
- `backend/services/billingAuthorityService.js`
- `backend/controllers/billingAuthorityController.js`
- `backend/routes/billingAuthorityRoutes.js`
- `backend/scripts/phase05_4_readonly_index_audit.js`
- `backend/tests/billing_authority.test.js`
- `backend/docs/PHASE_05_4_INDEX_DEPLOYMENT_PLAN.md`
- `backend/docs/PHASE_05_4_BILLING_AUTHORITY_REPORT.md`
- `frontend/src/pages/BillingAuthorityManagement.jsx`

### Modified for Phase 05.4
- `backend/models/FinancialLedgerIdentity.js`
- `backend/services/financialLedgerIdentityService.js`
- `backend/services/feePaymentV2Service.js`
- `backend/services/feeReliefV2Service.js`
- `backend/services/feeService.js`
- `backend/server.js`
- `backend/tests/phase05_3_identity.integration.test.js`
- `frontend/src/App.jsx`
- `frontend/src/layouts/Layout.jsx`

The repository also contains pre-existing uncommitted Phase 02–05.3 files and unrelated edits. They were preserved and are not attributed to Phase 05.4.

## 12. Safety confirmation and stop point

- No historical financial data modification or migration.
- No production database writes.
- No school database collection creation/drop.
- No school database index creation/drop.
- No financial feature flag activation.
- No sequential-write fallback.
- No commit, push or deployment.
- No Phase 05.5 or Phase 06 work started.

**Phase 05.4 implementation and local verification are complete to the extent possible in the current environment.** Billing authority writes remain fail-closed until replica-set support, the required indexes and the append-only event store are separately deployed and verified.
