---
name: dev-to-staging
description: Qualify a dev revision for staging
---

# Qualify a dev revision for staging

1. Open a ClickUp promotion task and inventory all included task IDs since staging. Compare actual behavior with each requirement. Block unrelated changes, unresolved dependencies, unretired worktrees and missing evidence.
2. Verify dev SHA, mirror agreement, CI and local gates. Inspect diff for secrets, permissions, dependency changes, data loss and migration risk. Confirm rollback path.
3. Assign fresh independent review, adversarial testing and QA. Give reviewers the criteria and revision. Require their own reproduction, edge cases and verdicts in ClickUp. Failures return to a new task branch on dev.
4. Open dev → staging PR with promotion ID, task references and sanitized results. Require both checks and owner approval on current revision. Requalify if either branch moves. Verify merge, mirror and staging smoke test. Record results before production.

Before opening the promotion PR, run `python3 scripts/direction.py origin/staging` on clean dev with the private review JSON on stdin. For production use origin/production on staging. Use the ClickUp scorecard format. Return every gap to its owner. A zero exit checks coverage and recorded verdicts only. Independently verify behavior.
