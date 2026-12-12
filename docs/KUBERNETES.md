# FinOps Kubernetes runbook

[Return to README](../README.md)

Run commands from the repository root using Bash on Linux. For Docker Compose, see [Deployment](DEPLOYMENT.md).

```mermaid
flowchart TD
DEV[Local development] --> LD[local-deploy.sh]
CI[Continuous integration] --> KS[kind-smoke.sh]
CD[Release pipeline] --> RL[release.sh]
INS[Configuration inspection] --> RD[render.sh]

    LD --> RS[init-rs.sh]
    KS --> RS
    KS --> DR[recovery-drill.sh]
    RL --> RD

    LD --> LC[Persistent local cluster]
    KS --> TC[Disposable Kind cluster]
    RD --> YAML[Rendered manifests]
    RL --> PC[Staging or production]

```

## Disposable validation

Install Docker, Kind, kubectl, OpenSSL and Bash. Run `bash scripts/k8s/kind-smoke.sh` on a disposable runner. It changes the current kube context, creates a fresh cluster, builds three local images, generates temporary secrets, starts the single-member database, seeds demonstration records and checks services. It deletes that cluster on exit. Save the old context name first. The stock Kind network may ignore NetworkPolicies. Repeat policy tests on an enforcing CNI before promotion.

## Interactive local deployment

Use a dedicated Minikube or Kind cluster with a default StorageClass. Install Docker, Bash, kubectl, OpenSSL, curl, Python 3 with PyYAML and the matching cluster CLI. The commands assume the K8S-24 deployment script and local-access.sh are installed in scripts/k8s. Run from the repository root.

```bash
kubectl config current-context
bash scripts/k8s/local-deploy.sh
kubectl -n finops-enterprise rollout status deployment/nginx-gateway --timeout=180s
bash scripts/k8s/local-access.sh
```

Keep access running. In another terminal verify the proxy, database-backed API and UI separately.

```bash
curl -fsS http://localhost:3128/gateway-health
curl -fsS http://localhost:3128/api/v1/health
curl -fsS -o /dev/null http://localhost:3128/
```

Open http://localhost:3128 for FinOps, http://localhost:8081 for Keycloak and http://localhost:9000 for Mailpit. Use localhost consistently for identity callbacks. Ctrl+C closes the forwards and leaves workloads running. Stop Compose first to free these ports. If an old Node proxy is running, restart local-access.sh to pick up the gateway.

The local overlay routes /api and its subpaths to server:3000 and everything else except /gateway-health to client:80. The gateway probe only checks NGINX. After editing its ConfigMap, reapply the local deployment and run kubectl -n finops-enterprise rollout restart deployment/nginx-gateway. Wait for rollout and reconnect the forwards. For an existing K8S-24 cluster, applying just gateway.yaml avoids changing dynamically tagged application images.

The persistent deployment skips sample seeding. Keep original secrets with their data volumes. The realm copy must match the repository JSON. Local MongoDB has no authentication and Keycloak uses development mode. Never expose these services publicly.

## Managed environments

Use separate clusters for staging and production since both use finops-enterprise. Precreate that namespace. Provision an authenticated MongoDB replica set with backups and database finops, a compatible external integration, SMTP and Keycloak with persistent PostgreSQL. Import the repository realm with the public origin and client secret. Test OIDC redirects, MFA, reset mail and the external API. Do not run the sample ledger seed on real data. Validate schema and indexes against a restored staging copy before deploying. The backend still performs startup initialization.

Replace example.invalid in the selected overlay, set the intended administrator email and SMTP sender, and review the identity and integration URLs. Configure DNS, a default IngressClass, controller HTTPS redirect, a matching finops-tls Secret, resource metrics and a policy-aware CNI. Update edge/access.yaml for the controller and monitoring namespaces. The monitoring namespace can reach the API port. No application Kubernetes API permissions are granted. For private GHCR images attach an image pull secret to finops-runtime in the base before deploying.

Provision finops-db with MONGODB_URI and finops-app with MFA_ENCRYPTION_KEY (64 hex digits), BOOTSTRAP_ADMIN_PASSWORD, EXTERNAL_API_KEY, KEYCLOAK_CLIENT_SECRET and SMTP_URL using your secret manager. Back up the MFA key securely. Restart pods after secret changes. Configure the existing integration record separately if it already exists.

## Release and recovery

Publish SHA-tagged backend and frontend images first. Protect GitHub environments, restrict release refs and set KUBE_CONFIG_B64 and KUBE_CONTEXT for each. Use a scoped deployment identity and a runner that can reach the cluster. Run the manual workflow on the published commit. For a local preview set IMAGE_BASE to the lowercase GHCR repository and RELEASE to the 40-character commit SHA, then run bash scripts/k8s/render.sh staging. Review kubectl diff before release.

Check rollout, HTTPS, login, a reversible test transfer, duplicate submission handling and approval history in staging. Scrape /metrics on server port 3000 inside the cluster. Alert on increases in finops_errors_total and unavailable replicas. Verify HPA behavior under load.

On failure pause promotion, inspect kubectl events and logs, then rerun the workflow at the last known good tag with its original configuration after checking database compatibility. Reapplying does not prune removed resources. Never roll back data automatically. Use managed point-in-time recovery into an isolated database, reconcile account totals, transaction references and approvals before switching. The local drill checks collection counts only. Remove drill databases and protect dump files after review.

## Optional Flux

Choose a single release owner. For Flux, commit reviewed rendered staging YAML to releases/staging/resources.yaml in a separate configuration repository. Supply a Flux GitRepository named finops-releases and restricted finops-reconciler identity in flux-system. Apply k8s/gitops/staging.yaml and resume only after reviewing the rendered diff and confirming secrets. Revert the release commit to roll back. Pruning is disabled.

## Script reference

Run scripts from the checkout root. Check the current context before every operation that changes state. Use separate clusters for local and managed environments.

| Script in `scripts/k8s/` | When to use it | Effects |
| --- | --- | --- |
| `render.sh local` | Inspect the overlay | Prints manifests. Local deployment assigns unique tags later. |
| `local-deploy.sh` | Build and deploy on Minikube or Kind | Loads images, initializes storage and credentials, and waits for workloads. Requires Python 3 with PyYAML for image mapping. |
| `init-rs.sh` | Called during local startup | Runs in mongo-0, initializes rs0 if needed and waits for a primary. |
| `local-access.sh` | Open browser access | Holds loopback forwards until interrupted. Requires curl and Node.js for fallback proxying. |
| `kind-smoke.sh` | Exercise a fresh cluster | Seeds synthetic data, calls the recovery drill and deletes its temporary cluster. Restore your previous context afterward. |
| `recovery-drill.sh ARCHIVE` | Test disposable data recovery | Writes a new archive and a separate drill database. Requires populated accounts. |
| `release.sh staging` or `release.sh production` | Release existing images | Checks context and required Secrets, validates, applies and tests HTTPS. Rollback is manual. |

### Troubleshooting startup

```bash
bash scripts/k8s/render.sh local | grep 'image:'
CHECK_IMAGES_ONLY=1 bash scripts/k8s/local-deploy.sh
kubectl -n finops-enterprise get pods,pvc
kubectl -n finops-enterprise get events --sort-by=.metadata.creationTimestamp
```

The image check requires a running Docker daemon and reachable cluster. A missing Deployment usually indicates a different overlay or resource name. Match the server, frontend and external-service Deployments to the image mapping before rebuilding. If the check succeeds but a pod cannot pull an image, compare its exact tag with the images loaded into the selected cluster. Applying an unmodified local overlay after deployment can overwrite the generated tags.

If port 3128 is occupied, stop the earlier access script or Compose gateway. Keep the configured origin stable to avoid callback failures. For login problems check Keycloak on port 8081 and the realm redirect URI. Inspect Mailpit on 9000 for reset links. SMTP uses port 1025 inside the cluster.

See [Operations](OPERATIONS.md) for restart, incident triage and recovery exercises.
