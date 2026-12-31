# ClickUp operating standard

Every repository tracks internal work and evidence in ClickUp. Read `.agents/skills/clickup-hygiene/SKILL.md` before starting any task.

## Hierarchy and structure

- **Spaces:** One Space per repository. Reserve the `IA` Space for company operations.
- **Standard depth:** `Milestones -> Tasks -> Subtasks`. Break work to this depth rather than leaving flat task lists or unlinked checklists.
- **Lists:**
  - `Launch Blockers & Gantt` — milestones, release tasks, and critical blockers.
  - `Active Dev & REQs` — approved requirements, fixes, and tests (aim for 2 active; max 3 across implementation and review).
  - `Backlog & Ideas` — unapproved ideas and future work (promote the same task to keep its ID).

## Blockers and Gantt charts

- **Bidirectional blockers:** Always set blockers **both ways**:
  - Mark the upstream item as `blocking` the downstream item.
  - Mark the downstream item as `waiting on` the upstream item.
- **Gantt charts every time:** Create and maintain a Space-level Gantt chart for every repo and milestone plan. Include every Milestone, Task, Subtask, start/due date, and blocking link from start through launch/release. Update the Gantt and launch date whenever a critical dependency shifts.

## Bootstrap order and Git linking

1. Create or identify the Space, Milestone, and Task **before** editing files or running checks.
2. Cut an isolated branch `task/CU-<id>-<slug>` from `dev` and cite `CU-<id>` in every commit and PR title and body.
3. Keep durable specs and code in Git; keep private evidence, internal reviews, handoffs, and release records in ClickUp (never commit secrets or private task text).
4. Record approver, merge SHA, CI, and mirror result on the task; mark Done only after verifying the delivery target.
