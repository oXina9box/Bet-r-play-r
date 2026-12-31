---
name: clickup-hygiene
description: Manage internal work and evidence in ClickUp
---

# Manage internal work and evidence in ClickUp

1. Create or identify the ClickUp Space, Milestone, and Task **before** changing files, and read the task once at start. Require approved intent, observable acceptance criteria, exclusions, accountable owner, start/due dates, dependencies and target repository. Resolve blockers before claiming work.
2. Limit work in progress to three tasks per repo. Record the builder and branch on claim. One writer per branch. Link related tasks instead of copying specs.
3. At PR open enter In review and attach URL, SHA, results and outstanding checks. On handoff record last verified SHA, next action, blocker and new owner. Incoming worker verifies the revision and role.
4. At merge record approver, merge SHA, CI and mirror result. Mark Done only when the stated delivery target is verified. Track staging and production as linked promotion tasks. Reopen on regression.
5. Budget 100 MCP calls per rolling day across agents as an internal ceiling. Batch updates, never poll. If inaccessible, stop dependent work and route through the lead. Never create a shadow tracker.

## Workspace standard

- **1 Space per repo.** Reserve the `IA` Space for company operations.
- **Standard depth:** Milestones -> Tasks -> Subtasks.
- **Bidirectional blockers:** Always link blockers both ways — set `blocking` on the upstream blocker and `waiting on` on the blocked item.
- **Gantt charts:** Create and maintain a Space-level Gantt chart every time, covering Milestones, Tasks, Subtasks, start/due dates, and dependency links through launch/release.

Triage reports from approved channels. Track receipt, acknowledgment, diagnosis, verified resolution and follow-up. Link duplicates and regressions to the original delivery. Keep identifying details out of Git.
