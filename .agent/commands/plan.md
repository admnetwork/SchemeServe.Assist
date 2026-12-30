---
description: Break work into small verifiable tasks with acceptance criteria and dependency ordering
---

Follow the planning-and-task-breakdown skill (read `.agent/skills/planning-and-task-breakdown/SKILL.md`).

Load the spec. Invoke the `fetch-ticket-spec` skill (read `.agent/skills/fetch-ticket-spec/SKILL.md`) with the spec ticket's ID from the session context.
If the ID is not available, ask the user for it. Under the `none` adapter, ask for the spec itself.
Then read the relevant codebase sections.

The `query-graphify` skill is optional. Look for it in `.agent/harness.config.json` → `optionalSkills.graphify`.
If this project enables it, invoke it with key terms from the spec. It shows which existing components the spec touches, what they depend on, and which god nodes sit near them.
Use that result to inform the dependency order before you slice the work. Then:

1. Enter plan mode — read only, no code changes
2. Identify the dependency graph between components (compare it with the graphify neighbourhood, if available, to find dependencies that are not obvious)
3. Slice work vertically (one complete path per task, not horizontal layers)
4. Write tasks with acceptance criteria and verification steps
5. Add checkpoints between phases
6. Present the plan for human review
7. After human approval, run the ASD-STE100 linter on the plan document. Fix each hard violation and run the linter again until it reports 0. The `asd-ste100` skill (read `.agent/skills/asd-ste100/SKILL.md`) gives the command, the `STE_LINT` override, and what to do when the script is missing. Do not push a plan that has hard violations.
8. Invoke the `create-task-cards` skill. It pushes one ticket per task, nested under the spec ticket. Under the `none` adapter, it writes the plan to a local file instead. Take the spec ticket's ID from context. If the ID is not available, ask the human.
9. Report the spec ticket's ID back to the human. `/build <ticketId>` and `/build auto <ticketId>` use it to load the task list. Under the `none` adapter, tell the human that `/build` reads from the plan document directly instead.
