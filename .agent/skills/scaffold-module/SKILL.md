---
name: scaffold-module
description: Scaffold and register a new module/unit within this project. Use when setting up a new module, package, or app within a monorepo (or the project's equivalent unit of composition).
---

# Scaffold Module (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.buildScaffolding`.

Read `.agent/skills/scaffold-module/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `none` — generic scaffold/register/verify checklist for a project with no dedicated module generator
- `schemeserve-nx` — SchemeServe-family nx monorepos (`@schemeserve/automation:scoffoldModule`, module-federation host registration, fnox feature-flag secrets)

See `.agent/adapters-readme.md` for how to add another adapter.
