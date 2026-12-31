#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"
export PATH="$HOME/.blood/bin:$PATH"

if [[ ! -s web/surface.wasm || -n "$(find apps/web libs/core -type f -newer web/surface.wasm -print -quit)" || workspace.blood -nt web/surface.wasm || package.lock -nt web/surface.wasm ]]; then
  bash scripts/build-web.sh
fi

compatible() {
  [[ "$(curl -fsS --max-time 1 "http://127.0.0.1:$1/ping" 2>/dev/null)" == 'Bet-R Play-R' ]] &&
    [[ -s web/boot.js ]] && curl -fsS --max-time 1 "http://127.0.0.1:$1/boot.js" 2>/dev/null | cmp -s web/boot.js -
}
listening() { (echo >"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

port=47615
if ! compatible "$port" && listening "$port"; then port=47616; fi
if ! compatible "$port"; then
  if listening "$port"; then echo "Port $port is occupied by an incompatible server." >&2; exit 1; fi
  server=target/betr-server
  if [[ ! -x "$server" ]] || [[ -n "$(find apps/server libs/core libs/workbook -type f -newer "$server" -print -quit)" ]] || [[ workspace.blood -nt "$server" || package.lock -nt "$server" ]]; then
    mkdir -p target
    blood build betr.server.main --release -o "$server"
  fi
  mkdir -p data
  setsid nohup "$DIR/$server" --port="$port" >data/server.log 2>&1 </dev/null &
  for ((i=0; i<50; i++)); do
    compatible "$port" && break
    sleep 0.1
  done
  if ! compatible "$port"; then echo "Unable to start Bet-R Play-R on port $port; see $DIR/data/server.log." >&2; exit 1; fi
fi
url="http://127.0.0.1:$port/"
if command -v chromium >/dev/null; then
  exec chromium --app="$url" --window-size=1400,1000 --ozone-platform-hint=auto --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion "$@"
fi
exec xdg-open "$url"
