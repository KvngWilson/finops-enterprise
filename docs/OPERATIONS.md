# FinOps operations

[Project](../README.md) · [Setup](KUBERNETES.md) · [Security](SECURITY.md)

## Start and stop local work

Use synthetic data only. Confirm the cluster and namespace before changing workloads. For the first deployment or a rebuild, follow the [interactive setup](KUBERNETES.md#interactive-local-deployment). For an unchanged running deployment, start only `bash scripts/k8s/local-access.sh`. Ctrl+C closes browser access and leaves storage and pods intact.

On a dedicated default Minikube profile, stop forwards before `minikube -p minikube stop`. Resume with `minikube -p minikube start`, confirm the context, check workload readiness and reconnect. Deleting a cluster or namespace can destroy local data.

## Isolate a failure

```bash
kubectl config current-context
ns=finops-enterprise
kubectl -n "$ns" get deployments,statefulsets,pods,svc,pvc
kubectl -n "$ns" get endpointslices
kubectl -n "$ns" get events --sort-by=.metadata.creationTimestamp
kubectl -n "$ns" logs -l app=server --prefix --tail=60
```

Record the release SHA, UTC time, failing route, HTTP status and request ID. Remove credentials, cookies, reset links and customer details before sharing logs. Inspect a previous container with `kubectl -n "$ns" logs POD --previous` after a restart.

| Symptom                   | Check                                      | Next action                                                           |
| ------------------------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Connection refused        | Local access terminal and port conflicts   | Restart forwarding after resolving conflicts or pod replacements.     |
| Gateway healthy, UI fails | client endpoints and frontend rollout      | Inspect frontend logs and confirm Service 80 targets 8080.            |
| UI works, API returns 502 | server endpoints and readiness             | Check server logs and the MongoDB primary before restarting anything. |
| MongoDB Pending           | PVC events and default StorageClass        | Resolve provisioning. Keep existing claims.                           |
| Keycloak login loops      | Browser origin, callback URI and realm     | Use localhost consistently and check both public and internal URLs.   |
| Repeated pod restarts     | Last termination reason and resource usage | Check previous logs. Use kubectl top pods if metrics are available.   |

### Check the local database

```bash
kubectl -n finops-enterprise exec mongo-0 -- mongosh --quiet --eval 'print(db.hello().isWritablePrimary)'
```

Expect true. If false, inspect replica membership and logs. Only initialize a fresh, unconfigured local database. Avoid reinitializing an existing replica set.

## Recovery exercise

Only on a disposable local cluster with seeded accounts, pause writes and use a fresh private directory.

```bash
umask 077
drill=$(mktemp -d)
bash scripts/k8s/recovery-drill.sh "$drill/ledger.gz"
```

Record the drill database name from the output. The script compares counts. Independently reconcile account balances per currency, posted transfers, references and approval states. Retain the archive privately until the exercise is signed off. Remove only the identified drill copy and temporary files. The archive excludes PostgreSQL, external service state and Kubernetes Secrets.

## Release incidents

Pause promotion and record the affected image tags. Preserve the last working configuration and confirm schema compatibility before following [release recovery](KUBERNETES.md#release-and-recovery). For Flux, revert the tracked release commit and observe reconciliation. Avoid competing manual writes. Confirm UI, API health, login and a controlled test transaction in staging before resuming promotion.

If MFA stops working after a secret change, verify the original encryption key is available through the authorized secret manager. Avoid generating a replacement for encrypted records. Plan rotation with a tested migration, restore procedure and access review. Never include key material in incident notes.
