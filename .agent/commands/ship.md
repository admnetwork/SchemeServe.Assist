---
description: Ship the current task branch — verify, check for harness drift, rebase on trunk, push, open a PR, sync ticket status
---

Integrate the current branch into `trunk` following trunk-based development (see `docs/trunk-based-development.md`) and the git-workflow-and-versioning skill (read `.agent/skills/git-workflow-and-versioning/SKILL.md`).

## Preconditions

- Not on `trunk` — this command ships a task branch. If on trunk, stop; there is nothing to ship.
- Working tree is clean (`git status --porcelain`). Uncommitted changes must be committed or stashed first.
- The branch's changes have passed an **independent review** (a review sub-agent or human following `.agent/skills/code-review-and-quality/SKILL.md`) with no unresolved Critical or Required findings. If no review has happened, run the `/review` flow first — do not ship unreviewed work.

## Steps

1. **Verify the branch tip.** Run this project's test and build commands (see `CLAUDE.md` → Common Commands); if this project defines none, run its documented manual verification procedure instead. Confirm every commit message passes this project's commit-lint check if one exists (e.g. `npx commitlint --from origin/trunk`). Fix violations before continuing — never `--no-verify`.

2. **Check for harness drift.** Run the tier-1 tool directly — a gate reads the tool, never the `audit-harness` skill's prose reading of it, because it has to be deterministic and mechanically checkable:
   ```bash
   base=$(git merge-base HEAD origin/trunk) && .agent/tools/audit-harness.sh --diff "$base"
   ```
   Diff-scoped against the merge base with the last-known `origin/trunk`, and offline — the fetch belongs to step 3, and the upstream check is `/harness-audit`'s alone. If `git merge-base` fails the base could not be computed — no `origin/trunk` (a shallow or single-branch clone, the CI default), or no merge base with `HEAD` — so the tool never runs and the gate has not run either: block on that, naming the base, not the tool. Read stderr as well as the JSON; it names every state the tool declined to report, and a clean diff-scoped run says nothing about the rest of the harness.

   Only the JSON's `findings` array gates, and it holds tier 1 by construction; `tier2Findings` never gates anything, so report it and carry on. **Blocking is a strict subset of auto-fixable** — every tier-1 finding is one `update-harness` can repair by itself, so the gate self-heals rather than wedging. Where that cannot hold, the unrepairable state is made unreachable rather than the finding relabelled, and a finding that does fire still blocks: see `audit-harness`'s Ownership section, whose harness-owned placeholder is the one live case and carries its route out. On a tier-1 finding, invoke the `update-harness` skill (read `.agent/skills/update-harness/SKILL.md`) to repair the findings and commit them as their own commit, re-run the command above, and continue only once `findings` is empty. That commit must land before the rebase so the fix appears in the PR diff, and expect it to widen the PR — repairing one file pulls its counterparts into scope, which `update-harness` Step 2 covers. If a repair does not apply, stop and name the finding, the file and why — never pass silently.

   | Result | Read it as | Do |
   |---|---|---|
   | exit 0, `findings` empty | nothing to repair in this diff | continue to step 3 |
   | exit 0, `findings` non-empty | tier-1 drift — findings are data, not failure | repair, commit, re-run |
   | exit 2 | a fault the tool detected in itself: no `jq`, an unknown argument, an unusable `--diff` base, no git repository, or a project directory that is missing or cannot be entered | block, naming which |
   | exit 127 | nothing to run — an install with no `.agent/tools/audit-harness.sh` | block, naming it |
   | exit 128, or 1 from a `git merge-base` with no common ancestor | the base above was never produced, so the tool was never invoked | block, naming the base, per this step's merge-base note above |
   | any other non-zero | a fault the tool did not detect — it exits with that command's status, 1 among them | block, naming it |

   Every non-zero row is an audit that did **not** run, not one that passed: nothing may be repaired on the strength of a run that did not happen.

3. **Rebase onto the latest trunk.**
   ```bash
   git fetch origin
   git rebase origin/trunk
   ```
   Never merge trunk into the branch. If the rebase picked up new trunk commits, or step 2 committed a repair, re-run the tests and build from step 1.

4. **Push.**
   ```bash
   git push -u origin HEAD
   ```
   Use `--force-with-lease` only if the branch was already pushed before the rebase.

5. **Open the PR against trunk.** If this repo has a PR template (`.github/pull_request_template.md` or similar), build the body from it, write it to a scratch file, and pass it with `--body-file` (a template is not auto-applied when using the `gh` CLI):
   ```bash
   gh pr create --base trunk --title "<type>(<scope>): <lowercase subject>" --body-file <scratch-file>
   ```
   If this repo has no PR template, write a short body covering:
   - **Ticket** — link the ticket, if one exists (see `.agent/harness.config.json` → `adapters.ticketTracker`).
   - **Overview** — what was added/modified, why the change was necessary, technical details worth noting.
   - **Feature flag** — if the change is gated, name the flag and any rules around it; omit if no flag is involved.
   - **Impact** — anything notable for UX, performance, security, or maintenance; state "None" where there is no impact.
   - **Changes** — screenshots/GIFs/video for UI changes; state there's nothing to show for non-visual changes.
   - **How did you test this code?** — the verification evidence: the RED commit's failing test output and the passing run after implementation, test/build results, and any manual checks.

   The independent review required in the preconditions satisfies any self-review requirement this project's template has — confirm it happened before raising the PR. Technical prose only — no filler.

6. **Ticket status sync.** Invoke the `update-ticket-status` skill (read `.agent/skills/update-ticket-status/SKILL.md`) to move the ticket to "In Review" and post a comment with the PR URL. Skip (no-op) under the `none` adapter or if no ticket exists.

7. **Report the PR URL to the user.** In autonomous flows (`/build auto`), also enable auto-merge if this project's branch protection allows it: `gh pr merge <pr-number> --auto --merge` (pick a merge method consistent with this project's existing history on trunk — a method is required when running non-interactively).

## After the merge

Once the PR merges: invoke the `update-ticket-status` skill to move the ticket to "Done" with a comment, check out `trunk`, pull, and delete the task branch (local and remote). The next task branches from this fresh trunk.
