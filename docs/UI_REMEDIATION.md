# UI remediation (UI-01–UI-12)

Baseline: finops-enterprise(2).zip (current Assignment 5 working tree). The local Playwright fixes and report filter identifiers are retained. Backend MFA is absent from this baseline despite frontend MFA UI; this UI-only series does not repair or claim working 2FA.

## Features and routes

The existing authenticated portal is reused through a Next.js catch-all route. Core list/create/detail/edit routes, risk and approval workspaces, user/RBAC entry points, and integration/report routes are addressable. Navigation is still implemented in the portal using state and browser history, rather than separate feature route modules. Server RBAC remains authoritative.

- `/clients`, `/clients/new`, `/clients/:id`, `/clients/:id/edit`
- `/accounts`, `/accounts/new`, `/accounts/:id`
- `/transactions`, `/transactions/new`, `/transactions/:id`
- `/risk/assessments`, `/risk/assessments/:id`, `/risk/policies`, `/risk/policies/:id`
- `/approvals/queue`, `/approvals/queue/:id`, `/users`, `/rbac`, `/settings/security`
- `/integrations/overview`, `/integrations/configuration`, `/integrations/history`, `/integrations/detail/:id`, `/reports/:type`

## Intentional constraints and remaining work

- Only customers have transfer creation permission in the baseline. Staff may review/process where granted; this series does not grant new business permissions.
- Customer accounts are scoped by server authorization. Destination account ID entry remains available for transfers to recipients outside the customer's visible list. Account/client suggestions show up to 100 authorized records; use the ID for others.
- Risk bands and eight mandatory rule types cannot be added/deleted or changed to arbitrary types. Draft scoring/threshold parameters can be edited subject to existing server validation. Approval policy routing is read-only (the backend fixes mandatory stages and reviewer roles). No approval-policy write endpoint is introduced.
- Risk and approval dashboards use real records; the risk trend is daily assessment count, and approval processing time uses existing approved-workflow metric. No SLA compliance figure is fabricated.
- Core screens have a shared shell, structured details and responsive forms; they are not pixel-identical to the supplied mockups. Some features remain grouped in workspaces; dedicated routes for all tabs, a full policy wizard, arbitrary policy CRUD, exact mockup charts, per-field server error mapping and complete visual regression baselines remain future work.
- Existing backend authentication, frontend MFA UI, integration and reporting logic are preserved. No new package dependencies. Visual and accessibility conformity require browser verification.

## Verification commands

```sh
docker compose up --build -d
docker compose exec -T -e RUN_INTEGRATION=1 backend npm test
cd frontend
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e -- --grep 'UI remediation' --workers=1
npm run test:e2e -- --grep 'Assignment 5' --workers=1
```

Use current credentials from a disposable test deployment, not a production identity. The current Playwright configuration loads the root .env file. Assignment 5 and UI remediation tests also accept `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`, with bootstrap credentials as fallbacks. This avoids changing bootstrap configuration when an existing test administrator changes passwords. If MFA is enrolled, use a test fixture that completes MFA; the screenshot suite does not bypass it. Keep screenshots and traces out of public repositories when they contain financial records. Browser screenshots are generated under `frontend/screenshots/`; compare them manually to the supplied mockups before submission. The new smoke test covers representative screens only, not every lifecycle state.
