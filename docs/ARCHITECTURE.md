# System architecture

[Return to README](../README.md)

## Context and boundaries

FinOps Enterprise models the internal operations of a single financial institution. The system owns client records, accounts, internal transfers, risk evidence, review workflows and local application identity. Keycloak and Google provide external authentication, not authority over financial operations. External settlement, foreign exchange, real payment networks and regulatory certification are outside the current scope.

## Runtime components

| Component     | Responsibility                                            | Connectivity                           |
| ------------- | --------------------------------------------------------- | -------------------------------------- |
| NGINX         | Single application entry point, route `/api/` separately  | Host 3128 → container 80               |
| Next.js       | Interactive portal and authenticated navigation           | Internal 8080                          |
| Express       | Request validation, access policy, business operations    | Internal 3000                          |
| MongoDB       | Financial and identity records, transactional persistence | Internal 27017, replica set `rs0`      |
| Migration job | Initialize business data from fixtures                    | One-shot job after MongoDB readiness   |
| Keycloak      | OIDC authentication and account federation                | Host 8081 → container 8080             |
| PostgreSQL    | Keycloak persistence                                      | Internal 5432                          |
| Mailpit       | Optional local email inspection                           | Host loopback 8025, SMTP internal 1025 |

## Code organization

| Location                                | Responsibility                                                 |
| --------------------------------------- | -------------------------------------------------------------- |
| `backend/src/app.js`                    | HTTP application, domain route registration and error handling |
| `backend/src/server.js`                 | API startup                                                    |
| `backend/src/db.js`                     | Application database access                                    |
| `backend/src/domain.js`                 | Domain validation and metadata                                 |
| `backend/src/transfers.js`              | Transfer initiation and execution                              |
| `backend/src/risk.js`                   | Risk service interface                                         |
| `backend/src/services/risk-approval.js` | Approval workflow rules                                        |
| `backend/src/security/index.js`         | Authentication, administration, audit and resource guards      |
| `backend/src/security/crypto.js`        | Credential hashing and random token helpers                    |
| `backend/src/security/policy.js`        | Permission catalog and protected role rules                    |
| `frontend/app/page.tsx`                 | Main application shell                                         |
| `frontend/app/risk.tsx`                 | Risk and review views                                          |
| `frontend/app/security.tsx`             | Identity and security views                                    |

## Transfer lifecycle

```mermaid
flowchart TD
    A[Authorized transfer request] --> B[Validate and identify request]
    B --> C[Persist pending transfer and risk evidence]
    C --> D{Review required?}
    D -->|No| F[Eligible for execution]
    D -->|Yes| E[Sequential review]
    E -->|All stages approved| F
    E -->|Rejected| R[Rejected]
    F --> G[Manager requests processing]
    G --> H{Financial validation}
    H -->|Pass| I[Atomic debit, credit and completion]
    H -->|Business rejection| R
```

Transfer creation accepts an idempotency key scoped to the internal user. Replaying the same normalized request returns the existing transfer; conflicting reuse returns a conflict. Initiation does not debit an account. Execution checks account status, available funds, currency compatibility, amount and destination overflow, plus the applicable risk gate. Integer minor units avoid floating-point arithmetic for persisted balances. The debit, credit and final state update occur in one MongoDB transaction. Retrying a terminal operation must not repeat the balance change.

A risk assessment is tied to the policy and evidence evaluated at initiation. Draft, active and superseded policy versions allow future decisions to change without rewriting past assessments. High and critical cases require distinct authorized reviewers; escalation changes supervision rather than granting approval authority. A historical pending record without trustworthy risk evidence is not automatically eligible for execution.

## Persistence model

| Domain           | Collections                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Financial        | `clients`, `accounts`, `transactions`                                                                                                   |
| Risk and reviews | `risk_policies`, `risk_assessments`, `approval_policies`, `approval_workflows`, `approval_decisions`, `risk_cases`, `risk_policy_locks` |
| Identity         | `users`, `roles`, `permissions`, `externalIdentities`                                                                                   |
| Credentials      | `sessions`, `sessionRegistry`, `refreshTokens`, `tokenFamilies`, `passwordResetTokens`                                                  |
| Security records | `securityAuditEvents`, `securityConfig`                                                                                                 |

Migration markers and legacy workflow actor records also exist. Runtime authorization uses the current internal user, not historical actor records. Credential digests, uniqueness indexes and expiration indexes support identity integrity and credential lifecycle management. PostgreSQL remains a separate identity-provider datastore.

## Design trade-offs

| Decision                  | Benefit                                                | Limitation                                                            |
| ------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------- |
| Modular monolith API      | Simple deployment; transaction boundaries remain local | Security module is large; further decomposition would aid maintenance |
| Single-node replica set   | Enables multi-document transactions locally            | No failover or database authentication in the present configuration   |
| Shared internal identity  | Consistent permissions across sign-in methods          | External accounts must be provisioned and linked deliberately         |
| Deterministic risk rules  | Explainable, repeatable decisions                      | Not a statistical fraud model                                         |
| Same-origin reverse proxy | Simplifies browser cookies and API access              | Public deployment still requires TLS and proxy hardening              |
| Bank-wide staff roles     | Straightforward authorization for one institution      | No organizational tenancy isolation                                   |

See [Security](SECURITY.md) and [Roadmap](ROADMAP.md) for the remaining trust and operational controls.

## Portal architecture

## Features and routes

The existing authenticated portal is reused through a Next.js catch-all route. Core list/create/detail/edit routes, risk and approval workspaces, user/RBAC entry points, and integration/report routes are addressable. Navigation is still implemented in the portal using state and browser history, rather than separate feature route modules. Server RBAC remains authoritative.

- `/clients`, `/clients/new`, `/clients/:id`, `/clients/:id/edit`
- `/accounts`, `/accounts/new`, `/accounts/:id`
- `/transactions`, `/transactions/new`, `/transactions/:id`
- `/risk/assessments`, `/risk/assessments/:id`, `/risk/policies`, `/risk/policies/:id`
- `/approvals/queue`, `/approvals/queue/:id`, `/users`, `/rbac`, `/settings/security`
- `/integrations/overview`, `/integrations/configuration`, `/integrations/history`, `/integrations/detail/:id`, `/reports/:type`

## Intentional constraints and remaining work

- Only customers have transfer creation permission in the baseline. Staff may review/process where granted; the portal does not grant new business permissions.
- Customer accounts are scoped by server authorization. Destination account ID entry remains available for transfers to recipients outside the customer's visible list. Account/client suggestions show up to 100 authorized records; use the ID for others.
- Risk bands and eight mandatory rule types cannot be added/deleted or changed to arbitrary types. Draft scoring/threshold parameters can be edited subject to existing server validation. Approval policy routing is read-only (the backend fixes mandatory stages and reviewer roles). No approval-policy write endpoint is introduced.
- Risk and approval dashboards use real records; the risk trend is daily assessment count, and approval processing time uses existing approved-workflow metric. No SLA compliance figure is fabricated.
- Core screens have a shared shell, structured details and responsive forms; they are not pixel-identical to the design references. Some features remain grouped in workspaces; dedicated routes for all tabs, a full policy wizard, arbitrary policy CRUD, exact mockup charts, per-field server error mapping and complete visual regression baselines remain future work.
- Authentication, MFA, integration and reporting remain separate concerns. Visual and accessibility conformity require browser verification.


Operational tables and field rendering live in `frontend/app/operations/RecordsTable.tsx`; money formatting and entity metadata live in `operations/model.ts`. `page.tsx` composes the authentication boundary and `Portal.tsx`. Security administration routes are isolated in `security/admin-routes.js`; risk and approval read queries are isolated in `services/risk-queries.js`. The transactional command service retains its transaction boundaries.
