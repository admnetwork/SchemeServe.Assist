---
description: Start spec-driven development — write a structured specification before writing code
---

Follow the spec-driven-development skill (read `.agent/skills/spec-driven-development/SKILL.md`).

Begin by understanding what the user wants to build. Ask clarifying questions about:
1. The objective and target users
2. Core features and acceptance criteria
3. Tech stack preferences and constraints
4. Known boundaries (what to always do, ask first about, and never do)

If the `query-graphify` skill is enabled for this project (see `.agent/harness.config.json` → `optionalSkills.graphify`), once the feature area is clear from the interview, invoke it with the feature's key terms to surface existing modules, shared utilities, and god nodes that the new work will need to integrate with or avoid breaking. Include any relevant findings in the spec's project structure and boundaries sections.

Then generate a structured spec covering all seven core areas: objective, commands, project structure, module structure, code style, testing strategy, and boundaries.

Save the spec via the `create-ticket` skill (read `.agent/skills/create-ticket/SKILL.md`) — it dispatches to whatever tracker (or local file) this project is configured to use.
