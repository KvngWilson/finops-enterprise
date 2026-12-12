#!/usr/bin/env bash
set -euo pipefail
name=finops-$RANDOM
kind create cluster --name "$name" --wait 120s
trap 'kind delete cluster --name "$name"' EXIT
[[ $(kubectl config current-context) == kind-"$name" ]]
for c in backend frontend external-service; do
    docker build -t "finops/$c:local" "$c"
    kind load docker-image --name "$name" "finops/$c:local"
done
ns=finops-enterprise
k() { kubectl -n "$ns" "$@"; }
kubectl create namespace "$ns"
k create secret generic finops-db --from-literal='MONGODB_URI=mongodb://mongo-0.mongo:27017/?replicaSet=rs0'
k create secret generic finops-id --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 20)"
k create secret generic finops-app --from-literal=MFA_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
--from-literal=BOOTSTRAP_ADMIN_PASSWORD="Aa1!$(openssl rand -hex 12)" \
--from-literal=EXTERNAL_API_KEY="$(openssl rand -hex 32)" \
--from-literal=KEYCLOAK_CLIENT_SECRET="$(openssl rand -hex 32)" \
--from-literal=SMTP_URL=smtp://mailpit:1025
for f in mongo-pv db-deploy; do k apply -f "k8s/overlays/local/$f.yaml"; done
bash scripts/k8s/init-rs.sh
k create -f k8s/jobs/seed.yaml
k wait --for=condition=complete job/ledger-seed --timeout=310s
kubectl apply -k k8s/overlays/local
for d in server frontend external-service keycloak; do k rollout status deployment/"$d" --timeout=360s; done
k exec deploy/server -- node -e '
(async()=>{for(const u of ["http://server:3000/api/v1/health","http://client/","http://external-service:4000/api/health","http://keycloak:8080/realms/master"]){
const r=await fetch(u); if(!r.ok) throw Error(u+" "+r.status)}})()'
bash scripts/k8s/recovery-drill.sh "$(mktemp -d)/ledger.gz"
