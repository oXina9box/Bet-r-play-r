#!/usr/bin/env bash
# Workbook verification: Blood unit tests, the Kickoff Calc reconciliation against an
# independent simulator, and a betting-workbook generate + Calc recalculation smoke.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
export PATH="$HOME/.blood/bin:$PATH"

echo '== Blood workbook unit tests =='
blood test libs/workbook

echo '== Kickoff Calc reconciliation =='
node --test tests/workbook/kickoff-reconcile.test.js

echo '== Betting workbook generate + Calc verify =='
mkdir -p target
blood build betr.workbook.cli.main --release -o target/betr-workbook
TMP="$(mktemp -d "${TMPDIR:-/tmp}/betr-workbook-XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/rounds.json" <<'JSON'
[
 {"key":"r1","timestamp":1700000000000,"session":"s1","outcome":"A","loss_all":false,"raw":"[4,5,6]","round_id":1,"site":"shuff","source_index":1},
 {"key":"r2","timestamp":1700000001000,"session":"s1","outcome":"B","loss_all":false,"raw":"[1,2,3]","round_id":2,"site":"shuff","source_index":2},
 {"key":"r3","timestamp":1700000002000,"session":"s1","outcome":"D","loss_all":true,"raw":"[3,3,3]","round_id":3,"site":"shuff","source_index":3},
 {"key":"r4","timestamp":1700000003000,"session":"s1","outcome":"D","loss_all":false,"raw":"[2,2,2]","round_id":4,"site":"shuff","source_index":4}
]
JSON
for game in sicbo teenpatti baccarat; do
  stem="$(printf '%s' "$game" | sed 's/sicbo/Sic_Bo/;s/teenpatti/Teen_Patti/;s/baccarat/Baccarat/')"
  ./target/betr-workbook generate:tests --game "$game" \
    --rounds "$TMP/rounds.json" \
    --template "tests/fixtures/workbooks/${stem}_Tests_small.xlsx" \
    --output "$TMP/${stem}_Tests.xlsx" --no-convert --source verify
  ./target/betr-workbook verify:tests --output "$TMP/${stem}_Tests.xlsx"
done
echo 'workbook verification passed'