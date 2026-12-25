---
type: Guide
title: "Spec: Slice 14, usage and cost logging"
description: Record what each Assist job costs SchemeServe in model tokens and neurons, Worker load, and SchemeServe API calls. Each record has the site, the user, the job, the workflow, and the input size. The Worker writes each usage event to Arden through the logs sink, with its own System token. A usage page in Assist reads Arden and gives the cost for each site, workflow, and job. It gates the deploy to labs and beta.
tags: [spec, slice-14, usage, cost, logging, observability, arden, workers-ai]
timestamp: 2026-12-23T00:00:00Z
---

# Spec: Slice 14, usage and cost logging

Status: approved by Nic. The design needs no CTO sign-off (Nic, 2026-12-23). It follows the CTO's steer of 2026-12-04. Other apps in the Workers repo already deliver to Arden in this way. One CTO gate stays: he accepts the first cost report before labs and beta.
Source: the CTO's request, and Nic's decisions of 2026-12-04 in session, on the CTO's steer.
Core facts cite `../SchemeServe.Core` at commit `96789ef9a` (master, 2026-11-30). Workers repo facts cite `../SchemeServe.CloudFlare.Workers` at commit `55bdb33` (2026-11-26). Phase 0 cites `workers/AGENTS.md`, `workers/ss-workflows-app`, and `.circleci/WORKER-PIPELINES.md` at `origin/main` commit `b4fde81`. Cloudflare facts cite the official docs, read on 2026-12-04.
Gate: this slice gates the deploy of Assist to labs and beta. See [The gate](#the-gate).
Depends on: [Slice 0](../done/slice-0-skeleton.md) for the model adapter and the access check, and [Slice 5](slice-5-ingestion-and-quotes.md) for the ingestion job.

## Summary

1. **What it measures.** One usage event for each Workers AI call and each file conversion: model, tokens, computed neurons, duration, and outcome. Each event has the site, the user, the job, the workflow, and the input size.
2. **Where it goes.** The Assist Worker posts each event to Arden through `POST /logs/sink`, with its own short-lived System JWT. This is the `api-framework` pattern of the Workers repo. Assist adds no store.
3. **Two Workers.** Phase 0 splits Assist into `ss-assist-api` and `ss-assist-ui`, as the Workers repo requires. Only the API Worker binds the signing keys and `env.AI`. The UI Worker serves the static files and binds no key.
4. **Load on Core.** The browser sends the job id on each SchemeServe call of a job. Core logs those calls in Arden under that id, so Core counts them, not the browser.
5. **The report.** An AdmSuperUser-only usage page in Assist reads Arden and gives the cost for each site, workflow, and job, with a CSV export.
6. **Trust.** The Worker measures every Cloudflare cost figure. The page marks a number from the browser as reported, and no cost figure uses it.
7. **Rule change.** One narrow exception to "The Worker never calls SchemeServe": one route, a System identity, and usage events only. Every business read and write stays in the browser with the user's own token.
8. **First estimate.** About $0.18 of model cost for each synthetic submission (E3 run 7). Worker requests cost far less. The records replace this estimate with measured figures.
9. **Post-quantum.** The token stays RS512, as Core and every SchemeServe token are today. The signer takes the algorithm from the key, so it moves to ML-DSA with the platform. [Post-quantum readiness](#post-quantum-readiness) lists the changes in Assist and the Workers repo.
10. **Open for the CTO.** The price unit (O2), with the context of the build so far, and the loss tolerance (O6).

- [Summary](#summary)
- [Objective](#objective)
- [The gate](#the-gate)
- [Decisions for this slice](#decisions-for-this-slice)
- [Assumptions to check](#assumptions-to-check)
- [Facts](#facts)
- [The usage event](#the-usage-event)
- [Who measures each number](#who-measures-each-number)
- [Delivery to Arden](#delivery-to-arden)
- [The Arden record](#the-arden-record)
- [The usage page](#the-usage-page)
- [Limits](#limits)
- [Post-quantum readiness](#post-quantum-readiness)
- [Phases](#phases)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)
- [Not verified](#not-verified)

## Objective

The CTO blocks the deploy of Assist past dev until SchemeServe can monitor what Assist costs.
The main interest is data ingestion: the submission attach, `extract-facts`, `map-submission`, and the PDF and DOCX reads.
The purpose is to calibrate a price, if SchemeServe offers ingestion to clients.

Today Assist records no usage. The model adapter reads the token counts of a reply, and no route keeps them ([The code today](#the-code-today)).
The Worker writes one log line, for a model error only (`src/worker/routes/act.ts:501`).

This slice records one usage event for each unit of cost, with who caused it and for which job.
The events go to Arden, SchemeServe's in-house observability tool. A usage page in Assist reads them back and adds them up.
The slice measures. It never limits a model call, a token count, or an effort.

The users:

- The CTO reads the cost for each site, workflow, and job, and the cost of one ingestion against its input size.
- Nic checks the usage of a job on dev, and exports the report.
- The platform team owns Arden.

User stories:

1. For each Workers AI call, Arden has a record of the model, the tokens, the neurons, the duration, and the outcome.
2. Each record names the site, the user, the job, the workflow, and the input size.
3. For each job, the usage page gives the count of the SchemeServe API calls, from Core's own records in Arden, labelled as load on Core.
4. As an AdmSuperUser, I open the usage page in Assist. I see the cost for each site, workflow, and job in a period, and I export it as CSV.
5. A usage event holds usage fields only, because a cost record needs nothing more.
6. A failed delivery never changes what the person sees. Each failure is countable.

Out of scope:

- A usage limit or a quota.
- A price for clients, billing, and alerts.
- The usage of the eval Worker (`ss-assist-app/eval/`). Its runs are in [Model Results](../../model-results.md).
- AI Gateway.
- A Cloudflare store of usage events.
- The page-view log of Sch-6679.

## The gate

The CTO blocks the deploy of Assist to labs and beta until this slice passes on dev. Nic recorded the gate on 2026-12-04.

1. Do not approve the labs job or the beta job of `ss-assist-app` in CircleCI before the gate passes.
2. The gate passes when success criteria 1 to 11 pass on dev and the CTO accepts the first cost report. That report comes from the usage page on dev.
3. Phases 0 to C are the gate.
4. Deploys to dev continue.

## Decisions for this slice

Nic's decisions on 2026-12-04. The decisions on the sink, the token, and the rule exception follow the CTO's steer.
The last four rows are Nic's answers of the same day to earlier open questions.

| Topic | Decision |
|---|---|
| Cost scope | Model calls, Worker load, and SchemeServe API calls. |
| Model calls | For each Workers AI call: tokens and neurons, the model id, the workflow, the duration, and the outcome. |
| Worker load | Requests, CPU time or wall time where measurable, and uploaded file bytes. |
| API calls | The count of the SchemeServe API calls of each job. They are load on Core, not a Cloudflare cost. Each figure has that label. |
| Who counts the API calls | Core, not the browser. See [The SchemeServe calls of a job](#the-schemeserve-calls-of-a-job). |
| Attribution | Each record has the site (the client tenant), the user, the job id and the workflow, and the input size: pages, characters, and file kind. |
| Sink | Arden, through `POST {API base}/logs/sink`. It is the only sink. Assist adds no Cloudflare store of usage events. Workers Analytics Engine as a second sink was not chosen: Arden gives the join to Core by job id and the AdmSuperUser read. If criterion 9 fails, a second sink is the first fix to examine. |
| Identity | The Assist Worker signs its own short-lived System JWT with the shared signing keys in Cloudflare Secrets Store. This is the deploy standard of the Workers repo (`api-framework`). |
| Worker split | Phase 0 splits the one Worker into `ss-assist-api-{env}` and `ss-assist-ui-{env}`, as `workers/AGENTS.md:24-25` requires. The private key then never loads in the Worker that serves the static files. The source stays one `ss-assist-app` package with two Wrangler configs. See [Phase 0](#phase-0-split-the-worker). |
| Rule exception | "The Worker never calls SchemeServe" gets one narrow exception. See [The rule exception](#the-rule-exception). |
| Workers Logs | They keep only the delivery failures, with no payload. See [Failure handling](#failure-handling). |
| Report | An AdmSuperUser-only usage page in Assist. The browser reads Arden with the user's own token and adds up the rows. |
| Model route bodies | Arden does not hold the input and the output of the Worker's own model routes, which is acceptable. Every SchemeServe call that Assist makes goes through the Core API, and Core already logs it in Arden. |
| Data rule scope | "Do not persist case or client data" applies to Assist's own storage: browser storage, and any store that Assist adds. It does not apply to Arden, which holds request and response bodies today for fault finding. |
| AI Gateway | Not used. |
| Slice | The number is 14. See [The gate](#the-gate). |
| Retention | Arden keeps a record for at least 90 days. See [Limits](#limits), item 3. |
| Cloudflare plan | The account is on Workers Paid at list prices. The rate table uses the public pricing page. |
| Arden search paging | Core removed `LIMIT` and `OFFSET` in `f6e3c8b83` on purpose. See [Limits](#limits), item 4. |
| Calibration period | Not set in this spec. The test data shows when there is enough. |
| CSV export reminder | None. Nic exports the CSV by hand when he needs a copy past the retention (2026-12-07). |

This spec also makes seven proposals. They are part of the design, with no separate sign-off. Each home section marks its proposal and gives the reason.

- `Status` of the Arden record is null, not `usage`: [The Arden record](#the-arden-record).
- `IsAdmEndpoint` is true on each usage record: [The Arden record](#the-arden-record).
- The delivery runs on live too: [What Assist changes, and why](#what-assist-changes-and-why).
- Local dev mode delivers nothing: [What Assist changes, and why](#what-assist-changes-and-why).
- The loss tolerance: [Limits](#limits), item 2.
- A record holds no USD: [The usage event](#the-usage-event), rule 5.
- A rate limit on the summary route: [Risks](#risks), "A flood through the summary route".

## Assumptions to check

1. The site of a record is the `MasterAccountId` claim of the verified `ss_access` token (`src/worker/access.ts:164-165`). It names the client tenant.
2. A job is one run of one workflow that the person starts. Examples: one submission from the drop to the read-back, one scheme edit request, one export.
3. Price calibration needs the cost of each job against its input size. It does not need the content of the input.
4. The first users are SchemeServe staff, so a number that the browser reports is good enough for calibration. It is not good enough for billing a client.
5. The key slots of each environment hold a private key that is approved for signing. Other Workers bind the same secret names and sign with them (`workers/ss-mcp-api/wrangler.toml:43`). An agent session cannot read a secret, so Nic checks it.

## Facts

### Cloudflare prices

Read on 2026-12-04. Each price is in USD.

| Item | Price | Source |
|---|---|---|
| Workers AI | $0.011 for each 1,000 neurons. 10,000 neurons each day at no charge. | https://developers.cloudflare.com/workers-ai/platform/pricing/ |
| `@cf/zai-org/glm-5.3` | $1.400 per M input tokens, $0.260 per M cached input tokens, $4.400 per M output tokens. 127273, 23636, and 400000 neurons per M tokens. | Same page, and https://developers.cloudflare.com/workers-ai/models/glm-5.3/ |
| `@cf/cloudflare/clef` | $0.240 per M input tokens. 21818 neurons per M input tokens. No output price. | Pricing page |
| `@cf/cloudflare/clef-flash` | $0.038 per M input tokens. 3455 neurons per M input tokens. | Pricing page |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | $0.270 per M input tokens, $0.850 per M output tokens. 24545 and 77273 neurons per M tokens. | Pricing page |
| `env.AI.toMarkdown()` | "free for most format conversions". An image conversion can use Workers AI models, which can cost. | https://developers.cloudflare.com/workers-ai/features/markdown-conversion/ |
| Workers Paid | $5 minimum each month for the account. 10 million requests included, then $0.30 per million. 30 million CPU milliseconds included, then $0.02 per million. No charge for duration. | https://developers.cloudflare.com/workers/platform/pricing/ |
| Static assets | "Requests to static assets are free and unlimited." A request that matches `run_worker_first` always invokes the Worker. | https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ |

The prices of GLM 5.3, Clef, and Clef-flash agree with [Model Analysis](model-analysis.md#platform-facts), read on 2026-11-25.
All four environments use one Cloudflare account (`docs/rewrite-brief.md`, Deployment). So every other Worker of the account shares each included amount.

### Cloudflare behaviour

| Fact | Source |
|---|---|
| A paid model takes 20 requests each minute for each account and model, with standard Workers AI billing. | https://developers.cloudflare.com/workers-ai/platform/limits/ |
| In a deployed Worker, `performance.now()` and `Date.now()` "only advance or increment after I/O occurs". The page gives no API for a Worker to read its own CPU time. | https://developers.cloudflare.com/workers/runtime-apis/performance/ |
| The GraphQL dataset `workersInvocationsAdaptive` gives `requests`, `errors`, `subrequests`, `cpuTimeP50`, and `cpuTimeP99` for each `scriptName`. It gives one month of data for dates up to three months ago. | https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/ |
| Workers Logs indexes the fields of a logged JSON object. Retention is 7 days at most. The Query Builder counts events with filters. | https://developers.cloudflare.com/workers/observability/logs/workers-logs/ and https://developers.cloudflare.com/workers/observability/query-builder/ |

### The code today

| Fact | Where |
|---|---|
| Every model call goes through the one adapter. `workersAiModel` makes the generative calls, and `workersAiDecider` makes the Clef calls. | `src/worker/model.ts:341`, `:373` |
| The adapter reads `usage.prompt_tokens` and `usage.completion_tokens`. No route uses them. | `src/worker/model.ts:289-297`, `:363` |
| The types of the binding allow `prompt_tokens_details.cached_tokens` and `completion_tokens_details.reasoning_tokens`. The adapter does not read them. | `CompletionUsage` in `@cloudflare/workers-types` 5.20261110.1 |
| The Clef reply has `usage.input_tokens` and `usage.output_tokens`. The reader keeps `inputTokens`. | `src/worker/decision.ts:107-108`, `:135` |
| One route makes the model calls: `POST /apps/assist/api/act`. It has 12 tasks, and each task makes one call. | `src/worker/routes/act.ts:389-397`, `:418` |
| GLM 5.3 tasks: `echo`, `scheme-edit`, `rules-request`, `case-request`, `extract-facts`, `map-submission`, `build-plan`, `build-page`, `write-submission`, `find-personal`, `match-options`. Clef tasks: `case-status`, `choose-option`. Vision task: `read-page`. | `src/worker/routes/act.ts`, `src/worker/prompts/` |
| One route converts a file: `POST /apps/assist/api/convert` calls `env.AI.toMarkdown()` for a DOCX of at most 10 MiB. | `src/worker/routes/convert.ts:121-135`, `src/domain/ingest/submission.ts:32` |
| The browser reads a PDF with pdf.js. The PDF never goes to the Worker. A page that code cannot read goes to `read-page` as an image of at most 6 MiB of data URI. | `src/ui/ingest/convert-file.ts`, `src/domain/ingest/page-vision.ts:34` |
| The submission text goes to the Worker in each `extract-facts` and `map-submission` body, at most 200,000 characters. | `src/worker/routes/act.ts`, `src/domain/ingest/submission.ts:69` |
| The attach sends the file from the browser to SchemeServe: `POST /fileuploads/upload`, then `POST /documents/`. | `src/client/documents.ts:61-62` |
| Every SchemeServe call goes through one function of the browser client. | `src/client/api.ts:203-227` |
| The Worker checks the user and the site of each request, outside local dev mode. | `src/worker/access.ts:137-166`, `src/worker/index.ts:141-165` |
| The Worker binds the shared key slots `JWT_SIGNING_KEY_A_STORE` and `JWT_SIGNING_KEY_B_STORE`. Today it uses them only for the check of `ss_access`, and its loader keeps no private key. | `wrangler.toml`, `src/worker/keys.ts:1-10`, `:65-77` |
| The Worker knows the API base of each environment from one list. | `src/domain/environments.ts:5-11` |
| The Worker serves each asset request too, because `run_worker_first = true`. | `wrangler.toml:13` |
| Application logs are on and kept. Invocation logs are off, because they record the `ss_access` cookie. | `wrangler.toml:19-26`, `src/worker/config.test.ts` |
| The browser has no job id today. | A search of `src/` |

### The Arden write path

Assist follows this pattern. [Delivery to Arden](#delivery-to-arden) states what Assist reuses, adds, and changes.
The first table cites `workers/api-framework/` in the Workers repo. The second table cites Core.

What `api-framework` does:

| Fact | Where |
|---|---|
| `sendArdenLog` posts one record to `/logs/sink` of the API base. | `src/logging.ts:43-65`, `:54` |
| It checks the base first: HTTPS, no port, no path, and a host of `api.schemeserve.com` or `api.<dev, labs, or beta>.schemeserve.com`. | `schemeServeOrigin`, `src/logging.ts:36-41` |
| It signs a new token for each delivery. The claims: `UserId`, `Username`, `MasterAccountId` and `AccountId` as the site, `ClientId` 0, `TokenType` `FULL`, `AccessGroup` `System`. | `src/logging.ts:49-53` |
| The token has only the sink permission: `INCLUDE/SYSTEM/LogsApi/logs/sink` and `INCLUDE/GLOBAL/LogsApi/logs/sink`, each `CS`. | `src/logging.ts:52` |
| The token is RS512, with `kid`, `iss`, `aud`, `iat`, `nbf`, and `exp` 120 s later. The signer takes the first key that is approved for signing and valid for the whole life of the token. | `signToken`, `src/security.ts:133-143` |
| The call has a 3 s limit and `redirect: "manual"`. It has no retry. The body goes through `redactCredentials`. | `src/logging.ts:55-57` |
| The sink must answer with HTTP success and the JSON value `true`. | `src/logging.ts:58-59`, `:66-78` |
| A failure writes one line to the Cloudflare log: `{service, code: "arden_delivery_failed", messageId, correlationId}`. It holds no payload, no token, and no error text. | `src/logging.ts:60-64` |
| The delivery runs in `waitUntil`, after the response. | `src/logging.ts:111` |
| `ARDEN_LOG_DISABLED=true` is the off-switch. It is not the default. | `src/logging.ts:83`, `README.md:196` |
| Request and response bodies are off by default. A service turns them on with `logBodies` after a review of its data. The framework captures only complete JSON bodies up to 32 KiB. | `README.md:190-194`, `src/logging.ts:6`, `:15-33` |

What the sink in Core does:

| Fact | Where |
|---|---|
| The sink route is `POST /logs/sink`, with `ServiceAuthorise` and `AdmOnlyAccess`. It forbids a caller that is not the System user. It returns a boolean. | `SchemeServe.LogsApi/Controllers/ArdenWriterController.cs:11-29` |
| The System user is a caller whose access group is `System`. | `SchemeServe.BaseApi/Models/LoggedInUser.cs:372-378` |
| The body is `ArdenLogInput`. It is an HTTP audit record. It has no typed field for tokens, neurons, cost, job, or workflow. | `SchemeServe.Libs/SchemeServe.Core.ArdenLogging/Models/ArdenLogInput.cs:13-40` |
| Arden drops a record whose `MessageId` or `CorrelationId` is not a GUID. The route then answers `false`. | `SchemeServe.Core.ArdenLogging/Extensions/ArdenLogInputExtensions.cs:12-14`, `SchemeServe.LogsApi/BLL/ArdenLogWriterService.cs:39-43` |
| An accepted record goes to a queue in memory, of 10,000 records in the base settings. A background task writes batches to Postgres. A batch that fails goes to storage and is moved later. | `ArdenLogWriterService.cs:45-88`, `SchemeServe.LogsApi/DAL/ArdenQueue.cs:31-45`, `SchemeServe.LogsApi/appsettings.json:3`, `DAL/PostgresDbContext.cs` |
| The queue mode is `DropWrite`: a full queue drops the new record. | `ArdenQueue.cs:31-38` |
| Arden stores `RequestParameters` as `jsonb`. The key of a row is the start date with the message id. | `SchemeServe.LogsApi/DAL/ArdenDb.cs:592`, `Models/ArdenLogDb.cs:10-13` |

### The Arden read path

| Fact | Where |
|---|---|
| `POST /logs/search/adm` searches the records. It needs an AdmSuperUser. | `SchemeServe.LogsApi/Controllers/ArdenQueryController.cs:37-50` |
| Arden does not log the search itself. | `ArdenQueryController.cs:15` |
| The body has `StartDate`, `EndDate`, `Filters`, and the page options. With no dates, the search covers today in UTC only. | `Models/ArdenLogSearch.cs:11-20`, `Models/ArdenLogDbSearch.cs:16-17` |
| A filter has a column key, an operator, and a value. The operators are `Equals`, `NotEquals`, `Contains`, `NotContains`, `StartsWith`, `EndsWith`, `GreaterThan`, `LessThan`, and `PathMatch`. | `ArdenLogSearch.cs:46-82` |
| For an AdmSuperUser the search covers every site, unless a `SiteId` filter narrows it. It returns records with `IsAdmEndpoint` true or false. | `ArdenLogDbSearch.cs:15`, `DAL/ArdenDb.cs:400-413`, `:525-537` |
| Each row of the reply has `RequestParameters` as a JSON object, the site, the user, the path, the dates, and the status code. | `Models/ArdenLogOutput.cs:8-52` |
| When `Status` of a row has text, the reply replaces its status code with the code of that task status. Any text that is not a task status gives 404. | `BLL/ArdenLogTranslationService.cs:32-41`, `:52-65` |
| A page has at most 100 rows by its options. | `SchemeServe.Core.Data/DataStructures/PageOptions.cs:25` |
| The search SQL has no `LIMIT` and no `OFFSET` at this commit. Commit `f6e3c8b83` (2026-11-20) removed them. So the reply holds every matching row of the period, and `Size` and `Skip` have no effect. | `DAL/ArdenDb.cs:149-172`, `git show f6e3c8b83` |
| The LogsApi source states no retention period. | A search of `SchemeServe.LogsApi` |

What each filter does on the columns that this slice uses:

| Column | What works | Where |
|---|---|---|
| `RequestPath` | `StartsWith`, `Contains`, and `EndsWith` are a case-blind `ILIKE`. `PathMatch` gives no clause on this column, because it is not a JSON column. | `ArdenDb.cs:498-517`, `DAL/LogsSql.cs:114` |
| `SiteId`, `UserId`, `ResponseStatusCode` | `Equals` and `NotEquals` on whole numbers. Several `Equals` filters on one column match any of the values. | `ArdenDb.cs:281-287`, `:490-496` |
| `CorrelationId`, `MessageId` | `Equals` on a GUID. | `ArdenDb.cs:269-275` |
| `RequestParameters` | `Contains` matches text in the whole JSON, as Postgres writes it. `PathMatch` runs a Postgres `jsonpath` on the column. | `LogsSql.cs:124`, `:142-145` |
| `RequestParameters` with `GreaterThan` or `LessThan` | The compare is on the whole JSON as text. It does not compare one value as a number. It has no use for a token or a neuron count. | `LogsSql.cs:120-122`, `:145` |

A `jsonpath` can test one key, such as `$.kind ? (@ == "model-call")`. A number test on a text value needs the `jsonpath` method `double()`. This is by the Postgres rules. This spec did not test it against Arden.
The usage page does not depend on it. It filters by path, site, correlation id, and date on the server, and does every other filter and sum in the browser.

### Core's own records

Core logs each of its API calls in Arden. This slice uses those records to count the SchemeServe calls of a job.

| Fact | Where |
|---|---|
| The header of the correlation id is `x-ss-correlationid`. | `SchemeServe.Libs/SchemeServe.Core.Common/Constants.cs:8` |
| Core keeps the correlation id of a request that has one. Otherwise it makes a new GUID for the request. | `SchemeServe.BaseApi/Middleware/RequestInfoHeader.cs:25-37` |
| The Arden logging of Core reads the inbound header and uses it as the `CorrelationId` of the record. | `SchemeServe.Core.ArdenLogging/Middleware/ArdenLoggingInterceptor.cs:71-74`, `:89`, and `Sinks/ArdenLogsApiSink.cs:62`, `:77` |
| The record has the site and the user of the caller's token, the method, the path, the status code, and the start and end times. | `ArdenLogsApiSink.cs:74-96` |
| Core passes the correlation id to its calls between services, and logs those calls under the same id. So one browser call can give more than one record. | `SchemeServe.Core.Router/Models/Router/HttpRequestMessageExtensions.cs:47`, `ArdenLoggingHttpClientEnricher.cs:82` |
| Core's CORS policy allows any origin, any method, and any header. | `SchemeServe.BaseApi/Startup.cs:295-301`, `:387` |
| A search row holds every column of the record, the logged bodies included. The search has no option to leave them out. | `SchemeServe.LogsApi/DAL/ArdenDb.cs:155-160` |

### Context only

- **Sch-6679, Arden Front end logs.** A page-view log through a new `POST /logs/frontend`. Its fields: site, user, login, tab, domain, path, query string, time, user agent, and IP address. It has no usage field. This slice does not use it and does not wait for it.
- The SchemeServe frontend runs Clarity, Fathom, and Google Analytics (`../SchemeServe.Frontend/src/modules/Tracking/initTrackingScripts.ts`). None of them measures cost.
- The Arden log viewer is `workers/ss-ardenlogs-app` in the Workers repo and `apps/ardenlogs` in the Mono repo. Its browser code reads the logs API with the user's token. The usage page of this slice reads in the same way.

### A first estimate from E3

E3 run 7 made 35 GLM 5.3 calls for 7 synthetic submissions: 297,807 tokens in and 183,836 tokens out ([Model Results](../../model-results.md#e3-runs-4-to-7-the-silent-drops-2026-11-27-and-2026-11-28)).
At the prices above, that is about 111,400 neurons, or $1.23. One submission is about 15,900 neurons, or $0.18.

Limits of this figure:

- The submissions are synthetic, and the scheme is one dev scheme with 4 units.
- It assumes no cached input. It leaves out the Clef calls and the vision calls.
- A vision read of one page used 2,663 tokens in and about 130 out, which is about $0.001.
- The Worker requests of one ingestion cost far less than $0.001 at $0.30 per million.

So the model cost is the main cost by a large factor. This is an estimate. The records of this slice replace it with measured figures from real submissions.

## The usage event

A usage event is one flat record of usage fields. It has version 1 in the field `v`.
It holds only ids, counts, sizes, durations, and names from closed lists.

There are three kinds:

- `model-call`: one for each call of `env.AI.run`, on success and on failure.
- `conversion`: one for each call of `env.AI.toMarkdown()`.
- `job-summary`: one for each job, when the job ends. It holds the outcome and the input size. It holds no count of SchemeServe calls.

The Worker measures the first two kinds. The browser reports a `job-summary`, and the Worker adds the verified identity.

A request that the Worker refuses before the platform call gives no event. It costs no neurons. The request totals of the Worker come from Cloudflare analytics.

Fields of every event:

| Field | Type | From |
|---|---|---|
| `v` | 1 | Code |
| `eventId` | GUID | The Worker makes it. |
| `kind` | `model-call`, `conversion`, or `job-summary` | Code |
| `startedAt`, `endedAt` | ISO 8601 times | The Worker clock |
| `environment` | `dev`, `labs`, `beta`, or `live` | `DEPLOYMENT_ENV` |
| `siteId`, `userId` | Numbers | The verified `ss_access` token |
| `host` | The host of the Assist request | The request URL, which the Worker already checks against its environment |
| `jobId` | GUID or absent | The browser, in the header `X-Assist-Job` or in the summary body |
| `workflow` | `ingestion`, `scheme-edit`, `rules`, `case`, `build`, `export`, `import`, or `echo` | For a call, code works it out from the task. For a summary, the browser names it. |
| `browserInputKind` | `text`, `markdown`, `pasted`, `bundle`, `quote-request`, `pdf`, `docx`, or absent | The browser |
| `browserInputBytes`, `browserInputPages`, `browserInputChars`, `browserInputFiles` | Whole numbers, or absent | The browser |

More fields of a `model-call` and of a `conversion`:

| Field | Type | Note |
|---|---|---|
| `route` | `act` or `convert` | - |
| `task` | One of the 12 act tasks, `echo`, or `convert` | The body names it. It decides the code path, so the Worker knows it. The echo task has no task in its body, and the adapter names it `echo`. |
| `status` | The HTTP status of the reply of the route | - |
| `model` | A model id of the rate table, or `toMarkdown` | - |
| `effort` | `max`, `high`, `low`, or absent | The effort that the request set. |
| `outcome` | `ok`, or a kind of `ModelError`: `rate-limited`, `unavailable`, `no-binding`, `bad-reply`, `bad-request`, `too-large`, `failed`. For a chat stream (slice 13), also `cut` or `stopped`. For an act call (slice 11 Task 36), also `stopped` | For a conversion: `ok`, `not-convertible`, `too-long`, `failed`. |
| `platformStatus`, `platformCode` | Numbers or absent | As the adapter keeps them today (`model.ts:326-335`). No platform text. |
| `durationMs` | Whole number | The duration of the platform call. |
| `wallMs` | Whole number | From the start of the route to its reply. The platform call is I/O, so the clock moves. |
| `requestBytes`, `responseBytes` | Whole numbers | The bytes that the route read and wrote. |
| `promptBytes` | Whole number | The UTF-8 bytes of the JSON of the messages. For Clef, of the JSON of `{ state, questions }`. For `read-page`, the count includes the data URL of the image. It exists for a failed call too. |
| `promptTokens`, `cachedPromptTokens`, `completionTokens`, `reasoningTokens` | Whole numbers or absent | From `usage` of the reply. Absent when the platform gave none. A call that stopped before its end has the tokens that came before the stop. Its cached tokens are absent, and its neurons use the full input rate. For a conversion, `completionTokens` is the `tokens` count of the converted text. |
| `neurons` | Number or absent | Code works it out from the tokens and the rate table. The model of a call is always in the table, and a test checks each model that the Worker can call. Absent for a conversion, and when the platform gave no token count. |
| `rates` | The date of the rate table, such as `2026-12-04` | So that a report can work out the neurons again. |
| `submissionChars` | Whole number or absent | For `extract-facts` and `map-submission`. The Worker counts it. |
| `fileBytes`, `fileKind` | Whole number and `docx`, `png`, or `jpeg`, or absent | For the convert route, and for the image of `read-page`. The Worker counts it. |
| `textChars` | Whole number or absent | For a `conversion` only: the characters of the converted text. Absent when the Worker does not know them. |
| `unitPages`, `facts` | Whole numbers or absent | For `map-submission`: the pages and the facts of the unit. |

More fields of a `job-summary`:

| Field | Type | Note |
|---|---|---|
| `outcome` | `confirmed`, `not-confirmed`, `failed`, or `abandoned` | `confirmed` when SchemeServe made the record, also when Assist could not read it back. `failed` when the last step failed. `not-confirmed` when the person removed the submission. `abandoned` when the page closes with the job open. |
| `browserMs` | Whole number | From the start of the job to its end, on the browser clock. |
| `browserEvents` | Whole number | The count of the act and convert replies of the job that named a usage event. The usage page uses it as a check. |

Rules:

1. A field whose name starts with `browser` is a number or a name that the browser reported. The Worker did not measure it.
2. Each string is a GUID, an ISO time, a host, a model id of the rate table, or a name from a closed list.
3. A number that the browser reported is a whole number from 0 to 1,000,000,000. A number outside these limits fails the check.
4. `checkUsageEvent` accepts an event only when it matches the schema exactly. The event has no other field, each value is in its form, and the record is at most 4 KiB. An event that fails gives no delivery and one failure line.
5. USD is not in the event. This is a proposal. A record holds tokens and neurons, and the usage page works out USD from the price for each 1,000 neurons. A price can change. Tokens do not.

The neurons of a call:

`neurons = (promptTokens - cachedPromptTokens) × input rate + cachedPromptTokens × cached rate + completionTokens × output rate`, each rate for one token.
The rate table is one file, `src/domain/usage/rates.ts`. It holds the four models of [Cloudflare prices](#cloudflare-prices), the source URL, and the date read.
The reply of the binding has no neuron count in its types. So `neurons` is a computed value, and the usage page says so.

### The job and the header

The job id is the `CorrelationId` of the Arden record, and Arden accepts only a GUID there. So a job id is a GUID.
The browser makes it with `crypto.randomUUID()` when a job starts:

- Ingestion: at the drop or the paste of a submission. The job ends when SchemeServe made the quote, at a failure with no way to go on, or when the person removes the submission. A failure from which the person can try again, or answer by hand, keeps the job open.
- Scheme edit, rules, and case: at the send of each request in words. A follow-up request is a new job. A job with a proposal stays open until its write ends, a newer proposal replaces it, or its scheme or case closes.
- Build: at the drop of the specification file, so that the conversion is in the job. It is `confirmed` when the person downloads the build or gives it to the import. The workbook build makes no request, so it has no job.
- Export: at the start of each read. It is `confirmed` at the first download.
- Import: at the start of the run. It is `confirmed` when the run made at least one write.
- A change that the person picks by hand, with no request in words, has no job.

The browser sends the job on each act and convert call in one header:

`X-Assist-Job: job=<guid>;kind=<kind>;bytes=<n>;pages=<n>;chars=<n>;files=<n>`

The header needs only `job`. The Worker parses the header with one strict grammar.
A header that does not parse gives an event with no job and no browser input. The Worker never refuses a request because of this header.
The act bodies keep their strict key checks, so the job does not go in a body.

The Worker names the event of a reply in one response header, `X-Assist-Usage-Event: <guid>`. The browser counts these for `browserEvents`.

### The SchemeServe calls of a job

The browser sends the job id on each SchemeServe call of a job, in the header `x-ss-correlationid: <jobId>`.
Core uses it as the `CorrelationId` of its own Arden record of the call ([Core's own records](#cores-own-records)). The usage events of the job have the same `CorrelationId`.
So the usage page counts the Core records of a job in Arden. Core makes the count, not the browser.

- The one browser client adds the header (`src/client/api.ts:213`). A workflow hook gives its client the job id while a job is open.
- The count is of Core records. One browser call can give more than one record, and the page says so. Phase B checks on dev how the records of a browser call differ from the others.
- The usage page counts a Core record for a job only when its site and its user are those of the job. So a person cannot add calls to the job of another person.
- A call that is not part of a job gets no header. Core then gives it a correlation id of its own. Arden holds the call under the site and the user, as it holds the calls of every other frontend. The usage page does not count it. These calls are reads: find a scheme, open a scheme, the rules view, the case list, and the source viewer.
- A report call must not carry a job id without a check first. Core uses the correlation id as the id of the report request (Core `SchemeServe.ReportsApi/BLL/ReportsService.cs:264`), so two reports of one job would share one file name. The other calls of a job have a key of their own for each write (review of Task 11, 2026-12-24).

## Who measures each number

A client can send false numbers. So each figure has a source, and the usage page shows it.

| Figure | Source | Trust |
|---|---|---|
| The site, the user, the environment, the host, and the times of every event | The Worker, from the verified token and its own configuration | Measured |
| The workflow of a call, and each field of the `model-call` and `conversion` table | The Worker, from the task, the platform reply, the rate table, and the body of the request | Measured. The neurons are a computed value. |
| Worker requests for assets, and CPU time | Cloudflare analytics for each Worker script | Measured by the platform, for the Worker as a whole, not for a job |
| SchemeServe API calls of a job: count, methods, status codes, and times | Core, in its own Arden records under the job's correlation id | Measured by Core |
| Job id | The browser | Reported. A GUID only. The browser also chooses which SchemeServe calls carry it. |
| Each `browser` field: the input kind, bytes, pages, characters, and files of the original, and the browser time | The browser. A PDF never reaches the Worker. | Reported |
| Job outcome | The browser | Reported |

[The usage event](#the-usage-event) gives the source of each field.

Rules:

1. The usage page uses a measured figure where one exists. `submissionChars` wins over `browserInputChars`.
2. The usage page marks each `browser` figure as "reported by the browser".
3. The Cloudflare cost of a job uses measured figures only. A false `browser` number cannot change it.
4. The load on Core never uses a count that the browser reports. A client can leave the job id off a call, which lowers the count of the job. It cannot add a call that Core did not get.
5. Each figure has a class on the usage page. The classes are `cloudflare-ai` for neurons, `cloudflare-worker` for requests and CPU time, and `core-load` for the SchemeServe API calls of a job. `core-load` is not a Cloudflare cost.

## Delivery to Arden

### The decision

Nic decided the sink and the identity on 2026-12-04, on the CTO's steer. See the rows Sink and Identity of [Decisions for this slice](#decisions-for-this-slice).
The Workers of the platform already write to Arden in this way. [The Arden write path](#the-arden-write-path) cites each part.

Why this is the right design:

1. **The numbers do not pass through a client.** The Worker measures the tokens and sends them itself. A browser cannot change them.
2. **An abandoned job still gives a record.** A model call that ends after the tab closes still costs money. The Worker finishes the call and delivers its event.
3. **It is the deploy standard.** The same keys, claims, permission, route, time limit, and failure line as `api-framework`. The platform team already operates this path.
4. **No new store.** Arden holds the records. Assist adds no database, no dataset, and no new secret.

### What Assist reuses

Assist is not built on `api-framework`, so it writes this code in its own package. It follows the framework's method, as `access.ts` and `keys.ts` already do for token checks.

Assist does each part of the first table of [The Arden write path](#the-arden-write-path) in the same way, with three exceptions. The exceptions are the base check, the redaction, and the bodies. [What Assist changes, and why](#what-assist-changes-and-why) gives them.

Assist adds these points to the framework's method:

| Part | What Assist adds |
|---|---|
| Token claims | The user and the site are the verified ones. |
| Token scope | The token has no permission other than the two sink permissions. |
| Token life | The Worker never caches or stores the token. |
| Key choice | The Worker imports the key for `sign` only, and the key is not extractable. |
| Failure line | The service is `ss-assist`. The code is the framework's code, so one query counts the failures of every Worker. |
| Off-switch | `ARDEN_LOG_DISABLED = "true"` is not the default in any environment. |

### What Assist changes, and why

| Change | Why |
|---|---|
| The API base comes from `ENVIRONMENTS[DEPLOYMENT_ENV].base` (`src/domain/environments.ts:5-11`), not from a variable. | The project rule: send no request to an unknown API base. The Worker already refuses a request whose host is not of its own environment (`src/worker/index.ts:142-145`). |
| A failed delivery never tries another host or another environment. | The project rule: a failed operation never falls back to another environment. |
| The record is a usage record, not an audit record of the request. It has no body, no header, no claims, and no IP address. See [The Arden record](#the-arden-record). | A cost record needs none of them. |
| The Worker never puts the `ss_access` token or the System JWT in a record or in a log line. The record has no header field with content, so there is nothing to redact. `checkUsageEvent` allows no free text, so a token cannot enter a field. | Credential safety, as `redactCredentials` gives the framework. |
| The message id is the event id, which the Worker makes once for each event. | A stable id for a dedup. Arden's row key is the start date with the message id. The usage page also drops a repeated message id. |
| Only the Arden sink loads the signing key. The access check still receives public keys only. Only the API Worker binds the key slots (Phase 0). | The smallest use of the private key. |
| Proposal: the delivery runs on each deployed environment, live included. | A usage event is not a business write. Model calls cost money on live too. The product rule "Live is read-only" covers business writes. |
| A token with no `MasterAccountId` gives an `accountId` of null (`src/worker/access.ts:12`, `:164`). The Worker then delivers nothing for that request, and writes one failure line with the code `usage_no_site`. | A record with no site cannot go into the cost of a site. The failure lines count these calls. |
| Proposal: local dev mode delivers nothing. | It has no verified site and no verified user (`src/worker/index.ts:135-138`). |

### The rule exception

`CLAUDE.md` says: "The browser makes every SchemeServe call. The Worker never calls SchemeServe."

Nic decided on 2026-12-04, on the CTO's steer, on one narrow exception:

- The Worker may call one route of SchemeServe: `POST /logs/sink` on the API base of its own environment.
- It calls it with a System identity that it signs for that one delivery. It never sends, stores, or forwards a user's token.
- The call carries usage events only.
- The Worker makes no business read and no business write. Every other SchemeServe call stays in the browser, with the user's own token.

`CLAUDE.md` also says: "Every write uses the signed-in user's own token. Do not use a shared service credential." That rule stays for every business write. The System JWT signs the delivery of a usage record and nothing else, so the wording of the exception must name it too.
Plan Task 8 adds the exception to `CLAUDE.md` as a settled rule (Nic, 2026-12-23). The Workers repo has the same delivery in `workers/api-framework/src/logging.ts`, `workers/ss-workflows-app/api/src/arden-sink.ts`, and `workers/ss-spatialkey-api`. A test pins the exception: the Worker code has exactly one call of the global `fetch`, to one path. The `ASSETS` and `AI` bindings are not SchemeServe calls.

### Failure handling

1. A delivery that fails writes the failure line and stops. The person sees no change.
2. The Worker does not send an event that fails `checkUsageEvent`. It writes the failure line with the code `usage_event_invalid`.
3. A missing signing key, an unknown environment, or the off-switch gives no call. The first two write the failure line.
4. The existing line `act.model_error` stays as it is.

## The Arden record

One `ArdenLogInput` for each usage event. The JSON keys use the casing of the framework.

| `ArdenLogInput` field | Value | Note |
|---|---|---|
| `MessageId` | `eventId` | A GUID. Arden drops a record without one. |
| `CorrelationId` | `jobId` | A GUID. With no job, the Worker makes a new GUID, and `RequestParameters.job` is `none`. In the Arden log viewer, the trace of a correlation id then shows the events of one job. |
| `ViewId` | null | Not used. |
| `SiteId`, `UserId` | The verified site and user | Never from the browser. |
| `IsAdmEndpoint` | true | Proposal. A cost record is for SchemeServe staff. Arden hides such a record from a reader who is not an AdmSuperUser (`ArdenDb.cs:531-534`). |
| `JwtPermissions` | `{}` | - |
| `Origin` | `https://` and the Assist host | - |
| `RequestMethod` | `POST` | Fixed. Each Assist route that makes an event is a POST. |
| `RequestHost` | The Assist host, such as `<tenant>.dev.schemeserve.com` | - |
| `RequestPath` | `/apps/assist/usage/<workflow>` | Fixed text and a workflow of the closed list. It is a label for the search. It is not a route of the Worker. |
| `RequestParameters` | The usage values, each as text | See below. |
| `RequestHeaders` | `{}` | - |
| `RequestBody` | null | - |
| `RequestIpAddress` | Empty text | - |
| `ResponseStatusCode` | `status` of the event | The HTTP status of the Assist route. For a summary, the status of the usage route. |
| `ResponseHeaders` | `{}` | It must be an object. Arden reads a header from it and fails on null (`ArdenLogTranslationService.cs:25`, `:46-47`). |
| `ResponseBody` | null | - |
| `StartDateTime`, `EndDateTime` | `startedAt`, `endedAt` | Arden's reply gives the difference as `ResponseTime`. |
| `ModifiedDateTime` | null | - |
| `Status` | null | Proposal. See the note below. |
| `Result` | null | - |

`RequestParameters` is a `Dictionary<string,string>`. It holds each remaining field of the event under the field's own name, as text.
It holds each `browser` field, and these keys:

```
v, kind, environment, job, route, task, model, effort, outcome,
platformStatus, platformCode, durationMs, wallMs, requestBytes, responseBytes,
promptBytes, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens,
neurons, rates, submissionChars, fileBytes, fileKind, textChars, unitPages, facts
```

A field that is absent in the event has no key. No key holds an empty value.

Note on `Status`. An earlier sketch set `Status` to `usage`. Core does not allow it without a side effect.
Arden's read gives 404 for a row whose `Status` has text that is not a task status ([The Arden read path](#the-arden-read-path)).
So each usage row would read as 404. The framework sends `status: null` too (`logging.ts:99`).
The fixed path and `RequestParameters.kind` mark a usage record.

## The usage page

The feature that ends the slice. An AdmSuperUser opens "Usage" in Assist on dev.

1. The page takes a period, and optionally one site.
2. The browser calls `POST /logs/search/adm` on the API base of the session, with the user's own token. This is a read, so the browser makes it, as the project rule says.
3. The filters on the server: `RequestPath` `StartsWith` `/apps/assist/usage/`, the dates, and `SiteId` `Equals` when the person chooses a site.
4. The browser reads one day for each call, so that one reply stays small. It reads on with `Skip` until it has `TotalItemCount` rows. This works with paging and without it.
5. The browser checks each row with the same schema as the Worker. It counts a row that does not match and leaves it out of the sums.
6. The browser adds up the rows and shows:
   - For each model, and in total: model calls, tokens in and out, neurons, and the USD estimate. Success criterion 10 compares these neurons with the dashboard.
   - For each site and workflow: jobs, model calls, tokens in and out, neurons, the USD estimate, and the calls with no usage.
   - For each job: the same, with the input size and the outcome.
   - For ingestion: the cost of each job against its pages, its characters, and its count of mapping units. The page gives the median and the 95th percentile.
   - The jobs that are not complete. See [Limits](#limits).
7. "Count Core calls" reads the Core records of the listed jobs. The browser sends a second search: `CorrelationId` `Equals` each job id, `RequestPath` `NotContains` `/apps/assist/usage/`, and the dates. Several `Equals` filters on one column match any of the ids, so one call reads a group of jobs.
8. For each job the page then shows the load on Core, by the site and user rule of [The SchemeServe calls of a job](#the-schemeserve-calls-of-a-job):
   - The count of Core records.
   - The count that are not a GET.
   - The count with a status of 400 or more.
   - The sum of their response times.
9. "Export CSV" writes the rows of the period, and the sums, to a file. It has the Core figures of each job that the page counted.

Each figure shows its class and its source, by the rules of [Who measures each number](#who-measures-each-number).
The USD figure says "estimate" and names the date of the rate table.

The layout (Nic, 2026-12-24):

- The totals of the period come first. The page uses the width of its panel.
- A table shows its main figures only, so that nobody must scroll it sideways. "Details" on a row shows its other figures.
- "About this table" gives the class and the source of each figure.

A day that Core cannot read:

- Core reads the log table of the whole platform with no page limit. A search of a busy day can thus end in a 500.
- After a 5xx, the browser reads the day in parts of 6 hours, and then in hours.
- A part that still fails is a named gap. The other days show. The read stops after 3 such days in sequence.
- "Count Core calls" searches only the days of the jobs of each group.

Access:

- Core allows the search only for an AdmSuperUser (`ArdenQueryController.cs:39-42`). A person in `Administrators` only gets a message that the page needs an AdmSuperUser. The menu item shows only for an AdmSuperUser.
- The call is a POST that reads. The browser allowlist gets one new list for it (`src/client/allowlist.ts`). The allowlist allows it on each environment, live included, because it writes nothing.
- The page reads the Arden of the environment of the session. A report over several environments is the sum of their CSV files.

Why this feature:

- The CTO sees the cost for each site, workflow, and job without a Cloudflare dashboard and without a script.
- It proves the whole path: measure, deliver, store, read, and add.
- It needs no new Worker route for reads.

The page holds its rows in memory only. It writes nothing to browser storage.
A Core record holds the logged bodies of its call. The page reads the method, the path, the status code, and the times of a Core record. It keeps and shows nothing else of it.

## Limits

These limits are real. The CTO can change them when he reads the first cost report.

**1. No sum on the server.** Arden returns rows. The browser adds them. At the volume of an admin tool this is fine: one row is about 1 KB.

**2. Delivery is best effort.** The Worker sends once and does not retry, as the framework does. Arden accepts into a queue in memory.
A record can be lost in five ways:

- The call fails or times out.
- The browser leaves during a model call, for example when the person removes the submission. The Worker holds the request open with `waitUntil`, but the platform gives it at most 30 s more. A longer call can spend neurons with no record and no failure line.
- The queue is full.
- The LogsApi process restarts with records in the queue.
- Both the database and the storage refuse a batch.

The Worker sees only the first one. The page may not see the second one, because the browser counts only the replies that it got.

How the report handles it:

- The first kind is countable: each one is a failure line in Workers Logs, for 7 days. Nic counts them each week in the Query Builder, with the filter `code = "arden_delivery_failed"` and the service `ss-assist`.
- Every other kind shows on the usage page. A job is not complete when it has no summary row, or fewer call rows than its `browserEvents`. The page counts these jobs and leaves them out of the cost for each job.
- A lost event makes the measured cost lower than the true cost. It never makes it higher.
- The tolerance is a proposal. A period is good for calibration when at most 1 event in 100 failed delivery, and at most 1 job in 100 is not complete. Above that, the page marks the period, and Nic finds the cause before he reports a price figure.
- These records are for calibration. A bill for a client needs a delivery that cannot lose a record. That is not in this slice.

**3. Retention.** The LogsApi source states no period. Nic states that Arden keeps a record for at least 90 days (2026-12-04). The records must stay for the whole calibration period. A weekly CSV export keeps a copy past that. Assist gives no reminder to export (Nic, 2026-12-07).

**4. The search reply has no size limit today.** Because the SQL has no `LIMIT`, a search for a long period returns every row at once. The page reads one day for each call for this reason.

**5. The count of Core calls is a heavy read.** Each Core record comes with its logged bodies ([Core's own records](#cores-own-records)). So the page counts the Core calls only on request, in groups of jobs.

**6. The page does not count calls outside a job.** They are not in the cost of a job. See the last item of [The SchemeServe calls of a job](#the-schemeserve-calls-of-a-job).

**7. A page that comes back keeps its first summary.** The browser sends `abandoned` when the page closes. If the browser restores the page and the person goes on, the outcome stays `abandoned`. The cost stays accurate, because the later calls keep the job id.

**8. The summary limit is approximate.** Cloudflare counts the 30 summaries a minute for each location, not for the whole network.

**9. An outcome can be wrong in rare cases.** The person can apply an older proposal after a newer one replaced it. Its job then already ended as `not-confirmed`. A page that closes between a status write and its read-back gives `abandoned`. The outcome never changes a cost.

**10. The conversion of a specification shows as ingestion.** The Worker takes the workflow of a call from its task. A conversion has one task only. The job summary says `build`.

**11. CPU time is for the Worker as a whole.** A Worker cannot read its own CPU time. Cloudflare analytics give it for each Worker script, not for each job. The page shows wall time for each call. Nic adds the request count and the CPU percentiles of the script from Cloudflare analytics to the report by hand.

## Post-quantum readiness

On 2026-12-02 Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, and Oracle backed the U.S. government guidance to move to the NIST post-quantum algorithms, after an NSA advisory.
SchemeServe's response is under way outside this slice: the monolith moves its outbound calls from TLS 1.2 to TLS 1.3. This slice does not report it again.

This slice keeps RS512, because Core and every SchemeServe token use RS512 with the shared keys today. A System JWT that Assist alone signed with ML-DSA would fail at Core, and no usage would reach Arden.
This section states the gap and what Assist and the Workers repo change to close it. Core's change is a dependency, not a task of this slice.

### The gap

| Part | Today | Post-quantum risk |
|---|---|---|
| Token signatures | RS512 (RSA with SHA-512) on every `ss_access` token and every System JWT, from the shared A/B key slots. | A forged signature needs a quantum computer at the time of the attack. A recording made today does not help. The risk is the long-lived shared RSA keys: if RSA breaks, any SchemeServe token can be forged. The 120 s life of the System JWT does not reduce that risk. |
| Key source | `ss-signingkeys-api` copies the two newest versions of an RSA certificate in Azure Key Vault into the slots every ten minutes (`workers/ss-signingkeys-api/README.md`). | The source of every key is RSA. |
| TLS key exchange | Browser to Cloudflare: negotiated by the browser and the edge. Worker to `api.<env>.schemeserve.com`, and Cloudflare to the Core origin: not verified. Monolith outbound: TLS 1.2, moving to 1.3. | Traffic recorded today can be decrypted later. This is the more urgent part. |

### What Assist changes

1. **Algorithm from the key, not from the code.** The signer of this slice takes the algorithm from the key record of the slot. RS512 is the only value until the slots hold an ML-DSA key. Then Assist switches with no code change. In this slice: phase A, step 7.
2. **Accept more than one algorithm.** `access.ts` refuses every `alg` but `RS512` (`src/worker/access.ts:100`, `:118`), and `keys.ts` imports each key as RSA only (`src/worker/keys.ts:36`, `:70-75`). During a migration both must accept RS512 and the chosen ML-DSA level, matched by `kid`, and refuse every other `alg`. This is a later task. It starts when the platform adds an ML-DSA key.
3. **The compatibility flag.** ML-DSA in Workers Web Crypto needs the flag `webcrypto_modern_algorithms`. Add it to `wrangler.toml` with the later task, not before, because the API may change while the draft changes.
4. **The private key stays inside the signer.** The signer imports the key as [What Assist reuses](#what-assist-reuses) states. The existing import in `keys.ts:73` is extractable. The signer does not reuse it.
5. **Tests for both algorithms.** The tests of the signer and of the token check run with an RSA key and with an ML-DSA key. A token with any other `alg`, or with no `kid` match, fails.

### What the Workers repo changes

The repo has its own copies of RS512 signing and verification. Each one needs the same change as Assist: the algorithm from the key, both algorithms during the migration, and the flag.

| Worker | File | Today |
|---|---|---|
| `api-framework` | `src/security.ts:133-143` | `signToken` writes `alg: "RS512"` and signs with `RSASSA-PKCS1-v1_5` and `SHA-512`. |
| `ss-workflows-app` | `api/src/sign-jwt.ts`, `api/src/verify-jwt.ts` | RS512 signing and verification. |
| `dashboards` | `api/src/signing-keys.ts`, `api/src/verify-jwt.ts` | RS512 key load and verification. |
| `ss-signingkeys-api` | `src/certificates.ts` | Reads an RSA certificate and writes `privateKeyPem` into the slots. |

`ss-signingkeys-api` changes most. The slot record needs a key type, and the key format changes for ML-DSA. The new format is a JWK with key type `AKP`, or a PKCS #8 form that Workers can import. Whether Azure Key Vault can hold an ML-DSA key for the certificate is not verified.

### Order of the migration

1. Core accepts both RS512 and ML-DSA by `kid`. This is the dependency.
2. The token checks of Assist and the Workers repo accept both.
3. `ss-signingkeys-api` publishes an ML-DSA key into one slot and keeps the RSA key in the other.
4. The signers take the new key when it is the oldest approved key, by the existing selection rule.
5. After every signer has moved, the RSA key leaves the slots, and the token checks stop accepting RS512.

Sources:

- The [joint statement](https://x.com/Cloudflare/status/2128331729010115041), read on 2026-12-04.
- The [Workers changelog on modern Web Crypto algorithms](https://developers.cloudflare.com/changelog/post/2026-09-28-webcrypto-modern-algorithms/). It lists ML-DSA-44, -65, and -87 and ML-KEM-768 and -1024, behind `webcrypto_modern_algorithms`.

Not verified:

- The TLS versions and key exchange of the Worker subrequest to the API, and of the Cloudflare to Core origin leg.
- Which ML-DSA level Core can accept.
- Whether Azure Key Vault can hold the key.

## Phases

Each step is small and has a test. Each phase ends with a check by Nic on dev.

### Phase 0: split the Worker

Nic decided on 2026-12-04 that the split comes first, before the signer lands.

The rule is in the Workers repo (`workers/AGENTS.md:24-25`). An `app` folder is a source type only. It deploys as two Workers, one `api` and one `ui`. Today Assist deploys one Worker, `ss-assist-ui-{env}`. It serves the static files and the API, and it binds the key slots. `ss-workflows-app` is the model. Its `ui` Worker binds no key. Its `api` Worker binds the key slots and signs.

| Part | `ss-assist-ui-{env}` | `ss-assist-api-{env}` |
|---|---|---|
| Config | `wrangler.toml`. The name, the routes, and the assets stay. | `wrangler.api.toml`, new |
| Entry | `src/worker/ui.ts`, new | `src/worker/index.ts` |
| Routes | `/apps/assist` and `/apps/assist/*`, as today | None. `workers_dev` and the preview URLs are off. |
| Bindings | `ASSETS`, and a service binding `API` to the API Worker | `AI`, the key slots, the issuer, and the audience |
| Work | The security headers, the static files, the page gate (the built CSS files are public, slice 2a Task 22), and the forward of `/apps/assist/api/*` to `API` | The access check, each API route, and the usage delivery |

The UI Worker forwards the API paths through the service binding, for three reasons:

- The browser keeps one origin. The client, the cookie, and the security headers do not change.
- The API Worker has no public route. Only the UI Worker can call it.
- Workflows gives its API a public route, because callers outside its UI use it. The Assist API has no such caller.

The page gate stays on the server. Before the UI Worker serves a page, it sends the request's `Cookie` and `Origin` headers to `GET /apps/assist/api/session` through `API`. It sends no other header. The access check refuses an untrusted `Origin`, as it does today (`src/worker/access.ts:143`). It serves the page only on a 200. On any other reply, it serves the denial text of today's Worker. The UI Worker binds no key, so the API Worker makes each access decision.

1. `src/worker/ui.ts`: the host check, the page gate, the forward, and the assets. It shares the security header code with the API entry.
2. `src/worker/index.ts` drops `ASSETS` and serves the API paths only.
3. `wrangler.api.toml`: the API Worker with the bindings of today's Worker and no route. `wrangler.toml` keeps the routes and `ASSETS`, drops `AI` and every Secrets Store binding, and adds the service binding `API`.
4. Local dev: `scripts/dev.mjs` starts `wrangler dev` with both configs, so the service binding works locally. The Vite proxy does not change.
5. `config.test.ts` checks both configs. The UI config has no key binding and no `AI`. The API config has no route.
6. `scripts/copy-to-workers.sh` copies both configs. In the Workers repo, the pipeline of `ss-assist-app` deploys the API Worker before the UI Worker, as `ss-workflows-app` does (`.circleci/WORKER-PIPELINES.md:13-14`). The Workers config test covers both files. Nic requests that copy.
7. `CLAUDE.md`: the Runtime and Deploy rows name the two Workers.

Check by Nic: on dev, Assist opens and runs one ingestion as before. In the Cloudflare dashboard, `ss-assist-ui-dev` has no Secrets Store binding and no AI binding.


### Phase A: measure and deliver

1. `domain/usage/event.ts`: the `UsageEvent` type, the closed lists, and `checkUsageEvent`.
2. `domain/usage/rates.ts`: the rate table with its source and date, and `neuronsOf`.
3. The adapter reports each call to an observer: the model, the task, the effort, the outcome, the duration, the prompt bytes, and the tokens. It also reads `cached_tokens` and `reasoning_tokens` when the reply has them. A failed call reports too.
4. The Clef reader keeps `output_tokens`. The convert route reports its call: the bytes, the characters of the text in `textChars`, the duration, the outcome, and `tokens` when the result has it.
5. `worker/usage/collector.ts`: one collector for each API request. The `api` function of `index.ts` makes it, and the routes fill it. The `fetch` handler takes `ctx`.
6. `domain/usage/arden-record.ts`: the event to the `ArdenLogInput` body, by the table of [The Arden record](#the-arden-record).
7. `worker/usage/signing.ts`: the signing key from the bound slots, and the System JWT. See [What Assist reuses](#what-assist-reuses), and item 1 of [What Assist changes](#what-assist-changes).
8. `worker/usage/arden-sink.ts`: the delivery, by [Delivery to Arden](#delivery-to-arden).
9. `wrangler.api.toml`: `ARDEN_LOG_DISABLED = "false"` for each environment. `config.test.ts` checks it, and checks that invocation logs stay off.
10. One check on dev, with a synthetic submission. Record the result in this spec: which token fields does a real GLM 5.3 reply give? Field names and presence only.
    Result (2026-12-23, one `extract-facts` record in the Arden log viewer): `prompt_tokens`, `completion_tokens`, and `prompt_tokens_details.cached_tokens` are present. `completion_tokens_details.reasoning_tokens` is absent.

Check by Nic: run one ingestion on dev. Open the Arden log viewer and filter the path by `/apps/assist/usage/`. Find one record for each model call, with tokens and neurons, under his own site and user.

### Phase B: the job, the input size, and the API calls

1. `domain/usage/job-context.ts`: the grammar of `X-Assist-Job`, with a parser and a formatter.
2. `domain/usage/workflow.ts`: the task to workflow map.
3. The Worker reads the header into the event, and names the event in `X-Assist-Usage-Event`. A bad header gives no job and no failure.
4. The ingestion job makes a job id at the drop and sends the header on each act and convert call.
5. The other act callers send the header: scheme edit, rules, case, and build.
6. Check on dev that Core accepts the header `x-ss-correlationid` from the Assist origins.
   - Send one read with the header, from the Assist page of a tenant host and from local dev mode.
   - The preflight must pass, and the Core record in Arden must have the id.
   - Core's source allows any header (`SchemeServe.BaseApi/Startup.cs:295-301`). A gateway in front of the API can differ.
   - If the preflight fails, Nic raises a Core request with the next free number, and steps 7 and 8 wait for it.
7. `createApiClient` takes an optional job id and sends it as `x-ss-correlationid` on each call. With no job id it sends no such header.
8. Each workflow hook gives its client the job id while its job is open: ingestion first, then scheme edit, rules, case, build, export, and import.
9. Check on dev: the upload and the attach of one ingestion still work with the header. Core stores an uploaded file under the correlation id of the request and a message id of its own (Core `SchemeServe.FileUploadsApi/Controllers/FileUploadsController.cs:58`, `BLL/FileUploadsService.cs:87`, `SchemeServe.BaseApi/Models/LoggedInUser.cs:119-122`).
10. `worker/routes/usage.ts`: `POST /apps/assist/api/usage` takes one job summary. Strict keys, closed lists, number limits, a body of at most 4 KiB, and the same origin check as act. A rate limit binding, keyed by user id, refuses more than 30 summaries a minute with a 429.
11. The browser sends the summary at the end of a job. On `pagehide` with a job open, it sends it with `keepalive` and the outcome `abandoned`.
12. The export and import runs open a job and send a summary.
13. Record in this spec how a Core record of a browser call differs from a record of a call between services.

Check by Nic: after an ingestion on dev, open the trace of the job's correlation id in the Arden log viewer. It shows each model call, one summary with the input size, and the Core records of the job's SchemeServe calls.

### Phase C: the usage page

1. `client/logs.ts`: the search call, the read loop for one day, and the parse of a row. The allowlist gets the new read route.
2. `domain/usage/report.ts`: pure code that turns rows into the tables of the page. It drops a repeated message id and finds the jobs that are not complete. It counts the Core records of a job, with the site and user rule.
3. `ui/usage/`: the page, with its period and site controls, its tables, and its marks for class and source. It has the message for a person who is not an AdmSuperUser.
4. `usage-csv.ts` and "Export CSV".
5. Add the usage rules to `docs/security-checklist.md`, and a doc of the event, the delivery, and the page under `docs/`.
6. The first report: Nic exports one week of dev. He adds the Worker totals from Cloudflare analytics and the failure count from Workers Logs. He gives the report to the CTO.
7. Compare the neurons of that week with the Workers AI dashboard of the account. Record the difference in the report.

Check by Nic: the usage page on dev shows the cost for each site, workflow, and job. The CTO accepts the first report. This is the gate.

## Tech stack

As in the [brief](../../rewrite-brief.md): TypeScript, React with Vite, vitest, Cloudflare Workers, Workers AI through `env.AI` and the one adapter.

- Phase 0 adds one Worker. The API Worker keeps the bindings of today's Worker: `AI`, the key slots, the issuer, and the audience. Phase B adds a rate limit binding for the summary route. The UI Worker binds `ASSETS` and the service binding `API` only.
- One new variable for each environment: `ARDEN_LOG_DISABLED`.
- No new dependency. The signing uses Web Crypto, as the token check does.
- No AI Gateway, no Analytics Engine, no D1, and no new secret.

## Commands

As in `CLAUDE.md`. Run each command from `ss-assist-app/` under Node 22.

```bash
fish -c 'nvm use 22 >/dev/null; and pnpm test'
fish -c 'nvm use 22 >/dev/null; and pnpm typecheck'
fish -c 'nvm use 22 >/dev/null; and pnpm build'
npx wrangler deploy --env dev --dry-run
```

## Project structure

New files, and the files that change.

```
ss-assist-app/
  src/domain/usage/
    event.ts             # UsageEvent version 1, the closed lists, checkUsageEvent
    rates.ts             # neurons per M tokens for each model id, the source and the date. neuronsOf()
    job-context.ts       # the grammar of X-Assist-Job: parse and format
    workflow.ts          # the workflow of each act task
    arden-record.ts      # the event to an ArdenLogInput body, and a search row back to an event
    report.ts            # rows to the tables of the usage page. Pure code.
  src/worker/usage/
    sink.ts              # UsageSink, and deliver(sink, event, ctx)
    arden-sink.ts        # POST /logs/sink: the call, the success test, the failure line, the off-switch
    signing.ts           # the signing key and the System JWT
    collector.ts         # the figures of one API request
  src/worker/routes/usage.ts   # POST /apps/assist/api/usage: the job summary
  src/worker/model.ts          # gains the call observer and the token details
  src/worker/decision.ts       # keeps output_tokens
  src/worker/routes/act.ts     # gives each task's measured sizes to the collector
  src/worker/routes/convert.ts # reports the conversion
  src/worker/index.ts          # the API Worker: API paths only (phase 0). The collector, ctx, the usage route, the reply header
  src/worker/ui.ts             # the UI Worker (phase 0): headers, assets, the page gate, the forward through API
  src/client/logs.ts           # the Arden search for usage rows and for the Core records of a job
  src/client/api.ts            # sends the job id as x-ss-correlationid
  src/client/allowlist.ts      # the one POST that reads
  src/ui/usage/
    useUsageReport.ts    # reads the period and holds the rows in memory
    UsagePage.tsx        # the controls, the tables, and Export CSV
    usage-csv.ts
  test/fake-usage-sink.ts
  wrangler.toml                # the UI Worker (phase 0): routes, ASSETS, the service binding API. No key, no AI.
  wrangler.api.toml            # the API Worker (phase 0): AI, the key slots, no route. ARDEN_LOG_DISABLED for each environment
  scripts/dev.mjs              # starts wrangler dev with both configs (phase 0)
  scripts/copy-to-workers.sh   # copies both configs (phase 0)
docs/
  usage-logging.md             # phase C: the event, the delivery, the page, and the rules
```

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

- `domain/usage` is pure. The Worker and the browser both use its event type, its check, its rate table, and its Arden map. So the page reads exactly what the Worker wrote.
- `worker/usage` owns the delivery. A route imports the collector only. It never imports the sink or the signer.
- `worker/usage/arden-sink.ts` holds the only call of the global `fetch` in the Worker.
- `worker/usage/signing.ts` is the only code that imports a private key.
- The model adapter stays the one place that calls `env.AI.run`. It reports a call to an observer and knows no sink.
- `client/api.ts` stays the one place that sends a SchemeServe call. It adds the correlation header there.
- `ui/usage` makes its SchemeServe read through `client/logs.ts` and the one API client.

## Code style

As in the earlier slices: a comment cites its source. A Cloudflare fact has its URL and the date read. A Core or Workers repo fact has its file and line. Fixed text comes from code.

```ts
// A sink takes one checked usage event. It never throws, and it never slows the reply.
export interface UsageSink {
  deliver(event: UsageEvent): Promise<void>;
}
```

An example of the Arden record of one model call, with synthetic values:

```json
{
  "messageId": "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11",
  "correlationId": "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302",
  "viewId": null, "siteId": 1234, "userId": 5678, "isAdmEndpoint": true, "jwtPermissions": {},
  "origin": "https://example.dev.schemeserve.com", "requestMethod": "POST",
  "requestHost": "example.dev.schemeserve.com", "requestPath": "/apps/assist/usage/ingestion",
  "requestParameters": {
    "v": "1", "kind": "model-call", "environment": "dev", "route": "act", "task": "map-submission",
    "model": "@cf/zai-org/glm-5.3", "effort": "high", "outcome": "ok",
    "durationMs": "41050", "wallMs": "41200", "requestBytes": "61250", "responseBytes": "9100",
    "promptBytes": "58900", "promptTokens": "14800", "completionTokens": "6900",
    "neurons": "4643.6", "rates": "2026-12-04",
    "submissionChars": "18200", "unitPages": "3", "facts": "42",
    "browserInputKind": "pdf", "browserInputBytes": "245000", "browserInputPages": "8", "browserInputChars": "18200"
  },
  "requestHeaders": {}, "requestBody": null, "requestIpAddress": "",
  "responseStatusCode": 200, "responseHeaders": {}, "responseBody": null,
  "startDateTime": "2026-12-04T10:14:21.070Z", "endDateTime": "2026-12-04T10:15:02.120Z",
  "modifiedDateTime": null, "status": null, "result": null
}
```

Conventions:

- The rate table is the only place with a price figure. Each row has its source URL and the date read.
- The sink never throws. A route never awaits the sink.
- The collector takes numbers and closed-list names only. Its type refuses a free string.

## Testing strategy

vitest, offline. The AI binding is the fake. The sink is a fake too: `test/fake-usage-sink.ts` records each event. The Arden sink takes its `fetch` as a parameter, so its tests give `fakeFetch`. No test calls Arden, Cloudflare, or SchemeServe.

- **The schema test.** `checkUsageEvent` accepts an event that matches the schema exactly. It refuses an extra field, a value in the wrong form, a number outside its limits, and a record over 4 KiB. One case for each field.
- **The route test.** One test sends every act task and the convert route through the Worker, with the fake AI and the fake sink. Each event that reaches the sink passes the schema test, with the right kind, task, and measured sizes.
- `rates.test.ts`: one million tokens of each kind give the neurons of the pricing page, for each of the four models. A model id that is not in the table gives no neurons.
- `model.test.ts`: the observer gets one report for a reply, for a platform error, and for a bad reply. It reads the token details when they exist. A reply with no usage gives no token count and no failure.
- `arden-record.test.ts`: the map of each kind, field by field. Both ids are GUIDs. `ResponseHeaders` is an object. `Status` is null. A search row maps back to the same event.
- `signing.test.ts`, with the keys of `test/jwt.ts`: the claims, the two permissions and no other, RS512, the key id, and 120 s of life. No eligible key gives no token.
- `arden-sink.test.ts`:
  - The URL is `/logs/sink` on the base of the environment. Only an HTTP success with `true` is a success.
  - A 403, a 500, a `false`, a time-out, and a thrown `fetch` each give the failure line, with exactly its four keys.
  - The off-switch gives no call. An unknown environment gives no call. No case sends a second call or another host.
- **The credential test.** The record body and each log line hold no JWT, and the user's cookie is never in an outbound header. The System JWT is only in the `Authorization` header of the one call.
- **The one-`fetch` test.** A test reads the Worker source and finds exactly one call of the global `fetch`, in `arden-sink.ts`.
- `job-context.test.ts`: a good header, each bad form, and a header of 8 KB. A bad header never gives a 4xx.
- `usage.test.ts` of the route: strict keys, number limits, the origin check, and the 4 KiB limit. The identity comes from the token, never from the body.
- `api.test.ts`: a client with a job id sends `x-ss-correlationid` with that id on each method. A client with no job id sends no such header. The client never sends a value that is not a GUID.
- `logs.test.ts`:
  - The search body for usage rows, and for the Core records of a group of jobs.
  - The read loop with paging and without it.
  - A reply of rows that do not match the schema.
  - The parse of a Core record keeps the method, the path, the status code, the site, the user, and the times only.
- `report.test.ts`: fixed rows give fixed tables. A repeated message id counts once. A job with no summary, or with fewer call rows than `browserEvents`, is not complete. The report does not count a Core record of another site or user for the job. It does not count a usage row as a Core call.
- UI tests: the page from fixed rows, and the marks for class and source. Also the message for a person who is not an AdmSuperUser, and the CSV.
- **The no-limit test.** The model inputs of each task are equal with and without the collector. No usage code sets `max_tokens` or an effort.
- A sink that throws, and a sink whose promise fails, change no reply.

Manual checks on dev by Nic at the end of each phase, with synthetic submissions only.

## Boundaries

Always:

- Deliver an event for every model call and every conversion, on success and on failure.
- Check each event with `checkUsageEvent` before the delivery.
- Sign a new System JWT for each delivery, with the sink permission only.
- Mark each figure with its class and its source.
- Keep invocation logs off.
- Cite the URL and the date read for each price in the rate table.

Ask first:

- A second outbound call of the Worker, or a second SchemeServe route.
- A new field of the usage event. It needs a new schema version.
- A request body or a response body in an Arden record that Assist writes.
- A new binding kind, a new secret, or a store of Assist's own.
- A change to the Workers repo or to `CLAUDE.md`, or a deploy to labs or beta.
- A usage limit, a quota, or an alert.

Never:

- Send, store, log, or forward the `ss_access` token or the token of the own login from the Worker.
- Put a token, a key, or a System JWT in a record or a log line.
- Use the System JWT for any route but `/logs/sink`, or give it another permission.
- Send to a base that is not the base of the Worker's own environment, or fall back to another environment.
- Cap tokens, reasoning, or effort to lower a cost. Never refuse or slow a model call because of usage.
- Fail a request because a delivery failed.
- Put a payload in the failure line.
- Use AI Gateway.
- Trust a number from the browser as measured. Never take a count of SchemeServe calls from the browser.
- Call the SchemeServe APIs from an agent session. Never read or print a secret.

## Success criteria

1. On dev, one ingestion of a synthetic submission gives one Arden record for each model call and each conversion. Each record has the model id, the tokens, the neurons, the duration, and the outcome.
2. The records of one ingestion job each have the site, the user, the job id as their correlation id, and the workflow in their path. The site and the user come from the verified token. Each `extract-facts` and `map-submission` record has the submission characters. A call outside a job has no job id, by the schema.
3. A model call that fails or times out gives a record with its outcome and its prompt bytes.
4. Each job has one summary record. The Core records of the job's SchemeServe calls have the job id as their correlation id. The usage page counts them and labels them as load on Core.
5. The Worker has one outbound call, to `/logs/sink` of its own environment. Its token has the sink permission only and a life of 120 s.
6. A delivery that fails changes no reply and writes one failure line with four keys and no payload.
7. The schema test, the credential test, and the one-`fetch` test pass.
8. On dev, an AdmSuperUser opens the usage page, picks a period, and sees the cost for each site, workflow, and job. "Export CSV" gives the same figures.
9. The page lists the jobs that are not complete. Over the first 500 events on dev, at most 1 event in 100 failed delivery. The period runs until it has 500 events.
10. Nic picks a quiet window on dev with at least 10 ingestions and no eval run and no local dev. In that window, the neurons of each model on the page are within 5% of the Workers AI dashboard.
11. Tests pass offline: `pnpm test`, `pnpm typecheck`, and `pnpm build`. The model inputs of each task are the same as before this slice.
12. The CTO accepts the first report from dev. Then the gate is open.

## Risks

- **A private key in use.** Today the Worker only verifies tokens. After this slice the API Worker can sign a System token. The risk is a token with too much power. [Delivery to Arden](#delivery-to-arden) gives the controls on the token, the key, the route, and the host. The one-`fetch` test pins the route. The other Workers of the platform sign in the same way.
- **The residual risk of the key.** The sink-only scope is a rule of the Assist code, not of the key. A fault in that code can sign a System token with any permission while the key is valid. So can an attacker who controls the API Worker. The 120 s life limits a replay, not a new token. There are three controls: the signer tests, code review, and Phase 0. Phase 0 keeps the key out of the Worker that serves the static files. The other Workers that sign a System token have the same risk.
- **The key slots.** A slot with a public key only, or with a key that is not approved for signing, gives no delivery. Each event then gives a failure line. `ss-signingkeys-api` in the Workers repo fills the slots, and it marks each new key as approved.
- **Lost records.** Delivery is best effort. See [Limits](#limits), item 2.
- **The queue of Arden.** With a full queue, Arden drops the new record, and the route still answers `true`. The queue uses `BoundedChannelFullMode.DropWrite`, which drops the item that is being written, and `TryQueueLogEntry` returns the result of `TryWrite` (`SchemeServe.LogsApi/DAL/ArdenQueue.cs:31-45`). The comment at line 33 says otherwise. So the failure lines undercount this loss. The check of complete jobs finds it.
- **A flood through the summary route.** Any Administrator of a tenant can open Assist and post schema-valid summaries. The Arden queue is shared by every service, holds 10,000 records, and drops silently. So a flood from Assist can push out the records of other services. Model-call events need a real model call, which the platform limits to 20 requests a minute. Proposal: a Workers rate limit binding on the summary route, keyed by user id, at 30 summaries a minute.
- **Retention.** A calibration period longer than the retention loses its early weeks unless Nic exports a CSV each week. See [Limits](#limits), item 3.
- **A wide search.** See [Limits](#limits), item 4.
- **The shape of the search reply.** This spec did not call the search. See [Not verified](#not-verified), item 7. Phase C starts with one manual read by Nic on dev.
- **A failed call has no usage.** The platform gives no token count for a call that fails or times out. The record keeps the prompt bytes, and the page counts these calls apart. Their cost is not known.
- **The neurons are a computed value.** A price change makes the rate table wrong. The record holds the tokens and the date of the table, so the page can compute again. The compare with the dashboard finds a drift.
- **The dashboard compare is not exact.** Other Workers, the eval runs, and `wrangler dev` use the same account and the same models. Criterion 10 uses a quiet window for this reason.
- **Numbers from the browser.** A client can send a false input size. The rules of [Who measures each number](#who-measures-each-number) keep it out of the Cloudflare cost.
- **The correlation header.** A gateway can refuse the header in a preflight, although Core's source allows it. Phase B, step 6, checks it first. Without the header, the slice still gives the Cloudflare cost, and the load on Core has no job.
- **One correlation id for a whole job.** Core uses the id to join the parts of one request. An upload stores its file under the id, with a message id of its own (`FileUploadsService.cs:87`). With a job id, Core joins the calls of one job. Phase B checks the upload and the attach on dev. In the Arden log viewer, one trace is then one job, which helps fault finding.
- **Core records hold bodies.** The count of Core calls reads records that hold case and client data. [The usage page](#the-usage-page) states the four values that the page keeps, in memory only.
- **Another System caller.** Any service with a System token can write a record with the usage path. The page checks each row against the schema and counts the rows that fail.
- **Staff data.** A record names a staff user by id, with times. Only an AdmSuperUser can read it.
- **Worker time.** The collector, the check, and the signing run on each model call. The signing is one RSA signature in `waitUntil`, after the reply. `wallMs` shows any change.

## Open questions

Only what is not decided. Nic's answers to the earlier questions are in [Decisions for this slice](#decisions-for-this-slice).

- **O2. The price unit.** Which unit does a price for ingestion use: a submission, a page, or 1,000 characters? For the CTO and the wider business. The usage page gives the cost against each of them and against the mapping units, so this does not block the slice. See [Context for O2](#context-for-o2).
- **O5. Failed calls.** Does Workers AI bill a call that fails or times out? The pricing page does not say. Nic asks the Cloudflare account manager that the CTO named.
- **O6. The loss tolerance.** Is the tolerance of [Limits](#limits), item 2, the right limit for a calibration period? For the CTO.

### Context for O2

These facts come from the evaluation runs of slice 5 ([Model Results](../../model-results.md)). They are synthetic submissions on one dev scheme with 4 mapping units. Real broker presentations are not measured yet. The usage records of this slice replace these figures. Prices are the list prices of [Cloudflare prices](#cloudflare-prices), with no cached input.

1. **The model is almost all of the cost.** See [A first estimate from E3](#a-first-estimate-from-e3). The browser reads a PDF at no cost. A DOCX conversion is free for most formats.
2. **Output tokens carry about two thirds of the model cost.** The tokens in of run 7 cost $0.42. The tokens out cost $0.81. Both figures are for its 7 submissions. An output token costs $4.40 per million, against $1.40 for an input token.
3. **The output follows the reasoning, not the size of the submission.** In E3 run 2, the duration followed the tokens out. It did not follow the size of the prompt. A unit with 6,863 tokens in gave 33,934 tokens out. So the cost of a submission has only a weak link to its pages or its characters.
4. **The scheme multiplies the cost.** One extract call reads the submission. Then each mapping unit gets the whole submission, the fact list, and its own pages. A unit has at most 120 questions in play, and it had at most 40 before 2026-12-25 ([Slice 5](slice-5-ingestion-and-quotes.md#small-mapping-units)). A scheme with more questions has more units, and each unit sends the submission again. So the same submission costs more on a larger scheme.
5. **The reasoning effort moves the cost by about half.** Three runs of 6 submissions ran at the effort `high`. They cost about $0.14 to $0.19 for each submission. At `low`, one run cost about $0.10. Nic chose `high` on 2026-11-27 for accuracy and the time limit. The model rules forbid a lower effort to save cost.
6. **Cached input can lower the input cost.** The facts and the submission come first in each unit. So a cached input token costs $0.26 per million, not $1.40. This is not measured yet. The usage events record cached tokens when the platform gives them.
7. **Runs vary.** Runs 5 to 7 sent the same 7 submissions. Their tokens out were 183,836 to 202,432, about 5% either side of the middle.
8. **A retry adds cost.** The browser calls a failed unit once more. Whether the failed call costs money is O5.
9. **The effort has a new measure.** The time limit in point 5 is not a reason now, because a streamed call does not have it. In the E3 runs of 2026-12-25, one run of 9 submissions cost $5.86 at `max`, and $1.53 to $1.55 at `high`, with the same quality. So the effort stays `high` (measured 2026-12-25, the decision of Nic is open).

What this means for the choice, for discussion:

- A price for each page or each 1,000 characters follows the input. The input is about one third of the cost. The scheme size and the reasoning drive the rest.
- A price for each submission is simple for a client to predict. Its main variable, the count of mapping units, comes from the scheme. SchemeServe knows the scheme before the submission arrives.
- So the usage page also gives the cost of each job against its count of mapping units.

## Not verified

These points have no source that this spec could read. Each one is a step of a phase, a risk, or an open question.

1. Whether `completion_tokens` of a GLM 5.3 reply includes the reasoning tokens. The one record that was read on dev has `cached_tokens` and no `reasoning_tokens` (phase A, step 10). So no field shows the reasoning tokens apart from the output.
2. Whether Workers AI bills a call that fails or times out. O5.
3. Whether an asset request under `run_worker_first` is a billed Worker request. The billing page says that such a request always invokes the Worker. It does not state the charge.
4. Whether the reply of the binding can give a neuron count. The types have none, so this spec computes it.
5. Whether a DOCX conversion is free. The page says "most format conversions" and names only images as a possible cost.
6. Whether the key slots of labs, beta, and live hold a private key that is approved for signing. Dev does: Arden accepted the usage records on 2026-12-23. See [Assumptions to check](#assumptions-to-check), item 5.
7. The live behaviour of `POST /logs/search/adm`. This spec read the Core source at one commit. It made no call. The deployed services can differ from that commit. `POST /logs/sink` works on dev (2026-12-23).
8. Resolved in review: the sink answers `true` when its queue is full. See the risk "The queue of Arden".
9. A `jsonpath` number test on a text value of `RequestParameters`. The page does not depend on it.
10. The retention of Arden records. See [Limits](#limits), item 3.
11. A GraphQL dataset for the neurons of each model. A search found none. The compare of phase C uses the dashboard.
12. Whether a preflight with `x-ss-correlationid` passes from the Assist origins on each environment. This spec did not read a gateway in front of the API. Phase B, step 6.
13. How a Core record of a browser call differs from a record of a call between services. Phase B, step 13.
14. The charge for a call through a service binding. Phase 0 adds one such call for each page and each API request.
15. Whether a model call of more than 5 minutes passes through the service binding with no new limit. Every call streams. Phase 0 checks one ingestion on dev.
