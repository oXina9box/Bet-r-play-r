#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.blood/bin:$PATH"
blood build betr.web --cdylib --target wasm32-unknown-unknown -o web/surface.wasm
