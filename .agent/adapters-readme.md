# How adapters work

Some skills in this harness need to behave differently depending on which external tool a project uses (a ticket tracker, a module scaffolder, a git-worktree tool) — or whether it uses one at all. Rather than branching inside one skill file, each such skill is a **dispatcher** that reads a config value and delegates to a colocated **adapter** file.

```
.agent/harness.config.json                          # single source of truth for which adapter is active
.agent/skills/<capability>/SKILL.md                  # dispatcher — name/trigger never changes
.agent/skills/<capability>/adapters/<adapter-id>.md  # one file per backend
```

A dispatcher's body is always the same shape: read `harness.config.json`, look up the relevant `adapters.*` key, read and follow the matching `adapters/<id>.md` file, and stop with an error if the configured id has no matching file.

## Switching an adapter

Hand-edit `.agent/harness.config.json` and change the value. No re-run of `/harness-init` is required — the dispatcher resolves the adapter fresh on its next invocation. Unused adapter files are never deleted, so switching back is just as cheap.

## Adding a new adapter

1. Create `.agent/skills/<capability>/adapters/<new-id>.md` describing the backend-specific process, in the same structure as the existing adapters for that capability (Overview / When to Use / Prerequisites / Process / Error Handling / Verification, as applicable).
2. If the new adapter is mostly the same as an existing one plus a few additions, open with: `Follow adapters/<other-id>.md in full, then apply these additions/overrides:` rather than duplicating shared content (see `git-workflow-and-versioning/adapters/schemeserve-worktree.md` for an example — it extends `plain.md`).
3. Add the new id as an allowed value in the relevant `adapters.*` key's comment/documentation wherever it's described (the dispatcher `SKILL.md`, `using-agent-skills/SKILL.md`, `docs/ai-workflow.md`).
4. Set `.agent/harness.config.json` to the new id to activate it.

## Adapter-dispatched capabilities in this harness

| Capability | Adapters shipped |
|---|---|
| `create-ticket` | `none`, `favro`, `favro-local` |
| `create-task-cards` | `none`, `favro`, `favro-local` |
| `fetch-ticket-spec` | `none`, `favro`, `favro-local` |
| `update-ticket-status` | `none`, `favro`, `favro-local` |
| `scaffold-module` | `none`, `schemeserve-nx` |
| `git-workflow-and-versioning` | `plain`, `schemeserve-worktree` (extends `plain`) |

`favro-local` keeps local files as the record and mirrors them to Favro through `.agent/tools/favro.py`. It reads credentials from KDE Wallet, not fnox, and reads its settings from the `favro` object in `harness.config.json`.

`query-graphify` and `fetch-api-spec` are **optional skills**, not adapters — see `optionalSkills` in `harness.config.json`. "Off" for those means the skill (and its stub, hook, docs mentions) is removed entirely, not swapped for a `none` backend, because their absence isn't a different workflow — it's the absence of the workflow.
