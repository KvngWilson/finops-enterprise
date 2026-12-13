# Integrations and reporting

## Architecture and data contract

The existing Next.js/React UI, Express API, Mongo replica set and identity providers remain in place. The new `external-service` container is an Express simulator, not a bank or real payment processor. No real financial credentials or customer records should be used. `backend/src/routes/{integrations,reports}.js` exposes HTTP handlers; `backend/src/services/` contains integration, reporting, export and exact monetary calculations. `db.js` initializes integration indexes. The existing `initializeSecurity` routine updates the eight mandatory roles on startup. Use the lockfiles in all three application directories.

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

- `integrationConfigurations`: singleton `_id: external`, serviceName, baseUrl, timeout, authenticationType, enabled, updatedBy (users ObjectId), createdAt, updatedAt. The backend seeds environment-derived defaults on startup, without overwriting an existing configuration.
- `integrationLogs`: integrationId (UUID), operation, transactionId (transaction ObjectId), externalReference, endpoint (template), method, status, httpStatus, responseTime (ms), requestData, responseData, errorMessage, createdAt (BSON Date). Indexes on integrationId and createdAt.
- `transactions`: additive external fields and temporary lease fields; historical data is preserved. Existing business IDs are UUID strings, not BSON ObjectIds. No duplicate reporting collections.
- Existing `securityAuditEvents`: successful configuration changes and authorization failures are audited.

## Integration guide

Start the stack (`cp .env.example .env`, fill required secrets, then `docker compose up --build -d`). Sign in as System Administrator. Open **Integration Management > Service Configuration**. Set the base URL to `http://external-service:4000`, timeout between 100 and 30000 ms, and authentication type `None` for default simulation or `Bearer` when `EXTERNAL_API_KEY` is set in `.env`. Click Test Connection, then Save Configuration. Credentials are read only from environment variables. Only allowlisted origins may be used; no URL credentials, redirects, query strings, paths or fragments are accepted. Use HTTPS for a remote service. Docker uses private HTTP networking for the local simulator.

Overview availability and last check time represent the last recorded connection-test outcome, not a live monitor. Test Connection produces a log entry even when the provider fails. History supports operation, status, date and literal search with pagination. Open an entry to see sanitized request and response metadata. Manager or administrator can verify an account UUID or a transaction UUID via the Overview. For demonstration, use a newly created customer transfer (not historical seed records); complete any approvals, then process as Manager. Retry failed external submissions from transaction details.

### Simulator endpoints

| Method | Path                           | Notes                                                                                                       |
| ------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| GET    | `/api/health`                  | Liveness, unauthenticated                                                                                   |
| POST   | `/api/accounts/verify`         | JSON body with accountId UUID; returns verified=true                                                        |
| POST   | `/api/transactions`            | UUID transaction/account IDs, positive integer amountMinor, CAD/USD, Idempotency-Key equal to transactionId |
| GET    | `/api/transactions/:id`        | Retrieves previously submitted result by internal UUID                                                      |
| GET    | `/api/exchange-rates?base=CAD` | Simulated CAD or USD base. CAD 1 = USD 0.80. No ledger conversion.                                          |

All non-health operations require Bearer credentials if the simulator environment specifies `EXTERNAL_API_KEY`. The simulator is single-replica, has no public host port and accepts synthetic account UUIDs; it does not check an actual bank account registry.

## Reports and calculations

All six reports query MongoDB with filtered aggregation pipelines and allowlisted projections. Summaries and charts are computed from the same matched records used in exports. No hardcoded statistics or copied mock data. Overview only includes permitted reports.

- Financial: number of transactions, completed inflow/outflow, net flow and current account balances grouped by currency. All values use integer minor units. For totals beyond JS safe integer range, exact decimal strings are returned. Internal transfers across the entire ledger contribute both an inflow and an outflow; global net cash flow is zero for these transfers. For a client or account-type filter only matching sides count. Balance is current, not historical; date/status filters apply to transaction flows, not current balances.
- Transactions: amount, currency, type, status and per-currency financial indicators.
- Clients: creation-date cohort, active/inactive, account-type distribution and associated lifetime transaction activity. Account-type filter selects clients with matching accounts.
- Risk: recorded assessments, levels, high/critical counts, triggered-rule occurrences (alert proxy because no independent alert collection exists), and existing risk cases linked to assessment IDs. Risk date means assessment date. Case notes and evaluated inputs are excluded.
- Approvals: workflow dates/statuses, pending/approved/rejected, mean terminal processing time, workload by current stage; transaction filters join via transaction IDs.
- Integrations: request counts, success/failure, success percentage and average latency, with integration-log date filtering.

Both formats download as `finops-enterprise-<type>-report.<format>`. CSV is quoted, protects spreadsheet formula-leading strings, and retains the original machine-readable column names and minor-unit amounts even for empty reports. CSV has no native visual styling; branding is provided by the filename, not metadata rows that would break the tabular schema. PDF uses the portal palette and a vector brand mark, repeated headers, page numbers, reporting scope, readable summary metrics and paginated record grids. Monetary amounts are converted exactly from minor units for display and kept separate by currency. The PDF is a document report, not a reproduction of UI charts. Standard Helvetica supports WinAnsi; unsupported characters are represented as explicit Unicode code-point escapes. Both endpoints use the same authorization and report filter implementation.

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

Customer scope is derived from the authenticated account owner; explicit mismatching client filters are denied. Counterparty account IDs are masked in report rows and exports. Existing authentication modes and CSRF protection are reused. Configuration credentials are never returned or logged. Integration and report and write privileges are reserved system permissions.

## Verification and deployment

See [Testing](TESTING.md) and [Deployment](DEPLOYMENT.md) for regression commands, runner configuration and operational requirements. The external service is a simulator, not a real settlement provider.

## Cash flow calculation

Financial cash flow includes only completed records from the report's existing filter and ownership scope, grouped by UTC processing month (creation month fallback for legacy records without a processing timestamp). Each currency is independent. Internal transfers contribute both sides when both accounts are in scope, so net flow is zero for those movements. CSV and PDF retain their existing contracts and branding.

## Integration identifiers

Configuration owners and linked transactions are stored as direct ObjectIds. The repository resolves public UUIDs for responses, history searches and exports. See the [identifier policy](IDENTIFIER_POLICY.md) for development initialization and validation.
