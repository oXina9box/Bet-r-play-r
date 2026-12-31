---
name: staging-to-production
description: Verify production readiness or roll back safely
---

# Verify production readiness or roll back safely

1. Repeat every qualification check in dev-to-staging using staging as source and production as baseline. Verify the exact staged revision, environment and artifact against all linked criteria.
2. An independent human or interactive worker must perform a clean first run, core user journey, failure and recovery. Record expected versus actual behavior, revision, environment and evidence. Automated tests alone cannot close QA.
3. Open staging → production PR citing the release task. Require current green checks and explicit owner sign-off. Verify merge and mirror. Publish only with authorization. Smoke-test the delivered artifact and record release ID, SHA and outcome.
4. On regression stop promotions. Open a linked incident and branch rollback/CU-<id>-<slug> from the affected staging or production tip. Revert the offending change with a new commit. Validate data compatibility, gates, independent review, QA and owner approval via PR to that branch. Verify recovery and mirror. Reconcile through dev before the next promotion. Never rewrite history.

Separate unbriefed first-use testing from scripted journey testing. Give the first worker only the running sandbox and a user goal. Enforce browser-only access outside the repo. Require structured journey results and review feedback after delivery.
