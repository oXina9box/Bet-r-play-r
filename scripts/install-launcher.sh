#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER="$DIR/target/betr-server"
[[ -x "$SERVER" ]] || { echo "Build the native server first: blood build betr.server.main --release -o target/betr-server" >&2; exit 1; }
[[ -f "$DIR/icon.png" ]] || { echo "Missing $DIR/icon.png" >&2; exit 1; }
config="${XDG_CONFIG_HOME:-$HOME/.config}"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
unit_dir="$config/systemd/user"
app_dir="$data/applications"
icon_dir="$app_dir/icons"
unit="$unit_dir/betrplayr.service"
desktop="$app_dir/Bet-R Play-R.desktop"
icon="$icon_dir/Bet-R Play-R.png"
for path in "$unit" "$desktop" "$icon"; do
  if [[ -e "$path" || -L "$path" ]]; then echo "Refusing to overwrite existing installation file: $path" >&2; exit 1; fi
done
mkdir -p "$unit_dir" "$icon_dir"
unit_tmp="$(mktemp "$unit_dir/.betrplayr.service.XXXXXX")"
desktop_tmp="$(mktemp "$app_dir/.Bet-R-Play-R.desktop.XXXXXX")"
icon_tmp="$(mktemp "$icon_dir/.Bet-R-Play-R.png.XXXXXX")"
cleanup() { rm -f "$unit_tmp" "$desktop_tmp" "$icon_tmp"; }
trap cleanup EXIT
cat >"$unit_tmp" <<UNIT
[Unit]
Description=Bet-R Play-R local data server

[Service]
WorkingDirectory="$DIR"
ExecStart="$SERVER" --port=47615
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIT
run="$DIR/scripts/run.sh"
icon_path="$icon"
cat >"$desktop_tmp" <<DESK
[Desktop Entry]
Version=1.0
Name=Bet-R Play-R
GenericName=Betting Assistant
Comment=Bet-R Play-R workbench for Sic Bo, Teen Patti, The Kickoff, and Baccarat
Exec="$run"
Icon=$icon_path
Terminal=false
Type=Application
Categories=Game;
StartupNotify=true
StartupWMClass=chrome-127.0.0.1__-Default
Keywords=bet;betting;sicbo;teenpatti;kickoff;baccarat;casino;
DESK
cp "$DIR/icon.png" "$icon_tmp"
chmod 0644 "$unit_tmp" "$desktop_tmp" "$icon_tmp"
mv "$unit_tmp" "$unit"
mv "$desktop_tmp" "$desktop"
mv "$icon_tmp" "$icon"
trap - EXIT
if command -v systemctl >/dev/null; then systemctl --user daemon-reload; fi
printf 'Installed launcher and user unit. Service was not started or enabled; use systemctl --user enable --now betrplayr.service when desired.\n'
