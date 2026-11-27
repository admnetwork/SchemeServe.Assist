---
cardLabel: S2
type: Guide
title: "Plan: Slice 2, scheme edit"
description: Ordered tasks with acceptance criteria and checkpoints for slice 2. The new checks, the five operations, apply, diff, read-back, the write routes, the scheme-edit act task, the proposal in the UI, Confirm with save, and Publish.
tags: [plan, slice-2]
timestamp: 2026-11-25T00:00:00Z
---

# Plan: Slice 2, scheme edit

Status: approved by Nic, 2026-11-26.
Spec: [Slice 2, scheme edit](slice-2-scheme-edit.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 2 builds in four phases:

1. The domain. The new checks, the two new operations, apply, diff, and read-back. These parts need no network and carry the most rules, so they come first.
2. E1 for the new operations. Nic runs E1 again. His acceptance gates the model call in the UI.
3. The proposal. The write routes, the act task, and the proposal in the UI. At the end of this phase, Nic sees a real proposal on dev. Confirm stays blocked.
4. Apply. Confirm runs step 1, then step 2. At the end of this phase, Nic saves and publishes a change on dev.

**Start condition.** Slice 1 Task 14, the E1 runner, must merge first, because Task 3 extends E1 and Nic runs it with that runner. Tasks 1, 2, 4, 5, and 6 do not wait for it.

## Architecture decisions

- The step operations of the spec add two values to `Operation` in `src/domain/proposal.ts`: `question-set.save` and `question-set.publish`. The spec names them, and Nic approved the spec. No other field of the proposal changes.
- Act runs in two places. The Worker calls the model and returns one parsed change. The browser applies the change, runs the checks, diffs, and builds the proposal. Spec decision: "Where apply runs".
- The base set is the set in the open-scheme entry of `useOpenScheme`. After a save that passes, the returned set replaces it, so the next request starts from the saved set.
- The step runner is `useConfirm`. It takes the proposal and a list of step functions. It runs the included steps in order and records a `StepResult` for each. A step that depends on a step that is not "done" gets "not run". The case slices reuse it.
- A save error that is not a 400 gives the state "outcome unknown", which the proposal type has from slice 0. Spec: "The loop", Apply step 2.
- The act route body limit goes from 256 KiB to 10 MiB for every task. A larger body still gets 413, and nothing is cut. Slice 0 sized 256 KiB for the echo body, which holds no scheme data. A curated context of a large set can be larger. Nic chose one limit for all tasks on 2026-11-25. A comment at the constant gives the reason. The other echo limits stay. Task 7 measures the E1 set and the largest dev set that Nic opens.

## Dependency graph

```
T1 new checks ─────────────────────────────────────────────┐
T2 new operations ──┬── T3 E1 cases ── Nic runs E1 ────┐   │
                    └── T4 apply and diff ──┬── T5 read-back ───────┐
T6 write routes ────────────────────────────┤              │        │
T7 act task ── (needs T2) ──────────────────┴── T8 proposal in UI ── T9 Confirm and save ── T10 Publish
T1 + T2 ── T12 orphan check and option value rule ── T4
T2 + T4 ── T13 quote types and lookups ── T3
T1 to T10 ── T11 docs
```

T1, T2, and T6 can start at once and run in parallel. T4 and T3 can run in parallel after T2. T7 needs T2 for the parser.
T8 needs T1, T4, and T7. Its manual check also needs Nic's acceptance of the E1 run. T9 needs T5, T6, and T8.

## Task list

### Phase 1: The domain

#### Task 1: The two new fail checks

**Status:** done, 2026-11-26. The modifier insurer-value save fails at save, before the write: the `TemplateParser` constructor throws on the `InsurerId` attribute of the modifier element (`TemplateParser.cs:280-284`, reached from `QuestionSetsData.cs:125-128`), and the handler gives 500. Core does not write the file. `rule-test-type` matches the Display names `NOT_CONTAINS`, `EMAIL`, and `DATATYPE`. It also fails on a trigger whose target is missing, on purpose, although the read skips that trigger's rules. The valid fixture's modifier now has `insurerValues: null`, so it passes all 13 checks. Task 11 updates the spec table source.

**Description:** First read Core to confirm where the modifier insurer-value defect fails: at save, at the read after save, or at Publish. Record the result with file and line in the check's source. Then add `rule-test-type` and `modifier-insurer-values` as fail checks, and add them to the list that `runChecks` takes.

**Acceptance criteria:**
- [ ] `rule-test-type` finds `NotContains`, `Email`, and `DataType` on question triggers, page triggers, and validators. Each finding names the target.
- [ ] `modifier-insurer-values` finds a modifier with a non-empty `insurerValues`. Its source names the confirmed failure point.
- [ ] Each check has a passing and a failing test. `all-checks.test.ts` holds one fault for each of the 13 checks.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/checks/fail/rule-test-type.ts`, `fail/modifier-insurer-values.ts`, the check list, `src/domain/checks/all-checks.test.ts`, tests.
**Estimated scope:** Small.

#### Task 2: The two new operations

**Status:** done, 2026-11-26. `checkOneChange` is a switch over the six operations. The calculation page is `QuestionPageId == "PageCalculation"`, case-sensitive (`QuestionPage.cs:42`). A control type change is refused when either type is multi-row, load, or discount and the types differ. `add-option` refuses a question with no options list, and allows an empty list. A remove of a question that another part of the set names does not make Core refuse the save. Rating calculations can fail later, at quote time. `ONE_CHANGE_SCHEMA` is unchanged, so E1 is unchanged. Task 3 adds the new operations to it.

**Description:** Extend `src/domain/change/one-change.ts`. Add `remove-question` and `update-option`, and the field `infoText` for `update-question`. Add the problems from the spec table "The operations" to `checkOneChange`, for all six operations.

**Acceptance criteria:**
- [ ] `parseOneChange` reads the two new operations strictly. An extra field, a missing field, or a wrong type gives an issue.
- [ ] `checkOneChange` refuses a remove on the calculation page, an update-option with an unknown key, and a control type change to or from a multi-row, load, or discount type. Each rule has a test.
- [ ] The E1 cases from slice 1 still pass `checkOneChange`.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/change/one-change.ts`, its test.
**Estimated scope:** Medium.

#### Task 12: The orphan test-question check and the option value rule

**Status:** done, 2026-11-26. Core never checks a rule's test question at save or read, so `test-question-exists` copies the quote: a case-insensitive match (`RuleEvaluationService.cs:141`, `Answers.cs:62`) on any page. It accepts question, `<question>_<column>`, bare column, and composite names, `<question>_RowCount` and `_DeletedRowCount` for a multi-row question, and the calculation-page names when the set has no `PageCalculation` page. Where Core is not exact, it takes the wider match, so it does not warn on a name that Core can resolve. A blank name is left to `required-fields`. A `Field` rule also reads `TestValue` as a name, and the check does not test that name. `update-option` refuses a value that another option of the question has, with the `normalizeText` match of `add-option`.

**Description:** Nic's answers of 2026-11-26. Add the warn check `test-question-exists`: a question trigger, page trigger, or validator rule tests a question that does not exist (`SER:1270-1290`). Add the problem to `checkOneChange` for `update-option`: another option of the question has the value, as `add-option` already refuses.

**Acceptance criteria:**
- [ ] `test-question-exists` names each rule whose `testQuestionName` matches no question, column, or composite name in the name index. Check how Core resolves a test question name before you choose the match. It has a passing and a failing test, and `all-checks.test.ts` holds one fault for each of the 14 checks.
- [ ] `checkOneChange` refuses an `update-option` value that another option of the question has, with the same match as `option-value-exists`. An update to the option's own value is allowed.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 1 and 2.
**Files likely touched:** `src/domain/checks/warn/test-question-exists.ts`, the check list, `src/domain/checks/all-checks.test.ts`, `src/domain/change/one-change.ts`, tests.
**Estimated scope:** Small.

#### Task 4: Apply and diff

**Status:** done, 2026-11-26. A new question takes Core's defaults: `cancellationCalculation: "ProRata"`, `group: "All"`, empty lists, and the three quote-type flags true (`QuestionFromXml.cs:93`, `:103-104`; false skips the question at quote time, `QuoteApi/DAL/ValidationData.cs:83-96`). Nic confirmed true on all three as the default. `add-option` appends the option. `diffSets` reports every difference, so an empty result means equal JSON. A reordered list gives one `changed` entry with `field: "order"` and the matched ids in each order. Each step is linear: 10,000 questions take about 50 ms. A failed internal step gives the problem kind `apply-failed`. For Task 5: the read gives `uploadTypes: ""`, HTML-decodes `text` and `infoText`, drops an empty `helpText` or `infoText`, and gives `YesNo` questions Yes and No options.

**Description:** Add `src/domain/change/apply.ts` with `applyChange(set, change)`, and `src/domain/change/diff.ts` with `diffSets(before, after)`. One case for each operation. `duplicate` applies no change.

**Acceptance criteria:**
- [ ] `applyChange` calls `checkOneChange` first, never changes its input, and never throws. A test freezes the input set.
- [ ] For each operation, a test applies a change to a synthetic set and compares `diffSets` with exactly the expected entries, in page and question order.
- [ ] An added question goes after the named question, or at the start of the page for `null`. A removed question shows its whole before value.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/change/apply.ts`, `diff.ts`, tests, `test/question-set-builder.ts`.
**Estimated scope:** Medium.

#### Task 5: Read-back compare

**Status:** done, 2026-11-26. `compareReadBack` returns `{ matches, rows, allowed }`. It has about 30 allowances, each with its Core citation, and each accepts both the sent value and Core's changed form (Nic's rule). Beyond the spec's list, Core's read changes the group `All`, empty values, control type case, contact-name titles, page and trigger order, the added calculation page, column names, and several risk group fields. A YesNo question passes as Radio only with Yes and No options. A review probe of 64 near-miss pairs found no false pass that Core cannot produce. Known false fails, never false passes: trigger and validator predictions use the sent column names. `applyChange` now sends Core's read form for a new question: group `Standard` or `Calculation`, `uploadTypes: ""`, and `riskGroup: "Main"` for a calculation question.

**Description:** Add `src/domain/change/read-back.ts` with `compareReadBack(expected, returned)`. It parses the returned set and diffs it with the expected set. It ignores each change that Core makes on save and on read, each with its source in a comment. It returns `ReadBackRow` rows for the proposal.

**Acceptance criteria:**
- [ ] It ignores: the text `" "` for empty text (`QSS:459-463`), the type changes of `YesNo` and `YesNoDropDown` (`SER:589-603`, `:744-758`), and the trigger and validator removal (`SER:289-368`).
- [ ] Any other difference is a mismatch row with the path, the intended value, and the read-back value. A response that does not parse is a mismatch.
- [ ] Tests cover each ignored change and one change that is not ignored.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 4.
**Files likely touched:** `src/domain/change/read-back.ts`, its test.
**Estimated scope:** Small to medium.

### Checkpoint: The domain

- [ ] `pnpm test` and `pnpm build` pass.
- [ ] Review with Nic before the model and UI tasks.

#### Task 13: Quote-type flags and lookup questions

**Status:** done, 2026-11-26. All three lookup types need only the lookup id in Core. The list comes from `GET /datalookups/` with `SortBy=DataLookupId&SortDirection=ASC`, 100 for each page, and holds only the user's master account (`DataLookupDb.cs:94`). No lookup from another account appears. A page set that does not join gives `incomplete`, and no list. The shortlist word rule splits camelCase, folds the case, keeps words of 3 or more characters that are not common request words, folds a final "s", and a final "es" when 4 or more characters remain, and joins adjacent request words. A lookup question reads back with `options: []`, so `applyChange` sends that. Task 3 must add the three flags and `fileLookup` to `ONE_CHANGE_SCHEMA` and to the E1 scorer. The task touched 9 files in two RED and GREEN pairs.

**Description:** Add the three quote-type flags to `add-question` and `update-question`. Add `fileLookup` to both operations, load the data lookups, add `shortlistLookups(lookups, request)` for the curated context, and add the lookup rules to `checkOneChange` and `applyChange`.

**Acceptance criteria:**
- [ ] `add-question` takes the three optional flags. A flag that the change leaves out is true. `update-question` may change each flag. `parseOneChange` reads them strictly.
- [ ] `checkOneChange` requires `fileLookup` for the three lookup types, refuses it for other types, and refuses an id that is not in the full loaded list. A change of `controlType` to a lookup type without `fileLookup` is refused.
- [ ] `shortlistLookups` returns the lookups whose names share a word with the request, and the counts for part 1. A test with 3,000 synthetic lookups proves the shortlist and the counts.
- [ ] `listDataLookups` reads every page of `GET /datalookups/` with GET only. A test proves the paging and that no lookup row is read.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 2 and 4.
**Files likely touched:** `src/domain/change/one-change.ts`, `src/domain/change/apply.ts`, `src/client/data-lookups.ts`, tests.
**Estimated scope:** Medium. If the lookup part grows past 5 files, split it into its own task.

### Phase 2: E1 for the new operations

#### Task 3: E1 cases for the new operations

**Status:** done, 2026-11-26. An agent session ran E1 at Nic's request: `response_format` with strict on scored 48/48. See [Model Results](../../model-results.md#e1-with-the-slice-2-operations-2026-11-26). E1 has 48 cases: 30 from slice 1 and 18 new (remove 4, update-option 4, infoText 2, quote-type flags 4, lookups 4). `eval/e1/lookups.json` holds 15 synthetic lookups, and the prompt gets a shortlist from `shortlistLookups`. `ONE_CHANGE_SCHEMA` has 12 strict variants, because strict mode allows no optional field. It uses the same keywords and depth as the schema that scored 30 of 30, but it is about 7,400 characters, not 4,400. `summary.json` gives valid, target, and after value for each case group. The default methods leave out `tools:strict-on`. Prompt hash `8260fdd4e159144a971a0a21f3751322e19ebf4ac115ee7cffa49f5779536376` for the first slice 2 run. After Task 7, E1 sends the production context, with prompt hash `287e4c8529e46bc1d9259d9113735d485225ea2a87473eeef51cea7f930f79b6`. A review probe found no wrong reply that scores as correct.

**Description:** Add cases to `eval/e1/cases.json` for the new operations: 4 for `remove-question`, 4 for `update-option`, and 2 for `infoText`. Extend the scorer rules in `eval/e1/README.md` and `score.ts` for them. Nic then runs E1 with all cases.

**Acceptance criteria:**
- [ ] Each expected change passes `checkOneChange` on the E1 set.
- [ ] The scorer measures target and after value for the new operations. A test scores the expected changes and gets 100% on every measure.
- [ ] The prompt that the runner sends describes all six operations.
- [ ] E1 has cases for the quote-type flags and for lookup questions. The E1 set holds data lookups for those cases.
- [ ] `ONE_CHANGE_SCHEMA` holds all six operations and `infoText`. `one-change-schema.test.ts` has no filter, and `eval/e1/score.ts` has no `return false` branch for the new operations. Task 2 left both in place.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs E1 with `wrangler dev --remote`.
**Dependencies:** Tasks 2 and 13, and slice 1 Task 14.
**Files likely touched:** `eval/e1/cases.json`, `eval/e1/README.md`, `eval/e1/score.ts`, its test, `src/domain/change/one-change-schema.ts`, `one-change-schema.test.ts`, the E1 prompt.
**Estimated scope:** Medium.

### Checkpoint: E1

- [ ] `docs/model-results.md` records the run, with the valid rate for each operation and each output method.
- [ ] Nic accepts the result and names the output method. The UI does not call the model before this. Spec success criterion 2.

### Phase 3: The proposal

#### Task 6: The write routes

**Status:** done, 2026-11-26. `WRITE_ROUTES` holds two anchored patterns with an id from 1 to 2147483647. `0`, a leading zero, and every other form are refused. Save returns `SaveResult`, with a `bad-request` kind for a 400 whose body only `post` with `{ errorBody: true }` reads. `ApiResult` has no `body`. Issues come from `errors`, then from the JSON in `title`, then one fixed issue. `docs/coding-standards.md` records the exception for Core's save messages: plain text in the UI, never in a log. The review found no way past the guard.

**Description:** Add `WRITE_ROUTES` to `src/client/allowlist.ts`. `canSend` allows a non-GET call only to `POST /questionsets/scheme/{id}/` and `POST /questionsets/scheme/{id}:publish`, with a whole-number id. Add `src/client/question-sets.ts` with `saveQuestionSet` and `publishQuestionSet`.

**Acceptance criteria:**
- [ ] `canSend` refuses a non-GET call to any other path, to a path with an id that is not a whole number, and every write on live. The auth routes work as before.
- [ ] A 400 from save gives typed issues from Core's object of form name to errors.
- [ ] Tests with a fake `fetch` prove the method, the path, and the body of each call.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/client/allowlist.ts`, `src/client/question-sets.ts`, tests.
**Estimated scope:** Small.

#### Task 7: The scheme-edit act task

**Status:** done, 2026-11-26. The fixed prompt is in `src/worker/prompts/one-change.ts`, and E1 imports it. E1 also builds its messages with `curatedContext`, so it measures what production sends: 48/48 with `response_format` strict on, prompt hash `287e4c85…79b6`. The act body is `{ task: "scheme-edit", request, context }`, checked strictly. The reply is `{ change, model, durationMs, issues }`. A JSON object that fails `parseOneChange` gives a blocking issue. A reply that is not JSON, or a finish other than `stop`, gives 502 `bad-reply`, and Task 8 shows retry advice for it. The body limit is 10 MiB for every task, read as a stream. A prompt estimated above the 1,048,576-token window gives 413 `too_large_for_model` with no model call. The E1 act body is 12,486 bytes. Still open: measure the largest dev set that Nic opens.

**Description:** Add `src/domain/change/context.ts` with `curatedContext(set)`. Add the `scheme-edit` task to `src/worker/routes/act.ts`. The route calls GLM 5.3 through the adapter with the prompt in `src/worker/prompts/one-change.ts`, parses the reply with `parseOneChange`, and returns the change, the model id, and the duration. It does not apply the change. The output method is `response_format` with `strict: true`, from the first E1 run.

**Acceptance criteria:**
- [ ] `curatedContext` holds only the fields in the spec decision table. A test proves that no risk group, modifier, trigger, validator, or rate is in it.
- [ ] The route gives a blocking issue and no change for a reply that does not parse, and a 502 for a model error. It logs no field of the context. Tests use the fake AI binding.
- [ ] `MAX_BODY_BYTES` is 10 MiB for every task, with 413 above it and a comment that gives the reason. A test records the context size of the E1 set.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/change/context.ts`, `src/worker/routes/act.ts`, `src/worker/prompts/one-change.ts`, tests.
**Estimated scope:** Medium.

#### Task 8: The proposal in the UI

**Status:** done, 2026-11-26. `useSchemeEdit` sends the curated context, then applies, checks, and diffs the change in the browser. No before or after value comes from model text. A reply for a base that is no longer open is dropped with "You opened another scheme or version. Send the request again." The lookups load after the open shows, and a scheme edit waits for them. Part 1 of the scheme-edit proposal shows the lookup count or the failed read. Step 2 has `before: null`, because the slice reads no published set. The include choice lives in `useLoop`. A repeated diff path blocks Confirm. Identifiers from the model in problem reasons are capped at 80 characters, with an exception recorded in `docs/coding-standards.md`. Confirm says "Confirm comes in the next task". Open, for Task 9: stop the lookup wait when the open base changes, so the composer cannot stay busy.

**Description:** Add `useSchemeEdit`. When a Saved set is open, the composer sends the request with the curated context. The browser applies the change, runs the checks, diffs, and builds a proposal with step 1 and step 2, as the spec "Contracts" says. Add `StepDiff` to part 3. Add the two operations to `Operation`, and the three new checks to `validateProposal`. Confirm stays blocked with the reason "Confirm comes in the next task".

**Acceptance criteria:**
- [ ] With the Published version open, the composer says "Open the Saved version to make a change." With the risk groups not read, step 1 has a blocking issue.
- [ ] A `duplicate` change gives a proposal with no steps, and part 2 names the question. A failed fail check blocks Confirm with the check named.
- [ ] A test proves that the `/api/act` body holds no risk group, modifier, trigger, validator, or rate, and that the set is not in browser storage.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual, after the E1 checkpoint: Nic asks for each of the five operations on a dev scheme and checks the before and after values. Spec success criteria 3 and 6.

**Dependencies:** Tasks 1, 4, and 7.
**Files likely touched:** `src/ui/useSchemeEdit.ts`, `src/ui/StepDiff.tsx`, `src/ui/LoopWorkspace.tsx`, `src/domain/proposal.ts`, `src/domain/validate-proposal.ts`, tests.
**Estimated scope:** Medium to large. If it grows past 5 files, split `validateProposal` into its own task.

### Checkpoint: The proposal

- [ ] Spec success criteria 1, 3, 6, and 9 pass.
- [ ] Nic reviews proposals for all five operations on dev before any write.

### Phase 4: Apply

#### Task 9: Confirm and save

**Status:** done, 2026-11-26. After Confirm, the calls are GET saved, then POST save, and nothing else. `useConfirm` runs the included steps in order, once for each proposal, and only one run goes at a time in the workspace. The stale check compares the raw re-read JSON with the raw base JSON. A set that holds a field Assist does not know blocks the save (`findUnknownFields`), so no save drops a field that a newer Core adds. The client never resends a write after a 401 and a refresh: it returns `unauthorized-after-send`. Writes time out after 120 s. Each unclear result (timeout, network, 5xx, 401 after the send, a throw) shows "outcome unknown" with "Load again", and retires the base, so no other proposal from that load can save until a new open. Known limits for the Task 11 docs: a save that times out can still land at Core, and a load within that time can read the old set; a C# decimal with more than about 15 significant digits loses precision through `JSON.parse`; a remount during a run hides its result.

**Description:** Add `useConfirm`, the step runner. Enable Confirm. Step 1 reads the Saved set again and compares it with the base. On a difference it stops and offers "Load again". Else it saves, compares the reply with `compareReadBack`, and fills part 4. After a pass, the returned set becomes the base. Step 2 stays "not run" with the reason "Publish comes in the next task".

**Acceptance criteria:**
- [ ] A changed saved set at Confirm stops the save. A test proves that no POST is sent.
- [ ] A 400 shows Core's errors as "failed". Another error shows "outcome unknown" and "Load again". No path retries a write.
- [ ] A read-back mismatch marks step 1 "failed" with each row. A live session cannot reach Confirm.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: Nic saves one change on dev with step 2 left out, and sees the save stop when a second session saves first. Spec success criteria 4 and 7.

**Dependencies:** Tasks 5, 6, and 8.
**Files likely touched:** `src/ui/useConfirm.ts`, `src/ui/useSchemeEdit.ts`, `src/ui/Proposal.tsx`, tests.
**Estimated scope:** Medium.

#### Task 24: The proposal view to the design

**Status:** done, 2026-11-26. Nic tested Task 8 on dev and asked for a plain default view that matches the design, with the technical detail behind Debug. With Debug off, part 3 shows summary tiles and one card for each business change, titled by its subject, with the B02 Before | After grid of record values in plain labels. When two record values read the same in plain words, the row shows the record values and a note. Part 2 shows "drafted the change in N s" and no model reply. Part 1 and every source card in every loop hide API paths and field names. Check findings drop the page id unless two pages share a title or a title is empty. Save and Publish are "steps", and business changes are "changes". With Debug on, everything shows as before. Nic's decisions on 2026-11-26: Debug opens for `Administrators` and `AdmSuperUsers`; the grid now; Publish moves into the Confirm box in Task 10. Known: the Debug choice stays in browser storage, so on a shared browser it stays on for the next user.

#### Task 22: Add a page

**Status:** done, 2026-11-26. `add-page` takes `questionPageId`, `pageTitle`, `stubTitle`, the three quote-type flags, and `after`. `checkOneChange` refuses an id that exists, an id with white space, `PageCalculation` and `PageUnderwriting`, a missing `after` page, and a place at or after a post-quote page. A new page with no questions saves, reads back, and publishes in Core, and the read-back needs no allowance. The curated context marks each page `postQuote`. E1 scored 52/52 with prompt hash `2e93b263…9bdc`. For later: add a post-quote page and an "at the end" case to E1, and decide whether a request for a post-quote page gets a blocking issue.

**Description:** Nic's request of 2026-11-26. Add the operation `add-page` to the one-change shape, the strict schema, `checkOneChange`, `applyChange`, `diffSets`, and `compareReadBack`. Read Core first for the page fields that a save needs and for Core's page defaults (`QuestionPage.cs`, and the serializer save and read of a page), with file and line. Extend E1 with cases for it, and run E1 again.

**Acceptance criteria:**
- [ ] `checkOneChange` refuses an id that exists or has whitespace, the calculation page id, a position after a post-quote page, and an `after` page that does not exist.
- [ ] `applyChange` writes the page in Core's read form, so the read-back matches. Part 3 shows the new page with its fields.
- [ ] E1 has cases for the operation, and a run scores at the gate.

**Dependencies:** Task 9.
**Estimated scope:** Small to medium.

#### Task 23: Changes in order

**Status:** done, 2026-11-26. The act reply is `{ changes: OneChange[], model, durationMs, issues }`. `parseChanges` reads each item strictly. Assist shows proposal 1. After its save passes the read-back, Assist builds the next proposal from the saved set with no model call, and the person types nothing more. A change with no steps (for example a duplicate) leads at once to the next change on the same set. If a save does not pass, the person leaves it out, opens another scheme or version, or a later change no longer applies, Assist drops the later changes and says why in the conversation. The order note in part 2 comes from that decision. Every Task 9 rule holds for each later proposal. Nic's decision on 2026-11-26: a new question is not required unless the request says that it must be answered (prompt rule 8). E1 scored 55/55 with prompt hash `6d332460…8f1f`.

**Description:** Nic's request of 2026-11-26. One request can give an ordered list of changes, for example a new page and then a question on it. The schema returns a list. Assist shows a proposal for the first change. After its save passes the read-back, Assist applies the next change to the saved set, runs the checks, and shows its proposal. The person types nothing more.

**Acceptance criteria:**
- [ ] The act reply holds an ordered list of changes. `parseOneChange` reads each one strictly. The prompt tells the model to give more than one change only when the request asks for more than one.
- [ ] Each proposal holds one change and needs its own Confirm. A later proposal is built only after the earlier save passes its read-back, from the saved set. A later change can name a page or question that an earlier change adds.
- [ ] If an earlier step fails, or a later change no longer applies, the later proposal says why and has no steps.
- [ ] E1 has cases with two changes, for example a page and a question on it, and a scorer for a list. A run scores at the gate.

**Dependencies:** Tasks 9 and 22.
**Estimated scope:** Medium.

#### Task 10: Publish

**Status:** done, 2026-11-26. Publish sits in the Confirm box as "Step 2 of 2: publish", as design A02 shows, with an include control. One Confirm runs GET saved, POST save, POST publish, GET published, and nothing else. The published read is compared with the set that the save returned. The publish allowance accepts only the `questionSetId` that the publish response gives. Every error after the send gives "outcome unknown", says that SchemeServe may have published part of the set, and offers to read the Published set. No retry, and the base is not retired, because a later publish republishes the whole file. After a publish whose read-back matches, the published read becomes the base, because Core's saved read then returns the published row (`QSD:213-217`). In a request with several changes, the next proposal waits for the whole run, and the later changes drop when an included publish does not end "done". This task also fixed a Task 9 bug: after any publish, the loaded set carries `questionSetId` and Core's save response leaves it out, so a correct save showed "failed". The save read-back now allows that, and the test doubles drop the id as Core does. Known limits for the Task 11 docs: Core's saved read compares a local time with a UTC time (`QSD:213`), which may give a false "failed" for an hour after a publish in summer time, depending on the host's time zone; an `AdmSuperUsers` user from another master account may get a false "failed" on the publish read-back; GET reads have no timeout.

**Description:** Add step 2 to the runner. Part 3 shows the include control on step 2, and the risk group names before and after. When step 2 is included and step 1 is "done", the runner publishes, reads the Published set, and compares it with the returned set of step 1.

**Acceptance criteria:**
- [ ] Step 2 left out is "not run" and sends no publish call. Step 2 after a failed step 1 is "not run".
- [ ] A publish error says that Publish may be partial, and offers to read the Published set. No retry.
- [ ] A test runs the whole loop with a fake `fetch` and the fake model: request, proposal, Confirm, save, read-back, Publish, read-back.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: Nic saves and publishes one change on dev. The published set equals the saved set. Spec success criterion 5.

**Dependencies:** Task 9.
**Files likely touched:** `src/ui/useConfirm.ts`, `src/ui/Proposal.tsx`, `src/ui/StepDiff.tsx`, tests.
**Estimated scope:** Small to medium.

### Checkpoint: Apply

- [ ] Spec success criteria 1 to 9 pass.
- [ ] Nic has saved and published on dev.

### Phase 5: Docs

#### Task 11: Docs

**Status:** done, 2026-11-26. `docs/core-contract-questions.md` has the save half of questions 6 and 7 and the read half of question 6, each citation checked in Core at `247c7db`. It corrects an earlier line that put the modifier failure after the write. Its status line now lists questions 45 and 46. `docs/model-results.md` already had every E1 run and the choice. One stale sentence changed. The spec has two new sections: "Read-back allowances", a table of each allowance in `compareReadBack` with its Core source, and "Known limits", with the limits from the status lines of Tasks 9, 10, 15, 16, 18, 21, and 24. The spec text for the loop, the contracts, the operations, the new checks, the module structure, and success criterion 9 now matches the build. The two lists of allowances agree. One citation in a code comment is off by one: `read-back.ts` cites `QSD:129` for the read after the save, and the line is `:130`. The code was not changed. No new doc, so `docs/index.md` and the brief's slice table did not change.

**Description:** Record what slice 2 established.

**Acceptance criteria:**
- [ ] `docs/core-contract-questions.md` has the save half of questions 6 and 7, with file and line, from the spec's "Facts from Core" and Task 1.
- [ ] `docs/model-results.md` has the E1 run of Task 3 and the chosen output method.
- [ ] Each read-back difference that the dev saves found is in the spec and in `compareReadBack`.

**Verification:** `/harness-audit` reports no tier-1 drift.
**Dependencies:** Tasks 1 to 10.
**Files likely touched:** `docs/core-contract-questions.md`, `docs/model-results.md`, `docs/specs/done/slice-2-scheme-edit.md`.
**Estimated scope:** Small. Docs only.

### Phase 6: Review the Mono question set editor

#### Task 14: Review the Mono question set editor

**Status:** done, 2026-11-26. The report is [Question Set Editor Review](../../question-set-editor-review.md). Nic's decisions on it are Tasks 15 to 21, and the spec section "Additions from the Mono editor review".

**Description:** The Mono repo has a new question set editor, `apps/questionseteditor` in `../SchemeServe.Frontend.Mono`. Assist does not need or want all of its features. But some of its features may be worth borrowing, in particular the question search and the way it edits the insurer of the main risk group, which the experiment struggled with. Read the editor, read only, and write a short report of what Assist should borrow, as design, not code.

Start points:
- `apps/questionseteditor/src/App/index.tsx` for the question search ("Search for a question..." in the page header).
- `apps/questionseteditor/src/components/RiskGroupEditor/RiskGroups/EditRiskGroupModal/`, with `GeneralTab`, for the risk group and its insurer.
- The page list with "Edit pages" and "Edit risk groups", the question rows with form name and control type, the version choice with "Compare", and the "Get quote" action.

**Acceptance criteria:**
- [ ] A report in `docs/` lists each editor feature that the review looked at, what it does, and a recommendation for Assist: borrow, adapt, or leave out, with the reason.
- [ ] For the question search, the report says how it matches (text, form name, or both), and whether Assist's question-set tree or its proposals should use the same rule.
- [ ] For the main risk group insurer, the report says which fields and API calls the editor uses, with file and line in the Mono repo and the matching Core contract in `../SchemeServe.Core`. It says what Assist would need to support it, for example a new operation or a risk-group change in a later slice.
- [ ] No file in the Mono repo changes. No code is copied. The report describes designs in Assist's own words.

**Verification:** Nic reads the report and decides what goes into a later slice.
**Dependencies:** None. It can run at any time, and it does not block Tasks 7 to 11.
**Files likely touched:** a new report in `docs/`, `docs/index.md`.
**Estimated scope:** Small. Read and write only.

### Phase 7: Additions from the Mono editor review

Spec: [Additions from the Mono editor review](slice-2-scheme-edit.md#additions-from-the-mono-editor-review). Each task starts from the review's findings, with its Mono and Core citations. Carry over the design, not the code.

#### Task 15: Set the main risk group insurer

**Status:** done, 2026-11-26. When a Saved set opens, Assist reads every page of `GET /insurers/?schemes={id}` (`readAllPages`, shared with the data lookups). With more than one page, it reads page 1 again at the end. A list that does not join gives "incomplete", and Assist keeps none of it. The operation `risk-group.set-insurer` takes `riskGroup` and `insurerName`. Code resolves the name (trim, any case, whole name) and blocks no match, more than one match, an empty name, and a list that is not complete. Only a proposal whose own change sets an insurer waits for the list. `checkRiskGroupEdit` refuses any change other than `defaultInsurer` of that group. Part 3 shows insurer names: "No insurer" for 0, and the id with a note when it is not on the list. Publish is required: its control is disabled, and the text says that Publish publishes the whole saved set. After Publish, Assist reads `GET /riskgroups/scheme/{id}` and compares the first record with the same name, as Publish does (`QSD:471-485`). A failed read gives "outcome unknown". The diff now gives one entry for each risk group field, matched by name and occurrence. The context sends risk group and insurer names, never an id. E1 scored 59/59 with prompt hash `236cac2e…ea1d`. Known limits for the Task 11 docs: the prompt hash does not cover the fixed words of the user message; a change with no save followed at once by an insurer change can find the insurer list not read yet; Core's insurer list holds only insurers of the user's master account that are not deleted (`InsurersDb.cs:56-57`), and the lower-case `schemes=` key and the field casing are not checked on a real call.

**Description:** Add the operation `risk-group.set-insurer` to the one-change shape, apply, diff, and read-back. Load every page of the scheme's insurers (`GET /insurers/?schemes={id}`, with paging, unlike the Mono editor). Code resolves an insurer name to an id. Extend E1 with cases for it, and run E1 again.

**Acceptance criteria:**
- [ ] `checkOneChange` refuses a missing risk group, an insurer id that is not on the scheme, a rename of `Main`, and a set whose modifiers have insurer values.
- [ ] Part 3 shows the insurer names before and after. Step 2, Publish, cannot be left out for this change.
- [ ] The read-back compares `defaultInsurer` in the saved set. After Publish, Assist reads `GET /riskgroups/scheme/{id}` and compares the record.
- [ ] E1 has cases for the operation, and a run scores at the gate.

**Dependencies:** Tasks 9 and 10.
**Estimated scope:** Medium to large. Split the insurer list and the operation if it grows past 8 files.

#### Task 16: Question search in the tree

**Status:** done, 2026-11-26. The tree has a search box. It matches part of a form name, the question text, the Core control type or the type label that the tree shows, a `<question>_<column>` name, and a page title, in any case. A page with a match opens and shows only the matching questions. A matching page title shows the whole page. The count is the rows that show. The index is built on the first search and cached for each set object. Typing sends no request and does not render the proposal again. A visually hidden live region reads the count 400 ms after typing stops. Options, help text, and triggers are not searched. Known limit for the Task 11 docs: a first letter that matches the whole set renders every row. The largest dev set has not been measured, so a cap on the rows shown may be necessary.

**Description:** Add a search to the question-set tree. It matches form name, question text, control type, `<question>_<column>` names, and page titles, case-insensitive and partial.

**Acceptance criteria:**
- [ ] The search opens each matching page and shows only the matching questions. A matching page title shows the whole page.
- [ ] Typing does not rebuild the proposal. A test with a large synthetic set proves that the search stays fast.

**Dependencies:** None.
**Estimated scope:** Small to medium.

#### Task 17: Question row details

**Status:** done, 2026-11-26. Each question and column row shows icons for Required, Has validators, Has triggers, and Used in another rule. Each icon has a tooltip and one spoken label. The facts come from the set and the name index, built once for each set object (`domain/question-set/row-facts.ts`). A trigger target matches exactly (`SER:297-308`). A validator rule matches the names of its own page first, exactly (`SER:357`). "Used in another rule" counts question triggers, page triggers, and validators of other rows. It leaves out the rules of a Mono hidden trigger (`HIDDEN_TRIGGER_VALUE`), which tests its own row. A column row shows and copies `<question>_<column>`. The copy result goes to a polite live region. A failed copy says so and tells the person to select and copy the name. Bare column names in trigger targets and trigger rules, and `_RowCount` names, mark no row.

**Description:** Each tree row shows icons for required, has triggers, is used in a trigger, and has validators, and a button that copies the form name. A column row copies its full `<question>_<column>` name.

**Acceptance criteria:**
- [ ] Each icon has a text label for screen readers. The facts come from the set and the name index.
- [ ] The copy button copies the exact form name, and says so.

**Dependencies:** None.
**Estimated scope:** Small.

#### Task 18: Compare two versions

**Status:** done, 2026-11-26. A "Compare versions" button in the subject bar opens the compare view. It is off while a run is in progress. The person picks From and To: Saved, Published, or an older published version from `GET questionsets/scheme/{id}` (`QuestionSetsController.cs:93-108`), read with `GET questionsets/{id}` (`:116-131`). The view shows `diffSets` in plain words, grouped by page, with the B02 cards, and paths only with Debug on. It leaves out the record ids (`questionSetId`, `schemeId`, `masterAccountId`), so equal content says "The two versions are the same." Nothing writes, and a test proves that only GET calls go out. The compare never changes the edit base. The obsolete `GET questionsets/scheme/{id}/{fileName}` can save a set (`QSD:345-356`). Assist never calls it, and `canSend` refuses it. So saves that were never published are not offered. Known limits for the Task 11 docs: each question set read replaces IPT and the policy fee with the current scheme rates, and can insert the question name "IPT" (`QSD:273-342`, `QuestionsDb.cs:157-167`), so the compare cannot show a change to them; version times are SchemeServe server time; Core's `GetCurrentId` orders by its filter column (`QuestionSetDb.cs:105-117`), so which row is "Published" is not defined when rows differ. A read-only query for Nic can check this.

**Description:** Show a structured diff of two versions of the question set, for example Saved against Published, with `diffSets`. No revert.

**Acceptance criteria:**
- [ ] The person picks the two versions. The diff shows each changed page, question, field, and option in plain words.
- [ ] Nothing writes. A test proves that only GET calls go out.

**Dependencies:** None.
**Estimated scope:** Medium.

#### Task 19: Read the edit lock and block

**Status:** replaced, 2026-11-26. Core has no read-only route for the lock. The only route that gives the lock state takes or extends it ([Core Contract Questions](../../core-contract-questions.md), question 47). Nic decided to take the lock after Confirm. Task 21 now holds this work.

**Description:** Read the Core contract of the edit lock that the Mono editor uses, with file and line. Before Confirm, read the lock for the scheme. Block Confirm while another person holds it, and name that person if the route gives a name.

**Acceptance criteria:**
- [ ] The read is a GET on a route that the allowlist names. A failed read blocks Confirm. It never passes silently.
- [ ] The lock is read again just before the save, beside the read of the saved set.

**Dependencies:** Task 9.
**Estimated scope:** Small to medium.

#### Task 20: Remove modifier insurer values

**Status:** not reachable, 2026-11-26. Core cannot read a set whose modifiers hold insurer values: the parser calls `Add` on a null dictionary (`TemplateParser.cs:359-368`, `QuestionFromXml.cs:9-19`, `:61`). Every read goes through that parser (`QSD:107`, `:215`, `:221`, `:361`, `:374`). So the base never holds them, and the code-made removal could never run. It was built and reverted (commits `e7550e7` and `256c643`, reverted on the branch `feat/slice-2-remove-insurer-values`). The fail check stays. Its header comment records the finding.

**Description:** When `modifier-insurer-values` fails, offer a code-made proposal that removes the insurer values from each modifier. It shows the before values in part 3. The person confirms it like any change.

**Acceptance criteria:**
- [ ] The proposal method is `code`, not `model`. The before values come from the record.
- [ ] After the change applies, the check passes, and the save can go ahead.

**Dependencies:** Tasks 9 and 10.
**Estimated scope:** Small.

#### Task 21: Take the edit lock

**Status:** done, 2026-11-26. After Confirm, the run is: take the lock (`POST /interfaceaccess/access`), GET saved, POST save, then POST publish and GET published when Publish is included, then release (`POST .../access/{accessId}:release`). This replaces the call lists in the Task 9 and Task 10 status lines. Nothing writes to the lock store before Confirm. 423 stops the run before any write, with "Another user has this scheme open in the SchemeServe question set editor, or had it open recently. Try again later." 403 has its own text and also stops the run: Nic confirmed on 2026-11-26 that every Mono editor user takes this lock, so Administrators have the permission. Any other failure stops the run before any write. After a timeout, a network failure, or a 5xx, the text says that the lock may stay until it ends by itself. 200 with no body means no lock applied, and the run goes on. Each run releases its own lock once, on every path, and the next run waits for that release. Assist releases only an id that decodes to `question-set-editor_{schemeId}_{userId}` of this run. Assist always releases, as Nic decided. Core gives the same reply for a new lock and an extended one, so the release also ends the same user's lock in a Mono tab. If another user opens the scheme in Mono before that tab refreshes, both can edit, because Mono ignores the 423 on refresh (Mono `App/index.tsx:384-391`). Refresh is not used: Core's save and publish do not check the lock. Not checked on a real call: the 202, 423, and empty 200 replies, the JSON casing, and that the session `userId` equals Core's `LoggedInUser.UserId`.

**Change, 2026-11-26:** Task 21 now also does the work of Task 19. After Confirm, Assist takes the lock with `POST /interfaceaccess/access` just before the read of the saved set. On 423 the run stops before any write, and step 1 is "not run" with the reason. The 423 body gives only `ownerId`, so the text says "another user". A lock that the same user holds, for example in a Mono tab, gives 200, so Assist cannot see it. A failed take stops the run before any write. Assist lets the lock go on every path. It is no longer lower priority.

**Description:** Lower priority. Take the edit lock for the length of a save and publish, and let it go after, so that the Mono editor sees Assist. This task can move to a later slice without loss.

**Acceptance criteria:**
- [ ] Assist takes the lock only after Confirm, and lets it go on every path: success, failure, and a stop.
- [ ] The write route is added to the allowlist with its Core citation.

**Dependencies:** Tasks 9 and 10.
**Estimated scope:** Small to medium.

### Phase 8: Add an insurer to the scheme

Nic tested slice 2 on labs on 2026-11-26. He signed off every part except the insurers. A request to set the insurer of `Main` to an insurer that is not on the scheme gets a block, as Task 15 intends. A request that names no insurer gets "The model did not give a change that Assist can read". The person must be able to add the insurer to the scheme first.

#### Task 25: Add an insurer to the scheme

**Status:** part A done, 2026-11-26. Part B is blocked by Core request [R12](../../core-issues/r12-scheme-patch-not-implemented.md). On dev on 2026-11-26, the PATCH on scheme 72154 gave 500 `NotImplementedException`: every `PATCH /schemes/{id}` calls `SchemeSettingsService.Update`, which only throws (`SchemesService.cs:107`, `SchemeSettingsService.cs:53-56`). No other route adds an insurer to an existing scheme. The block now says "SchemeServe's API cannot add an insurer to a scheme yet. Add the insurer in SchemeServe, then ask again." Nic closed slice 2 without part B on 2026-11-26. Part A holds every part of the task except the write:
- The operation `scheme.add-insurer` with `insurerName`. `parseOneChange` reads it strictly, and the schema has a strict variant for it.
- `checkOneChange` blocks these cases: an empty name; no match or more than one match in the account list; an account list or a scheme list that is not complete; an insurer on the scheme already; and another scheme insurer with the same name. The block for no match says that Assist cannot create an insurer.
- When a Saved set opens, Assist reads every page of `GET /insurers/` with no `schemes=` key, with GET only. A list that does not join gives "incomplete", and Assist keeps none of it. Only an add waits for this list.
- The curated context sends the account insurer names after the scheme insurer names, and never an id.
- Part 3 shows one step, "Add an insurer to the scheme". Before is the scheme's insurer names, and after is the same names with the added name. Both come from the Core lists. On live, the proposal has no steps.
- Prompt rules 23 to 26. A request to clear an insurer now gives the new op `risk-group.clear-insurer`, which code always blocks. The reason is in the spec, "Clear and empty insurer names". A request that names no insurer gives an empty `insurerName`. Both `risk-group.set-insurer` and `scheme.add-insurer` then block with "The request names no insurer. Name one insurer." An add followed by a set comes as two changes in order.
- `addInsurerPatch` in `src/client/schemes.ts` gives the PATCH body with one `add` operation and nothing else. A test proves it. Nothing calls it yet.
- E1 has 64 cases: 2 adds, an add followed by a set, and a set and an add that name no insurer. The new prompt hash is `6cc499ea…dc52`. E1 has not run with it.

Confirm stays blocked by `ADD_INSURER_NOT_AVAILABLE` in `src/ui/scheme-edit-proposal.ts` until Nic answers open question 1. So an add followed by a set drops the set, and the conversation says why. Nic decided on 2026-11-26 that the E1 run waits until 10 new cases are ready.

Left for part B:
1. Remove `ADD_INSURER_AVAILABLE` and `ADD_INSURER_NOT_AVAILABLE`.
2. Add the step function: GET the scheme, PATCH with `addInsurerPatch`, GET the scheme again, and read the scheme's insurers again. Then let Confirm run it.
3. Add the read-back: it passes only when the scheme read after the PATCH holds the new id and every id that it held before. A failed read gives "outcome unknown".
4. Make the set that follows an add use the insurer list that Assist read again after the add.
5. Check whether the scheme PATCH needs an entry in `WRITE_ROUTES`, with its Core citation.
6. Show the other scheme fields before and after the PATCH in Debug.
7. Run E1 with the new prompt hash.

**Description:** Add the operation `scheme.add-insurer`. It takes `insurerName`. Code resolves the name against every insurer of the account (`GET /insurers/` with no `schemes=` key, all pages). The model never gives an id. After Confirm, the calls are, in this order: GET the scheme, PATCH `/schemes/{id}` with one JSON Patch `add` operation on `/insurers/-` whose value is the insurer id, GET the scheme again, and read the scheme's insurers again. Core has no other route that adds a scheme insurer (`SchemesService.cs:109-125`, `SchemeInsurersData.cs:28-36`). Administrators have U on `/schemes/{id}` (`Administrators.json:1280-1281`). The change needs no question set save, no edit lock, and no Publish. One request can give the add and then `risk-group.set-insurer` as two changes in order (Task 23). Each change is its own proposal with its own Confirm. The second proposal resolves the name against the insurer list that Assist read again after the add. Also add a prompt rule for a request that names no insurer: the model gives the operation with `insurerName: ""`, and a check blocks it with the reason "The request names no insurer. Name one insurer."

**Acceptance criteria:**
- [ ] `parseOneChange` reads `scheme.add-insurer` strictly. `checkOneChange` blocks an empty name, a name with no match or more than one match in the account list, an account list that is not complete, and an insurer that is already on the scheme. The block for no match says that Assist cannot create an insurer.
- [ ] Part 3 shows the scheme's insurer names before and after. Both lists come from Core reads, never from model text.
- [ ] The PATCH body holds the one `add` operation and nothing else. A test proves it.
- [ ] The read-back passes only when the scheme read after the PATCH holds the new id and every id that it held before. Any other result is "failed" with the ids. A failed read gives "outcome unknown".
- [ ] With an empty insurer name, `risk-group.set-insurer` and `scheme.add-insurer` each block with the reason above, not with the unreadable reply.
- [ ] E1 has cases for the add, for an add followed by a set, and for a request that names no insurer. A run scores at the gate.
- [ ] On live, the proposal has no steps, as for every slice 2 change.

**Verification:** `pnpm test`, `pnpm build`. Manual: on labs, Nic asks "Add Niccox to this scheme and make it the insurer of the Main risk group" on scheme 16293, and confirms the two proposals.
**Dependencies:** Tasks 15 and 23.
**Files likely touched:** `src/domain/` operation, check, and apply files, `src/client/schemes.ts`, `src/client/insurers.ts`, `src/worker/prompts/one-change.ts`, the E1 cases, `src/ui/useSchemeEdit.ts`, tests.
**Estimated scope:** Medium. Split the account insurer list and the prompt rule into their own task if it grows past 8 files.

### Checkpoint: Complete

Nic signed off slice 2 on labs on 2026-11-26, except the insurers. Nic closed the slice on 2026-11-26 with Task 25 part B blocked by R12. The open items move with R12: Task 25 part B, the E1 run with the Task 25 prompt hash (when 10 new cases are ready), and a manual check of `risk-group.set-insurer` on a labs scheme with an insurer that is on the scheme already.

- [x] All tests pass and the build is clean.
- [x] Spec success criteria 1 to 10 are met, except the insurer change. Nic signed off on labs on 2026-11-26.
- [x] Task 14 report is written, and Nic has decided what to borrow. Phase 7 holds his choices.
- [x] Tasks 15 to 20 are done. Task 21 is done or moved to a later slice.
- [x] Tasks 22 and 23 are done.
- [ ] Task 25 is done, and Nic adds an insurer and sets it on `Main` on labs. Part A is done. Part B is blocked by R12.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The first dev save finds a read-back difference that the spec does not list. | Medium | Task 9's manual check finds it early. The step shows "failed" with the row, never a pass. Add the case with its source in Task 11. |
| E1 shows a low valid rate for a new operation. | High | The E1 checkpoint gates Task 8's manual check. Nic can drop an operation from the prompt before the UI calls the model. |
| Task 8 grows past 5 files. | Medium | Split `validateProposal` and the `Operation` change into their own task. |
| A partial publish on dev. | Medium | Nic tests Publish on a dev scheme that he can repair. Step 2 says that Publish may be partial. |
| The scheme PATCH casts each insurer value with `(int)op.value` (`SchemesService.cs:113-122`). If Core reads the JSON number as a `long`, the cast throws, and the PATCH gives 500. | High | Not reached: the PATCH fails earlier, at `SchemesService.cs:107`. R12 asks Core to check the cast too. |
| The scheme PATCH also writes the whole scheme and its settings again (`SchemesService.cs:105-107`). | Medium | The body holds one `add` operation only. The read-back compares the insurer ids. Task 25 records the other fields of the scheme read before and after in Debug. |

## Open questions

1. Does `PATCH /schemes/{id}` with `[{ "op": "add", "path": "/insurers/-", "value": <id> }]` add the insurer, or does the cast in `SchemesService.cs:113-122` give 500? Nic decided on 2026-11-26 to run it on dev, scheme 72154. The Postman collection `inputs/assist-slice-2-add-insurer.postman_collection.json` holds the reads before and after, the PATCH, and an undo. Nic saves each response in `inputs/`. **Answered on 2026-11-26:** neither. The PATCH gives 500 `NotImplementedException` from `SchemeSettingsService.cs:55` before the insurer code runs. See [R12](../../core-issues/r12-scheme-patch-not-implemented.md).
2. `AdmSuperUsers.json` has no `/schemes` entry. Can an `AdmSuperUsers` user PATCH a scheme? The same question is open for the insurer read.
