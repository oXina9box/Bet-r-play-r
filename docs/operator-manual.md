# Bet-R Play-R operator manual

Live betting workbench for Sic Bo, Teen Patti, The Kickoff, and Baccarat.

## Launch

1. Confirm prerequisites: `blood --version` reports `0.0.24`, `clang --version` is 16+,
   `wasm-ld` is on `PATH`, `chromium` (or `xdg-open`) exists, and `libreoffice --version`
   works if you need ODS workbooks.
2. Build the Wasm UI (only needed after `apps/web` or `libs/core` changes):

   ```sh
   bash scripts/build-web.sh
   ```

   Output: `web/surface.wasm`.
3. Start the app:

   ```sh
   bash scripts/run.sh
   ```

   `scripts/run.sh` builds `target/betr-server` if missing or older than sources, starts
   it detached on `127.0.0.1:47615` (or `47616` when occupied), reuses a compatible
   running server, and opens a Chromium app window. No Node server is started.

   Manual start:

   ```sh
   blood build betr.server.main --release -o target/betr-server
   ./target/betr-server --port=47615 --data-dir=data --results-dir="live results"
   ```

## Verify

```sh
curl -fsS http://127.0.0.1:47615/ping
# Bet-R Play-R
curl -fsSI http://127.0.0.1:47615/ | grep -i content-security-policy
curl -fsS http://127.0.0.1:47615/data
# null before first save, otherwise validated data JSON
bash scripts/gates.sh
bash scripts/test-web.sh
bash scripts/verify-workbook.sh
```

- `scripts/gates.sh` runs the repository contract, optional gitleaks and Blood checks
  (`blood check --frozen`, `blood lint`, `blood test`).
- `scripts/test-web.sh` builds the Wasm surface and server, starts an isolated temp
  data/results server and runs Playwright layout/state/recorder/settings/bridge/server
  specs.
- `scripts/verify-workbook.sh` runs workbook round-trip tests and LibreOffice Calc
  reconciliation against the Blood simulation.

## Data and backups

- Main data: `data/betrplayr.json`.
- Pre-save backup: `data/backups/pre-save-<ts>-<seq>.json`; daily backup:
  `data/backups/<YYYY-MM-DD>.json`.
- Pre-import snapshot: `data/backups/pre-import-<ts>-<seq>.json`.
- `POST /data` requires `If-Match`; missing header returns `428`, stale ETag returns `412`.
  Invalid JSON returns `400` and writes nothing.
- Live results: `POST /session/end` with `{game, entries}` validates and syncs
  `live results/` XLSX/ODS, deduplicating by timestamp.

## Recovery

1. Stop the server (`pkill -f target/betr-server` or stop the systemd user unit).
2. Inspect `data/backups/` and pick the newest good backup.
3. Copy it over `data/betrplayr.json`:

   ```sh
   cp data/backups/pre-save-<ts>-<seq>.json data/betrplayr.json
   ```

4. Restart with `bash scripts/run.sh` and reload the app window.

A browser conflict (412/428) never overwrites server data; reload to pull the latest
ETag and re-apply the change.

## Workbook and live results

```sh
blood build betr.workbook.cli.main --release -o target/betr-workbook
./target/betr-workbook generate:tests --game sicbo --rounds data/normalized-rounds.json --output-dir data/bet-tests
bash scripts/verify-workbook.sh
```

ODS conversion requires LibreOffice. When `libreoffice` is missing the command fails
explicitly; ODS output is never silently skipped.

## Service / launcher

```sh
bash scripts/install-launcher.sh
systemctl --user daemon-reload
systemctl --user enable --now betrplayr.service
```

The unit runs `<repo>/target/betr-server --port=47615` and does not look up Node.

## Upgrade

```sh
git fetch && git switch dev && git pull --ff-only
blood pkg update && blood pkg lock
bash scripts/build-web.sh
bash scripts/gates.sh
```

If Blood changes version, pin it in `workspace.blood`, vendor the matching `ui.web` host,
document patch deltas in `web/vendor/blood-ui/PATCHES.md`, and rerun the ABI smoke test.
