# ui.web host patches

Source: Blood 0.0.24, package `ui.web`, revision `41b020de0f82`, cache hash `5184ec5619e1e89c8b5855406c5b4382bf33df164830e555af78efd040d1485f`.

- `host.js`: removed document auto-start; `start(opts)` remains explicit. `opts.onFrame(frame)` runs after each painted frame. `opts.onReady({ ui, redraw, teardown })` runs after first resize/startup wiring.
- `window.js`: added guarded `callExport(name, ...args)` (app bridge exports receive the open surface handle), `allocBytes(bytes)`, `freeBytes(ptr, len)`, and `memory` getter. ABI constants and `abi.js` remain unchanged.
- `render.js`: mapped face slots to bundled Barlow Condensed / IBM Plex Sans / IBM Plex Mono stacks.
- `editor.js`, `trap.js`, and `abi.js`: unchanged.
