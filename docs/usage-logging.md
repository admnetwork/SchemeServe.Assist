---
type: Reference
title: Usage Logging
description: How Assist measures the cost of each model call and conversion. Assist sends it to Arden and shows it on the usage page. It gives the rules of the one outbound call of the Worker. It also gives the source of each figure, and the way to count lost records.
tags: [usage, cost, arden, architecture]
timestamp: 2026-12-24T00:00:00Z
---

# Usage Logging

Assist records what each model call and each file conversion costs, for each site, workflow, and job.
The design and its reasons are in [Spec: Slice 14](specs/doing/slice-14-usage-cost-logging.md). This page is the short reference.

- [The path of a record](#the-path-of-a-record)
- [The three kinds of event](#the-three-kinds-of-event)
- [The job](#the-job)
- [The one outbound call](#the-one-outbound-call)
- [The source of each figure](#the-source-of-each-figure)
- [The usage page and the CSV](#the-usage-page-and-the-csv)
- [Lost records](#lost-records)
- [Add a model call](#add-a-model-call)

## The path of a record

1. The browser opens a job and sends its id with each act, convert, chat, and transcribe call, in the header `X-Assist-Job`.
2. The API Worker makes the call and measures it: `src/worker/usage/collector.ts`.
3. The Worker sends one event to Arden after the reply: `src/worker/usage/arden-sink.ts`. The reply names the event in `X-Assist-Usage-Event`.
   A chat reply streams, so its headers name the event before the call ends. The Worker sends the event at the end of the stream, with the bytes and the duration of the whole stream.
4. The browser sends one summary when the job ends, to `POST /apps/assist/api/usage`. The Worker adds the verified identity and sends it to Arden.
5. The usage page reads the records from Arden with the token of the person: `src/client/logs.ts`.

Local dev mode sends no record, because it has no verified site or user.

## The three kinds of event

| Kind | One for each | Who measures it |
|---|---|---|
| `model-call` | Call of `env.AI.run`, good or failed | The Worker |
| `conversion` | Call of `env.AI.toMarkdown()` | The Worker |
| `job-summary` | Job that ended | The browser reports it |

A model call of the task `write-submission` has the workflow `synthetic`. One presentation is one job. The job is `confirmed` when the document is made.

A model call of the task `find-personal` has the workflow `privacy`. One search of a document is one job. The job is `confirmed` when a part has an answer. The event has the count of characters of the part, and no text of it. The conversion of a DOCX for the search is a job of its own.

A model call of the task `match-options` has the workflow `ingestion` and the job of its submission. The event has no count of the values or the options, and no text of them.

A model call of the task `scheme-summary` has the workflow `specification`. One press of the button is one job, with one call or more for each unit. The job is `confirmed` when a unit got an answer in this run, also when the person then stopped it. A stop with no answer gives `not-confirmed`. The event has no text of the scheme.

A model call of the task `transcribe` has the route `transcribe` and the workflow `voice`. Its `audioMs` is the length of the recording, from the reply of the model. It has no token count, because Whisper bills the length.

An event holds ids, counts, sizes, durations, and names from closed lists. It never holds text of a submission, a prompt, a reply, a file name, or a token.
`checkUsageEvent` in `src/domain/usage/event.ts` refuses each other field. The Arden path of a record is `/apps/assist/usage/<workflow>`.

## The job

A job id is a GUID that the browser makes. It is the `CorrelationId` of each usage record of the job.
The browser also sends it on the SchemeServe calls of the job, in the header `x-ss-correlationid`. So Core's own records of these calls have the same id.

- A workflow opens and ends its jobs through `useJobs` in `src/jobs/usage/useJobs.ts`.
- `SEND_CORRELATION_ID` in `src/client/api.ts` stops the header on the SchemeServe calls. The usage records then keep their job.
- A report call must send no job id. Core uses the correlation id as the id of the report.

The outcome of a job is `confirmed`, `not-confirmed`, `failed`, or `abandoned`. The spec gives the meaning of each one.

## The one outbound call

The Worker calls SchemeServe in one case only. `CLAUDE.md` has the rule.

| Part | Rule |
|---|---|
| Route | `POST /logs/sink` on the API base of its own environment. It never tries another host. |
| Identity | A System JWT that the Worker signs for each delivery. |
| Scope | The permission to write to the sink, and no other permission. |
| Life | 120 seconds. The Worker never caches or stores the token. |
| Content | One checked usage event. |
| Retry | None. A failed delivery never changes the reply to the person. |
| Off switch | `ARDEN_LOG_DISABLED = "true"` in `wrangler.api.toml`. |

`src/worker/one-fetch.test.ts` fails if the Worker gets a second call of the global `fetch`.

## The source of each figure

| Figure | Source |
|---|---|
| Site, user, environment, times | Measured. The Worker takes them from the verified token and its own clock. |
| Tokens, durations, sizes of a request | Measured by the Worker |
| Length of the audio | Measured by the model. The page cannot set it. |
| Neurons | Computed from the tokens, or from the length of the audio, and the rate table, `src/domain/usage/rates.ts` |
| USD | An estimate from the neurons and the list price. No event holds it. |
| Load on Core | Measured by Core, in its own Arden records |
| Job id, outcome, and each `browser` field | Reported by the browser. A client can send a false value. It cannot change the cost of a call. |

`FIGURE_MARKS` in `src/domain/usage/report.ts` holds the class and the source of each figure. The page and the CSV both read it.
When Cloudflare changes a price, change `rates.ts` and its date. The page tells the person when a period has records of more than one rate table.

A transcription with no length has no neurons, for example after a failure or a stop. Its cost is then "not known", and the page counts the call beside the cost. It is never zero.
Such a call can still cost money, so the true cost can be higher.

## The usage page and the CSV

Only an `AdmSuperUser` can open Usage, because Core allows the search only for that group.

- The page reads one UTC day for each call, and at most 31 days.
- "Count Core calls" is a separate step, because each Core record comes with its logged bodies. Assist keeps the method, the path, the status, the site, the user, and the times only. The page and the CSV show counts, never a path.
- A figure with no known value says "not known". A job that the page did not count says "not counted". Neither one is zero.
- The page keeps its rows in memory only.
- The CSV has one row for each record and each row of the page. Filter the first column to one table before you add figures.

## Lost records

Delivery is best effort. A lost record makes the cost too low, never too high.

| Loss | How to see it |
|---|---|
| The delivery failed | A failure line in Workers Logs, for 7 days |
| Arden lost the record after it accepted it | The job is not complete on the usage page |
| The browser left during a call that ran more than 30 s longer | Nothing shows it |

To count the failed deliveries, open the Query Builder of Workers Logs and filter on:

```
service = "ss-assist"
code = "arden_delivery_failed"
```

Two more codes exist: `usage_event_invalid` for an event that failed its check, and `usage_no_site` for a user with no site.
A failure line has the service, the code, the message id, and the correlation id. It has no payload.

Use a period to set a price only when both are true:

- At most 1 event in 100 failed delivery.
- At most 1 job in 100 is not complete.

## Add a model call

1. Call the model through the adapter in `src/worker/model.ts`, with the observer of the route.
2. Add the task to `ACT_TASKS` in `src/domain/usage/event.ts` and to the map in `src/domain/usage/workflow.ts`. A task of another route goes in `MODEL_TASKS`, and its route goes in `MODEL_ROUTES`.
3. Add a new model to `RATES`, with the source and the date. A model has a rate for tokens or a rate for a minute of audio. Read each other price again before you change the date. A test fails for a model with no rate.
4. Add a new field of the event to `event.ts`, to `NUMBER_FIELDS` in `arden-record.ts` when it is a number, and to `usage-csv.ts`. The page drops a record with a number field that is not in that list.
5. In the browser, send the call through `jobs.send(job)`, so that it has the job header and counts for the summary.
