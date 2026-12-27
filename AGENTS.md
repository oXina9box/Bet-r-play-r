# Repository contract · 1.1
Read this file and the relevant skills before acting. Every human and tool follows the same sequence.
Applies to Grok Bots, Build, Gemini, Antigravity, ChatGPT, Codex and any future agent.
Project and purpose are in README.md. ClickUp standard (1 Space/repo, Milestones -> Tasks -> Subtasks, bidirectional blockers, Gantt every time) is in docs/clickup.md.

## Hard rules
1. Confirm the approved ClickUp task, owner, scope and acceptance tests before changing files.
2. Keep product code, tests, build controls and durable user/operator references here. Keep internal work in ClickUp.
3. Open .agents/skills/clickup-hygiene/SKILL.md and .agents/skills/git-worktree/SKILL.md for every change.
4. One task per isolated task/CU-<id>-<slug> branch from dev. Cite CU-<id> in every commit and PR title and body.
5. GitHub alone accepts merges. GitLab mirrors fast-forward only. Never force push or write directly to shared branches.
6. Run bash scripts/gates.sh before opening a PR (Blood: docs/blood.md + ~/.agents/skills/blood/SKILL.md; blood test loop, check/lint/build gate). Never skip checks.
7. Builder runs tests. Independent fresh contexts perform review, adversarial checks and hands-on QA.
8. Use .agents/skills/dev-to-staging/SKILL.md then .agents/skills/staging-to-production/SKILL.md in order.
9. Require release owner approval for each merge, promotion, rollback, publication and workflow change.
10. Never expose secrets or private task text. Mark missing evidence [DATA UNAVAILABLE] and stop at that gate.
11. Turn repeated mistakes into tests or checks. Keep this file at 30 lines or fewer.
12. Follow the seven-step procedure in ClickUp. Require current direction, security, breaker and user evidence before promotion.

## Escalation
Read .agents/skills/cos-escalation/SKILL.md when blocked. Builder → repo lead → chief of staff → owner.
No tool, time pressure, handoff or broken integration grants an exception.
