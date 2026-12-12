#!/usr/bin/env bash
# FinOps local access. Run after local-deploy.sh. Ctrl+C closes all tunnels.
set -euo pipefail
for tool in kubectl curl; do
    command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done
ctx=$(kubectl config current-context)
case "$ctx" in
    minikube|kind-?*) ;;
    *) echo "Expected minikube or kind-* context, got $ctx" >&2; exit 1 ;;
esac
k=(kubectl --context "$ctx" -n finops-enterprise)
tmp=$(mktemp -d)
pids=()
cleanup() {
    trap - EXIT INT TERM HUP
    for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
    wait || true
    rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
fail() { echo "$*" >&2; cat "$tmp"/*.log >&2 2>/dev/null || true; exit 1; }
check_children() {
    for pid in "${pids[@]}"; do
        kill -0 "$pid" 2>/dev/null || fail "A tunnel or proxy stopped. Check ports and pod status, then restart."
    done
}
forward() {
    local service=$1 mapping=$2 log="$tmp/$1.log"
    "${k[@]}" port-forward --address 127.0.0.1 "svc/$service" "$mapping" >"$log" 2>&1 &
    pids+=("$!")
    for ((i=0;i<150;i++)); do
        check_children
        if grep -q '^Forwarding from 127.0.0.1:' "$log"; then
            bound=$(sed -n 's/^Forwarding from 127\.0\.0\.1:\([0-9]*\) .*/\1/p' "$log" | head -n1)
            [[ $bound =~ ^[0-9]+$ ]] || fail "Cannot determine port for $service"
            return
        fi
        sleep 0.2
    done
    fail "Timed out waiting for $service"
}
echo "Connecting to $ctx / finops-enterprise"
gateway=$("${k[@]}" get service nginx-gateway --ignore-not-found -o name)
if [[ -n $gateway ]]; then
    forward nginx-gateway 3128:80
else
    command -v node >/dev/null || fail "Install Node.js for the local proxy or deploy nginx-gateway."
    echo "Using local Node.js proxy for client and server."
    forward client :80
    ui=$bound
    forward server :3000
  node - "$ui" "$bound" >"$tmp/proxy.log" 2>&1 <<'JS' &
const http = require('node:http');
const [ui, api] = process.argv.slice(2).map(Number);
http.createServer((req, res) => {
  if (!/^(localhost|127\.0\.0\.1):3128$/i.test(req.headers.host || '')) {
    res.writeHead(403).end();
    return;
  }
  const headers = {...req.headers, 'x-forwarded-proto':'http',
    'x-forwarded-for':'127.0.0.1', 'x-forwarded-host':req.headers.host};
  delete headers.connection;
  const upstream = http.request({
    host:'127.0.0.1', port:/^\/api(?:[/?]|$)/.test(req.url) ? api : ui,
    path:req.url, method:req.method, headers
  }, reply => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.on('error', () => res.destroy());
    reply.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}).listen(3128, '127.0.0.1', () => console.log('ready'));
JS
    pids+=("$!")
    for ((i=0;i<50;i++)); do
        check_children
        if grep -q '^ready' "$tmp/proxy.log"; then break; fi
        sleep 0.1
    done
    grep -q '^ready' "$tmp/proxy.log" || fail "Proxy startup failed"
fi
forward keycloak 8081:8080
forward mailpit 9000:8025
for url in localhost:3128/api/v1/health localhost:3128/ localhost:8081/realms/master localhost:9000/; do
    check_children
    curl -4 --noproxy '*' -fsS --max-time 5 --retry 2 --retry-connrefused "http://$url" >/dev/null || fail "Check failed for $url"
done
echo "FinOps    http://localhost:3128"
echo "Keycloak  http://localhost:8081"
echo "Mailpit   http://localhost:9000"
echo "Press Ctrl+C to stop local access. Cluster workloads will keep running."
while true; do check_children; sleep 1; done