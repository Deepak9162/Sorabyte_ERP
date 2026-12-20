# Financial v2 foundation — migration and rollout plan

## Scope and safety

This document describes a future, staged migration. No migration or index build is run by Phase 02. The current FeeLedger and FeeTransaction collections remain authoritative for existing records. Their legacy rupee fields, receipt numbers, transaction identifiers and academicYear strings must not be rewritten in-place.

The application currently sets autoIndex: false; new indexes must be deployed through a reviewed, explicit index migration after preflight checks, not by application startup.

## Current data audit (local environment only)

The workspace .env points to a local MongoDB host (localhost), database little_flower_school_erp. It is a standalone topology, not a replica set or sharded cluster. This audit therefore describes only the local database and is not evidence about the production deployment.

Read-only counts at Phase 02:
- Students: 241
- Fee ledgers: 106
- Fee transactions: 103
- Fee waivers: 0
- WhatsApp outbox rows: 0
- Duplicate ledger groups by (studentId, academicYear): 0
- Orphan ledgers (student reference not found): 10
- Duplicate non-empty transactionId groups: 0
- Duplicate non-empty receiptNumber groups: 0
- Orphan transactions (student reference not found): 3
- Negative ledger monetary fields: 1 ledger has negative pendingAmount; all checked component/total fee and paid fields were non-negative
- Missing ledger studentId / academicYear: 0 / 0
- Missing transaction student / academicYear / receiptNumber: 0 / 0
- Ledger pendingAmount vs totalFee - totalPaid mismatch: 0

Observed historical session strings are not fully normalised:
- Ledgers: 2024-2025, 2025-26, 2026-2027
- Transactions: 2024-2025, 2025-2026, 2026-2027

Do not normalise these values in place. The 2025-26 / 2025-2026 difference requires an explicit reviewed alias mapping. Orphans and the negative pending balance require manual investigation before migration. No student names, receipt data or documents were changed.

## Recommended migration stages

### Stage A — production preflight
1. Confirm the actual production MongoDB host, database, topology and backup/restore procedure with the deployment owner.
2. Verify production is a replica set or sharded cluster before enabling multi-document transactions. A standalone server cannot provide MongoDB multi-document transactions.
3. Take and verify a restorable backup; record collection counts and index definitions.
4. Run read-only duplicate, orphan, missing-reference, negative-amount and balance-reconciliation reports on production.
5. Resolve duplicate keys before creating any unique index. Resolve orphan references and negative balances through approved accounting corrections; never delete or silently repair records.

### Stage B — session master backfill
1. Create one AcademicSession document per approved canonical session.
2. Preserve each source academicYear string on legacy ledgers and transactions.
3. Maintain a reviewed mapping table for legacy aliases; do not auto-map ambiguous values.
4. Set exactly one active session only after school approval. Historical sessions remain readable and are not overwritten.

### Stage C — fee head and structure setup
1. Configure FeeHead codes/categories with the school; do not assume every suggested head is used.
2. Create version 1 FeeStructure rows per session, class and fee head.
3. Convert source rupee amounts only from validated decimal strings using rupeesToPaise; reject values with more than two decimal places or unsafe integer range.
4. To change a future structure, mark the prior version inactive and create a new version with supersedes; never edit a structure already referenced by student assignments or billed items.

### Stage D — student assignments and ledger extension
1. Create session-specific StudentFeeAssignment snapshots from approved class, fee-head, discount/concession and transport data.
2. Preserve student name/admission/class/section/fee-head and transport snapshots at assignment time.
3. For legacy ledgers, leave existing monthlyFees/customFees/totalFee/totalPaid/pendingAmount untouched.
4. Populate v2 feeItems and paise summary fields only through an audited, idempotent backfill after a student/session-level reconciliation report has been approved.
5. Enforce the existing unique (studentId, academicYear) ledger identity and the new optional session identity. Do not create a second ledger for a student/session.
6. Do not infer historical fee-head allocations where source records do not prove the exact fee item.

### Stage E — transactions, allocations, waivers and audit
1. Preserve all existing FeeTransaction documents and receipt numbers.
2. Do not fabricate PaymentAllocation rows for historical transactions if the month/head split cannot be proven from source data.
3. New v2 payments must write integer amountPaise, then one or more PaymentAllocation rows whose sum equals the transaction amount exactly. Each allocation snapshots both gross originalAmountPaise and net payableAmountPaise after discounts/waivers.
4. Before commit, verify both transaction-level reconciliation and that cumulative allocations do not exceed each fee item's net payable amount.
5. Excess payment must be rejected or handled by an explicit, approved unapplied-credit workflow; it must never be silently pushed to another month/head.
6. Keep legacy FULL waivers intact. New waiver approvals must carry an approval state, approver, reason, effective session and paise amount.
7. Write append-only FeeAuditLog entries in the same MongoDB transaction as every financial mutation.
8. Reversals must create compensating transaction/allocation records; never delete or overwrite the original receipt/transaction.

### Stage F — indexes and cutover
1. Re-run duplicate checks for every proposed unique index.
2. Build indexes explicitly during a maintenance window; account for existing production index names and conflicts before applying.
3. Validate counts, receipt continuity, ledger balances, transaction totals, allocation totals and waiver totals.
4. Roll out v2 writes behind a feature flag only after all services/controllers and API serialization have been updated and tested.
5. Keep legacy reads available until reconciliation and operational sign-off are complete.

## Transaction compatibility

The local .env connection returned a MongoDB hello response without setName and without msg: isdbgrid, so the local database is standalone and does not support multi-document transactions. The production deployment could not be verified from this workspace because the configured URI points to localhost.

Production payment writes must use a replica set or sharded cluster, and a single Mongoose session with withTransaction (or equivalent transaction handling) must include:
- FeeTransaction creation,
- FeeLedger item update,
- PaymentAllocation creation and reconciliation,
- FeeAuditLog creation,
- any reversal/settlement state update.

If production is standalone, deploy/convert the database to a supported replica-set or sharded topology before enabling atomic multi-document finance writes. Do not attempt a partial transaction fallback that can leave a paid receipt without a matching ledger update.

## Compatibility notes

- Existing API fields amount, totalFee, totalPaid, pendingAmount, monthlyFees, customFees, academicYear, transactionId and receiptNumber remain present for legacy flows.
- New paise fields are explicitly tagged with amountUnit: PAISE and financialSchemaVersion: 2.
- Legacy records default to LEGACY_RUPEES; no automatic conversion is performed.
- Existing Finance services still use legacy rupee calculations. The new models are a foundation only; v2 payment orchestration, API serialization and frontend paise formatting must be implemented and switched over in a later approved phase.
