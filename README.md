# FinOps Enterprise

**Financial operations, risk governance, and identity management in one platform.**

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs) ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white) ![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

FinOps Enterprise is a full-stack reference implementation of a financial operations platform for a fictional banking environment. It brings client and account administration, internal transfers, risk assessment, staged approvals, and security administration into a unified application.

The project explores three engineering priorities: **financial consistency**, **separation of duties**, and **identity-aware access control**. It is intended for technical evaluation and demonstration with synthetic data, not live banking operations.

[Features](#features) · [Architecture](#architecture) · [Quick start](#quick-start) · [Documentation](#documentation) · [Verification](#verification)

## Features

| Domain                  | Capabilities                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Financial operations    | Client directory, account creation, transfer initiation and processing, transaction history and operational dashboards    |
| Transaction integrity   | Integer minor-unit amounts, atomic debit/credit, idempotent initiation, concurrency-safe processing and terminal outcomes |
| Risk governance         | Deterministic scoring, versioned risk policies, assessment evidence and assigned investigation cases                      |
| Approval management     | Risk-dependent review stages, escalation, distinct reviewers and decision history                                         |
| Authentication          | Server-side sessions, RS256 JWTs with refresh rotation, Keycloak and Google OpenID Connect                                |
| Authorization           | Eight predefined roles, custom permissions, customer resource ownership and backend enforcement                           |
| Identity administration | User invitations, account status, password resets, provider linking, session revocation and login history                 |
| Security auditing       | Searchable authentication and authorization events; append-only application API                                           |

## Architecture

```mermaid
flowchart LR
    Browser[Browser] -->|HTTP :3128| NGINX[NGINX]
    NGINX -->|UI| UI[Next.js / React]
    NGINX -->|/api/*| API[Express API]
    API --> Security[Identity and authorization]
    API --> Finance[Transfers, risk and approvals]
    Security --> DB[(MongoDB replica set)]
    Finance --> DB
    Migration[Migration job] --> DB
    Browser <-->|OIDC redirects| KC[Keycloak :8081]
    Security <-->|Token exchange| KC
    KC --> PG[(PostgreSQL)]
    Browser <-->|OIDC redirects| Google[Google]
    Security <-->|Token exchange| Google
```

The browser uses a common origin for application and API traffic. MongoDB is the runtime store for financial and application identity data; PostgreSQL is dedicated to Keycloak. A single-node replica set enables MongoDB transactions for development, not high availability.

### Financial workflow

A customer initiates an authorized transfer. The service captures a risk assessment, creates a review workflow when necessary, and leaves the transfer pending until it is eligible for processing. An authorized Manager executes the transfer; business validation determines whether it completes or is rejected. Approval alone does not move funds.

| Risk score | Level    | Review sequence                       |
| ---------- | -------- | ------------------------------------- |
| 0–24       | Low      | None                                  |
| 25–49      | Medium   | Operations Reviewer                   |
| 50–74      | High     | Operations Reviewer → Senior Reviewer |
| 75–100     | Critical | Senior Reviewer → Compliance Reviewer |

## Technology stack

| Layer                      | Technology                                                        |
| -------------------------- | ----------------------------------------------------------------- |
| Web application            | Next.js 16, React 19, TypeScript 5.9                              |
| API                        | Node.js 22, Express 5, ES modules                                 |
| Application persistence    | MongoDB 7, official Node.js driver                                |
| Identity                   | Express sessions, connect-mongo, JOSE, Keycloak 26.4, Google OIDC |
| Identity provider database | PostgreSQL 16                                                     |
| Networking and deployment  | NGINX, Docker Compose                                             |
| Verification               | Node.js test runner, Vitest, React Testing Library, Playwright    |

## Quick start

### Prerequisites

- Git and Docker Engine or Docker Desktop with Compose v2.
- Node.js 22 and npm for local frontend and backend tooling.
- Google OAuth credentials only if testing Google sign-in.

```bash
git clone https://github.com/KvngWilson/finops-enterprise.git
cd finops-enterprise
cp .env.example .env
```

Set the four required secrets in `.env`: `BOOTSTRAP_ADMIN_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `KEYCLOAK_DB_PASSWORD` and `KEYCLOAK_CLIENT_SECRET`. Generate independent values; for example, run `openssl rand -hex 32` separately for each one. Never commit `.env`.

```bash
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
```

**Current deployment note:** if the Compose validator reports duplicate service keys or an invalid Keycloak dependency, see the correction in [Deployment](docs/DEPLOYMENT.md#current-compose-blocker) before starting the stack.

| Endpoint                             | Address                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------- |
| Application                          | [http://localhost:3128](http://localhost:3128)                             |
| API health                           | [http://localhost:3128/api/v1/health](http://localhost:3128/api/v1/health) |
| Keycloak administration              | [http://localhost:8081/admin/](http://localhost:8081/admin/)               |
| Local mail viewer (optional profile) | [http://localhost:8025](http://localhost:8025)                             |

Sign in with the configured bootstrap administrator, create role-specific test users and associate customer users with existing client records. Use [Identity setup](docs/IDENTITY.md) for Keycloak, Google and email configuration, then follow the [product walkthrough](docs/WALKTHROUGH.md).

Stop the stack without deleting persisted data:

```bash
docker compose down
```

## Repository structure

```text
finops-enterprise/
├── backend/          # Express API, domain logic, security, data and tests
├── frontend/         # Next.js application, component and browser tests
├── docs/             # Architecture and operational guides
├── keycloak/         # Realm and client configuration
├── nginx/            # Reverse proxy configuration
├── postman/          # API request collection
├── scripts/          # Data import utilities
├── .env.example      # Environment template
└── compose.yaml      # Local service orchestration
```

## Documentation

| Guide                                      | Focus                                                                |
| ------------------------------------------ | -------------------------------------------------------------------- |
| [Architecture](docs/ARCHITECTURE.md)       | Components, persistence, transaction semantics and design trade-offs |
| [Deployment](docs/DEPLOYMENT.md)           | Environment configuration, lifecycle, health and troubleshooting     |
| [Identity setup](docs/IDENTITY.md)         | Local users, Keycloak, Google, linking and mail delivery             |
| [Security model](docs/SECURITY.md)         | Authentication, RBAC, resource scope, auditing and limitations       |
| [API reference](docs/API.md)               | Financial, risk, identity and administration endpoints               |
| [Testing and CI](docs/TESTING.md)          | Unit, integration, browser tests and verification status             |
| [Product walkthrough](docs/WALKTHROUGH.md) | Reproducible workflows for a technical demonstration                 |
| [Roadmap](docs/ROADMAP.md)                 | Prioritized reliability and production-hardening work                |
| [Contributing](CONTRIBUTING.md)            | Development and review conventions                                   |
| [Security reporting](SECURITY.md)          | Responsible disclosure and safe handling of data                     |

## Verification

With Docker running, execute the backend suites, including the replica-set integration tests:

```bash
docker compose exec -T -e RUN_INTEGRATION=1 backend npm test
```

From `frontend/`, install dependencies (`npm ci` if a lockfile exists, otherwise `npm install`) and run:

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Browser tests require the running application and the bootstrap administrator credentials in the host test environment. The [testing guide](docs/TESTING.md) explains evidence collection and the difference between implemented functionality and verified behavior.

The existing committed report records 18 passing backend tests and three skipped integration tests. A fresh full-stack run is still needed; no live provider-login or deployment success is claimed here.

## Operational scope

This is a local-development reference implementation. It is not a regulated banking product, a payment processor, a production-certified security system or a multi-tenant SaaS platform. It uses synthetic data and does not connect to real payment rails. Production deployment would require substantial infrastructure and security controls; see the [roadmap](docs/ROADMAP.md).

## Maintainer

[KvngWilson](https://github.com/KvngWilson)

No software license has been declared in the reviewed repository. Do not assume that public availability grants redistribution rights.

## Assignment 5 — Financial service integration and reporting

Release 5 extends the existing portal with a Dockerized simulated financial service, risk-gated idempotent dispatch, Integration Management, six permission-scoped MongoDB reports, CSV/PDF downloads, dashboard analytics and a GHCR/self-hosted deployment workflow. Read [Assignment 5 technical, integration, user and deployment guide](docs/ASSIGNMENT5.md) and [API reference](docs/API.md). Existing startup command and frontend port remain `docker compose up --build -d` and `http://localhost:3128`.

Run portable Assignment 5 tests with `node --test backend/test/assignment5-unit.test.js external-service/server.test.js`. Full regression and screenshot instructions are in the guide; full-stack verification is pending a real deployment.

### UI remediation

See [UI remediation guide](docs/UI_REMEDIATION.md) for updated design, routes, constraints and verification.
