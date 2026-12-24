---
cardLabel: S14
type: Guide
title: "Plan: Slice 14, usage and cost logging"
description: Ordered tasks with acceptance criteria and checkpoints for slice 14. Measure and deliver usage events to Arden first, then the job and the Core call count, then the usage page and the first report.
tags: [plan, slice-14, usage, cost, arden]
timestamp: 2026-12-23T00:00:00Z
---

# Plan: Slice 14, usage and cost logging

Status: draft for Nic, 2026-12-04.
Spec: [Slice 14, usage and cost logging](slice-14-usage-cost-logging.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards. The usage page uses the existing workspace parts and tables.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.

The spec holds the design. A task cites the spec and does not restate it. Read the cited section before you start a task.

## Overview

Slice 14 builds in the [phase order of the spec](slice-14-usage-cost-logging.md#phases):

1. **Phase 0, split the Worker.** Tasks 1 to 3. Assist deploys as `ss-assist-api` and `ss-assist-ui`, and only the API Worker binds the keys. Phase A starts after Checkpoint 0.
2. **Phase A, measure and deliver.** Tasks 4 to 9. Each model call and each conversion gives one Arden record.
3. **Phase B, the job and the Core calls.** Tasks 10 to 13. Each record has a job, and Core logs the SchemeServe calls of the job under the same id.
4. **Phase C, the usage page.** Tasks 14 to 18. An AdmSuperUser reads the cost for each site, workflow, and job, and exports it.

**Deploy while in flight.** Each task merges alone and leaves dev usable. The design needs no CTO sign-off (Nic, 2026-12-23). [The gate](slice-14-usage-cost-logging.md#the-gate) holds labs and beta. Do not approve the labs or beta job in CircleCI during this slice.

**Start condition.** Build on `main`. Slice 11 runs at the same time. Slice 14 touches `src/worker/routes/act.ts`, `src/worker/index.ts`, and the act callers. Slice 11 also changes the build-plan and build-page tasks in `act.ts`. The second to merge resolves the conflict.

## Facts found while planning

These facts add to [The code today](slice-14-usage-cost-logging.md#the-code-today) of the spec.

- **One Worker serves the API and the static files.** `src/worker/index.ts:127-180` checks the host and the access, then serves an API path or an asset. The page gate and the API share that check. `wrangler.toml` binds `ASSETS`, `AI`, and the four Secrets Store records.
- **The session route answers the page gate.** `GET /apps/assist/api/session` gives the verified environment, access group, and user id (`src/worker/routes/session.ts:7-11`). The UI Worker can use its status as the gate.
- **The key slots already hold a private key.** A slot is `{ keyId, notBefore, expiresAt, privateKeyPem }` or a public-key form (`src/worker/keys.ts:1-10`). The loader derives the public key and keeps no private key (`keys.ts:64-80`). It does not read `approvedForSigning` (`keys.ts:87-106`). So the signer needs its own slot reader. It can reuse the PEM forms of `keys.ts`.
- **The access result has no user name.** `AccessAllowed` is `{ userId, accountId, accessGroup, environment }` (`src/worker/access.ts:12`). `accountId` is the `MasterAccountId` claim (`access.ts:164`). The System JWT needs a `Username`. `api-framework` uses `SchemeServe-<service>` when it has none (`workers/api-framework/src/logging.ts:50`). Assist uses `SchemeServe-ss-assist`.
- **The `fetch` handler takes no `ctx`.** `export default { async fetch(request, env) }` (`src/worker/index.ts:127-128`). `waitUntil` needs the third parameter.
- **Two routes call the model.** `api()` sends `/act` and `/convert` (`index.ts:111-125`). `act()` takes the model and the decider as parameters (`src/worker/routes/act.ts:388-394`), so a test can give a fake.
- **The adapter reads two token counts.** `readUsage` returns `promptTokens` and `completionTokens` (`src/worker/model.ts:289-297`). The decider returns no token count (`model.ts:373-395`). A failed call throws `ModelError` with a kind and a platform detail (`model.ts:118-150`, `:326-339`).
- **Five browser files call the act route.** `ACT_ROUTE` is in `src/ui/useLoop.ts:13`. Five files use it: `useLoop.ts`, `useSchemeEdit.ts`, `case/useCaseRequest.ts`, `rules/useRulesRequest.ts`, and `ingest/mapping-run.ts`. `ingest/convert-file.ts` calls the convert route.
- **One browser client sends every SchemeServe call.** It sets the headers in one place (`src/client/api.ts:213-222`).
- **The allowlist has no read POST.** `canSend` allows a GET, an auth POST, a check route with `canCheck`, or a write route with `canWrite` (`src/client/allowlist.ts:155-161`). `canCheck` allows live (`allowlist.ts:109-115`). The Arden search is a read POST, so it needs a new list that uses `canCheck`.
- **The AdmSuperUser test exists.** `isAdmSuperUser` (`src/client/claims.ts:48`). The export panel already uses it (`src/ui/LoopWorkspace.tsx:691`).

## Architecture decisions

The plan adds no architecture decision. The spec holds each one:

- The shared `domain/usage`, the adapter that reports and never delivers, and the one outbound `fetch`: [Module structure](slice-14-usage-cost-logging.md#module-structure).
- The signer that reads the algorithm from the key record: [Post-quantum readiness](slice-14-usage-cost-logging.md#post-quantum-readiness).
- The job id as a browser GUID, in `X-Assist-Job` and in `x-ss-correlationid`: [The job and the header](slice-14-usage-cost-logging.md#the-job-and-the-header). A call outside a job sends neither header.

## Tasks

### Phase 0: split the Worker

#### Task 1: The UI Worker entry

Status: done. Merged to `main` on 2026-12-07. The page gate sends the `Cookie` and the `Origin` of the page request, and no other header, so the access check still refuses an untrusted `Origin`.

**Description:** Spec [Phase 0](slice-14-usage-cost-logging.md#phase-0-split-the-worker), step 1. Add `src/worker/ui.ts`. It checks the host, sends the page gate to `GET /apps/assist/api/session` through the `API` binding, forwards `/apps/assist/api/*` to `API`, and serves `ASSETS`. Move the security header code to a module that both entries import.

**Acceptance criteria:**
- [ ] A page request with a 200 from the session route gets the asset, with the security headers of today. The cookie does not go to `ASSETS`.
- [ ] A 401, a 403, a 503, or a thrown `API` call gives the denial text of today's Worker, with the same status. No asset.
- [ ] An API path goes to `API` with its method, headers, and body as sent. The reply comes back as the API Worker gave it.
- [ ] A host of another environment gives 404, as today. Local dev mode skips the gate, as today.

**Verification:**
- [ ] `ui.test.ts` passes, with a fake `API` binding and a fake `ASSETS`.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/worker/ui.ts`, `src/worker/ui.test.ts`, `src/worker/headers.ts` (moved from `index.ts`)

**Estimated scope:** Medium

#### Task 2: The two Wrangler configs and local dev

Status: done. Merged to `main` on 2026-12-07. One `wrangler dev` process runs both Workers. The e2e Worker runs the UI entry in front of the API entry. Task 3 must add the dry run of `wrangler.api.toml` to `build:dev`. The Workers repo check `tests/worker-logs.test.mjs` must also read `wrangler.api.toml`.

**Description:** Spec Phase 0, steps 2 to 5. `src/worker/index.ts` serves the API paths only. Add `wrangler.api.toml`. Move `AI` and the Secrets Store bindings to it. `wrangler.toml` points at `ui.ts` and adds the service binding `API`. `scripts/dev.mjs` starts `wrangler dev` with both configs.

**Acceptance criteria:**
- [ ] `config.test.ts` checks each environment of both files. The UI config has no `secrets_store_secrets` and no `ai`. The API config has no `routes`, and `workers_dev` and `preview_urls` are false. Both keep invocation logs off.
- [ ] The API entry gives 404 for a path outside `/apps/assist/api/`.
- [ ] `pnpm dev` serves the app at `http://localhost:5174/apps/assist/`, and one act call works through the UI Worker.

**Verification:**
- [ ] `config.test.ts`, `index.test.ts`, and the dev script tests pass.
- [ ] `npx wrangler deploy --env dev --dry-run` and `npx wrangler deploy -c wrangler.api.toml --env dev --dry-run` pass.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 1

**Files likely touched:**
- `wrangler.toml`, `wrangler.api.toml`, `src/worker/index.ts`, `src/worker/config.test.ts`, `src/worker/index.test.ts`, `scripts/dev.mjs`, `scripts/dev-env.mjs`

**Estimated scope:** Medium

#### Task 3: The deploy copy and the project docs

Status: done. Merged to `main` on 2026-12-07. The copy refuses a package that does not hold both configs and both entries. `build:dev` dry-runs both Workers. The Workers repo needs the changes of the section "Workers repo changes for the two Workers" of `ss-assist-app/README.md` in the same branch as the first copy. Its Assist deploy script refuses the new UI config until then.

**Description:** Spec Phase 0, steps 6 and 7. `scripts/copy-to-workers.sh` copies both configs. Write the Workers repo changes in the copy notes. The pipeline of `ss-assist-app` deploys the API Worker before the UI Worker, as `ss-workflows-app` does. The Workers config test reads both files. Update the Runtime and Deploy rows of `CLAUDE.md`.

**Acceptance criteria:**
- [ ] A copy to a scratch folder holds both configs and the new entry.
- [ ] `CLAUDE.md` names `ss-assist-api-{env}` and `ss-assist-ui-{env}`, and says that only the API Worker binds the keys and `AI`.

**Verification:**
- [ ] The copy script test passes.
- [ ] The STE linter gives 0 new hard findings on `CLAUDE.md`.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 2

**Files likely touched:**
- `scripts/copy-to-workers.sh`, its test, `README.md`, `CLAUDE.md`

**Estimated scope:** Small

### Checkpoint 0: two Workers on dev

- [ ] All tests pass and the build is clean.
- [ ] Nic requests a copy to the Workers repo, with the pipeline change, and deploys dev.
- [ ] Nic opens Assist on dev and runs one ingestion of a synthetic submission, as before.
- [ ] In the Cloudflare dashboard, `ss-assist-ui-dev` has no Secrets Store binding and no AI binding. `ss-assist-api-dev` has no route.

### Phase A: measure and deliver


#### Task 4: The usage event and the rate table

Status: done. Merged to `main` on 2026-12-07. A conversion event has the optional field `textChars`. A test checks that each model the Worker can call is in the rate table. So a model call never fails the check for its model. `checkUsageEvent` never throws.

**Description:** Spec phase A, steps 1 and 2, and phase B, step 2. Add `domain/usage/event.ts`, `domain/usage/rates.ts`, and `domain/usage/workflow.ts`, by [The usage event](slice-14-usage-cost-logging.md#the-usage-event).

**Acceptance criteria:**
- [ ] `checkUsageEvent` accepts an event that matches the schema exactly. It refuses an extra field, a value in the wrong form, a number outside 0 to 1,000,000,000, and a record over 4 KiB.
- [ ] One million tokens of each kind give the neurons of the pricing page, for each of the four models. A model id that is not in the table gives no neurons.
- [ ] Each of the 10 act tasks has a workflow.

**Verification:**
- [ ] `event.test.ts`, `rates.test.ts`, `workflow.test.ts` pass.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/domain/usage/event.ts`, `src/domain/usage/rates.ts`, `src/domain/usage/workflow.ts`, and their tests

**Estimated scope:** Small

#### Task 5: The adapter reports each call

Status: done. Merged to `main` on 2026-12-07. The adapter and the decider give a report only when a platform call starts. A report has no task for Clef, so the collector of Task 9 adds it from the route. The collector also checks the task against `MODEL_TASKS`. A task that is not in that list gives one failure line, sends nothing, and never throws.

**Description:** Spec phase A, step 3, and the Clef part of step 4. The model adapter and the decider call an observer for each platform call, on success and on failure. The model inputs do not change.

**Acceptance criteria:**
- [ ] The observer gets one report for a reply, for a platform error, and for a bad reply.
- [ ] A reply with no usage gives no token count and no failure.
- [ ] The inputs to `env.AI.run` are equal with and without an observer, for each task. No code sets `max_tokens` or an effort for usage.

**Verification:**
- [ ] `model.test.ts` and `decision.test.ts` pass, with the new cases.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 4

**Files likely touched:**
- `src/worker/model.ts`, `src/worker/decision.ts`, `src/worker/model.test.ts`, `src/worker/decision.test.ts`

**Estimated scope:** Medium

#### Task 6: The Arden record

Status: done. Merged to `main` on 2026-12-07. The record holds the ids in lowercase, as Arden returns them. For a job summary, the record needs a status from 100 to 599, else the map gives null. The sink of Task 8 must send nothing for a null record and write the failure line `usage_event_invalid`.

**Description:** Spec phase A, step 6. Add `domain/usage/arden-record.ts`. It maps an event to the `ArdenLogInput` body by the table of [The Arden record](slice-14-usage-cost-logging.md#the-arden-record), and a search row back to an event.

**Acceptance criteria:**
- [ ] Each kind maps field by field. `MessageId` and `CorrelationId` are GUIDs. With no job, `CorrelationId` is a new GUID and `RequestParameters.job` is `none`.
- [ ] `ResponseHeaders` is `{}`. `Status`, `Result`, and both bodies are null. `RequestIpAddress` is empty.
- [ ] A row maps back to the same event. A row that does not match the schema maps to null.

**Verification:**
- [ ] `arden-record.test.ts` passes.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 4

**Files likely touched:**
- `src/domain/usage/arden-record.ts`, `src/domain/usage/arden-record.test.ts`

**Estimated scope:** Small

#### Task 7: The System JWT signer

Status: done. Merged to `main` on 2026-12-23. The token also has the standard .NET name claim, because Core and the other Workers set it on their tokens. A bad slot does not stop the other slot. A key id must have 40 hex characters, as in `api-framework`. A key record with no `alg` is RS512. The signer gives null for each fault and writes no log line, so the sink of Task 8 must write the failure line. No code calls the signer until Task 8.

**Description:** Spec phase A, step 7. Add `worker/usage/signing.ts`, the signer of [What Assist reuses](slice-14-usage-cost-logging.md#what-assist-reuses). It reads the A and B slots. It takes the first key that is approved for signing and valid for 120 s plus 60 s. The algorithm comes from the key record, and RS512 is the only accepted value. `keys.ts` does not change.

**Acceptance criteria:**
- [x] The claims are `UserId`, `Username`, `MasterAccountId`, `AccountId`, `ClientId` 0, `TokenType` `FULL`, and `AccessGroup` `System`. `Username` is `SchemeServe-ss-assist` or the user name. The token has the two sink permissions and no other. It has `iss`, `aud`, `iat`, `nbf`, and `exp` 120 s later. The header is `RS512` with the `kid`.
- [x] A slot can have no approved key, a public key only, an expired key, or another algorithm. Each such slot gives no token and no error text.
- [x] A token signed by the signer passes the existing `access.ts` verification with the test keys.

**Verification:**
- [x] `signing.test.ts` passes, with the keys of `test/jwt.ts`.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 3. The signer needs the key slots in the API Worker only.

**Files likely touched:**
- `src/worker/usage/signing.ts`, `src/worker/usage/signing.test.ts`, `test/jwt.ts`

**Estimated scope:** Medium

#### Task 8: The Arden sink

Status: done. Merged to `main` on 2026-12-23. For Task 9:

- Make one `ardenSink` for each request, with the verified access or `local`. Call `deliver(sink, event, ctx)` for each event.
- For a user with no site, give the event `siteId` 0. The sink then sends nothing and writes `usage_no_site` once for the request.
- The sink also refuses an event whose site, user, or environment is not that of the verified access.
- For a job summary, Task 12 gives the sink the status of the usage route in `summaryStatus`.
- No route calls the sink until Task 9.

**Description:** Spec phase A, steps 8 and 9. Add `worker/usage/sink.ts` (the `UsageSink` interface and `deliver`), `worker/usage/arden-sink.ts`, and `test/fake-usage-sink.ts`. The sink delivers by [Delivery to Arden](slice-14-usage-cost-logging.md#delivery-to-arden). Add `ARDEN_LOG_DISABLED = "false"` to each environment in `wrangler.api.toml`. Add [the rule exception](slice-14-usage-cost-logging.md#the-rule-exception) to two `CLAUDE.md` rules: "The Worker never calls SchemeServe" and "Do not use a shared service credential". It is a settled rule (Nic, 2026-12-23).

**Acceptance criteria:**
- [x] A 403, a 500, a `false`, a time-out, and a thrown `fetch` each write one line `{service, code, messageId, correlationId}` and nothing else. No case sends a second call or uses another host.
- [x] The off-switch, an unknown environment, and local dev mode give no call. An event that fails `checkUsageEvent` gives no call and the code `usage_event_invalid`.
- [x] The Worker source has exactly one call of the global `fetch`, in `arden-sink.ts`. The test matches the global `fetch` only. A binding call, such as `env.ASSETS.fetch` or `env.API.fetch`, does not count. Do not weaken the test when a binding call trips it. No record or log line holds a JWT or the cookie.
- [x] A request whose `accountId` is null gives no call and one failure line with the code `usage_no_site`.

**Verification:**
- [x] `arden-sink.test.ts`, the one-`fetch` test, the credential test, and `config.test.ts` pass.
- [x] `npx wrangler deploy -c wrangler.api.toml --env dev --dry-run` passes.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Tasks 3, 4

**Files likely touched:**
- `src/worker/usage/sink.ts`, `src/worker/usage/arden-sink.ts`, `test/fake-usage-sink.ts`, `wrangler.api.toml`, `src/worker/config.test.ts`, `../CLAUDE.md`

**Estimated scope:** Medium

#### Task 9: Every model call and conversion gives an event

Status: done. Merged to `main` on 2026-12-23.

- Local dev mode makes no collector, so it measures and sends nothing.
- The `tokens` count of a conversion goes in `completionTokens`, because it counts the converted text. A conversion has no neurons.
- A PDF conversion has no `fileKind`, because the schema has no PDF kind. The browser sends only a DOCX today.
- A route that throws after a platform call still gives the event of the call, with the status 500.
- For a user with no site, the reply names no event.

**Description:** Spec phase A, step 5, and the convert part of step 4. Add `worker/usage/collector.ts`. The `fetch` handler takes `ctx`. `api()` makes one collector for each request and gives the act and convert routes its observer. After the reply, the Worker delivers each event in `waitUntil` and names the last one in `X-Assist-Usage-Event`. The routes add the sizes that they measure: submission characters, file bytes and kind, unit pages, and facts.

**Acceptance criteria:**
- [x] Each act task and the convert route give events of the right kind, task, workflow, and sizes, each passing `checkUsageEvent`.
- [x] A sink that throws, or a sink whose promise fails, changes no reply.
- [x] A request that the Worker refuses before the platform call gives no event.
- [x] The route test sends every act task and echo through the Worker, with and without the observer of the collector. `FakeAi.calls` are equal. This closes the criterion "for each task" of Task 5.
- [x] The events of `case-status` and `choose-option` carry their task. The collector adds the task from the route, because a Clef report has no task.

**Verification:**
- [x] The route test sends every act task and the convert route through the Worker, with the fake AI and the fake sink.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Tasks 2, 5

**Files likely touched:**
- `src/worker/usage/collector.ts`, `src/worker/index.ts`, `src/worker/routes/act.ts`, `src/worker/routes/convert.ts`, and their tests

**Estimated scope:** Medium

### Checkpoint A: records in Arden

- [x] All tests pass and the build is clean.
- [x] The key slots of dev need no check by Nic (2026-12-23). `ss-signingkeys-api` fills them and marks each new key as approved. The other Workers sign from the same slots. After the deploy, look for `arden_delivery_failed` lines.
- [x] The same Workers repo change adds `ARDEN_LOG_DISABLED` to the API variables that `infra/scripts/deploy-assist.mjs:50` allows. Without it, the script refuses the deploy.
- [x] Nic requests a copy to the Workers repo and deploys dev. Done 2026-12-23: Workers `main` at `786b9cd`, from Assist `780f01ce`.
- [x] Nic runs one ingestion of a synthetic submission on dev. Then he does the check by Nic of [spec phase A](slice-14-usage-cost-logging.md#phase-a-measure-and-deliver).
- [x] Record in the spec which token fields a real GLM 5.3 reply gives. Field names and presence only.

### Phase B: the job and the Core calls

#### Task 10: The ingestion job

**Description:** Spec phase B, steps 1, 3, and 4, by [The job and the header](slice-14-usage-cost-logging.md#the-job-and-the-header). Add `domain/usage/job-context.ts`. The Worker reads the header into each event. The ingestion makes a job id at the drop or paste of a submission. It sends the header on each act and convert call of the job, with the input kind, bytes, pages, characters, and files.

**Acceptance criteria:**
- [x] A good header fills `jobId` and the `browser` fields. Each bad form, and a header of 8 KB, gives an event with no job and never a 4xx.
- [x] Each act and convert call of one ingestion sends the same job id. A new submission gets a new id.

**Verification:**
- [x] `job-context.test.ts`, the route test, and the ingest tests pass.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 9

**Files likely touched:**
- `src/domain/usage/job-context.ts`, `src/worker/usage/collector.ts`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/mapping-run.ts`, `src/ui/ingest/convert-file.ts`

**Estimated scope:** Medium

#### Task 11: The correlation header on SchemeServe calls

**Description:** Spec phase B, steps 6 to 9, for the ingestion. Nic does the preflight check of step 6 in his final test on dev, after the merge (2026-12-24). If a gateway refuses the header, set `SEND_CORRELATION_ID` in `src/client/api.ts` to `false`. `createApiClient` takes an optional job id and sends it as `x-ss-correlationid` on each call. The ingestion gives its client the job id while the job is open.

**Acceptance criteria:**
- [x] A client with a job id sends the header with that id on each method. A client with no job id sends no such header. The client never sends a value that is not a GUID.
- [ ] On dev, the upload and the attach of one ingestion still work with the header.
- [ ] If the preflight fails, the header goes off, and Nic raises a Core request.

**Verification:**
- [x] `api.test.ts` passes, with the new cases.
- [ ] Manual check by Nic on dev: the preflight, then one ingestion with upload and attach.

**Dependencies:** Task 10

**Files likely touched:**
- `src/client/api.ts`, `src/client/api.test.ts`, `src/ui/ingest/useIngest.ts`

**Estimated scope:** Small

#### Task 12: The job summary

**Description:** Spec phase B, steps 10 and 11, for the ingestion. Add `worker/routes/usage.ts` for `POST /apps/assist/api/usage`. The ingestion sends the summary at the read-back, at a failure, or when the person removes the submission.

**Acceptance criteria:**
- [x] A good summary gives one `job-summary` event. A body with an extra key, a bad value, or over 4 KiB gives a 400 and no event.
- [x] The site and the user of the event come from the token, never from the body.
- [x] A rate limit binding, keyed by user id, refuses the 31st summary in a minute with a 429 and no event. A test uses a fake binding.
- [x] One ingestion sends exactly one summary, with `browserEvents` equal to the count of `X-Assist-Usage-Event` replies.

**Verification:**
- [x] `usage.test.ts` and the ingest tests pass.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 10

**Files likely touched:**
- `src/worker/routes/usage.ts`, `src/worker/routes/usage.test.ts`, `src/worker/index.ts`, `src/ui/ingest/useIngest.ts`, `wrangler.api.toml`

**Estimated scope:** Medium

#### Task 13: Jobs for the other workflows

**Description:** Spec phase B, steps 5, 8, and 12. Scheme edit, rules, case, and build open a job at the send of each request in words. Export and import open one at the start of each run. Each sends `X-Assist-Job` on its act calls, gives its client the job id, and sends one summary at the end.

**Acceptance criteria:**
- [ ] Each workflow sends one job id on all its act calls and its SchemeServe calls, and one summary.
- [ ] The reads before a job, such as find and open a scheme, send no job id.

**Verification:**
- [ ] The tests of each hook pass, with the new cases.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Tasks 8, 9

**Files likely touched:**
- `src/ui/useSchemeEdit.ts`, `src/ui/rules/useRulesRequest.ts`, `src/ui/case/useCaseRequest.ts`, `src/ui/useLoop.ts`, `src/ui/bundle/useImportRun.ts`

**Estimated scope:** Medium

### Checkpoint B: one job in Arden

- [ ] All tests pass and the build is clean.
- [ ] The Workers repo change adds `ratelimits` to the keys that `infra/scripts/deploy-assist.mjs` allows for the API Worker, with the one entry `USAGE_RATE_LIMIT`. Without it, the script refuses the deploy.
- [ ] After a copy and a deploy to dev, Nic runs one ingestion. Then he does the check by Nic of [spec phase B](slice-14-usage-cost-logging.md#phase-b-the-job-the-input-size-and-the-api-calls).
- [ ] Record in the spec how a Core record of a browser call differs from a record of a call between services.

### Phase C: the usage page

#### Task 14: The Arden search client

**Description:** Spec phase C, step 1, by steps 2 to 7 of [The usage page](slice-14-usage-cost-logging.md#the-usage-page). Add `client/logs.ts`. Add a read-POST list to the allowlist for `POST /logs/search/adm`. `canCheck` gates the list, so the search works on each environment, live included.

**Acceptance criteria:**
- [x] The usage search filters `RequestPath` `StartsWith` `/apps/assist/usage/`, the dates, and an optional `SiteId`.
- [x] The read loop works with paging and without it. The client counts a row that does not match the schema and leaves it out.
- [x] The parse of a Core record keeps the method, the path, the status code, the site, the user, and the times only.

**Verification:**
- [x] `logs.test.ts` and `allowlist.test.ts` pass.
- [ ] Manual check by Nic on dev: one search for one day returns the usage rows of Checkpoint B.

**Dependencies:** Task 6

**Files likely touched:**
- `src/client/logs.ts`, `src/client/logs.test.ts`, `src/client/allowlist.ts`, `src/client/allowlist.test.ts`

**Estimated scope:** Small

#### Task 15: The report

**Description:** Spec phase C, step 2. Add `domain/usage/report.ts`, pure code that turns rows into the tables of [The usage page](slice-14-usage-cost-logging.md#the-usage-page), steps 6 and 8. USD is an estimate with the rate date.

**Acceptance criteria:**
- [x] Fixed rows give fixed tables. A repeated message id counts once.
- [x] A job with no summary, or with fewer call rows than `browserEvents`, is not complete. The report leaves it out of the cost for each job.
- [x] The report does not count a Core record of another site or user. It does not count a usage row as a Core call.

**Verification:**
- [x] `report.test.ts` passes.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Tasks 1, 3

**Files likely touched:**
- `src/domain/usage/report.ts`, `src/domain/usage/report.test.ts`

**Estimated scope:** Medium

#### Task 16: The usage page

**Description:** Spec phase C, step 3. Add `ui/usage/`, the page of [The usage page](slice-14-usage-cost-logging.md#the-usage-page), with "Count Core calls". The Usage entry shows only for an AdmSuperUser. A person who is not an AdmSuperUser gets a message that the page needs one.

**Acceptance criteria:**
- [x] An AdmSuperUser sees the cost for each site, workflow, and job for a period.
- [x] Each figure shows its class (Cloudflare cost or load on Core) and its source (measured or reported by the browser). USD says "estimate" with the rate date.
- [x] The page writes nothing to browser storage.

**Verification:**
- [x] UI tests from fixed rows pass.
- [ ] Manual check by Nic on dev: the page shows the jobs of Checkpoint B.

**Dependencies:** Tasks 11, 12

**Files likely touched:**
- `src/ui/usage/UsagePage.tsx`, `src/ui/usage/useUsageReport.ts`, `src/ui/LoopWorkspace.tsx`, and their tests

**Estimated scope:** Medium

#### Task 17: Export CSV

**Description:** Spec phase C, step 4. Add `ui/usage/usage-csv.ts` and "Export CSV". The file holds the rows of the period, the sums, and the Core figures of each job that the page counted.

**Acceptance criteria:**
- [ ] The CSV gives the same figures as the page.
- [ ] Each column names its class and its source.

**Verification:**
- [ ] `usage-csv.test.ts` passes.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 16

**Files likely touched:**
- `src/ui/usage/usage-csv.ts`, `src/ui/usage/usage-csv.test.ts`, `src/ui/usage/UsagePage.tsx`

**Estimated scope:** Small

#### Task 18: Docs

**Description:** Spec phase C, step 5. Add `docs/usage-logging.md`: the event, the delivery, the page, and the rules. Add the usage rules to `docs/security-checklist.md`. Add the doc to `docs/index.md`.

**Acceptance criteria:**
- [ ] The doc names the one outbound route, the token scope, the trust split, and the failure count query.
- [ ] The security checklist has a check for each rule of the exception.

**Verification:**
- [ ] The doc links resolve.

**Dependencies:** Task 17

**Files likely touched:**
- `docs/usage-logging.md`, `docs/security-checklist.md`, `docs/index.md`

**Estimated scope:** Small

### Checkpoint C: the gate

- [ ] All tests pass and the build is clean.
- [ ] Nic exports the first 500 events of dev, or more. He adds the Worker request count and the CPU percentiles from Cloudflare analytics, and the failure count from Workers Logs.
- [ ] Nic picks a quiet window with at least 10 ingestions, no eval run, and no local dev. There, the neurons of each model are within 5% of the Workers AI dashboard.
- [ ] Over those 500 events or more, at most 1 event in 100 failed delivery.
- [ ] Nic gives the report to the CTO. The CTO accepts it. Then the gate on labs and beta is open.

## Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| The service binding changes a long model call | Medium | Checkpoint 0 runs a whole ingestion on dev before Phase A. |
| The dev slots hold no key approved for signing | High | Checkpoint A starts with Nic's check. Each failed signing writes a failure line. |
| A gateway refuses `x-ss-correlationid` in a preflight | Medium | Task 11 checks it before any code. Without it, the Cloudflare cost still works. |
| A shared correlation id changes the upload or the attach | Medium | Task 11 checks both on dev. |
| Merge conflicts with slice 11 in `act.ts` | Low | The second to merge resolves them. |
| The live sink or search differs from the Core source | Medium | Checkpoints A and B check them on dev before the page work. |

## Open questions

None for the plan. Nic decided on 2026-12-23 that the `CLAUDE.md` exception of Task 8 is a settled rule and needs no CTO sign-off. The open questions of the spec (O2, O5, O6) do not block a task.
