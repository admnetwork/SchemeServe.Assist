---
name: git-workflow-and-versioning
description: Guides atomic commits, conventional commit messages, and branch hygiene. Use when committing code, naming branches, preparing a PR, or reviewing git history.
---

# Git Workflow and Versioning (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.gitWorkflow`.

Read `.agent/skills/git-workflow-and-versioning/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `plain` — Conventional-Commits baseline, no worktree tooling assumed
- `schemeserve-worktree` — extends `plain` with worktrunk (`wt`) worktree isolation and this project family's stricter commitlint rules

See `.agent/adapters-readme.md` for how to add another adapter.
