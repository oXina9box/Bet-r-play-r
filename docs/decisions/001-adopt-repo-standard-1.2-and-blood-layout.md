# ADR 001 — Adopt Repo-Standard 1.2 and Blood root layout

- Status: Accepted
- Date: 2026-12-27
- Task: CU-BLOOD (provisional local task id; replace with the real ClickUp id before opening a PR or merging to shared branches)

## Context

Bet-R Play-R was a vanilla HTML/CSS/JS + Node application. Repo-Standard 1.2 requires
project controls, product checks, durable docs and an isolated task branch. The rebuild
moves the application to Blood (`0.0.24`), which expects a workspace with package
manifests and pinned dependencies.

## Decision

Adopt Repo-Standard 1.2 controls from `/home/ox/Projects/Repo-Standard` and use the
Blood workspace root layout:

- `apps/` — Blood binaries and services (`apps/web`, `apps/server`)
- `libs/` — shared Blood packages (`libs/core`, `libs/workbook`)
- `tools/` — repo tooling and CLIs (`tools/workbook`, `tools/verify`, `tools/analysis`)
- `web/` — Wasm host shell, vendored `ui.web` host, fonts, bridge script
- `tests/` — product tests, fixtures, non-negotiable invariants
- `scripts/` — reproducible build, run and verification scripts
- `data/` — runtime data directory (ignored by Git)
- `live results/` — runtime live-results directory (ignored by Git)

Root design artifacts stay at the repository root because design and UI tooling expect
them there: `design.md`, `tokens.css`, `.hallmark/`, `.tastemaker/`.

Durable analysis and fixtures moved under `docs/analysis/` and `tests/fixtures/`.
Legacy JavaScript application code is preserved on branch `legacy/js-app-wip` and removed
from the task branch once Blood parity is verified.

## Consequences

- One workspace manifest (`workspace.blood`) and committed `package.lock` control builds.
- Product code and tests live in the standard layout; CI runs `scripts/gates.sh`.
- Existing WIP from the dirty `dev` worktree is committed on `legacy/js-app-wip` before
  cutover.
