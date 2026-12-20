# Phase 05.8 — Historical Financial Anomaly Manual Review

**Status: OPEN / MANUAL FINANCE REVIEW REQUIRED.** This is an investigation checklist only. No historical financial record was modified, deleted, reconciled, migrated or exposed by this document.

## Last documented local read-only audit

Target was the local school database `little_flower_school_erp`; these are historical local findings from Phase 05.6/05.7, not production results.

| Finding | Count |
|---|---:|
| Orphan FeeLedger records | 10 |
| Orphan FeeTransaction records | 3 |
| Negative-pending FeeLedger records | 1 |
| FeeLedgerV2 records | 0 |
| FinancialLedgerIdentity records | 0 |

These exceptions remain unresolved. Do not infer that a zero V2 count or an earlier local audit applies to production. Do not include student names, phone numbers, receipt contents or raw record identifiers in shared readiness reports.

## Required manual investigation — one case at a time

For each anomaly, the financial administrator and independent reviewer must complete all steps:

- [ ] Assign a restricted case reference; keep student/document identifiers in the approved finance evidence store, not this report.
- [ ] Financial administrator review of the original ledger/transaction context.
- [ ] Verify the original transaction against the authoritative payment record.
- [ ] Verify the original receipt and receipt sequence/evidence.
- [ ] Verify the student record and enrollment relationship through approved access.
- [ ] Compare ledger totals, allocations, paid amount, pending amount and applicable waiver/settlement history.
- [ ] Record a written reconciliation decision: confirmed orphan, valid legacy exception, data-link issue, or unresolved.
- [ ] Obtain independent approval from an authorized reviewer who did not prepare the proposed correction.
- [ ] Preserve source snapshots, query criteria, evidence references, reviewer decision and UTC timestamp in the audit evidence store.
- [ ] If correction is proposed, raise a separate change/migration request with backup, rollback, test and approval gates. Do not perform it under Phase 05.8.

## Explicit protection

- Do not delete orphan records.
- Do not attach an orphan ledger/transaction to a guessed student.
- Do not change negative pending balances to zero.
- Do not create FinancialLedgerIdentity or FeeLedgerV2 records to make the audit appear clean.
- Do not assign PRIMARY billing authority or enable V2 financial flags as part of anomaly review.
- Any data correction, reconciliation or migration requires its own approved phase and explicit written authorization.
