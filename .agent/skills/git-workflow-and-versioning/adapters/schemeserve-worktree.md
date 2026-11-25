# git-workflow-and-versioning adapter: schemeserve-worktree

For SchemeServe-family repos using worktrunk (`wt`) for per-task worktree isolation and a stricter commitlint config (subject-case enforced, no body/footer). Selected via `.agent/harness.config.json` → `adapters.gitWorkflow: "schemeserve-worktree"`.

Follow `adapters/plain.md` in full, then apply these additions/overrides.

## Override: Commit Message Format — subject only, no body, no footer

This project's `commitlint.config.js` sets `'body-empty': [2, 'always']` and `'footer-empty': [2, 'always']`, so any body paragraph *or* footer fails the `commit-msg` hook. **Commit messages are a single subject line.** If a change needs more explanation than fits in one subject, that is a signal to split it into smaller atomic commits — not to add prose. (`defaultIgnores` still skips auto-generated merge/revert/fixup commits.)

The subject MUST NOT be `UPPER CASE`, `PascalCase`, or `Start Case` (Title Case) — lowercase only, no trailing period:

```
# Bad — subject-case violations
feat(portal-ui): Add Task Creation Modal   ← start-case
fix(api-client): Handle401ResponseOnTokenRefresh  ← pascal-case
refactor: EXTRACT SHARED FORM VALIDATION  ← upper-case
```

Breaking changes still use `!` in the header, not a `BREAKING CHANGE:` footer.

## Override: Branch Naming — append the ticket's sequential ID

If a Favro card exists, append the card's `sequentialId` (returned by the card fetch; it's the number in the card's board URL):

```
feat/task-creation-modal-1234
fix/token-refresh-401-5678
```

## Addition: Worktree Isolation

Each task runs in its own git worktree, not just its own branch. A branch alone still serializes work — only one branch can be checked out in a given working tree at a time. A worktree per task gives each agent an independent checkout, so multiple tasks can be built, tested, and reviewed **in parallel** without fighting over the tree.

Use **[worktrunk](https://worktrunk.dev/)** (`wt`) to manage worktrees — it wraps git's raw worktree commands and is built for running agents in parallel. It's installed via `mise` (`worktrunk` in `mise.toml`); run `wt config shell install` once for shell integration. `wt` refers to worktrees by branch name, not path, and operates on the same underlying git worktrees — `git worktree list` and `wt list` both see them.

- **Create** a worktree for a new branch off fresh trunk (fetch first so trunk is current):
  ```bash
  git fetch origin trunk
  wt switch --create <branch>          # names the branch per the conventions above
  ```
- **Seed dependencies without a cold install.** `node_modules` (and `apps/*/node_modules`, `.nx/cache`) are gitignored and are *not* part of a new worktree, so a test/build command would fail on a bare checkout. Instead of a fresh `pnpm install`, copy the ignored artefacts from the primary checkout:
  ```bash
  wt step copy-ignored                 # shares node_modules/.nx cache across worktrees, skipping the cold start
  ```
  If the task changes dependencies (edits `package.json`/`pnpm-lock.yaml`), run `pnpm install` in that worktree afterwards to reconcile (node/pnpm come from `mise`).
- Resolve a worktree's filesystem path with `wt list` when a sub-agent needs its working directory.
- **One branch, one worktree.** Git refuses to check out the same branch in two worktrees, and doing so would defeat the isolation.
- **Clean up after the PR merges** — a stale worktree keeps a lock on its branch:
  ```bash
  wt remove <branch>                   # removes the worktree; prune stragglers with `git worktree prune`
  ```
- We integrate through PRs to trunk (see `plain.md`'s Trunk Integration section), so ship with `.agent/commands/ship.md` — do **not** use `wt merge` to land work directly.

## Addition: Trunk Integration — feature flags

Gate incomplete features behind this project's feature-flag library (e.g. `@schemeserve/featureFlags`) rather than holding the branch open.

## Verification (in addition to `plain.md`'s)

- [ ] Commit messages have no body or footer — subject line only
- [ ] Branch name includes the ticket's sequential ID when a card exists
- [ ] The task's worktree was removed after its PR merged
