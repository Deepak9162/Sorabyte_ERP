# Phase 05.8 — Production Topology & Compatibility Checklist

**Rule:** Local MongoDB findings are not production evidence. No production or staging topology was inspected in this phase.

| Requirement | Evidence required | Status |
|---|---|---|
| MongoDB version | Provider-reported server version and supported lifecycle | NOT VERIFIED |
| Replica-set or sharded topology | `hello` output identifying setName or `isdbgrid` | NOT VERIFIED |
| Primary and secondary availability | Member health, election state and readable secondary evidence | NOT VERIFIED |
| Transaction support | Successful isolated transaction rehearsal on matching topology | NOT VERIFIED |
| Authentication configuration | Auth enabled, approved identity and authSource | NOT VERIFIED |
| TLS configuration | TLS required, certificate validation and provider evidence | NOT VERIFIED |
| Network restrictions | Allowlist/private networking and ingress/egress review | NOT VERIFIED |
| Database name/environment | Written target approval, exact URI path and allowlist match | REQUIRES APPROVAL |
| Driver compatibility | Exact Node MongoDB driver/Mongoose versions against provider/server matrix | NOT VERIFIED |
| Transaction timeout/retry policy | Documented max commit/transaction lifetime and bounded retry behavior | NOT VERIFIED |
| Read concern/write concern | Approved transaction readConcern/writeConcern and durability settings | NOT VERIFIED |
| Deployment connection pool | maxPoolSize/minPoolSize/timeouts and connection budget | NOT VERIFIED |

## Local evidence (not production evidence)

Phase 05.6 documented local MongoDB 8.0.13 on localhost:27017 as standalone, without replica-set configuration or transaction support. The local connection was unauthenticated and had no explicit TLS/authSource. These observations must not be copied into the production status column.

## Hard stops

- Standalone or unidentified production topology.
- No verified transaction support for workflows that require multi-document atomicity.
- Missing authentication/TLS or broad privileges.
- URI/database/allowlist mismatch.
- Unknown driver compatibility or transaction retry behavior.
- No approved connection-pool budget.
- No primary/secondary health evidence.

Every status must be updated only with dated evidence from the approved target environment. No production checks were run in Phase 05.8.
