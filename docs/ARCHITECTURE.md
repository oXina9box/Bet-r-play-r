# Architecture

## Components

| Path | Package | Role |
|---|---|---|
| `apps/web` | `betr.web` | Blood Wasm UI (`ui.web`): state, update loop, view composition, theme tokens. |
| `apps/server` | `betr.server` | Blood native HTTP server: static files, `/data` ETag persistence and backups, `/session/end` live-results sync. |
| `libs/core` | `betr.core` | Data contract/JSON, progressions, strategy engine, four games, history, deep patterns, recovery, capture/vision/consensus/voice parsers. |
| `libs/workbook` | `betr.workbook` | XLSX/ODS read/write, betting-test workbook generation, Kickoff workbook, live-results merge. |
| `web/bridge.js` | — | Thin browser adapter: `getDisplayMedia`, canvas crop/rotate, Tesseract.js OCR worker, Web Speech, storage fetch, file I/O. No game/strategy/validation logic. |
| `web/vendor/blood-ui` | — | Vendored Blood 0.0.24 `ui.web` host JS with documented patches (`host.js`, `window.js`, `render.js`; `abi.js` unchanged). |
| `web/vendor/tesseract` | — | Vendored Tesseract.js worker/wasm/core and licenses (no CDN). |
| `tools/workbook` | `betr.workbook.cli` | Workbook CLI (`generate:tests`, `store:tests`, `sync:tests`, `verify:tests`). |
| `tools/analysis` | `betr.analysis` | Offline simulation/ledger/tracker CLIs. |
| `tools/verify` | `betr.verify` | Verification helpers. |

## Data flow

```mermaid
flowchart LR
  UI["Browser UI (ui.web Wasm)"] -->|"bridge_drain JSON commands"| BR["web/bridge.js"]
  BR -->|"bridge_op JSON payloads"| UI
  BR -->|"getDisplayMedia + Tesseract OCR"| OBS["capture observation"]
  OBS --> UI
  UI -->|"fetch GET/POST /data If-Match"| SRV["Blood server (apps/server)"]
  SRV -->|"validate + atomic write + backups"| DATA["data/"]
  UI -->|"POST /session/end"| SRV
  SRV -->|"libs/workbook live_results"| LR["live results/"]
  CLI["tools/workbook CLI"] -->|"libs/workbook"| DATA
  CLI --> LR
```

## Boundaries

- **Blood owns all rules:** game outcome evaluation, strategy/progression, advice,
  validation, history/patterns, capture acceptance, consensus queue/retiming, recovery
  timers, voice parsing and workbook/live-results logic.
- **Browser JS only adapts:** screen capture, OCR worker, speech recognition, fetch,
  file download/upload and canvas drawing. It forwards raw observations/text to Blood and
  renders state returned by Wasm.
- **Server:** loopback-only bind (`127.0.0.1`), host/origin checks, rate limit, security
  headers (CSP, nosniff, CORP, no-store), validated persistence with ETag/If-Match and
  backups, serialized live-results sync.
- **Runtime data:** `data/` and `live results/` are ignored by Git; fixtures live under
  `tests/fixtures/` and durable analysis under `docs/analysis/`.
- **Wasm ABI:** `apps/web` exports `open_surface`, `close_surface`, `step_surface`,
  `edit_surface`, `read_surface_*`, `bridge_op`, `bridge_drain`, `state_json`.
  `web/vendor/blood-ui/abi.js` stays byte-identical to Blood 0.0.24.
