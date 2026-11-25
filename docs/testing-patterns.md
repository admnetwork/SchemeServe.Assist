---
type: Guide
title: Testing Patterns
description: Testing patterns for this project — where tests live, mocking, fixtures, and the Prove-It pattern for bug fixes.
tags: [guide, patterns, testing]
timestamp: 2026-11-25T00:00:00Z
---

# Testing Patterns

- [Where tests live and how to run them](#where-tests-live-and-how-to-run-them)
- [Mocking external dependencies](#mocking-external-dependencies)
- [Managing test state and fixtures](#managing-test-state-and-fixtures)
- [Asserting on domain-specific value types](#asserting-on-domain-specific-value-types)
- [Builder helpers over shared fixtures](#builder-helpers-over-shared-fixtures)
- [The Prove-It pattern for bug fixes](#the-prove-it-pattern-for-bug-fixes)

The stack-specific sections describe the vitest setup of `ss-assist-app/`, as slice 0 built it. `update-docs` is the skill for adding to this page. The Prove-It pattern below is stack-agnostic and kept as-is.

## Where tests live and how to run them

- A test sits beside the code that it tests: `src/client/api.ts` has `src/client/api.test.ts`. UI tests use `*.test.tsx`. Script tests use `scripts/*.test.mjs`.
- `vitest.config.ts` includes `src/**/*.test.{ts,tsx}` and `scripts/**/*.test.mjs`. A test file in another place does not run.
- Shared test helpers live in `ss-assist-app/test/`. They are not tests.
- The default environment is `node`. A UI test starts with `// @vitest-environment jsdom` on its first line.
- Run all tests from `ss-assist-app/` with `pnpm test` (`vitest run`). See CLAUDE.md, Common Commands.
- Run one file with `pnpm test src/client/api.test.ts`.
- Tests run offline. No test calls SchemeServe, Workers AI, or Cloudflare.

## Mocking external dependencies

Inject a double. Do not patch a global. Code that calls the network takes its `fetch` as a parameter, so a test gives a fake.

| Dependency | Double | Used by |
|---|---|---|
| Browser `fetch` to SchemeServe and to the Worker | `fakeFetch(handler)` in `test/fake-fetch.ts`. It records each call in `calls`. | `src/client/api.test.ts`, `src/client/auth.test.ts`, `src/client/cookie-session.test.ts`, `src/ui/App.test.tsx`, `src/ui/loop.test.tsx` |
| Workers AI binding `env.AI` | `FakeAi` in `test/fake-ai.ts`. Each `run()` takes the next scripted reply or error. | `src/worker/model.test.ts`, `src/worker/routes/act.test.ts` |
| `ss_access` tokens and the signing key | `test/jwt.ts`. It makes an RS512 key pair with Web Crypto for each run and signs test tokens. No real key or real token is used. | `src/client/cookie-session.test.ts`, `src/worker/access.test.ts`, `src/worker/index.test.ts`, `src/worker/keys.test.ts`, `src/worker/routes/act.test.ts` |
| Browser storage | `fakeStorage()` in `test/fake-fetch.ts` records each write. `Workspace` takes a `storage` prop, and its test gives a local double. | `src/client/auth.test.ts`, `src/client/cookie-session.test.ts`, `src/ui/Workspace.test.tsx` |
| Secrets Store bindings | `secret(value)` in `test/jwt.ts` | `src/worker/access.test.ts`, `src/worker/index.test.ts`, `src/worker/keys.test.ts`, `src/worker/routes/act.test.ts` |

- A Worker test calls the Worker's `fetch` handler directly, with a fake `Env`. See `src/worker/index.test.ts`.
- `vi.mock` is a last resort. `src/ui/App.test.tsx` uses it once, for `./TopBar`.
- A test may use `vi.spyOn` to watch a browser API, as `src/ui/loop.test.tsx` does with `Storage.prototype.setItem`.

## Managing test state and fixtures

- Each test makes its own doubles. No double is shared between tests.
- A UI test calls `cleanup()` from Testing Library in `afterEach`. A test that uses jsdom storage clears `localStorage` and `sessionStorage` in its setup.
- A fixture holds synthetic data only. Never copy a file or a value from `inputs/` into a test. See CLAUDE.md, Data rules.
- `src/worker/config.test.ts` reads `wrangler.toml` as text with `?raw` and parses it with `smol-toml`. It checks the config without a deploy.
- `src/domain/imports.test.ts` reads each `src/domain` file as text with `import.meta.glob`. It checks that no file imports from `client`, `worker`, or `ui`. The checker is `test/import-check.ts`.

## Asserting on domain-specific value types

- Expected failures are typed results, not exceptions. Assert on the whole result with `toEqual`, for example `{ ok: false, kind: "read-only" }` from `ApiResult` in `src/client/api.ts`.
- `validateProposal` returns a list of issues. Assert on the issue ids. An empty list means that the proposal is valid.
- Use `toThrow` only for a broken rule that throws, such as `StaleSessionError` from `assertCurrent` in `src/client/session.ts`.

## Builder helpers over shared fixtures

Use a `makeX({ ...overrides })` builder for each domain type. Each test then states only what it changes.

- `makeProposal` and `makeStep` in `test/make-proposal.ts` each return a valid object. An override replaces a whole top-level field.
- `validClaims` and `signToken` in `test/jwt.ts` build a valid token. A test overrides only the claim that it checks.
- `fakeAccessToken(claims)` and `tokenResponse()` in `test/fake-fetch.ts` build sign-in replies for the browser.

## The Prove-It pattern for bug fixes

Never fix a bug without a failing test first (see `.agent/skills/test-driven-development/SKILL.md`):

1. Write a test that reproduces the reported bug — it must fail against the current code.
2. Run it and confirm it fails (RED).
3. Commit the failing test on its own — this commit is the reviewable evidence that the test actually reproduces the bug.
4. Implement the fix.
5. Confirm the test now passes (GREEN), and that the full suite still passes.

The failing-test commit, kept separate from the fix, is what makes a bug fix reviewable rather than just trusted.

`/build` applies the same rule to each new behaviour. The RED commit is `test(<scope>): failing test for <behavior>`, such as `test(ui): failing test for the echo loop`. A doc-only task has no RED commit (`.agent/commands/build.md`).
