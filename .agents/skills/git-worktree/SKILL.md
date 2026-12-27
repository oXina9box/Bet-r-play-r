---
name: git-worktree
description: Start, verify and retire one isolated change
---

# Start, verify and retire one isolated change

1. Read clickup-hygiene first. Confirm the authoritative GitHub remote, task ID and clean starting state. Preserve unrelated work. Fetch origin and inspect the affected paths and nested instructions.
2. Substitute the real ID and slug in this example. From the primary clone run `git worktree add -b task/CU-ab12-fix-export ../wt-ab12 origin/dev`. Work only inside that directory. Disable automatic upstream tracking there with `git branch --unset-upstream` if set.
3. Reproduce the problem or demonstrate an unmet criterion. Add regression coverage, implement the smallest sufficient change, update operator guidance and stage only intended paths. Run `git diff --cached --check`, inspect the diff and run `bash scripts/gates.sh`. Resolve failures before proceeding.
4. Commit with the task ID. Check a clean tree and repeat gates. Push the explicit task branch to origin when authorized. Open a same-repo PR into dev with the ID in title and body. Record the PR in ClickUp.
5. Require separate review, failure testing and QA of this revision, green CI and owner approval. Any change invalidates prior evidence. Use merge commits to retain ancestry. Verify merged SHA and mirror.
6. With cleanup authorization, fetch origin, confirm the branch tip is an ancestor of origin/dev and the worktree clean. From the primary clone remove that worktree, delete only the merged task branch locally and remotely, then update ClickUp. Preserve anything uncertain.

Before implementation, confirm prototype decision for new ideas and measurable invariants for every task. After each feature run the project security checks and isolated breaker loop. Before PR run `python3 scripts/direction.py origin/dev` with private review JSON on stdin. Repeat after revision changes.
