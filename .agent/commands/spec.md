---
description: Start spec-driven development — write a structured specification before writing code
---

Follow the spec-driven-development skill (read `.agent/skills/spec-driven-development/SKILL.md`).

Start with what the user wants to build. Ask clarifying questions about:
1. The objective and target users
2. Core features and acceptance criteria
3. Tech stack preferences and constraints
4. Known boundaries (what to always do, ask first about, and never do)

The `query-graphify` skill is optional. Look for it in `.agent/harness.config.json` → `optionalSkills.graphify`.
If this project enables it, invoke it once the interview makes the feature area clear. Give it the feature's key terms.
It finds existing modules, shared utilities, and god nodes that the new work must integrate with or must not break. Include the relevant findings in the spec's project structure and boundaries sections.

Then generate a structured spec covering all seven core areas: objective, commands, project structure, module structure, code style, testing strategy, and boundaries.

Run the ASD-STE100 linter on the spec before you save it. Fix each hard violation and run the linter again until it reports 0. The `asd-ste100` skill (read `.agent/skills/asd-ste100/SKILL.md`) gives the command, the `STE_LINT` override, and what to do when the script is missing. Do not save a spec that has hard violations.

Save the spec via the `create-ticket` skill (read `.agent/skills/create-ticket/SKILL.md`). That skill sends the spec to the tracker or local file that this project's config names.
