# Phase 05.8 — Production Read-Only MongoDB RBAC Guide

**Status:** Preparation guidance only. No MongoDB user or role was created, changed or tested against staging/production.

## Purpose

Use a dedicated, temporary, authenticated identity for the future financial audit. Do not reuse the ERP application's runtime identity, a developer's personal account, or an administrator account. A dedicated identity limits blast radius, makes effective privileges auditable, and permits clean revocation after the approved audit.

## Recommended permission boundary

The audit runner needs the following actions on the approved target database only:

| Action | Reason |
|---|---|
| `find` | Counts and read-only aggregation/find operations |
| `listCollections` | Discover existing collections without creating them |
| `listIndexes` | Inspect exact index definitions |

The actual provider's role mapping and command authorization must be validated by the database owner. Do not assume a built-in role is least-privilege without inspecting its effective privileges.

## Never grant

- `readWrite`, `dbOwner`, `root`, or cluster administrator roles.
- `insert`, `update`, `remove`, `createCollection`, `dropCollection`.
- `createIndex`, `dropIndex`, `dropDatabase`, rename or bulk-write capability.
- User/role administration, role grants/revocations, or cluster administration.
- `anyAction`, `anyResource`, wildcard resource access, or inherited broad privileges.

The Phase 05.8 runner is fail-closed: it accepts only `find`, `listCollections`, and `listIndexes`; requires an authenticated user and replica-set/mongos topology; and rejects broad resource scopes.

## Inspect effective privileges

The database owner must inspect the actual account's effective privileges using the provider's supported administrative interface or MongoDB `connectionStatus` with `showPrivileges: true`. Review every inherited role and resource scope, not just the directly assigned role name. Verify the database scope is limited to the approved database and that no wildcard/cluster resource or write/admin action is inherited.

The audit runner itself verifies the authenticated-user list and effective actions at connection time. Its successful mocked tests are not proof of a real account's RBAC.

## Isolated staging validation procedure

1. Obtain written approval for an isolated, disposable staging target and exact database name.
2. Create a temporary audit identity through the database owner's approved access process; do not copy credentials into source control.
3. Assign only the approved read actions above, scoped to that isolated database.
4. Run the audit runner only after a separate staging execution approval and with all required environment guards.
5. Confirm the runner completes read checks and reports authenticated read-only privileges.
6. Attempt representative write operations manually using a separately reviewed test script/account in the isolated staging environment. Confirm insert, update, delete, index creation/deletion, collection creation/deletion and database drop are denied. Never perform these denial tests against production or the school database.
7. Capture command results, effective privilege output, target database, timestamp and approver. Redact usernames if policy requires; never capture passwords or full URIs.
8. Revoke the temporary identity and all role grants after the test; verify it can no longer authenticate.

No staging validation was performed in Phase 05.8.

## Revocation and credential rotation

After the separately approved audit, revoke the temporary user/role grants, terminate its active sessions if supported, and verify authentication is denied. If exposure is suspected, revoke immediately, rotate the secret at the provider, update the deployment secret store, and review access logs. Do not rotate or change the ERP/WhatsApp credentials as part of this phase.

## Secure deployment configuration example

Place secrets only in the deployment platform's encrypted environment/secret manager or a protected operator environment. Do not commit actual values, paste them into tickets, or print them in shell logs. Placeholder-only example:

```dotenv
PRODUCTION_FINANCIAL_AUDIT_URI=mongodb+srv://<READ_ONLY_USER>:<URL_ENCODED_SECRET>@<APPROVED_CLUSTER>/<APPROVED_DB>?authSource=<AUTH_DB>&tls=true
PRODUCTION_FINANCIAL_AUDIT_DB=<APPROVED_DB>
PRODUCTION_FINANCIAL_AUDIT_DB_ALLOWLIST=<APPROVED_DB>
PRODUCTION_FINANCIAL_AUDIT_READ_ONLY=true
PRODUCTION_FINANCIAL_AUDIT_APPROVAL_ID=<CHANGE_APPROVAL_REFERENCE>
PRODUCTION_FINANCIAL_AUDIT_ALLOW_REMOTE=true
PRODUCTION_FINANCIAL_AUDIT_REMOTE_APPROVAL=<SECURITY_APPROVAL_REFERENCE>
```

Use this example only for a separately approved remote audit. Never use angle-bracket placeholders as real values. The URI database path must exactly equal the approved database name; credentials must be URL-encoded. The remote target requires TLS and both explicit approvals. Do not set a production URI in a developer's normal `.env`.

## Verified versus recommended

- **Verified locally:** runner configuration guards and mocked privilege rejection tests.
- **Recommended, not verified:** a dedicated database-scoped read-only identity with the exact actions above.
- **Not verified:** any real staging/production MongoDB role, user, effective privilege list, write denial or provider configuration.
