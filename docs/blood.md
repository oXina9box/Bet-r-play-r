# Building with Blood

Blood (`anomalyco/blood`) is the native/Wasm language used for repos adopting this kit. See the bundled agent skill at `~/.agents/skills/blood/SKILL.md` (or `~/.blood/default/share/skill/SKILL.md`) before writing or reviewing `.blood` files.

> **Pre-alpha warning:** Blood is early pre-alpha (`0.x`) with no backward compatibility before `1.0` and unaudited cryptography/TLS (`std.crypto`, `pkg/tls`, `pkg/jwt`). Do not use Blood for production authentication, payments, or cryptography until audited.

## Prerequisites and install

- **Linux x86-64 / arm64:** glibc 2.27+, Clang 16+ (`$BLOOD_CC`), Haswell/Zen or newer (set `BLOOD_CPU=generic` for older CPUs). WebAssembly builds need `wasm-ld`.
- **macOS 15+ arm64:** Xcode Command Line Tools.
- **Install:**

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh &&
  sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version
```

Update later with `blood update` (`blood update --check` to inspect only).

## Recommended repository layout

```text
workspace.blood      # root workspace uniting apps/, libs/, tools/ (or single package.blood)
package.lock         # committed for reproducible CI and GitLab mirrors
apps/                # binaries and services
libs/                # shared Blood packages
tools/               # repo tooling and checks
```

Use `blood new <name>` for a single package or `blood new --workspace` for a multi-package workspace.

## Agent loop and quality gates

- **Inner loop:** edit, run `blood test` (incremental; skips unchanged test verdicts).
- **Finish gate:** run `bash scripts/gates.sh` before opening a PR.

When `workspace.blood` or `package.blood` exists at repo root, `scripts/project-checks.sh` automatically prepends `$HOME/.blood/bin` to `PATH` and runs:

1. `blood check --frozen` (when `package.lock` exists) or `blood check`
2. `blood lint`
3. `blood test`

Build release binaries with `blood build` (`--dev` for dev builds, `--target TRIPLE` for cross/Wasm targets).

## Testing and verification

- Declare side effects with `needs { ... }` and swap them in tests with `provide { std.sys.MemFs }` or `provide { std.tasks.Tasks.Deterministic }`.
- Use property tests `(seed: u64, mut random: std.Tape)` for auto-shrinking edge-case checks.
- Use `pkg/verify` for finite model checking of critical state machines.
- Offline guides: `blood guide list`, `blood guide std|packages|effects|testing|concurrency|ffi|ui`, `blood map --sig 'std.text.*'`.
