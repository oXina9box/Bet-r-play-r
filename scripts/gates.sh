#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 tests/non-negotiables/contract.py
python3 tests/non-negotiables/blood_runtime.py
if command -v gitleaks >/dev/null; then gitleaks git --redact .; fi
bash scripts/project-checks.sh
