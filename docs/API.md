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

## Assignment 5 endpoints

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

`from`/`to` are inclusive UTC calendar dates (`YYYY-MM-DD`). Unknown filters/invalid values: 400; missing authentication: 401; insufficient permission/customer scope: 403; missing record: 404. A provider failure is represented as a logged operation with `status: Failed` and sanitized `errorMessage`; HTTP 200 means the application accepted and recorded the test/verification operation, not that the provider succeeded. Transfer processing uses existing `POST /api/v1/transactions/:id/process`; a completed internal transfer with failed external state can be safely retried using that same endpoint. See [Assignment 5 guide](ASSIGNMENT5.md) for lifecycle and semantics.

For application-level TOTP enrollment, challenges, recovery, deployment settings and test commands, see [Two-factor authentication](TWO_FACTOR_AUTH.md).
