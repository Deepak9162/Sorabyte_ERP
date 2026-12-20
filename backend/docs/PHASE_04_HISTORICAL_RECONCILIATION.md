# Phase 04 — read-only payment and receipt reconciliation

**Environment:** local MongoDB only (`little_flower_school_erp`, localhost)
**Topology:** standalone MongoDB; multi-document transactions unavailable
**Method:** read-only find/count/aggregate/hello/listIndexes operations
**Writes performed:** none
**Production database checked:** no — production connection/topology credentials were not available to this local audit

## 1. Current collection counts

| Check | Current result |
|---|---:|
| Students | 241 |
| FeeLedger | 107 |
| FeeTransaction | 103 |
| PaymentAllocation | 0 |
| PaymentReversal | 0 |
| V2 FeeLedger documents | 0 |
| V2 FeeTransaction documents | 0 |
| Orphan FeeLedger records | 10 |
| Orphan FeeTransaction records | 3 |
| Negative legacy pending balances | 1 |

The earlier Phase 03 report recorded 106 FeeLedger documents. The current read-only audit finds 107. This count difference was not investigated by changing or repairing any record. No V2 ledger or V2 transaction currently exists in this local database.

## 2. Legacy amount anomaly — raw representation verified

**FeeLedger:** `6a591aec2b41165b6165c916`
**Student reference:** `6a573a753ceb0529fd498647`
**Academic year:** `2026-2027`

| Raw legacy field | Stored numeric value | Legacy rupee interpretation |
|---|---:|---:|
| `totalFee` | 9,000 | ₹9,000 |
| `totalPaid` | 20,002,000 | ₹2,00,02,000 |
| `pendingAmount` | -19,993,000 | -₹1,99,93,000 |
| September `amount` | 1,000 | ₹1,000 |
| September `paidAmount` | 20,001,000 | ₹2,00,01,000 |
| August `paidAmount` | 1,000 | ₹1,000 |

**Related FeeTransaction:** `6a5a22d9bd799eac45bc65b4`
- `amount`: 20,002,000
- `amountPaise`: absent
- `amountUnit`: absent in the raw stored document; schema default is `LEGACY_RUPEES`
- `financialSchemaVersion`: absent in the raw stored document; schema default is version 1
- `transactionId`: `TXN-F8NDJJT`
- `receiptNumber`: `SCH-2026-0045`
- `status`: `Paid`; `paymentMode`: `CASH`
- `month`: `August, September`; `academicYear`: `2026-2027`

### Amount-unit conclusion

The abnormal value is stored in the legacy rupee field `amount`, not in `amountPaise`. The ledger totals and monthly paid amount are also legacy rupee fields. The same large numeric value appears in the transaction amount and ledger paid total. This does not show a V2 paise conversion or a V1-to-V2 migration.

PaymentAllocation currently has zero documents, so no allocation record exists to substantiate this legacy posting. The raw values are consistent with an incorrect amount being submitted or an old legacy allocation/synchronization defect, but the original request payload and collection evidence are unavailable. The exact root cause is unconfirmed.

**Required action:** preserve the receipt and transaction; compare the original receipt, cash book/bank evidence, operator entry and historical request logs. Only after school approval and verified evidence should a separate compensating reversal/adjustment be considered. Do not edit the old transaction or ledger in place.

## 3. Orphan FeeLedger records

An orphan means the referenced Student document was not found in the local `students` collection. Amounts are legacy rupees.

| FeeLedger _id | studentId reference | academicYear | totalFee | totalPaid | pending |
|---|---|---|---:|---:|---:|
| `6a21cb79f15b5c1f5ebee9de` | `6a21c2aa5aea43f8809961cd` | 2025-26 | ₹12,000 | ₹0 | ₹12,000 |
| `6a21cdd7a6b0f6540330216e` | `6a21c2aa5aea43f8809961cd` | 2026-2027 | ₹12,000 | ₹2,000 | ₹10,000 |
| `6a21ce2ba6b0f6540330230e` | `6a21c3285aea43f8809961da` | 2026-2027 | ₹12,000 | ₹0 | ₹12,000 |
| `6a21ce30a6b0f65403302321` | `6a21c7b75aea43f880996314` | 2026-2027 | ₹12,000 | ₹0 | ₹12,000 |
| `6a2258622e1a1dfb820e5ca7` | `6a2258522e1a1dfb820e5c80` | 2026-2027 | ₹12,000 | ₹0 | ₹12,000 |
| `6a230e444a07ad2f4507e70d` | `6a230e124a07ad2f4507e6c8` | 2024-2025 | ₹0 | ₹0 | ₹0 |
| `6a2315d7bdfb2eefa01a3d4f` | `6a2313bcbdfb2eefa01a3bbc` | 2024-2025 | ₹0 | ₹0 | ₹0 |
| `6a4f9897c6565645f8b82ef9` | `6a2311234a07ad2f4507e71c` | 2024-2025 | ₹0 | ₹0 | ₹0 |
| `6a4f989ec6565645f8b82f0d` | `6a2311234a07ad2f4507e71d` | 2024-2025 | ₹0 | ₹0 | ₹0 |
| `6a6319a7d19f6b16ecfbea63` | `6a592f6683b17abf280b717e` | 2026-2027 | ₹23,280 | ₹1,940 | ₹21,340 |

Recommended action: locate original student/admission records or backup and verify each identity. Preserve every ledger until its student reference is reconciled.

## 4. Orphan FeeTransaction records

All three records are marked Paid and reference missing Student documents. Receipts must remain traceable.

| FeeTransaction _id | student reference | amount | receipt | transactionId | month |
|---|---|---:|---|---|---|
| `6a21cdd7a6b0f6540330217f` | `6a21c2aa5aea43f8809961cd` | ₹1,000 | SCH-2026-0004 | TXN-FBTNAEK | April |
| `6a21ce0da6b0f654033022d1` | `6a21c2aa5aea43f8809961cd` | ₹1,000 | SCH-2026-0005 | TXN-8MX4FO3 | May |
| `6a631a12d19f6b16ecfc052c` | `6a592f6683b17abf280b717e` | ₹1,940 | SCH-2026-0071 | TXN-2VB7RHW | April |

The first two records match April/May paid entries in ledger `6a21cdd7a6b0f6540330216e`. The third matches the April paid amount in ledger `6a6319a7d19f6b16ecfbea63`. This is a reference-level match, not proof of student identity.

## 5. Academic-year string differences

- FeeLedger: `2024-2025`, `2025-26`, `2026-2027`
- FeeTransaction: `2024-2025`, `2025-2026`, `2026-2027`

No aliases were normalized and no historical records were converted. An explicit school-approved mapping is required before any future reconciliation migration.

## 6. Receipt sequence and uniqueness

- Existing unique sparse indexes are present on `FeeTransaction.transactionId` and `FeeTransaction.receiptNumber`.
- Counter collection has a unique index on `name`.
- Local `receipt_2026` counter sequence is 107 and the latest sequential receipt observed is `SCH-2026-0107`; they agree.
- A historical test-format receipt `SCH-2026-TEST-001` also exists and was not changed.

## 7. Existing and required indexes

| Collection | Index / constraint | Local result |
|---|---|---|
| FeeTransaction | Unique `transactionId` | Present |
| FeeTransaction | Unique `receiptNumber` | Present |
| FeeTransaction | Unique idempotency key | Present locally (Mongoose auto-indexed during audit connection) |
| PaymentAllocation | Unique payment + ledger + item key | Present locally (Mongoose auto-indexed during audit connection) |
| PaymentReversal | Unique reversal idempotency key | Present locally (Mongoose auto-indexed during audit connection) |
| Counter | Unique counter name | Present |
| FeeLedger | Unique student + academicYear legacy identity | Present |
| FeeLedger | Unique academicSession + student V2 identity | Present locally (Mongoose auto-indexed during audit connection) |

Read-only duplicate checks found zero duplicate groups for transaction idempotency keys, receipt numbers, transaction references, allocation identity tuples, reversal idempotency keys and counter names. PaymentAllocation and PaymentReversal currently contain no documents.

No explicit `createIndex`/migration command was run. However, the audit scripts initially imported Mongoose models before opening a connection and did not disable Mongoose's default auto-index behavior. This caused the local connection to build the declared FeeTransaction idempotency index, PaymentAllocation unique identity index, FeeLedger V2 student/session unique index, and related non-unique query indexes. The duplicate preflight had returned zero groups before those unique indexes appeared. This was an unintended local schema/index side effect; no financial documents were written. The audit scripts now set `mongoose.set('autoIndex', false)` before importing models. The PaymentReversal collection and idempotency index were also created locally during the earlier auto-index run. The current local readiness check reports no missing required indexes. Do not enable V2 payments until all production indexes are explicitly inspected and approved.

## 8. Root-cause assessment and action boundary

| Issue | Evidence | Current assessment | Safe next action |
|---|---|---|---|
| Negative legacy balance | Transaction and ledger contain the same large rupee number; no allocation records | Incorrect legacy amount or legacy posting defect plausible; not proven | Verify source receipt and collection evidence |
| Orphan ledgers | 10 missing student references | Student deletion/import/restore mismatch possible | Reconcile against backups/admission register |
| Orphan transactions | 3 paid receipts reference missing students | Historical student reference mismatch possible | Preserve receipt and verify source records |
| Local index side effect | Mongoose auto-indexing built declared indexes during audit | Local indexes now present; production state unknown | Verify production index definitions and duplicates independently |
| Standalone topology | Local `hello` response has no replica set name and is not mongos | Multi-document transactions unavailable locally | Use replica-set/sharded test and production clusters |

No payment, reversal, migration, historical repair, explicit index-build command, receipt regeneration or financial document write was performed. Mongoose automatically created the local schema indexes described above.