# Phase 04 — payment engine implementation notes

## Scope and safety

Phase 04 adds a separate V2 payment path. It does not route V2 fee items through legacy `monthlyFees`, and it does not change the legacy `/api/fees/pay` processing workflow.

V2 collection is fail-closed. `FEE_V2_PAYMENTS_ENABLED` must be explicitly `true`, the connected MongoDB must be a replica set or sharded cluster, required unique indexes must exist, and the selected AcademicSession must have `feeCollectionEnabled=true`. No local environment flag was enabled.

## Files created

- `backend/services/feePaymentV2Service.js` — V2-only preview, allocation, collection, history, receipt lookup, reversal request and atomic reversal processing.
- `backend/controllers/feePaymentV2Controller.js` — V2 API controller and typed error responses.
- `backend/routes/feePaymentV2Routes.js` — admin-protected V2 routes.
- `backend/tests/fee_payment_v2.test.js` — pure allocation, paise validation, idempotency schema and fail-closed tests.
- `backend/tests/fee_payment_v2_routes.test.js` — route registration and admin authorization tests.
- `backend/scripts/phase04_readonly_audit.js` — raw amount/topology/index inspection.
- `backend/scripts/phase04_index_audit.js` — duplicate and index inspection.
- `backend/scripts/phase04_receipt_counter_audit.js` — receipt counter reconciliation.
- `backend/scripts/phase04_reconciliation_audit.js` — orphan and negative-balance audit.
- `backend/docs/PHASE_04_HISTORICAL_RECONCILIATION.md` — detailed read-only reconciliation findings.

## Files modified

- `backend/models/FeeTransaction.js` — immutable V2 idempotency fingerprint, bank reference, collector and receipt snapshot fields; V2 validation requires paise amount and idempotency identity.
- `backend/models/PaymentReversal.js` — immutable reversal idempotency key and unique index declaration.
- `backend/server.js` — mounts `/api/fees/v2` before the legacy `/api/fees` router to avoid the legacy `/:classId/:rollNumber` route matching `/v2/status`.
- `backend/services/feeService.js` — exposes ledger schema version to Finance UI and rejects V2 transactions from the legacy rupee PDF renderer; legacy processing remains V1-only.
- `backend/utils/pdfGenerator.js` — prevents legacy receipt PDF generation from interpreting V2 paise transactions as rupees.
- `frontend/src/pages/FeeCollection.jsx` — embeds the V2 workspace and hides legacy payment panels for a V2 ledger.
- `frontend/src/components/V2FeePaymentWorkspace.jsx` — session/fee-item selection, balance display, preview, payment method, confirmation, idempotent submission and V2 payment history.
- `backend/tests/financial_models.test.js` — updates V2 transaction and reversal validation fixtures for required idempotency fields.

## API endpoints

Mounted at `/api/fees/v2`; every route requires `protect` and `isAdmin`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/status` | Feature flag, transaction topology and unique-index readiness |
| GET | `/ledger/:studentId/:academicSessionId` | V2 student ledger and fee-item balances |
| POST | `/preview` | Read-only allocation preview |
| POST | `/collect` | Atomic V2 collection; rejected unless safety gates pass |
| GET | `/history/:studentId/:academicSessionId` | Session-wise transactions and allocations |
| GET | `/receipt/:receiptNumber` | V2 receipt identity and allocation snapshot (JSON; PDF is Phase 06) |
| POST | `/reversals` | Create an idempotent reversal request |
| POST | `/reversals/:reversalId/approve` | Atomically approve/process and restore fee-item balances |

## Allocation and collection workflow

- The client sends selected fee-item keys and a payment amount in integer paise. The backend reloads the student, session and V2 ledger; frontend balances are never authoritative.
- The backend verifies selected keys are unique and belong to the student's V2 ledger; verifies `amount - discount - waiver - paid = outstanding`; and rejects paid/waived items and overpayments.
- Allocation follows the submitted fee-item priority and consumes each selected item's outstanding amount until the payment is exactly allocated. Any unallocated remainder or overpayment is rejected.
- Existing PaymentAllocation records are reconciled against each selected fee item's `paidAmountPaise` before and after collection, including compensating reversal allocations.
- The successful offline collection creates FeeTransaction, PaymentAllocation rows, updates FeeLedger fee-item balances and paise totals, creates FeeAuditLog and assigns a receipt number in one MongoDB transaction.
- The same idempotency key and payload returns the existing transaction; a different payload using the same key is rejected. Unique index conflicts are handled as duplicate attempts.
- `ONLINE` creates a `Pending` transaction only. It does not create allocations, mark ledger items paid or create a receipt number. No verified payment gateway was found in the repository.
- Reversal requests require a reason and idempotency key. Approval checks cumulative reversed amount, restores balances from original allocation references, creates compensating allocation records and writes audit history in one transaction. Original transactions are never deleted.

## Receipt compatibility

V2 receipt identity is stored in immutable `FeeTransaction.receiptSnapshot`, with student, class, session, collector, payment method, date, amount and allocation snapshots. The existing Counter sequence is shared with legacy receipts using `SCH-YYYY-XXXX`.

Legacy PDF generation explicitly rejects V2 paise transactions. V2 receipt identity lookup is available as JSON; the formatted V2 PDF and WhatsApp delivery remain Phase 06 work.

## Tests

- Backend test suite: 34/34 passed.
- `node tests/validate_models.js`: passed.
- Backend `node --check` validation for the V2 service, controller, routes, models and audit scripts: passed.
- Frontend `npm run build`: passed. Existing `MarksheetPreview` chunk-size warning remains.
- Replica-set transaction rollback, concurrent payment, idempotency race and reversal integration tests were not run because no isolated replica-set test database was available.

## Local verification and production blockers

- Local MongoDB `hello` reports standalone topology (`setName` absent, not mongos). Transactions are unavailable.
- Local `FEE_V2_PAYMENTS_ENABLED` is not enabled.
- Current local database has 0 V2 ledgers, 0 V2 transactions, 0 PaymentAllocation documents and 0 PaymentReversal documents.
- Local index audit currently finds all required unique indexes present: V2 FeeTransaction idempotency, PaymentAllocation payment/ledger/item identity, PaymentReversal idempotency, FeeLedger student/session, receipt number, transaction ID and Counter name.
- Duplicate preflight groups for receipt numbers, transaction IDs, idempotency keys, allocation identity and counter names were zero before the new unique indexes appeared.
- Audit scripts initially triggered Mongoose auto-indexing because models were imported before connecting. This created the declared FeeTransaction idempotency, PaymentAllocation unique identity, PaymentReversal idempotency, FeeLedger V2 student/session and related query indexes on the local database. No financial documents were written. Audit scripts now explicitly disable autoIndex before importing models.
- Production MongoDB topology, indexes and conflicts were not inspected; production credentials were not available.
- Student/Class models do not expose a consistent institute ownership key. The V2 service rejects mismatched tenant keys if the documents carry them, but complete multi-institute isolation requires a separate approved schema/tenant design.
- No `Sorabyte-Fee-Collection-v3.html` file or matching fee-collection HTML reference was found in the local repository. The screenshot mentioned in the brief was not attached in this conversation.
- Full transaction rollback, concurrent-write and retry tests require an isolated replica-set test database; none was available, so no live school database was used as a test fixture.

**V2 payment writes remain disabled.** The implementation deliberately rejects payment and reversal writes until transaction topology, unique indexes, session enablement and feature flag are all verified. No explicit database migration or index-build command, historical repair, deployment, commit or push was performed. Mongoose auto-indexing did create the local indexes described above; this is documented in the reconciliation report.