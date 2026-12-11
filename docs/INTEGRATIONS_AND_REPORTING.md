# Assignment 5 — integration and reporting

## Architecture and data contract

The existing Next.js/React UI, Express API, Mongo replica set and identity providers remain in place. The new `external-service` container is a Node HTTP simulator, not a bank or real payment processor. No real financial credentials or customer records should be used. `backend/src/routes/{integrations,reports}.js` exposes HTTP handlers; `backend/src/services/` contains integration, reporting, export and exact monetary calculations. `db.js` initializes integration indexes. The existing `initializeSecurity` routine updates the eight mandatory roles on startup. No new npm runtime dependency is introduced.

```mermaid
Browser -> Nginx :3128 -> Next.js :8080
                      -> Express :3000 -> MongoDB (replica set)
                                      -> external-service :4000 -> external_data volume
                                      -> Keycloak / Google (existing)
```

### Transaction lifecycle and failure semantics

1. Existing initiation creates an authoritative risk assessment and, when necessary, an approval workflow.
2. Existing manager-only processing calls `risk.requireApproval` and validates accounts and balances inside a MongoDB transaction. Rejected and historical unassessed transactions never dispatch.
3. Successful internal ledger updates commit atomically with `externalStatus: Pending`. This marker is a durable dispatch record. No HTTP side effect occurs inside the MongoDB retryable transaction.
4. Dispatch rechecks approval, acquires a bounded MongoDB lease, verifies both simulated accounts, then submits the stable internal transaction UUID as `Idempotency-Key`. The simulator records one result per UUID and rejects conflicting payloads. The single-instance simulator stores its records in a persistent Docker volume using atomic file replacement.
5. The provider result updates `externalTransactionId`, `externalStatus`, `externalSubmittedAt` and `externalUpdatedAt` independently of internal transaction/risk/approval status. Network failures mark external state `Failed`; manager can retry from the transaction details without repeating ledger entries. Status verification is available separately. If a process crashes, its lease expires after two minutes and retry is possible. A timeout may be ambiguous; status verification or idempotent retry resolves it. There is no background retry worker in this release.

**Important interpretation:** the internal transaction represents the internal ledger, not externally confirmed settlement. The simulator confirms a processing request independently. A failed external request does not reverse an already committed internal ledger transfer. This is an educational simulation and not a production settlement/reconciliation architecture.

### Collections

- `integrationConfigurations`: singleton `_id: external`, serviceName, baseUrl, timeout, authenticationType, enabled, updatedBy, createdAt, updatedAt. The backend seeds environment-derived defaults on startup, without overwriting an existing configuration.
- `integrationLogs`: integrationId (UUID), operation, transactionId (existing UUID convention), externalReference, endpoint (template), method, status, httpStatus, responseTime (ms), requestData, responseData, errorMessage, createdAt (BSON Date). Indexes on integrationId and createdAt.
- `transactions`: additive external fields and temporary lease fields; historical data is preserved. Existing business IDs are UUID strings, not BSON ObjectIds. No duplicate reporting collections.
- Existing `securityAuditEvents`: successful configuration changes and authorization failures are audited.

## Integration guide

Start the stack (`cp .env.example .env`, fill required secrets, then `docker compose up --build -d`). Sign in as System Administrator. Open **Integration Management > Service Configuration**. Set the base URL to `http://external-service:4000`, timeout between 100 and 30000 ms, and authentication type `None` for default simulation or `Bearer` when `EXTERNAL_API_KEY` is set in `.env`. Click Test Connection, then Save Configuration. Credentials are read only from environment variables. Only allowlisted origins may be used; no URL credentials, redirects, query strings, paths or fragments are accepted. Use HTTPS for a remote service. Docker uses private HTTP networking for the local simulator.

Overview availability and last check time represent the last recorded connection-test outcome, not a live monitor. Test Connection produces a log entry even when the provider fails. History supports operation, status, date and literal search with pagination. Open an entry to see sanitized request and response metadata. Manager or administrator can verify an account UUID or a transaction UUID via the Overview. For demonstration, use a newly created customer transfer (not historical seed records); complete any approvals, then process as Manager. Retry failed external submissions from transaction details.

### Simulator endpoints

| Method | Path                | Notes                                                                                                       |
| ------ | ------------------- | ----------------------------------------------------------------------------------------------------------- |
| GET    | `/health`           | Liveness, unauthenticated                                                                                   |
| GET    | `/accounts/:id`     | Validates simulated UUID; returns verified=true                                                             |
| POST   | `/transactions`     | UUID transaction/account IDs, positive integer amountMinor, CAD/USD, Idempotency-Key equal to transactionId |
| GET    | `/transactions/:id` | Retrieves previously submitted result by internal UUID                                                      |

All non-health operations require Bearer credentials if the simulator environment specifies `EXTERNAL_API_KEY`. The simulator is single-replica, has no public host port and accepts synthetic account UUIDs; it does not check an actual bank account registry.

## Reports and calculations

All six reports query MongoDB with filtered aggregation pipelines and allowlisted projections. Summaries and charts are computed from the same matched records used in exports. No hardcoded statistics or copied mock data. Overview only includes permitted reports.

- Financial: number of transactions, completed inflow/outflow, net flow and current account balances grouped by currency. All values use integer minor units. For totals beyond JS safe integer range, exact decimal strings are returned. Internal transfers across the entire ledger contribute both an inflow and an outflow; global net cash flow is zero for these transfers. For a client or account-type filter only matching sides count. Balance is current, not historical; date/status filters apply to transaction flows, not current balances.
- Transactions: amount, currency, type, status and per-currency financial indicators.
- Clients: creation-date cohort, active/inactive, account-type distribution and associated lifetime transaction activity. Account-type filter selects clients with matching accounts.
- Risk: recorded assessments, levels, high/critical counts, triggered-rule occurrences (alert proxy because no independent alert collection exists), and existing risk cases linked to assessment IDs. Risk date means assessment date. Case notes and evaluated inputs are excluded.
- Approvals: workflow dates/statuses, pending/approved/rejected, mean terminal processing time, workload by current stage; transaction filters join via transaction IDs.
- Integrations: request counts, success/failure, success percentage and average latency, with integration-log date filtering.

CSV is quoted, protects spreadsheet formula-leading strings, and includes explicit column headers even for empty reports. PDF includes reporting period, filters, summary, paginated records and minor-unit labels. Both endpoints use the same authorization and report filter implementation. PDF is a compact text-based report; it does not reproduce the UI charts, and its built-in font substitutes unsupported non-ASCII characters.

### User permissions

| Role                 | Reporting                             | Integration                   |
| -------------------- | ------------------------------------- | ----------------------------- |
| System Administrator | Transactions, integrations            | Read/configure/test/verify    |
| Manager              | All six                               | Read/verify/process transfers |
| Operations Reviewer  | Transactions, approvals, integrations | Read                          |
| Senior Reviewer      | Transactions, approvals, risk         | —                             |
| Compliance Reviewer  | Risk, approvals                       | —                             |
| Risk Analyst         | Risk                                  | —                             |
| Auditor              | All six (read only)                   | Read                          |
| Customer             | Own financial/transactions only       | —                             |

Customer scope is derived from the authenticated account owner; explicit mismatching client filters are denied. Counterparty account IDs are masked in report rows and exports. Existing authentication modes and CSRF protection are reused. Configuration credentials are never returned or logged. Assignment 5 report and write privileges are reserved system permissions.

## Testing, CI/CD and evidence

```bash
# dependency-free checks
node --test backend/test/assignment5-unit.test.js external-service/server.test.js
# complete regression + real database / simulator tests
cp .env.example .env  # fill all required secrets first
# do not overwrite an existing configured .env
docker compose up --build -d
docker compose exec -T -e RUN_INTEGRATION=1 backend npm test
(cd frontend && npm ci && npm run typecheck && npm test && npm run build)
# export configured bootstrap credentials into the shell before Playwright
(cd frontend && npx playwright install chromium && npm run test:e2e -- --workers=1)
```

The Assignment 5 Playwright suite captures the enhanced dashboard and all 11 screens into `frontend/screenshots/a5-*.png`. Existing CI uploads screenshot/test artifacts and runs the simulator test, complete backend integration suite, frontend typecheck/tests/build and browser E2E. CI uses ephemeral credentials and volumes. No screenshot or successful CI run is claimed until the workflow executes.

CD workflow publishes SHA-tagged application images to GHCR following successful main-branch CI; deployment is opt-in via repository variable `ENABLE_FINOPS_DEPLOYMENT=true` and a trusted Linux self-hosted runner with label `finops`. Configure the `production` GitHub environment and required secrets: `BOOTSTRAP_ADMIN_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `KEYCLOAK_DB_PASSWORD`, `KEYCLOAK_CLIENT_SECRET`, optional Google and external API credentials. Optionally set `PUBLIC_ORIGIN` and `KEYCLOAK_PUBLIC_URL` variables. The runner must have Docker Compose (supporting `!reset`), access to GHCR, available ports 3128/8081 and persistent Docker storage. Workflow pulls immutable SHA-tagged images and runs startup verification. Restrict runner access to trusted repository changes; review environment approvals. Use `compose.registry.yaml` only for registry deployment, not local builds.

## Verification limitations

The delivery environment lacked cached npm dependencies, Docker and MongoDB. Source syntax and dependency-free tests can run here; full database/API, frontend typecheck/build, E2E, real screenshots, identity-provider and deployment evidence require a configured stack and GitHub repository. The supplied assignment starts mid-section 4.2; earlier requirements were unavailable. Dashboard enhancements are based on visible reporting/integration deliverables and existing design. The mockup images are reference material, not captured implementation screenshots.
