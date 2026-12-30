---
description: Ship the current task branch — check the tip, check harness drift, lint prose, rebase on trunk, push, open a PR, sync ticket status
---

Integrate the current branch into `trunk` following trunk-based development (see `docs/trunk-based-development.md`) and the git-workflow-and-versioning skill (read `.agent/skills/git-workflow-and-versioning/SKILL.md`).

## Preconditions

- Not on `trunk` — this command ships a task branch. If on trunk, stop. There is nothing to ship.
- Working tree is clean (`git status --porcelain`). Uncommitted changes must be committed or stashed first.
- The branch's changes have passed an **independent review** with no unresolved Critical or Required findings. A review sub-agent or a human does the review, following `.agent/skills/code-review-and-quality/SKILL.md`. If no review has happened, run the `/review` flow first — do not ship unreviewed work.

## Steps

1. **Check the branch tip.** Run this project's test and build commands (see `CLAUDE.md` → Common Commands), each through `.agent/tools/run-heavy.sh -- <command>`, because other sessions share this machine. If this project defines none, run its documented manual verification procedure instead. Check that every commit message passes this project's commit-lint check if one exists (e.g. `npx commitlint --from origin/trunk`). Repair violations before you continue — never `--no-verify`.

2. **Check for harness drift.** Run the tier-1 tool directly. A gate reads the tool, never the `audit-harness` skill's prose reading of it, because a gate has to be deterministic and mechanically checkable:
   ```bash
   base=$(git merge-base HEAD origin/trunk) && .agent/tools/audit-harness.sh --diff "$base"
   ```
   The run is diff-scoped against the merge base with the last-known `origin/trunk`, and offline. The fetch belongs to step 4, and the upstream check is `/harness-audit`'s alone. If `git merge-base` fails, the base could not be computed. The causes are no `origin/trunk` (a shallow or single-branch clone, the CI default), or no merge base with `HEAD`. Then the tool never runs and the gate has not run either. Block on that, naming the base, not the tool. Read stderr as well as the JSON. It names every state the tool declined to report, and a clean diff-scoped run says nothing about the rest of the harness.

   Only the JSON's `findings` array gates, and it holds tier 1 by construction. `tier2Findings` never gates anything, so report it and continue. **Blocking is a strict subset of auto-fixable.** Every tier-1 finding is one that `update-harness` can repair by itself, so the gate self-heals rather than wedging. Where that cannot hold, the unrepairable state is made unreachable rather than the finding relabelled. A finding that does fire still blocks. See `audit-harness`'s Ownership section: its harness-owned placeholder is the one live case and carries its route out.

   On a tier-1 finding, invoke the `update-harness` skill (read `.agent/skills/update-harness/SKILL.md`). Let it repair the findings and commit them as their own commit. Re-run the command above, and continue only once `findings` is empty. That commit must land before the rebase so the repair appears in the PR diff. Expect it to widen the PR: repairing one file pulls its counterparts into scope, which `update-harness` Step 2 covers. If a repair does not apply, stop and name the finding, the file and why — never pass silently.

   | Result | Read it as | Do |
   |---|---|---|
   | exit 0, `findings` empty | nothing to repair in this diff | continue to step 3 |
   | exit 0, `findings` non-empty | tier-1 drift — findings are data, not failure | repair, commit, re-run |
   | exit 2 | a fault the tool detected in itself. Causes: no `jq`, an unknown argument, an unusable `--diff` base, no git repository, or a project directory that is missing or cannot be entered | block, naming which |
   | exit 127 | nothing to run — an install with no `.agent/tools/audit-harness.sh` | block, naming it |
   | exit 128, or 1 from a `git merge-base` with no common ancestor | the base above was never produced, so the tool was never invoked | block, naming the base, per this step's merge-base note above |
   | any other non-zero | a fault the tool did not detect — it exits with that command's status, 1 among them | block, naming it |

   Every non-zero row is an audit that did **not** run, not one that passed. Nothing may be repaired on the strength of a run that did not happen.

3. **Lint prose with the ASD-STE100 linter.** This step is separate from the drift gate in step 2. Its findings never go into `audit-harness.sh` or into the `findings` array. The gate invariant forbids that: `update-harness` cannot rewrite prose, so a prose finding is not auto-fixable. The session that runs `/ship` rewrites the text instead.

   The step lints these paths, and no others:
   - each Markdown file under `docs/` that the branch adds or changes, at any depth. This includes `docs/specs/` and `docs/intent/`.
   - `CLAUDE.md`, if the branch changes it.

   The step skips a file that the branch deletes, because no file remains to lint. It lints each listed file whole, but it blocks only on hard violations that the branch adds. A file that exists at the merge base gets a baseline: its hard count at the base. A new file, or a renamed file, gets a baseline of 0. So the first edit to an old doc does not have to clear the old findings, and a new doc must be clean.

   List the files, then run the linter on each one with its baseline. The subshell keeps each `exit` out of your own shell:
   ```bash
   (
   base=$(git merge-base HEAD origin/trunk) || exit 128
   lint="${STE_LINT:-$HOME/.claude/skills/asd-ste100/scripts/ste-lint.py}"
   test -f "$lint" || exit 2
   status=0
   for f in $(git diff --name-only --diff-filter=d "$base" HEAD -- 'docs/*.md' CLAUDE.md); do
     old=0
     if git cat-file -e "$base:$f" 2>/dev/null; then
       old=$(git show "$base:$f" | python3 "$lint" --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["hard_count"])') || exit 3
     fi
     echo "== $f (baseline $old)"
     python3 "$lint" --baseline "$old" "$f" || status=$?
   done
   exit $status
   )
   ```

   The `asd-ste100` skill (read `.agent/skills/asd-ste100/SKILL.md`) describes the linter and the `STE_LINT` override. Put the list of files in your report, so the reader sees what the step linted. Do not call the linter with no file, because it then reads stdin.

   | Result | Read it as | Do |
   |---|---|---|
   | the list is empty | no prose in scope | say so, name the two paths above, and continue to step 4 |
   | exit 128: `git merge-base` fails | the base was never produced | block, naming the base, as in step 2 |
   | exit 2: `test -f` fails | no linter at that path | block. Name the path and give the install command below |
   | exit 0 | no file is over its baseline | report the advisory count and each baseline. Continue to step 4 |
   | exit 1, and a summary shows `H hard, baseline B` with H more than B | the branch added hard violations | rewrite the text and commit. Then run this step again |
   | exit 3, or another result, such as a traceback | a fault in the run | block, naming it |

   The install command comes from the linter's README:
   ```bash
   git clone https://github.com/danyuchn/asd-ste100-skill ~/.claude/skills/asd-ste100
   ```

   To clear a hard violation, rewrite the sentence. Keep every fact, condition, and scope limit. Use only the baseline that the loop computes. Do not raise it and do not use `--disable`. To clear an old finding in a file that you edit is welcome, but not required. Advisory findings never block. Commit the rewrites as their own `docs:` commit before the rebase, so they appear in the PR diff. If a rewrite changes a doc's frontmatter `description`, update its `docs/index.md` bullet to match. Then run step 2 again. A missing linter is a block, never a silent pass.

4. **Rebase onto the latest trunk.**
   ```bash
   git fetch origin
   git rebase origin/trunk
   ```
   Never merge trunk into the branch. If the rebase picked up new trunk commits, or step 2 or step 3 committed a change, re-run the tests and build from step 1.

5. **Push.**
   ```bash
   git push -u origin HEAD
   ```
   Use `--force-with-lease` only if the branch was already pushed before the rebase.

6. **Open the PR against trunk.** This repo may have a PR template (`.github/pull_request_template.md` or similar). If it has one, build the body from it, write it to a scratch file, and pass it with `--body-file`. The `gh` CLI does not apply a template automatically:
   ```bash
   gh pr create --base trunk --title "<type>(<scope>): <lowercase subject>" --body-file <scratch-file>
   ```
   If this repo has no PR template, write a short body covering:
   - **Ticket** — link the ticket, if one exists (see `.agent/harness.config.json` → `adapters.ticketTracker`).
   - **Overview** — what was added or modified, why the change was necessary, technical details worth noting.
   - **Feature flag** — if the change is gated, name the flag and any rules around it. Omit this item if no flag is involved.
   - **Impact** — anything notable for UX, performance, security, or maintenance. State "None" where there is no impact.
   - **Changes** — screenshots/GIFs/video for UI changes. State there's nothing to show for non-visual changes.
   - **How did you test this code?** — the verification evidence. Include the RED commit's failing test output and the passing run after implementation, test/build results, and any manual checks.

   The independent review in the preconditions satisfies any self-review requirement in this project's template. Check that the review happened before you raise the PR. Technical prose only — no filler.

7. **Ticket status sync.** Invoke the `update-ticket-status` skill (read `.agent/skills/update-ticket-status/SKILL.md`) to move the ticket to "In Review" and post a comment with the PR URL. Skip (no-op) under the `none` adapter or if no ticket exists.

8. **Report the PR URL to the user.** In autonomous flows (`/build auto`), also enable auto-merge if this project's branch protection allows it: `gh pr merge <pr-number> --auto --merge`. Pick a merge method consistent with this project's existing history on trunk. A non-interactive run requires a method.

## After the merge

Once the PR merges, invoke the `update-ticket-status` skill to move the ticket to "Done" with a comment. Then check out `trunk`, pull, and delete the task branch (local and remote). The next task branches from this fresh trunk.
