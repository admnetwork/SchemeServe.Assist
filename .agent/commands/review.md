---
description: Conduct a five-axis code review — correctness, readability, architecture, security, performance
---

Follow the code-review-and-quality skill (read `.agent/skills/code-review-and-quality/SKILL.md`).

Before reviewing, invoke the `query-docs` skill to load coding standards and any patterns relevant to the code under review. If the `query-graphify` skill is enabled for this project (see `.agent/harness.config.json` → `optionalSkills.graphify`), also invoke it with the names of the changed files/components to see what they connect to, whether they cross community boundaries, and which god nodes they touch — use this to assess Architecture and flag unexpected coupling.

Review the current changes (staged or recent commits) across all five axes:

1. **Correctness** — Does it match the spec? Edge cases handled? Tests adequate?
2. **Readability** — Clear names? Straightforward logic? Well-organized?
3. **Architecture** — Follows existing patterns? Clean boundaries? Right abstraction level? If graphify is available, does the neighbourhood it surfaces reveal cross-community coupling that isn't justified?
4. **Security** — Input validated? Secrets safe? Auth checked? (See `docs/security-checklist.md`)
5. **Performance** — No N+1 queries? No unbounded ops? (See `docs/performance-checklist.md`)

The review does not repeat the broad run of the manager. A review sub-agent does not start the full suite, the build, or an end-to-end run. To prove a finding, run a few named test files.

Label findings with the code-review-and-quality severities: **Critical**, **Required** (no prefix), **Optional**, or **Nit** — these are the labels the `/build` and `/ship` merge gates check for.
Output a structured review with specific file:line references and fix recommendations.
