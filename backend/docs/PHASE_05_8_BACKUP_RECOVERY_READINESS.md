# Phase 05.8 — Backup & Recovery Readiness

**Status: NOT VERIFIED / BLOCKED.** This document defines evidence gates; it does not assert that any backup exists. No backup, restore or recovery operation was executed.

## Evidence register required before financial cutover

| Control | Evidence required | Current evidence/status |
|---|---|---|
| Database backup owner | Named primary and alternate owner | NOT VERIFIED |
| Backup provider and method | Provider/service, snapshot or logical method, consistency mechanism | NOT VERIFIED |
| Backup frequency | Approved schedule and observed successful runs | NOT VERIFIED |
| Retention policy | Approved retention, expiry and immutable/off-site policy | NOT VERIFIED |
| Encryption at rest | Provider setting and key-management evidence | NOT VERIFIED |
| Encryption in transit | TLS configuration and certificate validation | NOT VERIFIED |
| Backup access permissions | Named roles, least privilege, access review | NOT VERIFIED |
| Point-in-time recovery | Provider configuration, oplog/PITR window and test evidence | NOT VERIFIED |
| Restore procedure | Versioned runbook, isolated target and named owner | NOT VERIFIED |
| Last successful restore test | Timestamp, isolated target, counts/index checks and financial reconciliation | NOT VERIFIED |
| RPO | Approved objective and measured achieved recovery point | NOT VERIFIED |
| RTO | Approved objective and measured restore duration | NOT VERIFIED |
| Evidence/approval reference | Change ticket, backup identifier, checksum and approval | NOT VERIFIED |

Phase 05.6 found no documented backup owner, provider, approved backup timestamp, retention policy, restore evidence, RPO/RTO or production PITR configuration in the inspected workspace. MongoDB Database Tools were not found in the inspected local PATH/standard install locations. This is local evidence only and does not establish provider capabilities.

## Proposed planning targets — approval required

- **Proposed RPO: 15 minutes.**
- **Proposed RTO: 4 hours.**

Both are unapproved planning targets only. The school/business owner and infrastructure owner must approve or replace them in writing. They are not current service commitments and have not been tested.

## Required restore rehearsal

Before any financial production cutover, the assigned owner must restore a current backup into a separate isolated environment and verify:

1. Backup identity, source cluster/database, timestamp, checksum and encryption.
2. MongoDB version and topology compatibility.
3. Collection counts and exact index definitions.
4. Legacy FeeLedger/FeeTransaction and receipt/allocation integrity.
5. Registry, V2 ledger, waiver, settlement and authority-event consistency where present.
6. Financial aggregate reconciliation against the backup manifest.
7. Measured restore duration and recovered data timestamp against approved RTO/RPO.
8. Written sign-off by the database owner and independent financial approver.

Never restore over the live school database as a rollback shortcut. Do not claim a backup is verified until the isolated restore and reconciliation evidence exists.

## Current decision

Backup/recovery gate remains **BLOCKED**. No backup credentials, snapshots, archives or provider accounts were accessed in Phase 05.8.
