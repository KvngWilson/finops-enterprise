#!/usr/bin/env bash
set -euo pipefail
stage=${1:?staging or production}
[[ $stage == staging || $stage == production ]]
[[ $(kubectl config current-context) == "${EXPECTED_CONTEXT:?}" ]]
file=$(mktemp)
trap 'rm -f "$file"' EXIT
bash scripts/k8s/render.sh "$stage" > "$file"
if grep -Eq 'example[.]invalid|:local|:latest' "$file"; then echo "Replace placeholders first"; exit 1; fi
k() { kubectl -n finops-enterprise "$@"; }
for s in finops-app finops-db finops-tls; do k get secret "$s" -o name; done
kubectl apply --dry-run=server -f "$file" >/dev/null
kubectl apply -f "$file"
for d in server frontend; do k rollout status deployment/"$d" --timeout=300s; done
host=$(k get ingress finops-enterprise-ingress -o jsonpath='{.spec.rules[0].host}')
for path in / /api/v1/health; do curl -fsS --max-time 15 --retry 4 "https://$host$path" >/dev/null; done
