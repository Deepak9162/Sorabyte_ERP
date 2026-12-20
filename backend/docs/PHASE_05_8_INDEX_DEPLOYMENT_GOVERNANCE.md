# Phase 05.8 — Financial Index Deployment Governance

**Status: GOVERNANCE ONLY.** No index or collection was created, dropped, rebuilt or modified. The index inventory below is a controlled deployment reference derived from Phase 05.5 checklist and Phase 05.7 audit expectations. A read-only audit MATCH is not permission to deploy.

## Mandatory approval sequence

1. Written approval for exact environment/database, maintenance window and index operator.
2. Verified restorable backup and restore-test evidence.
3. Run approved read-only audit; require exact key, uniqueness and partial-filter matches for existing indexes.
4. Complete duplicate, null, missing, empty, non-string and reference preflight using the exact index predicates.
5. Resolve all blockers by documented financial review; never delete/merge/rewrite records merely to pass a unique index.
6. Obtain separate index-build approval for the specific index set and ordered plan.
7. Execute only in a separately authorized change window with application write controls and monitored capacity.
8. Re-run read-only verification; record actual definitions and build output.
9. Obtain independent financial and infrastructure sign-off before any later billing-authority or feature activation decision.

## Existing indexes — preserve unchanged

| Collection | Index | Exact key | Options |
|---|---|---|---|
| `feeledgers` | `studentId_1_academicYear_1` | `{ studentId: 1, academicYear: 1 }` | unique=true; no partial filter |
| `feeledgers` | `uq_fee_ledger_student_session_v2` | `{ academicSession: 1, studentId: 1 }` | unique=true; partial `{ academicSession: { $type: "objectId" } }`; runtime dependency |
| `paymentallocations` | `uq_payment_allocation_per_transaction_item` | `{ paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }` | unique=true; no partial filter |

These are preserve-and-verify items. Never drop, rename, rebuild or silently change their options. The FeeLedger runtime prerequisite is particularly important: a missing/mismatched definition is a hard stop, not an instruction to create it in this phase.

## FinancialLedgerIdentity

| Index | Exact key | Options |
|---|---|---|
| `uq_financial_ledger_identity_version` | `{ instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }` | unique=true; no partial |
| `uq_financial_ledger_primary_billing_authority` | `{ instituteKey: 1, student: 1, academicSession: 1 }` | unique=true; partial `{ billingAuthority: "PRIMARY" }` |
| `uq_financial_ledger_target_document` | `{ ledgerModel: 1, ledgerDocumentId: 1 }` | unique=true; no partial |
| `ix_financial_ledger_session_status_version` | `{ instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }` | unique=false; no partial |

## FeeLedgerV2

| Index | Exact key | Options |
|---|---|---|
| `uq_fee_ledger_v2_student_session` | `{ instituteKey: 1, studentId: 1, academicSession: 1 }` | unique=true; no partial |
| `uq_fee_ledger_v2_identity` | `{ ledgerIdentity: 1 }` | unique=true; no partial |
| `ix_fee_ledger_v2_student_session_item` | `{ studentId: 1, academicSession: 1, feeItems.billingMonth: 1, feeItems.feeHead: 1 }` | unique=false; no partial |

## BillingAuthorityEvent

| Index | Exact key | Options |
|---|---|---|
| `ix_billing_authority_event_identity_date` | `{ identity: 1, createdAt: -1 }` | unique=false; no partial |
| `uq_billing_authority_event_request_id` | `{ requestId: 1 }` | unique=true; partial `{ requestId: { $type: "string", $gt: "" } }` |

## FeeWaiver

| Index | Exact key | Options |
|---|---|---|
| `uq_fee_waiver_request_idempotency` | `{ requestIdempotencyKey: 1 }` | unique=true; partial `{ requestIdempotencyKey: { $type: "string", $gt: "" } }` |
| `uq_fee_waiver_pending_scope` | `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }` | unique=true; partial `{ amountUnit: "PAISE", approvalStatus: "PENDING" }` |
| `uq_fee_waiver_draft_scope` | `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }` | unique=true; partial `{ amountUnit: "PAISE", approvalStatus: "DRAFT" }` |
| `ix_fee_waiver_ledger_identity` | `{ ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }` | unique=false; partial `{ ledgerIdentity: { $type: "objectId" } }` |

## FeeSettlement

| Index | Exact key | Options |
|---|---|---|
| `uq_fee_settlement_request_idempotency` | `{ requestIdempotencyKey: 1 }` | unique=true; partial `{ requestIdempotencyKey: { $type: "string", $gt: "" } }` |
| `ledgerIdentity_1` | `{ ledgerIdentity: 1 }` | unique=false; no partial |
| `ix_fee_settlement_ledger_identity` | `{ ledgerIdentity: 1, status: 1, createdAt: -1 }` | unique=false; partial `{ ledgerIdentity: { $type: "objectId" } }` |

## PaymentAllocation V2

| Index | Exact key | Options |
|---|---|---|
| `ledgerIdentity_1` | `{ ledgerIdentity: 1 }` | unique=false; no partial |
| `uq_payment_allocation_identity_item` | `{ paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }` | unique=true; partial `{ ledgerIdentity: { $type: "objectId" } }` |
| `ix_payment_allocation_identity_item_status` | `{ ledgerIdentity: 1, feeItemKey: 1, status: 1 }` | unique=false; partial `{ ledgerIdentity: { $type: "objectId" } }` |

## Preflight requirements

- Compare exact index name, ordered key pattern, unique flag and exact partial filter.
- Check duplicate groups for every unique index's in-scope predicate.
- Separately count missing, null, empty and non-string idempotency keys.
- Inspect missing identity fields and duplicate groups for non-partial registry/V2 unique indexes; do not add partial filters to bypass them.
- Review legacy PaymentAllocation null-FeeLedger uniqueness behavior before any V2 allocation plan.
- Preserve all legacy index definitions and historical financial records.
- Treat a missing or mismatched index as BLOCKED until separately approved remediation.

## Post-deployment verification

Only after a separately approved index deployment: re-read index definitions, require exact MATCH, re-run duplicate/reference audits, compare historical anomaly counts, review database logs/replication health/latency, and attach timestamped evidence and approver. No index should be considered deployed from a local mock or test database.

## Rollback and incident escalation

Do not automatically drop an index as rollback. Stop the deployment, pause dependent financial writes according to an approved incident runbook, preserve logs and build output, notify the database owner and financial approver, and assess application compatibility. Any index removal/rebuild requires a separate impact review and explicit approval. If financial integrity or availability is uncertain, escalate as a production incident and do not attempt record-level repairs under this governance document.
