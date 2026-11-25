# scaffold-module adapter: schemeserve-nx

For SchemeServe-family nx monorepos using the `@schemeserve/automation:scoffoldModule` generator, module-federation host registration, and fnox-managed feature-flag secrets. Selected via `.agent/harness.config.json` → `adapters.buildScaffolding: "schemeserve-nx"`.

## Overview

This skill defines the steps required to set up and add a new module to the monorepo. It is designed for interoperability across multiple agents and workflows, supporting both direct and orchestrated usage scenarios.

Key capabilities:
- Works with any agent; supports sequential or modular workflow invocation
- Proactively gathers missing information using structured question-asking logic
- Ensures generated module is correctly integrated with host app and feature flags

## Workflow
1. Gather required info (infer from context or ask questions)
2. Build the module
3. Register with host app router
4. Configure feature flags
5. Verify and surface errors

---

## When to Use

- setting up a new module

## Required information

Before proceeding, confirm you have all required information. Infer values from context where possible—only ask questions if they are genuinely missing:

#### Required info schema (for agents)
- **module_name** — string (required)
- **feature_flag_key** — string (required)
- **host** — string (optional, default: `core`) — used only for the manual host-registration step below; the generator does not accept it

If any required fields are missing, the agent must proactively ask the user for them (using structured, concise questions). This skill can be invoked by multiple agent types, and must be compatible with both sequential and modular workflows.

### 1. Running module generation

Build the module before any other steps. All agent types must ensure that generation occurs only after all required information is gathered (either by inferring from context or by asking questions).

```bash
nx g @schemeserve/automation:scoffoldModule --name=<name> --flagKey=<feature flag key>
```

The generator accepts only `name` and `flagKey` (see `libs/automation/src/generators/scoffoldModule/schema.json`). The `host` value is not a generator option — it identifies which host app to register the module in during step 2.

### 2. Add module to host 
inside of the host module file look for the react router set up and add the following

- set up a dynamic import using the following pattern
```typescript
const <module_name>Module = React.lazy(() => import(`<module_name>/<module_name>Module`));

/*
* example
*/

const authModule = React.lazy(() => import('auth/AuthModule'));
```
- add the route defination to the route array using the following pattern
```
{
  path: '<module_name>/*',
  element: <<module_name>Module />,
  children: [
    {
      path: '*',
      element: <<module_name>Module />,
    },
  ],
}

/*
* example
*/
{
  path: 'auth/*',
  element: <AuthModule />,
  children: [
    {
      path: '*',
      element: <AuthModule />,
    },
  ],
}
```

### 3. Add a fnox profile for the module's dev feature-flag key

Each module reads its dev feature-flag key from `SS_FEATURE_FLAGS_KEY_DEV`, resolved
per-module through a fnox **profile** keyed by the app directory name. Without a
profile the module inherits only the top-level secrets and has no dev flag key.

Add a block to `fnox.toml`, keyed by `module_name`:

```toml
[profiles.<module_name>.secrets]
SS_FEATURE_FLAGS_KEY_DEV = { provider = "azure", value = "<key-vault-secret-name>" }
```

- `value` is the **name of the secret in Azure Key Vault** that holds the dev flag
  key (not the key itself) — e.g. the `ratings` profile uses `flag-sphinx-dev`.
- Create that secret in the vault (or ask whoever manages feature flags) if it does
  not exist yet.
- Profiles inherit the top-level `[providers]`, so nothing else needs redeclaring.

The `local` mise task sets `FNOX_PROFILE` from the module name automatically, so
`mise run local <module_name>` picks up this profile with no extra flags. See
[Per-app values with profiles](../../../docs/secrets.md#per-app-values-with-profiles).

## Verification
After generating the module:

- [ ] The generated files exist at `./apps/<module name>`
- [ ] The module is registered in the host app's React router
- [ ] the module name is a top level key within `./module-federation.config.json`
- [ ] a `[profiles.<module name>.secrets]` block exists in `fnox.toml` with `SS_FEATURE_FLAGS_KEY_DEV`
