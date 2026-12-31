#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
repo="$tmp/project with spaces"
mkdir -p "$repo/scripts" "$repo/target" "$repo/tests" "$tmp/home" "$tmp/bin"
cp "$ROOT/scripts/install-launcher.sh" "$repo/scripts/"
cp "$ROOT/scripts/run.sh" "$repo/scripts/"
printf '#!/bin/sh\nexit 0\n' >"$repo/target/betr-server"
printf 'icon' >"$repo/icon.png"
chmod +x "$repo/target/betr-server"
cat >"$tmp/bin/systemctl" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$SYSTEMCTL_LOG"
[[ "$*" == '--user daemon-reload' ]]
MOCK
chmod +x "$tmp/bin/systemctl"
export HOME="$tmp/home" XDG_CONFIG_HOME="$tmp/home/.config" XDG_DATA_HOME="$tmp/home/.local/share" SYSTEMCTL_LOG="$tmp/systemctl.log" PATH="$tmp/bin:$PATH"
"$repo/scripts/install-launcher.sh"
unit="$HOME/.config/systemd/user/betrplayr.service"
desktop="$HOME/.local/share/applications/Bet-R Play-R.desktop"
[[ -f "$unit" && -f "$desktop" && -f "$HOME/.local/share/applications/icons/Bet-R Play-R.png" ]]
grep -F "WorkingDirectory=$repo" "$unit" >/dev/null
grep -F "ExecStart=\"$repo/target/betr-server\" --port=47615" "$unit" >/dev/null
grep -F "Exec=\"$repo/scripts/run.sh\"" "$desktop" >/dev/null
[[ "$(cat "$SYSTEMCTL_LOG")" == '--user daemon-reload' ]]
if "$repo/scripts/install-launcher.sh" >"$tmp/out" 2>&1; then echo 'installer overwrote an existing unit' >&2; exit 1; fi
grep -F 'Refusing to overwrite existing installation file:' "$tmp/out" >/dev/null
[[ "$(cat "$SYSTEMCTL_LOG")" == '--user daemon-reload' ]]
printf 'launcher installer checks passed\n'
