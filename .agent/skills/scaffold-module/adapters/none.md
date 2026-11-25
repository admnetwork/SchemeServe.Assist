# scaffold-module adapter: none

Generic checklist for a project with no dedicated module generator. Selected via `.agent/harness.config.json` → `adapters.buildScaffolding: "none"`.

## Required information

Gather from context where possible; ask only for what's genuinely missing:

- **module_name** — the new module/unit's name
- Any other identifiers this project's own conventions require (check `docs/project-structure.md` or equivalent if present; otherwise ask)

```
Q: Does this project have its own scaffolding CLI or generator (e.g. a plop/yeoman/cookiecutter template, an internal `create-*` script)?
GUESS: No generator found in package.json scripts / Makefile / equivalent — ask if unsure.
```

If a generator exists, use it in place of manual scaffolding below and note the discovered command back into this file (or into `docs/project-structure.md`) so the next run doesn't have to rediscover it.

## Workflow

1. **Scaffold.** Create the new module's directory and minimal boilerplate, following the structure of an existing sibling module if one exists — copy its shape rather than inventing a new one.
2. **Register.** Wire the new module into whatever composition mechanism this project uses (router, plugin registry, build config, workspace manifest). If this project has no established pattern yet, ask the human how new modules are normally wired in, then follow that.
3. **Configure any per-module config** (feature flags, environment variables, secrets) using this project's existing mechanism. If none exists, skip this step.
4. **Verify.**

## Verification

- [ ] The generated files exist at the module's expected path
- [ ] The module is registered with whatever composition mechanism this project uses
- [ ] Any per-module config (flags/secrets/env) this project requires has been added
- [ ] Offer to write the discovered pattern into `docs/` as a new page (via `update-docs`) so the next scaffold doesn't start from scratch
