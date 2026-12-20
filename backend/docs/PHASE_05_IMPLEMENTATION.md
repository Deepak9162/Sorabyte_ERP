# PHASE 05 — Waiver, Concession & Settlement Management

## Status

- Local implementation: completed for the V2 paise-ledger relief workflow.
- Financial writes: blocked until MongoDB transaction topology and required unique indexes are available.
- V2 payment feature flag: unchanged and remains disabled.
- No historical financial records were migrated, repaired, deleted or rewritten.
- No commit, push or deployment performed.

## Pre-implementation audit

Reviewed FeeWaiver, FeeSettlement, FeeAuditLog, FeeLedger, PaymentAllocation, StudentFeeAssignment, feeWaiverService, feePaymentV2Service, financialSetupService, Finance collection UI, fee reports and Phase 03/04 implementation/reconciliation documents.

Findings:
1. Legacy FeeWaiver operations use rupee-based monthly/custom fee fields. The new relief workflow therefore uses amountUnit PAISE and only accepts V2 FeeLedger records.
2. Existing FeeSettlement was a basic settlement record without a complete request/approval/application lifecycle.
3. FeeAuditLog is append-only and was extended with an academic-session reference for filterable relief history.
4. V2 FeeLedger items already reconcile integer paise as Original - Discount - Waiver - Paid = Outstanding. New application references were added to fee items without changing immutable assignment/fee snapshots.
5. PaymentAllocation is not modified by concession or settlement operations.
6. Legacy rupee reports, student profile history and WhatsApp receipt reconciliation now exclude V2 paise records; V2 relief reports remain separate from collection/revenue reports.
7. Phase 04 audit found zero V2 FeeLedger and zero V2 FeeTransaction records locally. The new V2 relief APIs cannot yet be exercised against an existing local V2 student ledger.
8. The reference file Sorabyte-Fee-Collection-v3.html was not found in the repository; implementation followed the existing Finance/Phase 01–04 code and audited schema.
9. Phase 03 ledger generation can mark an existing legacy FeeLedger as V2 while retaining legacy monthly/custom fee arrays and rupee totals. The Phase 05 relief service now rejects any such mixed-format ledger. A safe separation strategy is still required before those students can receive V2 relief.

## Files created

- backend/services/feeReliefV2Service.js — V2-only waiver, settlement, approval, report and audit workflow.
- backend/controllers/feeReliefV2Controller.js — authenticated controller handlers.
- backend/routes/feeReliefV2Routes.js — admin-protected API routes.
- backend/tests/fee_relief_v2.test.js — synthetic paise calculation, allocation, model and approval-policy tests.
- backend/tests/fee_relief_v2_routes.test.js — route and authorization registration tests.
- backend/scripts/phase05_index_audit.js — read-only topology, index and duplicate preflight.
- frontend/src/components/V2FeeReliefWorkspace.jsx — responsive Finance relief workspace.

## Files modified

- backend/models/FeeWaiver.js — V2 workflow statuses, scope, idempotency, request/approval/rejection/cancellation fields and indexes.
- backend/models/FeeSettlement.js — draft/request/approval/application lifecycle, references, idempotency and approval snapshots.
- backend/models/FeeAuditLog.js — academicSession reference for adjustment history.
- backend/models/FeeLedger.js — append-only waiver/settlement application references per fee item.
- backend/models/AcademicSession.js — session-level concession approval policy.
- backend/services/financialSetupService.js — validates and saves concession approval policy updates.
- backend/services/feeWaiverService.js — legacy queries restricted to non-PAISE records so pre-versioned legacy waivers remain visible while V2 records stay separate.
- backend/services/feeService.js — legacy rupee ledger, payment and waiver report reads exclude V2 paise records; legacy fee details reject V2 ledgers.
- backend/services/adminService.js — rupee revenue aggregations and legacy ledger summaries exclude V2 records.
- backend/services/whatsappQueueService.js — legacy receipt reconciliation excludes V2 payments until the V2 WhatsApp receipt workflow is implemented.
- backend/controllers/feeController.js — legacy waiver deactivation, monthly fee details, pending-student and collection reports are isolated from V2 records.
- backend/controllers/studentController.js — legacy student profile waiver/ledger reads exclude V2 records.
- backend/server.js — mounts /api/fees/v2/relief.
- frontend/src/pages/FeeCollection.jsx — Finance entry point for the relief workspace.

Existing uncommitted Phase 02–04 changes and the pre-existing frontend/src/pages/FeeReportsRegister.jsx / new_to_add/ work were preserved. The new_to_add/sorabyte-fee-reports.html reference remains excluded from this phase's changes.

## Workflow and safety

### Waivers

- Supports full 100%, percentage, and fixed-amount relief using integer paise.
- Fee head selection is database-driven through FeeHead IDs. Tuition, transport, admission, examination and custom fee heads are represented by configured FeeHead records, not hardcoded fee categories.
- Scopes: selected fee head, selected billing items, or all fee heads/items in the selected student's academic session.
- Mandatory reason, preview of eligible outstanding, requested relief and remaining payable.
- Requests can be saved as DRAFT or submitted as PENDING.
- Approval policy is stored per AcademicSession. Default: admin approver and requester cannot self-approve. Admin can configure the self-approval rule in the Finance relief workspace.
- Preview and approval require a pure V2 paise ledger. If legacy monthly/custom fee arrays or non-zero legacy rupee totals remain on the same ledger document, the request is rejected with MIXED_LEDGER_FORMAT.
- Approval re-reads the current V2 ledger in the transaction. Full waiver requests fail if outstanding changed since the request; all requests fail if they exceed current eligible outstanding.
- Approval and application complete atomically. Final status becomes APPLIED; approval details and each ledger item adjustment are audited.

### Settlement

- Student/session/fee-head/item-specific partial or full write-off/adjustment requests.
- Settlement reference, reason, requested amount, approved amount, requester, approver, timestamps and status are stored.
- Draft, pending, approved, applied, rejected and cancelled lifecycle is supported.
- Settlement application is recorded in FeeSettlement and per-item settlementApplications references. The ledger's existing waivedAmountPaise relief deduction bucket is used so the prescribed outstanding formula remains unchanged; settlement records remain separately reportable and are never recorded as payments.

### Ledger and audit

- Formula remains: Original Amount - Discount - Waiver - Paid = Outstanding.
- Waiver/settlement code never increases or changes paidAmountPaise and never creates FeeTransaction or PaymentAllocation documents.
- Existing paid allocations and historical fee snapshots are preserved.
- Fee item status is recalculated as WAIVED, PAID, PARTIAL or UNPAID.
- Duplicate request keys are protected by unique sparse indexes and request fingerprints. Duplicate pending waiver scopes are rejected. Re-approval of an APPLIED record is idempotent.
- Concurrent requests re-read and write the ledger in MongoDB transactions; an over-balance second approval fails rather than creating a negative balance.
- FeeAuditLog stores before/after item balances, adjustment amount, reason, actor, session and related waiver/settlement ID. It is append-only.

## New APIs

All endpoints are under /api/fees/v2/relief and require protect + isAdmin.

- GET /status
- POST /waivers/preview
- POST /waivers, GET /waivers, GET /waivers/:waiverId
- POST /waivers/:waiverId/submit, POST /waivers/:waiverId/approve
- POST /waivers/:waiverId/reject, POST /waivers/:waiverId/cancel
- GET /students/:studentId/history
- GET /reports
- POST /settlements, GET /settlements
- POST /settlements/:settlementId/submit, POST /settlements/:settlementId/approve
- POST /settlements/:settlementId/reject, POST /settlements/:settlementId/cancel
- GET /adjustments

Reports separate waiver and settlement amounts from collected payments and include student-, class-, fee-head- and session-wise summaries, pending approval amounts and rejected waiver counts.

## Read-only local infrastructure audit

node scripts/phase05_index_audit.js was run with autoIndex disabled. It did not create indexes or modify documents.

Local findings:
- MongoDB topology: standalone; no replica set or sharded cluster.
- uq_fee_ledger_student_session_v2: present.
- uq_fee_waiver_request_idempotency: missing.
- uq_fee_settlement_request_idempotency: collection/index unavailable because the collection does not yet exist.
- Duplicate idempotency key groups: zero.
- FeeWaiver documents: 0; V2 FeeWaiver documents: 0; FeeSettlement documents: 0.
- Required index migration has not been run. The service checks transaction support and all required unique indexes before every write and fails closed if any are missing.

## Validation

- Backend npm test: 44/44 passed.
- Backend node --check: all touched backend models, services, controllers, routes, server and audit script passed.
- Frontend npm run build: passed. Existing large MarksheetPreview chunk warning remains.
- Scoped git diff --check: passed.
- Synthetic tests cover full, percentage and fixed paise calculations, over-waiver rejection, multi-item allocation, duplicate application prevention, unchanged paid amounts, settlement allocation, ledger total reconciliation, model validation, admin/self-approval policy and fail-closed transaction checks.
- Replica-set transaction rollback, concurrent database approvals and live ledger integration were not run because the available local MongoDB is standalone and contains no V2 fee ledgers. No production database was inspected.

## Remaining production blockers

1. Configure MongoDB as a replica set or sharded cluster with transaction support.
2. Run duplicate preflight and explicitly create the three required unique indexes only after approval:
   - feewaivers.uq_fee_waiver_request_idempotency
   - feesettlements.uq_fee_settlement_request_idempotency
   - feeledgers.uq_fee_ledger_student_session_v2
3. Verify equivalent topology and indexes on production; production access was not available.
4. Generate/verify V2 paise fee ledgers for intended students through the approved Phase 03 billing workflow. Current local audit found zero V2 ledgers.
5. Run isolated replica-set integration tests for transaction rollback, concurrent approval and duplicate-key races before enabling relief writes.
6. Review institute ownership consistency for Student/Class records; the earlier Phase 04 audit identified incomplete tenant keys.
7. Verify the configured approval policy and dynamic fee-head mapping against school operational policy.
8. Resolve the Phase 03 mixed-ledger design safely. Existing legacy ledgers must not be relabelled V2 while retaining rupee arrays/totals; V2 relief rejects such records.
9. V2-aware revenue dashboards and V2 WhatsApp receipt rendering remain deferred; legacy rupee dashboards/receipt reconciliation exclude V2 records rather than misreading paise.

No payment feature flag was enabled. No legacy financial documents were changed. No migration, historical repair, index creation, commit, push or deployment was performed.

**Phase 05 implementation is local and fail-closed. Stop here; Phase 06 has not been started.**
