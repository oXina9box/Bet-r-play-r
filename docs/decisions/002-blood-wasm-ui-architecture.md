# ADR 002 — Blood Wasm UI, thin browser bridge, Blood native server

- Status: Accepted
- Date: 2026-12-27
- Task: CU-BLOOD (provisional)

## Context

The legacy app placed game rules, strategy/progression, persistence, OCR orchestration,
backup handling, live-results sync and workbook generation in JavaScript (browser and
Node). The rebuild must put all domain logic in Blood while retaining browser-only
capabilities: screen capture, OCR, speech recognition, file pickers/downloads and storage
fetch.

## Decision

- **UI:** Blood compiled to Wasm (`apps/web`, package `betr.web`) using `ui.web`.
  The app state machine, view composition and all game/strategy/validation/consensus/
  voice rules live in Blood (`libs/core` and `apps/web`).
- **Browser bridge:** `web/bridge.js` is a thin adapter only. It handles
  `getDisplayMedia` capture, canvas cropping/rotation, Tesseract.js OCR worker calls,
  Web Speech API wrappers, storage fetch and file I/O. It contains no game rules, advice,
  validation, consensus or strategy logic.
- **Host patches:** `web/vendor/blood-ui/` vendors the Blood 0.0.24 `ui.web` host with
  documented patches limited to `host.js`, `window.js` and `render.js`; `abi.js` stays
  byte-identical.
- **Server:** Blood native HTTP server (`apps/server`, package `betr.server`) owns
  persistence (`data/betrplayr.json`), ETag/backup handling, security headers, live-results
  sync (`POST /session/end`) and calls `libs/workbook` for XLSX/ODS generation.
- **OCR:** Moved from the legacy Node server (`/ocr`) to a vendored browser Tesseract.js
  worker in `web/vendor/tesseract/`; no runtime CDN or network dependency.
- **No Node app logic:** Node is only used by Playwright test tooling and the browser
  bridge is plain JS served by the Blood server.

## Consequences

- Browser capture results are sent to Blood as observations; Blood runs
  `betr.core.capture` and `betr.core.consensus` to decide acceptance/queueing.
- Persistence is validated by `betr.core.data.validate`; stale `If-Match` returns 412 and
  missing `If-Match` returns 428.
- ODS conversion requires LibreOffice and fails explicitly when unavailable.
