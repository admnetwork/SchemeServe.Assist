---
type: Guide
title: "Spec: Slice 5, quote request input"
description: Drop or paste the JSON body of a POST /quote/, /quote/adjustment, or /quote/renewal call into the submission box. Code reads it with no model call. The check, the proposal, one Confirm, and the read-back then run as for any submission. For a quick test of new scheme rates without Postman.
tags: [spec, slice-5, quotes, rating, write, no-model]
timestamp: 2026-12-01T00:00:00Z
---

# Spec: Slice 5, quote request input

Status: approved by Nic, 2026-12-01.
Source: Nic's request of 2026-12-01 in session. He wants to test new scheme rates without Postman.
Depends on: [Slice 5](../doing/slice-5-ingestion-and-quotes.md). It uses the drop, the `manual` start mode, the check, the new business, adjustment, and renewal proposals, and the read-back. Core facts are in [Facts from Core](../doing/slice-5-ingestion-and-quotes.md#facts-from-core).

## Objective

A scheme builder or an underwriter has the JSON body of a quote call, for example from Postman. They drop it in the submission box, or paste it. Assist reads it with code. No model call runs. Assist checks the answers against the open scheme, shows the proposal, and writes the quote after one Confirm. The result shows the premium figures. "Run again" sends the same answers again after a rate change, with a new Confirm.

Decisions of Nic, 2026-12-01:

1. One body for each drop. A batch with expected premiums is not in this spec.
2. An answer name that is not in the open scheme's published set blocks Confirm until the person leaves it out.
3. New business, adjustment, and renewal bodies are accepted.
4. Assist reads `ClientId` and `AgentId` on the current environment. When the record exists, it fills the picker. Otherwise a note says that Assist left it out.

## The body

Assist accepts the shape of Core's request models. Key names match without regard to case, as ASP.NET binding does.

| Kind | Keys | Core model |
|---|---|---|
| New business | `SchemeId`, `Answers`, `InceptionDate?`, `ExpiryDate?`, `ClientId?`, `AgentId?` | `QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20` |
| Adjustment | `CaseId`, `Answers`, `InceptionDate?`, `ExpiryDate?` | `AdjustmentRequest.cs:14-17` |
| Renewal | `CaseId`, `Answers` | `RenewalRequest.cs:13` |

`Answers` is a list of `{questionName, value}` (`QA/Models/Answer.cs:15-16`).

### Kind and purpose

1. A body with `SchemeId` and no `CaseId` is new business.
2. A body with `CaseId` and no `SchemeId` is an adjustment or a renewal. The two shapes overlap, so the purpose that the person picks in the drop decides. The drop already offers "Adjustment" and "Renewal" only with an On Cover case of the open scheme open.
3. A body with both keys, or with neither, is refused.

### Refusals of the whole file

The drop shows a refusal and starts nothing when:

- The text is not valid JSON, or the top level is not an object.
- `Answers` is missing or is not a list.
- An answer has no string `questionName`.
- An answer has a `value` that is not a string or null. The refusal names the answer. Assist does not convert a number or a boolean, because the converted text may not be what Core stores.
- Two answers have the same name without regard to case. The refusal names them.
- `SchemeId` is not the open scheme. The refusal names both ids.
- `CaseId` is not the open case, or the purpose is new business. The refusal says which case to open, or which purpose to pick.
- The file is part of a drop of several files. A quote request goes on its own.
- The text is longer than `SUBMISSION_MAX_CHARACTERS`.

### Issues that block Confirm

Each issue has its own row with the action "Leave out". The person can undo it. A left-out item leaves the body and the proposal.

- **Unknown name.** The name is not in `buildNameIndex` of the published set, without regard to case. A `_Row<n>` or `_Row#<n>` suffix is removed before the look-up, so a table or multi-page cell matches its column.
- **Cover date not readable.** `InceptionDate` or `ExpiryDate` is not `yyyy-MM-dd`, and not `yyyy-MM-ddT00:00:00` with an optional fraction and an optional `Z`. The second form goes out as its date part.
- **Date on a renewal.** A renewal body with `InceptionDate` or `ExpiryDate`. Core's renewal model has no such field, so the value has no effect.

An answer with a null `value` is left out with a note and no issue. Core then falls back to the earlier answer, then to the default (`CRCS:498-507`).

### Client and agent

These apply to new business only. Each read runs once, when the body is read.

- `ClientId`: `getClient` (`GET /clients/{id}`). On success the client picker shows that client. On a 404 the note says "Client <id> does not exist on <environment>, or you cannot see it. Assist left it out." Core gives 404 also for a record that the person may not see (`SchemeServe.BaseApi/Controllers/CrudController.cs:54-59`). While the read runs, the note has "Leave out". On another failure the note says that Assist could not read the client and left it out.
- `AgentId`: a new `getAgent` (`GET /agents/{id}`, `SchemeServe.AgentsApi/Controllers/AgentsController.cs:57`). The same rules apply.
- The person can change or clear each pick. Core still checks whether the caller may name the agent (`CRCS:143-153`).

## The flow

1. **Load.** As the `manual` start mode: read the published set and `:initialise`. For an adjustment or a renewal, use the open case's latest record and answers.
2. **Act.** Code reads the body. Each answer goes into the `QuoteDraft` with a new `AnswerSource`, `"request"`. `quoteAnswers` builds the body from the defaults, then lays the draft over them, as for every other start mode. The check runs by itself. A required question that the body does not answer shows as a Required decision row, as in the manual form. An Invalid question shows as an Invalid row.
3. **Apply.** With the check `Valid` and no open issue, the existing proposal shows. The before value comes from the default, or from the case for an adjustment or a renewal. The after value comes from the body. Confirm sends the quote. The read-back and the result run as before. The result shows `TotalPremium`, `Tax`, `PolicyFee`, `CommissionToAgent`, and `Currency`, or says that the record is referred or declined.

"Run again" shows on the result. It keeps the same draft and the same picks, reads `:initialise` again, and runs the check. The person must Confirm again. Each run writes a new quote. The result of the previous run stays as one line above the new proposal: the record id and the total premium. It stays in React state only.

### Differences from a Postman call

The proposal says these once, in a note:

- Assist sends the scheme defaults for the questions that the body does not answer. A date token such as `Today` goes out as a date. A placeholder such as `- Select -` is left out. Postman sends only the body. Core falls back to the default in both cases, so the result is expected to be the same. A rule that reads a placeholder may differ.
- Assist sends `_Row#<n>` names only. Core drops `_Row<n>` cells on the write (see [Facts from Core](../doing/slice-5-ingestion-and-quotes.md#facts-from-core)).

## Paste

Pasted text whose trimmed form starts with `{` and parses as an object with an `Answers` list is a quote request. Other pasted text stays a broker submission.

## Context source

The body is a source in Context, with the file name, or "Pasted quote request", and its size. Its content view shows the JSON text. It stays in React state, as every submission does.

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

- `src/domain/quote/quote-request.ts` (new): `readQuoteRequest(text, context)` gives a refusal, or the kind, the answers, the cover dates, the ids, the issues, and the notes. `context` holds the open scheme id, the open case id, the purpose, and the name index. Pure code.
- `src/domain/ingest/submission.ts`: `submissionKind` takes `.json` as `"quote-request"`. `SubmissionKind` adds it.
- `src/domain/quote/quote-answers.ts`: `AnswerSource` adds `"request"`.
- `src/client/agents.ts`: `getAgent`.
- `src/ui/ingest/useIngest.ts`: `StartMode` adds `"request"`. It starts as `manual`, with the draft, the dates, and the picks seeded from the read body. It never calls the model.
- `src/ui/ingest/SubmissionDrop.tsx`: the accept list, the kinds text, and the refusal texts.
- `src/ui/ingest/IngestColumn.tsx` and `QuoteProposal.tsx`: the issue rows with "Leave out", the notes, the difference note, "Run again", and the previous-run line.

## Testing strategy

vitest, offline, with a fake `fetch`.

- `quote-request.test.ts`: each refusal, each issue, the kind rules, key case, `_Row<n>` and `_Row#<n>` look-up, a null value, both date forms, and a date on a renewal.
- UI tests: drop a new business body, check `Valid`, Confirm, done with the premium. Drop a body with an unknown name: Confirm blocked, then "Leave out", then ready. A `ClientId` that gives 404: the note, and no `clientId` in the sent body. "Run again": a second Confirm sends a second quote, and the previous-run line shows. An adjustment body with the open case. A renewal body with a date. No model call in any test: the fake AI binding records zero calls.
- A test proves that the body text and the answers never reach browser storage or a log line.

## Boundaries

- Always: only Confirm writes. Each run of "Run again" needs its own Confirm. Before values come from the record or the defaults, never from the body.
- Always: refuse a body for another scheme or another case. Never switch the open scheme or case from the body.
- Never: call the model for a quote request.
- Never: convert a value. Send each string as it is in the body.
- Never: persist the body, the answers, or the premium.
- Never: write on live. The check runs on live as for every submission.

## Success criteria

1. On dev, Nic drops a `POST /quote/` body for scheme 71616 and gets a quote with figures after one Confirm, with no model call.
2. He changes a rate, clicks "Run again", confirms, and sees the new premium beside the previous one.
3. A body with a misspelled name blocks Confirm until he leaves it out.
4. An adjustment body and a renewal body each give a new record on an On Cover case of scheme 71616.
5. `pnpm test` and `pnpm build` pass.

## Open questions

None.

## Follow-ups

- A batch of bodies with an expected premium for each, as a rate regression run. Not in this spec (decision 1).
- A drop of a body with a `CaseId` could offer to open that case. Now it only says which case to open.
