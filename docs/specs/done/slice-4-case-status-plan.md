---
cardLabel: S4
type: Guide
title: "Plan: Slice 4, case status"
description: Ordered tasks with acceptance criteria and checkpoints for slice 4. Open a case as a workspace subject, the find panel, the status proposal with its warnings and consequences block, Confirm and read-back, E6 with GLM 5.3 and Clef, requests in words, and the docs.
tags: [plan, slice-4]
timestamp: 2026-11-26T00:00:00Z
---

# Plan: Slice 4, case status

Status: approved by Nic, 2026-11-26. Done, 2026-11-27.
Spec: [Slice 4, case status](slice-4-case-status.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 4 builds in four phases:

1. Find and open a case. First a case id opens a case as a workspace subject, so that Nic can test the case context early. Then the find panel with the scheme list and the client search.
2. The status change. The proposal and its warnings, the write route and the read-back, the UI with Confirm, then the consequences block.
3. Requests in words. The `CaseRequest`, E6, Clef in the adapter, the worker task, then the model in the UI.
4. The docs.

**Start condition.** Build on `main`. The slice 2 plan has an open task, Task 25. Slice 4 Tasks 2, 4, and 10 change `src/ui/LoopWorkspace.tsx` and `src/ui/Workspace.tsx`, which slice 2 also changes. The second change to merge resolves the conflict.

## Facts found while planning

- **The open case lives in the rules view.** `useRuleTest` in `src/ui/rules/useRuleTest.ts` reads the case, and `SubjectBar` shows its chip only while the rules view is open (`src/ui/LoopWorkspace.tsx:326`). Slice 4 needs the case open without the rules view.
- **The Confirm path is generic.** `runSteps` in `src/ui/useConfirm.ts:60` runs a list of `StepFn`. `Operation` in `src/domain/proposal.ts:71` has the scheme operations only.
- **No Clef in the adapter.** `src/worker/model.ts` calls generative models only. E6 measures Clef on the status, so the adapter needs a decision call first.
- **The eval runner takes a set name.** `pnpm eval:e5` runs `node eval/run-e1.mjs --set e5`. E6 follows the same pattern.

## Architecture decisions

- **One open case for the workspace.** A new hook, `useOpenCase`, owns the case: the latest record, the history, the answers, and the referrals. The subject bar shows its chip whenever a case is open. The rule test reads this case. Its case id box opens a case through `useOpenCase`.
- **The find panel is a view kind** in `LoopWorkspace`, beside "rules". It takes the proposal column when no case is open, as the canvas note `findpanel` says. "Open or find" opens it, with three tabs: Cases of this scheme, Client name, Case id.
- **A status change is a proposal.** It uses `Proposal`, `Step`, `runSteps`, and `ConfirmBox`. `Operation` gains `case.set-status`. One step, one Confirm.
- **Status warnings have their own contract**, as the rule checks do. Each returns the slice 1 `CheckOutcome`, with the source from the spec.
- **The consequences block reuses `runRuleTest`** with the open case at the target status. It never changes the proposal's steps.
- **Case data stays in React state.** `Source` records hold counts and field names only. Client names show only after a client search read them.

## Dependency graph

```
T1 case parsers ── T2 open a case by id ──┬── T3 answers with question text
                                          ├── T4 find panel, scheme list ── T5 client search ── T7 narrow width
                                          └── T6 rule statuses that are not case statuses
T1 ── T8 status proposal and warnings ── T9 write route and read-back ── T10 status UI and Confirm ── T11 consequences block
T8 ── T12 CaseRequest ── T13 E6 cases and scorer ──┐
                         T14 Clef in the adapter ──┴── T15 worker task and E6 runner ── Nic runs E6 ── T16 requests in the UI
All ── T17 docs
```

T3, T4, and T6 can run in parallel after T2. T12 and T14 can run in parallel with phase 2.

## Task list

### Phase 1: Find and open a case

#### Task 1: Case statuses and parsers

Status: done. Merged to `main` in `edd1c9a` on 2026-11-26.

**Description:** Add `src/domain/case/`. `statuses.ts` holds the 10 target labels in Core's order, `Error` and `Imminent` as read only, the 3 type labels, and the picker label "Pending (Invited)" for `Pending`. Add strict parsers that never throw: `record-list.ts` for a page of case records, `history.ts` (sorted by `caseRecordId` in code, newest first, because Core returns oldest first), `clients.ts` for the client list, and `referrals.ts` (keeps the referrals with `deletedById` 0 and no `deletedDate`). Fixtures copy the shape of the saved dev responses, never their values.

**Acceptance criteria:**
- [x] Each parser has a test for each missing and wrong field, and for `null`, an object, and a list of numbers. Null `caseRecordRiskGroups` and `tags` in history parse.
- [x] `referrals.ts` reports "referred with no readable reason" when `referred` is true and no live referral is in the list.
- [x] Each label cites its Core file and line.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/case/statuses.ts`, `record-list.ts`, `history.ts`, `clients.ts`, `referrals.ts`, fixtures, tests.
**Estimated scope:** Medium.

#### Task 2: Open a case by id as a workspace subject

Status: done. Merged to `main` in `1faa8b3` on 2026-11-26.

**Description:** The first vertical slice. Add `useOpenCase`, which reads the latest record (with `getLatestCaseRecord`), the history, and the referrals of a case id. Add `getCaseHistory` and `getReferrals` to `src/client/cases.ts`. The subject bar shows the case chip whenever a case is open. A case on another scheme opens that scheme too. Context lists the record, the history, and the referrals as sources, with times and counts. A referred record with no readable reason says that the reasons are above the person's referral authority level. Move the rule test to read the open case. Its case id box opens a case through `useOpenCase`. Until Task 4, a "Case id" box under "Open or find" opens a case.

**Acceptance criteria:**
- [x] With a fake `fetch`: the paths of the four reads, and a 403 that shows Core's reason and does not retry.
- [x] A case on another scheme opens that scheme, and the subject bar shows both chips. The rule test still refuses a case whose scheme differs from the open rules, as slice 3 does.
- [x] Nothing new goes to browser storage. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens a dev case by id and sees its record, history, and referrals.
**Dependencies:** Task 1.
**Files likely touched:** `src/ui/case/useOpenCase.ts`, `src/ui/case/CaseContext.tsx`, `src/client/cases.ts`, `src/ui/SubjectBar.tsx`, `src/ui/LoopWorkspace.tsx`, `src/ui/rules/useRuleTest.ts`, tests.
**Estimated scope:** Large. If it grows past 6 files, split the rule test move into its own task.

#### Task 3: Answers with question text

Status: done. Merged to `main` in `88aa1e5` on 2026-11-26.

**Description:** Read the answers of the latest record and the Published question set of the case's scheme. Show the answers in a table under the answers source, with question text, the form name in mono, and the value in the record style. Add a search over question text, form name, and value. Table cells keep their `<Parent>_<Child>_Row#<n>` names. The `Source` record holds the count only.

**Acceptance criteria:**
- [x] A test with a fixture shows the question text, and the form name when no question matches.
- [x] The search finds a question by text, by form name, and by value.
- [x] The answers never reach a `Source`, a log line, or browser storage. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic searches the answers of a dev case.
**Dependencies:** Task 2.
**Files likely touched:** `src/ui/case/CaseAnswers.tsx`, `src/ui/case/useOpenCase.ts`, `src/ui/case/case.css`, tests.
**Estimated scope:** Medium.

#### Task 4: Find panel, the scheme list

Status: done. Merged to `main` in `7449fa4` on 2026-11-27.

**Entry check:** Nic runs request 3 with `StartDate` 2026-11-20. If `totalItemCount` stays at 139, Core ignores the date filter, and this task leaves out the date controls.

**Description:** Add the find view kind and `FindCase.tsx` with three tabs, as in `C01`. "Open or find" opens it. Add `listCaseRecords(api, filter, skip)` with no `SortBy` and no `SortDirection`. The Cases of this scheme tab shows one row for each record, newest first: case id, record id, type, status, inception date, total premium, and the referred mark. It has filters for status, type, and, if the entry check passes, the date range. It shows "Showing N of M case records" and "Read the next 100". A row shows the client id, not a name. A picked row opens the case. The Case id tab replaces the box of Task 2.

**Acceptance criteria:**
- [x] With a fake `fetch`: the query of each filter, no `SortBy`, and `Skip` on "Read the next 100".
- [x] A case with two records shows two rows. A test proves it.
- [x] Context lists the page of records as a source, with its count.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic lists the records of scheme 71616 with a status filter and opens a case. Spec success criterion 2.
**Dependencies:** Task 2.
**Files likely touched:** `src/ui/case/FindCase.tsx`, `src/ui/case/useCaseList.ts`, `src/client/cases.ts`, `src/ui/LoopWorkspace.tsx`, tests.
**Estimated scope:** Medium.

#### Task 5: Find panel, the client search

Status: done. Merged to `main` in `f4d985d` on 2026-11-27.

**Description:** Add `searchClients(api, text)` in `src/client/clients.ts`, one page of 100. The Client name tab, as in `C02`, lists the clients with name and client reference. A full page says "More clients match. Type more of the name." A picked client lists its records with `Clients=<id>`. A record on another scheme has a mark with the scheme id. The count of records shows only for the picked client.

**Acceptance criteria:**
- [x] With a fake `fetch`: the search path, and the records path of the picked client.
- [x] A record on another scheme has the mark. A test proves it.
- [x] Client names stay in React state. A test proves that no name reaches a `Source` or browser storage.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic finds a case by part of a client name. Spec success criterion 3.
**Dependencies:** Task 4.
**Files likely touched:** `src/client/clients.ts`, `src/ui/case/FindCase.tsx`, `src/ui/case/ClientSearch.tsx`, tests.
**Estimated scope:** Medium.

#### Task 6: Rule statuses that are not case statuses

Status: done. Merged to `main` in `45e0a55` on 2026-11-26.

**Description:** The spec's follow-up. The admin status list of a rule also has "Referral" and "On Save Questions". Find how the slice 3 rules view, `rulesInRunOrder`, the status filter, and the rule test handle a rule filed under either one. Fix what is wrong, and add a reading for each choice. If the right behaviour is not clear from Core, stop and ask Nic.

**Acceptance criteria:**
- [x] A test with a rule at each status shows it in the view and in its own status group.
- [x] The rule test does not offer either status as a test status, or it offers it with a reason that Nic accepts.
- [x] `READINGS` records the choice with its source.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/rules/status-groups.ts`, `src/domain/rules/readings.ts`, `src/ui/rules/RuleTest.tsx`, tests.
**Estimated scope:** Small.

#### Task 7: Narrow width

Status: done. Merged to `main` in `a8a75ea` on 2026-11-27.

**Description:** Apply the canvas note `findpanel` and `C10a`. Below 1000 pixels with the find panel open, Context collapses to its rail, and a record row wraps to two lines and keeps every field.

**Acceptance criteria:**
- [x] A test renders the find panel at 900 pixels and finds every field of a row.
- [x] Context opens from its rail with one press.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic checks at 900 pixels.
**Dependencies:** Task 5.
**Files likely touched:** `src/ui/case/FindCase.tsx`, `src/ui/case/case.css`, `src/ui/layout.css`, tests.
**Estimated scope:** Small.

### Checkpoint: Find and open a case

- [ ] `pnpm test` and `pnpm build` pass.
- [ ] Spec success criteria 2, 3, and 4 pass on dev.
- [ ] Criterion 7, the read part: on live, the find panel and the case context work, and the client sends no call other than GET.
- [ ] Nic reviews the find panel and the case context before phase 2.

### Phase 2: The status change

#### Task 8: Status proposal and warnings

Status: done. Merged to `main` in `4a18bb8` on 2026-11-26.

**Description:** Add `case.set-status` to `Operation`. Add `src/domain/case/status-proposal.ts`: `buildStatusProposal(record, target, environment)` gives a `Proposal` with one step. The target is `{ caseId, caseRecordId }`. Before is the record's `status`. After is the target label. Add `src/domain/checks/case/` with the seven warnings of the spec, each one file with its source, and `run-status-checks.ts`.

**Acceptance criteria:**
- [x] A test for each target gives the step, and `validateProposal` accepts it.
- [x] Each warning has a test where it shows and a test where it does not. Each one is a note and never blocks.
- [x] Before comes from the record. A test proves that no model text can set it.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/proposal.ts`, `src/domain/case/status-proposal.ts`, `src/domain/checks/case/*.ts`, tests.
**Estimated scope:** Medium.

#### Task 9: Write route and read-back

Status: done. Merged to `main` in `08d80f3` on 2026-11-27.

**Entry check:** Nic runs folder 2 of the Postman collection and saves the responses. They confirm the reply shape, the status text after the change, and whether a change makes a new record.

**Description:** Add `POST /quote/{id}:setstatus` to `WRITE_ROUTES`, with `id: true`. Add `setStatus(api, caseRecordId, label)` in `src/client/quote.ts`. It refuses an id that is not a whole number and a label that is not a target, and sends `{ "status": label }` only. Add `src/domain/case/status-read-back.ts`: `compareStatus` gives done, held, failed, or unknown. A new record in the history after the change is a side effect.

**Acceptance criteria:**
- [x] The allowlist passes the route on dev, labs, and beta. It fails on live, on a read-only session, with a leading zero, with a query, and with an id above `MAX_ID`.
- [x] A test proves that the body holds only `status`.
- [x] `compareStatus` has a test for each outcome, including a 200 with another status, which is held.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 8.
**Files likely touched:** `src/client/allowlist.ts`, `src/client/quote.ts`, `src/domain/case/status-read-back.ts`, tests.
**Estimated scope:** Medium.

#### Task 10: Status UI and Confirm

Status: done. Merged to `main` in `07aab53` on 2026-11-27.

**Description:** With a case open, the column shows the case summary and the status picker, as in `C03` and `C04`. Picking a target builds the proposal in parts 2, 3, and 4. The Confirm box says that the rules run and that documents and emails go to the scheme's own recipients. On labs and beta it says that these emails are real, with the full text of `C05`. Confirm runs the step with `runSteps`, then reads the record and the history again. The result shows done, held, or failed. A held result shows the readable referral reasons, or says that they are above the person's level. On live, the case shows no picker and no Confirm.

**Acceptance criteria:**
- [x] With a fake `fetch`: Confirm, then done. Confirm, then held with referrals. Confirm, then failed with Core's reason.
- [x] A typed "yes" in the composer does not write. A test proves it.
- [x] A live session shows no picker. A test proves that it sends no call other than GET.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic changes the status of a dev test case, then of a referred dev case. Spec success criteria 5 and 6, without the consequences block.
**Dependencies:** Task 9, Task 2.
**Files likely touched:** `src/ui/case/StatusProposal.tsx`, `src/ui/case/useStatusChange.ts`, `src/ui/LoopWorkspace.tsx`, `src/ui/parts/ConfirmBox.tsx`, tests.
**Estimated scope:** Large. If it grows past 6 files, split the result view into its own task.

#### Task 11: The consequences block

Status: done. Merged to `main` in `9c6791f` on 2026-11-27.

**Description:** When a proposal opens, read the rules of the case's scheme and run `runRuleTest` on the open case at the target status. Show the block as in `C04`, with the rules' referrals, declines, endorsements, documents, and emails, each with its rule. A line that the test cannot evaluate says "may run". The block says "Assist's reading of the rules, not a platform run". When the case is referred, documents and emails show as not sent while the case is referred. A question card asks for a missing fact. The `rule-test-open` warning shows when a line may run or a question has no answer.

**Acceptance criteria:**
- [x] A test with a fixture shows the block, a "may run" line, and an answered question.
- [x] A referred case shows its documents and emails as not sent. A test proves it.
- [x] The block never changes the steps or before and after. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens a status proposal on a dev case of scheme 71616.
**Dependencies:** Task 10.
**Files likely touched:** `src/ui/case/Consequences.tsx`, `src/ui/case/useStatusChange.ts`, `src/domain/checks/case/rule-test-open.ts`, tests.
**Estimated scope:** Medium.

### Checkpoint: The status change

- [ ] `pnpm test` and `pnpm build` pass.
- [ ] Spec success criteria 5 and 6 pass on dev, with the consequences block.
- [ ] Spec success criterion 7 passes in full.
- [ ] Nic decides whether to try one status change on labs or beta.

### Phase 3: Requests in words

#### Task 12: The CaseRequest

Status: done. Merged to `main` in `39c5204` on 2026-11-26.

**Description:** Add `src/domain/case/case-request.ts` and `case-request-schema.ts`: the five kinds of the spec, `parseCaseRequest`, and `checkCaseRequest(request, context)`. All of it is code, with no model.

**Acceptance criteria:**
- [x] Each kind parses. An extra field, a missing field, a status that is not a target, and a date that is not a date are refused.
- [x] `checkCaseRequest` refuses a `propose-status` on live.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 8.
**Files likely touched:** `src/domain/case/case-request.ts`, `case-request-schema.ts`, tests.
**Estimated scope:** Small.

#### Task 13: E6 cases and scorer

Status: done. Merged to `main` in `5e9bc13` on 2026-11-26.

**Description:** The agent drafts 30 synthetic requests for find, open, and status, with the expected `CaseRequest` for each, in `eval/e6/cases.json`. Nic corrects the words and the expectations. Add `eval/e6/score.ts`: kind first, then each field. Add a status-only score, which compares only the target status of the `propose-status` cases.

**Acceptance criteria:**
- [x] Every expected request passes `checkCaseRequest` on the fixture context.
- [x] The scorer gives 100% on the expected answers. A test scores one wrong kind, one wrong field, and one wrong status.
- [x] No case holds a real client name, person, or case id.

**Verification:** `pnpm test`, `pnpm build`. Nic edits the cases.
**Dependencies:** Task 12.
**Files likely touched:** `eval/e6/cases.json`, `eval/e6/score.ts`, tests.
**Estimated scope:** Small.

#### Task 14: Clef in the adapter

Status: done. Merged to `main` in `7d0ddad` on 2026-11-26.

**Description:** Add a decision call to the model adapter for a fixed list of answers, with `@cf/cloudflare/clef` and `@cf/cloudflare/clef-flash`. Check the input and the reply shape on developers.cloudflare.com first, and cite the page. Follow the spec's rules for Clef calls: code measures the state before the call, a reply is read strictly, and a 429, 502, or 504 is a blocking issue. Add the fake to the test binding.

**Acceptance criteria:**
- [x] With the fake binding: a valid reply gives each answer with its probability. A missing, extra, or unknown answer is an error.
- [x] A state that does not fit the window is refused before the call.
- [x] The source page and the date are in a comment.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/worker/model.ts`, `src/worker/decision.ts`, `test/fake-ai.ts`, tests.
**Estimated scope:** Medium.

#### Task 15: Worker task and E6 runner

Status: done. Merged to `main` in `7298a9a` on 2026-11-26.

**Description:** Add the `case-request` task to `src/worker/routes/act.ts`, with its prompt in `src/worker/prompts/case-request.ts`. GLM 5.3 gives the whole request. Add a status task for Clef, which picks one of the 10 labels. Extend the runner so that `pnpm eval:e6` runs both and writes the two scores.

**Acceptance criteria:**
- [x] With the fake binding: a valid reply, a reply that does not parse, and a model error each have a test, for both tasks.
- [x] A test proves that the body holds no answer, no record list, and no client name from a search result, and that the Worker logs no context field.
- [x] `pnpm eval:e6` runs offline against the fake binding in a test.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs E6 with `wrangler dev --remote`.
**Dependencies:** Task 13, Task 14.
**Files likely touched:** `src/worker/routes/act.ts`, `src/worker/prompts/case-request.ts`, `eval/runner.ts`, `package.json`, tests.
**Estimated scope:** Medium.

### Checkpoint: E6

- [ ] `docs/model-results.md` records the E6 run: GLM 5.3 on the whole request, and Clef on the status.
- [ ] Nic accepts the result and chooses GLM 5.3 or Clef for the status. The UI does not call the model before this. Spec success criterion 8.

#### Task 16: Requests in the UI

Status: done. Merged to `main` in `714a458` on 2026-11-27.

**Description:** The composer sends a typed request with the curated context to `/api/act`. The browser checks the `CaseRequest` and runs it: it sets the find controls and reads the list, runs a client search, opens a case, or builds the status proposal. If Nic chose Clef for the status, a second call picks it. The reply comes from a fixed template for each kind, with the model badge. It never confirms.

**Acceptance criteria:**
- [x] With the fake model, each kind sets the view as expected, and each control stays editable after it.
- [x] A test proves that the `/api/act` body holds only the fields of the curated context.
- [x] A typed "yes" after a proposal gets the reply that only Confirm writes.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic types "Put case N on User Saved" on dev. Spec success criterion 9.
**Dependencies:** Task 15, the E6 checkpoint, Task 5, Task 11.
**Files likely touched:** `src/ui/case/useCaseRequest.ts`, `src/ui/Composer.tsx`, `src/ui/case/FindCase.tsx`, `src/ui/LoopWorkspace.tsx`, tests.
**Estimated scope:** Medium.

### Checkpoint: Requests in words

- [ ] `pnpm test` and `pnpm build` pass.
- [ ] Spec success criteria 8 and 9 pass on dev.

### Phase 4: Docs

#### Task 17: Docs

Status: done. Merged to `main` in `710cc26` on 2026-11-27.

**Description:** Record what slice 4 learned. In `docs/core-contract-questions.md`: the folder 2 results, the date filter result, and any new contract fact. In `docs/model-results.md`: the E6 run. Update `design/README.md` with any new difference from the C artboards. Move the spec and the plan to `done/` after the last checkpoint.

**Acceptance criteria:**
- [x] Each new fact has its file and line, or the saved response that shows it.
- [x] `docs/index.md` lists every changed doc.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** All other tasks.
**Files likely touched:** `docs/core-contract-questions.md`, `docs/model-results.md`, `design/README.md`, `docs/index.md`.
**Estimated scope:** Small.

### Checkpoint: Complete

- [x] Spec success criteria 1 to 9 pass, or Nic recorded why one was dropped.
- [x] Ready to move to `done/`.

Nic confirmed the last checkpoint on 2026-11-27. The spec and the plan moved to `done/`.

## Open points from the build, 2026-11-26

Nic decided these on 2026-11-26:

- Task 2: each history row shows the inception and expiry dates, as artboard C03 does. Done, merged in `8d6b085`.
- Task 3: a table cell keeps "row 0", because Core starts rows at 0 (`QuoteApi/BLL/MultiRowIterator.cs:111`). This differs from artboard C03, which shows "row 1".
- Task 3: the answers of a deleted table row show a "deleted row" marker. Done, merged in `8d6b085`.
- Task 12: the list filter takes all 12 statuses. The status proposal takes the 10 targets.
- E6 checkpoint: Task 16 uses GLM 5.3 alone, with `response_format` strict on. It gives the status in the same call. Clef is not called.
- Case page, 2026-11-27: the summary card shows the client name, as artboard C03 does. Assist reads the client once with `GET /clients/{id}` when a case opens (`BaseApi/Controllers/CrudController.cs:48-73`, `ClientsApi/Controllers/ClientsController.cs:17-18`). The name stays in React state only. The client Source holds the client id and a count only. The model context holds ids only. The conversation line and the find list rows hold no client name. A failed read shows the client id and one not-read line, and does not stop the open.

Still open:

- Task 4: with no scheme open, "Open or find" shows the scheme search and the find panel together, so the Case id tab stays reachable. Artboard C01 does not show this state.
- Task 4: with a case open, "Open or find" replaces the case view with the find panel. The case chip in the subject bar shows the case again. The canvas note `findpanel` says the panel takes the column when no case is open.
- Task 4: the status and type filters take more than one value, as check boxes, so Task 16 can set them from a `list-scheme-cases` request.
- Task 9: after a 4xx or a 5xx, Assist reads the record again and judges the result against the status before and the target. The spec's outcome tables record the rules.
- Task 5: the records of a picked client are one page of 100, with a not-read line for the rest. The client search escapes the `LIKE` wildcards `%`, `_` and `[`.
- Task 5: the "Marked as a bad client" badge is not in artboard C02. Task 17 records it in `design/README.md`.
- Task 7: the record rows already had two lines that wrap, so the CSS did not change. Nic checks the wrap at 900 pixels on dev, because jsdom has no layout.
- Phase 1 review, 2026-11-27: Nic found that the find panel and the case page did not match the artboards. Both were reworked to C01, C02, C03 and C09, merged in `038b222` and `f990343`. Nic approved the case page layout on 2026-11-27.
- Task 10: a refused or failed status change shows Core's message as "SchemeServe said: <text>", cut at 500 characters, never with a stack trace. Nic decided this on 2026-11-27. The outcome still comes from the read-back.
- Task 10: the Confirm box says "unless the record is referred or declined" and, on dev, "Documents and emails go to the scheme's own recipients." `design/README.md` records these and the held reply as differences from C04, C05 and C07.
- Task 11: Nic stated on 2026-11-27 that on a referred case an email action named "(Even if Referred)" still sends. Other emails and every document show "May not send" when the record is referred or declined, or when a rule of the test may refer it. The reading `REFERRED_OR_DECLINED_SENDS` records this. The Confirm box says the same, as a possibility.
- Task 6 follow-up: Nic stated on 2026-11-27 that the platform runs the rule set when a status change is written, for example to User Saved, and that Referred is a status that rules apply, so a change to it does not run the rules. The rule test offers "On Save Questions" with that reason and keeps "Referral" out with its reason.
- Task 16, differences from artboard C08: no "How the typed request was read" block, because C08 echoes the typed text, which can hold a client name; the model badge only, with no code badge; "The case is referred. See the notes." as two sentences. The model's reason in a `none` reply shows in its own quoted block, with quote marks, control characters and format characters removed. A reply that arrives after the view, the scheme or the case changed does not run.
- Task 11 follow-up, 2026-11-27: Nic decided that the consequences block also runs the rules filed under On Save Questions. Each line names its group, "at <target>" or "on save questions". In that group `[Record.Status]` reads the target status. The reading `ON_SAVE_QUESTIONS_ON_STATUS_CHANGE` records this as an assumption.
- Task 3: the answers source gives the count only. Artboard C03 also counts the table cells.
- Task 14: the Clef window check keeps 1,024 tokens free. Cloudflare does not publish this size. Clef is not used now.
- Task 17: record the Core defect at `RulesApi/DAL/RulesDb.cs:150`. The status filter sets the record type filter.

## E6 run, 2026-11-26

132 calls, no errors, prompt hash `9ae2720e...24fdc0`. The results are in `inputs/eval-runs/2026-11-26/`. Task 17 records the run in `docs/model-results.md`.

| Method | Whole request, checked | Status only |
|---|---|---|
| GLM 5.3, `response_format` strict on | 30/30 | 12/12 |
| GLM 5.3, `response_format` strict off | 29/30 | 12/12 |
| GLM 5.3, `json` | 29/30 | 12/12 |
| GLM 5.3, `tools` strict off | 14/30 | 5/12 |
| Clef | not run | 12/12 |

The `tools` replies gave lists and case ids as text, so 16 of them did not parse. Strict off and `json` each read `e6-search-01` as a request that Assist cannot do.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Task 2 moves the case out of the rule test and breaks slice 3. | Medium | The slice 3 rule test tests run unchanged in Task 2. Split the move into its own task if it grows. |
| Slice 2 Task 25 and slice 4 both change `LoopWorkspace`. | Medium | Keep each change to one view kind and its controls. The second to merge resolves it. |
| Folder 2 shows that a status change makes a new record. | Medium | Task 9 waits for folder 2. The read-back then follows the new record id, and the spec changes first. |
| Clef's input or reply differs from the model analysis. | Low | Task 14 checks the Cloudflare page first. E6 still runs GLM 5.3 alone if Clef cannot. |
| A status change on labs or beta sends a real email. | High | Phase 2 is tested on dev. The Confirm box and the warning say so. Nic decides at the checkpoint. |

## Open questions

None. The two entry checks are on Tasks 4 and 9.
