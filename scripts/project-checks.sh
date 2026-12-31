#!/usr/bin/env bash
set -euo pipefail
python3 tests/non-negotiables/blood_runtime.py
if [ -f workspace.blood ] || [ -f package.blood ]; then
  export PATH="$HOME/.blood/bin:$PATH"
  if ! command -v blood >/dev/null 2>&1; then
    echo 'blood not found on PATH (install into $HOME/.blood/bin per docs/blood.md).' >&2
    exit 1
  fi
  if [ -f package.lock ]; then
    blood check --frozen
  else
    blood check
  fi
  blood lint
  if [ ! -s web/surface.wasm ]; then
    bash scripts/build-web.sh
  fi
  blood test
  exit 0
fi
echo 'Configure real lint, build and test commands (or add package.blood/workspace.blood) in scripts/project-checks.sh before adoption.' >&2
exit 1
