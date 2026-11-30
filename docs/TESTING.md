# Testing and continuous integration

[Return to README](../README.md)

## Verification strategy

| Layer | Tooling | Scope |
| --- | --- | --- |
| Backend unit | Node.js test runner | Financial validation, risk scoring, password helpers, role rules |
| Backend integration | Node.js test runner + MongoDB replica set | HTTP authentication, ownership, revocation, approvals, transaction concurrency |
| Frontend component | Vitest + React Testing Library | UI behavior and presentation |
| Static/build | TypeScript + Next.js | Type safety and production compilation |
| Browser | Playwright | Authenticated workflows and screenshot capture |
| Provider acceptance | Live Keycloak and Google test accounts | Interactive OIDC callbacks and identity linking |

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

A recommended GitHub Actions pipeline should run on push, pull request and manual dispatch. Keep jobs independent where practical: backend unit/syntax checks, frontend typecheck/tests/build, and a Docker-based integration/browser job. Generate disposable CI-only secrets, validate Compose before build, wait for service readiness, require integration tests not to be skipped, and collect sanitized diagnostics. Always tear down the CI-only stack and volumes after execution.

Use `.github/workflows/ci.yml` if the workflow has been installed. Do not add a passing status badge until a real run exists. Google consent and full interactive Keycloak login still need separate validation unless deliberately covered by a provider test suite.

## Last recorded verification

The committed `TEST-RESULTS.txt` reports 21 backend tests: 18 passed, 0 failed and 3 skipped. The skipped scenarios cover the MongoDB financial, approval and security integration suites. Backend syntax checks and TypeScript transpilation were recorded, but not full frontend typecheck/build. The report does not establish successful container startup, provider callbacks, SMTP, browser tests or screenshot generation. The reviewed Compose file also contains a deployment blocker (see [Deployment](DEPLOYMENT.md#current-compose-blocker)).

This documentation update did not execute the tests. Replace historical evidence with a fresh, dated test report after running the corrected stack; preserve the distinction between skipped and passed tests.

## Portfolio evidence checklist

| Evidence | Acceptance |
| --- | --- |
| CI run | Link to a successful actual workflow run |
| Unit and integration report | All required scenarios executed; skips explained |
| Browser report | Authenticated flows and backend denial checks pass |
| Provider validation | Keycloak and Google link/sign-in tested with disposable users |
| UI gallery | Real, sanitized screenshots captured from running application |
| Restart smoke test | Existing transactions and identities retained |

See [Walkthrough](WALKTHROUGH.md) for a reproducible manual verification sequence.
