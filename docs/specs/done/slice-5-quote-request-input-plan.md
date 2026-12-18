---
cardLabel: S5
type: Guide
title: "Plan: Slice 5, quote request input"
description: Ordered tasks with acceptance criteria for the quote request input. New business from a dropped or pasted body first, then the issues that block Confirm, the client and agent reads, Run again, and the adjustment and renewal bodies.
tags: [plan, slice-5, quotes]
timestamp: 2026-12-01T00:00:00Z
---

# Plan: Slice 5, quote request input

Status: approved by Nic, 2026-12-01.
Spec: [Slice 5, quote request input](slice-5-quote-request-input.md). The plan of record is this file. `/build` reads it directly.
The task numbers continue after Task 20 of the [slice 5 plan](../doing/slice-5-ingestion-and-quotes-plan.md), so the card labels do not overlap.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

A quote request is the JSON body of a quote call. Code reads it and seeds the draft of the `manual` start mode. Then the check, the proposal, Confirm, and the read-back run as they do now. No model call runs.

## Architecture decisions

- **Two reads of the body.** `parseQuoteRequest(text)` runs at the drop. It needs no load, and it gives the refusals of the whole file. `requestIssues(request, set, purpose)` runs after `start` loads the published set. It gives the issues that block Confirm. The unknown-name check needs the set, so it cannot run at the drop.
- **A new start mode, `"request"`.** `start` loads as for `"manual"`, then seeds the draft from the body with source `"request"`. The model path is not reached.
- **Cover dates.** The `quote` memo in `useIngest.ts` takes the cover dates from the mapping (`unmarked?.cover`). A request gives them from the body. A left-out date is not sent.
- **Leave out.** It holds the issue key in React state, as "Mark as not needed" does. A left-out answer leaves the draft and the body.

## Dependency graph

```
Task 21 new business from a body
   ├── Task 22 issues and Leave out
   │      └── Task 25 adjustment and renewal bodies
   ├── Task 23 client and agent reads
   └── Task 24 Run again
```

Tasks 22, 23, and 24 can run in any order after Task 21. Task 25 needs Task 22 for the date-on-renewal issue.

## Task list

### Phase 1: New business

#### Task 21: New business from a dropped or pasted body

Status: done. Commits `5bd4399a` (RED), `8f363acd`, `43f5e0b7`. Review: approved, four optional points fixed. Deviation: `parseQuoteRequest` takes `(text, { schemeId })`, because the other-scheme refusal needs the open scheme at the drop. Ids accept a number or a string of digits, as Core's Newtonsoft binding does.

**Description:** `src/domain/quote/quote-request.ts` gives `parseQuoteRequest(text)`. It returns a refusal, or the kind, the answers, the cover dates as written, the ids, and the names whose value is null. Keys match without regard to case. In this task, a body with `CaseId` is refused with a text that says adjustment and renewal bodies come later. `submissionKind` takes `.json` as `"quote-request"`. Pasted text that starts with `{` and parses as an object with an `Answers` list is a quote request. The drop refuses a whole file for each reason in [the spec](slice-5-quote-request-input.md#refusals-of-the-whole-file), and names the answer or the ids where the spec says so. A valid body starts `start` in the new mode `"request"`. Each answer goes into the draft with the new `AnswerSource` `"request"`. A null value leaves out its answer, with a note. The Context source shows the file name, or "Pasted quote request", and the size. In this task, an unknown name goes out as it is, and the cover dates are not sent. The attach step is off by default for a quote request.

**Acceptance criteria:**
- [ ] `quote-request.test.ts` covers each refusal of the whole file, key case, and a null value.
- [ ] With a fake `fetch`: drop a body for the open scheme, then `:initialise`, the check, `Valid`, the proposal, Confirm, and the result with the premium. The fake AI binding records no call.
- [ ] A body for another scheme, a drop of a `.json` file with another file, and a number value each show their refusal, and no request is sent.
- [ ] A test proves that the body text and the answers never reach browser storage or a log line.

**Verification:** `pnpm test`, `pnpm build`. Manual: on dev, Nic drops a `POST /quote/` body for scheme 71616 and gets a quote after one Confirm. Spec success criterion 1.
**Dependencies:** None.
**Files likely touched:** `src/domain/quote/quote-request.ts`, `src/domain/ingest/submission.ts`, `src/domain/quote/quote-answers.ts`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/SubmissionDrop.tsx`, tests.
**Estimated scope:** Medium. If `useIngest.ts` needs more than the new mode and the seed, split the paste into its own task.

### Checkpoint: New business

- [ ] Nic tests on dev with one body before Task 22 starts.

### Phase 2: Issues, picks, and Run again

#### Task 22: The issues that block Confirm, and Leave out

Status: done. Commits `746930e7` (RED), `ba6a277e`, `734bec18`, `4d0a2550`. Review: one Required point fixed, a cover date that is not a string now gives an issue. A row suffix is known only on a cell of a multi-row question, and a bare cell name is unknown. A date that is not in the calendar, such as 2026-02-30, gives an issue. Leave out on the same cell in both row forms keeps `_Row#<n>`.

**Description:** `requestIssues(request, set, purpose)` gives the issues of [the spec](slice-5-quote-request-input.md#issues-that-block-confirm). An unknown name is not in `buildNameIndex` of the set, without regard to case, after removing a `_Row<n>` or `_Row#<n>` suffix. A cover date must be `yyyy-MM-dd`, or `yyyy-MM-ddT00:00:00` with an optional fraction and an optional `Z`. The second form goes out as its date part. A readable cover date now goes into the `quote` memo's cover dates. Each issue has a row with "Leave out" and Undo. While an issue is open, the proposal blocks Confirm with a new issue `quote:request-issues`. The proposal shows the note of the differences from a Postman call, once.

**Acceptance criteria:**
- [ ] `quote-request.test.ts` covers an unknown name, a `_Row<n>` and a `_Row#<n>` cell that match a column, and both date forms.
- [ ] With a fake `fetch`: a body with an unknown name blocks Confirm. "Leave out" removes the name from the next check body, and Confirm is ready after `Valid`. Undo blocks it again.
- [ ] A readable `InceptionDate` goes into the `POST /quote/` body as `inceptionDate`.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic drops a body with a misspelled name and leaves it out. Spec success criterion 3.
**Dependencies:** Task 21.
**Carried from the review of Task 21:** `X_Row0` and `X_Row#0` in one body are not refused as duplicates, and `quoteAnswers` folds them to one key with no note. Make that an issue. Also, `inPlayDraft` drops a request answer whose question is out of play, which Postman would send. Add it to the note of the differences from a Postman call.
**Files likely touched:** `src/domain/quote/quote-request.ts`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/IngestColumn.tsx`, `src/ui/ingest/QuoteProposal.tsx`, `src/domain/quote/quote-proposal.ts`, tests.
**Estimated scope:** Medium.

#### Task 23: The client and agent reads

Status: done. Commits `f6b7327a` (RED), `8b24c10b`, `efa6f935`. Review: one Required point fixed, a prefilled client or agent now shows the bad client or bad broker mark (`getClientRow` reads `clientRef` and `badClient`). Added: Leave out on the reading note, so a read that hangs cannot block the proposal. The 404 note also says "or you cannot see it", because Core gives 404 for a record the person may not see (`CrudController.cs:54-59`).

**Description:** `src/client/agents.ts` gets `getAgent` (`GET /agents/{id}`, `SchemeServe.AgentsApi/Controllers/AgentsController.cs:57`). Check the reply shape in Core before the parser. For a new business body with `ClientId`, `useQuoteWrite` reads the client once with `getClient`. On success the client picker shows it. On a 404, or another failure, a note shows the text of the spec and no `clientId` is sent. The same rules apply to `AgentId`. The person can change or clear each pick. The reset on a new submission in `useQuoteWrite` must not clear the prefill of the same submission.

**Acceptance criteria:**
- [ ] `agents.test.ts` covers `getAgent`: success, 404, and a reply that does not parse.
- [ ] With a fake `fetch`: a `ClientId` that exists fills the picker and goes in the body. A `ClientId` that gives 404 shows the note, and the body has no `clientId`.
- [ ] An `AgentId` that exists fills the agent picker. Clear, then Confirm, sends no `agentId`.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic drops a body with a `ClientId` from another environment and sees the note.
**Dependencies:** Task 21.
**Files likely touched:** `src/client/agents.ts`, `src/ui/ingest/useQuoteWrite.ts`, `src/ui/ingest/ClientAgentPick.tsx`, tests.
**Estimated scope:** Medium.

#### Task 24: Run again

Status: done. Commits `b2eb87a4` (RED), `3e2f97e7`, `dfb68cbf`. Run again stays in the ready state with the same submission, so the picks, the draft, and the left-out items stay. It reads `:initialise` again, and the check and Confirm are blocked until that read ends. A failed read shows Try again. A new question set stops the submission. Run again is for new business only, because an adjustment or a renewal would keep a stale case record. A rate change does not publish a new question set, because rates and ratings have the key `SchemeId` (`SchemeServe.RatesApi/Models/Rate.cs:13`). Each run with no client picked makes a new client in Core, and the hint says so.

**Description:** The result of a quote from a request shows "Run again". It keeps the draft, the left-out items, and the picks. It reads `:initialise` again, so the check gets a new `requestId`, and runs the check. The proposal shows again and needs a new Confirm. A line above the new proposal shows the previous run: "Previous run: record <id>, total premium <amount> <currency>", or that it was referred or declined. The line stays in React state only. A new drop clears it.

**Acceptance criteria:**
- [ ] With a fake `fetch`: Confirm, Run again, a second Confirm. Two `POST /quote/` calls go out with the same answers, and the previous-run line shows the first record.
- [ ] Run again sends no write before the second Confirm.
- [ ] A new drop clears the previous-run line.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic changes a rate on dev, clicks Run again, confirms, and sees both premiums. Spec success criterion 2.
**Dependencies:** Task 21.
**Carried from the review of Task 23:** the client and agent prefill keys on the identity of the submission object. If Run again moves the state away from ready and back, the reset clears the picks and the prefill does not run again. Run again must keep the picks.
**Files likely touched:** `src/ui/ingest/useIngest.ts`, `src/ui/ingest/useQuoteWrite.ts`, `src/ui/ingest/QuoteProposal.tsx`, tests.
**Estimated scope:** Medium.

### Checkpoint: New business complete

- [ ] Nic tests a body with an unknown name, a `ClientId`, and Run again on dev.

### Phase 3: Adjustment and renewal

#### Task 25: Adjustment and renewal bodies

Status: done. Commits `60aa4ca7` (RED), `20bf53c1`, `b28640d5`, `a15c830e`. Core reads `ExpiryDate` on an adjustment (`CaseRecordCreationService.cs:422`, `:2301-2304`), so Assist sends it, with the record's expiry as the before value and an issue when it is on or before the effective date. The readable `InceptionDate` of an adjustment body is the effective date as sent, with a non-blocking note when it is before today or before the start of the latest record. `ClientId` and `AgentId` on a case body give an issue with Leave out. A CaseId body with Adjustment and Renewal both off shows the reason of the off offer.

**Description:** `parseQuoteRequest` accepts a body with `CaseId` and no `SchemeId`. The drop refuses it unless the purpose is Adjustment or Renewal and `CaseId` is the open case. The refusal says which case to open, or which purpose to pick. A body with both keys, or with neither, is refused. `start` runs with the `AdjustTarget` of the drop, so the before values come from the case. `requestIssues` adds the issue "Date on a renewal" for a renewal body with `InceptionDate` or `ExpiryDate`. An adjustment body's readable `InceptionDate` is the effective date.

**Acceptance criteria:**
- [ ] `quote-request.test.ts` covers the kind rules and the date-on-renewal issue.
- [ ] With a fake `fetch` and an open On Cover case: an adjustment body gives `POST /quote/adjustment` with the case id and the changed answers. A renewal body gives `POST /quote/renewal`.
- [ ] A body whose `CaseId` is not the open case shows the refusal, and no request is sent.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic sends an adjustment body and a renewal body on an On Cover case of scheme 71616. Spec success criterion 4.
**Dependencies:** Task 22.
**Carried from the review of Task 21:** a body with `SchemeId` starts new business even when the person picked Adjustment or Renewal. Refuse it with a text that says to pick New business. A body with both `SchemeId` and `CaseId` now gets the temporary `case-later` refusal; give it the spec's own refusal.
**Files likely touched:** `src/domain/quote/quote-request.ts`, `src/ui/ingest/SubmissionDrop.tsx`, `src/ui/ingest/useIngest.ts`, tests.
**Estimated scope:** Medium.

### Checkpoint: Complete

- [ ] Every success criterion of the spec holds.
- [ ] The spec and this plan move to `docs/specs/done/` when slice 5 closes.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `useIngest.ts` has 1286 lines. The new mode can tangle with the mapping state. | Medium | Keep the parse and the issues in `domain`. In `useIngest.ts`, add only the mode, the seed, and the left-out set. |
| The defaults that Assist sends make the premium differ from Postman. | Medium | The difference note. If Nic sees a different premium, add an option to send only the body. |
| The `GET /agents/{id}` reply differs from the list item shape. | Low | Task 23 reads the Core model first. |

## Open questions

None.

Answered on 2026-12-01:

1. Attach step: for a quote request, step 2 is off by default. The person can turn it on. Task 21 sets the default.
