#!/usr/bin/env bash
set -euo pipefail
stage=${1:?local staging production}
[[ $stage =~ ^(local|staging|production)$ ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R k8s "$tmp/"
if [[ $stage != local ]]; then
  [[ ${RELEASE:-} =~ ^[0-9a-f]{40}$ && ${IMAGE_BASE:-} =~ ^ghcr.io/[a-z0-9._/-]+$ ]]
  for name in backend frontend external-service; do
    sed -i "s|finops/$name:local|$IMAGE_BASE/$name:$RELEASE|g" "$tmp"/k8s/base/*.yaml
  done
fi
kubectl kustomize "$tmp/k8s/overlays/$stage"
