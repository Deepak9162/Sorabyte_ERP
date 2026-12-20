# Phase 03 — read-only historical finance reconciliation

**Environment checked:** local MongoDB only
**Database:** `little_flower_school_erp` on `localhost:27017`
**Topology:** standalone
**Method:** read-only MongoDB find/count/aggregate operations
**Writes performed:** none

## Summary

| Check | Result |
|---|---:|
| Students | 241 |
| FeeLedger documents | 106 |
| FeeTransaction documents | 103 |
| Orphan FeeLedger documents | 10 |
| Orphan FeeTransaction documents | 3 |
| FeeLedger with negative pending amount | 1 |
| Duplicate ledger groups by studentId + academicYear | 0 (Phase 02 audit) |
| Duplicate transactionId groups | 0 (Phase 02 audit) |
| Duplicate receiptNumber groups | 0 (Phase 02 audit) |

An orphan means the referenced Student document was not found in the local `students` collection at the time of this read-only check. It does not establish why the student is missing.

## A. Orphan FeeLedger records

Amounts below are legacy rupees. No record was altered.

| FeeLedger _id | studentId reference | academicYear | totalFee | totalPaid | pending |
|---|---|---:|---:|---:|---:|
| `6a21cb79f15b5c1f5ebee9de` | `6a21c2aa5aea43f8809961cd` | 2025-26 | 12,000 | 0 | 12,000 |
| `6a21cdd7a6b0f6540330216e` | `6a21c2aa5aea43f8809961cd` | 2026-2027 | 12,000 | 2,000 | 10,000 |
| `6a21ce2ba6b0f6540330230e` | `6a21c3285aea43f8809961da` | 2026-2027 | 12,000 | 0 | 12,000 |
| `6a21ce30a6b0f65403302321` | `6a21c7b75aea43f880996314` | 2026-2027 | 12,000 | 0 | 12,000 |
| `6a2258622e1a1dfb820e5ca7` | `6a2258522e1a1dfb820e5c80` | 2026-2027 | 12,000 | 0 | 12,000 |
| `6a230e444a07ad2f4507e70d` | `6a230e124a07ad2f4507e6c8` | 2024-2025 | 0 | 0 | 0 |
| `6a2315d7bdfb2eefa01a3d4f` | `6a2313bcbdfb2eefa01a3bbc` | 2024-2025 | 0 | 0 | 0 |
| `6a4f9897c6565645f8b82ef9` | `6a2311234a07ad2f4507e71c` | 2024-2025 | 0 | 0 | 0 |
| `6a4f989ec6565645f8b82f0d` | `6a2311234a07ad2f4507e71d` | 2024-2025 | 0 | 0 | 0 |
| `6a6319a7d19f6b16ecfbea63` | `6a592f6683b17abf280b717e` | 2026-2027 | 23,280 | 1,940 | 21,340 |

### Related transactions

The following paid transactions point to missing student references. Receipts must be preserved.

| FeeTransaction _id | student reference | session | amount | receipt | transactionId |
|---|---|---|---:|---|---|
| `6a21cdd7a6b0f6540330217f` | `6a21c2aa5aea43f8809961cd` | 2026-2027 | ₹1,000 | SCH-2026-0004 | TXN-FBTNAEK |
| `6a21ce0da6b0f654033022d1` | `6a21c2aa5aea43f8809961cd` | 2026-2027 | ₹1,000 | SCH-2026-0005 | TXN-8MX4FO3 |
| `6a631a12d19f6b16ecfc052c` | `6a592f6683b17abf280b717e` | 2026-2027 | ₹1,940 | SCH-2026-0071 | TXN-2VB7RHW |

The first two transactions relate to the same missing student reference and match April/May entries in ledger `6a21cdd7a6b0f6540330216e`. The third transaction matches the April paid amount in ledger `6a6319a7d19f6b16ecfbea63`. These links are based on matching student reference IDs, not proof of student identity.

## B. Negative pending balance

- **FeeLedger:** `6a591aec2b41165b6165c916`
- **Student reference:** `6a573a753ceb0529fd498647`
- **Session:** `2026-2027`
- **totalFee:** ₹9,000
- **totalPaid:** ₹20,002,000
- **pendingAmount:** -₹19,993,000

Abnormal month:
- September fee: ₹1,000
- September paidAmount: ₹20,001,000
- Difference above the fee amount: ₹20,000,000

Related paid transaction:
- **FeeTransaction:** `6a5a22d9bd799eac45bc65b4`
- **Amount:** ₹20,002,000
- **Receipt:** SCH-2026-0045
- **Transaction ID:** TXN-F8NDJJT
- **Month field:** August, September

This pattern is consistent with an oversized payment being placed into one month or an amount-unit/input error, but the database snapshot alone cannot prove the root cause. Check the original receipt, cash/bank evidence, payment entry request and operator confirmation before proposing any correction.

## C. Historical session strings

- FeeLedger values: `2024-2025`, `2025-26`, `2026-2027`
- FeeTransaction values: `2024-2025`, `2025-2026`, `2026-2027`

`2025-26` and `2025-2026` may refer to the same academic period, but no alias conversion was performed. Preserve the exact source strings until an authorized mapping is approved.

## D. Possible causes and recommended corrective actions

| Finding | Possible cause (not confirmed) | Recommended action |
|---|---|---|
| Orphan ledgers | Student removed/deactivated/purged, restore/import mismatch, or old test data | Locate original admission records/backup and verify identity; do not delete ledger |
| Orphan transactions | Student removed or import mismatch | Preserve receipt; match against ledger and source documents; do not delete transaction |
| Two ledgers for one orphan student ref | Historical alias/session ledger duplication or repeated ledger creation | Reconcile session labels and original student record before any merge |
| ₹20,002,000 overpayment | Payment amount parsing, request payload, or arbitrary leftover allocation defect | Verify receipt and actual collection evidence; issue only an approved compensating adjustment/reversal |
| Session naming mismatch | Inconsistent academic-year formatting | Create an explicit alias mapping after school approval; do not rewrite historical strings |

## Approval boundary

This report is evidence only. No documents, balances, receipts, indexes, or student records were changed. Any repair, migration, merge, deletion, reversal, or balance adjustment requires separate explicit approval and a verified backup.
