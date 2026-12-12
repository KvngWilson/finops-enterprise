# Testing and continuous integration

[Return to README](../README.md)

For disposable Kind tests and local gateway checks, see the [Kubernetes runbook](KUBERNETES.md). The Kind smoke script checks services directly. Run the gateway checks separately to verify browser routing.

## Verification strategy

| Layer               | Tooling                                   | Scope                                                                          |
| ------------------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
| Backend unit        | Node.js test runner                       | Financial validation, risk scoring, password helpers, role rules               |
| Backend integration | Node.js test runner + MongoDB replica set | HTTP authentication, ownership, revocation, approvals, transaction concurrency |
| Frontend component  | Vitest + React Testing Library            | UI behavior and presentation                                                   |
| Static/build        | TypeScript + Next.js                      | Type safety and production compilation                                         |
| Browser             | Playwright                                | Authenticated workflows and screenshot capture                                 |
| Provider acceptance | Live Keycloak and Google test accounts    | Interactive OIDC callbacks and identity linking                                |

## Backend

From `backend/`, install dependencies (`npm ci` if a committed lockfile exists, otherwise `npm install`) and execute `npm test`. The default suite intentionally skips database-dependent scenarios unless integration mode is enabled.

From the repository root with a healthy stack:

```bash
docker compose exec -T -e RUN_INTEGRATION=1 backend npm test
```

Confirm the summary contains zero unexpected skips. Use a disposable test deployment, never real financial data. Database integration suites rely on replica-set transaction support.

## Frontend

```bash
cd frontend
# Use npm ci instead when package-lock.json is present.
npm install
npm run typecheck
npm test
npm run build
npx playwright install chromium
```

Playwright targets `http://localhost:3128`. With the Docker stack running, provide the same bootstrap email and password through the host test environment, then run:

```bash
npm run test:e2e
npm run screenshots
```

Use test credentials and do not print them in CI output. Screenshot capture writes PNGs to `frontend/screenshots/`. Inspect captures before publishing; remove any sensitive credential or recovery information.

## Continuous integration

The workflow `.github/workflows/finops-ci.yml` runs frontend validation, Docker build, backend integration and browser regression. It supports trusted manual self-hosted runs and optional screenshot capture. See [Deployment](DEPLOYMENT.md) for runner selection. No successful live provider or CI execution is implied by local tests.

Authentication and JWT refresh use separate per-IP 15-request/60-second budgets. Login, MFA and credential recovery still share the credential budget. A fresh anonymous page can attempt token refresh while restoring authentication; those requests no longer consume the login allowance. The rate-limit regression test verifies that both budgets still reject excess requests. Run the complete browser suite against a disposable stack; do not disable throttling in CI or retry failed credential requests blindly. If a 429 persists, inspect its error code and Retry-After header.

## Portfolio evidence checklist

| Evidence                    | Acceptance                                                    |
| --------------------------- | ------------------------------------------------------------- |
| CI run                      | Link to a successful actual workflow run                      |
| Unit and integration report | All required scenarios executed; skips explained              |
| Browser report              | Authenticated flows and backend denial checks pass            |
| Provider validation         | Keycloak and Google link/sign-in tested with disposable users |
| UI gallery                  | Real, sanitized screenshots captured from running application |
| Restart smoke test          | Existing transactions and identities retained                 |

See [Walkthrough](WALKTHROUGH.md) for a reproducible manual verification sequence.

### Operational checks

The manual CI dispatch accepts `dependency_audit` to run npm registry advisory checks against backend production and frontend dependency lockfiles; high or critical findings fail the opted-in run. This requires registry connectivity and does not replace image scanning. The normal hosted/self-hosted selection and trusted-branch restrictions remain unchanged.

The MongoDB query-pagination integration test runs with `RUN_INTEGRATION=1`. It checks joined workflow filtering and pagination using a disposable database. Request-context and shutdown tests run without MongoDB.

### Workspace visual checks

The optional `npm run test:visual` suite is isolated from authenticated E2E testing. Generate and inspect candidate baselines before enabling it as a required check. See [UI workspaces and visual acceptance](UI_WORKSPACES.md) for baseline and local gallery instructions.

## Extension acceptance

1. Rebuild backend and frontend; retain data and the persistent MFA key.
2. Run `docker compose exec -T -e RUN_INTEGRATION=1 backend node --test test/extensions.integration.test.js` against the development replica set. This test creates and drops only a random isolated database, never the deployment database.
3. Run `docker compose exec -T -e RUN_INTEGRATION=1 backend npm test` and the normal frontend component, production build and full Playwright suites.
4. Run `npm run test:visual -- --update-snapshots` from `frontend/` to generate candidate reference screenshots at desktop/mobile viewports. Review the new risk analytics, approval policy/SLA and financial cash-flow captures alongside the existing operations screens. No visual snapshot is preapproved; commit only inspected baselines. Run `npm run test:visual` again for regression verification.
5. Run existing hosted and trusted self-hosted CI workflows. Review screenshot gallery and remove sensitive data before public distribution.

## Kubernetes acceptance record

Run the [disposable Kind test](KUBERNETES.md#disposable-validation) on an isolated runner. Save the workflow URL and commit. Repeat the following checks on a dedicated persistent Minikube profile with synthetic records.

1. Record the current context and check that application workloads are ready and claims bound.
2. Start local access. Verify the gateway health response, API JSON and UI HTML independently. A successful HTML response on the health route indicates incorrect routing.
3. Sign in through the browser, follow a provider callback and verify that sign-out ends access. Check the reset mail viewer without retaining links.
4. Using two funded synthetic accounts, record initial balances. Submit one permitted transfer and retry with the same idempotency key. Verify exactly one posting, correct balances and the expected approval history.
5. Restart the local cluster, reconnect and confirm the records and MFA enrollment persist. Record failures with redacted request IDs.

Use the [operations guide](OPERATIONS.md) for diagnosis. Mark blocked cases explicitly when a provider or test fixture is unavailable.
