---
description: Implement tasks incrementally — branch, test, review, ship a PR to trunk per task. Add "auto" to run the whole plan in one approved pass.
---

Follow the incremental-implementation skill (read `.agent/skills/incremental-implementation/SKILL.md`) alongside the test-driven-development skill (read `.agent/skills/test-driven-development/SKILL.md`). Integration follows trunk-based development (see `docs/trunk-based-development.md`): every task lands on trunk through its own short-lived branch and small PR.

## Modes

- **`/build`** — implement the *next* pending task, ship its PR, then stop (careful, one slice at a time).
- **`/build auto`** — get a single approval, then implement *every* task without stopping between them. Requires an approved task list — run `/plan` first if one doesn't exist.

`$ARGUMENTS` selects the mode:
- `auto <ticketId>` or `all <ticketId>` → autonomous mode: spec and tasks (as children, if nested) from that ticket
- `auto` or `all` with no ticket ID → autonomous mode using the spec ticket's ID from the session context if a tracker is configured, otherwise using the local plan document from `/plan`
- a bare `<ticketId>` → **ticket mode**: fetch the plan from that ticket (see "Resolving the task list" below), then run as single-task mode
- empty → single-task mode. If a ticket tracker is configured, use the spec ticket's ID from session context (ask the user if unavailable). Otherwise, read the local plan document produced by `/plan`.

Note: autonomous mode is not faster *per task* — it runs the same test-driven loop — it only removes the human stepping *between* tasks.

## The machine is shared

Before the first task, run `.agent/tools/run-heavy.sh --status`. If the machine is busy, tell the user in one line, and go on with work that is not heavy.

You, the manager, run the full suite, the build, and an end-to-end run. A sub-agent never starts one, also not in the queue. Do one broad run after the finished tasks are joined. The review does not repeat it.

A sub-agent runs the tests of the files that it changed, by name. It can also run a type check. Each heavy command, also yours, goes through `.agent/tools/run-heavy.sh -- <command>`. For the rule, see "Check the Machine Before a Heavy Command" in `.agent/skills/incremental-implementation/SKILL.md`. Put both rules in the brief of each sub-agent, because it does not read this file. Exit code 75 means that the command did not run. It is a blocker to report, not a pass and not a reason to skip the queue.

## Resolving the task list

If `.agent/harness.config.json` → `adapters.ticketTracker` is `none`: the task list is the plan document `/plan` produced (or wrote to). Read it directly — there's no ticket ID to resolve.

If a tracker is configured: invoke the `fetch-ticket-spec` skill (read `.agent/skills/fetch-ticket-spec/SKILL.md`) with the ticket ID. Its adapter covers resolving a nested task list under a parent spec ticket, if this project nests tasks that way (see the `favro` adapter for an example). If no task list is found, stop and tell the user to run `/plan` first.

## Task selection

A task is **pending** only if it isn't marked complete in the plan (or its ticket isn't in a "Done"-equivalent column). When the next pending task's PR is open but unmerged, check it (`gh pr view <url> --json state,mergedAt`):

- **Merged** → invoke the `update-ticket-status` skill to move it to "Done" (no-op under the `none` adapter), then consider the next task.
- **Open** → the task is awaiting merge. Stop and report the PR URL rather than building dependent work on top of an unintegrated branch.

## Default: one task

You act as the **manager**: you select the task, sync ticket status, delegate the implementation to a task sub-agent, delegate the review to a *separate* review sub-agent, verify what they report back, ship the PR, and record the result. You do not write the test, implementation, or review yourself — your responsibilities are orchestration, verification, and coordination.

Pick the next pending task from the plan. Then:

0. **Isolation guard.** Follow the git-workflow-and-versioning skill (read `.agent/skills/git-workflow-and-versioning/SKILL.md`) for how this project isolates task work — its configured adapter may provide worktree-per-task isolation (so tasks can build in parallel without fighting over the working tree) or may rely on a plain branch in the primary checkout (in which case tasks run one at a time). Either way:
   - The primary checkout must be clean before starting. Run `git status --porcelain`; if dirty, stop and ask the user to commit or stash.
   - Create the task's branch off fresh trunk (`git fetch origin trunk` first), named per the git-workflow-and-versioning skill's branch-naming convention.
   - Never commit to trunk directly; never reuse a branch (or worktree, if applicable) across tasks.
1. **Ticket sync — load task.** If a tracker is configured and task tickets exist, fetch this task's ticket to confirm the acceptance criteria match the local plan, then invoke the `update-ticket-status` skill to move it to "In Progress" with a `"Work started."` comment. Skip (no-op) under the `none` adapter or if no ticket exists for this task.
2. Read the task's acceptance criteria.
3. **Delegate the task to an implementation sub-agent.** Launch a fresh sub-agent (via the Agent tool) scoped to this one task, passing it the task title and acceptance criteria as its context. Instruct the sub-agent to run the full test-driven loop for this task on its own:
   - Invoke the `query-docs` skill to check `docs/` for patterns and conventions relevant to the task. If the `query-graphify` skill is enabled (see `.agent/harness.config.json` → `optionalSkills.graphify`), invoke it with key terms from the task to surface connected components, impact radius, and any god nodes the change touches. Use these to load the relevant existing code, types, and examples.
   - Write a failing test for the expected behavior (RED). **Capture the failing test output and commit the test on its own** — `test(<scope>): failing test for <behavior>` — so the RED state is a checkout-able commit. (This one commit is allowed to have a failing test; the branch tip must be green before shipping.)
   - **Doc-only tasks are exempt from RED.** If the task changes only documentation, prose, or static configuration with no executable behavior — the case the test-driven-development skill's own "When NOT to use" covers — there is nothing a test can assert, and a fabricated test is worse than none. Skip the RED commit and instead satisfy the task's written acceptance criteria, recording the evidence for each. Judge this by what the task changes, not by file extension: a shell script, template, or config file that *does* something executable is not doc-only.
   - Implement the minimum code to pass the test (GREEN).
   - Refactor while keeping the tests green (REFACTOR).
   - Run the tests of the files that you changed, by name. Run at most a type check of the project, through `.agent/tools/run-heavy.sh -- <command>`. Do not run the full suite, the build, or an end-to-end run. The manager does one broad run after the join.
   - If this project defines no test command, use its documented manual verification procedure. Say in the report which steps you ran. Never report a suite as passed when it did not run.
   - Commit the implementation following the git-workflow-and-versioning skill: conventional commit type, lowercase subject, staging only the files this task touched (never `git add -A`).
   - Return a structured report: files changed, tests added, **the RED commit hash with its captured failing output**, the implementation commit hash, the test files that ran with their results, what did not run, and any deviations from the acceptance criteria or blockers hit.

   Use one sub-agent per task so each starts from a clean, task-scoped context. If the sub-agent cannot make a test pass or the type check fails without an obvious fix, it stops and reports the blocker rather than guessing — you then follow the debugging-and-error-recovery skill (read `.agent/skills/debugging-and-error-recovery/SKILL.md`).
4. **Independent review.** Launch a *separate* review sub-agent with fresh context — never the sub-agent that wrote the code (authors are blind to their own assumptions). Give it the task's acceptance criteria and the branch diff (`git diff trunk...HEAD`), and instruct it to follow the code-review-and-quality skill (read `.agent/skills/code-review-and-quality/SKILL.md`): five-axis review against the acceptance criteria and the conventions surfaced by `query-docs`, findings labelled Critical / Required / Optional / Nit. The review sub-agent does not run the full suite, the build, or an end-to-end run. It can run a few named test files to prove a finding.
   - Critical or Required findings go back to the implementation sub-agent to fix (as a follow-up commit or amend), then the review sub-agent re-reviews the updated diff. Do not proceed while a Critical or Required finding is unresolved.
5. **Verify the reports.** Confirm both commits exist and are ordered RED → implementation, that the RED commit touches only test files (`git show <red-sha> --stat`), and that the acceptance criteria are met. Then run the full suite and the build yourself, each through `.agent/tools/run-heavy.sh -- <command>`. The commands are in `CLAUDE.md` → Common Commands. When more tasks end at about the same time, join their branches first, and do one broad run for all of them. If no commit came after it, this run is also the check of the tip in step 1 of `ship.md`. For a doc-only task claiming the RED exemption above, verify the exemption actually holds — inspect the diff and confirm nothing executable changed — then verify each acceptance criterion against the evidence reported. The exemption removes the RED commit, not the verification. When in doubt, check out the RED commit and run the test — it must fail there. Do not take the reports on faith — check the commit and, if anything looks off, inspect the diff or run the named tests again. If verification fails, send the sub-agent back with the specific gap, or take over via the debugging-and-error-recovery skill.
6. **Ship the task.** Follow `.agent/commands/ship.md`: verify the tip, run its step-2 harness-drift gate (diff-scoped and offline — a tier-1 finding is repaired and committed before the rebase, so the fix lands in the PR diff), rebase on trunk, push, open a PR against trunk, and move the ticket to "In Review" with the PR URL. The task is integrated when its PR merges — not when the commit lands on the branch.
7. Mark the task complete in the local plan (and, if a tracker is configured, confirm the ticket reflects it) and stop.

## Autonomous: the whole plan (`/build auto [ticketId]`)

Use this once an approved plan exists (a local plan document, or a spec ticket with nested task tickets) and you want to collapse plan + build into one run. It removes the manual stepping between tasks — **not** the verification or the review. You remain the **manager** throughout: each task is delegated to its own implementation sub-agent, independently reviewed by its own review sub-agent, and shipped as its own PR to trunk. Every task still earns a passing test, its own branch, and its own PR.

1. **Resolve the spec and task list** per "Resolving the task list" above. If the spec or task list can't be found, stop and tell the user.
2. **Establish a clean baseline.** Run `git status --porcelain` — if there are uncommitted changes, stop and ask the user to commit or stash them. Check out trunk and pull the latest. Every task branches from fresh trunk; per-task branches must not absorb unrelated local work, or the clean-rollback guarantee breaks.
3. **Single checkpoint.** Present the full task list and wait for an unambiguous affirmative (e.g. "approve", "go", "yes"). Treat hedged responses ("looks reasonable", "I guess") as **not** approved. This is the only human gate — after approval, run autonomously.
4. **Execute every task in dependency order.** Use each task's declared dependencies; if they aren't explicit, execute in the order the list provides them. For each task, run the full default loop above (isolation guard → ticket load → implementation sub-agent RED → GREEN → REFACTOR → named tests → commit → independent review → verify reports → broad run → ship PR). Then:
   - Enable auto-merge on the PR if this project's branch protection allows it: `gh pr merge <pr-number> --auto --merge` (pick a merge method consistent with this project's existing history on trunk — a method is required when running non-interactively). CI and branch protection gate the merge.
   - **Wait for the PR to merge before starting a task that depends on it** (poll `gh pr view <pr-number> --json state,mergedAt`). After merge: invoke the `update-ticket-status` skill to move it to "Done", then remove that task's worktree if one was used (per the git-workflow-and-versioning skill's configured adapter).
   - **Independent tasks do not serialize, if this project's git-workflow-and-versioning adapter provides worktree isolation.** Tasks with no dependency edge between them can then build concurrently: create a worktree per task off the latest trunk and launch their implementation sub-agents in parallel (multiple Agent calls in one message). You remain the single manager coordinating many worktrees. Only dependency edges force ordering — a dependent task's worktree branches from trunk *after* its prerequisite's PR has merged. Under the `plain` git-workflow adapter (no worktree tooling), run tasks one at a time instead — a single working tree can only have one branch checked out.
   - Bound the fan-out to a sane number of concurrent worktrees when parallelizing; prefer a handful in flight over launching the entire plan at once. Run `.agent/tools/run-heavy.sh --status` before you add one. With no room, start no new sub-agent until a running one ends. The sub-agents write code in parallel, and `run-heavy.sh` puts their type checks and your broad run in a queue.
   - **Ticket-tracker interactions must not wait on a human in auto mode.** When a column-name match is ambiguous, take the exact case-insensitive match; if none exists, treat it as a blocker — stop and report (as in step 5), never wait silently.
   - If the merge is blocked (failing CI, required human review, auto-merge disallowed), stop and report the PR URL and the blocker. After the user resolves or merges it, they re-invoke `/build auto` — it resumes from the next pending task.
   - Rollback is per task: close the PR or revert its merge commit; no other task's work is entangled with it.
5. **Stop and ask the user** (do not push through) when:
   - a test can't be made to pass or the build breaks without an obvious fix → follow the debugging-and-error-recovery skill
   - the spec is ambiguous, or a task needs a decision the spec doesn't cover
   - a task is high-risk or irreversible — auth/permission changes, destructive data migrations, payments, deletions, deploys, anything touching secrets, **or anything you can't undo by reverting a merge commit** → get explicit human sign-off before continuing
6. **Summarize at the end:** tasks completed, tests added, PRs opened/merged, and anything skipped, flagged, or left for the user.

If any step fails, follow the debugging-and-error-recovery skill (read `.agent/skills/debugging-and-error-recovery/SKILL.md`).
