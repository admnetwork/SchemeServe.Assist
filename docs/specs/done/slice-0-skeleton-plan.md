---
cardLabel: S0
type: Guide
title: "Plan: Slice 0, the skeleton"
description: Ordered tasks with acceptance criteria and checkpoints for slice 0. The package, the access check, both sign-in modes, the frame, the echo loop, and the deploy by copy.
tags: [plan, slice-0]
timestamp: 2026-11-25T00:00:00Z
---

# Plan: Slice 0, the skeleton

Status: approved by Nic, 2026-11-25. Complete, 2026-11-25. Moved to `done/`.
Spec: [Slice 0, the skeleton](slice-0-skeleton.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 0 builds the base in four phases:

1. The package and the access check. These carry the most risk.
2. Sign-in, which Nic can try on localhost.
3. The echo loop.
4. The deploy by copy and the docs.

Each phase ends with something that Nic can check.

## Architecture decisions

- One Worker serves the API and the Vite build through `ASSETS` with `run_worker_first`, as `biscuits` does. The access check runs before both.
- In local dev, the Vite dev server sends `/apps/assist/api/*` to `wrangler dev`, and both run from `pnpm dev`.
- The access check copies the method of `api-framework/src/security.ts`. It does not import that package, because its use in an app Worker is not documented.
- The proposal type and `validateProposal` come before any UI. The UI renders only a proposal that passes validation.
- A local vitest test repeats the logs rules of the Workers repo test. So a config fault shows here before the copy.

## Dependency graph

```
T1 package ──┬── T2 domain contract ──┬── T4 own login ── T6 UI shell ──┬── T8 workspace panels
             │                        └── T5 cookie mode ─┘              │
             └── T3 access check ───────────────────────── T6            ├── T9 proposal parts
                                       T2 + T3 ── T7 model and act ──────┴── T10 echo loop
T1 ── T11 deploy by copy        T10 ── T12 docs
```

## Task list

### Phase 1: Package and access

#### Task 1: Package scaffold that serves a page

**Status:** done, 2026-11-25. Review findings 2 and 4 move to Task 3: refuse a host whose environment is not `DEPLOYMENT_ENV`, and limit `connect-src` to that environment's API base.

**Description:** Create `ss-assist-app/` with pnpm, TypeScript strict, Vite with base `/apps/assist/`, vitest, and `wrangler.toml` for dev, labs, beta, and live. The Worker serves the Vite build through `ASSETS` and sets the CSP and `nosniff` headers. The page shows "SchemeServe Assist".

**Acceptance criteria:**
- [ ] `wrangler.toml` has the routes, `workers_dev = false`, `preview_urls = false`, the `AI` binding, `AI_MODEL`, `DEPLOYMENT_ENV`, the Secrets Store bindings, and the full logs block for each environment.
- [ ] A vitest test parses `wrangler.toml` and applies the logs rules of `tests/worker-logs.test.mjs` from the Workers repo.
- [ ] Every direct dependency has an exact version. No script calls `pnpm`.

**Verification:**
- [ ] `pnpm test` and `pnpm build` pass.
- [ ] `npx wrangler deploy --env dev --dry-run` passes.
- [ ] Manual: `pnpm dev` serves the page at `http://127.0.0.1:5174/apps/assist/`.

**Dependencies:** None.
**Files likely touched:** `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `wrangler.toml`, `index.html`, `src/worker/index.ts`, `src/worker/config.test.ts`.
**Estimated scope:** Medium. Config files are many but small.

#### Task 2: Domain contract

**Status:** done, 2026-11-25. Beyond the plan: the destination check also compares the API base, `Proposal` has `accountId`, and `validateProposal` returns a `validate:shape` issue for malformed input and never throws.

**Description:** Add the environment table, `environmentFromHostname`, the proposal types, and `validateProposal` with the four slice 0 checks.

**Acceptance criteria:**
- [ ] The table holds exactly the four API bases. `environmentFromHostname` maps `*.dev.`, `*.labs.`, `*.beta.`, and a host with no label, and returns no result for any other host.
- [ ] `validateProposal` returns an issue for each of the four checks in the spec, and no issue for a valid proposal.
- [ ] `domain` imports nothing from `client`, `worker`, or `ui`. A test checks the imports.

**Verification:** `pnpm test`. A builder `makeProposal({...})` serves the tests.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/environments.ts`, `src/domain/proposal.ts`, `src/domain/validate-proposal.ts`, their tests.
**Estimated scope:** Medium.

#### Task 3: Access check on every route

**Status:** done, 2026-11-25. Beyond the plan: two or more `ss_access` cookies give 401 (Task 5 must use the same rule), an untrusted `Origin` drops the cookie, a token without a user id gives 401, a key-load failure gives 503, and the `Cookie` header is removed before `ASSETS`. Before deploy, confirm the stored key format. Task 7: require `Origin` equal to the request origin on `POST /act`.

**Description:** Verify `ss_access` with RS512 through Web Crypto. Allow `Administrators` and `AdmSuperUsers`. Apply the check to assets and API. Skip the check only in local dev mode. Add `GET /apps/assist/api/session`.

**Acceptance criteria:**
- [ ] Tests with a generated key pair cover a valid token, an expired token, a wrong `iss`, a wrong `aud`, a wrong `alg`, a wrong group, and no cookie. The answers are 200, 401, or 403 as the spec says.
- [ ] Local dev mode applies only when `DEPLOYMENT_ENV` is `dev` and the request is from loopback over HTTP. A test proves that `labs` with loopback still checks.
- [ ] No code path logs, stores, or forwards the token. A test spies on `console` and checks that no token text appears.

**Verification:** `pnpm test`. Manual: `pnpm dev` still serves the page on localhost.
**Dependencies:** Task 1.
**Files likely touched:** `src/worker/access.ts`, `src/worker/keys.ts`, `src/worker/routes/session.ts`, `src/worker/index.ts`, `src/worker/access.test.ts`, `test/jwt.ts`.
**Estimated scope:** Medium.

### Checkpoint: Package and access

- [ ] `pnpm test` and `pnpm build` pass.
- [ ] `wrangler deploy --env dev --dry-run` passes.
- [ ] Nic reviews the access check before phase 2.

### Phase 2: Sign-in

#### Task 4: Own login and the API client

**Status:** done, 2026-11-25. Beyond the plan: the client builds each URL with `new URL` and refuses it unless the origin and path are unchanged, refuses control characters and any `%` in the path, sends `cache: "no-store"`, refuses `/auth/` routes, and hides the token from UI code behind `src/client/token-access.ts`. Sign-in checks the `UserId` and `MasterAccountId` claims.

**Description:** Add `auth.ts` with `POST /auth/token` and `POST /auth/refresh`, the own-login session, `createApiClient`, and `canWrite`.

**Acceptance criteria:**
- [ ] Tests with a fake `fetch` cover an unknown base, each bad path form, the trailing slash on a collection route, no call without `Authorization`, and the live write refusal.
- [ ] A 401 starts one refresh. Parallel calls wait for it and retry once. A failed refresh ends the session.
- [ ] The password is not held after `signIn` returns. Tokens are only in a closure. A test checks that `localStorage` and `sessionStorage` stay empty.

**Verification:** `pnpm test`.
**Dependencies:** Task 2.
**Files likely touched:** `src/client/auth.ts`, `src/client/session.ts`, `src/client/api.ts`, `src/client/allowlist.ts`, their tests.
**Estimated scope:** Medium.

#### Task 5: Cookie session mode

**Status:** done, 2026-11-25. The browser uses the Worker's cookie rule. A session with no `refresh` (cookie mode) now signs out on any 401 and returns `session-ended`. Own mode also returns `session-ended` when its refresh fails, so the UI uses `identity.mode` to choose the message.

**Description:** Read `ss_access` from `document.cookie` and take the environment from the hostname. Use the cookie value as the bearer token. On a 401, end the session with the spec's message.

**Acceptance criteria:**
- [ ] An unknown hostname gives no session and no API call.
- [ ] A live hostname gives a read-only session.
- [ ] A 401 ends the session. Assist does not refresh the cookie token.

**Verification:** `pnpm test`.
**Dependencies:** Tasks 2 and 4.
**Files likely touched:** `src/client/session.ts`, `src/client/cookie-session.ts`, its test.
**Estimated scope:** Small.

#### Task 6: UI shell with sign-in

**Status:** done, 2026-11-25. `pnpm dev` runs `wrangler dev --local` and Vite through `scripts/dev.mjs`. `--local` needs no Cloudflare login, but `env.AI` is not available in local dev. Task 7 must decide how the model runs locally. Open `http://127.0.0.1:5174/apps/assist/` (ports changed in Task 7).

**Description:** Add the token stylesheet with light and dark sets, Graphik from `frontend.schemeserve.com`, the top bar, the subject bar, the sign-in panel from `B01`, and the access message. After sign-in, call `GET /users/self` and show the name and the environment tag.

**Acceptance criteria:**
- [ ] `App` shows the sign-in panel in local dev mode, the access message on a 401 or 403 from `/api/session`, and the workspace after sign-in.
- [ ] The sign-in panel defaults to dev. Live shows the read-only note.
- [ ] The tag reads `DEV`, `LABS`, `BETA`, or "LIVE, read only" in mono.

**Verification:** `pnpm test` with Testing Library. Manual: on localhost, Nic signs in to dev and sees `DEV` and his name.
**Dependencies:** Tasks 3, 4, and 5.
**Files likely touched:** `src/ui/App.tsx`, `src/ui/SignIn.tsx`, `src/ui/TopBar.tsx`, `src/ui/SubjectBar.tsx`, `src/ui/tokens.css`, tests.
**Estimated scope:** Medium.

### Checkpoint: Sign-in

- [ ] Nic signs in on localhost to dev with own login, then signs out, then signs in to labs.
- [ ] Nic reviews the frame before phase 3.

### Phase 3: Echo loop

#### Task 7: Model adapter and the act route

**Status:** done, 2026-11-25. Deviations from the plan:

- `rate-limited` answers 429. Other model errors answer 502. A missing `AI_MODEL` gives `failed`. Without `env.AI` the route gives `no-binding`, and the Worker never uses the fake.
- `POST /act` needs `Content-Type: application/json` (else 415), and an `Origin` equal to the request origin. In local dev mode, any HTTP loopback origin passes. A token without `MasterAccountId` gets 403 `no_account`.
- Input limits refuse, never truncate: 20,000 characters for the message, 256 KiB for the body (413), 50 sources, 80 characters for a source name. The model output has no cap.
- `Source` has `fields?: string[]`. The Worker assigns the source ids. The browser builds summaries from fixed names and paths, never from record values.
- The route logs only `{event, kind}` on a model error.
- In local dev mode, `accountId` is `"0"` with a non-blocking `local:account` issue.
- Local dev reads the sandpit token from the keychain for the `AI` binding, and gives it only to wrangler. Ports are 5174 (Vite) and 8788 (wrangler), with `ASSIST_PORT` and `ASSIST_WORKER_PORT` overrides.

**Description:** Add the model adapter, the fake AI binding, and `POST /apps/assist/api/act`. The route calls the model once and returns a proposal that passes `validateProposal`.

**Acceptance criteria:**
- [ ] The adapter passes no output token cap and no reasoning cap. A test checks the request that reaches the fake binding.
- [ ] A platform error gives a typed `ModelError` and a 502 with a plain message. The route never returns an invalid proposal.
- [ ] The route logs no request body.

**Verification:** `pnpm test`, offline.
**Dependencies:** Tasks 2 and 3.
**Files likely touched:** `src/worker/model.ts`, `src/worker/routes/act.ts`, `test/fake-ai.ts`, tests.
**Estimated scope:** Medium.

#### Task 8: Workspace panels

**Status:** done, 2026-11-25. `Workspace` takes `conversation`, `composer`, `lastReply`, `messageCount`, `context`, and `proposal`. Task 10 keeps the composer state outside `Workspace`, because the composer remounts when the width crosses 1100. Sizes are stored under `ss-assist.panel-sizes` on pointer up and key events only. The context rail with the source count is not built. Local dev now serves on `localhost`, because Core answers 404 to a sign-in from an `Origin` with `127.0.0.1`.

**Description:** Add the three panels with drag dividers, the minimum widths, the sizes kept in `localStorage`, and the collapse at 1100, 800, and 640.

**Acceptance criteria:**
- [ ] No panel goes below its minimum width. A read or write failure of `localStorage` falls back to the default sizes.
- [ ] Below 1100 the conversation becomes a dock that keeps the composer. Below 800 the context stacks above the action. The proposal never collapses.
- [ ] The empty workspace shows the six starting-point cards as inactive, with "Comes in a later slice".

**Verification:** `pnpm test`. Manual: Nic resizes the window through 1440, 1000, 760, and 600.
**Dependencies:** Task 6.
**Files likely touched:** `src/ui/Workspace.tsx`, `src/ui/Divider.tsx`, `src/ui/StartingPoints.tsx`, `src/ui/layout.css`, a test.
**Estimated scope:** Medium.

#### Task 9: Proposal parts

**Status:** done, 2026-11-25. The component is `ProposalView`, with a `number` prop for the title. No path renders an enabled Confirm: with steps the reason is "Confirm comes in a later slice." `readOnly` is true for a read-only session or a proposal on live. `hasShape` now checks every field the UI renders, so a malformed proposal shows "The proposal is malformed" and never crashes.

**Description:** Render a proposal: the numbered title, the loop strip, the session strip, part 1 in the context panel, and parts 2 to 4. Add the Source row, Method badge, Issue row, Confirm box, and the read-only Banner.

**Acceptance criteria:**
- [ ] The Confirm box is blocked with the reason "Nothing to confirm" when there are no steps. On live, part 3 reads "No change can be signed off here".
- [ ] The Method badge shows the real model id and the duration. Ids are in mono.
- [ ] Each component has a test for each state that slice 0 uses.

**Verification:** `pnpm test`. Manual: Nic checks light and dark themes.
**Dependencies:** Tasks 2 and 8.
**Files likely touched:** `src/ui/Proposal.tsx`, `src/ui/parts/*.tsx` (five small files), tests.
**Estimated scope:** Medium. The part files are small.

#### Task 10: Echo loop end to end

**Status:** done, 2026-11-25. `LoopWorkspace` holds `useLoop` above `Workspace`, so the draft survives the dock switch. Each send reads `/users/self` again and sends only field names and a count. The browser validates the proposal again, and refuses a repeated proposal id or a proposal for another environment as "Act failed". In local dev mode only, the act body carries the session environment, so own login on labs and beta works locally. Part 1 shows the sources that the browser read. The message list is a `role="log"` live region.

**Description:** Connect the conversation and the composer. On send, load `/users/self` as a source, post the message and the source summary to `/api/act`, and show the proposal. The reply links to its proposal.

**Acceptance criteria:**
- [ ] The source summary holds field names and counts only, not the user record values. A test checks the request body.
- [ ] A test runs the loop with a fake `fetch` and the fake model, from send to a blocked Confirm.
- [ ] A model error shows in part 2 as a blocking issue. It does not show a proposal as ready.

**Verification:** `pnpm test`. Manual: on localhost, Nic completes the echo loop on dev with GLM 5.3.
**Dependencies:** Tasks 7, 8, and 9.
**Files likely touched:** `src/ui/Conversation.tsx`, `src/ui/Composer.tsx`, `src/ui/useLoop.ts`, a test.
**Estimated scope:** Medium.

### Checkpoint: Echo loop

- [ ] Spec success criteria 1, 3, 6, 7, 8, and 9 pass on localhost.
- [ ] Nic reviews before phase 4.

### Phase 4: Deploy by copy and docs

#### Task 11: Copy script

**Status:** done, 2026-11-25. Step 3 runs `npx npm@11.6.2`, because npm 10.9.7 (bundled with Node 22) fails on vitest 5.1.0 with `edgesOut`. The bundled npm 10.9.7 then runs `npm ci` from that lockfile. The script also refuses a target that is not a repository root. In a scratch clone at the Workers repo's `origin/dev`, all steps passed. On the Workers repo's local `main`, `worker-logs.test.mjs` fails on `workers/biscuits/wrangler.toml` without the copy. After review, the script copies only files that git tracks, refuses a source folder with uncommitted or untracked changes, and prints a reset command after a failure or a stop.

**Description:** Add `scripts/copy-to-workers.sh` as the spec describes, and the `copy:workers` script. The script stops before any commit in the Workers repo.

**Acceptance criteria:**
- [ ] The script refuses a dirty Workers repo and any branch other than `dev`.
- [ ] The copy has `package-lock.json` and no `pnpm-lock.yaml`, `node_modules`, `dist`, `.wrangler`, or `.dev.vars`.
- [ ] In the copy, `npm ci`, `npm test`, and `npm run build` pass, and the repo logs test passes.

**Verification:** Run the script into a scratch clone of the Workers repo, not Nic's working copy. A real copy waits for Nic's request.
**Dependencies:** Task 1. Run the full check after Task 10.
**Files likely touched:** `scripts/copy-to-workers.sh`, `package.json`, `README.md`.
**Estimated scope:** Small.

#### Task 12: Docs

**Status:** done, 2026-11-25. CLAUDE.md lists the pnpm commands. Questions 1, 2, and 3 have answers, with a note on the guest token from `Origin`. Testing patterns and coding standards describe this stack. The three non-null `!` in `src/worker/` were removed, so the rule holds without an exception.

**Description:** Record what slice 0 established.

**Acceptance criteria:**
- [ ] CLAUDE.md Common Commands lists the pnpm commands.
- [ ] `docs/core-contract-questions.md` has the answers to questions 1 and 3, with file and line.
- [ ] `docs/testing-patterns.md` and `docs/coding-standards.md` have their empty sections filled for TypeScript, React, and vitest. `docs/index.md` lists any new page.

**Verification:** `/harness-audit` reports no tier-1 drift.
**Dependencies:** Task 10.
**Files likely touched:** `CLAUDE.md`, `docs/core-contract-questions.md`, `docs/testing-patterns.md`, `docs/coding-standards.md`, `docs/index.md`.
**Estimated scope:** Medium. Docs only.

### Checkpoint: Complete

- [ ] All tests pass and the build is clean.
- [ ] Spec success criteria 1, 1a, 3, 6, 7, 8, 9, and 10 are met.
- [ ] Criteria 2, 4, and 5 wait for the deploy. Nic decides when it starts.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `api-framework` derives the public key from the private signing key. Assist would then hold a key that can sign tokens. | High at deploy | The verifier takes only a public key. Nic chooses the binding at deploy. If it is the private key, the loader derives the public key and keeps no reference to the private key. |
| `ss_access` may be `HttpOnly` on some host. Then cookie mode cannot read it. | High | The launcher reads it in script today. Task 5 can only be tested on a deployed host. If it fails, the browser asks the Worker for the token, which needs a decision. |
| Workers AI allows 20 requests per minute for each paid model on the account. All Workers on the account share it. | Low in slice 0 | The echo loop makes one call per message. A 429 shows as a blocking issue in part 2. [Model Analysis](../doing/model-analysis.md) measures the effect on later slices. |
| npm resolves other transitive versions than pnpm. | Medium | Exact versions for direct dependencies. Task 11 runs the tests under npm in the copy. |
| `/auth/token` skips 2FA. | Medium | Own login runs on local dev only. The gate in the spec blocks other use before `/auth/login`. |

## Open questions

None for the build.

At deploy, Nic and the CEO choose the key binding: a public-key secret, or the private signing key as `api-framework` uses. Task 3 does not wait for that choice. The verifier takes a public `CryptoKey`. A small loader in `src/worker/keys.ts` reads the binding, and only the loader changes at deploy.
