#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
blood build betr.web --cdylib --target wasm32-unknown-unknown -o web/surface.wasm
