---
name: spec-driven-development
description: Creates specs before coding. Use when starting a new project, feature, or significant change and no specification exists yet. Use when requirements are unclear, ambiguous, or only exist as a vague idea.
---

# Spec-Driven Development

## Overview

Write a structured specification before writing any code. The spec is the shared source of truth between you and the human engineer. It defines what we're building, why, and how we'll know it's done. Code without a spec is guessing.

## When to Use

- Starting a new project or feature
- Requirements are ambiguous or incomplete
- The change touches multiple files or modules
- You're about to make an architectural decision
- The task would take more than 30 minutes to implement

**When NOT to use:** Single-line fixes, typo corrections, or changes where requirements are unambiguous and self-contained.

## The Gated Workflow

Spec-driven development has four phases. Do not advance to the next phase until the current one is validated.

```
SPECIFY ──→ PLAN ──→ TASKS ──→ IMPLEMENT
   │          │        │          │
   ▼          ▼        ▼          ▼
 Human      Human    Human      Human
 reviews    reviews  reviews    reviews
```

### Phase 0: Look for an existing spec and load API context

Before writing anything, ask two questions:

```
Q1: Does a ticket already exist for this feature or change (in the configured tracker, or as a saved spec file)?
Q2: Does this feature involve a backend API, and is the `fetch-api-spec` skill enabled for this project?
```

- If **Q1 yes**: run `fetch-ticket-spec` to load the existing spec into context, then continue from Phase 1 with the loaded spec as the starting point.
- If **Q1 no**: proceed directly to Phase 1.
- If **Q2 yes**: run `fetch-api-spec` to load the API JSON spec into context before writing any requirements. Use the loaded spec to populate the Tech Stack section and to validate acceptance criteria against real endpoints.

### Phase 1: Specify

Start with a high-level vision. Ask the human clarifying questions until requirements are concrete.

**Surface assumptions immediately.** Before writing any spec content, list what you're assuming:

```
ASSUMPTIONS I'M MAKING:
1. This is a web application (not native mobile)
2. Authentication uses session-based cookies (not JWT)
3. The database is PostgreSQL (based on existing Prisma schema)
4. We're targeting modern browsers only (no IE11)
→ Correct me now or I'll proceed with these.
```

Don't silently fill in ambiguous requirements. The spec's entire purpose is to surface misunderstandings *before* code gets written — assumptions are the most dangerous form of misunderstanding.

prefer reading `./docs` over searching the code base: read `./docs/index.md` first to identify the relevant pages, then read those pages. Fall back to the code base when the docs don't answer your question, or ask the human.

**Write a spec document covering these seven core areas:**

1. **Objective** — What are we building and why? Who is the user? What does success look like?

2. **Commands** — (read when relevant, see `./docs/index.md`)

3. **Project Structure** — (read when relevant, see `./docs/index.md`)

4. **Module Structure** — (read when relevant, see `./docs/index.md`)

5. **Code Style** — (read when relevant, see `./docs/index.md`)

6. **Testing Strategy** — What framework, where tests live, coverage expectations, which test levels for which concerns.

7. **Boundaries** — Three-tier system:
   - **Always do:** Run tests before commits, follow naming conventions, validate inputs
   - **Ask first:** Database schema changes, adding dependencies, changing CI config
   - **Never do:** Commit secrets, edit vendor directories, remove failing tests without approval

**Spec template:**

```markdown
# Spec: [Project/Feature Name]

## Objective
[What we're building and why. User stories or acceptance criteria.]

## Tech Stack
[Framework, language, key dependencies with versions]

## Commands
[Build, test, lint, dev — full commands]

## Project Structure
[Directory layout with descriptions]

## Module Structure
[Internal layout of the module(s) this feature touches — see docs/module-structure.md for the canonical layout]

## Code Style
[Example snippet + key conventions]

## Testing Strategy
[Framework, test locations, coverage requirements, test levels]

## Boundaries
- Always: [...]
- Ask first: [...]
- Never: [...]

## Success Criteria
[How we'll know this is done — specific, testable conditions]

## Open Questions
[Anything unresolved that needs human input]
```

**Reframe instructions as success criteria.** When receiving vague requirements, translate them into concrete conditions:

```
REQUIREMENT: "Make the dashboard faster"

REFRAMED SUCCESS CRITERIA:
- Dashboard LCP < 2.5s on 4G connection
- Initial data load completes in < 500ms
- No layout shift during load (CLS < 0.1)
→ Are these the right targets?
```

This lets you loop, retry, and problem-solve toward a clear goal rather than guessing what "faster" means.

### Phase 2: Plan

With the validated spec, follow the `planning-and-task-breakdown` skill (read `.agent/skills/planning-and-task-breakdown/SKILL.md`). Map the dependency graph, slice vertically, and produce a reviewable plan. The human can approve or redirect it.

### Phase 3: Tasks

Task breakdown is Steps 4–6 of `planning-and-task-breakdown`. It makes small tasks (~5 files max) with explicit acceptance criteria and verification steps. It orders them by dependency, with checkpoints between phases. The phase ends with human approval, a linter run on the plan, and `create-task-cards`. That skill pushes one card per task to the configured ticket tracker. Under the `none` adapter, it writes the plan to a local file. The result is the plan of record that `/build` executes.

### Phase 4: Implement

Execute tasks with `/build` (read `.agent/commands/build.md`), which owns the full loop:

- You act as **manager**.
- Each task gets its own branch off trunk. A fresh implementation sub-agent runs it (query-docs/query-graphify → RED commit → GREEN → REFACTOR → regression suite → build).
- A separate review sub-agent with fresh context gates the diff per `code-review-and-quality`.
- The task ships as its own PR to trunk via `.agent/commands/ship.md`.

Do not restate or improvise that loop here — `build.md` is the single source for it. Use `context-engineering` (read `.agent/skills/context-engineering/SKILL.md`) to give each sub-agent only the spec sections it needs.

## Keeping the Spec Alive

The spec is a living document, not a one-time artifact:

- **Update when decisions change** — If you discover the data model needs to change, update the spec first, then implement.
- **Update when scope changes** — Features added or cut should be reflected in the spec.
- **Push the spec** — the ticket (or saved spec file, under the `none` adapter) is the spec of record. Re-run `create-ticket` to update it whenever the spec changes.
- **Lint the spec before each push** — run the ASD-STE100 linter on the spec until it reports 0 hard violations. The `asd-ste100` skill (read `.agent/skills/asd-ste100/SKILL.md`) gives the command and what to do when the script is missing.
- **Reference the spec in PRs** — link the spec ticket in each PR's Ticket field.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "This is simple, I don't need a spec" | Simple tasks don't need *long* specs, but they still need acceptance criteria. A two-line spec is fine. |
| "I'll write the spec after I code it" | That's documentation, not specification. The spec's value is in forcing clarity *before* code. |
| "The spec will slow us down" | A 15-minute spec prevents hours of rework. Waterfall in 15 minutes beats debugging in 15 hours. |
| "Requirements will change anyway" | That's why the spec is a living document. An outdated spec is still better than no spec. |
| "The user knows what they want" | Even clear requests have implicit assumptions. The spec surfaces those assumptions. |

## Red Flags

- Starting to write code without any written requirements
- Asking "should I just start building?" before clarifying what "done" means
- Implementing features not mentioned in any spec or task list
- Making architectural decisions without documenting them
- Skipping the spec because "it's obvious what to build"

## Verification

Before proceeding to implementation, validate:

- [ ] The spec covers all seven core areas
- [ ] The human has reviewed and approved the spec
- [ ] Success criteria are specific and testable
- [ ] Boundaries (Always/Ask First/Never) are defined
- [ ] The spec has 0 hard violations from the ASD-STE100 linter
- [ ] The spec has been pushed via `create-ticket`

