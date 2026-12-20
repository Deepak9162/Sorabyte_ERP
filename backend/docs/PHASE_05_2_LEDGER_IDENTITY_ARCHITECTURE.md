# PHASE 05.2 — V2 Ledger Identity Architecture & Migration Design

**Project:** LBS School ERP — Finance & Fee Management
**Status:** Architecture audit and design complete; implementation intentionally not started.
**Scope:** Preserve Phase 02–05.1, all legacy financial records, current indexes, flags and unrelated working-tree changes. No migration, schema rollout, collection/index operation, commit, push or deployment was performed.

## 1. Executive decision

**Recommended: Option C — a dedicated FinancialLedgerIdentity registry, with V2 paise ledgers stored in a separate FeeLedgerV2 collection.**

This is a combined identity architecture, not a new interpretation of the existing FeeLedger documents:

- The existing `FeeLedger` collection remains the legacy rupee ledger store. Its documents, schema semantics and current indexes remain untouched.
- A new `FeeLedgerV2` collection stores only paise-native ledger documents.
- A new `FinancialLedgerIdentity` collection becomes the canonical identity and routing record for a ledger version.
- V2 payments, allocations, waivers, settlements, reversals, audit events and reports refer to the canonical identity, not to an assumed `FeeLedger` collection.
- Existing legacy consumers continue reading only legacy `FeeLedger` and legacy rupee `FeeTransaction` data.
- A V2 ledger is never inferred from the absence of a legacy ledger, a feeItems array, a year string, or a default schema value. It must have an explicit V2 registry identity and pass strict V2 document validation.

This architecture supports coexistence of historical legacy records and a separate V2 ledger while keeping the billing authority explicit. It also avoids a polymorphic ObjectId reference being interpreted without a collection discriminator.

**Important:** Coexistence of records must not mean duplicate billing. The registry therefore separates *ledger existence* from *billing authority*. At most one ledger identity may be the primary billing authority for a student/session at a time. A V2 identity cannot become primary until an explicit cutover/eligibility decision proves there is no overlapping unpaid billing period or unresolved legacy balance.

## 2. Current architecture

### 2.1 Current models and identity

| Model | Current role | Identity / references relevant to ledger |
|---|---|---|
| `FeeLedger` | Mixed historical model: legacy rupee arrays/totals plus optional V2 paise fields | `studentId`, `academicYear`; optional `academicSession`; version/unit markers |
| `StudentFeeAssignment` | Immutable fee assignment snapshot | `instituteKey + student + academicSession + feeHead + version` |
| `AcademicSession` | Session definition and collection policy | `instituteKey + sessionName`; ObjectId is stable session reference |
| `FeeStructure` | Versioned class/session/fee-head pricing | `academicSession + class + feeHead + version` |
| `FeeHead` | Institute-scoped fee category | `instituteKey + code` |
| `PaymentAllocation` | V2 paise allocation to a ledger item | `feeLedger` currently references `FeeLedger`; plus student/session/item key |
| `FeeTransaction` | Legacy rupee and V2 paise payment transaction model | Student, academicYear, optional academicSession, explicit amount unit/version |
| `FeeWaiver` | Legacy rupee waivers and V2 paise requests | `relatedFeeLedger` currently references `FeeLedger`; optional session |
| `FeeSettlement` | V2 paise adjustment workflow | Required `feeLedger` currently references `FeeLedger` |
| `FeeAuditLog` | Append-only financial audit | Optional `feeLedger` reference currently targets `FeeLedger` |
| `TransportFeeAssignment` | Session/student-scoped transport assignment snapshot | `instituteKey + student + academicSession + version` |

`StudentFeeAssignment`, `TransportFeeAssignment`, `FeeStructure` and `FeeHead` already carry useful session/institute scope. `AcademicSession` has an `instituteKey`. The legacy `FeeLedger` has no consistently enforced institute key, and the Student model's institute ownership is not consistently required. A future V2 identity must therefore derive institute scope from the validated AcademicSession and explicitly validate the Student's ownership where present; it must not assume all legacy records have tenant metadata.

### 2.2 Existing FeeLedger indexes

The current model declares:

~~~javascript
// Existing legacy uniqueness — MUST remain unchanged.
{ studentId: 1, academicYear: 1 } // unique

// Existing session uniqueness — MUST remain unchanged in this phase.
{ academicSession: 1, studentId: 1 } // unique, partial where academicSession is an ObjectId

// Existing fee-item lookup.
{ studentId: 1, academicYear: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 }
~~~

Phase 05.1's read-only index audit found the first two indexes present with their expected definitions. The first unique index prevents two documents with the same student/year in the same collection, irrespective of version. The second unique partial index also constrains session/student identity for any document carrying an ObjectId academicSession.

Adding a new `ledgerVersion` field or a new compound unique index does **not** neutralize either existing unique index. Option A cannot permit same-student/session legacy and V2 documents to coexist in this collection while these indexes remain.

### 2.3 Existing V2 format gate

`backend/services/financialLedgerVersion.js` distinguishes `LEGACY_RUPEES`, `V2_PAISE` and `MIXED_OR_INVALID`. V2 requires explicit schema version 2, `PAISE`, valid student/session references, paise fee items, safe integer amounts, reconciled item/ledger totals, and absence of legacy rupee arrays/totals.

That classifier is an important safety check, but it does not solve collection identity or polymorphic references. Under the recommended architecture, the classifier remains a document-integrity check for the V2 ledger payload; the registry becomes the authoritative ledger identity/routing check.

### 2.4 Local database baseline from Phase 05.1

The last documented read-only audit of local database `little_flower_school_erp` reported:

| Record type | Count | Classification |
|---|---:|---|
| FeeLedger | 107 | 107 legacy rupee; 0 verified V2 |
| FeeTransaction | 103 | 103 legacy rupee; 0 verified V2 |
| FeeWaiver | 0 | No records |
| FeeSettlement | 0 | No records |
| PaymentAllocation | 0 | No records |
| PaymentReversal | 0 | No records |

This phase reruns the read-only audit during verification; results are recorded in section 12. The prior Phase 04 reconciliation findings (10 orphan legacy ledgers, 3 orphan legacy transactions, 1 negative legacy pending balance) remain outside this design and must not be silently repaired or treated as migration-eligible.

## 3. Existing identity dependencies and query inventory

The repository-wide source scan found ledger references in the following application areas. Frontend components do not directly query MongoDB; they consume backend APIs.

### 3.1 Legacy ledger readers/writers

| File / area | Current assumption and impact |
|---|---|
| `backend/services/feeService.js` — `ensureFeeLedger` | Finds/creates by `studentId + academicYear`; legacy synchronization recalculates rupee monthly/custom amounts. This must remain a legacy-only service and must never resolve a V2 ledger by fallback. |
| `feeService.js` — monthly billing/payment validation | Looks up one ledger by student/year and uses legacy monthlyFees/customFees; must remain explicitly legacy. |
| `feeService.js` — `updateStudentTransportFee` | Checks the same student/year ledger and updates legacy monthly transport amounts; V2 transport changes belong to session assignments/V2 billing. |
| `feeService.js` — `getFeeReportData` | Batch-loads legacy rupee ledgers and maps one ledger per student for the requested year. Keep separate from V2 paise report aggregation. |
| `feeService.js` — student fee details / history helpers | Uses `ensureFeeLedger` or `findOne(studentId, academicYear)`; must use explicit legacy collection semantics. |
| `backend/controllers/feeController.js` | Monthly student fees query filters out PAISE and uses legacy monthly fields; currently checks for a V2-looking record in the same collection. In the new architecture it should query the V2 registry/service instead of searching the legacy collection for V2. |
| `backend/controllers/studentController.js` | Student profile synchronizes and returns rupee feeSummary from legacy ledger; keep this response explicitly labelled legacy and expose a separate V2 session summary endpoint/section. |
| `backend/services/feeWaiverService.js` | Reads legacy waivers and legacy ledgers by student/year; keep rupee-only filters and no cross-version totals. |
| `backend/services/adminService.js` | Dashboard/admin calculations load legacy ledgers and aggregate rupee payment history; do not include V2 paise amounts in these rupee calculations. |
| `backend/controllers/admissionRequestController.js` | Calls legacy `ensureFeeLedger` on admission; this remains legacy initialization unless a separately approved V2 assignment workflow is selected. |
| `backend/scripts/*`, `backend/scratch/*` | Several historical diagnostic/seed/cleanup scripts assume one legacy ledger per student/year. They are not safe as migration tools. Review and quarantine destructive scripts before any production execution; this phase did not run them. |

### 3.2 V2 ledger readers/writers

| File / area | Current assumption and required redesign |
|---|---|
| `backend/services/financialSetupService.js` | Builds fee items and currently targets `FeeLedger`; must create/read `FeeLedgerV2` through the identity service. It must stop falling back to `studentId + sessionName` lookup in the legacy collection. |
| `backend/services/feePaymentV2Service.js` | Loads V2 ledger by `studentId + academicSession`, then falls back to `studentId + academicYear`; validates legacy transaction history; updates ledger and allocations; reversal reloads the same FeeLedger. Replace with identity lookup and FeeLedgerV2 persistence. |
| `backend/services/feeReliefV2Service.js` | Loads ledger by session then year fallback; writes `relatedFeeLedger` / `feeLedger` references; reports resolve those ObjectIds through FeeLedger. Replace all such paths with canonical identity lookup and FeeLedgerV2 reads. |
| `backend/models/PaymentAllocation.js` | `feeLedger` has `ref: FeeLedger`; allocation aggregates use `feeLedger + feeItemKey`. New V2 allocation must point to `ledgerIdentity`; preserve legacy allocation references if they exist. |
| `backend/models/FeeWaiver.js` | `relatedFeeLedger` is a FeeLedger ref. Add a V2 identity reference for new V2 requests; do not rewrite old references. |
| `backend/models/FeeSettlement.js` | `feeLedger` is a required FeeLedger ref. V2 settlement must bind to a FinancialLedgerIdentity; legacy field compatibility must remain. |
| `backend/models/FeeAuditLog.js` | Audit events currently store `feeLedger` as FeeLedger ref. Add canonical identity reference and ledger version metadata for V2 events. |
| `backend/models/FeeTransaction.js` | V2 transaction already has explicit amount unit/version and academicSession; add a canonical ledger identity link for traceability and session-level reconciliation. Do not reinterpret old transactions. |

### 3.3 Dashboards, reports, exports and student history

- Legacy fee report details and exports are built by `feeService.getFeeReportData` from legacy `FeeLedger` monthly rupees and legacy `FeeTransaction.amount`. Their output must remain rupee-only.
- Legacy admin dashboard calculations in `adminService.js` read legacy ledger monthly amounts and legacy paid transactions. They must not sum V2 paise fields into rupee totals.
- V2 payment history is transaction-based in `feePaymentV2Service.listStudentHistory`; it should be scoped by `ledgerIdentity` and the associated academic session, not just student/session text.
- V2 relief history/report paths currently fetch linked IDs from `FeeLedger`, classify those documents, and check legacy transaction pairs. They must resolve identity records and then fetch only `FeeLedgerV2`.
- Student profile currently returns a legacy rupee `feeSummary`; retain its existing contract for compatibility, but label currency/version and add a distinct V2 summary rather than merging.
- PDF receipts, statement exports and reports must carry an explicit currency/unit and ledger version in their data contract. A report may present a combined view only as separately labelled rupee and paise sections, never by summing or comparing raw numbers across units.
- Dashboard collection/revenue metrics must aggregate verified paid V2 transactions by `amountPaise` separately, convert to display rupees only at the presentation boundary, and never include Pending/Failed transactions.
- Transport billing in legacy `feeService` uses `monthlyFees.transportAmount` rupees; V2 transport is represented by fee-head/transport assignment snapshots and V2 fee items. These are separate billing pipelines.

## 4. Architecture options comparison

| Evaluation | Option A — Extend FeeLedger identity | Option B — Separate FeeLedgerV2 | Option C — Identity registry + FeeLedgerV2 |
|---|---|---|---|
| Backward compatibility | Poor under the no-index-change constraint: old unique index still blocks duplicates | Strong: legacy collection and indexes remain | Strongest: legacy collection untouched; new identity layer is explicit |
| Unique index design | Would need unique `student + session + version`; old unique student/year index still conflicts | Unique V2 student/session index in new collection | Unique registry student/session/version plus unique V2 collection identity |
| Query complexity | Lowest in a future unconstrained redesign, but unsafe now | Medium; callers must select collection and references become polymorphic | Higher initially; centralized resolver, then consistent identity-based reads/writes |
| Payment allocation compatibility | Existing FeeLedger ObjectId works only if same collection | Existing `ref: FeeLedger` is wrong for V2; needs discriminator/refPath or new ref | V2 allocations reference canonical identity; legacy reference remains |
| Waiver compatibility | Existing relatedFeeLedger can continue only in same collection | Requires collection discriminator / second ref | New V2 identity reference, old legacy reference retained |
| Settlement compatibility | Same collection assumption remains | Required FeeLedger ref must change | New identity ref with backward-compatible legacy field |
| Reporting/export impact | Existing queries need version filters; mixed collection | Separate legacy/V2 report queries | Explicit identity resolution and separate-unit reporting; easiest to enforce centrally |
| Migration risk | High: impossible to preserve both current unique indexes and coexistence in one collection | Medium: new collection and all cross-collection references need careful rollout | Medium-high: registry, new collection and reference migration; strongest integrity controls |
| Rollback | Difficult if old index must be altered or documents rewritten | Stop V2 and leave V2 collection intact; legacy readers unaffected | Stop V2 authority, retain registry and V2 records read-only; legacy readers unaffected |
| Long-term maintenance | Version-specific exceptions remain in one model | Two collections with duplicated identity rules | Central identity contract and clear version-specific stores; additional registry maintenance |

### Option A — why rejected

Adding `ledgerVersion` to a new unique index does not remove the existing unique `{ studentId, academicYear }` constraint. MongoDB applies both unique indexes. A legacy document and a V2 document for the same student/year would still collide. Altering or dropping the existing index violates the strict phase safety rule and would risk legacy write compatibility. Therefore Option A is not viable for the required coexistence.

### Option B — viable but not selected alone

A separate `FeeLedgerV2` collection solves the collection-level unique-index conflict. However, the current PaymentAllocation, FeeWaiver, FeeSettlement and FeeAuditLog models hold references explicitly typed as `FeeLedger`. Merely creating a second collection would leave V2 references unresolved or encourage unsafe polymorphic ObjectId guessing. Option B is the required storage layer, but it needs a canonical reference contract.

### Option C — selected

Option C uses a registry as the canonical ledger identity and routing boundary, with Option B's separate V2 storage. It gives services one stable identity even if storage changes later. It also provides an explicit place to enforce billing authority and effective periods. The added complexity is justified by financial correctness and rollback safety.

## 5. Recommended identity invariants and proposed schema

### 5.1 Deterministic identity

For every ledger identity:

`(instituteKey, studentId, academicSessionId, ledgerVersion)`

Where:

- `instituteKey` is taken from the validated AcademicSession, not accepted blindly from request input.
- `studentId` is a valid Student ObjectId and is ownership-checked against the institute when Student has tenant metadata.
- `academicSessionId` is a valid AcademicSession ObjectId belonging to that institute.
- `ledgerVersion` is an explicit enum: `LEGACY_RUPEES` or `V2_PAISE`.
- `ledgerModel` is an explicit allow-listed storage discriminator: `FeeLedger` or `FeeLedgerV2`.
- `ledgerDocumentId` points to the record in exactly that model/collection.
- The academic year/session display label is not the canonical identity. It is descriptive only.

Do not use missing version, `feeItems` existence, `academicYear` prefix matching, default schema values, or ObjectId shape alone as proof of version.

### 5.2 Proposed FinancialLedgerIdentity document

Design only; no model was created in this phase.

~~~javascript
{
  _id: ObjectId,
  instituteKey: String,                 // required; from AcademicSession
  student: ObjectId,                     // required; Student
  academicSession: ObjectId,             // required; AcademicSession
  ledgerVersion: 'LEGACY_RUPEES' | 'V2_PAISE',
  ledgerModel: 'FeeLedger' | 'FeeLedgerV2',
  ledgerDocumentId: ObjectId,            // exact target collection is ledgerModel
  identityKey: String,                   // deterministic hash/string of scope + version
  lifecycleStatus: 'ACTIVE' | 'READ_ONLY' | 'CLOSED',
  billingAuthority: 'PRIMARY' | 'HISTORICAL' | 'NONE',
  billingEffectiveFrom: Date | null,
  billingEffectiveUntil: Date | null,
  createdBy: ObjectId | null,
  approvedBy: ObjectId | null,
  approvedAt: Date | null,
  createdAt: Date,
  updatedAt: Date
}
~~~

Validation rules:

1. The tuple `instituteKey + student + academicSession + ledgerVersion` is immutable and unique.
2. A registry row must point to exactly one allowed model and a document that exists in that model.
3. A `V2_PAISE` row must point only to `FeeLedgerV2`; the target must pass the paise-only integrity validator and its student/session must equal the registry identity.
4. A `LEGACY_RUPEES` row must point only to `FeeLedger`; the target must pass legacy-only checks. Missing legacy markers are accepted as historical legacy only after explicit legacy compatibility checks, never as V2.
5. At most one identity per `instituteKey + student + academicSession` may have `billingAuthority: 'PRIMARY'`.
6. A V2 identity cannot become PRIMARY while unresolved legacy balances or overlapping billing periods exist.
7. Identity creation/authority changes and ledger writes occur in one MongoDB transaction.
8. The resolver fails closed on missing, duplicate, stale, cross-institute or mismatched registry references.

### 5.3 Proposed FeeLedgerV2 document

Design only; separate paise-native schema, no legacy rupee fields:

~~~javascript
{
  _id: ObjectId,
  studentId: ObjectId,
  academicSession: ObjectId,
  instituteKey: String,
  ledgerIdentity: ObjectId,              // FinancialLedgerIdentity
  financialSchemaVersion: 2,
  amountUnit: 'PAISE',
  feeItems: [ /* existing Phase 02–05.1 paise item shape */ ],
  totalFeePaise: Number,
  totalPaidPaise: Number,
  totalDiscountPaise: Number,
  totalWaivedPaise: Number,
  outstandingPaise: Number,
  createdAt: Date,
  updatedAt: Date
}
~~~

No `monthlyFees`, `customFees`, `totalFee`, `totalPaid`, `pendingAmount`, or legacy rupee amount fields. Keep Phase 05.1's safe-integer and exact balance invariants. The registry must be checked in addition to the ledger payload classifier.

### 5.4 Billing authority and duplicate-billing guard

A legacy ledger may remain as a historical record after V2 is introduced. The existence of both must not automatically authorize both to bill the same period.

- `HISTORICAL`: retained for history and reconciliation; no new billing.
- `PRIMARY`: the only ledger identity allowed to create new bills/payments for its active effective period.
- `NONE`: retained for reference or closed records; no billing.
- Before V2 becomes PRIMARY, a preflight must reconcile legacy ledger balances, legacy transactions, refunds/reversals, waivers, settlements, pending payments and billing periods.
- If any legacy pending balance is unresolved, V2 activation is blocked unless a separately approved effective-date split explicitly prevents overlapping charge periods.
- Do not auto-create a V2 ledger simply because the legacy ledger exists or because a session is active.

## 6. Proposed index design

These are future definitions only. Do not run them in this phase.

### 6.1 Legacy FeeLedger indexes

Keep every current FeeLedger index unchanged, especially:

~~~javascript
db.feeledgers.createIndex(
  { studentId: 1, academicYear: 1 },
  { unique: true }
);
~~~

Do not drop, rename, loosen, or replace it. Do not add V2 documents to this collection.

### 6.2 FeeLedgerV2 indexes

~~~javascript
db.feeledgerv2.createIndex(
  { instituteKey: 1, studentId: 1, academicSession: 1 },
  { unique: true, name: 'uq_fee_ledger_v2_student_session' }
);

db.feeledgerv2.createIndex(
  { ledgerIdentity: 1 },
  { unique: true, name: 'uq_fee_ledger_v2_identity' }
);

db.feeledgerv2.createIndex(
  { studentId: 1, academicSession: 1, 'feeItems.billingMonth': 1, 'feeItems.feeHead': 1 },
  { name: 'ix_fee_ledger_v2_student_session_item' }
);
~~~

### 6.3 FinancialLedgerIdentity indexes

~~~javascript
db.financialledgeridentities.createIndex(
  { instituteKey: 1, student: 1, academicSession: 1, ledgerVersion: 1 },
  { unique: true, name: 'uq_financial_ledger_identity_version' }
);

db.financialledgeridentities.createIndex(
  { instituteKey: 1, student: 1, academicSession: 1 },
  {
    unique: true,
    name: 'uq_financial_ledger_primary_billing_authority',
    partialFilterExpression: { billingAuthority: 'PRIMARY' }
  }
);

db.financialledgeridentities.createIndex(
  { ledgerModel: 1, ledgerDocumentId: 1 },
  { unique: true, name: 'uq_financial_ledger_target_document' }
);

db.financialledgeridentities.createIndex(
  { instituteKey: 1, academicSession: 1, lifecycleStatus: 1, ledgerVersion: 1 },
  { name: 'ix_financial_ledger_session_status_version' }
);
~~~

The `ledgerModel + ledgerDocumentId` pair prevents one target document from being registered more than once. MongoDB cannot enforce a foreign key across collections; the resolver and transactional service must verify target existence and matching scope. Consider a MongoDB validator for enum/required-field constraints where deployment topology/version supports it.

### 6.4 PaymentAllocation indexes

Retain the existing allocation indexes and historical field behavior. Add a V2 identity path:

~~~javascript
// Proposed V2 allocation identity. Existing legacy feeLedger rows remain unchanged.
db.paymentallocations.createIndex(
  { paymentTransaction: 1, ledgerIdentity: 1, feeItemKey: 1 },
  {
    unique: true,
    name: 'uq_payment_allocation_identity_item',
    partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }
  }
);

db.paymentallocations.createIndex(
  { ledgerIdentity: 1, feeItemKey: 1, status: 1 },
  {
    name: 'ix_payment_allocation_identity_item_status',
    partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }
  }
);
~~~

For new V2 allocations, require `ledgerIdentity` and prohibit reliance on `feeLedger` as a V2 pointer. Keep `feeLedger` for legacy compatibility. Keep transaction/item uniqueness and allocation reconciliation semantics.

### 6.5 Waiver and settlement indexes

Existing waiver/settlement indexes and Phase 05.1 idempotency/scope indexes must remain. Add identity lookup indexes for V2 references:

~~~javascript
db.feewaivers.createIndex(
  { ledgerIdentity: 1, academicSession: 1, approvalStatus: 1, createdAt: -1 },
  {
    name: 'ix_fee_waiver_ledger_identity',
    partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }
  }
);

db.feesettlements.createIndex(
  { ledgerIdentity: 1, status: 1, createdAt: -1 },
  {
    name: 'ix_fee_settlement_ledger_identity',
    partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } }
  }
);
~~~

Existing `relatedFeeLedger` and `feeLedger` references remain for historical legacy records. New V2 documents require `ledgerIdentity`; no existing records are rewritten.

### 6.6 Audit and transaction lookup indexes

Add `ledgerIdentity` to new V2 FeeAuditLog and FeeTransaction records and index it:

~~~javascript
db.feeauditlogs.createIndex(
  { ledgerIdentity: 1, occurredAt: -1 },
  { name: 'ix_fee_audit_ledger_identity_time', partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } }
);

db.feetransactions.createIndex(
  { ledgerIdentity: 1, paymentDate: -1 },
  { name: 'ix_fee_transaction_ledger_identity_date', partialFilterExpression: { ledgerIdentity: { $type: 'objectId' } } }
);
~~~

Index definitions require a production duplicate preflight and exact index comparison before any later approved rollout. This design does not create them.

## 7. Service, API and UI impact

### 7.1 New shared service boundary

Create a future `financialLedgerIdentityService` with methods conceptually equivalent to:

- `resolveLedgerIdentity({ instituteKey, studentId, academicSessionId, ledgerVersion })`
- `getPrimaryBillingLedger({ instituteKey, studentId, academicSessionId })`
- `assertLedgerTargetMatchesIdentity(identity)`
- `assertV2LedgerReady(identity)`
- `assertNoOverlappingBillingAuthority(identity, effectivePeriod)`
- `registerLedgerIdentity(...)` — transactional and admin-controlled
- `changeBillingAuthority(...)` — explicit approval, transactional and audited

The resolver must not guess a target collection from an ObjectId. It reads `ledgerModel` from a validated identity record and uses an allow-list of model names.

### 7.2 Finance setup

- Keep AcademicSession, FeeHead, FeeStructure, StudentFeeAssignment and TransportFeeAssignment as the pricing/assignment source.
- Finance setup builds a candidate V2 ledger from immutable assignment snapshots.
- Before persistence, require an explicit session, institute ownership, active assignment set, no duplicate item keys and a successful eligibility check.
- Create FeeLedgerV2 and its FinancialLedgerIdentity atomically.
- Do not create a V2 ledger for every existing student in bulk.
- Existing legacy FeeLedger records remain as they are; a session/year string fallback into legacy FeeLedger is removed from V2 code.

### 7.3 V2 payment and reversal

- V2 workspace resolves a V2 identity, then reads FeeLedgerV2.
- PaymentTransaction stores `ledgerIdentity` and exact `academicSession`.
- PaymentAllocation stores `ledgerIdentity`, student/session/item identity and paise values.
- Allocation reconciliation groups by `ledgerIdentity + feeItemKey`, not by an ambiguous FeeLedger ObjectId.
- Reversal resolves the same identity and V2 ledger and applies the reversal atomically.
- Idempotency keys remain global or are deliberately scoped; this decision must be consistent with existing FeeTransaction uniqueness and documented before rollout.

### 7.4 Waiver and settlement

- V2 waiver and settlement records store `ledgerIdentity`.
- Approval re-resolves the identity inside the same transaction and confirms it still points to the same V2 target.
- Audit records store both `ledgerIdentity` and explicit `ledgerVersion`.
- Existing legacy waiver queries remain `amountUnit != PAISE` and continue to include documents with missing amountUnit.
- Reports resolve V2 ledger through the registry, never through `FeeLedger.findById`.

### 7.5 Legacy fee service and admission

- `feeService.ensureFeeLedger` remains a legacy-only operation, with an explicit legacy query and legacy schema contract.
- Admission continues its current legacy initialization unless a separately approved product decision changes new admissions to V2 assignment/billing.
- V2 finance setup must not call `ensureFeeLedger` and legacy synchronization must not update FeeLedgerV2.
- The current legacy transport update remains legacy-only; V2 transport changes go through session transport assignments and fee-head snapshots.

### 7.6 API and frontend contracts

- Preserve existing legacy fee endpoints and response field names.
- Add/retain explicit V2 endpoints returning `ledgerIdentityId`, `ledgerVersion: 'V2_PAISE'`, `amountUnit: 'PAISE'` and session metadata.
- Student profile can return both `legacyFeeSummary` (rupees) and `v2FeeSummary` (paise/display rupees), each independently labelled. Do not silently replace the existing `feeSummary` contract.
- V2FeePaymentWorkspace and V2FeeReliefWorkspace use identity IDs, not FeeLedger IDs.
- Fee Reports & Statements must have separate legacy and V2 query paths and separate currency totals. A combined export may show separate sections and an explicit unit column; it cannot sum paise values with rupee values.
- Dashboard collection totals should be version-aware and normalized to a display currency only after validating source units.

## 8. Legacy compatibility and read strategy

| Consumer | Legacy read | V2 read | Mixing rule |
|---|---|---|---|
| Student profile | FeeLedger + legacy FeeTransaction | Identity resolver + FeeLedgerV2 + V2 transactions | Show separate sections/labels |
| Legacy FeeCollection | FeeLedger rupee monthly/custom | No direct V2 ledger read | Route V2 students to V2 workspace |
| V2 payment workspace | No legacy balance mutation | FeeLedgerV2 via V2 identity | Reject legacy identity |
| V2 relief workspace | No legacy balance mutation | FeeLedgerV2 via V2 identity | Reject legacy identity |
| Fee reports/exports | Legacy rupee-only query | V2 paise-only query | Never aggregate raw values together |
| Dashboard | Legacy rupee-only aggregates | Separate V2 paise aggregate | Convert only at display boundary |
| Student history | Legacy transactions | V2 transactions scoped to identity | Display currency/version per row |
| Transport | Legacy monthly rupee fields | V2 transport fee-head items | No dual billing for same month |
| Academic session setup | Session metadata | Session metadata + identity registry | Session ID is canonical; name is display only |

The current code's sessionName fallback is particularly risky because year labels can vary (for example, `2026-27` versus `2026-2027`). The future V2 path must use AcademicSession ObjectId as canonical identity and treat `academicYear` as a display/compatibility label only.

## 9. Migration and rollout plan (design only; do not execute)

### Gate 0 — approved scope and verified backup

1. Obtain explicit written approval for the selected architecture and a separate implementation phase.
2. Confirm production MongoDB topology, version, transaction capability and exact indexes read-only.
3. Take a verified full backup of all affected collections and indexes.
4. Restore that backup into an isolated environment and verify record counts, representative receipts, report totals and index definitions.
5. Capture immutable baseline counts and checksums/sums by collection and session.

No rollout begins without a tested restore.

### Gate 1 — dry-run eligibility inventory

Create a read-only dry-run report; no writes. For each candidate student/session report:

- Student and institute ownership validity.
- Exact AcademicSession ObjectId mapping and any legacy academicYear label ambiguity.
- Legacy ledger IDs and rupee totals.
- Legacy transaction counts/statuses and total paid rupees.
- Existing waivers, exemptions, refunds/reversals and pending payment states.
- Outstanding legacy balance, negative balances, orphan records and duplicate candidates.
- Assignment/fee-structure/transport snapshot readiness.
- Whether billing periods overlap.
- Eligibility: `BLOCKED`, `REQUIRES_MANUAL_REVIEW`, or `ELIGIBLE_FOR_NEW_V2_BILLING`.

The dry run must never create a V2 ledger or identity record. Unknown or ambiguous legacy mappings are blocked, not inferred.

### Gate 2 — deploy schema/code in disabled mode

1. Deploy additive models and service code only after review.
2. Keep all V2 flags false.
3. Create new collections/indexes only under a separately approved, controlled database-change window.
4. Keep old FeeLedger indexes unchanged.
5. Run read-only index and duplicate preflight; compare exact index options and collection validators.
6. Run isolated replica-set integration tests using a dedicated test database.
7. Verify legacy endpoints and reports are unchanged.

### Gate 3 — register legacy identities (optional, carefully gated)

If the registry must provide a unified history view, create `LEGACY_RUPEES` registry mappings only where a legacy ledger maps unambiguously to one AcademicSession. This adds registry metadata but does not update the legacy financial record.

- Do not infer a session solely from a loosely formatted year string.
- Do not force a mapping for orphan or ambiguous records.
- Do not set a V2 identity for a legacy record.
- Preserve all original legacy IDs and amounts.
- Registry creation is additive and transactionally idempotent; it must be separately approved.

### Gate 4 — explicit V2 eligibility and ledger creation

1. Only an explicitly selected, approved student/session can proceed.
2. Require validated FeeHead/FeeStructure/StudentFeeAssignment and transport snapshots.
3. Require successful legacy reconciliation and a defined billing cutover/effective date.
4. If legacy balance is unresolved or overlap is possible, block V2 primary billing.
5. Create a new FeeLedgerV2 and V2 identity atomically; never copy or convert legacy rupee balances into paise.
6. Require the identity's version and target to match exactly; verify the new V2 ledger and its fee item totals.
7. Make V2 PRIMARY only after the explicit cutover approval. Keep legacy record HISTORICAL/READ_ONLY for old history and receipts.

### Gate 5 — limited pilot and monitoring

- Pilot only a small approved cohort/session.
- Run legacy and V2 reports separately and compare only like-for-like periods/units.
- Reconcile every V2 transaction to allocations, fee item paid values, receipt snapshot and audit log.
- Monitor duplicate billing, identity mismatch, orphan target, cross-institute access and retry/idempotency failures.
- Expand only after sign-off from finance owner and technical reviewer.

### Gate 6 — broader rollout

Use controlled cohorts and repeat dry-run/approval per session. Never bulk-create V2 ledgers for all legacy students. Keep legacy read paths available for historical records for as long as retention requirements require.

## 10. Rollback design

Rollback must stop new V2 writes, not erase financial history.

1. Disable V2 payment, relief and financial-write flags immediately.
2. Stop V2 primary billing and route new collections back only where the legacy path is valid and does not overlap with V2-issued bills.
3. Preserve FeeLedgerV2, FinancialLedgerIdentity, V2 FeeTransaction, PaymentAllocation, FeeWaiver, FeeSettlement and audit documents.
4. Do not delete V2 documents, drop collections, reverse indexes, or rewrite legacy ledgers as a rollback shortcut.
5. Keep V2 history available read-only through an audited support/report path.
6. Reconcile all V2 payments, allocations, reversals, waivers and settlements before any further billing authority change.
7. If any V2 transaction has been collected, do not simply switch the same period back to legacy billing; establish a finance-approved continuation/correction plan to prevent double collection.
8. If the registry resolver itself is defective, fail closed and preserve records; use a verified read-only recovery tool to resolve identities. Never fall back to searching by year label and guessing.

Rollback is therefore an application-routing/authority rollback, not a data rollback. A restored backup is a disaster-recovery measure and must not overwrite valid transactions created after the backup.

## 11. Risks and unresolved decisions

1. **Legacy session mapping:** Legacy FeeLedger records may lack AcademicSession ObjectId. A reviewed mapping table is required; year-string matching alone is not sufficient.
2. **Student tenant ownership:** Student instituteKey is not consistently required. Confirm the canonical school/institute ownership model before enforcing multi-tenant indexes.
3. **Legacy balance policy:** Finance owner must decide whether V2 can start only after legacy balances are cleared, or whether a non-overlapping effective-date split is acceptable.
4. **New admissions:** Decide whether new admissions remain on legacy billing or start on V2 by default. This is a product/operations decision, not an automatic migration.
5. **Legacy payment history:** V2 must not accept legacy transactions as paise allocations. Any cross-version opening balance requires a separately approved accounting opening-balance design, not an automatic conversion.
6. **Polymorphic target integrity:** MongoDB cannot enforce a foreign key across FeeLedger/FeeLedgerV2. Resolver, transaction and audit checks must enforce target existence and matching identity.
7. **Unique idempotency scope:** Confirm whether payment idempotency keys are globally unique or tenant/session scoped before changing existing key/index semantics.
8. **Indexes and deployment:** Exact production indexes, collection names, topology and shard-key constraints are not verified by a local audit. Proposed indexes are not production-ready until a read-only production audit and duplicate preflight.
9. **Fee reports:** Existing reports assume one rupee ledger per student/year. A separate V2 report model and export contract are required; no raw cross-unit totals.
10. **Existing anomalies:** The Phase 04 orphan and negative-balance findings remain unresolved. They block eligibility for affected students until separately reviewed.
11. **Concurrent authority change:** Registry authority changes need transactions, optimistic concurrency and unique partial index enforcement; integration tests must include concurrent primary-authority claims.
12. **Retention and audit:** Confirm retention policy for legacy ledgers, identity mappings and V2 financial artifacts.

## 12. Final verification and safety declaration

This phase is architecture/design only. Verification commands and audit scripts were read-only.

### Verification results

| Check | Result |
|---|---|
| Backend test suite | 63 passed, 0 failed |
| Replica-set integration tests | 11 skipped / NOT RUN; local MongoDB is standalone and no isolated replica-set URI is configured |
| Backend JavaScript syntax | 226 files passed `node --check` |
| Read-only compatibility audit | 107 FeeLedger documents, all legacy rupees; 103 FeeTransaction documents, all legacy rupees; 0 V2 ledgers/transactions |
| Read-only index audit | Existing `studentId_1_academicYear_1` and `uq_fee_ledger_student_session_v2` matched expected definitions; 4 Phase 05.1 waiver/settlement indexes remain missing; duplicate groups empty |
| Read-only invariant audit | 0 V2 ledgers available; 0 invariant issues applicable; legacy history remains 107 ledgers / 103 transactions |
| Feature flags (after loading backend .env) | `FEE_V2_PAYMENTS_ENABLED`, `FEE_V2_RELIEF_WRITES_ENABLED`, `FEE_V2_FINANCIAL_WRITES_ENABLED` all false/unset |
| New document diff check | Passed |

The invariant audit's zero issue count is not evidence of a working V2 cycle: there are no V2 ledgers to validate. The 11 replica-set tests remain unverified, not passed.

### Changed file

- Added only `backend/docs/PHASE_05_2_LEDGER_IDENTITY_ARCHITECTURE.md`.

### Unchanged files and state

- All existing Phase 02–05.1 source files and tests were left unchanged by Phase 05.2.
- Existing user changes `frontend/src/pages/FeeReportsRegister.jsx` and `new_to_add/` were preserved.
- Existing uncommitted working-tree changes were not staged, reset or overwritten.
- No historical financial document was inserted, updated or deleted.
- No collection was created, dropped, reset or recreated.
- No index was created, dropped or modified.
- No migration or bulk update was run.
- No production database was accessed or changed.
- All three financial write flags remain disabled/unset.
- No commit, push or deployment was performed.
- Phase 06 and implementation of this selected architecture were not started.

### Deliverable

`backend/docs/PHASE_05_2_LEDGER_IDENTITY_ARCHITECTURE.md`

This document is the proposed design for review. A separate explicit approval is required before implementing Option C.
