---
type: Guide
title: AI Workflow
description: How the .agent/ skills, commands, and hooks work together to drive AI-assisted development from spec to shipped PR.
tags: [guide, workflow, agent]
timestamp: 2026-11-10T00:00:00Z
---

# AI Workflow

A guide for developers new to this repo's AI setup. It explains what lives in `.agent/`, how the assistant discovers what to do, and the lifecycle that carries a feature from an idea to a merged PR on trunk.

- [What the AI setup is](#what-the-ai-setup-is)
- [How the assistant decides what to do](#how-the-assistant-decides-what-to-do)
- [The lifecycle](#the-lifecycle)
- [Slash commands](#slash-commands)
- [The build loop: manager and sub-agents](#the-build-loop-manager-and-sub-agents)
- [Skills reference](#skills-reference)
- [Hooks](#hooks)
- [A worked example](#a-worked-example)
- [Rules that always apply](#rules-that-always-apply)

## What the AI setup is

All AI behaviour is configured in `.agent/`. It has four parts:

| Folder | Contents | Purpose |
|--------|----------|---------|
| `.agent/skills/` | One `SKILL.md` per skill | Reusable workflows the assistant follows — spec writing, planning, TDD, review, git, docs |
| `.agent/commands/` | One `.md` per slash command | Entry points (`/spec`, `/plan`, `/build`, `/test`, `/review`, `/ship`, plus the cross-cutting `/harness-audit`) that orchestrate skills |
| `.agent/hooks/` | Shell scripts | Automatic behaviour: injecting the meta-skill at session start, blocking dangerous commands |
| `.agent/tools/` | Shell scripts | Deterministic checks a command or skill runs on demand — the harness-drift audit behind `/ship`'s gate and `/harness-audit`, the manifest generator a maintainer runs at release, and the upgrade classifier behind `upgrade-harness` |

A **skill** is a written process (e.g. "write a failing test first, then implement"). A **command** is a task-level workflow that invokes one or more skills in sequence. You trigger commands; the assistant selects skills.

Skills are surfaced through `.claude/` stubs so they appear as slash commands and `Skill` invocations (opencode reads the same stubs natively, and gets the lifecycle commands through `.opencode/commands/` stubs), but the source of truth for every workflow is the `SKILL.md` under `.agent/skills/`.

## How the assistant decides what to do

Two mechanisms route work to the right skill:

1. **Session-start injection.** The `session-start.sh` hook loads the `using-agent-skills` meta-skill into every new session. That meta-skill contains a discovery flowchart mapping a task ("something broke", "reviewing code", "writing docs") to the skill that handles it.
2. **The skills index.** `.agent/skills/INDEX.md` lists every skill with a trigger phrase and path. Before answering, planning, or editing, the assistant reads this index and loads the matching `SKILL.md` — this is the **mandatory preflight** defined in `CLAUDE.md`.

The result: the assistant states which skill it is applying (or that none applies) before it starts, so its process is always visible.

## The lifecycle

A complete feature moves through these phases. Not every task needs every phase — a bug fix might only touch Verify and Review.

```
Define  →  Plan  →  Build  →  Verify  →  Review  →  Ship
 /spec     /plan    /build    /test     /review    /ship
```

| Phase | What happens |
|-------|--------------|
| **Define** | Interview the user, write a structured spec, save it as a ticket (or local file, under the `none` adapter) |
| **Plan** | Break the spec into small, ordered, independently verifiable tasks; push one ticket per task (or write the plan to a local file) |
| **Build** | For each task: branch, write a failing test, implement, review, open a PR to trunk |
| **Verify** | Test-driven loop — failing test first, then make it pass; Prove-It pattern for bugs |
| **Review** | Independent five-axis review before code enters trunk |
| **Ship** | Check the harness for drift and repair what blocks, rebase on trunk, push, open PR, sync ticket status |

With a ticket tracker configured (`.agent/harness.config.json` → `adapters.ticketTracker`), the tracker holds the plan of record and the spec ticket's ID threads through the commands so `/build` can fetch its task list. With no tracker configured (`none`), the plan document itself is the record.

## Slash commands

| Command | Phase | What it runs |
|---------|-------|--------------|
| `/spec` | Define | spec-driven-development, grounded by fetch-ticket-spec; saves the spec via create-ticket |
| `/plan` | Plan | planning-and-task-breakdown; pushes task cards via create-task-cards and reports the ticket ID |
| `/build [auto] [ticketId]` | Build | the manager loop — per task: branch off trunk, implementation sub-agent (TDD), independent review sub-agent, PR to trunk |
| `/test` | Verify | test-driven-development (Prove-It pattern for bugs) |
| `/review` | Review | code-review-and-quality five-axis review |
| `/ship` | Ship | verify → harness-drift gate (diff-scoped, offline; tier-1 findings repaired via update-harness and committed before the rebase) → rebase → push → PR to trunk → ticket status sync |
| `/harness-audit` | Cross-cutting | audit-harness over the whole repo, both tiers reported separately, including the upstream check `/ship` must not run; repairs are offered, never applied unasked |

`/build` has two modes:

- **`/build`** — implement the *next* pending task, ship its PR, then stop. One slice at a time.
- **`/build auto`** — one approval up front, then implement *every* task without stopping between them. It removes the human stepping *between* tasks, not the per-task test loop or review.

## The build loop: manager and sub-agents

`/build` does not write code directly. The main session acts as a **manager** that orchestrates, verifies, and coordinates — it delegates the actual work to fresh sub-agents so each starts from a clean, task-scoped context.

For each task the manager:

1. **Branches** off the latest trunk (never commits to trunk directly) and moves the ticket to "In Progress" (if a tracker is configured).
2. **Delegates implementation** to a sub-agent that runs the full test-driven loop on its own:
   - query `docs/` for relevant patterns and impact radius
   - write a failing test and commit it alone (RED), so the failing state is checkout-able
   - implement the minimum to pass (GREEN), then refactor while green
   - run the project's full test suite and build
   - return a structured report: files changed, RED commit hash + failing output, implementation commit hash, test/build results
3. **Delegates review** to a *separate* sub-agent with fresh context — never the author. It runs the five-axis review (correctness, readability, architecture, security, performance) and labels findings Critical / Required / Optional / Nit. Critical and Required findings block progress and go back for a fix.
4. **Verifies the reports** — confirms the commits exist and are ordered RED → implementation, that the RED commit touches only test files, and that tests and build actually passed. Reports are not taken on faith.
5. **Ships** — check the harness for drift and repair what blocks, rebase on trunk, push, open a PR, move the ticket to "In Review". The task is integrated when its PR *merges*, not when the commit lands on the branch.

Using one sub-agent per task keeps context clean and enforces the separation between the author of code and its reviewer.

## Skills reference

| Skill | One-line summary |
|-------|-----------------|
| asd-ste100 | Apply STE writing principles to every response and all new or edited English prose |
| interview-me | Surface what the user actually wants before any plan, spec, or code exists |
| spec-driven-development | Requirements and acceptance criteria before code |
| fetch-ticket-spec | Load an existing spec into context |
| planning-and-task-breakdown | Decompose into small, verifiable tasks |
| create-ticket / create-task-cards | Push the spec and task cards to the configured ticket tracker (no-op under `none`) |
| incremental-implementation | Thin vertical slices, test each before expanding |
| source-driven-development | Verify against official docs before implementing |
| context-engineering | Load the right context at the right time |
| scaffold-module | Scaffold and register a new module/unit (adapter-dispatched) |
| query-docs | Load project conventions before coding |
| test-driven-development | Failing test first, then make it pass |
| debugging-and-error-recovery | Reproduce → localize → fix → guard |
| code-review-and-quality | Five-axis review with quality gates |
| git-workflow-and-versioning | Atomic commits, short-lived branches, PR to trunk (adapter-dispatched) |
| update-ticket-status | Move the ticket through In Progress → In Review → Done (no-op under `none`) |
| update-docs | Document the why, not just the what |
| audit-harness | Read-only harness-drift check in two tiers — `/ship`'s gate for this diff, `/harness-audit` for the whole repo |
| update-harness | Apply and commit tier-1 harness repairs; tier 2 is reported and written only on an explicit yes |
| upgrade-harness | Pull a newer harness release from `templateOrigin` — pristine files auto-update, edited ones go to a human, project-owned files are never touched |
| using-agent-skills | The meta-skill governing skill discovery |

Full detail lives in each skill's `SKILL.md` under `.agent/skills/`, indexed by `.agent/skills/INDEX.md`.

## Hooks

`.agent/hooks/` holds scripts that run automatically. `.agent/tools/` holds the scripts a command or skill runs deliberately — listed here alongside them because both are the harness's executable half, but nothing invokes a tool on its own:

| Hook | When | What it does |
|------|------|--------------|
| `session-start.sh` | New session | Injects the `using-agent-skills` meta-skill so the discovery flowchart is always available (requires `jq` on PATH) |
| `block-rm.sh` | Before any Bash command | Denies any recursive-and-forced `rm` (e.g. `rm -rf`) in any flag form or wrapper, as a safety backstop |
| `block-cli.sh` | Before any Bash command | Denies any CLI tool listed in `.agent/harness.config.json`'s `blockedCliTools` array; empty by default, so it no-ops unless configured |
| `.agent/tools/audit-harness.sh` | On demand, never automatically | The deterministic tier-1 drift checks. `/ship`'s step-2 gate runs it diff-scoped against the merge base; `/harness-audit` runs it over the whole repo. Findings are data, not failure — it exits 0 whether or not it found anything (requires `jq` on PATH) |
| `.agent/tools/gen-manifest.sh` | On demand, by a **template maintainer** at release | Writes `.agent/harness-manifest.json` — a sha256 per harness-owned file, which is what lets a later upgrade tell a file this project edited from one the template changed. `--check` recomputes and compares, so a manifest left stale fails loudly instead of silently degrading every upgrade into a manual merge. Not run in an installed project (requires `jq` and `sha256sum` on PATH) |
| `.agent/tools/upgrade-plan.sh` | On demand, by the `upgrade-harness` skill | Classifies every harness-owned file against the local manifest and a newer template checkout: safe to auto-update, needs a human merge, new, deliberately absent, or gone upstream. Read-only and offline — the clone belongs to the skill, so every tool here stays network-free (requires `jq` and `sha256sum` on PATH) |
| `.agent/tools/run-heavy.sh` | For each full test suite, type check, and build | Runs one heavy command at a time on this machine, across sessions and projects, and only when enough memory is free. A machine can allow more at the same time, with `HARNESS_HEAVY_RUNS` in its own `~/.config/agent-heavy.conf`. `--alone` runs a command with nothing beside it. `--status` says who runs now |

## A worked example

Building a new feature end to end:

```
/spec     → interview, produce a spec, save it as a ticket (or local file)
/plan     → break the spec into ordered tasks, push a ticket per task,
            report the spec ticket's ID
/build    → implement the next task: branch, TDD via a sub-agent,
            independent review, PR to trunk (repeat per task)
            — or /build auto <ticketId> to run the whole plan after one approval
```

Fixing a bug is shorter — `/test` (Prove-It: a failing test that reproduces the bug first) → `/review` → `/ship`.

## Rules that always apply

These hold across every skill and command:

- **Surface assumptions** before implementing anything non-trivial.
- **Manage confusion actively** — stop and ask rather than guessing on conflicting requirements.
- **Push back when warranted** — honest technical disagreement over false agreement.
- **Enforce simplicity** — prefer the boring, obvious solution; resist overcomplicating.
- **Maintain scope discipline** — touch only what the task requires; don't refactor or delete adjacent code without approval.
- **Verify, don't assume** — a task is complete only when there is evidence (passing tests, build output).

See [Documentation System](/docs/documentation-system.md) for how these docs are structured, and [Trunk-Based Development](/docs/trunk-based-development.md) for the integration model the ship flow follows.
