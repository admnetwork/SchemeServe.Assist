---
description: Break work into small verifiable tasks with acceptance criteria and dependency ordering
---

Follow the planning-and-task-breakdown skill (read `.agent/skills/planning-and-task-breakdown/SKILL.md`).

Load the spec: invoke the `fetch-ticket-spec` skill (read `.agent/skills/fetch-ticket-spec/SKILL.md`) with the spec ticket's ID from the session context, asking the user for it (or for the spec directly, under the `none` adapter) if unavailable. Then read the relevant codebase sections. If the `query-graphify` skill is enabled (see `.agent/harness.config.json` → `optionalSkills.graphify`), invoke it with key terms from the spec to understand which existing components are involved, what they depend on, and which god nodes sit in their neighbourhood — use this to inform dependency ordering before slicing. Then:

1. Enter plan mode — read only, no code changes
2. Identify the dependency graph between components (cross-reference with the graphify neighbourhood, if available, to catch non-obvious dependencies)
3. Slice work vertically (one complete path per task, not horizontal layers)
4. Write tasks with acceptance criteria and verification steps
5. Add checkpoints between phases
6. Present the plan for human review
7. After human approval, invoke the `create-task-cards` skill to push one ticket per task, nested under the spec ticket (or to write the plan to a local file, under the `none` adapter) — get the spec ticket's ID from context, or ask the human if it is not available
8. Report the spec ticket's ID back to the human — it's the handle `/build <ticketId>` (or `/build auto <ticketId>`) uses to fetch the task list. Under the `none` adapter, tell the human `/build` will read from the plan document directly instead.
