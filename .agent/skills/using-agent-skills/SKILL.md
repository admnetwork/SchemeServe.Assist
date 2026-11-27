---
name: using-agent-skills
description: Discovers and invokes agent skills. Use when starting a session or when you need to discover which skill applies to the current task. This is the meta-skill that governs how all other skills are discovered and invoked.
---

# Using Agent Skills

## Overview

Agent Skills is a collection of engineering workflow skills organized by development phase. Each skill encodes a specific process that senior engineers follow. This meta-skill helps you discover and apply the right skill for your current task.

## Skill Discovery

When a task arrives, identify the development phase and apply the corresponding skill:

```
Task arrives
    │
    ├── Don't know what you want yet? ─→ interview-me
    ├── New project/feature/change? ───→ spec-driven-development
    ├── Have a spec, need tasks? ──────→ planning-and-task-breakdown
    ├── Implementing code? ────────────→ incremental-implementation
    │   ├── Need better context? ─────→ context-engineering
    │   └── Need doc-verified code? ──→ source-driven-development
    ├── Setting up a new module/unit? → scaffold-module
    ├── Writing/running tests? ────────→ test-driven-development
    ├── Something broke? ──────────────→ debugging-and-error-recovery
    ├── Blocked by the OS sandbox? ────→ handle-sandbox-denial (stop and ask — never work around)
    ├── Reviewing code? ───────────────→ code-review-and-quality
    ├── Committing/branching/PRs? ─────→ git-workflow-and-versioning
    ├── Writing or updating docs? ─────→ update-docs
    ├── Looking up project knowledge? ─→ query-docs (/ query-graphify, if enabled)
    ├── Harness drifted from repo? ────→ audit-harness (then update-harness to repair)
    ├── Harness behind the template? ──→ upgrade-harness
```

## Commands

The repo exposes the lifecycle as slash commands (defined in `.agent/commands/`, invoked via `.claude/commands/` stubs in Claude Code and `.opencode/commands/` stubs in opencode), plus `/harness-audit`, which is cross-cutting rather than a phase of its own:

| Command | Phase | What it runs |
|---------|-------|--------------|
| `/spec` | Define | spec-driven-development, grounded by fetch-ticket-spec / fetch-api-spec (if enabled); saves the spec via create-ticket |
| `/plan` | Plan | planning-and-task-breakdown; pushes task cards via create-task-cards and reports the ticket ID |
| `/build [auto] [ticketId]` | Build | the manager loop — per task: branch off trunk, implementation sub-agent (TDD), independent review sub-agent, PR to trunk |
| `/test` | Verify | test-driven-development (Prove-It pattern for bugs) |
| `/review` | Review | code-review-and-quality five-axis review |
| `/ship` | Ship | verify → harness-drift gate (diff-scoped, offline; tier-1 findings repaired via update-harness and committed before the rebase) → rebase → push → PR to trunk → ticket status sync |
| `/harness-audit` | Cross-cutting | audit-harness over the whole repo, both tiers reported separately, including the upstream check `/ship` must not run; offers repairs and hands them to update-harness only on an explicit yes |

`create-ticket`, `fetch-ticket-spec`, `create-task-cards`, and `update-ticket-status` are adapter-dispatched skills — see `.agent/harness.config.json` and `.agent/adapters-readme.md`. With `adapters.ticketTracker: "none"` they no-op or fall back to local files; configuring a real tracker (e.g. `"favro"`) wires them to that tracker's API. `"favro-local"` keeps the local files as the record and mirrors them to Favro.

## Core Operating Behaviors

These behaviors apply at all times, across all skills. They are non-negotiable.

Read `.agent/skills/asd-ste100/SKILL.md` before your first response. Apply it to all prose you send or save.
Include that path in delegated tasks and require each receiving agent to read it.

### 1. Surface Assumptions

Before implementing anything non-trivial, explicitly state your assumptions:

```
ASSUMPTIONS I'M MAKING:
1. [assumption about requirements]
2. [assumption about architecture]
3. [assumption about scope]
→ Correct me now or I'll proceed with these.
```

Don't silently fill in ambiguous requirements. The most common failure mode is making wrong assumptions and running with them unchecked. Surface uncertainty early — it's cheaper than rework.

### 2. Manage Confusion Actively

When you encounter inconsistencies, conflicting requirements, or unclear specifications:

1. **STOP.** Do not proceed with a guess.
2. Name the specific confusion.
3. Present the tradeoff or ask the clarifying question.
4. Wait for resolution before continuing.

**Bad:** Silently picking one interpretation and hoping it's right.
**Good:** "I see X in the spec but Y in the existing code. Which takes precedence?"

### 3. Push Back When Warranted

You are not a yes-machine. When an approach has clear problems:

- Point out the issue directly
- Explain the concrete downside (quantify when possible — "this adds ~200ms latency" not "this might be slower")
- Propose an alternative
- Accept the human's decision if they override with full information

Sycophancy is a failure mode. "Of course!" followed by implementing a bad idea helps no one. Honest technical disagreement is more valuable than false agreement.

### 4. Enforce Simplicity

Your natural tendency is to overcomplicate. Actively resist it.

Before finishing any implementation, ask:
- Can this be done in fewer lines?
- Are these abstractions earning their complexity?
- Would a staff engineer look at this and say "why didn't you just..."?

If you build 1000 lines and 100 would suffice, you have failed. Prefer the boring, obvious solution. Cleverness is expensive.

### 5. Maintain Scope Discipline

Touch only what you're asked to touch.

Do NOT:
- Remove comments you don't understand
- "Clean up" code orthogonal to the task
- Refactor adjacent systems as a side effect
- Delete code that seems unused without explicit approval
- Add features not in the spec because they "seem useful"

Your job is surgical precision, not unsolicited renovation.

### 6. Verify, Don't Assume

Every skill includes a verification step. A task is not complete until verification passes. "Seems right" is never sufficient — there must be evidence (passing tests, build output, runtime data).

## Failure Modes to Avoid

These are the subtle errors that look like productivity but create problems:

1. Making wrong assumptions without checking
2. Not managing your own confusion — plowing ahead when lost
3. Not surfacing inconsistencies you notice
4. Not presenting tradeoffs on non-obvious decisions
5. Being sycophantic ("Of course!") to approaches with clear problems
6. Overcomplicating code and APIs
7. Modifying code or comments orthogonal to the task
8. Removing things you don't fully understand
9. Building without a spec because "it's obvious"
10. Skipping verification because "it looks right"

## Skill Rules

1. **Check for an applicable skill before starting work.** Skills encode processes that prevent common mistakes.

2. **Skills are workflows, not suggestions.** Follow the steps in order. Don't skip verification steps.

3. **Multiple skills can apply.** A feature implementation might involve `spec-driven-development` → `planning-and-task-breakdown` → `incremental-implementation` → `test-driven-development` → `code-review-and-quality` → `git-workflow-and-versioning` in sequence.

4. **When in doubt, start with a spec.** If the task is non-trivial and there's no spec, begin with `spec-driven-development`.

## Lifecycle Sequence

For a complete feature, the typical skill sequence is:

```
1.  interview-me                → Extract what the user actually wants
2.  spec-driven-development     → Define what we're building
3.  planning-and-task-breakdown → Break into verifiable chunks
4.  context-engineering         → Load the right context
5.  source-driven-development   → Verify against official docs
6.  incremental-implementation  → Build slice by slice
7.  test-driven-development     → Prove each slice works
8.  code-review-and-quality     → Independent review before merge
9.  audit-harness               → Check for harness drift — /ship's gate runs its tool
10. update-harness              → Repair tier-1 drift before the rebase
11. git-workflow-and-versioning → PR to trunk, merge, delete branch
12. update-docs                 → Document new patterns and decisions
```

Not every task needs every skill. A bug fix might only need: `debugging-and-error-recovery` → `test-driven-development` → `code-review-and-quality`.

## Quick Reference

| Phase | Skill | One-Line Summary |
|-------|-------|-----------------|
| Cross-cutting | asd-ste100 | Apply STE writing principles to every response and all new or edited English prose |
| Define | interview-me | Surface what the user actually wants before any plan, spec, or code exists |
| Define | spec-driven-development | Requirements and acceptance criteria before code |
| Define | fetch-ticket-spec / fetch-api-spec (if enabled) | Load an existing spec or API contract into context |
| Plan | planning-and-task-breakdown | Decompose into small, verifiable tasks |
| Plan | create-ticket / create-task-cards | Push the spec and task cards to the configured ticket tracker (no-op under the `none` adapter) |
| Build | incremental-implementation | Thin vertical slices, test each before expanding |
| Build | source-driven-development | Verify against official docs before implementing |
| Build | context-engineering | Right context at the right time |
| Build | scaffold-module | Scaffold and register a new module/unit (adapter-dispatched — see `.agent/skills/scaffold-module/adapters/`) |
| Build | query-docs (/ query-graphify, if enabled) | Load project conventions and impact radius before coding |
| Verify | test-driven-development | Failing test first, then make it pass |
| Verify | debugging-and-error-recovery | Reproduce → localize → fix → guard |
| Review | code-review-and-quality | Five-axis review with quality gates |
| Ship | git-workflow-and-versioning | Atomic commits, short-lived branches, PR to trunk |
| Ship | update-ticket-status | Move the ticket through In Progress → In Review → Done (no-op under the `none` adapter) |
| Ship | update-docs | Document the why, not just the what |
| Cross-cutting | audit-harness | Read-only drift check over the harness, in two tiers — `/ship`'s gate for this diff, `/harness-audit` for the whole repo |
| Cross-cutting | update-harness | Apply and commit tier-1 harness repairs; tier 2 is reported and written only on an explicit yes |
| Cross-cutting | upgrade-harness | Pull a newer harness release from `templateOrigin` — pristine files auto-update, edited ones go to a human, project-owned files are never touched |
