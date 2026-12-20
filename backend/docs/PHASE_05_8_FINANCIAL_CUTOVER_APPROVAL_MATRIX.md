# Phase 05.8 — Financial Cutover Approval Matrix

**All actual approvals are PENDING.** Each gate is independent. Approval of one gate never authorizes another.

| # | Approval gate | Required owner | Required evidence | Decision | Timestamp |
|---:|---|---|---|---|---|
| 1 | Production database topology verification | Database/infrastructure owner | Version, hello topology, member health, auth/TLS/network and exact target DB | PENDING | Not supplied |
| 2 | Production backup and restore evidence | Backup/DR owner + business owner | Backup manifest, retention/PITR, isolated restore and reconciliation, approved RPO/RTO | PENDING | Not supplied |
| 3 | Read-only audit account validation | Database security owner | Effective privileges, database scope, staging write-denial evidence, revocation plan | PENDING | Not supplied |
| 4 | Production read-only financial audit | Change approver + finance owner | Separate production audit approval, exact allowlist, read-only credentials, audit report | PENDING | Not supplied |
| 5 | Duplicate and anomaly review | Financial administrator + independent approver | Duplicate/null/reference analysis and signed anomaly dispositions | PENDING | Not supplied |
| 6 | Required index deployment approval | Database owner + finance owner | Exact index plan, preflight, backup, maintenance window and rollback plan | PENDING | Not supplied |
| 7 | Index deployment execution | Authorized DBA/operator | Specific execution authorization, command log and post-build verification | PENDING | Not supplied |
| 8 | Replica-set transaction verification | Database owner + application owner | Approved topology and transaction/retry integration evidence | PENDING | Not supplied |
| 9 | Billing authority selection | Financial owner + independent approver | Per-scope authority decision, legacy/V2 compatibility and audit trail | PENDING | Not supplied |
| 10 | Historical data migration, if separately required | Finance owner + data migration owner | Mapping, reconciliation, exception handling, backup and separate migration approval | PENDING / NOT IN SCOPE | Not supplied |
| 11 | V2 feature flag activation | Product/business owner + technical owner | All prior relevant gates, staged rollout and rollback/monitoring plan | PENDING | Not supplied |
| 12 | Final production deployment | Release/change manager + business owner | Approved release artifact, deployment plan, smoke tests and rollback owner | PENDING | Not supplied |

## Approval record requirements

For every gate, record: unique approval/reference ID, exact scope/environment/database, decision (approve/reject/conditional), named owner, independent reviewer where required, evidence links/checksums, timestamp in UTC, expiry/maintenance window and conditions. Verbal approval is not sufficient.

## Separation of authority

- Read-only audit approval does not approve index creation.
- Index deployment approval does not approve execution.
- Index execution does not approve PRIMARY billing authority.
- Billing authority selection does not approve historical migration.
- Migration approval does not approve feature flags.
- Feature flag approval does not approve final deployment.
- No gate implicitly approves the next gate.

No approval references, owner assignments or timestamps were provided in Phase 05.8. No cutover step is authorized by this matrix.
