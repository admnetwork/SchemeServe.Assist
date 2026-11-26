---
type: Guide
title: "Spec: Slice 0, the skeleton"
description: The Worker package, both sign-in modes, the session and environment binding, the model adapter, the proposal contract, the workspace frame, an echo loop, and a deploy to dev by copy.
tags: [spec, slice-0, worker, ui, auth]
timestamp: 2026-11-25T00:00:00Z
---

# Spec: Slice 0, the skeleton

Status: approved by Nic, 2026-11-25. Complete, 2026-11-25. Moved to `done/`.
Source: slice 0 in [Rewrite Brief](../../rewrite-brief.md#slice-order). Frame and components: `design/README.md`.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Contracts](#contracts)
- [Deploy by copy](#deploy-by-copy)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Open questions](#open-questions)

## Objective

Slice 0 gives every later slice its base: the package, the sign-in, the session, the model adapter, the proposal contract, and the workspace frame.
It ends with one feature that Nic can use in the UI on dev: the echo loop.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`.

User stories:

1. As a staff member on `<tenant>.dev.schemeserve.com`, I open `/apps/assist`. The workspace opens with the `DEV` tag and my name. I do not sign in again.
2. As a developer on `localhost`, I pick an environment, sign in with user name, password, and account id, and get the same workspace.
3. As a user who is not in `Administrators` or `AdmSuperUsers`, I open `/apps/assist` and get "You do not have access". No API route answers me.
4. As a staff member, I type a message. Assist shows a proposal in four parts. Part 1 lists what was read. Part 2 shows the model and its reply. Part 3 says "Nothing to confirm". Part 4 is empty.
5. As a staff member on a live hostname, I see "LIVE, read only". Part 3 reads "No change can be signed off here".

Out of scope: any SchemeServe write, the step runner, Publish, History opened, subject search, attachments, voice, the Mono remote, and `/auth/login`.

## Decisions for this slice

Nic's answers on 2026-11-25:

| Topic | Decision |
|---|---|
| Own-login route | `POST /auth/token`, as in the experiment, so testing starts soon. It skips 2FA, PIN, and password-expiry checks. **Gate:** before own login runs anywhere other than local dev, switch to `POST /auth/login` with its 2FA step. |
| Token renewal | Use the refresh token with `POST /auth/refresh`. Keep the access token and the refresh token in memory only. Discard the password after sign-in. |
| Own-login location | Local dev only. Deployed Workers always need `ss_access`. |
| Usable feature | The echo loop. See story 4. |

Facts from the research of 2026-11-25. Each cites its source:

- Core issues no `ss_access` cookie and has no cookie authentication. The API takes a bearer token. `SchemeServe.BaseApi/Middleware/OriginHeaderAuthentication.cs:43-100`.
- A request without `Authorization` can succeed as a guest. So the client must never send an API call without a token.
- Token response: `{Expiry, AccessToken, RefreshToken}`. `SchemeServe.BaseApi/Auth/Models/JwtTokenResponse.cs:10-17`.
- Lifetimes: access 15 minutes, refresh 14 hours. `SchemeServe.BaseApi/appsettings.base.json:47-48`.
- Role claim: `AccessGroup`. Account claim: `MasterAccountId`. `SchemeServe.BaseApi/Auth/Services/JwtTokenService.cs:496-519`.
- CORS: one policy, any origin, method, and header, on every environment. `SchemeServe.BaseApi/Startup.cs:295-301`.
- The root of each service, such as `/schemes`, answers 307 without a trailing slash. A deeper path, such as `/schemes/12/questions`, does not. That answer probably has no CORS headers. `SchemeServe.BaseApi/Middleware/CourtesyRedirect.cs:29-32`, prefixes in `RoutePrefixes.cs:69`.
- Session proof: `GET /users/self` returns `Username`, `Firstname`, `Surname`, `AccessGroup`. `SchemeServe.UsersApi/Controllers/UsersController.cs:130-139`.
- Local verification of `ss_access` in a Worker: RS512 with Web Crypto, keys from Secrets Store. `workers/api-framework/src/security.ts:9-131` in the Workers repo.
- The launcher decodes `ss_access` in browser script, so the cookie is readable by script. `workers/schemeserve-apps/public/index.html:246-291`.

These facts answer questions 1 and 3 in [Core Contract Questions](../../core-contract-questions.md#session-and-access). Write the answers there as part of this slice.

## Tech stack

| Concern | Choice |
|---|---|
| Language | TypeScript `^5.7`, `strict: true`. |
| Worker | Wrangler `4.153.0`, the version in `the-codex`. `compatibility_date = "2026-05-08"`. |
| UI | React `^18.3.1`, Vite `^6.4`. |
| Tests | vitest. jsdom and `@testing-library/react` for UI tests. |
| Model | Workers AI through `env.AI`. The model id is the `AI_MODEL` variable in `wrangler.toml`. |
| Package manager | pnpm here, with a committed `pnpm-lock.yaml`. The copy to the Workers repo converts to npm. See [Deploy by copy](#deploy-by-copy). |

New dependencies need Nic's approval at plan time. The plan lists each one with its reason.

## Commands

Run every command from `ss-assist-app/`. Add them to the CLAUDE.md Common Commands section in this slice.

```bash
pnpm install --frozen-lockfile   # install from the lockfile
pnpm dev                  # vite dev server and wrangler dev, local dev mode
pnpm build                # tsc --noEmit, then vite build
pnpm test                 # vitest run, offline
pnpm typecheck            # tsc --noEmit for all parts
pnpm copy:workers         # deploy by copy, see below. Nic requests each run.
npx wrangler deploy --env dev --dry-run   # check the config without a deploy
```

## Project structure

```
ss-assist-app/
  package.json, package-lock.json, tsconfig.json, vite.config.ts, vitest.config.ts
  wrangler.toml            # envs dev, labs, beta, live. Full logs block in each.
  index.html               # Vite entry
  src/
    domain/                # pure code. No network, no DOM.
    client/                # browser only. SchemeServe client, session, binding, allowlist.
    worker/                # the Worker entry, routes, access check, model adapter.
    ui/                    # React workspace.
  test/
    fake-ai.ts             # the fake AI binding
  README.md                # local dev, deploy by copy
```

`vite.config.ts`: `base: "/apps/assist/"`. The build output goes to `dist/`, which the `ASSETS` binding serves.

`wrangler.toml`:

- `main = "src/worker/index.ts"`.
- `[assets] directory = "./dist"`, `binding = "ASSETS"`, `not_found_handling = "single-page-application"`, `run_worker_first = true`.
- Routes per environment: `*.<env>.schemeserve.com/apps/assist` and `/apps/assist/*`. For live: `*.schemeserve.com/apps/assist` and `/apps/assist/*`.
- `workers_dev = false`, `preview_urls = false`.
- `[observability.logs]` with `enabled = true`, `invocation_logs = true`, `persist = true`, in each environment that overrides observability.
- `[env.<env>.ai] binding = "AI"` in each environment.
- Secrets Store bindings for the JWT keys, issuer, and audience, as in `ss-spatialkey-api/wrangler.toml:32-50`.
- `DEPLOYMENT_ENV` variable: `dev`, `labs`, `beta`, or `live`.

## Module structure

Imports go one way: `ui` may import `client` and `domain`. `client` and `worker` may import `domain`. `domain` imports nothing from the other parts. `worker` never imports `client` or `ui`.

### domain

- `proposal.ts`: the proposal types. See [Contracts](#contracts).
- `validate-proposal.ts`: `validateProposal(p): Issue[]`. The UI shows a proposal as ready only when the list is empty.
- `environments.ts`: the environment table and `environmentFromHostname(host)`.

### client

- `environments.ts` re-exports the domain table. It adds no base.
- `auth.ts`: `signIn({environment, username, password, accountId})` calls `POST /auth/token`. `refresh()` calls `POST /auth/refresh`. One refresh at a time. Parallel calls wait for it.
- `session.ts`: the session identity `{mode, environment, base, accountId, userId, revision}`. `assertCurrent(identity)` throws when the identity has changed. Two modes:
  - `cookie`: read `ss_access` from `document.cookie`. Take the environment from the hostname. Use the cookie value as the bearer token. On a 401, show "Your SchemeServe session has ended. Sign in to SchemeServe again." Do not refresh.
  - `own`: tokens from `auth.ts`, held in a closure. Never in storage.
- `api.ts`: `createApiClient(session)`. It refuses a base that is not in the table. It refuses a path with `//`, `..`, `%2e`, `\`, or `#`. It adds a trailing slash to a service root route that the caller marks as `collection`. It always sends `Authorization`. It discards a response that arrives after the identity changes.
- `allowlist.ts`: `canWrite(session)` is true only when the base is in the table, the environment is not `live`, and the session is not read-only. A non-GET call fails when `canWrite` is false, except for `/auth/token` and `/auth/refresh`.

### worker

- `index.ts`: the router. `/apps/assist/api/*` goes to the API routes. All other paths go to `ASSETS`, after the access check.
- `access.ts`: `checkAccess(request, env)`. Verify `ss_access` with RS512 through Web Crypto, as `api-framework/src/security.ts` does. Check `alg`, `exp`, `nbf` with 30 seconds of skew, `iss`, `aud`, and `kid`. Allow `Administrators` or `AdmSuperUsers` in `AccessGroup`. Return 401 with no cookie and 403 with the wrong group. Never log the token. Never store it. Never forward it.
- Local dev mode: when `DEPLOYMENT_ENV` is `dev` and the request comes from loopback over HTTP, skip the check. In any other case, the check runs.
- `routes/session.ts`: `GET /apps/assist/api/session` returns `{environment, accessGroup, userId}` from the verified claims. In local dev mode it returns `{mode: "local"}`.
- `routes/act.ts`: `POST /apps/assist/api/act`. Body `{message, sources}`. Calls the model adapter once. Returns a `Proposal`. Validates the proposal with `validateProposal` before the response. Logs no request body.
- `model.ts`: the one model adapter. `run({task, messages}): Promise<{text, model, durationMs}>`. It sets no output token cap and no reasoning cap. It maps a platform error to a typed `ModelError`. All model calls go through it. The interface allows a second provider later.
- Headers on every response: a CSP with `connect-src 'self'` and the four API bases, `font-src` for `frontend.schemeserve.com`, and `X-Content-Type-Options: nosniff`.

### ui

The frame and components come from `design/README.md`. Slice 0 builds only what the echo loop shows.

- `App.tsx`: starts the session. Shows the sign-in panel, the access message, or the workspace.
- `SignIn.tsx`: artboard `B01`. Environment choice, user name, password, account id. Live shows "Live is read only. Assist can read and answer there, not write." The panel shows only in local dev mode.
- `TopBar.tsx`: product name, environment tag in mono, "History, 0 proposals" (inactive), user name.
- `SubjectBar.tsx`: "No subject yet". "Open or find" is inactive.
- `Workspace.tsx`: three panels. Conversation 340, Context 400, Proposal fills the rest. Minimums 300, 320, 480. Dividers drag. Sizes are kept in `localStorage`. Collapse at 1100, 800, and 640 as the design README says.
- `Conversation.tsx`, `Composer.tsx`: messages and the composer. A reply links to its proposal.
- `Proposal.tsx`: numbered title, "This session" strip, loop strip, parts 2 to 4. Part 1 is the Context panel.
- Components for this slice: Source row, Method badge, Issue row, Confirm box (blocked state), Banner (read only), Starting-point card (inactive, with "Comes in a later slice").
- `tokens.css`: semantic colour tokens. Light and dark are two token sets on `:root`. Graphik from `frontend.schemeserve.com`, as in `dashboards/ui/src/styles/index.css:1-30`. Ids in mono.

The echo loop:

1. **Load.** The browser calls `GET /users/self`. It records a source: name, environment, `/users/self`, time read, size in fields.
2. **Act.** The browser posts the message and the source summary to `/api/act`. The source summary holds the field names and counts, not the user record values. The Worker calls the model with the message. The Worker returns a proposal with the model's reply as evidence in part 2.
3. **Apply.** Part 3 has no steps. The Confirm box is blocked with the reason "Nothing to confirm". Part 4 shows "Not run".

## Contracts

The proposal type has the four parts from the brief. Later slices fill more fields. They do not change the shape.

```ts
type Proposal = {
  id: string;
  title: string;
  environment: EnvironmentName;
  context: { sources: Source[]; notRead: string[] };
  action: {
    method: { kind: "code" } | { kind: "model"; model: string; task: string; durationMs: number };
    coverage: Coverage[];      // empty in slice 0
    evidence: Evidence[];
    questions: Question[];
    issues: Issue[];           // a blocking issue blocks Confirm
  };
  change: { steps: Step[] };   // empty in slice 0
  result: { steps: StepResult[] } | null;
};
```

`Step` holds `n`, `operation`, `target`, `destination` (`{environment, base, accountId}`), `before`, `after`, and `checks`. `before` and `after` come from the record. They never come from model text.
`validateProposal` checks in slice 0:

- Every step's destination equals the proposal's environment.
- A proposal on `live` has no steps.
- `before` is present for every step that changes an existing record.
- Every id is unique.

## Deploy by copy

`scripts/copy-to-workers.sh <path-to-workers-repo>` does these steps. Nic requests each run.

1. Refuse to run if the Workers repo has uncommitted changes, or if its branch is not `dev`.
2. Copy `ss-assist-app/` to `workers/ss-assist-app/`. Leave out `node_modules/`, `dist/`, `.wrangler/`, `.dev.vars`, and `pnpm-lock.yaml`.
3. Run `npm install --package-lock-only` in the copy to write `package-lock.json`.
4. Run `npm ci`, `npm test`, and `npm run build` in the copy.
5. Run `node --test tests/worker-logs.test.mjs` from the Workers repo root.
6. Stop. Nic reviews the diff and commits it in the Workers repo.

Risk: npm and pnpm can resolve different transitive versions. To limit the risk, `package.json` pins every direct dependency to an exact version. Step 4 proves the npm install in the copy.
`package.json` scripts must not call `pnpm`, so that they run under npm in the copy.

## Code style

- Follow [Coding Standards](../../coding-standards.md). This slice fills its empty TypeScript and React sections with the conventions below.
- Return a typed result for an expected failure. Throw only for a broken rule, such as a stale session.
- Name things by domain concept: `Proposal`, `Source`, `Step`, `Session`.
- One React component per file. Function components and hooks. No global state library in slice 0.
- No `any`. No non-null `!` outside tests.
- Comments and UI text follow `.agent/skills/asd-ste100/SKILL.md`.

```ts
export function canWrite(session: Session): boolean {
  return isKnownBase(session.base) && session.environment !== "live" && !session.readOnly;
}
```

## Testing strategy

- vitest for all parts. Tests sit beside the code as `*.test.ts` and `*.test.tsx`.
- `domain`: unit tests for `validateProposal`, `environmentFromHostname`, and the environment table.
- `client`: unit tests with a fake `fetch`. Cover the unknown base, the bad paths, the trailing slash, the refresh with parallel calls, the stale identity, the live write refusal, and no call without `Authorization`.
- `worker`: tests that call the Worker's `fetch` handler with a test key pair. Cover a valid token, an expired token, a wrong `iss` or `aud`, a wrong group, no cookie, and local dev mode only on loopback with `DEPLOYMENT_ENV = dev`. The act route uses `test/fake-ai.ts`.
- `ui`: Testing Library tests for sign-in, the access message, the live banner, and the blocked Confirm box. One test runs the echo loop with a fake `fetch` and the fake model.
- Tests run offline. No test calls SchemeServe or Workers AI.
- Fill the empty sections of [Testing Patterns](../../testing-patterns.md) in this slice.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Run `pnpm test` and `pnpm build` before each commit.
- Verify `ss_access` on the server for every route outside local dev mode.
- Keep tokens in memory only.

Ask first:

- Add a dependency that the plan does not list.
- Change the routes, the environment table, or a Secrets Store binding name.
- Run `scripts/copy-to-workers.sh`. Nic requests each copy.

Never:

- Call SchemeServe from the Worker, or from an agent session.
- Store, log, or forward `ss_access` or any own-login token.
- Write to SchemeServe in this slice.
- Commit a file from `inputs/`, or the Graphik font files.
- Use own login outside local dev before the switch to `/auth/login`.

## Success criteria

1. `pnpm install --frozen-lockfile`, `pnpm test`, and `pnpm build` pass in `ss-assist-app/`.
1a. In the copied folder, `npm ci`, `npm test`, and `npm run build` pass.
2. `node --test tests/worker-logs.test.mjs` in the Workers repo passes with the package copied in.
3. On `localhost`, Nic signs in to dev with own login and completes the echo loop.
4. On a dev tenant hostname, Nic opens `/apps/assist`, sees `DEV` and his name, and completes the echo loop with no sign-in panel.
5. A user outside `Administrators` and `AdmSuperUsers` gets 403 from every route on the deployed dev Worker.
6. A live hostname shows "LIVE, read only". The client refuses a non-GET call there. A test proves the refusal.
7. Part 2 shows the real model id and the duration. Part 3 shows "Nothing to confirm". No button writes.
8. At 1440, 1000, 760, and 600 wide, the frame collapses as the design README says. The proposal never collapses.
9. Light and dark themes come from one token set each.
10. Answers to questions 1 and 3 are in `docs/core-contract-questions.md`.

## Answered questions

Nic's answers on 2026-11-25:

1. **Model for the echo loop.** GLM 5.3, `AI_MODEL = "@cf/zai-org/glm-5.3"`. Source: the Workers AI model page, read 2026-11-25. The adapter sends no `max_completion_tokens` and no `reasoning_effort`, so the model default `max` applies. A separate model analysis spec covers the generative and decision roles, Clef included. The echo loop does not wait for it.
2. **Secrets Store bindings.** Assist uses the existing `SS-JWT-SIGNING-KEY-A-{ENV}`, `-B-`, issuer, and audience secrets from store `e21dcfc04fb34214a9b2c20d1a731d33`.
3. **Hostname to environment.** `*.dev.schemeserve.com` is dev, `*.labs.` is labs, `*.beta.` is beta. A host with no environment label is live.
4. **Local API base.** Dev is the default choice in the own-login panel.
5. **Builds connection.** Nic creates it with the CEO when a deploy starts. Nic decides when. Success criteria 2, 4, and 5 wait for that deploy. The slice is complete in code before it.

6. **Package manager.** pnpm in this repo. The copy converts to npm, because the Workers repo allows only npm with a committed `package-lock.json` (`docs/rewrite-brief.md:195`).

## Open questions

None.
