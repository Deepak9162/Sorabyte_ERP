# Phase 05.4 — Read-only Index Deployment Plan

**Scope:** Planning only. No index or collection operation was executed by Phase 05.4.

## Deployment preconditions

1. Take a verified backup and agree on a maintenance window.
2. Run the read-only Phase 05.4 duplicate preflight against the intended target database.
3. Resolve every duplicate group before attempting a unique index.
4. Confirm the target database is a replica set or sharded cluster before any authority transition.
5. Review and approve a separate index rollout. Do not run syncIndexes() or application auto-indexing against the school database.
6. After rollout, rerun the read-only audit and verify exact key, uniqueness and partial-filter definitions.

## Existing legacy index to preserve

| Collection | Index | Definition | Required action |
|---|---|---|---|
| feeledgers | studentId_1_academicYear_1 | unique { studentId: 1, academicYear: 1 } | Preserve unchanged |

## Required registry and V2 indexes

| Collection | Index | Definition |
|---|---|---|
| financialledgeridentities | uq_financial_ledger_identity_version | unique { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 } |
| financialledgeridentities | uq_financial_ledger_primary_billing_authority | unique partial { instituteKey: 1, student: 1, academicSession: 1 }, filter { billingAuthority: "PRIMARY" } |
| financialledgeridentities | uq_financial_ledger_target_document | unique { ledgerModel: 1, ledgerDocumentId: 1 } |
| feeledgerv2 | uq_fee_ledger_v2_student_session | unique { instituteKey: 1, studentId: 1, academicSession: 1 } |
| feeledgerv2 | uq_fee_ledger_v2_identity | unique { ledgerIdentity: 1 } |
| billingauthorityevents | ix_billing_authority_event_identity_date | { identity: 1, createdAt: -1 } |
| billingauthorityevents | uq_billing_authority_event_request_id | unique partial { requestId: 1 }, non-empty string filter |

## Required financial-reference indexes

| Collection | Index | Definition |
|---|---|---|
| feewaivers | ix_fee_waiver_ledger_identity | { ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }, partial ObjectId identity |
| feewaivers | uq_fee_waiver_request_idempotency | unique partial { requestIdempotencyKey: 1 }, non-empty string filter |
| feewaivers | uq_fee_waiver_pending_scope | unique partial { studentId: 1, academicSession: 1, feeItemKeys: 1 }, filter PAISE + PENDING |
| feewaivers | uq_fee_waiver_draft_scope | unique partial { studentId: 1, academicSession: 1, feeItemKeys: 1 }, filter PAISE + DRAFT |
| feesettlements | ix_fee_settlement_ledger_identity | { ledgerIdentity: 1, status: 1, createdAt: -1 }, partial ObjectId identity |
| feesettlements | uq_fee_settlement_request_idempotency | unique partial { requestIdempotencyKey: 1 }, non-empty string filter |
| paymentallocations | ledgerIdentity_1 | { ledgerIdentity: 1 } |
| paymentallocations | uq_payment_allocation_identity_item | unique partial { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }, objectId identity filter |
| paymentallocations | ix_payment_allocation_identity_item_status | { ledgerIdentity: 1, feeItemKey: 1, status: 1 } |

The Phase 05.4 audit checks existing indexes by name/key/uniqueness/partial filter. A missing index is reported as missing; the audit never creates it.

## Duplicate preflight

The audit groups and reports:
- FinancialLedgerIdentity: institute + student + academic session + ledger version.
- FinancialLedgerIdentity PRIMARY: institute + student + academic session where authority is PRIMARY.
- FeeLedgerV2: institute + student + academic session.
- FeeLedgerV2: ledgerIdentity.
- FeeWaiver: non-empty requestIdempotencyKey.
- FeeWaiver: student + session + feeItemKeys for DRAFT and PENDING V2 requests.
- FeeSettlement: non-empty requestIdempotencyKey.
- BillingAuthorityEvent: non-empty requestId.

A non-empty duplicate group is a hard stop. Do not drop, merge, rewrite, or deduplicate financial records automatically.

## Current local audit result

The current local database is little_flower_school_erp. Read-only audit found:
- Existing legacy FeeLedger unique index matches and must remain unchanged.
- The required Phase 05.4 identity/V2/waiver/settlement/allocation indexes are missing.
- Duplicate preflight groups returned empty for all audited groups.
- billingauthorityevents collection is absent; the authority transition service therefore fails closed until a separately approved store/index rollout.
- No index was created or modified.

## Operational rule

The school database must not be targeted by index creation as part of Phase 05.4. A separate, explicitly approved deployment task must perform the rollout after backups and duplicate review.
