---
type: Standard
title: Trunk-Based Development
description: Rules and workflow for integrating code frequently into trunk via short-lived branches.
tags: [git, monorepo, standards, workflow]
timestamp: 2026-07-02T00:00:00Z
---

# Trunk-Based Development

- [Core model](#core-model)
- [Branch lifecycle](#branch-lifecycle)
- [Incomplete work](#incomplete-work)
- [Staying in sync with trunk](#staying-in-sync-with-trunk)
- [Pull requests](#pull-requests)
- [What not to do](#what-not-to-do)

## Core model

All production-ready work lives in `trunk`. Engineers branch off trunk, make a focused change, and merge back quickly — ideally within a day or two. There is one integration point; long-lived feature branches and release branches do not exist in this project.

The goal is a `trunk` that is always releasable. Every merge to trunk must leave the build passing, tests green, and the product in a shippable state.

## Branch lifecycle

1. Branch from the latest `trunk`.
2. Make a focused change — one feature, one fix, one refactor.
3. Keep the branch short-lived. If a branch spans more than a few days, it is probably too large.
4. Rebase onto trunk before raising a PR (never merge trunk into the branch).
5. Delete the branch after the PR merges.

See the `git-workflow-and-versioning` skill (`.agent/skills/git-workflow-and-versioning/SKILL.md`) for branch naming and commit message conventions.

## Incomplete work

Features that are not ready to be used by end users must still be merged into trunk regularly. Use feature flags to hide the work in progress. Example (swap for this project's actual feature-flag mechanism):

```ts
import { useFeatureFlag } from '<feature-flag-library>'

const isEnabled = useFeatureFlag('my-feature-flag-key')
```

Ship the code, gate the behaviour. Remove the flag once the feature is complete and has been verified in production.

**Do not** keep a branch open until a feature is finished — that is a long-lived branch masquerading as trunk-based development.

## Staying in sync with trunk

Rebase frequently:

```bash
git fetch origin
git rebase origin/trunk
```

Resolve conflicts as they arise rather than letting them accumulate. A rebase conflict that surfaces after one day of divergence is straightforward; after two weeks it is painful.

Never merge `trunk` into a feature branch. Merge commits in a PR branch are a red flag — rebase instead.

## Pull requests

PRs should be small and review-ready quickly. A PR that touches dozens of files across unrelated concerns is a sign the branch lived too long or the scope was too broad.

Review checklist before raising:

- [ ] Rebased onto the latest `trunk`
- [ ] Build and tests pass on the branch tip
- [ ] No merge commits in branch history (`git log --oneline origin/trunk..HEAD`)
- [ ] Incomplete work is behind a feature flag
- [ ] Each commit is atomic and passes commitlint

## What not to do

| Anti-pattern | Problem |
|---|---|
| Long-lived feature branch (days to weeks) | Merge conflicts compound; integration is delayed; CI feedback is stale |
| Merging trunk into your branch | Pollutes history with merge commits; rebase instead |
| Committing directly to trunk | Skips review and CI; reserved for automated processes only |
| Merging incomplete work without a feature flag | Trunk is no longer always releasable |
| One branch per person rather than per change | Encourages batching unrelated work together |
