# Deployment and operations

[Return to README](../README.md)

For local Kubernetes, managed cluster releases and Flux, see the [Kubernetes runbook](KUBERNETES.md). The commands below target Docker Compose.

## Local setup

Use Docker with Compose v2 and sufficient resources to run MongoDB, PostgreSQL, Keycloak and the three Node.js services. Clone the repository, copy `.env.example` to `.env`, and fill in secrets before validation.

| Variable                                   | Default / purpose                                                |
| ------------------------------------------ | ---------------------------------------------------------------- |
| `PUBLIC_ORIGIN`                            | `http://localhost:3128`; exact browser origin, no trailing slash |
| `BOOTSTRAP_ADMIN_EMAIL`                    | `admin@finops.example`                                           |
| `BOOTSTRAP_ADMIN_PASSWORD`                 | Required initial application password                            |
| `KEYCLOAK_ADMIN`                           | `admin`; separate provider administrator                         |
| `KEYCLOAK_ADMIN_PASSWORD`                  | Required provider administrator password                         |
| `KEYCLOAK_DB_PASSWORD`                     | Required provider database password                              |
| `KEYCLOAK_CLIENT_SECRET`                   | Required confidential OIDC client secret                         |
| `KEYCLOAK_PUBLIC_URL`                      | `http://localhost:8081`                                          |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional external OIDC credentials                               |
| `SMTP_URL`, `SMTP_FROM`                    | Optional mail transport and sender                               |

The Compose file sets `MONGODB_URI`, `MONGODB_DATABASE`, `KEYCLOAK_INTERNAL_URL`, `FRONTEND_ORIGIN` and API port internally. Keep independent secret values in a local ignored file; do not print rendered Compose configuration or commit real credentials.

## Startup and health

```bash
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
docker compose logs --tail=100 migrate backend keycloak
curl -fsS http://localhost:3128/api/v1/health
curl -fsS http://localhost:8081/realms/finops-enterprise/.well-known/openid-configuration
```

The migration job should exit successfully rather than remain running. MongoDB must elect a writable primary before migration; the API starts after migration succeeds. NGINX waits for the application health checks. Keycloak may require additional time before discovery is reachable.

## Data lifecycle

The `mongodb_data` and `keycloak_data` volumes are persistent. `docker compose down` retains them. Changing the Compose project name changes the default volume namespace; use the original `-p` value when retaining existing data. Never run `docker compose down -v` against data you want to keep.

Before changing data schemas or authentication configuration, take tested backups of both stores. The existing migrations are intended to avoid replaying historical transfers or recalculating balances. Verify restored data in an isolated environment before using it. Changing bootstrap credentials does not reset an already-created internal admin.

## Troubleshooting

| Symptom                        | Diagnostic action                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Invalid Compose configuration  | Run `docker compose config --quiet`; inspect duplicate keys and required environment variables                   |
| MongoDB not healthy            | Review `docker compose logs mongo`; inspect `rs.status()` with `docker compose exec mongo mongosh`               |
| Migration exits nonzero        | Inspect `docker compose logs migrate`; verify replica-set primary and fixture compatibility                      |
| UI or API unavailable          | Inspect frontend, backend and NGINX logs and health status; verify port 3128 is free                             |
| Keycloak callback fails        | Compare public issuer, client secret, redirect URI and internal discovery endpoints; see [Identity](IDENTITY.md) |
| Existing realm ignores changes | Update the client in Keycloak administration; realm import may not overwrite persisted settings                  |
| Cookie authentication fails    | Confirm exact public origin and HTTPS/Secure-cookie alignment                                                    |
| Email not received             | Confirm SMTP configuration or enable the Mailpit profile                                                         |

## Deployment boundary

This configuration is for local testing. Do not expose it to the internet or load real customer information. Keycloak runs in development mode, MongoDB uses an unauthenticated internal replica set, and the current deployment does not provide TLS, high availability, production key management or tested disaster recovery. See [Roadmap](ROADMAP.md) before planning a public environment.

## CI/CD runners

CI defaults to GitHub-hosted Ubuntu. On trusted `main`, manually dispatch CI with `runner=self-hosted` to use a Linux runner labelled `finops-ci`. Configure the `self-hosted-ci` environment and restrict runner access. Never run untrusted pull requests on persistent runners. CI uses a disposable Compose project and ports 3129/8082.

CD publishes images to GHCR after successful trusted main CI. Set `FINOPS_PUBLISH_RUNNER=self-hosted` to publish on the dedicated CI runner (default hosted). Set `ENABLE_FINOPS_DEPLOYMENT=true` to enable deployment on a separate Linux runner labelled `finops-deploy`. Configure the production environment and protect deployment secrets. Required secrets include `BOOTSTRAP_ADMIN_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `KEYCLOAK_DB_PASSWORD`, `KEYCLOAK_CLIENT_SECRET`, and `MFA_ENCRYPTION_KEY` (64 hex characters, persistent across deployments). See `.env.example` for optional provider settings. Use `compose.registry.yaml` only for registry deployment.

### Operational verification

Backend responses include a server-generated `X-Request-ID`. Structured `http.request` logs contain that identifier, method, status, completion flag and duration; they intentionally omit URLs, request bodies, cookies and authorization headers. Successful health probes are omitted. Shutdown drains HTTP connections and closes MongoDB, with a ten-second deadline. Allow a longer container stop grace period if deployments need to drain longer-running work.

For backups, use a replica-set-consistent backup procedure appropriate to the deployed MongoDB version (for example, a full replica-set dump with oplog capture). Encrypt and restrict the backup and separately protect the persistent MFA encryption key and identity-provider secrets. Restore into an isolated environment, check document counts and indexes, run the integration suite and verify sampled financial balances and MFA recovery before accepting the backup. Do not restore over a live database for a verification exercise. These are operator procedures, not automated backup certification.

For Kubernetes failure isolation and recovery, see [Operations](OPERATIONS.md).
