#!/usr/bin/env bash

set -euo pipefail
umask 077
ns=finops-enterprise
local_dir=k8s/overlays/local

[[ -f $local_dir/kustomization.yaml && -f scripts/k8s/init-rs.sh ]] || {
    echo "Run from the patched FinOps repository root." >&2
    exit 1
}

ctx=$(kubectl config current-context)
case "$ctx" in
    kind-?*) engine=kind; cluster=${ctx#kind-} ;;
    minikube) engine=minikube; cluster=minikube ;;
    *) echo "Refusing unsupported context $ctx" >&2; exit 1 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
kubectl --context "$ctx" config view --minify --flatten --raw > "$tmp/config"
export KUBECONFIG="$tmp/config"
[[ $(kubectl config current-context) == "$ctx" ]]
kubectl cluster-info >/dev/null
docker info >/dev/null
command -v "$engine" >/dev/null
command -v openssl >/dev/null
k() { kubectl -n "$ns" "$@"; }
echo "Target $ctx / $ns"
tag=local-$(openssl rand -hex 6)
kubectl kustomize "$local_dir" > "$tmp/base"
sed -E "s@finops/(backend|frontend|external-service):local@finops/\\1:$tag@g" "$tmp/base" > "$tmp/app"
for component in backend frontend external-service; do
    image=finops/$component:$tag
    grep -Fq "$image" "$tmp/app" || { echo "Missing image $image" >&2; exit 1; }
    docker build -t "$image" "$component"
    if [[ $engine == kind ]]; then
        kind load docker-image --name "$cluster" "$image"
    else
        minikube -p "$cluster" image load "$image"
    fi
done

kubectl apply -f k8s/base/namespace.yaml
for name in finops-db finops-app finops-id; do
    k get secret "$name" --ignore-not-found -o name >> "$tmp/secrets"
done

count=$(wc -l < "$tmp/secrets")
if (( count == 0 )) && [[ -z $(k get pvc -o name) ]]; then
    k create secret generic finops-db --from-literal='MONGODB_URI=mongodb://mongo-0.mongo:27017/?replicaSet=rs0'
    openssl rand -hex 24 | tr -d '\n' > "$tmp/POSTGRES_PASSWORD"
    k create secret generic finops-id --from-file=POSTGRES_PASSWORD="$tmp/POSTGRES_PASSWORD"
    mkdir "$tmp/appkeys"
    for key in MFA_ENCRYPTION_KEY EXTERNAL_API_KEY KEYCLOAK_CLIENT_SECRET; do
        openssl rand -hex 32 | tr -d '\n' > "$tmp/appkeys/$key"
    done
    printf 'Aa1!%s' "$(openssl rand -hex 12)" > "$tmp/appkeys/BOOTSTRAP_ADMIN_PASSWORD"
    printf smtp://mailpit:1025 > "$tmp/appkeys/SMTP_URL"
    k create secret generic finops-app --from-file="$tmp/appkeys"
    elif (( count != 3 )); then
    echo "Incomplete secrets or existing storage. Restore original credentials before retrying." >&2
    exit 1
fi

k apply -f "$local_dir/access.yaml"
k apply -f "$local_dir/mongo-pv.yaml"
k apply -f "$local_dir/db-deploy.yaml"
bash scripts/k8s/init-rs.sh
k rollout status statefulset/mongo --timeout=300s
k apply -f "$tmp/app"
for app in keycloak-db keycloak mailpit external-service server frontend; do
    k rollout status deployment/"$app" --timeout=360s
done
k exec deploy/server -- node -e '
(async () => {
  for (const url of ["http://server:3000/api/v1/health","http://client/","http://external-service:4000/api/health"]) {
    const res = await fetch(url,{signal:AbortSignal.timeout(10000)});
    if (!res.ok) throw Error(url+" "+res.status);
  }
})();'
echo "✓ Local services ready."
