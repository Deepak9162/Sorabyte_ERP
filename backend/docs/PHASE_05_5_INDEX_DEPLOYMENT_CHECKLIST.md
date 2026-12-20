# Phase 05.5 — MongoDB Index Deployment Checklist

**Purpose:** Operational preflight only. This checklist does not authorize school-database index creation.

## A. Preconditions

- [ ] Written approval for the target environment and exact database name.
- [ ] Verified, restorable database backup.
- [ ] Maintenance window and rollback owner agreed.
- [ ] MongoDB topology confirmed as replica set or sharded cluster.
- [ ] Application writes remain disabled while index rollout is in progress.
- [ ] `autoIndex=false` confirmed for the deployment process.
- [ ] For localhost-only development audits, use `phase05_4_readonly_index_audit.js`. For a separately approved remote target, use `production_readonly_financial_audit.js` with its explicit allowlist, approval and verified read-only identity; never remove the localhost guard from the existing script.
- [ ] Resolve every duplicate group; never merge/delete/rewrite financial records to make an index build pass.
- [ ] Review null/missing-key counts against each partial filter before unique index installation.

## B. Existing legacy index — preserve unchanged

| Collection | Index | Exact definition | Action |
|---|---|---|---|
| `feeledgers` | `studentId_1_academicYear_1` | unique `{ studentId: 1, academicYear: 1 }` | Preserve; do not drop/rebuild/rename |

## C. Legacy FeeLedger runtime prerequisite — preserve and verify

| Collection | Index | Exact definition | Runtime dependency | Action |
|---|---|---|---|---|
| `feeledgers` | `uq_fee_ledger_student_session_v2` | unique `{ academicSession: 1, studentId: 1 }`, partial filter `{ academicSession: { $type: "objectId" } }` | Required by `feeReliefV2Service` in `REQUIRED_RELIEF_INDEXES` and `RELIEF_INDEX_EXPECTATIONS`; checked before V2 waiver/settlement writes | Existing local school DB index was observed in the Phase 05.3 index listing. Verify exact key, unique=true and exact partial filter in every target. Preserve; do not drop/rebuild/rename or create blindly. |

This index is part of the legacy `feeledgers` collection's current Mongoose schema in `backend/models/FeeLedger.js`. The schema declares the same key, uniqueness and partial filter. The relief service independently checks this exact definition before allowing relief writes. A missing or mismatched index is a hard stop; this checklist does not authorize installing it.

## D. Registry and V2 indexes

| Collection | Index | Exact definition |
|---|---|---|
| `financialledgeridentities` | `uq_financial_ledger_identity_version` | unique `{ instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 }` |
| `financialledgeridentities` | `uq_financial_ledger_primary_billing_authority` | unique partial `{ instituteKey: 1, student: 1, academicSession: 1 }`, filter `{ billingAuthority: "PRIMARY" }` |
| `financialledgeridentities` | `uq_financial_ledger_target_document` | unique `{ ledgerModel: 1, ledgerDocumentId: 1 }` |
| `financialledgeridentities` | `ix_financial_ledger_session_status_version` | `{ instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 }` |
| `feeledgerv2` | `uq_fee_ledger_v2_student_session` | unique `{ instituteKey: 1, studentId: 1, academicSession: 1 }` |
| `feeledgerv2` | `uq_fee_ledger_v2_identity` | unique `{ ledgerIdentity: 1 }` |
| `feeledgerv2` | `ix_fee_ledger_v2_student_session_item` | `{ studentId: 1, academicSession: 1, feeItems.billingMonth: 1, feeItems.feeHead: 1 }` |

## E. Authority event indexes

| Collection | Index | Exact definition |
|---|---|---|
| `billingauthorityevents` | `ix_billing_authority_event_identity_date` | `{ identity: 1, createdAt: -1 }` |
| `billingauthorityevents` | `uq_billing_authority_event_request_id` | unique partial `{ requestId: 1 }`, filter `{ requestId: { $type: "string", $gt: "" } }` |

The request ID index deliberately excludes missing, null, empty and non-string legacy values. Non-empty request IDs must be unique.

## F. Financial-reference indexes

| Collection | Index | Exact definition |
|---|---|---|
| `feewaivers` | `uq_fee_waiver_request_idempotency` | unique partial `{ requestIdempotencyKey: 1 }`, non-empty string |
| `feewaivers` | `uq_fee_waiver_pending_scope` | unique partial `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }`, filter PAISE + PENDING |
| `feewaivers` | `uq_fee_waiver_draft_scope` | unique partial `{ studentId: 1, academicSession: 1, feeItemKeys: 1 }`, filter PAISE + DRAFT |
| `feewaivers` | `ix_fee_waiver_ledger_identity` | partial `{ ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 }`, ObjectId identity |
| `feesettlements` | `uq_fee_settlement_request_idempotency` | unique partial `{ requestIdempotencyKey: 1 }`, non-empty string |
| `feesettlements` | `ledgerIdentity_1` | `{ ledgerIdentity: 1 }` |
| `feesettlements` | `ix_fee_settlement_ledger_identity` | partial `{ ledgerIdentity: 1, status: 1, createdAt: -1 }`, ObjectId identity |
| `paymentallocations` | `uq_payment_allocation_per_transaction_item` | unique `{ paymentTransaction: 1, feeLedger: 1, feeItemKey: 1 }` (legacy compatibility index; keep in place) |
| `paymentallocations` | `ledgerIdentity_1` | `{ ledgerIdentity: 1 }` |
| `paymentallocations` | `uq_payment_allocation_identity_item` | unique partial `{ paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 }`, ObjectId identity |
| `paymentallocations` | `ix_payment_allocation_identity_item_status` | partial `{ ledgerIdentity: 1, feeItemKey: 1, status: 1 }`, ObjectId identity |

## G. Null/missing-key and duplicate handling

- Partial idempotency indexes must not include absent, null, empty or non-string request keys.
- Partial V2 allocation indexes must only include rows where `ledgerIdentity` is an ObjectId; legacy allocations remain outside those indexes.
- The V2 waiver scope indexes include only the exact PAISE + PENDING or PAISE + DRAFT subset.
- Registry and FeeLedgerV2 uniqueness indexes are not partial. Any duplicate or missing identity fields are a hard stop and require manual review; do not silently exclude them with a partial filter.
- FeeLedgerV2 identity references must be one-to-one with the registry target.
- The authority event request ID must be unique for every non-empty string.
- Review `duplicatePreflight` and `nullKeyBehavior` from the read-only audit before approval.

## H. Isolated test rollout

- [ ] Use only `mongodb://127.0.0.1/.../lbs_phase05_5_test?replicaSet=...`.
- [ ] Create indexes only in the isolated test database.
- [ ] Verify exact key, uniqueness and partial filter after build.
- [ ] Insert representative null/missing legacy records and confirm partial indexes exclude them.
- [ ] Insert duplicate in-scope keys and confirm the unique index rejects the second record.
- [ ] Verify a transaction can update identity and insert the corresponding authority event atomically.
- [ ] Remove only records created by the test fixture; never drop the database.

## I. Post-rollout verification (separate approved change only)

- [ ] Re-run the read-only index audit and require exact `MATCH` for every required index.
- [ ] Re-run duplicate and reference audits.
- [ ] Confirm the legacy FeeLedger unique index is unchanged.
- [ ] Confirm historical anomaly counts and source records are unchanged.
- [ ] Keep all financial flags disabled until a separately approved readiness/cutover phase.
- [ ] Record index build output, database name, topology, timestamp and approver.

**Phase 05.5 did not install any index in the school database.** The local school database currently lacks the new registry, V2, authority-event and financial-reference indexes; authority writes therefore remain fail-closed.
