# Bet-R Play-R

Live betting workbench for Sic Bo, Teen Patti, The Kickoff, and Baccarat.

Blood Wasm UI (`ui.web`) with a thin browser bridge, backed by a Blood native HTTP
server for persistence, backups, live-results sync and workbook generation.

## Prerequisites

- Blood `0.0.24` at `$HOME/.blood/bin` (or on `PATH`), Clang 16+ (`$BLOOD_CC`).
- `wasm-ld` for the Wasm UI build.
- Chromium (or another Chromium-based browser) for the app window and Playwright tests.
- LibreOffice (`libreoffice`) for ODS conversion and Calc workbook reconciliation.
- Node 22+ only for Playwright test tooling (`tests/web`) and browser bridge checks.

## First run

```sh
bash scripts/build-web.sh
bash scripts/run.sh
```

`scripts/run.sh` builds `target/betr-server` when missing or older than sources, starts
it detached on `127.0.0.1:47615` (falling back to `47616` if occupied), reuses a compatible
running server, and opens a Chromium app window (or `xdg-open`).

Expected output:

```sh
curl -fsS http://127.0.0.1:47615/ping
# Bet-R Play-R
curl -fsSI http://127.0.0.1:47615/ | grep -i content-security-policy
curl -fsS http://127.0.0.1:47615/data
# null (before first save) or the validated data JSON
```

See the [operator manual](docs/operator-manual.md) for launch, verification, recovery and
upgrade steps, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for components and data
flow.

## Recovery

Runtime data lives in `data/betrplayr.json`. Pre-save backups are written to
`data/backups/pre-save-<ts>-<seq>.json` and daily backups to `data/backups/<YYYY-MM-DD>.json`.
Pre-import snapshots are written to `data/backups/pre-import-<ts>-<seq>.json`.
To recover, stop the server and copy a backup over `data/betrplayr.json`, then restart.
Live-results backups live alongside `live results/` outputs.

## Upgrade

```sh
git fetch && git switch dev && git pull --ff-only
blood pkg update && blood pkg lock
bash scripts/build-web.sh
bash scripts/gates.sh
```

`blood update` upgrades the Blood toolchain; pin the matching `toolchain` in
`workspace.blood` and re-run the ABI smoke test if the compiler version changes.
