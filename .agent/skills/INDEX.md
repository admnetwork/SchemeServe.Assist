# Available Skills

All real skill content lives in `.agent/skills/` (agent-agnostic). Claude Code binds to it via thin stubs — the `Invoke` column shows how to reach each skill:

- **Skill tool** — an entry-point skill has a thin stub in `.claude/skills/<name>/SKILL.md` (frontmatter only; body reads the `.agent/` original). Claude Code loads just the stub's `description` into context; the full body lazy-loads only on invocation. opencode reads the same `.claude/skills/` stubs natively. Invoke by name, e.g. `Skill(query-docs)`.
- **Lifecycle command** — the slash-commands `/spec`, `/plan`, `/build`, `/test`, `/review`, `/ship` (stubs in `.claude/commands/` and `.opencode/commands/`, definitions in `.agent/commands/`). Each runs one or more skills below as sub-steps.
- **Read SKILL.md** — no stub; invoke by reading the SKILL.md at the given path and following it.

Stubs are discovered automatically once the file exists; if a newly added one doesn't appear in the Skill tool, restart the session.

Some skills below are **dispatchers** — they read `.agent/harness.config.json` and delegate to one of several adapter files. See `.agent/adapters-readme.md`.

| Skill | Trigger | Path | Invoke |
|-------|---------|------|--------|
| asd-ste100 | Every response and all new or edited English prose, including instructions for other agents | `.agent/skills/asd-ste100/SKILL.md` | Read SKILL.md (always applies) |
| interview-me | The ask is underspecified (missing who it's for, why, what success looks like, or the binding constraint), or the user says "interview me" / "grill me" / "stress-test my thinking" | `.agent/skills/interview-me/SKILL.md` | Skill tool (`interview-me`) |
| create-ticket | After spec-driven-development produces a confirmed spec and a ticket needs to be created or updated | `.agent/skills/create-ticket/SKILL.md` | Read SKILL.md (run by `/spec`) |
| create-task-cards | After planning-and-task-breakdown produces a human-approved task list — creates one ticket per task and links dependencies | `.agent/skills/create-task-cards/SKILL.md` | Read SKILL.md (run by `/plan`) |
| fetch-ticket-spec | At the start of spec-driven-development when a ticket already exists for the feature — loads the spec (and, if nested, its task list) into context | `.agent/skills/fetch-ticket-spec/SKILL.md` | Read SKILL.md (run by `/spec`, `/build`) |
| update-ticket-status | During incremental-implementation — moves a ticket to a different column to reflect current status (In Progress, In Review, Done) | `.agent/skills/update-ticket-status/SKILL.md` | Read SKILL.md (run by `/ship`) |
| git-workflow-and-versioning | Committing code, naming branches, writing commit messages, preparing a PR | `.agent/skills/git-workflow-and-versioning/SKILL.md` | Read SKILL.md (run by `/ship`) |
| update-docs | Adding, updating, or converting a doc in `docs/` to OKF format | `.agent/skills/update-docs/SKILL.md` | Skill tool (`update-docs`) |
| query-docs | Looking up information in `docs/` before searching the codebase or asking the user | `.agent/skills/query-docs/SKILL.md` | Skill tool (`query-docs`) |
| using-agent-skills | Starting a session or needing to discover which skill applies to the current task — the meta-skill governing skill discovery | `.agent/skills/using-agent-skills/SKILL.md` | Read SKILL.md |
| spec-driven-development | Starting a new project, feature, or significant change with no spec yet, or when requirements are unclear or ambiguous | `.agent/skills/spec-driven-development/SKILL.md` | Read SKILL.md (run by `/spec`) |
| planning-and-task-breakdown | Breaking a spec or clear requirements into ordered, implementable tasks | `.agent/skills/planning-and-task-breakdown/SKILL.md` | Read SKILL.md (run by `/plan`) |
| context-engineering | Setting up agent context — session start, task switch, or when output quality degrades | `.agent/skills/context-engineering/SKILL.md` | Skill tool (`context-engineering`) |
| source-driven-development | Building with a framework or library where correctness matters and code must be grounded in official docs | `.agent/skills/source-driven-development/SKILL.md` | Skill tool (`source-driven-development`) |
| incremental-implementation | Implementing a feature or change that touches more than one file, or any task too big to land in one step | `.agent/skills/incremental-implementation/SKILL.md` | Read SKILL.md (run by `/build`) |
| test-driven-development | Implementing logic, fixing a bug, or changing behavior — write a failing test first | `.agent/skills/test-driven-development/SKILL.md` | Read SKILL.md (run by `/test`, `/build`) |
| debugging-and-error-recovery | Tests fail, builds break, or behavior doesn't match expectations — systematic root-cause debugging | `.agent/skills/debugging-and-error-recovery/SKILL.md` | Skill tool (`debugging-and-error-recovery`) |
| handle-sandbox-denial | An operation is blocked by the OS-level sandbox (srt) — EPERM / "Operation not permitted", "Connection blocked by network allowlist", or unexplained network failures. Stop and ask the user to update the sandbox config; never work around a denial | `.agent/skills/handle-sandbox-denial/SKILL.md` | Skill tool (`handle-sandbox-denial`) |
| code-review-and-quality | Reviewing code (your own, another agent's, or a human's) before it enters the main branch | `.agent/skills/code-review-and-quality/SKILL.md` | Read SKILL.md (run by `/review`, `/build`) |
| scaffold-module | Setting up a new module/unit within this project | `.agent/skills/scaffold-module/SKILL.md` | Skill tool (`scaffold-module`) |
| audit-harness | Auditing this harness against the repo it lives in — before shipping, on a periodic sweep, or when `CLAUDE.md`, `docs/index.md` or `.agent/harness.config.json` may have fallen behind the project; read-only | `.agent/skills/audit-harness/SKILL.md` | Skill tool (`audit-harness`) — run by `/harness-audit`; `/ship`'s drift gate runs the underlying `.agent/tools/audit-harness.sh` directly rather than this skill |
| update-harness | Repairing the harness drift an audit found — tier-1 findings applied and committed, tier 2 reported and written only on an explicit yes | `.agent/skills/update-harness/SKILL.md` | Skill tool (`update-harness`) — run by `/ship`'s drift gate, and by `/harness-audit` on an explicit go-ahead |
| upgrade-harness | Pulling a newer harness release from the template this install came from — a different question from drift, and the only skill here that touches the network | `.agent/skills/upgrade-harness/SKILL.md` | Skill tool (`upgrade-harness`) — invoked deliberately, never by a gate or an audit finding |
