# REST API reference

[Return to README](../README.md)

Base URL: `http://localhost:3128`. Business routes use `/api/v1`; identity and administrative routes use `/api`. This guide is a route overview, not a generated OpenAPI contract. Consult the implementation and the collection in `postman/` for exact request and response fields.

## Authentication

For browser sessions, retain the session cookie and send the CSRF token returned by login or `/api/auth/me` in `X-CSRF-Token` on protected mutations. For bearer authentication, send `Authorization: Bearer <access-token>`. Preserve the refresh cookie in the client cookie jar; do not store it in logs or share it.

Example session login with a local test user (Bash):

```bash
BASE=http://localhost:3128
read -r -p 'Email: ' EMAIL
read -rs -p 'Password: ' PASSWORD; echo
# jq safely encodes the credentials; requires jq installed.
# Use only disposable test credentials. Protect the cookie jar.
umask 077
JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT
printf '%s\n%s\n' "$EMAIL" "$PASSWORD" | jq -Rn '[inputs] | {email:.[0],password:.[1]}' \
  | curl -fsS -c "$JAR" -H 'Content-Type: application/json' --data-binary @- \
      "$BASE/api/auth/session/login"
unset PASSWORD
curl -fsS -b "$JAR" "$BASE/api/auth/me"
```

Do not retain or share the login output; it may include credential-related values. Use a session CSRF token on protected writes.

## Financial operations

All paths below have prefix `/api/v1`.

| Method     | Path                        | Function                     |
| ---------- | --------------------------- | ---------------------------- |
| GET        | `/health`                   | Public database/API health   |
| GET        | `/metadata`                 | Domain enumerations          |
| GET, POST  | `/clients`                  | List/register clients        |
| GET, PATCH | `/clients/:id`              | Client details/update        |
| GET, POST  | `/accounts`                 | List/create accounts         |
| GET        | `/accounts/:id`             | Account detail               |
| GET, POST  | `/transactions`             | List/initiate transfers      |
| GET        | `/transactions/:id`         | Transfer detail              |
| POST       | `/transactions/:id/process` | Execute an eligible transfer |
| GET        | `/dashboard/summary`        | Management summary           |

List routes support `page` and `pageSize` (maximum 100). Client filters include `search`, `status`, `industry`; account filters include `clientId`, `accountType`, `currency`, `status`; transfer filters include `search`, `status`, `sourceAccountId`, `accountId`, `from`, `to`. Date filters are inclusive UTC dates in `YYYY-MM-DD` format. Customer ownership checks take precedence over supplied filters.

Transfer creation uses `Idempotency-Key` and a JSON body such as:

```json
{
  "sourceAccountId": "<source-account-id>",
  "destinationAccountId": "<destination-account-id>",
  "amountMinor": 1000,
  "currency": "CAD",
  "description": "Internal supplier payment"
}
```

Use real IDs from the test environment and an authorized customer. `1000` represents CAD 10.00. Use a new key for a new operation and reuse it only for retries of the same payload. Creation returns 201; a matching replay returns 200; a conflicting request under the same key returns 409. Processing is a separate privileged operation and can be blocked by risk or business validation.

## Risk and approvals

Prefix: `/api/v1`.

| Method    | Path                                             | Function                 |
| --------- | ------------------------------------------------ | ------------------------ |
| GET, POST | `/risk-policies`                                 | List/create policies     |
| GET, PUT  | `/risk-policies/:id`                             | Read/update policy       |
| POST      | `/risk-policies/:id/activate`                    | Activate policy version  |
| GET       | `/risk-assessments`, `/risk-assessments/:id`     | Assessment list/detail   |
| GET       | `/risk/dashboard`                                | Risk metrics             |
| GET       | `/approval-workflows`, `/approval-workflows/:id` | Review workflows         |
| GET, POST | `/approval-workflows/:id/decisions`              | Read/submit decisions    |
| POST      | `/approval-workflows/:id/escalate`               | Escalate review          |
| GET       | `/approvals/dashboard`, `/approvals/queue`       | Review metrics and queue |
| GET       | `/workflow-actors`                               | Reviewer information     |

Decision requests use an idempotency key and authenticated reviewer identity. Do not treat a client-supplied actor ID as proof of authorization. Rejection and escalation require explanatory comments. Eligibility depends on the workflow stage, risk band and previous reviewer decisions.

## Identity and security

Prefix: `/api/auth`.

| Method     | Path                                        | Function                             |
| ---------- | ------------------------------------------- | ------------------------------------ |
| POST       | `/session/login`, `/session/logout`         | Session lifecycle                    |
| POST       | `/jwt/login`, `/jwt/refresh`, `/jwt/logout` | Token lifecycle                      |
| GET        | `/keycloak`, `/google`                      | Begin OIDC flow                      |
| GET        | `/keycloak/callback`, `/google/callback`    | Provider response                    |
| POST       | `/:provider/link`                           | Initiate authenticated provider link |
| DELETE     | `/identities/:provider`                     | Remove provider link                 |
| GET, PATCH | `/me`                                       | Read/update own profile              |
| POST       | `/password/change`                          | Change current password              |
| POST       | `/password/forgot`, `/password/reset`       | Password recovery                    |
| POST       | `/invitation/accept`                        | Redeem invitation                    |
| GET        | `/sessions`, `/history`                     | Own credentials and login history    |
| DELETE     | `/sessions/:id`                             | Revoke owned session or token family |

Linking requires an active internal session and a valid CSRF token; its response provides the authorization URL. The callback resolves the unique provider subject rather than trusting email alone.

## Administration and audit

| Method     | Path                                             | Principal permission                            |
| ---------- | ------------------------------------------------ | ----------------------------------------------- |
| GET, POST  | `/api/users`                                     | `users.read` / `users.create`                   |
| GET, PATCH | `/api/users/:id`                                 | `users.read` / `users.update`                   |
| PATCH      | `/api/users/:id/status`                          | `users.status`                                  |
| PUT        | `/api/users/:id/roles`                           | `users.roles`                                   |
| GET, POST  | `/api/roles`                                     | `roles.read` / `roles.create`                   |
| GET, PATCH | `/api/roles/:id`                                 | `roles.read` / `roles.update`                   |
| GET        | `/api/permissions`                               | `permissions.read`                              |
| PUT        | `/api/roles/:id/permissions`                     | `permissions.assign`                            |
| GET        | `/api/security/audit`, `/api/security/audit/:id` | `audit.read`                                    |
| GET, POST  | `/api/risk-cases`                                | Assigned case access / administrator assignment |
| PATCH      | `/api/risk-cases/:id`                            | Assigned analyst                                |

## Response conventions

Business detail responses generally wrap the result in `{ "data": ... }`; list responses additionally include pagination. Authentication responses can have their own shape. A business-rule rejection may be a persisted terminal transaction state rather than an HTTP error.

| Status    | Meaning                                     |
| --------- | ------------------------------------------- |
| 200 / 201 | Successful request / resource creation      |
| 400       | Invalid request                             |
| 401       | Missing, invalid or expired authentication  |
| 403       | Access denied                               |
| 404       | Missing or intentionally concealed resource |
| 409       | Duplicate or conflicting operation          |
| 429       | Rate limit exceeded                         |
| 500       | Unexpected server error                     |

Typical error envelope: `{ "error": { "code": "VALIDATION", "message": "Invalid request" } }`.

Use synthetic records and disposable credentials when exercising the API. Never commit a Postman environment containing passwords, cookies or bearer tokens.

## Integration and reporting endpoints

All routes below accept the existing session/CSRF or JWT mechanism. They also work under `/api/v1/` in addition to `/api/`. JSON endpoints return `{data: ...}`; history additionally returns `pagination`. Configuration update, connection test and verification require their corresponding permissions. Reports and exports enforce the exact report permission and customer ownership.

| Method | Route                                  | Description                                                                |
| ------ | -------------------------------------- | -------------------------------------------------------------------------- |
| GET    | `/api/integrations/overview`           | Availability (last check), statistics, recent activity                     |
| GET    | `/api/integrations/configuration`      | Read nonsecret configuration                                               |
| PUT    | `/api/integrations/configuration`      | Update `serviceName, baseUrl, timeout, authenticationType, enabled`; audit |
| POST   | `/api/integrations/test`               | Test saved settings (`{}`) or supplied unsaved configuration               |
| GET    | `/api/integrations/history`            | Filters `from,to,status,operation,search,page,pageSize`                    |
| GET    | `/api/integrations/history/:id`        | Sanitized record details                                                   |
| POST   | `/api/integrations/verify-account/:id` | Verify simulated account UUID                                              |
| POST   | `/api/integrations/verify-status/:id`  | Verify transaction status by internal UUID                                 |
| GET    | `/api/reports/overview`                | Permitted report summaries                                                 |
| GET    | `/api/reports/financial`               | Financial report                                                           |
| GET    | `/api/reports/transactions`            | Transaction report                                                         |
| GET    | `/api/reports/clients`                 | Client report                                                              |
| GET    | `/api/reports/risk`                    | Risk report                                                                |
| GET    | `/api/reports/approvals`               | Approval report                                                            |
| GET    | `/api/reports/integrations`            | Integration report                                                         |
| GET    | `/api/reports/:type/export?format=csv` | CSV attachment with matching filters                                       |
| GET    | `/api/reports/:type/export?format=pdf` | PDF attachment with matching filters                                       |

Report responses: `{ data: { type, summary, distribution, trend, rows } }`. Supported filters (all optional):

- Financial and transactions: `from,to,currency,accountType,clientId,transactionType,status`.
- Clients: `from,to,accountType,clientId,status`.
- Risk and approvals: `from,to,riskLevel,clientId,currency,accountType,transactionType,status`. Approval status filters workflow status; risk status filters associated transaction status.
- Integrations: `from,to,status,operation`.

`from`/`to` are inclusive UTC calendar dates (`YYYY-MM-DD`). Unknown filters/invalid values: 400; missing authentication: 401; insufficient permission/customer scope: 403; missing record: 404. A provider failure is represented as a logged operation with `status: Failed` and sanitized `errorMessage`; HTTP 200 means the application accepted and recorded the test/verification operation, not that the provider succeeded. Transfer processing uses existing `POST /api/v1/transactions/:id/process`; a completed internal transfer with failed external state can be safely retried using that same endpoint. See [Integration and reporting guide](INTEGRATIONS_AND_REPORTING.md) for lifecycle and semantics.

For application-level TOTP enrollment, challenges, recovery, deployment settings and test commands, see [Two-factor authentication](IDENTITY.md#two-factor-authentication-2fa).

## Additional endpoint contracts

Prefix relative routes with `/api/v1`. Use paths beginning with `/api/` exactly as written. All authenticated writes still require the established CSRF token for session authentication (or a valid JWT). Extra JSON fields are rejected by the new endpoints where specified. IDs are UUIDs. Error responses follow the normal API error envelope.

| Endpoint                                | Request / response                                                                                                                                                                                                                                                         | Authorization                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `POST /clients`, `PATCH /clients/:id`   | Optional `legalAddress`, `website`, `contactName` text fields. Omitted fields are preserved on PATCH; empty string clears an optional field. Website is descriptive text, not an automatically opened link.                                                                | Existing client create/update                             |
| `PATCH /accounts/:id`                   | `{ "nickname": "Operating reserve" }`; 80-character maximum, empty text clears. No balance, currency, owner, type or status edits.                                                                                                                                         | `accounts.update` (administrator)                         |
| `GET /transactions/:id/documents`       | Metadata list, at most 10 immutable attachment slots per transaction.                                                                                                                                                                                                      | Staff `documents.read` and `transactions.read`            |
| `POST /transactions/:id/documents`      | `{ "name": "Review.txt", "content": "Evidence text", "slot": 1 }`; 16 KiB UTF-8 content, 1–10 slot, strict name and content validation. Duplicate slot returns 409.                                                                                                        | Staff `documents.create` and `transactions.read`          |
| `GET /transactions/:id/documents/:slot` | Attachment download as `text/plain`, no-sniff, no-store.                                                                                                                                                                                                                   | Same read permission                                      |
| `POST /risk/preview`                    | Transfer fields (sourceAccountId, destinationAccountId, amountMinor, currency, description); returns `advisory: true`, policy ID/version, risk score/level and required reviewer roles. No transaction or assessment is persisted.                                         | Staff `risk.assessments.read`                             |
| `GET /risk/analytics`                   | Counts by UTC day and risk band, triggered rule frequencies over the latest 30 UTC calendar days.                                                                                                                                                                          | Staff `risk.assessments.read`                             |
| `GET /risk/alerts`                      | Latest 50 high/critical assessments, with acknowledgement timestamp if present.                                                                                                                                                                                            | Staff `risk.assessments.read`                             |
| `POST /risk/alerts/:id/acknowledge`     | Empty object; immutable first acknowledgement, recorded actor and timestamp. Idempotent, does not approve or alter the assessment.                                                                                                                                         | Administrator or Risk Analyst (`risk.alerts.acknowledge`) |
| `POST /approvals/policies`              | `{ "name": "Policy", "description": "Reason", "slaMinutes": { "Medium": 1440, "High": 480, "Critical": 120 } }`. SLA is optional; each configured value 1–10080 minutes. New draft version in the existing policy family. Mandatory routes are fixed, not caller editable. | Administrator (`approvals.policies.manage`)               |
| `POST /approvals/policies/:id/activate` | Empty object; `id` is the draft `policyKey`, not the family ID. Serializes activation through a MongoDB lock document and transaction; supersedes the previous active version.                                                                                             | Same management permission                                |
| `GET /approval-workflows?overdue=true`  | Filters active work items by snapshotted `dueAt`; closed workflows excluded.                                                                                                                                                                                               | Existing approvals read                                   |
| `GET /approvals/dashboard`              | Adds overdue workflow count.                                                                                                                                                                                                                                               | Existing approvals read                                   |
| `PATCH /api/users/:id/mfa-policy`       | `{ "required": true }` (boolean). Existing enrollment required to enable. Self-modification forbidden; recent sign-in required. Rotates auth revision and revokes existing credentials. Setting `false` permits normal self-disable but does not disable MFA itself.       | Administrator (`users.mfa-policy`)                        |
| `GET /api/auth/mfa/status`              | Adds `required` boolean. A required policy blocks self-disable.                                                                                                                                                                                                            | Existing authenticated principal                          |
| `GET /api/reports/financial`            | Adds `cashFlow` rows with month, currency, inflowsMinor, outflowsMinor, netCashFlowMinor. Large amounts may be decimal strings.                                                                                                                                            | Existing report and ownership permissions                 |

The [simulator API and Postman guide](INTEGRATIONS_AND_REPORTING.md#simulator-endpoints) covers the five service-side routes. The application gateway serves the separate integration management API.
