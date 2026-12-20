# Phase 03 — Dynamic fee setup implementation notes

## Scope and safety

This implementation adds dynamic academic-session, fee-head, class-structure, student-assignment, transport-snapshot and billing-preview/generation workflows. Existing FeeLedger and FeeTransaction models remain in place. The v2 ledger fields use integer paise and are stored alongside legacy rupee fields; legacy values are not converted.

No historical records were repaired, deleted, merged, migrated or backfilled. No payment or receipt is created by the new billing workflow. No production deployment, commit or push was performed.

## New files

- models/TransportFeeAssignment.js
- services/financialSetupService.js
- controllers/financialSetupController.js
- routes/financeSetupRoutes.js
- tests/financial_setup.test.js
- tests/finance_setup_routes.test.js
- frontend/src/pages/FinanceSetup.jsx

## Modified files

- models/AcademicSession.js — session billing-cycle configuration.
- models/FeeHead.js — mandatory flag.
- models/FeeStructure.js — optional flag and immutable versioned structure fields.
- models/StudentFeeAssignment.js — immutable assignment and concession snapshots.
- models/FeeLedger.js — v2 UNPAID item status, paise totals and explicit transport-assignment reference on fee items.
- services/feeService.js — legacy synchronizer returns v2 ledgers without rewriting them; legacy payment and custom-fee paths reject v2-only fee items.
- server.js — mounts /api/finance-setup.
- frontend/src/App.jsx — adds admin-only /fees/setup.
- frontend/src/layouts/Layout.jsx — Finance Setup navigation and page header.

## API endpoints

All endpoints are mounted under /api/finance-setup and require protect plus isAdmin.

### Academic sessions
- GET /sessions
- POST /sessions
- PATCH /sessions/:sessionId
- POST /sessions/:sessionId/activate
- POST /sessions/:sessionId/close

### Fee heads
- GET /fee-heads
- POST /fee-heads
- PATCH /fee-heads/:feeHeadId

### Fee structures
- GET /structures?academicSession=&classId=
- POST /structures/preview
- POST /structures

### Student assignments
- GET /assignments?studentId=&academicSession=&classId=&status=
- GET /assignments/student/:studentId/session/:sessionId
- POST /assignments
- POST /assignments/bulk

### Transport
- GET /transport?studentId=&academicSession=&status=
- POST /transport

### Billing and ledger
- POST /billing/preview
- POST /billing/generate
- GET /ledger/student/:studentId/session/:sessionId
- GET /ledger/class/:classId/session/:sessionId

## Billing rules

- Monetary values are integer paise and validated as safe integers.
- Monthly periods follow the session's configured cycle start month; default cycle start is April.
- Mid-session admissions begin at the admission/effective month. Quarterly and half-yearly billing starts at the next complete configured billing period when admission falls inside a period.
- Custom installments use their configured amount and due date. One-time fees use their configured due date.
- Fee structure revisions are versioned. Prior version's effective end is closed at the preceding month boundary. Existing ledger items are not rewritten.
- Existing billed months are protected by stable fee-head/period keys and coverage-month overlap checks, including when frequency changes.
- Assignment and transport snapshots are immutable. Class changes create a superseding assignment version.
- Transport is student-wise only. No route master exists in the current backend; route IDs/names are rejected rather than accepted as unverified references. Enabled transport requires the student's transport mode to be School Bus and a positive monthly amount.
- Repeated generation skips existing keys/covered periods. Legacy ledgers with a different year label are not auto-aliased; generation stops and requests manual reconciliation rather than creating a parallel ledger.
- Bulk assignment/generation is sequential and reports per-student outcomes; it is not atomic.

## Legacy receipt compatibility boundary

The old receipt engine reads legacy monthlyFees and stores legacy rupee values. It does not yet allocate payments against v2 feeItems/PaymentAllocation. The legacy synchronizer therefore does not rewrite a v2 ledger, and legacy payment/custom-fee writes are blocked for ledgers containing v2 fee items. Existing legacy-only ledgers continue through the original receipt flow. Live v2 payment processing is intentionally out of scope for Phase 03 and must be implemented and tested in a later approved phase.

## Phase 02 gaps identified

- PaymentAllocation is defined and validated but the legacy live payment service does not yet create/apply allocations to v2 fee items.
- Existing receipt, WhatsApp, dashboard and report serializers remain primarily legacy-rupee/monthlyFees based. Phase 03 blocks legacy payment writes against generated v2 ledgers instead of silently charging from a second calculation.
- Legacy fee endpoints still contain hardcoded academic-year assumptions. The new Finance Setup routes resolve sessions from MongoDB and do not use those defaults.
- Legacy waiver workflows are not yet fully connected to the v2 assignment/concession snapshot flow.
- Declared MongoDB indexes are not automatically built because the app uses autoIndex false.

## Historical reconciliation

See PHASE_03_HISTORICAL_RECONCILIATION.md. It is a read-only local-database report documenting 10 orphan ledgers, 3 orphan transactions, one negative pending balance and historical session-label variants. The database was not modified. The audit was against local MongoDB only; production database contents were not inspected.

## Database/index deployment notes

Schema index declarations exist for session uniqueness, fee-head code uniqueness, versioned structures/assignments, transport assignment versions and ledger item identity. The backend connects with autoIndex false; indexes have not been built. Review and explicitly schedule index creation after checking existing production data for conflicts. No migration or index build was run in this phase.

The local MongoDB instance audited previously is standalone. Multi-document transactions are not available there. Production topology has not been verified. Bulk operations are therefore implemented as idempotent sequential writes with per-record results, not as a claimed atomic transaction.

## Verification

- Backend syntax checks: passed.
- npm test: 22/22 passed.
- node tests/validate_models.js: passed.
- Frontend npm run build: passed.
- Build emits the existing large MarksheetPreview chunk warning; no build error.
- No authenticated end-to-end API test against a populated DB was run.
- No live ledger generation was run against school records.

## Remaining production gates

1. Review Phase 03 schema changes and the v2/legacy receipt boundary.
2. Inspect production DB topology and read-only data/index conflicts.
3. Approve and build the declared indexes.
4. Run authenticated staging API/UI smoke tests with synthetic students, sessions, fee heads and structures.
5. Student and Class models do not currently expose instituteKey/instituteId. The new service checks institute ownership only when those fields exist; full multi-institute ownership enforcement requires a separately approved schema/tenant design.
6. Add Phase 04 v2 payment allocation and receipt support before collecting against generated v2 ledgers.
