#!/usr/bin/env bash
# Build the Blood web UI + server, then run each Playwright spec file against its
# own fresh temp data dir + server instance so persisted data cannot leak between
# specs. Finishes with the Node-level web tests.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export PATH="$HOME/.blood/bin:$PATH"

bash scripts/build-web.sh
mkdir -p target
blood build betr.server.main --release -o target/betr-server
node tests/web/local-cutover.test.mjs

if [ ! -d tests/web/node_modules/@playwright/test ]; then
  echo "Run npm ci --prefix tests/web first" >&2
  exit 1
fi

PORT_BASE="${BETR_PORT:-47699}"
run_spec() {
  local spec="$1" port="$2"
  local tmp data results pid ready rc
  tmp="$(mktemp -d /tmp/betr-web-XXXXXX)"
  data="$tmp/data"; results="$tmp/live results"
  mkdir -p "$data" "$results"
  ./target/betr-server --port="$port" --data-dir="$data" --results-dir="$results" &
  pid=$!
  ready=0
  for _ in $(seq 1 50); do
    if curl -fsS "http://127.0.0.1:$port/ping" >/dev/null 2>&1; then ready=1; break; fi
    sleep 0.2
  done
  if [ "$ready" != 1 ]; then
    echo "server failed to start on port $port" >&2
    kill "$pid" 2>/dev/null || true; rm -rf "$tmp"; return 1
  fi
  rc=0
  (cd tests/web && BETR_URL="http://127.0.0.1:$port" npx --no-install playwright test "$spec") || rc=$?
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -rf "$tmp"
  return "$rc"
}

i=0
for spec in state.spec.js settings.spec.js recorder.spec.js server.spec.js; do
  run_spec "$spec" "$((PORT_BASE + i))"
  i=$((i + 1))
done

node --test tests/web/bridge.spec.js tests/web/capture-ocr-bridge.spec.js tests/web/ocr-offline.test.js tests/web/host-abi.test.js
echo 'web tests passed'
