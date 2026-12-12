# Enterprise extensions

The extension series builds on the UX workspaces. It adds validated API contracts and corresponding UI controls, not mock data or decorative-only features. Existing data stays compatible; startup creates the new indexes and adds permissions to reserved roles. No dependency or lockfile changes are required. Keep existing MongoDB volumes and the existing MFA encryption key.

## API contracts

All paths below have the existing `/api/v1` prefix unless specified otherwise. All authenticated writes still require the established CSRF token for session authentication (or a valid JWT). Extra JSON fields are rejected by the new endpoints where specified. IDs are UUIDs. Error responses follow the normal API error envelope.

| Endpoint | Request / response | Authorization |
| --- | --- | --- |
| `POST /clients`, `PATCH /clients/:id` | Optional `legalAddress`, `website`, `contactName` text fields. Omitted fields are preserved on PATCH; empty string clears an optional field. Website is descriptive text, not an automatically opened link. | Existing client create/update |
| `PATCH /accounts/:id` | `{ "nickname": "Operating reserve" }`; 80-character maximum, empty text clears. No balance, currency, owner, type or status edits. | `accounts.update` (administrator) |
| `GET /transactions/:id/documents` | Metadata list, at most 10 immutable attachment slots per transaction. | Staff `documents.read` and `transactions.read` |
| `POST /transactions/:id/documents` | `{ "name": "Review.txt", "content": "Evidence text", "slot": 1 }`; 16 KiB UTF-8 content, 1–10 slot, strict name and content validation. Duplicate slot returns 409. | Staff `documents.create` and `transactions.read` |
| `GET /transactions/:id/documents/:slot` | Attachment download as `text/plain`, no-sniff, no-store. | Same read permission |
| `POST /risk/preview` | Transfer fields (sourceAccountId, destinationAccountId, amountMinor, currency, description); returns `advisory: true`, policy ID/version, risk score/level and required reviewer roles. No transaction or assessment is persisted. | Staff `risk.assessments.read` |
| `GET /risk/analytics` | Counts by UTC day and risk band, triggered rule frequencies over the latest 30 UTC calendar days. | Staff `risk.assessments.read` |
| `GET /risk/alerts` | Latest 50 high/critical assessments, with acknowledgement timestamp if present. | Staff `risk.assessments.read` |
| `POST /risk/alerts/:id/acknowledge` | Empty object; immutable first acknowledgement, recorded actor and timestamp. Idempotent, does not approve or alter the assessment. | Administrator or Risk Analyst (`risk.alerts.acknowledge`) |
| `POST /approvals/policies` | `{ "name": "Policy", "description": "Reason", "slaMinutes": { "Medium": 1440, "High": 480, "Critical": 120 } }`. SLA is optional; each configured value 1–10080 minutes. New draft version in the existing policy family. Mandatory routes are fixed, not caller editable. | Administrator (`approvals.policies.manage`) |
| `POST /approvals/policies/:id/activate` | Empty object; `id` is the draft `policyKey`, not the family ID. Serializes activation through a MongoDB lock document and transaction; supersedes the previous active version. | Same management permission |
| `GET /approval-workflows?overdue=true` | Filters active work items by snapshotted `dueAt`; closed workflows excluded. | Existing approvals read |
| `GET /approvals/dashboard` | Adds overdue workflow count. | Existing approvals read |
| `PATCH /api/users/:id/mfa-policy` | `{ "required": true }` (boolean). Existing enrollment required to enable. Self-modification forbidden; recent sign-in required. Rotates auth revision and revokes existing credentials. Setting `false` permits normal self-disable but does not disable MFA itself. | Administrator (`users.mfa-policy`) |
| `GET /api/auth/mfa/status` | Adds `required` boolean. A required policy blocks self-disable. | Existing authenticated principal |
| `GET /api/reports/financial` | Adds `cashFlow` rows with month, currency, inflowsMinor, outflowsMinor, netCashFlowMinor. Large amounts may be decimal strings. | Existing report and ownership permissions |

## Domain boundaries

- Approval policy edits create new versions, rather than rewriting historical workflows. Policy metadata and total deadlines are configurable; routing, required distinct reviewer roles, stages, and approval eligibility retain their existing mandatory invariants. Deadlines are advisory operational SLAs; expiry does not approve a transaction, auto-reassign a reviewer, or process money. Old workflows without a due date are not classified as overdue.
- Supporting evidence is intentionally restricted to staff-only, post-creation, immutable UTF-8 text. Metadata and SHA-256 are persisted with the evidence. The feature does not provide arbitrary PDF/image/Office uploads, customer uploads, pre-submission evidence staging, deletion, malware scanning, object storage, retention enforcement, or encryption at rest beyond the database deployment's existing controls. Use synthetic evidence in portfolio deployments. General file management requires a separate storage and scanning design.
- Staff preview is advisory and may become stale immediately. Customer preview is denied to prevent inference of another account's risk inputs. Transfer initiation always recalculates risk and persists the actual assessment under its existing transaction.
- Risk alert acknowledgement is separate from risk/approval records. The recent alert list is not a full historical alert search, escalation service, or external notification queue.
- MFA requirement is an enrolled-factor retention policy. It does not force unenrolled users through a new mandatory enrollment flow or implement arbitrary per-user session settings. Custom role editing and effective permissions remain the existing access model; the new sensitive permissions cannot be granted to custom roles.
- Financial cash flow includes only completed records from the report's existing filter and ownership scope, grouped by UTC processing month (creation month fallback for legacy records without a processing timestamp). Each currency is independent. Internal transfers contribute both sides when both accounts are in scope, so net flow is zero for those movements. CSV and PDF retain their existing contracts and branding.

## Local acceptance

1. Rebuild backend and frontend; retain data and the persistent MFA key.
2. Run `docker compose exec -T -e RUN_INTEGRATION=1 backend node --test test/extensions.integration.test.js` against the development replica set. This test creates and drops only a random isolated database, never the deployment database.
3. Run `docker compose exec -T -e RUN_INTEGRATION=1 backend npm test` and the normal frontend component, production build and full Playwright suites.
4. Run `npm run test:visual -- --update-snapshots` from `frontend/` to generate candidate reference screenshots at desktop/mobile viewports. Review the new risk analytics, approval policy/SLA and financial cash-flow captures alongside the existing operations screens. No visual snapshot is preapproved; commit only inspected baselines. Run `npm run test:visual` again for regression verification.
5. Run existing hosted and trusted self-hosted CI workflows. Review screenshot gallery and remove sensitive data before public distribution.

Live database and full browser acceptance remain deployment-specific. See [Testing](TESTING.md) and [Deployment](DEPLOYMENT.md) for the authoritative environment and operational procedures.
