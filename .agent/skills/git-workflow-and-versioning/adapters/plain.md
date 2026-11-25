# git-workflow-and-versioning adapter: plain

Baseline commit/branch/PR conventions for a project with no additional git tooling beyond git itself. Selected via `.agent/harness.config.json` → `adapters.gitWorkflow: "plain"`.

## Overview

Every commit is a unit of meaning — it should do one thing, explain why, and leave the codebase in a working state. This adapter encodes a Conventional-Commits baseline; reword the convention named below if this project's actual commit-lint config (if any) is stricter or looser.

## When to Use

- Writing a commit message
- Naming a branch
- Deciding how to split changes across commits
- Preparing a PR
- Reviewing git history before rebasing or reverting

**When NOT to use:** First-time repo setup or CI configuration.

## Commit Message Format

Default convention — Conventional Commits, unless this project's own commit-lint config says otherwise:

```
<type>(<scope>): <subject>

[optional body]

[optional footer(s)]
```

### Types

| Type | When to use |
|------|-------------|
| `feat` | New feature visible to users |
| `fix` | Bug fix |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf` | Performance improvement |
| `test` | Adding or correcting tests only |
| `docs` | Documentation only |
| `style` | Formatting, whitespace — no logic change |
| `build` | Build system or dependency changes |
| `ci` | CI/CD configuration |
| `chore` | Housekeeping that doesn't fit above |
| `revert` | Reverts a previous commit |

### Scope

Optional. Name the module, package, or layer being changed. Omit scope when the change is cross-cutting.

### Subject rules

Use lower-case for the subject — no trailing period. Check this project's actual commit-lint config (if one exists, e.g. `commitlint.config.js`) for stricter rules (subject-case enforcement, body/footer restrictions) and follow those instead when present.

```
# Good
feat(portal-ui): add task creation modal
fix(api-client): handle 401 response on token refresh
refactor: extract shared form validation helpers
```

Mark a **breaking change** with `!` in the header:

```
feat(auth)!: replace session cookies with short-lived jwts
```

If a ticket exists for this work (see `.agent/harness.config.json` → `adapters.ticketTracker`), reference it in the branch name and PR body, not in a commit footer, unless this project's convention says otherwise.

## Atomic Commits

One commit = one logical change. A commit should be independently revertable without affecting unrelated work.

**Good — atomic:**
```
feat(portal-ui): add task creation form component
test(portal-ui): add tests for task creation form
fix(portal-ui): correct validation error display in task form
```

**Bad — mixed concerns in one commit:**
```
feat: add task form, fix unrelated modal bug, update dependencies
```

### Splitting a large change

If you've made several changes at once, stage selectively:

```bash
git add -p          # stage individual hunks
git add <file>      # stage specific files only
```

Never use `git add -A` or `git add .` blindly — it absorbs unrelated changes and can expose secrets.

## Branch Naming

Use kebab-case. Prefix with the change type:

```
feat/<short-description>
fix/<short-description>
refactor/<short-description>
chore/<short-description>
```

If a ticket exists for this task (see `.agent/harness.config.json` → `adapters.ticketTracker`), append its short ID:

```
feat/task-creation-modal-1234
fix/token-refresh-401-5678
```

Keep names short and readable. Avoid embedding full commit messages in branch names.

## Trunk Integration

Branch from the latest trunk — one branch per task, not per person or per plan. Keep branches short-lived: integrate within a day or two via a small PR. Rebase onto the remote trunk before raising the PR; never merge trunk into the branch. Gate incomplete features behind this project's feature-flag mechanism (or equivalent) rather than holding the branch open. Ship via `.agent/commands/ship.md`: verify, check the harness for drift, rebase, push, open the PR, sync the ticket status. Delete the branch after the PR merges; the next task branches from fresh trunk. (See `docs/trunk-based-development.md`.)

## Preparing a PR

If this repo has a PR template (`.github/pull_request_template.md` or similar), fill every section it defines. If it doesn't, write a short body covering: what changed, why, impact, and how it was tested. `.agent/commands/ship.md` walks through building the body and raising the PR with `gh`.

## The Commit Workflow

1. **Verify scope.** Run `git diff --stat` to see what changed. Confirm it matches the task being completed — nothing more.
2. **Stage selectively.** Add only the files this commit should touch. Never stage `.env`, secrets, or build artefacts.
3. **Write the message.** Follow the format above. If the subject alone doesn't explain the why, add a body (unless this project's commit-lint config forbids bodies).
4. **Verify the message passes lint**, if this project has a commit-lint hook — fix any violations before re-committing.
5. **Confirm the build is clean.** A commit should never leave the project in a broken state.

## What Not to Do

- Never commit directly to trunk/main — always use a branch.
- Never use `--no-verify` to skip hooks. Fix the underlying problem.
- Never amend a commit that has already been pushed to a shared branch.
- Never force-push to trunk/main.
- Never commit secrets, `.env` files, or API keys. If this happens accidentally, treat it as a security incident — rewriting history is not sufficient, rotate the exposed credential immediately.
- Never batch unrelated changes into one commit to "keep the history clean" — that trades reviewability for false tidiness.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "I'll clean up the commits before the PR" | Squash-later is fine for WIP branches, but don't use it as an excuse to write meaningless messages during development — good messages catch bugs at review time. |
| "The change is obvious, no message needed" | Obvious to you now. Not obvious to the reviewer, or to you in six months. |
| "It's just a one-liner" | One-liners break things. One-line fixes still deserve a `fix:` commit. |
| "I'll just add it to the previous commit" | Amending unpushed commits is fine. Amending pushed commits rewrites shared history. |

## Red Flags

- Subject in Title Case, PascalCase, or ALL CAPS (if this project's commit-lint enforces subject-case, it will block the commit)
- `git add .` or `git add -A` with no review of what was staged
- Commit message starting with "WIP" merged to trunk
- Branch named after yourself rather than the change (e.g. `darryl-stuff`)
- Merge commits in a PR branch — rebase instead
- `--no-verify` in any commit command

## Verification

Before pushing a branch:

- [ ] Every commit message passes this project's commit-lint check, if one exists
- [ ] No commit mixes unrelated concerns
- [ ] No secrets or build artefacts staged (`git diff --cached --name-only`)
- [ ] Branch is up to date with trunk (rebased, not merged)
- [ ] All tests pass and the build is clean on the branch tip
