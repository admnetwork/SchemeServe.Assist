---
cardLabel: S5
type: Guide
title: "Plan: Slice 5, ingestion and quotes"
description: Ordered tasks with acceptance criteria and checkpoints for slice 5. The validation check and a manual answer form first, then the evidence contract, E3, and the facts review, then new business, the attach, adjustment, renewal, PDF and DOCX, and the docs.
tags: [plan, slice-5]
timestamp: 2026-11-27T00:00:00Z
---

# Plan: Slice 5, ingestion and quotes

Status: approved by Nic, 2026-11-27.
Spec: [Slice 5, ingestion and quotes](slice-5-ingestion-and-quotes.md). The plan of record is this file. `/build` reads it directly.
Design: the S artboards, with [the ingestion handoff](../../../design/README.md#the-ingestion-handoff) and [the differences](../../../design/README.md#where-the-build-differs-from-the-artboards).

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 5 builds in seven phases:

1. **The check and a manual form.** The validation check works first, with no model. Nic drops a submission as a source, and the check names each required question that has no answer. Nic answers each one with its own control until the check is `Valid`. This is the first thing Nic can use, and every later phase builds on it.
2. **The mapping and E3.** The evidence contract, the decisions, the synthetic submissions, the model tasks, and E3. Nic runs E3 and picks the Clef threshold.
3. **The facts review.** The review from the artboards, fed by the model after Nic accepts E3.
4. **New business.** The write, the client and agent picks, Confirm, and the read-back.
5. **The attach.** The second step of the proposal.
6. **Adjustment and renewal.**
7. **PDF and DOCX, then the docs.**

**Start condition.** Build on `main`. Slice 4 Tasks 10, 11, 16, and 17 are open. Slice 5 does not depend on them. Two places overlap:

- The email warning in `ConfirmBox`. Slice 4 Task 10 was in flight on 2026-11-27 and builds it. Task 13 reuses it after Task 10 merges.
- `src/ui/LoopWorkspace.tsx`. Both slices add a view kind. The second to merge resolves the conflict.

## Facts found while planning

- **No POST is allowed on live.** `canSend` lets a POST out only through `WRITE_ROUTES` and `canWrite`, and `canWrite` refuses live (`src/client/allowlist.ts:44-76`). The check on live needs a separate list, as the spec says.
- **`quote.ts` has `setStatus` only** (`src/client/quote.ts:20`). The check and the three create routes are new.
- **`data-lookups.ts` lists lookups only** (`src/client/data-lookups.ts:36`). A read of one lookup's rows is new.
- **The parser reads `fileLookup`** on a question and on a column (`src/domain/question-set/parse.ts:199`, `:248`), and the triggers with `testType` (`types.ts:131`).
- **No trigger evaluator exists.** Several checks read triggers, and none evaluates one. Core's evaluator for question triggers is in source: `QuoteApi/BLL/RuleEvaluationService.cs`. `questionsInPlay` follows it, with a test for each test type.
- **The act route caps a message at 20,000 characters** (`src/worker/routes/act.ts:76`). The body cap is 10 MiB (`:69`), and the window estimate is 1,048,576 tokens (`:74`). The submission needs its own field and limit.
- **The Clef adapter exists**, `workersAiDecider` (`src/worker/model.ts:279`). No UI calls it yet.
- **The eval runner takes a set name.** `EVAL_SETS` is `e1`, `e5`, `e6` (`eval/runner.ts:52`), run by `node eval/run-e1.mjs --set <name>`. E3 follows the same pattern.

## Architecture decisions

- **The check comes before the model.** The validation check, `quoteAnswers`, and `questionsInPlay` are pure code and Core calls. They give Nic a working form on dev before any model task. The facts review later feeds the same answer set.
- **One answer set.** A `QuoteDraft` holds the answers by name, with the source of each: default, fact, Clef, or the person. The check, the facts review, the proposal, and the read-back all read it. `quoteAnswers` turns it into the body.
- **The check is a check, not a write.** `CHECK_ROUTES` holds only `:validate-all`. `canCheck` allows it on every environment and refuses a read-only session. The check runs by itself after each change once no decision is open, as the designer's note says.
- **The model gives facts and dispositions. Code gives everything else.** Code checks every quote, name, option, value, and row. Clef proposes an option or a gate answer. The person decides.
- **The UI does not call the model before Nic accepts E3.** Phase 3 builds the review on a fixture mapping first. One task then wires the model.
- **One Confirm surface.** The quote and the attach are steps in a `Proposal`, run by `runSteps`, as in slices 2 and 4.

## Dependency graph

```
T1 check route and quoteAnswers ── T3 manual form on dev ── T4 auto check and stale
T2 questionsInPlay and lookups ───┘                               │
T5 evidence contract ── T6 decisions and Clef data ──┬── T10 facts review on a fixture ── T11 model in the UI
T7 synthetic submissions ── T8 E3 scorer ──┐         │                                         │
                    T9 model tasks and E3 runner ── Nic runs E3 ──────────────────────────────┘
T13 email warning (after slice 4 Task 10) ─┐
T12 create quote and read-back ── T14 new business proposal ── T15 attach
T12 ── T16 adjustment ── T17 renewal
T18 PDF and DOCX
All ── T19 docs
```

T1 and T2 can run in parallel. T5 and T7 can run in parallel with phase 1. T12 can run in parallel with phases 2 and 3. T13 waits for slice 4 Task 10.

## Task list

### Phase 1: The check and a manual form

#### Task 1: The check route and `quoteAnswers`

Status: done. Merged to `main` in `75de54e` on 2026-11-27.

**Description:** Add `src/domain/quote/quote-answers.ts`: `quoteAnswers(defaults, draft)` starts from the `:initialise` defaults, renames `_Row<n>` to `_Row#<n>`, removes rating figures, turns a date token such as `Today` into `yyyy-MM-dd`, and leaves out a placeholder such as `- Select -` or `-select-`. Then it lays the draft over them. It never sends a `_Row<n>` name, and each name goes out once. Add `src/domain/quote/dry-run.ts`: `readDryRun` reads the keyed `questions` and `pages` objects. It keeps only the `#` form of a multi-page cell, and gives `Valid`, or each visible invalid question with Core's message. Add `initialise` and `validateAll` to `src/client/quote.ts`. Add `CHECK_ROUTES` and `canCheck` to `src/client/allowlist.ts`, and let `canSend` use them.

**Acceptance criteria:**
- [x] `quoteAnswers` has a test for each rule, on fixtures that copy the shape of the saved dev `:initialise` response, never its values.
- [x] `readDryRun` gives the 19 errors of the saved request 6 shape, and ignores a `_Row0` cell that passes while its `_Row#0` cell fails.
- [x] The allowlist allows `:validate-all` on dev, labs, beta, and live, and refuses it on a read-only session. Every other POST stays refused on live.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/quote/quote-answers.ts`, `src/domain/quote/dry-run.ts`, `src/client/quote.ts`, `src/client/allowlist.ts`, tests.
**Estimated scope:** Medium.

#### Task 2: `questionsInPlay` and lookup options

Status: done. Merged to `main` in `c63e3a1` on 2026-11-27.

**Description:** Add `src/domain/ingest/in-play.ts`: `questionsInPlay(questionSet, answers, quoteType)`. It applies the page and question flags for the quote type, then the display triggers, as Core's `RuleEvaluationService` does. A trigger inside a multi-page acts on the cells of the same row. It gives each question in play, with its required flag. Add `src/domain/ingest/set-behaviour.ts`: for each question, its options, its default (marked as a token or a placeholder where it is one), its trigger, and its required flag. Add `getDataLookup(id)` to `src/client/data-lookups.ts`, which reads the rows of one lookup. A `FileLookup` question takes its options from the first column.

**Acceptance criteria:**
- [x] Each trigger test type seen on dev has a test: `EQUAL`, `REGEX`, `MULTI_CONTAINS`, and `GREATER_THAN` on a date. Each cites its line in `RuleEvaluationService.cs`. A type that the code cannot evaluate is reported, never guessed.
- [x] On a synthetic copy of the scheme 71616 shape: a start date after the trigger date brings `RolloverYN` into play. A residential property type brings residential occupancy and additional trades into play for its row. A commercial one brings trade and additional trades.
- [x] `getDataLookup` has a test with a fake `fetch` for the path and the `rows[].items[]` shape.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/ingest/in-play.ts`, `src/domain/ingest/set-behaviour.ts`, `src/client/data-lookups.ts`, tests.
**Estimated scope:** Medium.

#### Task 3: The manual form on dev

Status: done. Merged to `main` in `991a571` on 2026-11-27.

**Description:** The first vertical slice. With a scheme open, "Add a submission" opens the drop from artboard `S01`, with its purpose. Phase 1 takes new business only. A `.txt` or `.md` file, or pasted text, becomes a source in Context, with its name and size. The text stays in React state. Assist reads `:initialise` and runs the check with the defaults. Each required question that has no answer shows as a "Required" decision row, with the question's own control: an option list, Yes or No, a date, a number, or text. A `FileLookup` reads its lookup once. Each answer goes into the `QuoteDraft`. "Check now" runs the check again. Confirm does not show in this phase.

**Acceptance criteria:**
- [x] With a fake `fetch`: drop, `:initialise`, check, three required rows, three answers, check again, `Valid`.
- [x] A required question that a trigger brings into play shows after the answer that triggers it.
- [x] The submission, the answers, and the defaults never reach a `Source`, a log line, or browser storage. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: on dev, Nic drops a synthetic submission on scheme 71616, answers the required questions, and gets `Valid`.
**Dependencies:** Tasks 1 and 2.
**Files likely touched:** `src/ui/ingest/SubmissionDrop.tsx`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/DecisionRow.tsx`, `src/domain/ingest/submission.ts`, `src/ui/LoopWorkspace.tsx`, tests.
**Estimated scope:** Large. If it grows past 6 files, split the decision row controls into their own task.

#### Task 4: The check by itself, and stale

Status: done. Merged to `main` in `0d50d30` on 2026-11-27.

**Description:** The check runs by itself after each change once no decision is open, as the canvas note `factsreview` says. While decisions are open, the status shows "Not checked" with "Check now anyway". "Stale" means that an answer changed and the platform did not answer the new check. "Check again" shows only then. A later reply never overwrites the result of a newer check. An invalid question that the check names becomes an "Invalid" decision row, linked to its message. On live the check runs the same way.

**Acceptance criteria:**
- [x] The five states of the validation status each have a test: valid, invalid, not checked, stale, checking.
- [x] Two checks in flight: the reply of the older one is dropped.
- [x] On a live session, the check is sent, and no other POST is.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic changes an answer and sees the check run again.
**Dependencies:** Task 3.
**Files likely touched:** `src/ui/ingest/useDryRun.ts`, `src/ui/ingest/DryRunResult.tsx`, `src/ui/ingest/useIngest.ts`, tests.
**Estimated scope:** Medium.

### Checkpoint: The check and a manual form

- [ ] Nic uses the form on dev to get `Valid` on scheme 71616, for a residential and a commercial property.
- [ ] The check works on live, and sends no other POST.

### Phase 2: The mapping and E3

#### Task 5: The evidence contract

Status: done. Merged to `main` in `aa0bb57` on 2026-11-27.

**Description:** Add `src/domain/ingest/facts.ts`: `Fact`, `Disposition`, `Destination`, and a strict `parseMapping` that never throws. Add `check-mapping.ts`, which runs every check of the spec's evidence contract. Each issue names the fact id and says whether it blocks Confirm. Add `conversions.ts`, which fills the conversion of a split that code can prove: a name into title, first name, and surname, an address into its parts, and an email into the email and its confirmation. `MappingEvidence` in `src/domain/proposal.ts` gains a fact id and a destination.

**Acceptance criteria:**
- [x] Each check has a test that passes and one that fails: a quote not in the text, a conflict, a destination that is not in play, a value not in the options, a split with and without a conversion, a fact with no disposition.
- [x] `parseMapping` refuses an extra field, a missing field, and an unknown state.
- [x] A quote matches with white space folded.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/ingest/facts.ts`, `check-mapping.ts`, `conversions.ts`, `src/domain/proposal.ts`, tests.
**Estimated scope:** Medium.

#### Task 6: Decisions and the Clef data

Status: done. Merged to `main` in `8ed94f1` on 2026-11-27.

**Description:** Add `src/domain/ingest/resolve.ts`. It turns each blocking issue into a decision: misfit, gate, conflict, required with no fact, or invalid. Each decision has a number, the question, the control kind, the options, and Clef's proposal with its score when there is one. Code checks that Clef's option is in the list. A threshold, sample 85% until E3, decides whether the option shows preselected. A gate decision comes from a sum insured for a section whose gate has no answer. The person's answer replaces Clef's, and the decision closes.

**Acceptance criteria:**
- [x] A test for Clef's option above the threshold, below it, and not in the list.
- [x] A test for a gate with Clef's Yes and with Clef's No.
- [x] A closed decision puts its answer into the `QuoteDraft` with its source: Clef accepted, or the person.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 5.
**Files likely touched:** `src/domain/ingest/resolve.ts`, `src/domain/ingest/quote-draft.ts`, tests.
**Estimated scope:** Medium.

#### Task 7: Synthetic submissions

Status: done. Merged to `main` in `adb4503` on 2026-11-27.

**Description:** The agent writes six synthetic submissions in `eval/e3/submissions/`. Each takes the structure and the kinds of fact of a real submission in `inputs/DataIngestionExamples/`, with every identifying feature removed and made up again: names, addresses, references, figures, and wording. Each targets a scheme on dev, with scheme 71616 first. Each holds values that fit no option and implicit gates on purpose. Nic reads each one before it is committed.

**Acceptance criteria:**
- [ ] No name, address, reference, figure, or phrase from a real file. Nic checks each file.
- [x] Each submission has at least two misfits and one implicit gate.
- [ ] At least two submissions have a residential property and two have a commercial one.

**Verification:** Nic reads the six files.
**Dependencies:** None.
**Files likely touched:** `eval/e3/submissions/*.md`, `eval/e3/README.md`.
**Estimated scope:** Medium.

#### Task 8: E3 cases and scorer

Status: done. Merged to `main` in `180e773` on 2026-11-27.

**Description:** Add `eval/e3/cases.json`: for each submission, the expected facts with their destination and value, the expected clarifications, and the expected Clef choice of each misfit and gate. The agent drafts. Nic corrects. Add `eval/e3/score.ts`. It scores the destination and the value, not the quote span (`model-analysis.md:121`). It scores each expected clarification: a misfit must be `needs clarification`, not a mapped option. A separate score measures Clef at each threshold, as E6 did for the status.

**Acceptance criteria:**
- [x] The scorer gives 100% on the expected answers.
- [x] A test scores one wrong destination, one guessed misfit, and one wrong Clef choice.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 5 and 7.
**Files likely touched:** `eval/e3/cases.json`, `eval/e3/score.ts`, tests.
**Estimated scope:** Medium.

#### Task 9: The model tasks and the E3 runner

Status: done. Merged to `main` in `460405c` on 2026-11-27.

**Description:** Add the `map-submission` task to `src/worker/routes/act.ts`, with its prompt in `src/worker/prompts/map-submission.ts`. GLM 5.3 with `response_format` and `strict: true` gives the facts and dispositions. The body has a `submission` field with its own limit, under the window. The curated context comes from `set-behaviour.ts`: each question in play with its options, default, trigger, and required flag. Add `units.ts`: when the context does not fit, code slices the set by pages, and each unit gets the whole submission. Add the `choose-option` task for Clef: one fact value and one option list, or one gate. Extend the runner so that `pnpm eval:e3` runs both and writes the scores. Add E3 to `EVAL_SETS`.

**Acceptance criteria:**
- [ ] With the fake AI binding: a valid reply, a reply that does not parse, a model error, and a sliced job whose coverage lists every page once.
- [ ] A test proves that the body holds no id from the model and that the Worker logs no field.
- [ ] `pnpm eval:e3` runs offline against the fake binding in a test.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 6 and 8.
**Files likely touched:** `src/worker/routes/act.ts`, `src/worker/prompts/map-submission.ts`, `src/domain/ingest/units.ts`, `eval/runner.ts`, tests.
**Estimated scope:** Large. If it grows past 6 files, split the Clef task into its own task.

#### Task 9b: Smaller mapping units

Status: done. Merged to `main` in `f3ec727` on 2026-11-27.

**Description:** Nic decided this on 2026-11-27, after each call of the first real E3 run timed out. See "Small mapping units", "Extract once", and "Never-show questions and pages" in the spec. Code slices the context into units of whole pages with at most 40 questions. Up to 4 units run at one time. A list of more than 255 options goes to the model as a long list, and code matches the value. One extract-facts call gives the facts and code gives their ids. Each unit gives dispositions for those ids only, and `joinUnits` merges them. Code leaves out each question and page that can never show. E3 scores the units that are done and counts the items on the pages of a failed unit as not covered.

**Acceptance criteria:**
- [x] Units of at most 40 questions, of whole pages, with every page once. A larger page is a unit of its own.
- [x] Units run in parallel up to the bound, in `runUnits` and in the E3 runner.
- [x] A long list sends no options to the model. Code matches its value, and no match gives a misfit with no Clef call.
- [x] The extract-facts task, and units that take the given fact ids, with each drop reported.
- [x] The join rules, with review O1 and O2.
- [x] Never-show questions and pages leave the context, and the coverage lists such a page as never shown.
- [x] E3 partial scoring (review R2).

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs E3 again with the default question set.
**Dependencies:** Task 9.
**Files likely touched:** `src/domain/ingest/units.ts`, `extraction.ts`, `long-lists.ts`, `never-show.ts`, `src/worker/routes/act.ts`, `src/worker/prompts/`, `eval/runner.ts`, `eval/e3/score.ts`, tests.
**Estimated scope:** Large.

#### Task 9d: The mapping tasks at the effort high

Status: done. Merged to `main` in `e0a40cd` on 2026-11-27.

**Description:** Nic decided this on 2026-11-27, after the E3 runs at the effort `high` and `low`. See "Mapping effort" in the spec. The act route sends `effort: "high"` on the `extract-facts` and `map-submission` tasks only. Every other task sends no effort. A body still cannot set the effort.

**Acceptance criteria:**
- [x] The act route sends `reasoning_effort` `high` on `extract-facts` and `map-submission`, from a named constant.
- [x] The echo, scheme edit, rules request, case request, case status, and choose-option tasks send no effort.
- [x] A body with `effort` or `reasoning_effort` gives 400, and no model call.
- [x] The E3 runner keeps no default effort. Its README says to run with `--effort high` to match the act route.
- [x] `CLAUDE.md`, model analysis GLM 5.3 rule 1, and `docs/model-results.md` record the exception and the evidence.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 9b.
**Files likely touched:** `src/worker/routes/act.ts`, `src/worker/model.ts`, the act route tests, `eval/e3/README.md`, `CLAUDE.md`, `docs/`.
**Estimated scope:** Small.

### Checkpoint: E3

- [ ] Nic runs `pnpm eval:e3` with `wrangler dev --remote`.
- [ ] `docs/model-results.md` records the GLM 5.3 run and the Clef scores at each threshold.
- [ ] Nic accepts the result and picks the Clef threshold. The UI does not call the model before this. Spec success criterion 3.

### Phase 3: The facts review

#### Task 10: The facts review on a fixture

Status: done. Merged to `main` in `cf3f89c` on 2026-11-27.

**Description:** Build the review from artboards `S03` and `S04`, on a fixture mapping, with no model call. In part 2 Action: the summary line with counts as links, the decisions numbered D1 to Dn, the mapped facts folded by page, then not relevant and replaced. Clef's choice has a dashed outline, "Clef", and its score. The person's choice has a solid outline and a tick. "Accept the N choices Clef made" accepts each one, and each row stays visible. Selecting a fact marks its quote in the submission in Context. Up and Down move between decisions, and Enter accepts. Follow the differences in `design/README.md`: option labels, row names, tokens and placeholders marked, and no invented message.

**Acceptance criteria:**
- [x] Each decision row state of `S04` has a test.
- [x] An open decision blocks the check from running by itself, and the summary counts stay correct after each answer.
- [x] Selecting a fact marks its quote. Each row carries its own quote, so the review reads without Context.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic works through the fixture review on dev.
**Dependencies:** Tasks 4 and 6.
**Files likely touched:** `src/ui/ingest/FactsReview.tsx`, `src/ui/ingest/DecisionRow.tsx`, `src/ui/ingest/FactRow.tsx`, `src/ui/ingest/SubmissionSource.tsx`, `src/ui/ingest/ingest.css`, tests.
**Estimated scope:** Large.

#### Task 11: The model in the UI

Status: done. Merged to `main` in `34dee460` (`feat/slice-5-model-ui`).

**Description:** After the E3 checkpoint. The submission goes to `/api/act` with the curated context. The review opens only when every unit is done. A failed unit shows as not covered, and its pages show as not mapped. Clef runs for each misfit and gate, with the threshold that Nic picked. The method badge shows the model ids and the durations.

**Acceptance criteria:**
- [ ] With a fake model: a full review, a unit that fails, and a reply that does not parse.
- [ ] A typed "yes" never confirms.
- [ ] The Worker receives the submission and the context for one request. Nothing goes to browser storage. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic maps a synthetic submission on dev and gets `Valid`. Spec success criterion 2.
**Dependencies:** Task 10 and the E3 checkpoint.
**Files likely touched:** `src/ui/ingest/useIngest.ts`, `src/ui/ingest/useMapping.ts`, `src/ui/LoopWorkspace.tsx`, tests.
**Estimated scope:** Medium.

### Checkpoint: Phase 1 of the spec

- [ ] Spec success criteria 2 and 3 pass on dev.
- [ ] On live, the facts review and the check work, and the client sends no other POST. Spec success criterion 9.

### Phase 4: New business

#### Task 12: The quote write and the read-back

Status: done. Merged to `main` in `1523119` on 2026-11-27.

**Description:** Add `createQuote` to `src/client/quote.ts`, and `POST /quote/` to `WRITE_ROUTES`. The body holds `schemeId`, the answers from `quoteAnswers`, and `clientId` and `agentId` only when picked. Add `src/domain/quote/quote-read-back.ts`. `compareQuote` gives failed on a non-2xx reply, or a 200 with `validationErrors` or no record. It gives held when the record is referred or `Declined`, and done otherwise. Then it compares each sent answer with the stored answer, matching names without regard to case. A date token and a row name are made the same before the compare.

**Acceptance criteria:**
- [x] `compareQuote` has a test for each outcome, including a referred quote with figures of 0.
- [x] The read-back finds no difference on fixtures with the shape of the saved dev requests 8a and 10a, including `PolicyHolderType` stored for `PolicyholderType`.
- [x] The allowlist refuses `POST /quote/` on live and on a read-only session.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/client/quote.ts`, `src/client/allowlist.ts`, `src/domain/quote/quote-read-back.ts`, tests.
**Estimated scope:** Medium.

#### Task 13: The email warning in the Confirm box

Status: done. Merged to `main` in `afd19b31` (`feat/slice-5-email-warning`).

**Description:** Slice 4 Task 10 adds the email warning to `ConfirmBox` for a status change. This task reuses it for a quote. On labs and beta the warning says that the platform sends emails to the scheme's own recipients, and that they are real. It uses the full text of artboard `C05`. If the slice 4 warning names a status change in its words, this task makes the words fit a quote too, and keeps one component.

**Acceptance criteria:**
- [ ] The warning shows on labs and beta, and not on dev.
- [ ] Its text names no recipient.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Slice 4 Task 10.
**Files likely touched:** `src/ui/parts/ConfirmBox.tsx`, tests.
**Estimated scope:** Small.

#### Task 14: The new business proposal

Status: done. Merged to `main` in `aed90f82` (`feat/slice-5-new-business`).

**Description:** With the check `Valid`, the proposal from artboard `S06` shows in part 3. The client row: pick a client with the slice 4 client search, or leave it empty, and the row says that the platform creates the client from the answers. With a pick, it says that the platform updates that client from the answers. The agent row: an optional picker on every scheme, from `GET /agents`. It says when the scheme sells through agents. With no pick, it says that the platform uses the person's account. Step 1 creates the quote, with the answers folded, before from the default and after from the draft. Confirm runs the step with `runSteps`, then reads the record, its answers, and its referrals. The read-back compares only the draft answers, or it labels each default that a rule writes. On dev, a default that a rule writes, such as a broker address or a policy number, comes back changed. The result shows done, held, or failed, as in artboards `S08` and `S09`. On live, no proposal shows.

**Acceptance criteria:**
- [ ] With a fake `fetch`: Confirm, then done with the read-back. Confirm, then held with referrals. Confirm, then failed with each `validationErrors` entry.
- [ ] The body holds a `clientId` only after a pick, and an `agentId` only after a pick.
- [ ] A change after the check makes the proposal not ready until the check is `Valid` again.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic confirms a new business quote on dev, once with a picked client and once with none. Spec success criterion 4.
**Dependencies:** Tasks 11, 12, and 13.
**Files likely touched:** `src/ui/ingest/QuoteProposal.tsx`, `src/ui/ingest/ClientAgentPick.tsx`, `src/ui/ingest/useQuoteWrite.ts`, `src/client/agents.ts`, `src/domain/quote/quote-proposal.ts`, tests.
**Estimated scope:** Large.

### Checkpoint: New business

- [ ] Spec success criterion 4 passes on dev.
- [ ] Nic decides whether to try one quote on labs with a real submission.

### Phase 5: The attach

#### Task 15: Attach the submission

Status: done. Merged to `main` in `b092738a` (`feat/slice-5-attach`).

**Description:** Add `src/client/documents.ts`: `uploadFile`, which sends the raw file with its `file-name` header, and `attachToCaseRecord`, which sends `POST /documents` with `DocumentTemplateId` 0. A 503 retries with a fixed back-off and a limit. At the limit, the step shows "outcome unknown". Add both routes to `WRITE_ROUTES`. The proposal gains step 2, which depends on step 1 and takes the new record id. Step 2 runs when step 1 is done or held, because a held quote has a record too (Nic, 2026-11-27). The person can leave it out. "Visible to agents and clients" is ticked by default. The signed `fileUrl` in the reply is never logged, stored, or shown.

**Acceptance criteria:**
- [ ] With a fake `fetch`: upload then attach, a 503 then 200, and a 503 to the limit.
- [ ] Leaving out step 2 does not change step 1.
- [ ] A test proves that the `fileUrl` reaches no state, log line, or storage.

**Verification:** `pnpm test`, `pnpm build`. Manual: the file shows in the case's documents on dev. Spec success criterion 5.
**Dependencies:** Task 14.
**Files likely touched:** `src/client/documents.ts`, `src/client/allowlist.ts`, `src/domain/quote/quote-proposal.ts`, `src/ui/ingest/QuoteProposal.tsx`, tests.
**Estimated scope:** Medium.

### Phase 6: Adjustment and renewal

#### Task 16: Adjustment

Status: done. Merged to `main` in `3f0101cd` (`feat/slice-5-adjustment`).

**Description:** With an `On Cover` case open, the purpose "Adjustment" is offered. Assist reads the case's latest answers. The check sends `:initialise` with `quoteType=Adjustment`, the case's answers over the defaults, then the changes (spec A13). Add `adjustment-delta.ts`: the answers that change, with before from the record. Add `createAdjustment` and `POST /quote/adjustment`. The write sends `caseId`, the effective date, and only the changes. The step shows only the changed answers. A date control holds the effective date, filled from the fact when there is one. Confirm reads the new record back.

**Acceptance criteria:**
- [ ] The delta has a test with a changed answer, a changed table cell, and an unchanged answer that is left out.
- [ ] The check body and the write body differ as A13 says. A test proves both.
- [ ] A case that is not `On Cover` shows no adjustment purpose, with the reason.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic confirms an adjustment on an `On Cover` dev case. Spec success criterion 6.
**Dependencies:** Task 14.
**Files likely touched:** `src/domain/quote/adjustment-delta.ts`, `src/client/quote.ts`, `src/client/allowlist.ts`, `src/ui/ingest/QuoteProposal.tsx`, tests.
**Estimated scope:** Medium.

#### Task 17: Renewal

Status: done. Merged to `main` in `61861b08` (`feat/slice-5-renewal`).

**Description:** With a case open on a renewable scheme, the purpose "Renewal" is offered. The check uses `quoteType=Renewal`. Add `createRenewal` and `POST /quote/renewal`, with `caseId` and the changed answers. A scheme that is not renewable shows the blocked reason from artboard `S11`, with the two conditions. The test of a blocked renewal on dev waits, as Nic decided.

**Acceptance criteria:**
- [ ] With a fake `fetch`: a renewal confirmed and read back, and Core's refusal shown as failed.
- [ ] A scheme with `renewable` false shows no renewal purpose, with the reason.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic confirms a renewal on a dev case of scheme 71616. Spec success criterion 7.
**Dependencies:** Task 16.
**Files likely touched:** `src/client/quote.ts`, `src/client/allowlist.ts`, `src/ui/ingest/QuoteProposal.tsx`, tests.
**Estimated scope:** Small.

### Phase 7: PDF and DOCX, and the docs

#### Task 18: PDF and DOCX

Status: done. Merged to `main` in `1be76033` (`feat/slice-5-pdf-docx`).

**Description:** Add `src/worker/routes/convert.ts`: `POST /api/convert` takes a PDF or a DOCX, calls `env.AI.toMarkdown()` under a fixed file name, and returns the text. It stores nothing and logs no field. It gives 415 for another type and 422 when the file cannot convert, for example a file of scanned images. The drop offers PDF and DOCX. The source row says that the file was converted. A locator names a place that the text can prove, not a page number.

**Acceptance criteria:**
- [ ] With a fake binding: a PDF, a DOCX, another type, a file that cannot convert, and a body over the limit.
- [ ] A test proves that the original file name never reaches the Worker.

**Verification:** `pnpm test`, `pnpm build`. Manual: a synthetic PDF and a synthetic DOCX give the same review as their text form. Spec success criterion 8.
**Dependencies:** Task 11.
**Files likely touched:** `src/worker/routes/convert.ts`, `src/worker/index.ts`, `src/ui/ingest/SubmissionDrop.tsx`, tests.
**Estimated scope:** Medium.

#### Task 18b: PDF text from the browser with pdf.js (done)

Status: done. Merged to `main` in `dc74eaa`. Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged on 2026-11-27 (`dc74eaa`). The browser reads a PDF with pdf.js and writes a faithful transcript in layout mode. Each tick box shows as `[x]` or `[ ]` where it stands. Code makes no claim of a label, a pair, a header, or a table. A page is not read when code cannot place its text or its boxes. The spec section "PDF transcript" lists each reason. DOCX still goes to `env.AI.toMarkdown()`.

#### Task 9h: Fact ids as an enum in the unit schema

Status: done. Branch `fix/slice-5-fact-id-enum`, merged to `main` on 2026-11-28. E3 runs 6 and 7 confirmed it.

**Description:** Found on 2026-11-27 in E3 run 5 (`inputs/eval-runs/2026-11-27-e3-dev-high-v5`). In s2, unit 1, the model wrote each fact id as a bare number, such as `"1"` for `"fact-1"`. The act route dropped 12 dispositions as `unknown-fact`. The browser did not show the drops, so each of those facts got a silent "not mapped". Nic chose the fix on 2026-11-27.

E3 run 5 also confirmed Task 9g. No conversion was a bare "Part", 57 conversions used `«…»`, and s1 and s3 gave 53 of 53 and 57 of 58 destinations. In total, 316 of 334 destinations were correct, against 282 of 325 in run 4.

**Fix:**
1. `unitSchema(factIds)` gives the strict reply schema of one unit call. `factId` and `replacedBy` are an enum of the fact ids of the unit. The act route and the eval Worker send it. The prompt text keeps the free-text form, so the fixed part does not change. `e3PromptHash` covers the schema form.
2. A unit reply with an unknown fact id or replacement fails, in the act route, the browser, and the E3 runner (error kind `unknown-fact-id`). Its pages show as not covered.
3. A unit call with no facts gives 400, and no model call.

**Acceptance criteria:**
- [x] The schema of a call lists exactly the fact ids of the unit, for `factId` and `replacedBy`.
- [x] A reply that names an unknown fact id gives a failed unit with its pages not covered, in the act route body, the browser, and the E3 runner.
- [x] The act route body holds no id from the model.
- [x] E3 at the effort high runs with the enum schema, and records the fact count and the p95 of the unit calls (review O1).

**Left for later (review O2, O3).** A zero-fact case in E3 has no flag in the summary. The browser shows an unknown-id unit as "reply not readable", the same text as a reply that does not parse.

#### Task 9i: The quote check accepts "Term?: definition"

Status: done. Branch `fix/slice-5-quote-fold`, merged to `main` on 2026-11-28. E3 run 7 confirmed it: 327 of 334 destinations, and 1 quote dropped in all.

**Description:** Found on 2026-11-28 in E3 run 6 (`inputs/eval-runs/2026-11-28-e3-dev-high-v6`). In s5 the extract call quoted 21 definition-list pairs as "Listed?: No", where the text has "Listed?" on one line and ": No" on the next. No fold of the quote check accepted that form, so code dropped those facts, and 15 expected facts were lost. The UI said that Assist dropped them. Nic chose the fix on 2026-11-28.

E3 run 6 also confirmed Task 9h. Workers AI accepted the enum schema in strict mode. No unit failed, and the join found no unknown fact id. In total, 310 of 334 destinations were correct. The unit calls took a median of about 26 s and a p95 of about 123 s, against about 20 s and 110 s in run 5. The longest took 175 s.

**Fix:** a third fold, "colon", folds the marker after "?" to ": ". `quoteMatcher` and `findQuote` accept a match under any of the three folds. A quote must still match the text: the colon fold removes only white space.

**Acceptance criteria:**
- [x] "Listed?: No" matches "Listed?" and ": No" on the next line. The earlier forms still match.
- [x] A quote that the text does not prove is refused, such as "Listed?: Yes", or "Listed?: No" against "Listed? No".
- [x] `findQuote` gives the span of the pair in the text.
- [x] E3 at the effort high gives no `quote-not-found` drop for a definition-list pair.

**Left for later (review O1 to O3).** `findQuote` folds the whole text again for each fact. A quote that mixes two forms is refused. The span test covers LF only, although a probe showed that CRLF works.

#### Task 9j: A fact can quote pieces of a value split by its label

Status: done. Branch `fix/slice-5-quote-pieces`. E3 has not run with the new prompt hash.

**Description:** Found on 2026-11-28 in a real run on labs. The PDF transcript of a broker submission, in layout mode (`pdf-layout.ts`), had the label "Premises address" in the middle of its multi-line value: the first lines of the address came before the label, and the town, the county, and the postcode came after it. The extract call gave 9 facts whose quote is not in the submission, and code dropped them. The UI showed only a count. The risk address was lost, so the Risk Address question showed "No fact in the submission". Nic chose the fix on 2026-11-28.

**Fix:**
- The extraction schema gets the optional field `quoteMore`: the next pieces of the quote. Rule 3 of the extract-facts prompt tells the model to give the quote in pieces when a label stands between the lines of a value, each piece exact text, in the order of the submission.
- `quoteFinder` in `facts.ts` keeps a quote in pieces only when each piece is in the submission under one fold of `QUOTE_FOLDS`, the pieces occur in order, each next piece starts on a later line than the line where the piece before it ends, and all pieces are within `QUOTE_WINDOW_LINES` (8) lines. `quoteMatcher` uses it. One piece matches as before.
- A `Fact` keeps `quote` as the pieces joined with " … ", and the optional `quoteParts`. `checkMapping`, the E3 scorer, the check of the browser (`readExtract`), the excerpt and the vision mark of the review (`factLocation`), and the marks in the submission use the pieces.
- `ExtractDrop` carries the quote, the quote pieces, the value, and the label. The note of dropped facts keeps the count sentence and lists each dropped fact with its quote and its value.

**Acceptance criteria:**
- [x] A quote in pieces matches when the pieces are in the text, in order, and within 8 lines. One piece matches as before.
- [x] Pieces out of order, pieces more than 8 lines apart, pieces that join text of one line, an empty piece, or a piece that is not in the text are refused.
- [x] `parseMapping` and `readExtract` refuse a fact with one piece, or with a quote that is not the pieces joined.
- [x] A text of 200,010 lines with 200,000 places of the first piece and no fit takes less than 300 ms. Before the review fix it took about 2 s.
- [x] `parseExtraction` reads `quoteMore`, and reads null or an empty list as absent. `parseMapping` reads `quoteParts`.
- [x] The review marks each piece in the submission. The excerpt joins the text of the pieces.
- [x] The note of dropped facts lists each dropped fact with its quote and its value. The list has no control. The count stays the same.
- [x] The E3 prompt hash test has the new hash.
- [ ] E3 runs again with the new hash. A real PDF with a label in the middle of its value keeps the address.

**Decisions:**
- The data shape changes as little as possible. The model field `quote` stays the first piece, so a reply with no `quoteMore` is the same as before. The joined `quote` of a `Fact` keeps the map-submission body and prompt in the same form.
- The window is 8 lines from the line of the start of the first piece to the line of the end of the last piece. An address of five lines with its label holds with some room. A wider window lets the model join text from two places of the submission into one fact.
- All pieces of one quote use the same fold. For each place of the first piece, each next piece takes its first place after the piece before it. That gives the smallest end for that start.
- The vision mark of a fact is the mark of its first piece on a page that the vision model read. A page that holds only the label between the pieces gives no mark.
- The note shows model text: the quote, the value, and the label of each dropped fact. It stays in browser memory only. The person cannot accept a dropped fact.

**Review fixes (2026-11-28):**
- R1: when code reads a fact again (`readFactQuote`, used by `parseMapping` and `readExtract`), a fact with `quoteParts` must have two or more pieces, and its quote must be exactly the pieces joined with " … ". Before the fix, a fact with the pieces ["Smith"] and an unrelated quote passed, and that quote went to the review, to Clef, and to a calculation.
- O1: each next piece starts on a later line than the line where the piece before it ends. The reason for pieces is a label between the lines of a value. Before the fix, ["Any convictions?", "Yes"] matched "Any convictions? No. Any claims? Yes".
- O2: the search of each next piece reuses its last result while that place is still at or after the new search start, and a piece past the window of the current start moves to the next place of the first piece. Each part of the text is then searched about once for each piece. Code still finds each fit that the window allows.
- O3: `submissionFinder` keeps the finder of the last submission text, so the review and the marks fold the text once, not once for each fact.
- N1: the note shows the label of a fact that the browser dropped only when the model gave it. A label that code gave, the value or "Fact <n>", is left out.

#### Task 9k: Quote pieces on one line, and three map rules

Status: done. Merged to `main` in `373455fd` (`fix/slice-5-quote-pieces-lines`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: built on branch `fix/slice-5-quote-pieces-lines`. It waits for Nic's merge. E3 has not run with the new prompt hash.

**Description:** Found on 2026-11-29 in a real run. Review fix O1 of Task 9j refused each next piece that starts on the line where the piece before it ends. That refused 7 facts that matter, so the claim table questions, the CCTV question, and several declarations stayed empty.
- Tick boxes. The layout transcript (`pdf-layout.ts`) puts a tick box on the line of its label, with only spaces between them, such as an answer "None" and its "[x]". The model quoted the label, the box, and the declaration text on the next line as three pieces.
- Claim table rows. The cells of a claim row wrap over several lines. The model quoted cells of one line and skipped the cell of another column between them.

A comparison with the final answers of the underwriter on the same real submission (a public house) also showed three map errors. The map step took the client address for the risk address. The proposer was a person "t/a" a trade name, and the underwriter answered the business status as Sole Trader. The submission gave a contents sum "of which" an amount was electronic equipment, and the underwriter took the electronic equipment out of the contents sum and put it in its own question.

**Fix:**
- `quoteFinder` in `facts.ts` accepts a next piece that starts on the line where the piece before it ends, in two cases. Rule 1: only white space is between the pieces. That is the same as one quote with folded white space, so no text is skipped. Rule 2: a column gap separates the skipped text from both pieces. A column gap is a tab, or 2 or more spaces, in the original text. It must be right after the end of the piece before and right before the next piece. A single space is no column gap. The order rule and the window of `QUOTE_WINDOW_LINES` (8) do not change.
- The search stays complete and near linear. Code lists each place of each piece. From the last piece back to the first, code finds for each place the smallest line where the last piece can end. The first place of the first piece whose result is in its window gives the fit. Each next piece then takes its first place that still fits.
- The map-submission prompt gets rules 19 to 21, and the reply rule becomes rule 22. Rule 19: a question of the risk or premises address takes the premises or risk address before the client or correspondence address. Rule 20: a person's name followed by "t/a", "t/as", or "trading as" a trade name shows a sole trader, and a business status question takes the option for a sole trader. Rule 21: an amount "of which" a part, with a separate question for the part, gives the whole question the amount less the part, with a conversion that says so.

**Acceptance criteria:**
- [x] Pieces on one line with only white space between them match, such as a label, its tick box, and the text on the next line.
- [x] A next piece on the same line matches when a column gap separates the skipped text from both pieces, such as two cells of a wrapped table row.
- [x] A same-line skip with a single space on either side is refused. ["Any convictions?", "Yes"] stays refused in "Any convictions? No. Any claims? Yes".
- [x] The gap check uses the original text. The spans of the pieces are in the original text.
- [x] The search finds a fit that needs a later place of a middle piece on the same line.
- [x] The timing test of Task 9j passes: 200,000 places of the first piece and no fit in less than 300 ms.
- [x] The map-submission prompt has rules 19 to 21. The E3 prompt hash test has the new hash.
- [ ] Nic merges the branch.
- [ ] E3 runs again with the new hash. The real submission keeps the claim rows, the CCTV answer, and the declarations.

**Decisions (Nic, 2026-11-29):**
- Rule 1 and rule 2 of the finder replace review fix O1 of Task 9j. The column gap keeps the reason of O1: a single space never lets a quote skip text of one sentence.
- Rule 20 lets the map step choose the option, because the map step gets the options of a list or a data lookup. The option must still be one of the options of the question. When no option is for a sole trader, rule 10 sends the misfit to Clef and the person. Clef gets the same rule (review fixes below).
- Rule 21 is an exception to rule 18 (do not calculate). Code checks the subtraction when one fact holds both amounts (review fixes below).

**Review fixes (2026-11-29):**
- An "of which" part of one fact. Before the fix, a fact that held both the whole amount and its "of which" part gave a blocking `split-value` or `many-dispositions` issue, because the value of the whole is not a part of the fact. Now `checkMapping` accepts a disposition of such a fact when both conditions are true. First, its value equals an amount before "of which" less an amount after it, in one text of the fact: the value or a quote piece. Second, another disposition of the same fact takes that second amount. Only a number question takes the result. Code gives the value from the amounts of the fact, and a conversion that shows the subtraction, for example "Code took the part £12,000 from the amount £40,000: 28000." Each other disposition of the fact must name its own part, as for a split. Every other case keeps the split check. The words "of which" must be in the fact text. This keeps the check narrower than any subtraction of two amounts of a fact.
- The "t/a" rule in Clef. A misfit goes to Clef with the fact value and the quote of its fact (`clefBody`). The Clef instructions of a misfit now say that a name "t/a" a trade name shows a sole trader, so a business status misfit can still resolve to the sole trader option. Clef still answers only with one option of the list. The E3 prompt hash changes again.

- Second review (2026-11-29), R1 and R2: the whole was any amount before "of which", and the part was any amount after it. So "Buildings £500,000; Contents £100,000 of which stock £20,000" gave the buildings 480000, and "£40k of which £12k" gave 28. Now the whole is only the nearest number before the marker, and the part is only the first number after it. No separator (; , . or a line break) may stand between them and the marker, and no other marker between the marker and the part. A number with k, m, bn, %, "per cent", or a letter right after it, or a minus sign right before it, is no amount. A bare number from 1900 to 2099 with no currency sign is a year, and is no amount. O2: the marker matches across any white space.
- Second review, R3: rule 21 applies only when one fact holds both the amount and its "of which" part. Separate facts map as the submission gives them. For a fact whose text holds "of which", a number value that is no number of the fact must pass the subtraction check. Else it gets the new blocking issue `sub-limit-value`.
- Second review, R3 (c), not changed: a single disposition of a number question whose value is in no fact passes when it has any conversion text. Only a value that differs from the fact and has no conversion gets `missing-conversion`. This path was in `checkMapped` before Task 9k. Task 9l is the follow-up.
- Third review (2026-11-29), R1 (Nic's decision): the whole takes the amount less the part only when another mapped disposition of the same fact takes the part. Before the fix, a single disposition Cnt_SI=28000 passed, and the part went to no question. Now any other number of a fact with "of which" that is no amount of the fact gets `sub-limit-value`, also a single disposition and a part of a split.
- Third review, R2: a spelled-out unit after a number (thousand, million, billion, mn) also makes it no amount.
- Third review, O1 and O2: the part has the same currency form as the whole: the same sign or code (£ is GBP, $ is USD, € is EUR), or none for both. Only words, with no digit and no separator, stand between the marker and the part. So "of which 3 items over £5,000" and "USD 40,000 of which £12,000" give no proof.
- Third review, O4 and O5: code proves the subtraction from the quote pieces only, never from the fact value that the model wrote. `needsSubLimit` still also looks at the fact value, which only makes the check stricter. A single comma right before the marker is allowed: "£40,000, of which".
- Fourth review (2026-11-29), R1: at most 3 words may stand between "of which" and the part, and none of them may be none, nil, no, zero, excess, deductible, or deductable. So "Contents £40,000 of which none is stock excess £250" gives no proof.
- Fourth review, R2: code proves the subtraction from each quote piece alone. Before the fix, the pieces joined with a space could link a whole and a part across the text that the pieces skip, such as a line of buildings between them. Loss: a whole and its part in two pieces, such as ["Contents £40,000", "of which electronic £12,000"], give no proof now. The person enters such values by hand.
- Fourth review, R3: only white space on the same line and at most one comma may stand between the whole and the marker. So "Contents £40,000 and buildings of which £12,000" gives no proof. The rule keeps the line break as a separator from the second review, so it is stricter than `/^\s*,?\s*$/`.
- Fourth review, O1: the disposition that takes the part must target a whole number question too.
- Fourth review, O4: a part with no currency takes the currency of the whole, so "Contents £40,000 of which electronic 12,000" passes. A part with another currency, or a part with a currency after a whole with none, gives no proof.

- Fifth review (2026-11-29), R1: an "of which" with two parts proved the wrong remainder. "Contents £40,000 of which stock £12,000 and electronic equipment £5,000" gave the contents 28000 with no issue. Code subtracts one part only. The proof now fails when the clause of the part holds another number, from the part to the end of the piece or to a separator other than a comma. It also fails when another disposition of the fact names a part after the marker that is not the proven part. The whole then gets `sub-limit-value`. A person enters a whole with two or more parts.
- Fifth review, O1: the words limit, maximum, max, and any between the marker and the part refuse the proof. "any one", "per item", or "per article" right after the part also refuses it.

**Open points:**
- Third review O3: code does not scale k, m, or bn, and refuses such amounts. So "£40k of which £12k" cannot pass today. The person answers such a fact by hand.
- Fifth review O2: a bracket, "approx.", or a colon near the marker or the part refuses the proof, for example "£40,000 (of which £12,000 stock)" or "of which: £12,000". These refusals are safe. The person enters such values by hand.

- Second review, O1: a column gap of the finder is a tab, or 2 or more white-space characters of any mix, such as no-break spaces. A single space or a single no-break space is no column gap.

**Acceptance criteria of the review fixes:**
- [x] A fact with "£40,000 of which electronic equipment £12,000" gives 28000 to the whole question and 12000 to the part question, with no issue. The conversion of the whole comes from code.
- [x] The amounts can come from the quote when the fact value holds only the whole.
- [x] A wrong subtraction, a part that no question of the fact takes, or a fact with no "of which" keeps the split check. A question that is not a number blocks the whole less the part.
- [x] The Clef instructions of a misfit hold the "t/a" rule. The E3 prompt hash test has the new hash.
- [x] The probes of the second review give no value: a whole that is not the nearest number, a part after a separator or a second marker, a part larger than the whole, a year, k, m, bn, %, "per cent", a letter, and a minus sign.
- [x] A single disposition of a fact with "of which" whose value is no number of the fact passes only when code proves the subtraction. Else it blocks with `sub-limit-value`.
- [x] A column gap of mixed white space, with no-break spaces, matches. A single no-break space does not.
- [x] A single disposition of a fact with "of which" whose value is the amount less the part blocks with `sub-limit-value`. With a second disposition that takes the part, it passes.
- [x] Code proves the subtraction from the quote pieces, not from the fact value. Pieces over two lines give a proof.
- [x] A spelled-out unit, a mixed currency, or a digit between the marker and the part gives no proof. A single comma before the marker is allowed.
- [x] More than 3 words, or a word of negation or excess, between the marker and the part gives no proof. Words between the whole and the marker give no proof.
- [x] A whole and a part in two quote pieces give no proof. A whole and a part in one piece of a quote in pieces give a proof.
- [x] A part disposition on a question that is not a number gives no proof, so the whole blocks with `sub-limit-value`.
- [x] A second amount in the clause of the part, or a named part after the marker that is not the proven part, gives no proof.
- [x] A limit word before the part, or "any one", "per item", or "per article" after it, gives no proof.

#### Task 9l: A closed set of conversions that code can prove

Status: done. Commits `6ca67053` (RED), `70f8ce17`, `6709e032`, `114866b0`, `aa5e21b1`. Review: approved after three Required rounds. E3 runs after the merge.

Status: not started. Found in the second review of Task 9k (2026-11-29). Do not build it before Nic plans it.

**Plan (Nic, 2026-12-02):** Nic chose the scope and the result of an unproven value.

- **Scope.** The proof applies to a mapped value on a number, date, or text question, and on a cover date, when the value differs from the fact after the white-space fold. A choice or a Yes or No question keeps the option fit, the misfit, and Clef, because its value must be one of the options. The paths where code fills the value and the conversion keep their own checks: the "of which" remainder (Task 9k), the gate Yes (Task 9m), the name join (Task 9n), a condition answer (Task 9n), a split and a composite split (T9e), and a derived value (Task 9p).
- **The closed set.** A value passes when code proves one of these against the fact value or one of its quote pieces:
  1. Number: the value is a plain number (digits, an optional decimal part) that equals an amount of the text after code removes a currency sign or code, thousands separators, spaces, and a zero decimal part. A `k` or `m` after the amount multiplies it by 1,000 or 1,000,000. `isAmountOf` and `numberOf` in `conversions.ts` are the start.
  2. Date: the value is `yyyy-MM-dd`, and the text holds one date that code reads as the same day: `d/M/yyyy` (UK order), `d-M-yyyy`, `d.M.yyyy`, `d Month yyyy` with a full or short month name, or `yyyy-MM-dd`. A two-digit year or an order that code cannot be sure of gives no proof.
  3. Text: the value equals the text after a fold of case, white space, and punctuation at each end, or the value is a run of whole tokens of the text (`isTokenOf`).
- **No proof.** The value does not go to the body. The fact gets a decision for the person, as a convention or a derived value does now: the row shows the fact, its quote, the model's value preselected, and the model's conversion text with the state "Not proven by code. Not accepted yet." The person accepts the value, or changes it. Until then the question has no answer, and the proposal blocks Confirm through the open decision. The old `missing-conversion` issue stays for a value that differs and has no conversion text.
- **Code fills the conversion text of a proved value**, such as "Currency sign and thousands separators removed", so the review shows the proof of code, not the model's words.
- **E3.** The agent runs E3 once after the merge, when no other test run is active, and records in `docs/model-results.md` how many decisions this adds and whether any proved value was wrong.

**Acceptance criteria:**
- [ ] Unit tests for each member of the closed set, and for values that it must refuse: "27000" for "£40,000", a date in an order that code cannot be sure of, a text value with a word that is not in the fact.
- [ ] A computed number with any conversion text gives the decision, not an answer. Accept sends the value. A change sends the new value.
- [ ] A proved value goes to the body with the conversion text of code.
- [ ] A cover date that code cannot prove gives the decision and is not sent until accepted.
- [ ] The choice and Yes or No paths and the code-filled paths are unchanged. Their tests still pass.

**Built (2026-12-02), with the review decisions:**
- The proof reads the quote pieces. The fact value counts only when a quote piece holds it as whole words, because the fact value is model text and the conversion text of code must be true of the submission.
- Added to the closed set after the review: the date proof on `Client.DOB`, and one trailing `%` on a Percentage question.
- A composite question is one Conversion decision with each part in its own control. Each part must be whole words of one text of the fact, in the order of that text. Accept skips a part that holds the person's answer.
- A cover date answer that is not a calendar `yyyy-MM-dd` keeps its decision open.

**Known limits:**
- L1: a quote piece with two amounts proves either of them, such as "Contents £40,000, stock £27,000". The "of which" checks catch only the "of which" form (with O2 and O3 of Task 9k).
- L2: a name in another order, such as "Smith, John", gives a decision, though the parts are right.
- L3: an amount right after a digit and a space, such as "Line 2 £40,000", gives no proof inside a longer text, so the value becomes a decision.
- L4: the build touched 9 source files, past the plan's limit of 6. The decision row was not split into its own task.

**Verification:** `pnpm test`, `pnpm build`, then E3 as above. Manual: Nic maps one synthetic submission and checks the decision rows.
**Dependencies:** none open.
**Files likely touched:** `src/domain/ingest/conversions.ts`, `src/domain/ingest/check-mapping.ts`, the decision code in `src/domain/ingest/` and `src/ui/ingest/DecisionRow.tsx`, `src/ui/ingest/review-text.ts`, tests.
**Estimated scope:** Medium to large. If it grows past 6 files, split the decision row into its own task.

**Description:** A single mapped disposition whose value differs from its fact passes `checkMapping` when it has any conversion text (`checkMapped`). Only a value that differs and has no conversion gets `missing-conversion`. So a model can write a computed number, such as "27000" for a fact of "£40,000", with any text as the conversion, and the value passes. This path was on main before Task 9k.

**Goal:** a closed set of conversions that code can prove, such as a currency sign and thousands commas removed, a date in another form, or a name in its parts. A value that differs from its fact passes only when code proves one conversion of the set. Any other value blocks, or goes to the person.

**Known limits of the "of which" proof of Task 9k (fourth review), for this task:**
- O2: code cannot check that the question of the whole and the question of the part are related, such as contents and electronic equipment. Any two number questions of one fact can take the whole less the part and the part.
- O3: `needsSubLimit` also counts the numbers of the fact value, which the model wrote. A value that equals a number of the fact value, but of no quote piece, needs no proof.

#### Task 9m: The findings of the Heron case 16837811

Status: done. Merged to `main` in `a4556caf` (`fix/slice-5-heron-811`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: built on branch `fix/slice-5-heron-811`, not merged. Sub-tasks 1 to 5 are built. Three reviews, the last with no Required point. E3 run 11 with hash `7a80bec7…5748`: 330/337 destinations, 0 quotes dropped (`docs/model-results.md`). Nic checks the real PDF on labs before the merge.

Nic asked for a plan that covers each finding of his labs run of a real pub presentation (Heron case 16837811, 8 pages).

**Decision (Nic, 2026-11-29):** Nic accepted the risk of sub-task 1 ("build 9m").

**What the run showed.** The transcript did not read pages 2, 4, and 5. The vision model then failed on pages 2 and 4: its reply had no box mark for 7 option words. So the client name and address, the status of entity, the trade, the premises address, and the year established had no fact. Business status, risk address, risk type, and years at the address stayed open. The first cause, U+F020 in Wingdings2, is fixed (`720b57b`): it is the space character of the symbol font, not a box. After that fix, the pages are still not read, for the reasons below.

**Measured geometry (pdf.js items of the real file, no copy of its text):**
- A Yes/No pair of boxes stands beside a label of 2 to 4 lines. The baseline of the boxes is halfway between two lines of the label: 6.3 pt from each, with a text height of 11.1 pt. The lines of one label are 12.6 pt apart (1.13 text heights). The rows of different questions are about 20 pt apart (1.8 text heights). No other text stands on the line of the boxes, and the label lines above and below have no box of their own.
- Page 5 fails `column-shift` on the footer line only. The footer is in a smaller font than the body. The grid width of the page (3.74 pt, the 10th percentile) is wider than a footer character, so the long first item of the footer pushes the next item past its column. The footer line has no box.

**Sub-tasks:**

1. **A box between two lines of one wrapped label.** Today a box that is more than 0.5 text heights from each line is `box-own-line`, and a near tie is `box-between-lines`. The change: attach the box to the upper of the two lines when all of these are true:
   - the two lines are adjacent, and their baselines are at most 1.3 text heights apart (one line pitch of a wrapped label);
   - the box is between the two baselines and within 0.1 text heights of the midpoint;
   - neither line has a box of its own;
   - the two lines start in the same column (the first item of each has the same x, within one character width).

   Any other case keeps today's refusal. Risk: two short options in a tight list, with one shared box between them, look the same. The condition "neither line has a box of its own" removes a list where each option has its own box. Nic decides whether this risk is acceptable, because Task 18b refuses each page whose box code cannot place. After the review fixes R2 and R3, two forms still read and are accepted: a list of 4 options with boxes only at the midpoints of lines 1 and 2 and of lines 3 and 4; and two table rows at a tight pitch, with a value column, and one box at their midpoint. Tests: the measured geometry of pages 2 and 4 as synthetic items; the label of 3 and 4 lines; a box nearer to one line; a tight list where each line has a box (still refused); lines that start in different columns (still refused).
2. **A pushed item on a line with no box, in a smaller font.** Today a pushed item on a line with no box refuses the page. The change: on a line with no box, measure the character width of the line from its own items. If the line is in place with that width, it is not shifted. A line with a box keeps the page grid. Tests: a footer of a smaller font under a page with boxes (read); a body line that is pushed in the body font (still refused).
3. **Map rule: a cover question from its sum insured.** The submission gives "Loss of Licence ... Sum insured 100,000". The Yes/No question "Is Loss of Licence cover required?" got the misfit "100,000", and Clef gave 56%. The final case has Yes. New rule in `map-submission`: when the submission gives a sum insured or a limit for a cover, and the question asks whether that cover is required, map Yes, with the conversion "a sum insured for the cover means that the cover is required". The rule never maps No from a missing sum. Test: the prompt test has the rule. E3 case: a Yes/No cover question with a sum insured in the submission.
4. **A short quote opens at its own row.** "No" opened at line 6 and "1" at line 1, which are the first places where the text occurs. So "Show in the submission" can open the wrong row, and the quote check proves little for a short value. The changes:
   - `extract-facts`: when the value is a short word or number that also occurs elsewhere in the text, quote the label and the value as quote pieces (Task 9j).
   - Code: when every piece of a quote occurs at more than one place, the review shows "found at N places" on the fact and opens the first place. The quote still passes. Code does not choose a place from the label.
   Tests: `factLocation` counts the places; the review marker; the prompt test has the rule.
5. **The vision fallback on these pages (watch only).** After sub-tasks 1 and 2, the text layer reads this file, so it does not need the vision model. Record in `docs/model-results.md` that the vision model gave no box marks for a page of this layout. Do not change the vision check in this task.

**No change needed:**
- CCTV: the submission ticks CCTV but does not say internal or external. Assist leaves the misfit "Yes" for the person. This is correct. Heron assumed "Internal and External".
- Fire Alarm "not in play": the question that puts it in play is on a page that was not read. Sub-tasks 1 and 2 fix it.

**Acceptance:** Nic drops the same PDF on labs. Pages 2, 4, and 5 are read from the text layer. Business status, risk address, risk type, years at this address, and loss of licence get values with quotes. TradeContM is 25,132 and EleEquipM is 2,000 (rule 21). The full test suite passes. One E3 run is not worse than runs 7 to 9.

**Build notes (2026-11-29):**
- Sub-task 3: the plan's rule conflicted with rule 11 and with the E3 gates from a sum insured. **Decision (Nic, 2026-11-29): "Sum insured means Yes".** It replaces the part of the decision of 2026-11-27 that left such a gate implicit.
  - Rule 11 of `map-submission` changed in place, so the rule numbers do not change. A sum insured or a limit for a cover is an explicit Yes to its gate, with the conversion "A sum insured for the cover means that the cover is required." A request with no amount still gives `needs clarification`. A missing sum never gives No.
  - A sum fact can also map to a sum question, such as `MP_LORQ` beside `MP_LoRYesNo`, or 2313LOL beside LossOfLicenceYesNo. Before, `checkMapping` gave `many-dispositions` to both. Now it accepts one extra gate Yes when all of these are true: (a) the value is Yes; (b) the options of the question are exactly Yes and No, with case ignored; (c) the conversion is exactly the rule 11 sentence, with white space folded; (d) a quote piece that holds the fact value holds an amount; (e) the fact has only one such gate Yes. Any other case keeps `many-dispositions`.
  - E3: s2 `Terrorism`, s3 `MP_LoRYesNo`, and s5 `Terrorism` became expected facts with the value Yes. Each case text gives a sum insured for that cover. The rent amounts of s1, s4, and s6 stay implicit gates, and the coordinator takes them to Nic. Five implicit gates and 23 Clef items remain.
  - Review R1 (2026-11-29): with the gate taken out, a single other disposition skipped every check. Now each other disposition must be mapped, none to the gate, and one must give a number question an amount of the fact. Else `many-dispositions`, as before. Review O1: the amount of (d) is in the fact value or in the quote piece that holds it, because a label can be a quote piece under extract-facts rule 10. Review R5 (re-review): the bare fact value is model text, so it no longer counts for (d). Only a quote piece that holds the value counts. Review O4: rule 11 lost the sentence "This is the only case where one fact gives a value to a second question without a part", because rule 21 is a second case.
  - **Known limit (like O2 of Task 9l):** code cannot prove that the gate is the gate of the cover of the sum. A fact with an amount can give Yes to an unrelated Yes and No question with the fixed conversion. The person sees the Yes and its conversion in the review.
- Review of sub-task 1 (2026-11-29): R2, a chain of midpoint boxes over a tight list moved each tick to the option above it. The lines of an attached pair now count as lines with a box, so a line that two pairs share makes the page not read. R3, the column check used the leftmost item of the whole line, so a page of two columns passed. It now uses the item nearest left of the box on each line.
- Review of sub-task 2 (2026-11-29), R4: a small-font column header over the boxes passed on its own grid, with "Yes" 2 columns off. The recheck now applies only to a line below the last line with a box, such as a footer.
- Review of sub-task 4 (2026-11-29), O2: a place counts only as a whole token, with no letter or digit right before or after it. So "No" in "None" and "1" in "£100,000" do not count. The count never changes which quotes pass. Re-review R6: only the review path (`submissionLocator`) tests each place. `quoteFinder` and `quoteMatcher` skip the test, so the check that decides which quotes pass has its old cost. O5: the review opens the first whole-token place of a quote of one piece, when one exists.
- Sub-task 4: the marker is "Found at N places". It shows on the mapped facts, the unused facts, the facts with an issue, and the quotes of the decisions, as the vision mark does. `MappingRunView.tsx` did not change, because it shows only the dropped facts, which have no place. The count is the count of places where the whole quote fits. A quote in pieces has a count only when every piece occurs at more than one place. The extract-facts rule is rule 10, and the reply rule becomes rule 11.
- E3 on the branch (2026-11-29, hash `1e17dd5d…7270`) was worse than on `main`: destinations 285/337 (`main` 328/334), 82 of 479 quotes failed (`main` 0), and gates 1/5 correct (4 guessed). Two causes, both fixed (hash `7a80bec7…5748`):
  - Extract-facts rule 10 split 203 of 479 facts into a label piece and a value piece. In s1 to s4 the label and the value stand on one line with " | " between them. The Task 9k rule accepts two pieces on one line only with white space or a column gap between them, so these quotes failed and the facts were dropped. Rule 10 now gives one quote from the label to the value, with the text between them copied exactly, when both stand on one line. It uses pieces only when the label is on another line than the value. The rule of Task 9k does not change.
  - Map rule 11 gave `MP_LoRYesNo` Yes in s1, s4, and s6 from the rent received or receivable. Rule 11 now counts only an amount that the submission names as a sum insured or a limit of indemnity of that cover. An amount of income, rent received or receivable, turnover, a premium, or an estimate of a value leaves the gate for clarification. The rule has a negative example with rent received.
- Sub-task 2: the transcript keeps the text of the line on the grid of the page. Only the refusal uses the grid of the line. The recheck applies only when every item of the line has a height below 0.85 times the median text height of the page (text items, not boxes). On the real file, the footer items are 6.9 and 9 high, and the body text is 11.1, 12, and 14.1 high. So a header line with no box in the body height, such as "Yes" and "No" after a label in a narrower font, keeps the refusal `column-shift`. A test covers this case.

**Dependencies:** Tasks 9j, 9k, 18b. **Files:** `pdf-layout.ts`, `review.ts`, `MappingRunView.tsx`, `worker/prompts/map-submission.ts`, `worker/prompts/extract-facts.ts`, the spec section "PDF transcript". **Size:** M.

#### Task 9n: Facts that a person maps at a glance

Status: done. Merged to `main` in `7d544b46` (`feat/slice-5-task-9n`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: built on branch `feat/slice-5-task-9n`, not merged. Sub-tasks 1 to 7 are built, with Nic's decisions A to C of 2026-11-29 (see "Decisions after the first build"). Review fixes R1 to R5 and the re-review fixes are built (see "Review fixes" and "Re-review fixes"). Sub-task 6 moved from the layout to the extract-facts prompt. E3 run 12 with hash `8ada4fc8…504e`: 345/349 destinations, 0 quotes dropped, 3/3 open questions left open (`docs/model-results.md`). Merged on 2026-11-30 after three reviews; Nic checks the pub PDF on labs. Planned 2026-11-29. Nic agreed the plan on 2026-11-29 ("Yup agreed"). Found in Nic's second labs run of the Heron pub presentation (case 16837811), after Task 9m: 80 facts, 44 mapped, 32 "with an issue". A check against the published 2313 question set (labs, read with ss-query) found that 12 of the 32 have a question, and about 20 have no question in the scheme.

**Nic's rule stays (2026-11-29):** every fact is resolved before Confirm. A fact that a person can map at a glance is a mapping gap, not a fact to set aside.

**Why the model missed them.** Most need one step between the fact and a question that asks about a condition: "Wall construction: 100% brick" answers "have walls built of brick, stone or concrete?"; "Location: High Street" answers "located in a mill complex?"; "Activity: Disco, 1 per week" answers the risk type "With Activities"; "licence application refused: No" and "intention to transfer: No" answer "holds a current and valid licence ... not aware of any matters pending". Today's rules map an explicit answer only.

**Sub-tasks:**

1. **Map rule: a fact that settles a condition question.** New rule in `map-submission`: when a fact states the thing that a Yes/No or choice question asks about, so that one answer follows with no assumption, map that answer with a conversion that names the step (for example "100% brick, so the walls are built of brick"). The rule does not apply when the fact only makes an answer likely. Positive example (Nic, 2026-11-29, changed from a negative example): "Occupancy: business hours" answers No to whether the premises are occupied overnight, because an overnight occupation, such as a hotel or staff who live in, would be stated as 24 hours. Negative examples in the rule: "Heating: radiators" does not answer an open-fire question; "Year built: 2015" makes a good state of repair likely, but does not answer it. The rule gives no answer from a missing fact.
2. **The client address and the premises address.** When the submission gives a client address and a premises address with the same text, and the set has one address question, the second fact is "replaced" by the first (the existing replacement disposition), so it is resolved. Rule text in `map-submission` next to rule 19; code accepts it through the existing replacement check. When the two addresses differ, today's behaviour stays.
3. **The proposer name and the trading name.** A question that asks for the proposer's name and trading name in full takes both facts: the value is the two joined with " t/a ", as the case answer shows ("<client name> t/as <trading name>"). This is a split of two facts into one question. Check how `checkMapping` handles two facts on one question (a conflict today?) and use the existing join or split mechanism if one exists; otherwise stop and report before you add one.
4. **One action for the facts that no question takes.** The review shows the facts whose state is "not mapped" (code gives it when no page takes a fact) in their own group, "No question in this scheme takes these facts", with one button "Mark all as not needed". The button records the person's resolution for each fact, as the existing per-fact resolution does. Each fact also keeps its own action. Confirm stays blocked until they are resolved. The group is not shown when it is empty.
5. **Each issue says why it is open.** Replace the one text "Resolve this fact before Confirm." with a text for each state: "No question takes this fact." for "not mapped", and "The model asked a question about this fact." with the model's question for a clarification that resolves to no option. Keep the fixed-text rule for messages (no model text in the message; the question shows in its own field).
6. **Tick-box quotes on a wrapped label.** Task 9m attaches the boxes of a wrapped label to the upper line of the pair. The model then quoted the boxes after the last line of the label ("... the last 5 ... years [ ] [x]"), and the quote check dropped 3 facts. Fix in `extract-facts` or in the transcript, whichever keeps the 9k quote rule: preferred, the transcript writes the boxes at the end of the last line of the label block (the lowest of the adjacent label lines that start in the same column), so the reading order matches the label. Re-check the 9m review conditions with the new place.
7. **E3.** A new E3 case, or additions to an existing case, with condition facts: positive (wall 100% brick, location High Street against a mill-complex question, a weekly disco against a risk type with "With Activities", licence refused No, occupancy business hours against overnight occupation) and negative (heating radiators against open fire). Update the hash test and the README.

**Acceptance:** the full suite passes; one E3 run is not worse than run 11 and the new cases score; Nic drops the pub PDF on labs and the 12 facts of the list below map or resolve, and the facts with no question show in the new group.

The 12 facts (from the check): client address; year business established; wall construction; roof construction (2313stndroofconYN, 2313flatroofPCT, 2313flatroofconstruction); trading name; location; licence application refused and intention to transfer (Alcohol); entertainment activity, times held, per (risk type With Activities and ActivityInfo); fee charged for activity (2313entfeeYn). Occupancy was Nic's call: on 2026-11-29 he made it a positive example, so "business hours" answers overnight occupation with No.

**Build notes (2026-11-29):**
- Sub-task 1: map rule 22. The reply rule is rule 23. The rule has the examples of the plan, without the licence example: "licence application refused" and "intention to transfer" answer one declaration only together, and the rule is for one fact. Code does not prove a condition answer: a single disposition with a conversion passes, as before (Task 9l).
- Sub-task 2, deviation: the plan said that the second fact is replaced by the first. The existing check accepts a replacement only by a later fact ("Only a later fact can replace this fact"). So rule 19 marks the client address replaced by the premises address only when the client address comes first in the list of facts, and no question of the context takes the client address or the correspondence address. When the premises address comes first, today's behaviour stays. No new mechanism.
- Sub-task 3, first build: `checkMapping` had no join mechanism. Two facts on one question with the same value passed only because a single mapped disposition with any conversion passes (the gap of Task 9l), so the joined name would be unproven model text. Stopped for Nic's decision, then built with decision B.
- Sub-task 4, deviation (Nic kept it on 2026-11-29, decision A): before this task, a fact with an issue did not block Confirm. Only open decisions did, and no per-fact action existed. Now the review model has `notMapped` and `openFactIds`. Each fact with an issue and each fact of the new group has "Mark as not needed" and "Undo". The proposals of new business, adjustment, and renewal get the blocking issue `quote:open-facts`. The open facts are not in the count of open decisions, so the check still runs by itself.
- Sub-task 5: the message of an unresolved issue is "No question takes this fact." or "The model asked a question about this fact.". The review shows the model's question in its own field. The issue note of a fact with an issue names the action.
- Sub-task 6: the transcript writes the boxes at the end of the last line of the label block. The block runs down from the lower line of the pair over each adjacent line at one line pitch in the label column. Re-check of the Task 9m conditions: all refusals stay. Two new refusals: a block line with a box of its own, and two blocks that share a line. A tight list of 4 options with boxes at the midpoints of lines 1 and 2 and of lines 3 and 4 read before and is now refused (safer).
- Sub-task 7: new E3 case s8 on scheme 71616, because the pub questions are not in that scheme. Positive: a roof shape of 100% pitched against `MP_FlatRoof`, a nearest tree at 20 metres against `MP_SubsidenceTrees` (within 5 metres), and one commercial tenant against `MP_MoreThanOneBusiness`. Negative: the field `open` of the case lists `MP_Flooding` and `MP_AdjoiningPremises` against a High Street location. The scorer scores an open item as correct when the reply maps no value to it. Occupancy and an open fire have no question in scheme 71616.
- First build, open point: a fact that answers an explicit question and also settles a condition question gave two dispositions, and `checkMapping` blocked it with `many-dispositions`. Built with decision C.

**Decisions after the first build (Nic, 2026-11-29):**
- A. Keep the Confirm block on open facts (`quote:open-facts`).
- B. A provable join for sub-task 3. Rule 20 of `map-submission` tells the model: a question that asks for the proposer's name and trading name in full takes both facts, only when the context has no separate question for the trading name, each with the value "<proposer name> t/as <trading name>" and the conversion "The proposer name and the trading name joined with t/as.". `checkMapping` accepts the join only when all of these are true: exactly two mapped dispositions, of two facts, give a value with t/a, t/as, or trading as to one destination; the destination is a whole `Client.CompanyName` question; each value is exactly "<value of fact A> t/as <value of fact B>", with white space folded and "t/as" in lower case; fact A comes before fact B in the list of facts; each fact value is in a quote piece of its own fact; and neither fact has another such disposition. Code gives the value and the conversion "Code joined the proposer name and the trading name with t/as.". The join stands beside the other dispositions of each fact. Any other value with t/a, t/as, or trading as that is not the fact value gets the new blocking issue `join-value`, on any question. Order matters: code cannot tell the two roles apart by their text, so the order of the submission decides, and a reversed order is refused. Known limit: code cannot prove that fact A is a name and fact B a trading name. Scheme 71616 has a separate trading name question (`Insured_Trading_AS`), so E3 does not measure the join.
- C. One condition answer beside the direct answers of a fact (known limits: Task 9l, and O10 of the final re-review). `checkMapping` accepts one extra disposition when all of these are true: (a) it goes to a whole Yes or No or choice question; (b) its conversion is not empty and is not the gate sentence; (c) every disposition of the fact is mapped; (d) each goes to its own destination; (e) the other dispositions pass alone (one disposition, or a proven split or "of which" part), so a fact has at most one condition answer; and the fact has no gate Yes. Code checks the split and the "of which" part first, as before. Known limit (Task 9l): code cannot prove the condition step.
- C, build deviation: with only the limits a to e, 5 existing tests of T9e and Task 9m failed. A split on two choice questions with a wrong named part, and a gate Yes from a sum insured with any conversion, passed as a condition answer. A wrong value then went to the body. Three more limits keep those checks in force: no disposition of the fact names a part in its conversion; no disposition has the gate sentence, and the condition answer is not Yes beside an answer to a number question; and the condition value is not in the fact value as whole tokens, case ignored. Each limit has a test.
- C, E3: s8 now gives the roof as one fact, "Roof | Natural slate, 100% pitched", with the direct answer `MP_ConstructionRoof` Slate and the condition answer `MP_FlatRoof` No.

**Review fixes (2026-11-29):**
- R1: with two dispositions, the other one was never checked as a direct answer. A split of two choice questions with plain conversions, a wrong direct value beside a condition, and a gate in another word beside an amount passed. Now a fact with a condition answer has exactly two dispositions. The other one must be a direct answer: a text value that is the fact value or a whole-token span of the fact value, with white space folded and case ignored. No disposition of the fact may go to a number question, whatever the value. O3: the branches for a split or an "of which" part beside a condition answer could not run, so they are removed. The decision C point (e) is now "exactly one direct answer and one condition answer".
- R2 (superseded by the re-review: sub-task 6 moved to the prompt): the label block ran over each next line at label pitch, so the boxes landed on the next question. Now the pair must be at the vertical centre of the block, with as many label lines below it as above it, and the block has at most 4 lines. Else the page is not read. The measured labels read: 2 lines with the box between lines 1 and 2, and 4 lines with the box between lines 2 and 3 (412.9 to 374.8 with the box at 394.1, and 355.6 to 317.8 with the box at 336.7). A label of 298.6 to 273.4 has its box on line 2, so the box joins line 2 as before. A label of 3 lines with a box between two lines, and a pair between lines 1 and 2 of 4 lines, are now not read. They read before.
- R3: a mark "not needed" cleared the block but left the answers of the fact in the body, for example the answers of a fact with many dispositions. Now each answer and each cover date of a marked fact leaves the body and the proposal (`withoutMarked`), and the review says "This fact gives no value to the quote."
- R4: a mark holds the key of the blocking issues that it resolved (`issueKeyOf`). It counts only while the fact has the same issues. A successful "Try this unit again" drops every mark. While a unit failed, a fact that is not mapped shows in its own group "Facts that a failed unit may take", with no action for all. It does not show as a fact that no question takes. Deviation: code cannot tell which unit would take a fact, so the group is in the review, not under the failed unit.
- R5: rule 22 does not apply to a gate question. Rule 11 applies to it. O1: rule 22 says that a condition answer can stand beside a direct answer of the same fact, and that its conversion does not use the part marker.
- O2 (part): the conversion of a join says that the order of the two facts in the submission decides which name is the trading name.
- O4: s8 gives "Year built | 2015", and `MP_StateOfRepair` is an open question of the case: the negative example of rule 22. "Heating: radiators" has no open-fire question in scheme 71616.
- N1: after "Mark all as not needed", the focus moves to the group heading. A polite live region "Fact marks" says "Marked N facts as not needed." or "Took back 1 mark."

**Re-review fixes (2026-11-29):**
- Sub-task 6 moved from the layout to the prompt (coordinator's decision of 2026-11-29). R2 stayed open after the centre rule: the label block still attached the boxes to the next question on a symmetric block (a header, a label of 2 lines, and the next question at one line pitch), at a pitch just under 1.3 text heights, and on a list of 4 options. `main` read all three correctly. So `pdf-layout.ts` and its tests are again as on `main`: the boxes join the upper line of the pair, with all the conditions of Task 9m. The new refusal tests of the block rule do not pass on `main`, so none is kept. In place of the layout change, rule 11 of extract-facts tells the model to copy the tick marks "[x]" and "[ ]" exactly where the transcript writes them, also in the middle of a label that runs on to the next line. When the label goes on after the marks, the quote is the label text before the marks and the marks, and the rest of the label is a quoteMore piece (Task 9j). The reply rule is rule 12. A quote-check test shows that such a quote in pieces passes, and that the marks after the last line of the label do not.
- O5: a condition answer is refused when the condition question and the direct question share an option value, folded. Two such questions are two direct answers, not a direct answer and a step.
- O6: a condition answer is refused when a quote piece of the fact holds an amount (`hasAmount`), so a sum insured stays on the gate path of Task 9m.
- O7: the negative year of s8 is 2019, not the year 2015 of the rule 22 example.

**Final re-review (2026-11-29):**
- O9: the O6 guard refused a condition answer for any amount in a quote piece, also for "Activity | Disco, 1 per week", "Nearest tree | 20 metres from the building", and "Storeys | 2". So the disco fact could not give "With Activities", and the tree case of s8 failed. The guard now counts a money amount only (`hasMoneyAmount`): an amount with a currency sign or code next to it (£, $, €, GBP, USD, EUR), or an amount in a quote piece whose text names a sum insured, a limit, an indemnity, or a premium. The prompts do not change, so the E3 prompt hash stays `8ada4fc8…504e`.
- O10, known limit (next to the Task 9l limit of decision C): when the direct question and the condition question have different option sets, a wrong whole-word token of the fact as the direct answer passes. This is the same level of proof as the split of T9e, which checks that each part is a token of the fact value, not that it belongs to its question.
- Open point: the replacement of sub-task 2 depends on the unit. A unit cannot see whether another unit has a question of the client address. When it has one, the join keeps "replaced" over "mapped", and that question loses the answer. A required question then shows as a decision. No wrong value goes to the body.

**Dependencies:** Tasks 9j, 9k, 9m. **Files:** `worker/prompts/map-submission.ts`, `worker/prompts/extract-facts.ts`, `domain/ingest/check-mapping.ts`, `domain/ingest/pdf-layout.ts`, `ui/ingest/FactsReview.tsx`, `ui/ingest/useIngest.ts`, `eval/e3/`. **Size:** M.

#### Task 9o: Retry a failed unit once, and show the platform error code

Status: done. Merged to `main` in `775b86e6` (`fix/slice-5-unit-retry`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: built on branch `fix/slice-5-unit-retry`, not merged. Planned and agreed by Nic on 2026-11-29 ("yes build it"). No prompt changed, so the E3 hash does not change.

**Found in:** Nic's labs run of a submission on 2026-11-29. Units 1 to 4, the first batch, failed after 15.36 s, and unit 6 failed after 28 s. Units 5 and 7 to 10 then mapped. The kind was `failed`, so neither the UI nor the log gave the cause. The adapter mapped only 429 and 3040, 502 to 504 and time-outs, and the JSON Mode error to a kind.

**Decisions of Nic, 2026-11-29:**
1. Keep the platform error code. When Workers AI throws, the adapter keeps only the HTTP status and the Workers AI error code (4 digits, such as 3040 or 5007), as numbers. It never keeps, logs, or returns the error text. The act route logs `{ event, kind, status?, code? }` and gives `code` as a number field in the error body. The unit failure line adds "platform error <code>" after the reason of the kind, only when a code exists.
2. Retry a failed unit once, automatically, in the browser job runner. The model adapter still does not retry. Only the kinds `unavailable`, `rate-limited`, `failed`, and `bad-reply` get a retry. `session-ended`, `forbidden`, and `too-large` get none. The waits are spread, and the abort signal ends a wait. The retry counts in the parallel limit. If the retry also fails, the unit fails as before, and "Try this unit again" stays.

**What was built:**
- `src/worker/model.ts`: `ModelError` has `status` and `code`, numbers only. The code comes from the `code` field of the error, or from the start of the message after at most one error name, such as `AiError: 5007:` or `5007:`. Digits at another place in the message are not read, because they can be request or model text. "Error: Invalid: 2024: ..." gives no code.
- `src/worker/routes/act.ts`: the log line and the error body carry the numbers. A body has no `code` field when the error has no code.
- `src/ui/ingest/mapping-run.ts`: `mapUnits` runs the unit calls. A unit call that failed with a retry kind waits, then gets one more call. The first retry of a job waits 5 s, and each later retry of the same job waits 2 s more, up to 15 s (`UNIT_RETRY`, frozen). A batch of 4 calls again at 5, 7, 9, and 11 s. `runMapping` and `mapUnits` take other waits through the optional input `retryWaits`, which the UI tests use. The unit keeps its place in the pool during the wait. The call of the unit holds the second call, and `firstFailure` holds the first failure. The progress lists the units that wait: "Unit 3 failed. Assist tries it once more."
- `src/ui/ingest/MappingRunView.tsx`: "The model call failed after 15.369 s: platform error 5007. Its pages are not covered." A unit that got a second call also shows "The first call failed after <duration>: <reason>. Assist tried once more."
- The extract-facts call does not go through the unit runner, so it gets no retry. It stays as it was.

**Acceptance criteria:**
- [x] Tests: the code from a code field and from a message, no code when there is none, and no text in any field of the error.
- [x] Tests: the route body and the log line with and without a code.
- [x] Tests: the unit line with and without a code, and the note of the first failure.
- [x] Tests with fake timers: one retry for each retry kind, none for the other kinds, the spread waits, the cap of 15 s, the parallel limit, an abort during the wait, an abort during the first call, a job that stops during the wait, a retry that maps, a retry that fails, and a retry that gives 401.

**Review follow-ups (2026-11-30):** the wait cap of 15 s, one error name before the code, a frozen `UNIT_RETRY` with the waits as an input, and three more tests.

**Dependencies:** Task 11.
**Estimated scope:** Small.

#### Task 9p: A replacement that drops a value, a value on the first line of a wrapped label, and years since on a choice question

Status: done. Branch `fix/slice-5-task-9p`, merged to `main` on 2026-11-30 (`fccbcf32`). Sub-task 3 follows Nic's decision of 2026-11-30 (see the build notes). Found in Nic's third labs run of the Heron pub presentation (case 16837811), after Task 9n, and reported by the slice 7 session at Nic's request.

1. **A replacement must name a mapped fact.** The model marked the client address "replaced" ("the client address and the premises address are the same"), but no fact of the run gave the premises address to a question, so the risk address stayed empty. The check (`check-mapping.ts`, case "replaced") only tests that the replacing fact is later in the list. New rule: a "replaced" disposition is valid only when the replacing fact has a mapped disposition, or is itself replaced by a fact that has one (follow the chain; a loop or a chain that ends in no mapped fact is invalid). Otherwise `bad-replacement`, and the fact stays open. Tests: replaced by a mapped fact passes; replaced by a not-relevant, not-mapped, clarified, or missing fact blocks; a chain; a loop.
2. **A value on the first line of a wrapped label.** The transcript gives "Turnover (next twelve   200,000" then "months) (£):" on the next line. The model quoted the label first and the value last, so the 9j order check dropped the fact (Turnover, and two tick-box declarations). Extend extract-facts rule 11 from tick marks to any value: copy the value where the transcript writes it; when the label goes on after the value, the quote is the text up to and including the value, and the rest of the label is a quoteMore piece. Tests: the prompt text; a quote check on a synthetic wrapped label with the value on line 1 (the rule form passes, the label-then-value form is refused as today).
3. **Years since on a choice question.** "Year established at this address (yyyy) 2023" against "Number of years trading at this address?" with options 0, 1, 2, 3, 4, 5, 5+ went to Clef (45%). The "years since" derivation of T9f (`derived.ts`) applies to number questions only. Extend it: when the destination is a choice question whose options are whole numbers with at most one "N+" option above the highest number, code works out the whole years from the year to the inception date (the same reference date as the number case) and picks the option (a value above the highest number takes "N+"). Any other option set stays with Clef. Tests: 2023 at inception 2026-12-19 gives 3; a value past the top gives "5+"; a future year, a year with no inception date, and an option set with other text stay a misfit.

**Not in this task:** a trace of a successful unit retry in the UI (Nic: leave it for now). Facts that unit 2 did not map after a manual retry (business status, employees, trading name, trade, inception date): Task 9o adds the platform error code and one automatic retry; check again after it.

**Acceptance:** the full suite passes; one E3 run is not worse than run 12; Nic's next labs run maps the risk address, the turnover, and years trading 3.

**Build notes (2026-11-30):**
- Sub-task 1: `endsMapped` in `checkMapping` follows the chain of `replaced` dispositions from the replacing fact. Each fact is visited once, so a loop ends. The replacing fact must still be later in the list of facts. The message of `bad-replacement` is now "Only a later fact that a question takes can replace this fact." A mapped disposition counts by its state only. When its value later becomes a misfit, the misfit blocks by itself.
- Sub-task 2: rule 11 of extract-facts now names any value, "such as an amount or tick marks", and keeps the sentence about the tick box form. The Task 9n prompt test checks the new words. The quote-check tests with a synthetic wrapped label ("Annual takings (coming   75,500" then "year) (£):") passed before the change, as the plan expected: the rule form passes, and each label-then-value form is refused. New E3 hash `0d929292…0ba6`. E3 has not run with it.
- Sub-task 3, first build, stopped: the plan says that "years since" applies to number questions only. That is not true in the code. A `needs clarification` with "years since" on a choice question gives a misfit with the calculation (`clarifyIssue`), and `derivedOf` in `resolve.ts` calls `derive` with the option labels. The reference date is the same as for a number question. With the options 0, 1, 2, 3, 4, 5, 5+ at the inception date 2026-12-19, `derive` gave before the decision:
  - 2023: refused, `year-only-on-edge`. With a year alone the count 3 can be one too high (2 when the business started after 19 December 2023). The count minus one, 2, falls in another option, so code refuses by the rule of the T9f review (spec "Derived values", item 6). Clef then runs.
  - 2015: "5+" (11 years).
  - 2021: refused, `many-options-fit`. The label "5" and the label "5+" both hold 5.
  - 2027: refused, `after-reference`.
- Sub-task 3, Nic's decision of 2026-11-30, built:
  - With a year alone, code counts the year of the reference date less the year, the underwriter convention. The `year-only-on-edge` refusal of the review of T9f is removed, with its type value and its UI text in `useIngest.ts`. The note names the convention. A full date keeps its exact count. A year after the reference year still refuses (`after-reference`). The number question uses the same count.
  - `matchOption`: when exactly two options hold the value, one an exact number N and one "N+" with the same N, the exact number wins. Any other overlap still refuses with `many-options-fit`. The rule applies to every option set, also an age set.
  - Deviation from the plan: no new path for a choice question. The existing misfit path with the calculation already reaches `derive`. The change is in `derive` and `matchOption` only.
  - Tests on 0 to 5 and 5+ at inception 2026-12-19: 2023 gives "3", 2021 gives "5", 2020 gives "5+", 2015 gives "5+", 2027 refuses, and 20/12/2023 gives the exact count 2. The T9f band-edge test now expects the band of the convention.
  - Still unknown: whether the model gave "years since" in the labs run, or mapped "2023" as a plain misfit with no calculation. A plain misfit still goes to Clef. Nic's next labs run shows it.

**Review fixes (2026-11-30):**
- 1 (Critical): `buildReview` put each `replaced` fact in the unused group before it looked at the blocking issues. So a `bad-replacement` never reached the open facts, and Confirm stayed enabled. Now a blocking issue comes first. The fact shows under "Facts with an issue", with the model's reason ("The model's reason:", new field `reason` of `IssueFact`), counts as open, and a mark resolves it. Tests: a review test with `openFactIds`, and a UI test in `model-mapping.test.tsx` that shows the fact, the reason, and the mark. The block of Confirm itself comes from `openFacts` and `quote:open-facts`, which existing tests cover. No UI test reaches a Valid check with a model mapping, so no new test presses Confirm.
- 2 (Required): a year alone with no inception date gives no count, the new refusal `year-without-inception`, and the decision stays a misfit. Today is not used for a year alone. A full date keeps today as the reference (spec item 5). A calendar year question keeps the year itself. Two T9f review tests used a year alone with no inception date. They now use a full date.
- 3: each step of a replacement chain must name a later fact. A step back to an earlier fact ends the chain, even when that fact is mapped.
- 4: known limit, recorded in the spec: the check tests the state of the replacing fact, not that its destination is the question of the replaced fact.
- 5: rule 11 now starts "A value, such as an amount or tick marks, can stand in the middle of a label that runs on to the next line", and says that it is the one exception to rule 3. New E3 hash `867736cb…d5be`. The first-build hash `0d929292…0ba6` stays as a `not.toBe`, as the file does for each earlier hash. E3 has not run with the new hash.

#### Task 9q: Values that fit no option, a second fact with the same answer, and a copy of the review

Status: done. The review fixes are merged to `main` in `da6bbfdc` (`fix/slice-5-task-9q-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged to `main` as `bd9019e` (2026-11-30). The review fixes are built on branch `fix/slice-5-task-9q-review`, not merged. The scope changed after the first check (see "Revised scope"). New E3 hash `dea56ca4…7c54`. E3 has not run with it. Planned 2026-11-30. Nic agreed ("yes go"). Found in Nic's fourth labs run of the Heron pub presentation (case 16837811), after Task 9p, and in a review of that run that Nic pasted.

1. **A mapped value that fits no option.** Today only the platform check finds it, and the decision shows "Invalid" with no help (Signs and Property in the Open got plain numbers against "£2,500"-style options; E3 run 12 had the same slip on `MP_PROPERTYTYPE`). Code does this before the check:
   - **Money format.** When the destination is a choice question whose option labels are money amounts (a currency sign and a number, thousands separators allowed), and the mapped value is a plain number or a money amount, code picks the option whose amount is equal. The conversion names the format change. No equal amount: step 2.
   - **Misfit fallback.** Any other mapped value that fits no option of a choice question becomes a misfit (the existing misfit path: Clef, then the person), with the fact beside it, not a mapped answer.
   - **A Yes with no Yes option.** When the fact value is Yes (or the misfit value is Yes) and the option set has no Yes but has a No, the decision does not offer No: it offers only the other options, and Clef chooses among them. A No value keeps the No option.
2. **A second fact with the same answer.** Each unit gives one answer for each question, so a fact that says the same thing as the fact that answered a question gets no disposition and shows under "No question in this scheme takes these facts" (wall construction percentage, the non-standard tick, fee charged, year business established). New map-submission rule: when two facts give the same answer to one question, map both. Code accepts two facts on one question only when their values are equal (folded); different values stay a conflict as today. The review shows both facts under the question.
3. **Copy the review as text.** A button in the facts review copies a plain-text listing of every fact (label, value, quote line) with its state and question and value, and every decision with its question and state, so that a run can be compared with a case offline. It copies what the review shows, from memory only; nothing is stored.
4. **E3.** Cases for a money-option question with a plain number in the submission, and for two facts that support one question.

**Acceptance:** the full suite passes; one E3 run is not worse than run 12; Nic's next labs run shows no "Invalid" decision for a value that has an equal money option, CCTV offers only the yes options, and the supporting facts map under their questions.

**Revised scope (coordinator, 2026-11-30, after the first check stopped the build):**
- The first check found that sub-task 1 did not match the code. Signs and Property in the Open had no fact. The submission does not give them. The value that Core refused is the set default `&#163;2,500`, which `:initialise` returns as stored (the 2313 exports of labs, and the labs `:initialise` reply). The options are `£2,500` and up. So the money pick for mapped values could not remove these two "Invalid" decisions.
- 1a, new: a default with an HTML entity replaces the money pick. The money pick is dropped, because no evidence shows a need for it.
- 1b: no change. `matchChoice` already makes a mapped value that fits no option of a DropDown, a Radio, or a FileLookup a misfit. These are the only types that Core checks against options (VD:338-341). The E3 "guessed" score of `MP_PROPERTYTYPE` counts the raw reply. Code turns a value that is not an option into a misfit. Code cannot detect a guess that is an exact option.
- 1c, 2, 3, and 4 as planned. Sub-task 2 keeps the exact equality of the conflict check, with no fold.

**Build notes (2026-11-30):**
- 1a: `quoteAnswers` takes `choiceOptions` (`choiceOptionsOf(set, lookups)`). A default of a DropDown, a Radio, or a FileLookup whose lookup was read is checked against the options. When the default is not an option, and its decoded HTML entities give exactly one option, the body sends that option. The decode reads decimal and hex code points and a closed list of names, such as `&pound;` and `&amp;`. An unknown name or a code point out of range stays. Any other default goes out as before. `useIngest` passes the options to each of its three `quoteAnswers` calls, so the check, the write, the in-play filter, and the mapping run read the same defaults. The option labels in the export are plain text, so no display changed. Core request R15 records the encoded default (`docs/core-issues/r15-default-html-entity.md`).
- 1a, known limits: the before value of the proposal still shows the default as Core sent it, and the fitted default is not listed as a change, the same as a date token today. The manual form does not pass its lookups, so a FileLookup default there is not fitted. E3 does not cover defaults, so 1a has unit tests and one UI test only.
- 1c: `resolveDecisions` removes the No option from a misfit decision when the value is Yes, the options have a No option, and no Yes option (case and outer white space ignored). The part control, the Clef options, and the person's answer all use the shorter list. So Clef's No and the person's No are refused. Code never picks an option.
- 2: map rule 23 tells the model to map each fact that gives the same answer to one question. The reply rule is rule 24. `checkMapping` did not change: it already passes two facts with exactly equal answers, and keeps different answers a conflict. Check of the holes the coordinator named: each fact keeps its own disposition checks. A third fact with a joined name makes the join group 3 dispositions, so `join-value` blocks it. A gate Yes, a split part, and a condition answer keep the limits of Tasks 9m, T9e, and 9n for each fact. A replacement does not change. A marked fact gives no answer, and the other fact still gives its own. In the review, `buildReview` moves the rows of one question together on the page. Each row with the same sent value gets `sameAnswer`, and `FactRow` shows "Same answer from: <labels>".
- 3: "Copy the review as text" in the facts review. `reviewText` builds the text from the review model, the decision rows, and the marks. The click writes it with `navigator.clipboard.writeText`. A status line says "Copied the review as text." or "Assist could not copy the review. The browser refused the clipboard." Nothing is stored.
- 4: E3 s8 gains a survey summary with "Date of construction | 2019" and "Commercial tenants | 1". `MP_YearOfConstruction` and `MP_MoreThanOneBusiness` each expect two facts with the same value. The scorer marks an expected fact `shared` when another expected fact of the case names the same answer name. A shared fact has a correct value only when the reply maps the expected value there from as many facts as the case expects. The totals add `facts.shared`. The case test now allows a repeated destination only for facts with the same value. The E3 fact count is 351.
- Tests changed after the RED commit: the review-text test found the replaced "Start date" by its state, because two sample facts have that label. The E3 case test allows a repeated destination with one value. A resolve test narrows the decision kind for the type check. The E3 hash test has the new hash, and the hash `867736cb…d5be` of Task 9p stays as a `not.toBe`.

**Review fixes (2026-11-30):**
- R1 (Required): sub-task 1c hid No even when another fact mapped No to the same question. That fact's No went into the body, and the person's pick for the misfit replaced it unseen. Now a misfit fact and a fitted answer of another fact on one question are a conflict (`checkMapping`, a conflict issue with `misfit: true`). The fitted answer leaves the body. The conflict decision shows both facts and every option of the question, because the misfit fact has no value that the question takes. When the question is not in play and no gate can show it, the conflict waits with the misfit. Also, 1c hides No only when every misfit fact of the question has the value Yes and no other fact of the question gives No.
- O1: when the filter of 1c would leave no option, such as a question whose only option is No, the decision keeps every option. It does not say that the question has no options.
- N2: the copy status of the review clears when the review changes.
- Known limit: a derive issue beside a fitted answer of another fact on one number question still sends the fitted answer. The review did not name it, and it is not changed.
- No prompt changed, so the E3 hash stays `dea56ca4…7c54`.

#### Task 9r: "Of which" across two facts, years at a previous address, the risk type, and a sum insured with a gate

Status: done. The review fixes are merged to `main` in `2353fec3` (`fix/slice-5-task-9r-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged to `main` as `7275a9f` (2026-11-30). The review fixes are built on branch `fix/slice-5-task-9r-review`, not merged (see "Review fixes"). New E3 hash `d8be1ca9…2a42`. E3 has not run with it. Planned 2026-11-30. Nic agreed ("go"). Found in Nic's fifth labs run of the Heron pub presentation (case 16837811), the first with "Copy the review as text" (all mapped values visible). Against the case: about 35 values agree, 4 differ.

1. **"Of which" across two facts (code proof).** The submission gives "Unspecified Contents, Sum insured (£) 27,132" and, on the next line, "Of which electronic equipment (£) 2,000". The model gave two facts, so rule 21 (one fact) did not apply, and 2313TradeContM got 27132 (the case has 25132). Code proves a subtraction across two facts when all hold: fact B's quote (its first piece) starts with "of which" (case ignored, after white space); fact B's quote is on the line after fact A's last quote line, or on the same line after it, with no other fact's quote between them; both values are money amounts in the same currency (a bare amount takes the other's currency); B is not larger than A; the model maps A to one number question and B to another number question. Then the value of A's question must be A − B (as rule 21 and `subLimitOf` do for one fact); a value equal to A blocks with `sub-limit-value`, and the existing message applies. Map rule 21 says this also applies to two facts. Tests: the pub layout passes with 25132 and blocks with 27132; no proof for a fact B that does not start "of which", for a fact between them, for different currencies, for B > A, for B mapped to a non-number question.
2. **No "years since" for a previous address.** Code derived 2313yrstradeexpDB ("Number of years trading at a previous address?") = 3 from "Year business established 2023". Code must not work out years since for a question about a previous address: when the question text names a previous or former address, premises or location, the derivation is refused (stays a misfit for the person). Map rule: a previous-address question is answered only from an explicit statement; when the submission shows the business was established at this address in the same year as the business itself, the condition answer (rule 22) is 0. Tests: the refusal by question text; the rule text.
3. **The risk type and activity facts.** "Trade: Public House - Tenanted" gave 2313PuborWineBar = Public House, but the case has "With Activities" (a weekly disco), and the activity facts went to no question. Map rule: a fact about an activity or entertainment that the risk type options name (for example "With Activities") also maps to the risk type (rule 22 condition or direct answer), so that two different values give a conflict for the person (the existing conflict path, Task 9q). Tests: the rule text; check-mapping gives a conflict for two facts with different values on one choice question (existing behaviour, add a test if missing).
4. **A sum insured feeds both its gate and its amount question.** The Loss of Licence sum insured gave only LossOfLicenceYesNo = Yes; 2313LOL (Money, not required) got nothing, so no issue showed. Map rule 11 already says to map the amount too; make it explicit with an example. Review: when a fact has a gate Yes (the rule 11 sentence) and no disposition to a number question, the fact row shows "The amount of this fact goes to no question." as a non-blocking note. Tests: the note; the rule text.
5. **E3.** Cases for 1 (two lines: a total and an "of which" part), 3 (a trade line and an activity line against a risk type with an activities option), and 4 (a sum insured with a gate and an amount question in the same unit).

**Acceptance:** the full suite passes; one E3 run is not worse than run 13; Nic's next labs run gives 2313TradeContM 25132 (or blocks 27132), no derived value for 2313yrstradeexpDB, a conflict or "With Activities" for the risk type, and 2313LOL 100000.

**Build notes (2026-11-30):**
- Sub-task 1: `subLimitAcross` in `conversions.ts` and `subLimitsAcross` in `check-mapping.ts`. Code reads the amounts from the submission at the spans of the quotes, never from the model's text. All limits of Task 9k that apply stay: one part only, no other amount in the clause of the part, at most 3 words between the marker and the part, no word of negation, excess, or limit there, no "any one", "per item", or "per article" after the part, and no k, m, bn, %, unit, letter, minus sign, or bare year. Code gives no proof, and the behaviour before the task stays, unless all of these are true:
  - Each of the two facts has exactly one disposition, mapped to a whole number question, and the questions differ. The value of fact A is the whole. The value of fact B and of its disposition is the part.
  - The first quote piece of B and the last quote piece of A each occur at one place only, as a whole token, and the quote of each fact uses that place. Fact A is the one fact whose last piece ends nearest before B.
  - The piece of A holds no "of which" and exactly one number, the whole, with only white space after it. The line of A holds no digit before the piece.
  - Between the two pieces stand only white space, table cell borders, at most one comma, and at most one line break. So a blank line, a line of another fact, or other text gives no proof.
  - The piece of B starts with "of which", holds it once, and holds exactly one number, the part. Between the words and the part, only a currency label in brackets, such as "(£)", and a table cell border may stand. The rest of the line of B holds only white space and cell borders. The next line with text does not start with "of which", "and", "plus", or "&".
  - The two amounts have the same currency, or one has none and takes the currency of the other. At least one has a currency: a sign, a code, or a label in brackets. The part is more than 0 and less than the whole.
  - No quote piece of another fact overlaps the text from the last piece of A to the first piece of B.
- Sub-task 1, deviations: the plan allowed text between the two quotes when it is no quote of another fact. The build allows only white space, cell borders, one comma, and one line break, because unquoted text can hold another whole. The plan said "B is not larger than A". The build requires that B is less than A, as Task 9k does. A table cell border ("|") and a currency label in brackets are new allowed forms. Task 9k still refuses them inside one fact. The pub form "Of which electronic equipment (£) 2,000" needs the bracket label.
- Sub-task 1, open point: a value equal to A blocks with the message of `sub-limit-value`, "The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part.", as the plan says. The first sentence is not true for that value. A message of its own needs a decision.
- Sub-task 2: `isPreviousAddressQuestion` in `derived.ts` is true for "previous", "former", or "prior", then at most two words, then "address", "premises", "location", or "site". `derive` then refuses with the new reason `previous-address` for both calculations, and the decision stays a misfit (Clef, then the person). Rule 18 says that such a question takes an answer only from an explicit statement or as a condition answer of rule 22, with no "years since". Rule 22 says that a business that started at this address in the year that the business started takes 0 for the years at a previous address. Open point: when one fact gives "years since" for this address and the condition answer 0 for the previous address, `checkMapping` blocks the fact with `many-dispositions`, because a condition answer needs a mapped direct answer beside it. No wrong value goes to the body.
- Sub-task 3: rule 22 maps an activity fact to the risk type question when an option of that question is the same risk type with the activity, such as "With Activities". When the trade fact and the activity fact give different options, the model maps both, and the existing conflict of `checkMapping` goes to the person. Rule 14 names this as its one exception. A new test covers the conflict on a DropDown. `checkMapping` did not change.
- Sub-task 4: rule 11 has the example of a loss of licence sum insured with its gate and its amount. `buildReview` sets `noAmountQuestion` on a mapped row whose conversion is the rule 11 sentence when no disposition of the fact goes to a number question. `FactRow` and the copy of the review show "The amount of this fact goes to no question." The note does not block.
- Sub-task 5, deviation: scheme 71616 has no contents and electronic equipment questions, no risk type with activities, and no loss of licence question. New case s9 uses the wageroll questions for rule 21 (`WagerollPropertyMaintenance` 22000 and `WagerollCaretaker` 8000), and loss of rent for rule 11 (`MP_LoRYesNo` Yes and `MP_LORQ` 36000). For rule 22, E3 measures only the negative case: a disco fact does not change `MP_Trade` from Public Houses, because no option is a public house with activities. The unknown case id of two eval tests changed from `e3-s9` to `e3-s99`.
- Tests: RED commit `ffe1a12`. After it, one helper of the new check-mapping tests counts only the `sub-limit-value` of fact A, because a "£3k" part keeps the issue of Task 9k on its own question. The E3 score test counts 9 cases. The prompt test of rule 21 lost two assertions of the old text.

**Review fixes (2026-11-30):**
- C1 (Critical): a gate Yes of rule 11 on the fact of the whole or of the part turned the two-fact proof off. The whole then went to the body with no issue. Now the proof ignores one gate Yes (mapped Yes, the rule 11 sentence, a Yes or No question) on each fact. The gate check of `checkMapping` accepts the gate beside a proven whole less the part, because that value is not an amount of the fact.
- R1: a backstop. When "of which" follows the last quote piece of a fact in the submission, and code proves no subtraction, each number answer of that fact blocks with `sub-limit-value`. "Follows" means the rest of the line of the piece, or the next line with text, starts with "of which". Code checks each place of the piece in the submission. A number answer of an "of which" fact on the question of a blocked whole blocks too. So the whole never goes to the body unseen. Each probe of the review blocks: the quote of the part with no marker, no fact for the "of which" line, the same lines under two locations, and C1.
- R2: the next line with text after the part refuses the proof when it starts with a bullet, "-", "+", "&", "(", "and", "plus", or "of which", stands further right than the part, says "including", or holds an amount. The backstop then blocks the whole.
- R3: `isPreviousAddressQuestion` also takes last, old, earlier, and previously, and the nouns place of business, pub, property, shop, and unit. It decodes HTML entities and splits a camelCase name first. "previously" after the noun also counts.
- R4: rules 18 and 22 no longer give 0 for the years at a previous address. That question stays open until Nic decides. New E3 hash `d8be1ca9…2a42`. The hash `57bc484d…4099` of the first build stays as a `not.toBe`.
- O1: E3 s9 now gives "Loss of rent sum insured, each year | £40,000" and the next row "Of which outstanding debit balances | £4,000". It expects `MP_LoRYesNo` Yes, `MP_LORQ` 36000, and `MP_OutstandingDebtBalances` 4000, so E3 measures a gate beside an "of which" whole. The pairing is synthetic, because scheme 71616 has no other such questions. s9 also expects the premises postcode at `MP_InsuredAddress`, as s1 to s6 do.
- O2: the whole amount on the question of the whole has its own message: "The value is the whole amount, but the submission states an "of which" part of it right after. Take the part out, or answer the question yourself." The issue has `whole: true`.
- O3: excluded, uninsured, and not refuse the proof between the marker and the part, in one fact and in two facts. After the part in one fact, these words in its clause also refuse the proof.
- Tests: RED commit `c26d96f`. After it, one test reads the name of an issue only when the issue has one, for the type check. The tests of the first build that expected the whole in the body now expect a block.

#### Task 9s: Show the answer that puts a required question in play

Status: merged to `main` as `4b5b6b7` on 2026-11-30. Review fixes merged to `main` on 2026-11-30 (branch `fix/slice-5-task-9s-review`, `d045b880`). Planned 2026-11-30. Nic asked for it ("if this is caused by that answer we should make that link here for the user to see"). In his labs run, D4 "Employers Reference Number" (2313ERN) is Required only because 2313ERNexempt = No (mapped from "All employees … paid below PAYE threshold: No"). The decision does not say so, so the person cannot see that the ERN-exempt answer causes it.

**Build:**
1. `in-play.ts`: for each question in play that a question trigger or a page trigger shows, record the trigger: the controlling question name(s) and the answer value(s) that made the rule true, in the order Core evaluates them (VD/IVS). A question that is always visible has no trigger. A rule that code cannot evaluate gives no reason (never a guessed reason). Only conditions that are true for the current answers count; for an OR, name the branch or branches that are true; for an AND, name every condition.
2. The decision of a Required (and Invalid) question shows one line: "Shown because <question text> (<name>) is <value>." When the controlling answer came from a fact, add "from the fact <label> (line n)" with a link to the fact row; when it came from a default, say "the scheme default"; when it came from the person or Clef, say so. More than one condition: list them.
3. The line updates when the controlling answer changes (the decision goes away when the question leaves play, as today).
4. "Copy the review as text" includes the line.

**Tests:** in-play reasons for a question trigger, a page trigger, an AND, an OR with one true branch, an unknown rule (no reason), an always-visible question (no reason); the decision line for a fact, a default, a person answer; the copy text.

**Acceptance:** the full suite passes; in Nic's next labs run D4 says that it shows because 2313ERNexempt is No, from the PAYE fact.

**Build notes (2026-11-30).**
- `questionsInPlay` gives the reasons only when the caller sets `reasons: true`. `checkMapping` does not ask for them, so its loop costs no more. After the loop, code evaluates the triggers once more on the final state and keeps each condition that is true (`shownBy` on each question in play).
- A question state with a Hide trigger gets no reason. Code gives a reason only for a state that Show triggers alone write. A page state needs every page trigger to be a Show trigger that is true, because each page trigger reads the state that the trigger before it wrote (IVS:291-316). The conditions of all page triggers form one branch.
- A column with no trigger of its own takes the reason of its multi-row parent when the parent state decides, as `visibilityOf` does. A rule on any row names the first row that matches.
- `shown-because.ts` adds the question text and the source of each answer: a fact, the scheme default, the case (adjustment), the person, Clef, or code. An empty answer shows as "has no answer", with no source. When code cannot tie the value that the rule read to one source, the line names no source.
- The row line: "Shown because <question text> (<name>) is <value>, from the fact <label> (line n)." Each further true branch has its own line, "Also shown because …". The fact label is a link. It selects the fact, opens its page group, and moves the focus to its row (`show-fact.ts`).

**Deviations.**
1. `check-mapping.ts` does not change (Task 9r edits it). `useIngest` works out the reasons with its own `questionsInPlay` call on the same layers as the last pass of `checkMapping`: the defaults, the answers that `checkMapping` returns, and the answers of the person, Clef, and code. After a repeated set of hidden answers, `checkMapping` returns answers that its last pass did not hold. Then the line follows the returned answers. If the two disagree, the question can have no line. A line never names an answer that those layers do not hold.
2. Code sets the reasons after `keepDecisions`, from the current answers. A closed decision that the review keeps from an earlier render gets the current reason or none, never an earlier one.
3. A fact marked "not needed" still counts for the line, as it counts for the Required decision.
4. An Invalid decision gets its line from the current answers. Core's message can come from an earlier check.
5. `FactsReview.tsx` gets three small edits: one import, the `onShowFact` prop, and a `data-fact-id` attribute on each mapped fact row.

**Open points.**
- The manual form (no submission) shows no line on its Required and Invalid rows.
- Nic checks the D4 line in his next labs run.

**Review fixes (2026-11-30).**
- R1: of two facts that give one name different values, the body sends the first until the person picks one (`sendDraft`). `checkMapping` read the last value for its triggers, so a Required decision could disagree with the body, and the line could name the wrong fact and value. Now `checkMapping` and the reasons read the first value of each name (`firstAnswers` in `check-mapping.ts`), as the body does. While a conflict decision on a controlling question is open, no line shows.
- R2: the reasons use the answers of the body, without the facts that the person marked as not needed. A controlling value whose source code cannot name gives no line. Deviation 3 above no longer applies.
- O1: a true Show trigger with no rules shows the question always, so the question gets no line. Page triggers with no rules give no line either.
- O2: an Invalid decision shows its line only while the check that gave Core's message is for the current answers. Deviation 4 above no longer applies.
- O3: a fact with no mapped row falls back to its row in the lists of open facts (`data-issue-fact-id`). A fact with neither row gives the announcement "The fact is not shown in the review."
- N1: the default source reads "from the scheme default".
- The R2 test checks `shownBecauseOf` on the answers of `withoutMarked`. The change in `useIngest` that passes those answers has no test of its own.

#### Task 9t: Years at a previous address from two equal years, and tick marks as a value

Status: done. The review fixes are merged to `main` in `180c886b` (`fix/slice-5-task-9t-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged to `main` as `ac08085` (2026-11-30). The review fixes are built on branch `fix/slice-5-task-9t-review`, not merged. New E3 hash `ce41760e…749e`. E3 has not run with it. Planned 2026-11-30. Nic agreed ("Yes").

1. **Years at a previous address = 0, proven by code.** Nic (2026-11-30): when the business was established in the same year as it was established at this address, it has never traded at another address, so years at a previous address is 0. Code proves it; the model does not infer it (the Task 9r review removed the model rule). For a choice or number question that `isPreviousAddressQuestion` names (years at a previous address, premises, location), code gives 0 (or the option "0") as a worked-out value that the person accepts, like "years since", only when two facts give a four-digit year each, one whose label names the business's start (established, started, trading since, incorporated) and one whose label names this address (at this address, at these premises, at this location), and the two years are equal. The note names both facts. Any other case leaves the question for the person. Tests: equal years give 0; different years give nothing; one year only gives nothing; labels that do not name the start or this address give nothing.
2. **Tick marks are not a value.** In Nic's labs run the model gave the CCTV fact the value "[x] [ ]", so the yes-only list of Task 9q did not apply and Clef put "No" first. (a) extract-facts: the value of a tick-box fact is the option word that the marked box stands for (for example Yes or No from the column header), never the marks; when code cannot tell, the value is the marks and the next point applies. (b) Code: a misfit or mapped value that is only tick marks (`[x]`, `[ ]`, white space) never goes to Clef and never to the body; the decision shows the fact and all options for the person. Tests for (a) the prompt text and E3 hash, (b) the guard.

**Acceptance:** the full suite passes; Nic's next labs run gives 2313yrstradeexpDB = 0 to accept, and CCTV does not show "No" first.

**Build notes (2026-11-30):**
- Sub-task 1: `previousAddressYears` in `derived.ts`. The existing derive path already gets every fact of the run with its label (`checked.facts` in `resolveDecisions`), so no new mechanism was needed. `derivedOf` in `resolve.ts` first calls `previousAddressOf`. It applies to a misfit, a derive, or a required decision with one part, on a question that `isPreviousAddressQuestion` names, with options or a number control. The value is a derived value, preselected, and waits for the person's accept (`DERIVED_NEEDS_ACCEPT`). It never goes to the body before the accept. Code gives 0, or the option that holds 0 (`matchOption`), only when all of these are true:
  - At least one fact has a label that names the start of the business (established, started, trading since, incorporated) and no place.
  - At least one fact has a label that names the start and this address, these premises, or this location.
  - The value of each such fact is a four-digit year that a quote piece of the fact holds as a whole token, and all these years are equal.
  - No fact has a label about a previous place (`isPreviousAddressQuestion`).
  - Each fact of the decision is one of these facts.
- The note names both facts: "0 years at a previous address: the fact "<label A>" and the fact "<label B>" both give the year <year>." When code proves no 0, a misfit or a derive with a calculation keeps `previous-address`, with a new text that says when code works out 0. A required decision gets no note. An option set that does not parse refuses with its own reason, after the proof of the years.
- Sub-task 2a: rule 12 of extract-facts. The value of a tick box is the option word that the marked box stands for. The marks stay in the quote. When the model cannot tell, the value is the marks. Rule 12 is the one exception to rule 4. The reply rule is rule 13. New E3 hash `7d968709…8bb1`. The hash `d8be1ca9…2a42` of Task 9r stays as a `not.toBe`.
- Sub-task 2b: `isTickMarks` in `check-mapping.ts` is true for a value of `[x]`, `[X]`, `[ ]`, and white space only. On a choice question such a value is a misfit with every option, also when an option has the same text. On any other question it blocks with `bad-value`, so it never goes to the body. A misfit of tick marks gets no Clef call (`wantsClef`, `clefAllowed`), and the row says "The value is only tick marks, so Clef gives no proposal. Choose the option that the marked box stands for." The value is not Yes, so the yes-only filter of Task 9q keeps every option.

**Deviations:**
- Sub-task 1: the label of the address fact must also name the start of the business, as "Year established at this address" does. A label that names this address alone, such as "Years at this address", is a count, not a start year, so code does not take it. A label of the start fact must name no place at all, so "Year established at the other site" does not count.
- Sub-task 1: the plan named a choice or a number question. The build also needs one part, and a number control type for a question with no options. A text question gets no 0.
- Sub-task 1: a misfit with no calculation on such a question can also get the 0, when its fact is one of the two facts.

- Tests: RED commit `892aed1`. After it, the E3 hash test has the new hash as a `toBe`, and one resolve test reads the misfit value with `toMatchObject` for the type check.

**Open points:**
- A question about a previous address that is not required and that no fact maps to has no decision, so no 0 shows. Nic's labs run shows whether 2313yrstradeexpDB gets a decision.

**Review fixes (2026-11-30):**
- R1: the question must also ask a count of years (`asksYearCount`): its text names "year" or "years", and it is not a calendar year question (`isYearQuestion`). "What year did you leave your previous premises?" and "Annual rent at previous premises" get no 0.
- R2: the proof reads the quotes, not the labels of the model. The quote pieces of the start fact name the start and no place. The quote pieces of the address fact name the start and this address, these premises, or this location. When one quote holds the other, the two facts are one span, and code refuses. The quote pieces of each fact hold exactly one four-digit number, the fact value, so a range such as "2019 - 2023" or two years refuses. A label or a quote about a previous place refuses. The note still names the facts by their labels, so that the person can find them.
- O1: the earlier-place words also take formerly (before or after the place noun), moved from, relocated, and previously traded. The start words no longer take incorporated, because a company can be incorporated before it trades.
- O2: `isTickMarks` also takes "[]", "[  ]", "(x)", "( )", the boxes ☐, ☑, ☒ and the ticks ✓, ✔, alone or in brackets. A value of marks and words, such as "[x] Yes", is not marks only, and keeps its path.
- N1: white space alone is not tick marks. A value needs at least one mark, because an empty value keeps its own checks. The comment and this plan now say so.
- O3: rule 12 says that it also changes rules 10 and 11 for a tick box: the quote holds the label and the marks, and the value is the option word. New E3 hash `ce41760e…749e`. The hash `7d968709…8bb1` stays as a `not.toBe`.
- R3 (a tick reading that goes to the body) is not changed here. Task 9v builds Nic's decision.
- Tests: RED commit `40de781`. After it, the E3 hash test has the new hash. Nic's labs run shows whether 2313yrstradeexpDB gets a decision.

#### Task 9v: Code proves the column of a tick box

Status: done. Branch `fix/slice-5-task-9t-review`, merged to `main` on 2026-11-30 (`180c886b`). No prompt changed, so the E3 hash stays `ce41760e…749e`. Planned 2026-11-30. Nic's decision of 2026-11-30 on review point R3 of Task 9t ("Code proves the column"). Today a mapped value of a tick-box fact goes to the body when the model read the column header, such as Yes for "CCTV [x] [ ]" under a header "Yes No". Code does not check that reading.

1. **When the proof applies.** A mapped disposition of a fact whose quote pieces hold a tick box of the transcript (`[x]` or `[ ]`), when the fact value is not itself in a quote piece as a whole token, and the fact value is not tick marks only (Task 9t).
2. **The proof.** Code finds the fact's quote in the submission at one place only, and reads the line that holds its boxes. Exactly one box of the quote span is marked. Code goes up from that line, at most a fixed number of lines with text, to the nearest line with no box that holds at least two option words (Yes, No, Y, N, N/A, in any order). A page marker ends the search with no header. A blank line does not end it. A box line whose boxes do not stand under the header words refuses the proof. Each box of the quote span must stand under its own header word: the nearest word of the header line by column centre, with no other word as near, and the box overlaps that word by column. The word above the marked box is the reading.
3. **Proven.** When the reading equals the fact value (folded, with no inverse for a negative statement), the mapped values go to the body as today. The proof covers the box reading only. A condition answer or a conversion of the fact, such as "The business is not self contained [ ] [x]" to a Yes, keeps its own path.
4. **Not proven.** No header, two marks, a box between two words, a header word that is not the fact value, or a quote at more than one place: each mapped answer of the fact becomes a decision with the model's value preselected. It waits for the person's accept and never goes to the body before it. The note says "Code cannot prove which column the marked box stands for." The accept is the person's answer. Clef gets no call.
5. **Tests.** Synthetic layouts: a "Yes No" header on its own line with boxes on later lines; a wrapped label with boxes on the upper line; "No Yes"; a page break between the header and the boxes; two marks; a box between two words; a header word that is not the value; a two-column header; a negative statement with a condition answer.

**Acceptance:** the full suite passes; in Nic's next labs run, each tick-box answer either is proven or waits for his accept.

**Build notes (2026-11-30):**
- `tick-column.ts` holds `needsTickProof`, `proveTickReading`, and `isTickMarks` (moved from `check-mapping.ts`, which exports it again). Code has no real layout in the tests, because the presentations in `inputs/` are not copied.
- Fix before merge (coordinator, 2026-11-30): a real transcript in layout mode puts a blank line between rows, and the header can stand more than 10 physical lines above the last box of a block. A blank line no longer stops the header search and does not count. Only a page marker stops it. `MAX_LINES_UP` counts lines with text and is 18: a block of 6 boxes with 2-line labels needs 12, and the measure is at least 15. A box line in between must still have each box under its own option word. Tests: such a synthetic block is proven, and a page marker between the header and the box proves nothing. RED commit `351b6f0`. The line-limit test now has 20 lines between the header and the box.
- A word stands over a box when it is the nearest word of the header line by column centre, no other word is as near, it is an option word, and the box overlaps it with one column of slack on each side. Every word of the header line counts for "nearest", so a box under a label word fails.
- Each box line between the header and the fact's line must also have each box under its own option word. A text line with no box between them is allowed, such as the second line of a wrapped label.
- For a two-column header, only the boxes of the quote span count. A quote that spans both groups has two marks and fails.
- `checkMapping` compares the reading with the fact value, folded. The plan says the mapped value. A plain answer maps the fact value, so the two are the same. For a negative statement the fact value is the box reading (No), and the mapped Yes comes through its conversion. A fact with more than one answer that code cannot prove blocks with `bad-value`.
- Not proven: the answer is a misfit issue with `reading: true` and the model's value. `resolveDecisions` gives it the question's own control, no Clef call, and a derived view with `by: "model"`, `computed: null`, and the note. `DERIVED_NEEDS_ACCEPT` false does not close it. `acceptDerived` writes the answer with the source `person`, so the proposal never says that code worked it out.
- UI: the row shows the mark "Model" and the status "The model read the tick box. Code cannot prove it. Not accepted yet." The button "Accept the N values that code worked out" leaves these rows out. Edits in `DecisionRow.tsx`, `useIngest.ts`, and `FactsReview.tsx` are one or two lines each.
- Tests: RED commit `5a9fe42`. After it, the synthetic layout of the first resolve test was fixed: its boxes did not stand under the header, so the proven case failed for the layout, not for the code.

- Merge with main (Tasks 9u, 9w, 18d review), 2026-11-30: a tick reading has a derived view, so `conventionFor` gives it no convention, and a test checks it. "Accept the N values that code worked out" counts the of-which decisions and leaves the tick readings out. "Copy the review as text" called a tick reading "worked out by code". It now says "(the model's reading, not proven by code)" and copies the state of the row. RED commit `7f9c140`.

**Order proof (follow-up, branch `fix/slice-5-tick-order`, 2026-11-30):**
- Regression in Nic's labs run of a real pub presentation: 10 tick-box answers that mapped before became "The model read the tick box. Code cannot prove it."
- Cause, confirmed on the real file with the real pdf.js read and layout (a local check, not committed). The column header is one text item "Yes No". The PDF spreads the two words over the two box columns, but the transcript writes the item with one space. In one failing block the header words start at columns 124 and 128, and the boxes at 125 and 131. So "No" ends left of its box, and the position proof finds no word over the second box.
- Nic's direction: prove by order as well as by position. When the nearest header line above (the same search as before) holds exactly N option words, in any order, and each box line from the header down to the fact's line, that line included, has exactly N boxes, box i stands for option word i from left to right. The fact's line has exactly one marked box. Either proof is enough. A line with another count of boxes, two marks, or a header with another count of option words stays not proven.
- `readByOrder` in `tick-column.ts` runs only when the position proof refuses. A refusal keeps the reason of the position proof.
- Real file (25 box lines, each with 2 boxes and 1 mark, each line taken as its own quote): before, 0 proven, 4 `not-under-word`, 9 `other-block`, 8 `quote-place`, 4 `no-header`. After, 13 proven, 8 `quote-place`, 4 `no-header`. The 8 `quote-place` lines are 4 pairs of equal lines on the same page, so a quote of the line alone is at two places. The 4 `no-header` lines stand at the top of a page with no header line on that page.
- Two earlier refusals change. A box between two header words, with the same count of boxes as option words, is now proven by order. The test of a box line of another header now has 3 boxes on that line. RED commit `d7cd772`.

**Follow-up 2 (branch `fix/slice-5-tick-proof-more`, 2026-11-30):**
- After the order proof, Nic's pub run still had 4 tick readings that code could not prove. A local check on the real file (the real pdf.js read and layout, not committed, deleted after) confirmed three causes. It recorded counts and reason codes only.
- **Quote at two places.** The disclosure block repeats for the proposer and for a director on one page, so 4 box lines are equal to 4 other box lines. Rule: when the quote is at more than one place, code finds each place and reads each one. When each place gives a proven reading (by position or by order) and all readings are the same word, the reading is proven. One place not proven, or two different words, refuses with `quote-place`. The finder gives the first place and a count. Code masks the first piece of each place found (the same offsets) and finds the next place. Each step must find one place less.
- **No header across a page break.** The header "Yes No" is the last body line of a page. After it come 5 footer lines, each on 7 of the 8 pages, then the page marker, then the box rows. Rule: the header search crosses exactly one page marker when each line with text between the last box line and the marker, and between the marker and the header, is a repeated page line. A repeated page line has text, with white space folded and each run of digits as "#", on at least 3 pages. So "Page 4 of 8" and "Page 5 of 8" match. A box line on the page of the header, a second marker, or any other line refuses with `no-header`. Across the marker only the order proof applies, because the columns of two pages can differ. No line between the header and the marker is allowed too, so the earlier test "proves nothing across a page break" now has a line that is not repeated.
- **Quote of one piece over more lines.** On the real file, a 4-line label with its boxes on the second line is proven when the model gives the 4 lines as 4 quote pieces. As one piece over 4 lines, the span holds line breaks, and code refused it with `box-count`. Code did not use the first line of the quote. Rule: code reads the one line of the piece that holds boxes. A piece over two box lines still refuses with `box-count`.
- Real file (25 box lines, each with 2 boxes and 1 mark, each line taken as its own quote): before, 13 proven, 8 `quote-place`, 4 `no-header`. After, 25 proven. Each reading is the option word in the order of the marked box. The 4-line label as one piece: before `box-count`, after proven.
- An earlier test changes: a quote at two places that give the same reading is now proven. RED commit `cae0b55`.

**Open points:**
- A header word "Y" or "N" proves only a fact value "Y" or "N". A fact value "Yes" under "Y" waits for the person.
- Nic checks a real layout in his next labs run. When a real block needs more than 18 lines with text, the reading waits for the person.

#### Task 9u: Scheme conventions

Status: done. Merged to `main` in `53af5b90` (`feat/slice-5-conventions`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: built on branch `feat/slice-5-conventions`, not merged. Planned 2026-11-30. Nic (2026-11-30): "If we can work out a pattern for Heron's approach let's keep it in decision but pre-fill it like it's a Clef store." Conventions live in a data lookup on the scheme ("we could use a lookup on the scheme easily"). Build and test against a local file first; wire the lookup to the environment last, so Nic can test on labs without uploading the lookup.

**What a convention is.** A row of scheme configuration: a question name, a value, a condition, and a basis. It holds no case or client data. Example: `2313AgeBuildDB`, `Post 1850`, condition `no-answer`, basis "Heron pattern: Post 1850 on 2 of 2 pub cases with no year built".

**Behaviour.**
1. After the mapping and the scheme defaults, for each question in play that has no answer (no fact, no default, no person or Clef answer) and a convention row whose condition holds, the decision is prefilled with the convention value, like a Clef choice: not accepted, shown as "Convention: <value>" with the basis, and never sent until the person accepts it. A fact, a default, or the person's answer always wins over a convention; a convention never overwrites an answer.
2. The value must be an exact option of the question for a choice question (after the HTML entity rule of Task 9q), or valid for its control type; otherwise the row is ignored and the source note counts it as "convention rows not used".
3. Conditions in this task: `no-answer` only. The format leaves room for more (for example a condition on another question's value) later.
4. Required, Invalid and misfit decisions can be prefilled; a conflict decision never is.
5. "Accept the N choices Clef made" does not accept conventions; a separate "Accept the N conventions" button does, so the person sees the two kinds apart. Each prefilled decision keeps its own accept.
6. The source row in the context lists "Conventions: <source>, N rows" (the local file or the lookup name).
7. "Copy the review as text" names the convention and its basis.

**Sources.**
- `ConventionSource` interface: `rows(env, schemeId) -> ConventionRow[] | null`.
- **Local file (now):** `ss-assist-app/dev-conventions/<schemeId>.json` (an array of rows), read only in a dev build (`import.meta.env.DEV`); it is not in a production bundle. It is committed: it holds scheme configuration only.
- **Scheme lookup (later, last step):** a data lookup on the scheme named `AssistConventions` with columns `Question`, `Value`, `Condition`, `Basis`, read through the existing lookup reader. Built behind the same interface, off until Nic switches it on per environment.

**First rows (2313, from the two pub cases; the larger Heron pull refines them):** `2313AgeBuildDB` Post 1850; `2313grillesYN` No; `2313shuttYN` No; `CCTVRecord` No; `CCTVOffsite` No; `2313yrstradeexpDB` 0. Not as conventions: wageroll (a placeholder 1.00, not a value), ERN exempt (Nic keeps it flagged), Scores on the Doors (varies between cases).

**Tests:** prefill on a Required decision with no answer; no prefill when a fact, a default, the person or Clef answered; a value that is not an option is ignored and counted; the separate accept button; the accepted value goes to the body, an unaccepted one does not; the local source is not read in a production build (a test of the gate); the lookup source parses the four columns (fake lookup reply); copy text.

**Acceptance:** the full suite passes; on labs with a dev build, Nic's pub drop shows "Convention: Post 1850" on building age, not accepted, with the basis.

**Build notes (2026-11-30):**
- `domain/ingest/conventions.ts`: `parseConventionRows` (the local file), `conventionRowsOfLookup` (the lookup), `checkConventions` (the rows against the set), and `conventionFor` (the prefill of one decision). `resolveDecisions` takes `conventions` and `defaults` and sets `convention` on each decision. `acceptConvention` writes the value with the new answer source `convention`. `closedOf` counts it, so an accepted convention closes the decision with the source `convention`.
- `ui/ingest/convention-sources.ts`: `ConventionSource`, the local file source, the scheme lookup source, and `conventionSourceFor`. `useIngest` reads the source after the question set, and a failed read gives no conventions. The draft, the check body, the Shown because line, and the quote proposal ("Scheme convention") treat an accepted convention as a decided answer.
- The row: the note "Convention: <value>. Basis: <basis>", the state "Convention. Not accepted yet.", a dashed option with the mark "Convention", or an Accept button ("Accept the convention <value>") for a text, number, date, or tick control. Enter on the row accepts it. "Accept the N conventions" accepts every open convention.
- `dev-conventions/2313.json` holds the six first rows. Each value is an exact option of the 2313 labs set export of 2026-11-29.
- The bundle: a `pnpm build` without the flag has no row (no "Heron pattern" or `2313AgeBuildDB` in `dist/`). With the flag in the environment, or in `.env.local`, the build has a chunk `2313-<hash>.js` with the rows.
- Tests: RED commit `7802a34`. After it, one test set of `conventions.test.ts` changed the control type `Date` to `DatePicker`, because `Date` is not a date type of Assist.

**Deviations:**
1. The gate of the local file is the build-time flag `VITE_ASSIST_LOCAL_CONVENTIONS` (`1` turns it on), not `import.meta.env.DEV`. Nic serves a local `pnpm build` with wrangler, where `DEV` is false. The spec says how to turn it on.
2. The lookup name is `AssistConventions <schemeId>`, not `AssistConventions`. A data lookup belongs to the account, not to a scheme (`DataLookupsApi/Models/DataLookup.cs:41-42`). The columns are read by position, because the lookup reader keeps no column names.
3. `rows(env, schemeId)` gives `{ name, path, rows, bad }` or null, so that the source row can name the source and count the bad lookup rows.
4. A decision with a Clef proposal or a derived value gets no convention, at any score. The value of Clef or of code comes from the submission. A Required or Invalid decision gets no Clef call, so the rule affects only a misfit.
5. A convention applies only to a decision with one part whose name is the question name. A composite question or a row of a multi-row question gets none.
6. A second row for the same question makes both rows not used.

**Open points:**
- Nic's acceptance run on labs with a local build and the flag.
- `2313yrstradeexpDB` 0 is a convention, as planned. The review R4 of Task 9r keeps the question open until Nic decides. The convention shows the value, not accepted, so Nic still decides on each case.
- `copy-to-workers.sh` copies `dev-conventions/`, because git tracks it. The Workers build has no flag, so the bundle holds no row.
- The scheme lookup source has no UI test. Nic switches it on per environment in `LOOKUP_CONVENTION_ENVIRONMENTS` after the lookup exists.

#### Task 9w: A blocked "of which" whole becomes a decision with the remainder to accept

Status: done. Branch `fix/slice-5-task-9w`, merged to `main` on 2026-11-30 (`f49bf024`). Planned 2026-11-30. Nic agreed ("yes build it"). In Nic's labs run, the contents fact "Unspecified Contents … Sum insured (£) 27,132" showed under "Facts with an issue" with "The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part." The row named neither the question (2313TradeContM), nor the model's value, nor the part, and its only action, "Mark as not needed", would drop the contents value with no decision (the question is not required). The proof was refused only because the next text line is the page footer, which holds numbers (Task 9r review R2).

**Build:**
1. When a number answer of a fact is blocked by `sub-limit-value` (the Task 9r backstop or the whole-equals-A case), the review does not show the fact as a fact with an issue. It gives a decision on the question of the whole: the question name and text, the whole amount from the submission, the model's value, and the reason.
2. When the fact right after the whole is an "of which" part with one amount in the same currency (or a bare amount), and the part is smaller than the whole, the decision preselects whole − part as a value worked out by code, not accepted, with the note "<whole> less the "of which" part <part> (<part fact label>, line n) = <value>. Code could not prove the layout, so accept it or enter another value." The value goes to the body only after the person accepts it.
3. When no such part is found, the decision shows the number field empty, with the whole amount and the reason; the person enters the value.
4. A fact whose number answer is blocked this way never offers "Mark as not needed".
5. "Copy the review as text" shows the decision and its note.

**Tests:** the pub layout with a footer after the part (decision with 25,132 preselected; nothing in the body before accept; accepted value in the body); no part (empty field); a part in another currency or larger than the whole (empty field); no "Mark as not needed" on the blocked fact; copy text.

**Acceptance:** the full suite passes; Nic's labs run shows a decision on 2313TradeContM with 25,132 to accept.

**Build notes (2026-11-30):**
- The existing mechanism of a value worked out by code fits, so no new mechanism was added. The new decision kind `of-which` ("Of which") uses `DerivedView`, `acceptDerived`, and `DERIVED_NEEDS_ACCEPT`, as "years since" does. The value is preselected, waits for the accept, and goes to the body only from the draft.
- `check-mapping.ts`: `subLimitsAcross` gives an `OfWhichBlock` for each disposition that it blocks, the backstop included. The issue `sub-limit-value` carries it as `ofWhich`. The block holds the model's value, the whole amount, and the offered remainder with the part, the fact of the part, and the line of its quote. `conversions.ts`: `wholeAmountAt` and `ofWhichRemainder` read the amounts from the submission at the spans of the quotes.
- `resolve.ts` makes a decision of each `sub-limit-value` with `ofWhich`. A `sub-limit-value` of the one-fact check of Task 9k stays a fact with an issue. `review.ts` counts the issue as a decision, so the fact is not under "Facts with an issue" and gets no mark.
- The row notes: the reason, "Amount in the submission: <whole>. Value from the model: <value>.", and the note of the calculation, or "Code found no "of which" part to take out. Enter the value." The copy of the review holds them.
- Tests: `src/ui/ingest/of-which-decision.test.ts`, 12 tests.

**Deviations:**
- Code offers the remainder only when the blocked answer is the one number answer of the fact of the whole, and when the last piece of the whole and the first piece of the part are each at one place of the submission. The whole amount shows only when that piece holds exactly one number and is at one place.
- A part with a currency against a whole with none gives no offer. The plan allows the part to have no currency, and says nothing about the other case.
- When the two-fact proof of Task 9r held and the model gave another value, the note says "Code proved the layout from the submission, so accept it or enter another value." The plan text says that code could not prove it, which is not true then.
- A fact of the whole with a gate Yes beside it shows its gate row only. The row of the blocked answer, with the model's value, does not show, because that value does not go to the body.
- An answer of the "of which" fact on the question of the whole joins the same decision.
- A number field shows no value in its input. As for "years since" on a number question, the row says "Worked out by code. Not accepted yet." with the note, and Enter or "Accept the N values that code worked out" accepts it.
- The test of "no Mark as not needed" is on the review model: the fact is in none of the lists that show the mark. No render test.

#### Task 9x: A value on the first line of a wrapped label, the worked-out number in its box, and neutral convention texts

Status: done. Branch `fix/slice-5-task-9x`, merged to `main` on 2026-11-30 (`ccfa4fda`). Planned 2026-11-30. Nic: build it; hold all merges until he says.

1. **Quote fold for a value on line 1 of a wrapped label.** In Nic's labs run the model dropped 12 facts. Each is a label that wraps to a second line, with its value on the first line: the transcript has "Year business established   2023" then "(yyyy):"; the model quoted "Year business established (yyyy): 2023" (the whole label, then the value). The quote check refuses it, because the text is not in that order. Code accepts this one reorder as a fold that it proves: the quote (or one quote piece) equals, after the existing white-space and colon folds, "<A> <B> <V>" where the submission has a line "<A> <gap> <V>" and the next line with text "<B>" (or B over two lines at most), V is the last item of line A's text (after a column gap), and nothing else of either line is left out or moved. Optional punctuation the model adds between B and V (":" or ": ") is the existing colon fold. The fact's location is the span from A to V. Tests: the pub forms ("Year business established 2023" / "(yyyy):", "Turnover (next twelve 200,000" / "months) (£):", "All employees (inc. LOSC, No" / "trainees, apprentices) paid" / "below PAYE threshold:", "Loss of Licence" ... "Sum insured (£) 100,000" across lines), refusals (V not on line A, a word of A or B left out, two values on line A, B not the next text line).
2. **The worked-out number shows in its box.** A worked-out value on a number question (years since, of-which remainder) shows in the number input before acceptance, marked as not accepted; editing it is the person's own value. Today the box stays empty and only the note shows the value.
3. **Neutral convention texts.** Nic: users must not see the name of another product. The basis texts in `dev-conventions/2313.json` name no product: for example "Convention for this scheme: building age is taken as Post 1850 when the submission does not state it." Add a test that no convention basis in `dev-conventions/` contains a product name from a small deny list (Heron).

**Acceptance:** the full suite passes; one E3 run; Nic's next labs run drops none of the 12 facts, shows 25,132 in the contents box, and shows no product name.

**Build notes (2026-11-30):**
- Sub-task 1: `wrappedLabels` in `facts.ts` lists each place of the fold once for each finder, at the first need, by its folded text. A line is a first line when it has exactly two parts after a column gap: A and V. B is the next line with text, or the next two lines with text, each with one part. The keys are "A B V", and "A B: V" when B does not end with a colon. A quote of one piece that is not in the text matches when it equals a key. In a quote in pieces, the places of the fold join the places of the piece. A place of the fold gives the span from A to V, and the next piece starts after the end of B. The order rules and the window of Tasks 9j and 9k do not change.
- Sub-task 2: `TextControl` in `DecisionRow.tsx` shows a preselected derived value in a number box while the answer is empty, with the class `decision-row__input--clef` (dashed), the mark "Derived", and the Accept button "Accept the value that code worked out, <value>". The answer stays empty. An edit gives the person's value. The accept is the existing `acceptClef` path of the row.
- Sub-task 3: `dev-conventions/2313.json` holds the five rows from the 2313 data (coordinator, 2026-11-30): `2313yrstradeexpDB` 0, `2313grillesYN` No, `2313shuttYN` No, `2313AgeBuildDB` Post 1850, `2313SontheDDB` Not yet assessed. The rows `CCTVRecord` (mixed data) and `CCTVOffsite` (the scheme default is already No) are removed. "Not yet assessed" is an exact option of `2313SontheDDB` in the labs set export of 2026-11-29. Each basis starts "Convention for this scheme: " and gives the count of recent cases.
- Nic's decision of 2026-11-30, added to this task: `dev-conventions/7452.json` (professional indemnity, 5 rows) and `dev-conventions/15070.json` (household, 3 rows), from the stored final answers of recent cases, and `dev-conventions/README.md`. The local source already read any `<schemeId>.json`. A test now reads both files and checks that a longer file name such as `17452.json` does not match 7452.
- Tests: RED commits `be1a6b1` (11 failed of 152 in the four files) and `d104998` (1 failed of 8). The product-name test reads every file of `dev-conventions/` with `import.meta.glob`. It is in `src/ui/ingest/convention-sources.test.ts`, not in the domain tests, because `domain/imports.test.ts` refuses a glob of a folder outside `src/domain`.
- Timing: the 9j test (200,000 places of the first piece, no fit) took about 200 ms before and about 215 ms after, alone on a loaded machine, against the limit of 300 ms. A new test with 50,000 places of the fold and no fit takes about 130 ms.

**Deviations:**
- The tick-mark test of Task 9n changed. "Have you had any losses in the last 5 years? [ ] [x]" against the line "Have you had any losses in the        [ ] [x]" and the next line "last 5 years?" is now accepted as one quote. It is the same reorder, and the plan names a tick-box declaration as a pub form. The same quote in pieces stays refused.
- The test of Task 9p "refuses the value after the last line of the label" changed for the same reason: the one-piece form is now accepted. Its two forms in pieces stay refused.
- Known limit: B can be one or two lines, so a label that wraps over three lines can match with its third line left out. A test records it. The value still stands on the first line of the label.
- A dropped colon is refused: "Year business established (yyyy) 2019" does not match when B is "(yyyy):".
- A next line with a column gap holds another column, so it is never B. A first line with more than one column gap is never A.
- The plan names the product deny list "(Heron)". The test also denies "Acturis".
- The worked-out number shows in a number box only. A text or date box keeps its earlier form.
- The plan asks for one E3 run. The coordinator said not to run E3. No prompt changed.

#### Task 9y: A gate answer on a lookup question

Status: done. Branch `fix/slice-5-gate-lookup-answer`, merged to `main` on 2026-11-30 (`c2028178`).

**Bug fix.** In Nic's labs run on scheme 7452, D1 was a gate on `PITrade`, a FileLookup question. About 25 facts waited for it. Nic answered "Architects". D1 then showed "Answered by you", but it still listed the facts as waiting. A new decision, "Invalid: PITrade", showed "This question is required for PITrade", and the mapped count went only from 2 to 3.

**Cause.** The answer was not lost. `checkMapping` read it, the in-play check showed the questions, and the held answers went to the body. A test with a synthetic FileLookup gate proved this. Two faults of the review hid the result:
1. The check runs by itself only when no decision is open. So the last result was the check from before the answer, and it called `PITrade` required. After the answer, the gate decision left the current list, so no decision held the name `PITrade` any more. `resolveDecisions` then made an "Invalid" decision from that old message, and the gate row showed the same message.
2. `buildReview` hid each fact of a decision, also of a closed gate decision. The answer of a gate goes to the gate question, not to the questions of its facts. So the released facts were not counted as mapped and did not show. The gate row also kept its note "Waiting for this answer".

**Fix.**
- `dry-run.ts`: `withoutAnsweredSince` removes the message of each question that the person answered after the check, with a value other than the value that the check sent. `useIngest` applies it to the result that gives the review decisions and their messages. A row of the manual form keeps an old message with the time of its check, as before. The check keeps the answers that it sent, in memory only.
- `review.ts`: a closed gate decision does not hold its facts. Each fact shows as the check places it: mapped, not in play, or with an issue.
- `useIngest`: a closed gate decision has no note "Waiting for this answer".

**Tests:** `src/ui/ingest/model-mapping.test.tsx`, "releases the answer that waits for a FileLookup gate, and shows no message of an earlier check for the gate". `src/domain/quote/dry-run.test.ts`, `withoutAnsweredSince`, 4 tests.

**Open points:**
- The real triggers on a FileLookup question test the label with `EQUAL` and the data type String, as the 7452 trigger does. `findGate` asks for a gate only on an `EQUAL` rule. A `LOOKUP_EQUAL` rule, which Core also matches as `EQUAL` on the answer, gives no gate decision. One exported set has two such rules. This task does not change that.
- A message whose own answer did not change stays, also when another answer changed. Code cannot tell whether that change affects it.

#### Task 9z: Done decisions in their own group, and no repeated fact rows

Status: done. Branch `feat/slice-5-done-group`, merged to `main` on 2026-11-30 (`e6c52903`). Planned 2026-11-30. Nic: "cleaner layout is probably the answer". When the person answers or accepts a decision, the decision stays in the list (so that the numbers D1, D2 ... do not change), and the fact that it settled also shows under its question in "Mapped facts", so the same fact shows twice and the list looks duplicated.

**Build:**
1. The decisions list shows open decisions first. Decisions that are closed (answered by the person, accepted from Clef, a convention, or a worked-out value) move to a group "Done" at the end of the decisions, collapsed by default, one line each: the number, the question text and name, the value, and who gave it ("you", "Clef", "convention", "worked out by code"). Expanding a line shows the full decision row, so the person can change it; a changed decision that becomes open again moves back to the open list. The numbers never change.
2. "Mapped facts": a fact whose value came from a closed decision shows a short line "<label>: <value>, from D<n>" (a link to the decision) instead of the full fact row with its quote. A fact that the mapping mapped by itself keeps the full row.
3. Counts in the summary and the "N decisions open" line count open decisions only; the Done group shows its own count.
4. Keyboard: Up and Down move between open decisions; the Done group is reached with Tab. Focus stays on the decision row after an answer until the row moves; then focus moves to the next open decision.
5. "Copy the review as text" lists the open decisions, then the done decisions with their values and sources.

**Tests:** answering a decision moves it to Done with the same number; reopening moves it back; the mapped fact shows the short "from D<n>" line, not a second full row; counts; focus after an answer; copy text.

**Acceptance:** the full suite passes; on Nic's next pub run, an answered decision shows once in Done and its fact once under Mapped facts as "from D<n>".

**Build notes (2026-11-30):**
- `buildReview` gives each page group a list `decided` of the facts whose value came from a closed decision. The value is the closed answer, with the option label. `FactsReview` shows the open list (`Open decisions`), then a native `<details>` "Done: N decisions" with one nested `<details>` for each closed decision. The summary of each is the one line. The full `DecisionRow` is inside it. `focusId` opens each closed `<details>` above a row before it moves the focus, so the "from D<n>" link and other links reach a row in Done.
- A row in Done gets no Up or Down handler. Enter on it does nothing, because the accept refuses a closed decision.

**Deviations:**
- A row whose text, number, date, or drop-down control has the focus keeps its place until the focus leaves the row. Without this, the first typed character closes a text decision and moves the row away from the cursor. The plan said that the focus stays on the row until the row moves. A button, a tick box, Enter, or Accept moves the row at once.
- The focus moves only when the focus was in the row that moved and is now lost. A row that opens again takes the focus in its new place. The polite live region of the review (aria-label "Fact marks") says "D<n> moved to Done." or "D<n> is open again." No new live region.
- A gate gives no value to its facts, so its facts get no "from D<n>" line. They stay out of "Mapped facts", as before. A split fact keeps its rows, as before.
- The short lines count as mapped facts, in the summary and in the count of each page.
- The line of a done decision reads "D<n> <question text> (<name>): <value> (<source>)". The copy of the review has a section "Done" with these lines, after the open decisions, and "- <label>: <value>, from D<n>." under the page of each fact.
- One test of Task 10, "accepts the choices Clef made", now sorts the decision names by number, because the accepted rows stand after the open rows.

**Found, not changed:** in the sample, an answer to the required YearBuilt also closes the Invalid decision that the last check gave for YearBuilt. Done then shows two rows for one question. This comes from `resolveDecisions`, not from the layout.

#### Task 9ab: Accepted values put questions out of play

Status: done. Branch `fix/slice-5-accepted-in-play`, merged to `main` on 2026-11-30 (`6545970c`). Found in Nic's labs run on scheme 2313.

**Symptoms.**
1. Nic accepted the worked-out value 3 on `2313yearstradingatthisaddress`. D17 "Invalid: PrevExperience" with Core's message "This question is required for PrevExperience" stayed. The trigger shows `PrevExperience` when the answer EQUALs 0, with the data type Decimal. An empty answer reads as 0.
2. Nic accepted the convention "Not yet assessed" on `2313SontheDDB`. The decision for `SOTDDetails` stayed.

**Cause of symptom 1.** The check runs by itself only when no decision is open. So the last result was the check from before the accept, and it called `PrevExperience` required. The accepted value put `PrevExperience` out of play. So `checkMapping` gave no Required decision for it, and `resolveDecisions` made an Invalid decision from the old message. `withoutAnsweredSince` (Task 9y) removes only the message of a question that the person answered. It keeps the message of a question that left play because another answer changed.

**Hypotheses that the tests rejected.**
- The accepted values reach the in-play check. `decided` in `useIngest` holds the sources `person`, `clef`, `derived`, and `convention`, and `checkMapping` reads them.
- The data lookup column has no effect. Core reads no data lookup for a Decimal rule (`IsDecimalMatch`, RES:378-416). VD sets `TestLookup`, but only `IsLookupMatch` reads it. `rule-match.ts` does the same.

**Symptom 2 is Core's behaviour, not a fault.** Core reads an answer that is not a number as 0 (RES:380-384). The 2313 trigger Decimal EQUAL 0 on `2313SontheDDB` is true for "Not yet assessed", and also for "Exempt" and the three Scotland options. So `SOTDDetails` stays in play, and Core asks for it. The Shown because line names the value "Not yet assessed" from the convention. Nic decides whether the scheme trigger must change.

**Fix.** `dry-run.ts`: `withoutLeftPlay` removes the message of a question that left play since the check. The local in-play check must put the question in play, or possibly in play, for the answers that the check sent, and out of play for the current answers. When code called the question not in play also for the sent answers, the message of Core stays. `useIngest` applies it after `withoutAnsweredSince`. The current answers are the layers of the Shown because line: the defaults, the first answer of each name of the facts that the person did not mark as not needed, and the decided answers.

**Tests:** RED commit `73c3b86d`. `src/domain/ingest/accepted-in-play.test.ts`: 3 `checkMapping` tests (the rejected hypothesis 1, and a choice that is not a number), 4 `withoutLeftPlay` tests. `src/ui/ingest/model-mapping.test.tsx`: "shows no decision for a question that an answer put out of play since the last check".

**Open points:**
- Nic checks D17 in his next labs run on 2313.
- The manual form keeps an old message with the time of its check, as before.

#### Task 18f: A bundle drop (several files and the broker's email)

Status: done. Branch `feat/slice-5-bundle-drop`, merged to `main` on 2026-11-30 (`e2a9a757`). Planned 2026-11-30. Nic: "let's get a bundle drop going". With the architects' form (Heron case 16846058) all form pages now read, but the inception date, the limit of indemnity, the largest contract and the claims details are in the other documents of the submission (the broker's email and a signed claims statement), which Assist does not read. A Heron case arrives as a bundle: the converted email (.msg), the proposal or market presentation, and other attachments.

**Build:**
1. **Drop several files at once.** The drop accepts several files in one action (file picker with `multiple`, and a drop of several files), up to a total size limit. Accepted kinds: .txt, .md, .pdf, .docx (as today), plus .eml and .msg. An unknown kind is listed as "not read" with its name, and the others still read.
2. **Email.** A .eml is parsed in the browser (MIME: headers From, To, Cc, Date, Subject; the text/plain body, or the text/html body as text; attachments). A .msg (Outlook, CFB/OLE) is parsed in the browser with a tolerant reader: a stream that cannot be read is skipped, never fatal (real Heron .msg files have a damaged entry). It reads the transport headers, the subject, the plain or HTML body, and the attachments (name and bytes). No new dependency unless it is small and maintained; a hand-written CFB reader is acceptable (it is about 150 lines). Attachments of an email become files of the bundle (one level deep; an attached email is read the same way, one more level at most).
3. **One transcript with file sections.** The transcript of a bundle is each file in order (the email first, then its attachments in their order, then the other dropped files), each under a header line "File <n>: <name>" that code writes. Line numbers in the review stay global to the transcript; the review shows the file name beside the line ("line 12 of 16846058-email.eml"). A quote never spans two files (the quote check refuses a match that crosses a file header). Duplicate files (same bytes) are read once and listed once.
4. **Sources.** The context shows one source row per file, with its own note (pages read, form field values, not read), and a bundle row with the totals.
5. **Size.** The total text goes through the existing slicing and coverage rules; if the bundle is too large for the model, Assist says so and lists the files, never truncates silently.
6. **Privacy.** Nothing is stored; the files stay in memory as today.

**Tests:** synthetic .eml (plain, HTML, with a PDF attachment); a synthetic .msg built in the test (a small CFB with the needed streams) and one with a damaged stream; a bundle of three files (headers, order, global lines, file name in the review); a quote that would cross a file header is refused; duplicate files; an unknown kind; the size limit.

**Acceptance:** the full suite passes; Nic drops the case 16846058 bundle (the email, the proposal form, the claims statement) and the review shows the inception date and the limit of indemnity with quotes from the email.

**Build notes (2026-11-30):**
- `domain/ingest/mime.ts` reads a .eml file: RFC 5322 headers with unfolding, RFC 6532 UTF-8 header values, RFC 2045 Content-Type, base64, and quoted-printable, RFC 2046 multipart and message/rfc822, RFC 2047 encoded words, RFC 2183 Content-Disposition, and RFC 2231 parameters. The plain body comes first. With no plain body, the HTML body becomes text: each block on its own line, a column gap after each table cell, and entities decoded after the tags are removed.
- `domain/ingest/cfb.ts` reads a CFB file (MS-CFB 2.1 to 2.6) with a DataView. `domain/ingest/msg.ts` reads a .msg file (MS-OXMSG 2.1.3 and 2.2.2, tags of MS-OXPROPS): 007D, 0037, 1000, 1013, and each `__attach_version1.0_#N` with 3701 (binary, or an embedded message 000D), 3707, and 3704. Types 001F, 001E, and 0102. It is a port of the reference script `msg2eml.py`. A stream whose chain gives fewer bytes than its size cannot be read. The reader skips it and reads the rest.
- `domain/ingest/file-bundle.ts` writes the transcript and finds the files again from the text (`fileSections`). `ui/ingest/read-bundle.ts` reads the dropped files in the order of the plan.
- `quoteLocator` in `facts.ts` finds a quote in the body of each file alone, in the order of the files. So a quote and its pieces never cross a header. A span in a bundle has the name of its file, and the review shows "line 12 of 16846058-email.eml" with the global line. The fact row, the lists of the review, the "Shown because" line, the decision quotes, and the copy of the review use it.
- Tests: RED commit `58718f4` (12 failed of 231 in 10 files: 4 test files did not load). A synthetic .msg is built in the test (`test/cfb-fixture.ts`), with streams in the mini stream and in normal sectors, an embedded message, and damaged streams.
- The local check of the real Heron .msg (counts only, nothing printed or kept): 80 streams, none unreadable by this reader. Headers found: From yes, To yes, Subject yes, Cc no, Date no. Body 2,253 characters. 5 attachments: 1 .png and 4 .pdf.

**Deviations:**
- The vision model reads no page of a bundle. A PDF of a bundle with pages not read keeps the block of each page, and its row names the pages. The plan does not say. Vision runs for a drop of one PDF, as before.
- A bundle has no original file. The attach uploads the transcript of the bundle, with the file headers, as `submission-bundle.txt`. The plan does not say.
- The transcript of an email has a line "Attachments: <names>" after the headers, so the model sees which files the email holds.
- A file that code did not read has no header and no number in the transcript. Its source row says why.
- The quote finder knows a bundle from the text alone: a text that starts with "File 1: ". A quote never holds the text of a header. A bundle whose file holds a line that reads as the next header, after a blank line, is refused, so that code never splits a file wrongly.
- In a bundle, the first file with a fit gives the spans, under any fold. The count of places adds the places of each file.
- The total size limit is 30 MiB, three times the limit of one conversion. Each PDF or DOCX keeps the 10 MiB limit. The plan names no value.
- One file that is not an email reads as before. The refusal "Drop one submission at a time." is gone.
- An email attached to an attached email is listed as not read.
- The note "too large for the model" of the mapping lists each file of a bundle with its count of characters.
- The .msg reader reads an HTML body in the charset of its meta tag, else windows-1252, as the reference script does. It reads no other date than the transport headers, so the real file gives no Date line.

**Open points:**
- Nic decides whether the vision model reads the pages not read of a PDF in a bundle, such as a scanned claims statement.
- Nic decides what the attach uploads for a bundle: the transcript, each original file, or the email only.
- Nic's acceptance run with the case 16846058 bundle.

#### Task 18g: vision for the unread pages of a PDF in a bundle

Status: done. Branch `feat/slice-5-bundle-vision`, merged to `main` on 2026-11-30 (`3f583ddc`). Nic decided on 2026-11-30: a PDF in a bundle must get the same vision read of its pages not read as a PDF dropped alone. No page may be skipped silently. This closes the first open point of Task 18f.

**Build:**
1. **Same job for each PDF.** Each PDF of a bundle, dropped or attached to an email, gets the detection of Task 18b and the vision job of Task 18c: the same limits, the same call time limit, the same reply check, and the same failure reasons.
2. **Text in its file section.** The text of each page read goes into the section of its file, at the place of the page, under the vision page header. A quote stays inside its file section, and the quote check refuses a match that crosses a file header, as in Task 18f.
3. **File and page.** The note of the pages not read names the file and the page of each line, for example "claims-statement.pdf page 2". A page that the vision model could not read shows as not read with its reason. The source row of each PDF names its pages read by the vision model, its pages not checked, and its pages not read. The "Read from an image" mark names the file and the page.
4. **A single PDF drop** behaves as before.

**Tests:** a bundle of an email and two PDF files, each with a page not read: the text of each page in its own section, the file and the page of each read, the vision pages at their place in the whole transcript, the file rows. A page that the model could not read stays not read, with its file, and keeps its block. At most 2 pages at one time over the whole bundle, with the progress of each page of each file. A reply with a line that reads as the next file header. The character limit of the whole bundle. The request holds no file name and no page number. `readBundle` keeps the file of a PDF with pages not read. The note lines, the source row, and the mark title with the file name.

**Acceptance:** the full suite passes. Nic drops the case 16846058 bundle with a scanned claims statement, and the note names each page of the statement as read or not read.

**Build notes (2026-11-30):**
- `readUnreadPages` in `ui/ingest/page-vision-run.ts` takes a bundle too. For a bundle, it runs the job of a single PDF (`readPdfPages`) for each PDF file with a page not read, one file after the other. So at most 2 pages of the bundle go at one time. The job of a file runs on the text of its section (`fileSections`), and its result goes back into that section.
- The character limit of the job of a file is the limit of the submission less the text of the other files. A page whose text would take the bundle past the limit stays not read with `too-long`.
- After the merge of a file, code finds the file sections again. When they differ, a line of the vision text reads as a file header. The text of that file stays as it was, and each page that the vision model read stays not read with the new failure `file-header`.
- `PageRead`, `VisionPage`, and `VisionMark` have an optional `file`. A `BundleFile` has `original` and `visionPages`. `readBundle` keeps the file of a PDF with pages not read only. `useIngest.ts` does not change: `wantsVision` is true for a bundle with such a PDF.
- Tests: RED commit `9793c546` (13 failed of 173 in 4 files).

**Deviations:**
- A PDF of a bundle with pages not read now stays in memory with the submission, as the file of a single PDF does. The attach still uploads the transcript of the bundle only.
- The vision pages of a bundle run one file after the other, not all pages of the bundle in one pool. The limit of 2 pages at one time holds, but the last page of one file and the first page of the next file do not go together.
- With the person's own answers ("by hand"), no page of a bundle goes to the vision model, as for a single PDF.

#### Task 9aa: Accept each answer of a fact with several answers

Status: done. Branch `feat/slice-5-answer-picks`, merged to `main` on 2026-11-30 (`5c64c35f`). Planned 2026-11-30, from Nic's need of 2026-11-30. A fact with more than one disposition that code cannot prove shows under "Facts with an issue" with the `many-dispositions` message, and blocks Confirm. Example: "Number of bedrooms let 0" maps to "Are there any guestrooms available to let?" = No and to a number of rooms = 0. Decision C of Task 9n refuses it, because one answer goes to a number question. The person can only mark the fact as not needed, which drops both answers, or comment.

**Build:**
1. When every disposition of such a fact is mapped, the fact becomes a decision of the new kind "Answers" (`answers`). The decision lists each proposed answer as its own row: the question text and name, the model's value, and the conversion.
2. No answer of the fact goes to the body until the person accepts it. An accepted answer goes to the draft with the source "person".
3. Each row has "Accept" and "Not this". The decision has "Accept all" for the rows that the person can accept.
4. A row whose question is not in play shows "Not in play" and has no Accept. It does not keep the decision open. When a later answer puts the question in play, the row opens again.
5. A row whose value fits no option of its choice question shows the question's own control in place of Accept, with the options of the question. Any other issue of a row, such as a bad form, also shows the control with the fixed issue text. A row with no question in the set has "Not this" only.
6. The decision closes when the person accepted or declined each open row. It then moves to Done (Task 9z), and its fact shows "from D<n>" with the accepted answers. "Undo" on a row takes back its accept or its "Not this".
7. The fact no longer shows under "Facts with an issue". A required decision on the question of an open row does not show, because the row asks it. After "Not this", the required decision shows again.
8. A fact with more than one disposition where one disposition is not mapped stays a fact with an issue, as today. A mark "not needed" works as today.
9. "Copy the review as text" lists each answer of the decision with its question, its value, and its state.

**Tests:** the bedrooms example gives one Answers decision with two rows and nothing in the body; Accept of one row puts that answer in the draft with the source person; "Not this" and Accept of all rows close the decision; a row whose question is not in play has no Accept and does not keep the decision open; a row with a value that fits no option shows the options; no fact under "Facts with an issue"; a required decision of an open row waits; the review text; the row in the UI with Accept, "Not this", and Accept all.

**Acceptance:** the full suite passes; `pnpm build` passes; on Nic's next pub run, the bedrooms fact shows as one Answers decision with two rows to accept.

**Build notes (2026-11-30):**
- `check-mapping.ts`: when every disposition of the fact (a proven join aside) is mapped, the issue `many-dispositions` carries `picks`. Each pick holds the answer name, the question, the model's value, the conversion, the answers that an accept sends, a state (`offer`, `choose`, `not-in-play`, `blocked`), and the fixed issue text. Each disposition goes through the checks of a mapped answer, but its issue and its answers do not go to the lists. After the in-play loop, a pick whose question is not in play gets `not-in-play`. A tick reading that code cannot prove (Task 9v) is an `offer` of the model's value with the Task 9v note. A cover date is `blocked`.
- `resolve.ts`: the new kind `answers` with `picks`. The key of a pick is the fact, the answer name, and the model's value. `acceptPick`, `acceptAllPicks`, and `undoPick` change the draft. The declines are a set of pick keys in `useIngest`, in memory only, and `resolveDecisions` takes them as `declined`. A successful "Try this unit again" clears them, as it clears the marks.
- `review.ts`: the fact of an open Answers decision shows in no other group. A closed one gives the line "<label>: <name> = <value>, ..., from D<n>". With no accepted answer, the fact gives no line. `keepDecisions` keeps a closed Answers decision that left the list with its last closed state, because the declines are not in the draft.
- UI: `DecisionRow` shows each answer in a group "Answer to <name>" with Accept, "Not this", or Undo, and "Accept all N answers" for the decision. The open line counts "fact with answers".

**Deviations:**
- The plan said that only a value that fits no option shows the control. Any other issue of an answer, such as a bad form or a join, also shows the control with the fixed issue text, so that the person can still give a value.
- Five existing tests changed. Four "of which" tests of one fact in `check-mapping.test.ts` now find the blocked amount as a `choose` answer with the issue text, and check that no answer of the fact goes to the body. The review test of Task 9n gives f3 a mapped and a "not relevant" disposition, so that f3 stays a fact with an issue for the mark tests.
- No render test of the whole review. The row test covers the controls, and the domain tests cover the draft, the decision, and the review model.

**Dependencies:** Tasks 9n, 9q, 9z. **Files:** `domain/ingest/check-mapping.ts`, `domain/ingest/resolve.ts`, `domain/ingest/review.ts`, `ui/ingest/useIngest.ts`, `ui/ingest/DecisionRow.tsx`, `ui/ingest/FactsReview.tsx`, `ui/ingest/review-text.ts`. **Size:** M.

#### Task 9ac: Collapse the review when it is done, and tick marks as the value of a wrapped label

Status: done. Branch `feat/slice-5-review-collapse`, merged to `main` on 2026-11-30 (`11a69d62`). Planned 2026-11-30. Nic: "Can we get more collapse in these sections please it's annoying to navigate when you're done getting it valid".

**Build:**
1. **Groups that fold.** Each group below the decisions has a native `<details>` with a `<summary>` header: "Facts with an issue", "No question in this scheme takes these facts", "Facts that a failed unit may take", "Mapped facts" (its pages stay nested), and "Not relevant and replaced". The summary gives the group name and the counts, for example "No question in this scheme takes these facts (27, 27 marked)". A group starts open when a fact in it needs the person (an open fact). Else it starts collapsed. The counts update live. When the person resolves the last open fact of a group, the group stays as it is until the review is built again, so it does not close under the cursor. A new mapping applies the rule again.
2. **A marked fact is one line:** "<label> <value>: not needed · Undo · Show in the submission", not a full card.
3. **The note of dropped facts** folds to "N facts dropped", collapsed, with the text and the list inside.
4. **Keyboard and screen readers:** each summary is focusable, and the counts are in the summary text.
5. **Quote fold (Task 9x follow-up).** In Nic's pub run, code dropped a fact with a label over two lines and two tick boxes on the first line: "<label start>   [ ]   [x]", then "<label end>". The fold of Task 9x needs exactly two column parts on the first line. The fold now takes a run of parts that hold only tick marks, separated only by column gaps, as one value V. The quote writes V with a single space between the marks ("[ ] [x]"). The quote forms "A B V" and "A … B V" pass.

**Tests:** the measured layout passes, in one piece and in two pieces. Three parts that are not all marks refuse. Marks with a word between them refuse. In the UI: a group with an open fact starts open, the mapped facts and the unused facts start collapsed, the counts change after a mark, the group stays open after its last mark, a marked fact is one line, a summary link opens its group, a new mapping collapses a group that the person opened, and the note of dropped facts is "1 fact dropped" and collapsed.

**Acceptance:** the full suite passes. On Nic's next pub run, the groups with no open fact are collapsed, and the fact with the two tick boxes is not dropped.

**Build notes (2026-11-30):**
- `ReviewGroup` in `FactsReview.tsx` holds the section, the details, and a summary with the group heading `<h3>` and the counts. The region and heading names stay the group names, so the summary links and earlier tests find them. The group keeps the open state of its first render. FactsReview mounts each group again when the mapping object of the review changes, which a new mapping or a retry of a unit does.
- `groupCounts` gives "(N)", or "(N, M marked)" when the person marked some facts. "Mapped facts" counts the mapped facts of the summary. "Not relevant and replaced" counts its rows.
- `IssueFact` has a new field `value`, the value that the model gave the fact, for the one line.
- `wrappedLabels` in `facts.ts`: a first line with A and two or more value parts is a first line only when each value part holds only tick marks (`MARK_PART`, the marks of `isTickMarks`). V is the parts joined with single spaces, and the span ends at the last mark. A second map holds the form in two pieces: the first piece is A, the second is "B V" or "B: V". Only a quote of exactly two pieces takes it. The first span is from A to V, and the second span is B.
- Tests: RED commit `6c53de9b` (12 failed of 156 in the two files, of which 2 were the timing tests under load). The timing tests of Task 9j and 9x pass alone, with the same times before and after the change.

**Deviations:**
- The form "A … B V" in two pieces is new, also for a value that is not marks. Task 9x refused it. The test of Task 9n "refuses them in pieces" now accepts the two pieces "Have you had any losses in the" and "last 5 years? [ ] [x]". Other splits stay refused.
- A marked fact no longer shows "This fact gives no value to the quote.". The text "not needed" on its line says the same. Three tests of Task 9n changed for the one line.
- The counts omit "0 marked": a group with no mark shows "(N)".

#### Task 9ad: review duplicates, cover field labels, in-play rows

Status: done. Branch `feat/slice-5-review-duplicates`, merged to `main` on 2026-11-30 (`9a097e41`). Nic's pub run (scheme 2313) and a bundle run showed five defects in the review and its copy as text.

**What and why:**
1. **Duplicate facts.** The one extract-facts call gave some facts twice: the same quote at the same line, with the same value. `readExtract` kept both, so each copy was mapped and shown, and each mapped copy said "Same answer from: <its own label>". `mergeSameFacts` (`facts.ts`) now keeps the first fact of each set of copies, before the units map the facts. So no disposition names a removed id. A copy has the same value, with white space folded, and the same span of each quote piece (`submissionLocator`). A quote that fits at more than one place stays, because code cannot prove one place. The first label stays. The extract call counts the copies in `merged`. The "Same answer from" list names each label once and never the fact of its own row.
2. **Empty question label.** A fact mapped to a cover date showed "Question: ." `questionOf` (`review.ts`) gave no question for a cover destination. It now finds the question of control type InceptionDate or ExpiryDate, as `checkMapping` does. With no such question, the row shows `COVER_FIELD_LABELS`: "Inception date" or "Expiry date". The UI row and the copy both read `questionText`.
3. **Mapped and "Not in play" together.** A split fact with one part in play and one part not in play showed a mapped row and a "Not in play" row. A split fact now shows one "Not in play" row only when no part is in play and no open decision holds the fact. A "Replaced" disposition beside a mapped one is already a blocking `many-dispositions` issue, so it needs no change.
4. **Repeated "Shown because".** A rule can test one answer more than once, and the triggers of a page form one branch. `shownBecauseOf` (`shown-because.ts`) now removes a repeat of a condition (same name, value, and source) in a branch, and a repeat of a branch, in order.
5. **Copy as text.** The copy now has a "Sources" section after the summary: each file of a bundle with its number, its parent email, its characters, and its not-read reason or pages not read; one file with its pages not read; the extract counts (given, kept, dropped, merged); and each failed unit with its pages. A "Dropped facts" section at the end lists each fact dropped at the quote check. Each unused fact also shows its value, so two facts of one quote can be told apart.

**Files:** `facts.ts`, `review.ts`, `shown-because.ts`, `mapping-run.ts`, `review-text.ts`, `FactsReview.tsx`.

**Tests:** `mergeSameFacts`: copies merge with the first label, different values stay, a quote at two places stays, two places stay, a quote not in the text stays. `readExtract` merges a copy and counts it. `buildReview`: a split fact with one part in play has no "Not in play" row, a split fact with no part in play has one, and a cover date names its field. `shownBecauseOf` names a repeated condition and a repeated branch once. `reviewText` copies the bundle files, the extract counts, a failed unit, the dropped facts, the pages not read of one file, and the value of an unused fact.

**Deviations:**
- The test of the review of T9e "shows the part in play as a row, and the other part as not in play" changed. It expected both rows. Defect 3 asks for the mapped row only.
- In the bundle run, the four "Attachment" rows under "Not relevant" were four facts. The copy did not show their values. When the values are the same, the merge removes the copies. When each has its own value, such as one file name each, they are four facts and stay. The copy now shows the value of each.

#### Task 9ae: collapsed model calls and grouped context sources

Status: done. Branch `feat/slice-5-collapse-calls-and-sources`, merged to `main` on 2026-11-30 (`16daf771`). Nic: the model calls take a lot of space with 10 or more units, and "our context panel isn't matching designs with allowing the info there to be seen if needed (i.e. behind a collapsed view)".

**Build:**
1. **Model calls fold.** The "Model calls" part of "How the model mapped the submission" is a native `<details>` with the Task 9ac classes. The summary is one line, for example "Model calls: 12 calls, 4 retried, 0 failed, 4 min 12 s of model time in all". The calls are the rows of the list. "Retried" counts the units with a second call. "Failed" counts the units whose last call failed. The time is the sum of the durations of all calls, with the first call of each retried unit. Units run in parallel, so the sum is more than the wall time. The section starts open only when a unit failed for good. It keeps the open state of its first render. The list inside does not change.
2. **Context groups.** `ContextPart` shows the main sources as cards, as before. `groupSources` folds the data lookups that a job reads one by one (path `/datalookups/<id>`) into one collapsed row, "N data lookups read, last read HH:MM:SS". Open, the row lists the same cards. A group takes the place of its first source. A kind with one source stays a card. A source with a note stays a card, because a note can tell a problem. A part not read is never in a group. The list of the lookups of an account (`/datalookups/`) and the lookups of an export (`/datalookups/{id}`) are one source each and stay cards.
3. **Bundle files stay cards.** The bundle row and each file are main sources. A file with no text has a "Not read" note, so it must stay visible. No file of a bundle folds.

All pages that use `ContextPart` get the groups: ingestion, rules view, export, import, and a proposal without a scheme row. The scheme row, the case context, and the find panel have no source of a grouped kind, so they do not change. The copy of the review as text does not read the UI state, so it stays complete.

**Files:** `MappingRunView.tsx`, `ContextPart.tsx`, `parts.css`.

**Tests:** `callsSummary` counts the calls, the retried units, the failed units, and the time, with minutes and singular words. The section starts collapsed with the summary visible and the retry line inside, opens on a click, and starts open when a unit failed. `groupSources` folds three lookups at the place of the first, keeps one lookup as a card, keeps a lookup with a note visible, and does not fold the account list or the export lookups. `ContextPart` shows the group collapsed with the count and the newest read time, and keeps the main sources and the parts not read visible.

**Deviations:**
- A failed Clef call has no row in the list, so "failed" does not count it. Its decision shows the failure.
- A failed extract call gives no review and no list, so it cannot open the section.

#### Task 9af: Sources open to their content, read on demand

Status: done. Branch `feat/slice-5-source-viewers`, merged to `main` on 2026-12-01 (`1f0a159a`). Nic still checks it in the UI. Nic on Task 9ae: "If we display something in there then the data context it refers to needs to be easily searchable and viewable for it to be useful context!" The design brief says each source "opens in place, so the person can check it" (`design/PROMPT-loop-workspace.md:37-41`). Today a `Source` holds a summary only (`src/domain/proposal.ts:8`), so a card of the generic `SourceRow` cannot show what was read. Nic, 2026-12-01: some lookups are huge, so Assist must not hold the content in memory. It reads data only when the person needs it.

**Facts from Core** (`../SchemeServe.Core/SchemeServe.DataLookupsApi`):
- `GET /datalookups/{id}?Size=&Skip=` gives one page of rows (`Controllers/DataLookupsController.cs:105-128`). With no query string, Core sends up to 100,000 rows (`Models/DataLookupPageOptions.cs:9-10`), so Assist always sends `Size` and `Skip`.
- `GET /datalookups/{id}/column/{column}/contains/{value}` searches one column on the server (`DataLookupsController.cs:203-240`), with `AllowPartialMatch` and `IgnoreCase` (`Models/DataLookupOptions.cs:7-10`). Assist does not use it (Nic, 2026-12-01, option A):
  - It matches the start of a value only: `LIKE '{value}%'` (`DAL/DataLookupDb.cs:215`).
  - It has no paging. It gives every row that matches (`DataLookupDb.cs:243`), so a short search can read a whole large lookup.
  - It puts the text into the SQL with no parameter (`DataLookupDb.cs:215`, `:219`). The only check refuses `]` (`BLL/DataLookupService.cs:187-189`).
  - The API client refuses `%` in the route part (`src/client/api.ts`, `UNSAFE_ROUTE`), so encoded text cannot go in the route.
  - A Core request covers a paged, parameterised contains search. The coordinator files it.
- The paged read has no stable row order. Core orders a page by the `OrderBy` column or by a `ROW_NUMBER` with no defined order (`DataLookupDb.cs:143-170`), so two pages can give one row twice and miss another.
- The list item and the lookup have `RowCount` (`Models/DataLookup.cs:57`, `:77`).

**Build:**
1. **Read on open, drop on close.** A card of `SourceRow` whose kind Assist can show gets a "Show" control. Open, it reads the source again from its `path` and `environment`, with the session of the page, one page at a time, and shows it in place. "More" reads the next page. Close drops the data from React state. The `Source` type and the job storage do not change, and no content goes to browser storage.
2. **Viewers by kind.** A data lookup: a table of 50 rows with its columns, and "More". Any other kind that the generic `SourceRow` shows today: find each kind that the pages produce (ingestion, rules view, export, import, proposal) and give it a viewer only when one page of it is small and the read is a GET that Assist already makes. List the kinds left with no viewer in the build notes. The case and scheme rows (`CaseSourceRow`, `SchemeSourceRow`) and the submission already open, so they do not change.
3. **Size first.** Each card shows its size before it opens, as today. A lookup shows its row count. A source never opens in full when it has more than one page.
4. **Search.**
   - A search box at the top of the Context list filters the cards and the 9ae groups by name, id and path. It reads no data. A group with a match opens.
   - In an open viewer, a filter box filters only the rows of the pages already read, and sends no request. Its text says so, for example "Filters the 50 rows read so far." Blank text shows all the rows read. (Nic, 2026-12-01: no server column search. See "Facts from Core".)
   - No search reads the content of a source that is not open.
5. **Errors.** A failed read shows the reason in the card and a "Try again" control. A read never goes to another environment. A stale session follows the existing session-ended path.

**Acceptance criteria:**
- [x] No content read for a viewer is kept after its card closes, and none goes to browser storage.
- [x] A lookup read always sends `Size` and `Skip`. "More" sends the next `Skip`.
- [x] The filter of an open viewer filters only the rows read so far, says so, and sends no request.
- [x] The viewer says that "More" can show a row twice or miss a row.
- [x] A source of another environment is not read. The card says why.
- [x] The top search filters cards and groups by name, id and path, opens a group with a match, and sends no request.
- [x] A failed read shows its reason and can try again.
- [x] Tests fake `fetch`. No SchemeServe call from tests. Synthetic data only.
- [ ] Nic: on the ingestion page of scheme 2313, open a data lookup in the group, page through it, and filter the rows read.

**Verification:** `pnpm typecheck`, `pnpm test`, `pnpm build`.
**Dependencies:** Task 9ae.
**Files likely touched:** `src/ui/parts/SourceRow.tsx`, `src/ui/ContextPart.tsx`, a new `src/client/datalookup-rows.ts` or the existing lookup client, new viewer components under `src/ui/parts/`, `src/ui/parts.css`.
**Estimated scope:** Medium.

**Build notes (2026-12-01):**
- Files: `src/client/data-lookups.ts` (`readLookupPage`, `readLookupListPage`, `VIEW_PAGE_SIZE` 50), `src/ui/parts/source-reader.tsx` (the reader context and `viewerOf`), `src/ui/parts/SourceViewer.tsx`, `src/ui/parts/SourceRow.tsx`, `src/ui/ContextPart.tsx`, `src/ui/LoopWorkspace.tsx` (the provider around the Context panel), `src/ui/parts.css`. Tests: `src/client/lookup-pages.test.ts`, `src/ui/source-viewer.test.tsx`.
- The reader is a React context. `LoopWorkspace` gives it the session, `fetch`, and the session-ended path of the page. A page with no reader shows no "Show" control.
- The viewer reads only when the environment of the source is the environment of the session. Otherwise the card says "Assist reads this source only in a session on <source env>. This session is on <session env>." and sends no request.
- The viewer is mounted only while the card is open. "Hide" unmounts it, so its pages go. The next "Show" reads from the first page again.
- Source kinds by page, and the viewers:

  | Page | Source (path) | Viewer |
  |------|---------------|--------|
  | Ingestion | Data lookup (`/datalookups/<id>`), alone or in the 9ae group | Yes: a table of 50 rows a page, with "More" |
  | Ingestion | Conventions from the scheme lookup (`/datalookups/<id>`) | Yes, the same table |
  | Ingestion | Conventions from a local file (`dev-conventions/<id>.json`) | No: no API read |
  | Ingestion | Submission and bundle files (local) | No change: the submission already opens |
  | Ingestion | Question set (`/questionsets/<id>`) | No: one large GET with no paging |
  | Ingestion | Scheme defaults (`/quote/schemes/<id>:initialise`) | No: not a plain GET |
  | Ingestion | Answers of the case (`/cases/caserecords/<id>/answers`) | No: case data, which the case context already shows |
  | Rules view | Rules (`/rules/...`) | No: one GET with no paging, and the view shows each rule |
  | Rules view | Published set (`/questionsets/scheme/<id>/published`) | No: one large GET with no paging |
  | Rules view | Insurers (`/insurers/{id}`) | No: a summary of many reads |
  | Rules view | Endorsement library, document templates | No: full records, and no list view yet |
  | Rules view | Case record of the rule test | No: case data, which the rule test already shows |
  | Export | Scheme, question set, rules, endorsements, templates, insurers of the scheme | No: as above |
  | Export | Lookups of the account (`/datalookups`) | Yes: one page of 50 ids and names, with "More" |
  | Export | Lookups that the set and the rules name (`/datalookups/{id}`), template files (`/documenttemplates/{id}`) | No: a summary of many reads |
  | Import | Bundle (local) | No: no API read |
  | Import | Lookups of the account (`/datalookups/`) | Yes, the same list |
  | Import | Insurers of the account (`/insurers/`) | No: full records, and no list view yet |
  | Import | Columns of lookups (`/datalookups/{id}?Size=1`) | No: a summary of many reads |
  | Proposal | Scheme and question set, as the scheme row | No change: `SchemeSourceRow` |
  | Proposal | User (`/users/self`) | No: one record of the signed-in user, which the proposal already uses |
  | Compare | The two set reads | No: one large GET each, with no paging |

- The filter of the lookup viewer matches any column. The filter of the list viewer matches the id and the name.
- The top search shows only when the panel has no scheme row and has at least one source. A part not read and a note stay visible during a search. A group keeps only its sources that match and starts open. With no match, the list says "No source matches."
- The top search remounts a group when the search starts or ends. An open viewer in that group then closes, and its rows go.
- Review (2026-12-01, approved with fixes, branch `feat/slice-5-source-viewers`):
  - A 401 that comes after "Hide" still calls the session-ended path.
  - A `StaleSessionError` shows "The session ended or changed." when the viewer is still open. App gives a new session a new `LoopWorkspace` (`key={identity.revision}`), so a session change unmounts the viewer.
  - A viewer keeps at most 1,000 rows (20 pages). At the cap, "More" goes and the card says "Assist keeps at most 1,000 rows. Hide and show again to start over."
  - "More" goes when the last page gave fewer than 50 rows, or none, even when the count of Core says more.
  - The Show and Hide control has the name "Show <source name>" or "Hide <source name>". Each viewer table has the source name. The count line and "Reading…" are in a `role="status"` region.
  - A regression test shows that a reply of an earlier open does not show after "Hide" and a new "Show".

**Deviations:**
- No server column search (Nic, 2026-12-01, option A). See "Facts from Core".
- The RED commit of the UI tests bound a token with `token-access`. A guard test refuses that import in UI code, so the implementation commit opens the test session with `openCookieSession`, as the other UI tests do.

#### Task 18c: Vision model for PDF pages that are not read

Status: done. Branch `feat/slice-5-vision-pages`, merged to `main` on 2026-11-28. Nic still checks the note texts and the marks in the UI with a real PDF.

**More decisions of Nic, 2026-11-28, during the build:** a full scan goes to the vision model. The drop text says that an image of each page that Assist cannot read goes to the vision model. The marks show on every quote from a vision page. A vision page that code could not check against a known state of each box shows "Not checked". The check allows the short groups and symbols of normal form text: a currency sign or `%`, 1 to 3 ASCII digits, or 1 or 2 ASCII letters other than x and v in brackets, and `°`, `©`, `®`, and the fraction slash.

**Reviews.** Five reviews of the reply check found ways to get a false "read". Each was fixed: a count in place of the order, extra and stray marks, label words, line splits, and mark forms. The last fix is an allowlist. The fifth review found no Required point.

**Left for later (fifth review).** A group of more than 3 characters inside, such as `[ x  ]` or `(tick)`, is not counted. The exempt groups `(o)`, `(y)`, and `[ok]` can show a selection. Bracket pairs other than `[]` and `()`, such as `{x}` or `【x】`, are not counted. Each of these gives a false "read" only with an extra mark beside the canonical marks of every text-layer box.

**Decisions of Nic, 2026-11-28:**
1. Only the pages that the transcript marks "not read" go to the vision model, as decided on 2026-11-27.
2. A page with the reason `no-text`, such as a scan, also goes to the vision model. Code cannot check its reply against a text layer, so the source row and the review say that code could not check the page.
3. The transcript holds the vision text of a page under a page header that says the vision model read it. Each fact whose quote is on such a page shows a "read from an image" marker in the review.
4. The vision calls start when the PDF is dropped, with no click, at most 2 pages at a time. The note of the pages not read shows the progress of each page.

**Description:** Nic asked for this task on 2026-11-27, after a labs test of a real broker presentation. Send each PDF page that the transcript marks "not read" to a Workers AI vision model, through the one model adapter. The browser renders the page to an image. The model gives the text of the page, with a state for each tick box.

The spike of 2026-11-27 showed these results:
- `@cf/meta/llama-4-scout-17b-16e-instruct` read the ticks, the labels, and the table cells of a synthetic page correctly.
- It dropped the option "None" from both tick lists.
- It took 30 to 80 seconds per page with a JSON schema.
- The image goes in as a data URI.

So the text layer must check each reply. The option words of a page are in the text layer even when the boxes cannot be placed. Code checks that the reply gives a state for every option word of the page, "None" included. A page whose reply misses an option stays not read.

Decide first, from the labs presentation and E3: vision for not-read pages only, as decided on 2026-11-27, or vision for every page. Some common inline "[ ] Yes [x] No" rows now give `column-shift`, so their pages need this task.

**Acceptance criteria:**
- [x] With a fake binding: a page that reads, a reply that misses an option, a reply that does not parse, and a model error.
- [x] The page image goes to the Worker for one request only. Nothing is logged or stored.
- [x] E3 has a synthetic not-read page, and the vision result for it is recorded in `docs/model-results.md`.

**Dependencies:** Task 18b.
**Estimated scope:** Large.

#### Task 18d: PDF form fields

Status: done. The review fixes are merged to `main` in `f0afbc51` (`fix/slice-5-task-18d-review`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged to `main` as `7d24c9b`. Review fixes on branch `fix/slice-5-task-18d-review`, not merged. Planned 2026-11-30. Nic agreed ("yes"). Found with Heron case 16846058 (scheme 7452, architects' professional indemnity): the broker's proposal form is a fillable PDF. Its page text holds only the labels; the 97 filled answers (of 141 fields: 103 text, 37 buttons, 1 signature) are AcroForm widget values. Assist reads only the page text, so the model found no facts and the review said "The model found no facts", which is misleading. A second form of the case has 45 filled fields of 245.

**Build:**
1. **Read the fields.** `pdf-text.ts` reads `page.getAnnotations()` for each page that has widgets (pdf.js; cite the pdf.js API used). For each Widget with a value: a text field (`Tx`, also a choice field `Ch`) gives a text item with the value at the widget's rectangle (x from the left edge, y from the baseline of the rectangle, the height of the rectangle as the text height, a font name that marks it as a form value). A check box (`Btn`, checkBox) gives a ticked or empty box item at its rectangle: ticked when the value is the export value (not "Off"). A radio group gives a box item for each button: ticked for the button whose export value is the group value. A push button and a signature field give nothing. Empty fields give nothing. A multi-line text value keeps its line breaks as separate items, one line under the other.
2. **The layout reads them like printed text.** The items go into `layoutPdf` with the page text items, so each value stands beside its label in the transcript; the boxes use the tick-box rules (Tasks 18b, 9m). A field that code cannot place (a rotated page or widget, a zero-size rectangle, a rectangle outside the page) makes the page "not read" with a new reason `form-field`, so the vision model takes it. A field value is untrusted text: it is written as text only, never as markup, and it goes through the same character checks as page text.
3. **The note.** The source row says how many form field values Assist read ("97 form field values read"). When the model still finds no facts, the message does not tell the person to drop the file again when the file has filled fields that were read; it says so.
4. **Tests:** synthetic pages with widgets: a text field beside its label; a check box ticked and empty; a radio group; a multi-line value; an empty field (nothing); a signature and a push button (nothing); a rotated widget (page not read); the count in the note. Fake pdf.js objects only; no real form in the fixtures.
5. **E3:** none (E3 feeds text, not PDF). Nic's acceptance run on labs is the check.

**Acceptance:** the full suite passes; Nic drops the architects' proposal form on scheme 7452 and the review opens with facts from the form fields.

**Build notes (2026-11-30):**
- pdf.js API, checked in the installed `pdfjs-dist` 6.5.438: `PDFPageProxy.getAnnotations({ intent })`, `rotate`, and `view` (`types/src/display/api.d.ts`). The field data and the drawing geometry are from `legacy/build/pdf.worker.mjs`: `WidgetAnnotation`, `TextWidgetAnnotation`, `ButtonWidgetAnnotation`, `ChoiceWidgetAnnotation`, `SignatureWidgetAnnotation`, and `_getAppearance`. The code comment of `pdf-text.ts` cites each one.
- The local check on the real form (counts only, no value printed or kept): 97 field values on 5 pages, as found. Code placed all of them. Page 1 is not read (`column-shift`), so the source row counts 76 values, from pages 2 to 5. Before the change, no page was refused. 68 of the 80 text value lines that the transcript holds share a line with printed text, such as their label. One stands alone. 30 boxes show as `[x]` or `[ ]`, against 0 before.
- Page 1: with any one of its 7 boxes, the page gives `column-shift`. The cause is the guard of Task 18b on the printed text of the page, not the place of a value. The vision model takes the page.

**Deviations:**
- The place of a text value. The plan put its baseline at the bottom of the rectangle, with the rectangle height as the text height. On the real form, the label baseline is about 8.3 pt above the bottom of a field of 22 pt, so only 15 of 80 values joined a label line. The build puts each value where pdf.js draws it, with the font size of /DA as the text height. The real form then gives 68 of 80. Multiple lines start at the top of the field, one line under the other, as pdf.js draws them. A check box keeps the rectangle, as planned.
- Two more reasons not to place a value, which give `form-field`: lines of a multi-line value that do not fit in the rectangle, and annotations that pdf.js cannot give.
- A page whose only text is field values is `no-text`, not read. A value with no label would mislead.
- A password field and a hidden field give nothing. The display intent of pdf.js already leaves out a hidden field.
- The no-facts message for a PDF with field values: "The model found no facts in the submission, so the review did not open. Assist read N form field values of the PDF, so a new drop of the same file gives the same text. Answer the required questions by hand."

**Open points:**
- Nic's acceptance run on labs with the real form. Page 1 goes to the vision model.
- Form field values on a vision page are in the image only. The source row count leaves them out.

**Review fixes (2026-11-30, branch `fix/slice-5-task-18d-review`):**
- C1: the width of a value is an estimate of its text, not the width of the widget. Two values that touch get one space between them. Two values that overlap make the page not read (`form-field`).
- R1: a value whose first line joins no printed line makes the page not read. The next lines of a multi-line value can stand alone.
- R2: when pdf.js gives the text of the appearance (`textContent`, `textPosition`), Assist uses its position when the text is the value, apart from white space. Other text, and a Format or Keystroke action, make the page not read.
- R3: a value in a symbol font of /DA makes the page not read.
- R4: a value without appearance text takes the x of its alignment (/Q). Printed text inside the widget on the line of the value makes the page not read.
- R5: a field that is not multi-line removes each line break of its value. pdf.js removes the first one only (`pdf.worker.mjs` 60643).
- O1: a radio group with a value and not exactly one ticked button on the page makes the page not read.
- O2: Assist removes the C0 and C1 control characters and the bidi controls from a value.
- O3: a list box makes the page not read.
- O4: the automatic size of multiple lines follows pdf.js: (height - 2) / n / 1.35.
- A test shows that a value "☒" reads as `[x]`, as page text does.

The real form after the review fixes (counts only): code reads no page. All 5 pages are not read (`form-field`), so the vision model takes each one, and the source row counts no value.
- Pages 1 to 4: 64 of the 97 values have a Format or Keystroke action (R2), and 62 of them show other appearance text than the value, such as a formatted amount.
- Page 5: each of its 4 text values joins no printed line (R1). The label stands above the value.

**Second review (2026-11-30), narrower R1 and R2:**
- R2: the appearance text is what the page shows. pdf.js reads it only from an appearance stream with no NeedAppearances (`hasTextContent`, `pdf.worker.mjs` 60970), and with no stored value it draws that same stream (60608-60612, 60440-60442). So Assist writes the appearance text at its position, also when it differs from the value. A Format or Keystroke action is then no reason. Refusals: a Format or Keystroke action with no appearance text, and appearance text with no finite position.
- R1: a value line with no printed text reads when it stands under the printed line that owns it. The nearest printed line above is within 1.6 text heights, its x range overlaps the value, and the nearest printed line below is further away by more than 0.25 text heights. The probe with the value midway between "Claims" and "Losses" still refuses.

The real form after the second review (counts only): 2 of 5 pages read (3 and 4), and 51 values placed (35 and 16). 59 value lines share a line with printed text. None stands alone. 28 tick boxes show.
- Page 1: `column-shift`, from the column guard of Task 18b on its printed text with any of its 7 boxes.
- Page 2: `form-field`. One value stands 3.2 text heights under the nearest printed line (R1).
- Page 5: `form-field`. Its 4 text values stand 2.6 to 3.3 text heights under the nearest printed line (R1).

**Open points after the review:**
- Pages 1, 2, and 5 of the real form go to the vision model. A larger owner distance of R1 would read pages 2 and 5. Nic decides.
- O2 covers field values only. The page text of pdf.js can also hold control characters and bidi controls. No task removes them yet.
- O1 counts the buttons of a group on one page. A group that spans two pages makes each page not read.
- The width of a value is an estimate. A value with a wide font can still touch the next printed item.

#### Task 18e: Page 1 of the architects form

Status: done. The vision pairing is merged to `main` in `65e5285d` (`fix/slice-5-vision-pairing`). Status line added on 2026-12-02 from git. The status line below it is older.

Status: merged to `main` as `02ecdfe` on 2026-11-30. The vision pairing proposal is built on `fix/slice-5-vision-pairing` and merged with it.

**Cause of page 1.** Page 1 was not read with `column-shift`. The cause is not a field value or a box. The page has 16 items of invisible text (render mode 3) in 2 fonts that the page draws only in that mode. 12 of them lie on visible headings and body text: on the same line, with nearly the same x range. `getTextContent` of pdf.js gives invisible text like visible text, so each line held two copies. On the grid of the page (character width 3.66 pt), the second copy starts in the column of the first. It is pushed past the end of the first copy, and the items after it are pushed too. 4 lines with no box gave a pushed item: the title (two items of 46 characters at column 0), a heading, and two body lines. With any one of the 7 boxes on the page, the guard of Task 18b refuses the page.

**Cause of the vision failure.** One row of page 1 has the layout "word, box, word, box": an option word of 3 characters, a box 13.2 pt after it, an option word of 2 characters 8.4 pt after that box, and a second box. `optionItem` takes the nearest item for each box, so the first box takes the word on its right. The second box then takes the word on its left, 55 pt away. The image reads as "word [ ] word [x]", with each box after its word. The reply check pairs all marks of a line with the word before them, so the order and the states differ.

**Fix (layout).**
1. `pdf-text.ts` reads the render modes from the operator list that it already gets for the font names. A font that the page content draws only in render mode 3 or 7 marks its items `invisible`. Text inside an annotation appearance does not count, because the page text does not hold it. Save and restore, and a form XObject, restore the mode. A font that the page draws also in a visible mode is not marked.
2. `layoutPdf` leaves out an invisible item that lies on a visible printed item of its line: within 0.3 text heights of its baseline, and with overlapping x ranges. An invisible item on no visible text stays, such as the text layer of a scan. A copy that is not marked invisible keeps the guard.
3. Nic decided on 2026-11-30 to raise the R1 owner distance of Task 18d from 1.6 to 3.5 text heights. The other two conditions stay. A value 3.2 text heights under its label reads. The probe with the value midway between two labels, and a value 3.6 text heights under its label, still refuse.

**Vision proposal (built).** In `collect` of `page-vision.ts`, pair the boxes of one row as the reply check pairs the marks of a line: all with the word before them, or all with the word after them, whichever pairs more boxes. A tie gives the boxes no word, so the page is "not checked". With the fix above, page 1 no longer goes to the vision model.

Built on branch `fix/slice-5-vision-pairing` on 2026-11-30 (Nic approved). A side counts a box only when its word is right beside it, within 3 text heights. A row with no word right beside any box keeps the rule of Task 18c: the nearest word on the left, else on the right. So a Yes column and a Yes and No table row pair as before. Synthetic tests cover the measured row, a row of 5 boxes each after its word, a row of boxes each before its word, and a tie.

**The real form after the fix (counts only):**

| Page | Before | After | Values placed | Boxes |
|------|--------|-------|---------------|-------|
| 1 | `column-shift` | read | 21 | 7 |
| 2 | `form-field` (R1) | read | 20 | 0 |
| 3 | read | read | 35 | 0 |
| 4 | read | read | 16 | 28 |
| 5 | `form-field` (R1) | read | 5 | 2 |

All 5 pages read, and the source row counts 97 values, against 51 before. On page 1, 12 invisible items are left out, and 4 that lie on no visible text stay. Pages 4 and 5 keep their 5 and 3 invisible items, which lie on no visible text. All 19 first value lines of page 1 share a line with printed text. On page 5, the 4 text values stand under their labels (R1).

**Open points:**
- Invisible text on no visible text stays in the transcript, as before. It can hold text that the page does not show. Nic decides whether to leave out all invisible text. A scan with a text layer would then go to the vision model.
- The vision check still reads the option words from all items, the invisible ones too.

#### Task 9ag: Repair broken encoding in the model's text

Status: done. Commits `fa14ffb4` (RED), `8a58a598`, `bae4cb0f`. Review: approved after one Required round.

**Description:** On 2026-12-02 one real mapping run gave model replies where each `£` came back as `Â£`, the UTF-8 bytes read as Latin-1. The transcript was correct. The quote check dropped 21 facts, and the review showed more open decisions with no sign of the cause. Three later calls on the same input, and the next real run, were clean. So the cause was a one-off in the model output or the platform, and code cannot prevent it.

**The fix:** `repairMojibake` in `src/domain/ingest/mojibake.ts` repairs only `Â` or `Ã` with one continuation character, and `â` with two, when the bytes are valid UTF-8. It refuses a repair that gives a control character or still holds the pattern, so text broken twice stays as it is. A fact keeps the model's own quote when that quote passes the quote check. Code uses the repaired quote, value, and label only when the original quote fails and the repaired quote passes. A unit reply is repaired before its checks. The notes of the mapping run and "Copy the review as text" list each repaired fact with its quote before and after, and the count.

**Known limits:** a unit reply has no transcript check, so a lone `Ã‚`, or uppercase text such as `SÃ` followed by a no-break space, changes there. When a fact's quote passes, a broken value or label of that fact stays as the model gave it, and the form check of its question then shows it.

#### Task 9ah: A wrapped label quoted as three pieces

Status: done. Commits `fa6c009f` (plan), `26ccc1e5` (RED), `4c4af850`, `336c94fc`. Review: approved twice, the second time after the search was rewritten.

**Description:** In Nic's run of case 16837811 on 2026-12-02, the quote check dropped the turnover fact. The transcript has a label that wraps, with the value on its first line: "Turnover (next twelve   200,000", then "months) (£):" on the next line. The model quoted it in three pieces: the label start, the label end, and the value. Task 9x accepts this layout only as one quote, or one quote piece, of the form "<A> <B> <V>". As three pieces A, B, V, the order check of Task 9j refuses it, because V comes before B in the text. Turnover is a required rated question, so the decision stayed open and the premium needed the person.

**Goal:** in a quote in pieces, code accepts consecutive pieces that are A, B, and V of one place of the wrapped-label fold of Task 9x (`wrappedLabels` in `facts.ts`), in that order, as that place. The same holds for the pieces A and "B V", and "A B" and V. Code proves the place as 9x does. No other reorder is accepted.

**Acceptance criteria:**
- [x] On a synthetic transcript with a wrapped label and its value on line 1, the quote pieces A, B, V match, and so do A plus "B V" and "A B" plus V. The fact keeps its span from A to V.
- [x] Pieces of a wrapped label in another order (V, A, B or B, A, V), pieces from two different places, and pieces A, B with a V that is not the value of that first line are refused.
- [x] Pieces before and after the place keep the order rules and the window of Tasks 9j and 9k.
- [x] The tests of Tasks 9j, 9k, and 9x still pass.

**Build notes (2026-12-02):**
- `wrappedLabels` gives a key for each form in pieces: A with "B V", "A B" with V, and A, B, V, also with a colon added to B. A run of 2 or 3 consecutive pieces that equals a key is one unit of the search. It starts at A, and the next piece starts after the end of B.
- One search replaces the list of choices. At each piece it tries the 3-piece run, then the 2-piece run, then the piece alone. So the marks go to the proven place. A random test of 20,000 synthetic quotes found no change in accept or refuse against the first build. Quotes with no run give the same spans as before.
- The tick proof (`readAtPlace` in `tick-column.ts`) leaves out a span that lies inside another span of the same quote, so a tick fact in the new forms reads as in the one-piece form.
- The 9p test of item 2 changed from refuse to accept for "A B" with V and A, B, V, because Nic approved this task. The order B, A, V is still refused.

**Known limits:**
- L1: pieces from two different places pass when they are in text order, by the rules of Task 9j, for example the label of one place and the value of the next. This was true before 9ah.
- L2: a quote with a piece that is not in the text costs about twice what it cost before on a very long text (374 ms against 180 ms on 50,000 lines), because the search builds the units of every piece first.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic's next run of case 16837811 keeps the turnover fact.
**Dependencies:** none open.
**Files likely touched:** `src/domain/ingest/facts.ts`, `src/domain/ingest/facts.test.ts`.
**Estimated scope:** Small.

#### Task 9ai: Show the value that failed a form check, and the fact behind a Required decision

Status: done. Commits `6f97b32f` (RED), `fa4a5d72`, `66228399`. Review: approved after one Required round.

**Description:** In Nic's run of case 16837420 on 2026-12-02, the fact "Year property built 1600" got the issue "The question needs a plain number" on `3829PropertyAge`. The fact value is a plain number, so the model's mapped value was something else, but the review does not show it. The Required decision of the same question then said "No fact in the submission for this question", which is false.

**Goal:**
1. A fact with a `bad-form` issue (number, date, or postcode) shows the model's value that failed, in its row and in "Copy the review as text", for example "Value from the model: 1600s. The question needs a plain number."
2. A Required or Invalid decision whose question has a fact with an issue does not say "No fact in the submission for this question". It says "A fact for this question has an issue: <label> (line <n>)", with a link to the fact row, as the "Shown because" lines link facts.
3. When the model's value fails the number or date form check of a whole question, and the fact value itself, or a value that code proves from the quote pieces by the closed set of Task 9l, passes that check, the question gets a Conversion decision of Task 9l with that value preselected and the note that the model's value failed the form check. Nothing goes to the body until the person accepts or changes it. Otherwise the issue stays as today.

**Acceptance criteria:**
- [x] Tests for each of the three goals, on synthetic facts.
- [x] The `bad-form` path of a postcode and of a composite part is unchanged apart from showing the value.

**Build notes (2026-12-02):**
- The scope also covers the `join-value` issue (Nic, 2026-12-02): its row shows the model's value.
- The offer of goal 3 is a Conversion decision with the state "Worked out by code. Not accepted yet." Its note says why the model's value failed, then "The model's conversion: <text>" when the model gave one. The accept writes the source `derived`, because the value is code's proven value.
- A table cell whose row has no other answer keeps the blocking `bad-form`, with the model's value. An offered value never puts a row in play before the accept.
- When another fact gives the question the same value as the offer, the offer is the same answer, so no false Conflict shows. A different value keeps the Conflict of Task 9l.
- A fact whose quote holds "of which" gets no offer, so code never offers the whole of an "of which" amount.
- The review data block gets the optional fields `issues[].failedValue` and `decisions[].issueFacts`. An added optional field keeps version 1. `e2e/helpers/signature.ts` reads both.

**Known limit:** in the same-value case, the mapped row shows the model's conversion text, which the model wrote for its failed value.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic's next run of case 16837420 shows the year built as a decision or a mapped value, never with "No fact".
**Files likely touched:** `src/domain/ingest/check-mapping.ts`, `src/domain/ingest/resolve.ts`, `src/ui/ingest/FactRow.tsx`, `src/ui/ingest/DecisionRow.tsx`, `src/ui/ingest/review-text.ts`, tests.
**Estimated scope:** Medium.

#### Task 9aj: A long wrapped question with its answer on the first line

Status: done. Commits `7b5717a1` (RED), `fa084e02`, `565b0ce3` (refactor), `152ad71a`. Review: approved. A comparison of 140,000 random quotes found every difference from the earlier code to be one of the planned changes below.

**Description:** In Nic's runs of case 16837420 (4 facts) and case 16837811 (2 facts) on 2026-12-02, the quote check dropped declaration facts. Each is a long question that wraps over four or more lines, with its answer, such as "No", on the first line after a column gap. The model quoted the question text, then the answer. The wrapped-label fold of Task 9x, with the pieces of Task 9ah, covers a label whose rest B is at most two lines.

**Goal:** the fold of Task 9x accepts a rest B of up to 8 lines with text, each line with one part, directly after the first line "<A> <gap> <V>". A line with a column gap, a blank line run of more than one line, or a page marker ends B. The keys, the piece forms of Task 9ah, the spans, and the order rules and window of Tasks 9j and 9k stay the same. A quote that is a prefix of the label, then V, is not accepted unless it matches a key.

**Acceptance criteria:**
- [x] On a synthetic transcript with a question over 5 lines and "No" on line 1, the quote of the whole question then "No" matches as one quote and in the piece forms of Task 9ah.
- [x] A label of 9 lines, a B line with a column gap, a page marker inside B, and a V that is not on the first line are refused.
- [x] The timing tests of `facts.test.ts` pass at low load, and a new timing test covers many long labels.
- [x] The tests of Tasks 9j, 9k, 9x, and 9ah still pass.

**Build notes (2026-12-02):**
- `wrappedLabels` lists each label once, by the start of A, with its V and the folded text of each rest line. It builds no key strings. A lookup tries each space of the piece as the end of A, then compares the rest line by line.
- The rest B is 1 to 8 lines with text, each with one part. A line with a column gap, a run of more than one blank line, or a page marker ends B. The page marker also matches the header of a page that the vision model read.
- Changed from Task 9x: a rest of 3 or more lines now matches. One blank line between A and B is still accepted, but two or more end the label, and a page marker can no longer be B. The PDF layout writes no blank lines inside a page, so this affects only a label at the foot of a page, which was never a real label.
- In the piece forms of Task 9ah, the window of 8 lines still applies, so a rest of 8 lines matches only as one quote. In pieces, a rest of up to 7 lines matches.

**Known limits:**
- L1: B takes any following lines with one part, up to 8. So a quote can run on into a heading or the text of the next question and still pass. The value is still the answer on the first line of the question.
- L2: a quote can stop at the end of any line of the rest and leave out the last lines of the question. A quote that stops in the middle of a line is refused.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic's next runs of the two cases drop none of these declaration facts.
**Files likely touched:** `src/domain/ingest/facts.ts`, `src/domain/ingest/facts.test.ts`.
**Estimated scope:** Small.

#### Task 9ak: Ordinal dates, one date of several, and the forms of the name join

Status: done. Commits `2feba7c1` (RED), `c12635f1`, `c7b25689`. Review: approved.

**Description:** In Nic's run of case 16837309 on 2026-12-02, three correct values became Conversion decisions of Task 9l. The inception date 2026-12-07 came from "07/12/2026 to 06/12/2027", and the date proof accepts a text with exactly one date. Two claim dates came from "23rd Sep 2024" and "18th Oct 2024", and the closed set has no ordinal suffix. The join of the client name and the trading name also failed on both facts. The join proof of Task 9n accepts only the form "<A> t/as <B>".

**Goal:**
1. The date proof of Task 9l reads `d Month yyyy` with an ordinal suffix on the day (st, nd, rd, th, in any case), such as "23rd Sep 2024" and "1st December 2026".
2. The date proof accepts a value that equals one of several dates in a proof text, when code reads each date of that text with certainty. The conversion text of code names the date it read. Known limit: the choice between the dates, such as the start or the end of a period, stays the model's, as L1 of Task 9l is for two amounts.
3. The join proof of Task 9n accepts the markers t/a, t/as, and trading as, in any case, and sends the value with the one form "t/as". All other rules of the join stay.

**Acceptance criteria:**
- [x] Unit tests for each goal, and refusals: an ordinal with a wrong day ("32nd"), a text with two dates where one is in an order that code cannot be sure of, and a join whose names are not the two fact values.
- [x] The tests of Tasks 9l and 9n still pass.

**Build notes (2026-12-02):** `datesOf` returns every date of a proof text in text order, and nothing when a date-like piece of the text is not read or not valid, so one bad date stops the proof of the whole text. An ordinal suffix must agree with its day ("2th" gives no proof, because it can be "12th" with a lost digit). `isJoinOf` accepts the three markers between the two exact fact values. The value sent is always "<A> t/as <B>".

**Known limits:**
- L1: the choice between several dates, such as the start or the end of a period, stays the model's.
- L2: a reference number in date form, such as "1-2-3456", reads as a date beside a real date, so it no longer blocks the proof of that date. The proven value is still a true reading of the text. A plausible year range would close this, and that is Nic's choice.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic's next run of case 16837309 shows no Conversion decision for these three dates and no join issue.
**Files likely touched:** `src/domain/ingest/conversions.ts`, `src/domain/ingest/check-mapping.ts` (`joinsOf`), tests.
**Estimated scope:** Small.

#### Task 9al: Prove a value before code asks for a conversion, and offer an "of which" part to its question

Status: done. Commits `8f59fbe1` (RED), `1bbf2e88`, `163a887e`. Review 1: fixed. Re-review: fixed (R1 two-piece case, `5fcf81a6`).

**Description:** In a run of a public house submission (a Heron case) on 2026-12-02, the line "Sum insured (£) 27,132" was followed by "Of which electronic equipment (£) 2,000". The model mapped the total to the trade contents question, and the "of which" logic of Tasks 9r and 9w made the decision 25132. The model mapped the part as "2000" with no conversion text. `checkMapped` raised `missing-conversion` before the proof of Task 9l ran, so 2000 never reached the electronic equipment question. The same cause blocked 9 other comma amounts in the run, such as "200,000" as "200000". When the model gave a conversion text, code proved the same kind of value. In other runs the model does not map the part to a number question at all, and the person must find the question and type the part.

**Goal:**
1. When a value differs from its fact and the model gave no conversion text, code runs the proof of Task 9l with the same proof kind and texts. A proved value passes with the conversion text of code, as when the model gave a conversion. An unproved value keeps `missing-conversion` (blocking). This applies to the plain path of `checkMapped`, the composite path, and `coverOutcome`. The proof accepts nothing new. The paths where code fills the value (the "of which" remainder, gate, join, condition, split, derived) do not change.
2. When code offers the whole less an "of which" part of a second fact (Tasks 9r and 9w), and the part fact gives no passing answer to a number question, code offers the part to the part question as a decision of its own. The part question is the one whole number question of the context that the mapper sees, in play or possibly in play, with no answer of another fact, and not the question of the whole, whose text holds every word of the part label as a whole word, with case folded. The part label is the words between "of which" and the amount, with a currency label in brackets and the punctuation removed. The value is the part that code read from the submission, in plain digits. With zero or several matching questions, code offers nothing, and the decision of the whole says that code found no single question for the part.

**Acceptance criteria:**
- [x] A comma amount with no conversion text on a Money question passes with the conversion text of code. A differing value that code cannot prove, with no conversion text, still blocks with `missing-conversion`. The same holds for a date question, a cover date, and the parts of a composite question.
- [x] The two-line layout with synthetic labels gives the whole 25132 and the part 2000 when the model gives no conversion text on the part.
- [x] A part that the model did not map, or mapped to a question that is not a number question, gives one decision that offers 2000 to the single matching question. The value goes to the body only after the person accepts it.
- [x] Two matching questions, or none, give no offer and a note on the decision of the whole.
- [x] A part that maps correctly to a number question gives no extra offer.
- [x] An answer of the person on the decision of the whole puts nothing in the part question.

**Build notes (2026-12-02):** `checkMapped` and `coverOutcome` run `provenConversion` (and `provenParts` for a composite value) before the `missing-conversion` check. `ofWhichRemainder` also returns the part in plain digits and the words of the part label. `offerParts` runs at the end of `checkMapping`, after the in-play loop, and sets `partQuestion` on the `sub-limit-value` issue: a question, or null for no single question. `resolve.ts` makes a second "of-which" decision with `partOffer: true` on the part question, keyed `of-which-part:<name>`, with the part preselected. The person accepts or changes each decision apart, so an answer to the whole never fills the part. The offer comes before a Required decision of the same question, which it replaces. Two existing tests changed: "£40,000" as "40000" and "12 employees" as "12" with no conversion text now pass, as the goal says.

**Review 1 (2026-12-02): C1, R1, R2, O1, O3 fixed.** Commits `a6dc9b9a` (RED), `a70cefb7`, the two fixes after it, and a test type fix.
- C1: the offer of a part ties to its fact for display only. When the fact has an answer in the body, `buildReview` keeps every mapped row of the fact, also after the person accepts the offer.
- R1: when a proof text of the fact holds "of which" and is not an "of which" part line (a line that starts with "of which" and holds one number), a value with no conversion text keeps `missing-conversion`. "Contents £40,000 of which stock £12,000" as "40000" or "12000" stays blocked.
- R2: when the parts of two or more facts match the same question, code offers none of them, and each decision of a whole shows the note.
- O1: a question that a disposition of another fact targets, passing or not, is no candidate.
- O3: tests for the question of the whole, a question not in play, a question that another fact answers, a part with a failing value on the right question (one decision), and a part line with no label words.

**Re-review: R1 two-piece case fixed.** A fact of two quote pieces, the whole and the "of which" part line, held a part line in each proof text alone, so "27132" or "2000" with no conversion text passed. Now the part-line exception applies only when every quote piece of the fact is an "of which" part line. Any other "of which" in the fact keeps `missing-conversion`.

**Known limits:**
- L1: the word match is narrow. A part named in other words than its question, such as "EPOS" for "Electronic Equipment", or a plural that the question writes in the singular, gives no offer. The person then enters the part.
- L2: code cannot prove that the part question is the right question. The match of the words is the only evidence, so the person must accept the offer.
- L3: a part fact with a passing answer to a question that is not a number question keeps its mapped row in the review beside the offer (review 1 C1). A part fact with no answer in the body shows only in the offer.

**Verification:** `pnpm test`, `pnpm typecheck`. Manual: Nic's next run of the public house submission shows 25132 for the trade contents and 2000 for the electronic equipment, and the other comma amounts with no conversion text pass.
**Files likely touched:** `src/domain/ingest/check-mapping.ts`, `src/domain/ingest/conversions.ts`, `src/domain/ingest/resolve.ts`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/DecisionRow.tsx`, tests.
**Estimated scope:** Small.

#### Task 9g: The part marker of a split breaks the JSON reply

Status: done. Branch `fix/slice-5-part-marker`, merged to `main` on 2026-11-27. E3 run 5 confirmed it.

**Description:** Found on 2026-11-27 in E3 run 4 (`inputs/eval-runs/2026-11-27-e3-dev-high-v4`). Rule 17 of the map-submission prompt (`src/worker/prompts/map-submission.ts:54`) asks for each conversion to start with `Part "<the part>" of the fact`. In a strict JSON reply, a raw `"` ends the string. Two unit replies (s1 and s3, Page6) stopped at a conversion that read only `Part `. Each later fact of the unit then got a silent "not mapped": 12 facts in s1 and 21 in s3. In s2 and s4, 15 conversions lost the named part, so their split check could not pass.

**Fix:**
1. Use a part delimiter that needs no escape in JSON, for example `«part»`, in the prompt rule.
2. Widen the part pattern in `src/domain/ingest/conversions.ts:68` (NAMED_PART).
3. Treat a unit reply whose conversion is a bare `Part` as a failed unit, so that its pages show as not covered and never get a silent "not mapped".
4. Update the pinned prompt test and the E3 hash.
5. Run E3 again at the effort high.

**Acceptance criteria:**
- [x] A test with a reply cut at `Part ` gives a failed unit.
- [x] The prompt has no raw double quote in the part marker.
- [x] E3 at the effort high gives no silent "not mapped" block in s1 and s3.

**Known limit (review O1).** The refusal catches only a conversion that is the bare word "Part". A raw double quote elsewhere in a reply, such as in a reason, can still cut a valid reply. Code cannot detect that in general. Each E3 run checks for a unit whose reply ends early.

**Left for later (review O2, O3).** Most split tests of `checkMapping` still use the double-quote form. `NAMED_PART` takes the first marker of either form, so a quoted word before the guillemet part gives a refusal, never a false pass.

**Dependencies:** none.
**Estimated scope:** Small.

#### Task 20: Propose the new client

Status: done. Branch `feat/slice-5-propose-new-client`, merged to `main` on 2026-12-01 (`77acfb31`). Nic still checks it on dev. Planned 2026-12-01. Nic decided on 2026-11-30: when no client matches the submission, Assist proposes the new client from the submission, and only Confirm creates it. On 2026-12-01 Nic agreed that Assist does not call `POST /clients` for this (spec A3 stays).

**Facts from Core** (`../SchemeServe.Core`, QA is `SchemeServe.QuoteApi`, CL is `SchemeServe.ClientsApi`):
- `POST /clients` is the `Post` of `CrudController` (`BaseApi/Controllers/CrudController.cs:150-182`). It has no validation and no duplicate check. The data layer only sets a unique client reference (`CL/DAL/ClientsData.cs:38-44`, `:94-113`).
- A new quote with no `ClientId` creates the client from the `Client.*` answers (`QA/BLL/CaseRecordCreationService.cs:652`, `:1130-1236`): address, business description, contact name, date of birth, email, mobile, phone, company name. The email address goes to the client by a second call (`:1226-1234`).
- A new quote with a `ClientId` updates that client from the same answers (`:636`, `:843`).
- The name rule (`:1170-1222`): when the question set has a `Client.ContactName` question, the name is "Title Firstname Surname", also for a business, and the company name is not used. When that question has no answer, the name holds only spaces. With no contact name question, the name is the company name. With no name, it is `TEMP`.

**Why no `POST /clients`:** a separate create followed by a quote with `ClientId` makes Core update the new client again from the answers (`:636`). When the quote then fails, a client stays with no case. The quote create is one write.

**Build:**
1. **The proposed client.** `proposedClient(questionSet, answers)` in `src/domain/quote/` gives the client fields exactly as `GenerateClientFromAnswers` makes them, with the same order of the questions, the same sub-question names (`control-types.ts`), and the same name rule. It gives an issue `client-temp` when the name is `TEMP`, and `client-blank-name` when the name holds only spaces. Each blocks Confirm when no client is picked. A name from a contact name question when the set also has a company name answer gives the note "The platform names the client by the contact name, not by the company name."
2. **Search first.** When the proposal shows with no client picked, Assist runs the slice 4 client search once with the proposed name. The matches show as possible matches, each with a Pick button. Assist never picks a client. With no name, no search goes.
3. **The new client card.** With no pick, the client row of "Who the quote is for" (artboard S06) shows "No client matches. Confirm creates this client:" (or "None picked. Confirm creates this client:" when matches show), then the fields of step 1 that have a value. The card has no edit control: the person changes an answer, and the card follows. After Confirm the card is locked.
4. **Read back.** After a new quote, Assist reads the client of the new case (`GET /clients/{id}`, `src/client/clients.ts`) and compares the fields with the card. A difference shows in the result as "The platform made the client differently: <field>". It does not change done, held, or failed.

**Acceptance criteria:**
- [x] `proposedClient` has a test for each branch of `:1130-1236`: address with and without postcode, contact name, contact name with no answer, company name, no name, date of birth that parses and that does not, email, phone, mobile, business description.
- [x] Confirm is blocked with `client-temp` or `client-blank-name` and no pick, and is not blocked after a pick.
- [x] One search goes with the proposed name. No search goes with no name. No automatic pick.
- [x] The card shows only fields with a value, and follows a changed answer.
- [x] The read-back shows a field that differs, and shows nothing when all fields agree.
- [x] No `POST /clients` in `src/`.
- [x] No case or client data in a test or a doc: synthetic names only.

**Build notes:**
- The date of birth. Core reads it with `DateTime.TryParse` and the culture of its server (`:1178-1184`). Code reads only `yyyy-MM-dd`, with an optional time, as sure. Empty text, an invalid `yyyy-MM-dd` date, and text with no digit and no month name give no date. Other text, such as `01/05/1980`, gives no date on the card, a note that Assist cannot say which date Core stores, and no compare in the read-back.
- The email. Core sends it to the Emails API by a second call (`:1226-1234`). It is not a field of the client, so the card shows it, but the read-back does not compare it.
- The read-back uses a new `getClientDetail` and `parseClientDetail` (`src/client/clients.ts`, `src/domain/case/clients.ts`). They read the name, address, phone, mobile, business description, and date of birth fields. `getClient` and `parseClient` stay as they were. Null and empty read the same in the compare. The date of birth compares by its date part.
- The read-back runs after a done or held quote with no pick. It reads the client of `clientId` in the record of the reply. A read that fails shows "Assist could not read the new client again." Neither line changes done, held, or failed.
- The search goes once for each proposed name, so a changed name sends one more search. A name of `TEMP` or of spaces only sends none. The matches show only when the search text is the proposed name, and not while the person uses Find.
- Before Confirm, the card shows the client of the current answers, also before the check is Valid. After Confirm, it shows the client that the confirmed proposal sent.
- `QuoteInput` (`useIngest.ts`) now carries the question set, so that `proposedClient` can read the `Client.*` questions.
- The contact name note and the date of birth note show in the card. They are not proposal issues: a proposal issue that does not block still blocks Confirm with "Assist has no way to apply this proposal".
- Core's answer lookup (`caseRecord.Answers[...]`) is in the Monolith assembly, which is not in Core's source. The build matches an answer name with no regard to case, as the request answers do (`QuoteApi/Models/Answers.cs:43-68`). A rule that changes a `Client.*` answer before Core creates the client shows as a read-back difference.
- The new business tests (`new-business.test.tsx`) got a `Client.CompanyName` question with a default, so that a quote with no pick is not blocked by `client-temp`.
- After the RED commit, two queries of `new-client.test.tsx` changed: a blocked Confirm box shows a disabled button, not no button, and the issue title shows twice (the issue list and the reason of the box).
- Review (2026-12-01, four points fixed on this branch): a later date of birth question that is empty or that no culture reads keeps the earlier date, because Core sets the date only when TryParse succeeds. A time with an hour, a minute, or a second out of range is unsure. A company name of spaces only gives `client-blank-name` with a company name text (`nameFrom`). The automatic search has its own state, so it never replaces the results of Find. A test checks that live sends no automatic search.

**Verification:** `pnpm test`, `pnpm build`. Nic: a new business quote on dev for scheme 2313 and 7452 with no client picked shows the card, and the new case has that client.
**Dependencies:** Task 12 (the quote write and the read-back) and Task 14 (the new business proposal).
**Files likely touched:** `src/domain/quote/proposed-client.ts` (new), `src/ui/ingest/ClientAgentPick.tsx`, `src/ui/ingest/useQuoteWrite.ts`, `src/domain/quote/quote-read-back.ts`, the spec, `design/README.md`.
**Estimated scope:** Medium.

#### Task 19: Docs

Status: docs written on 2026-12-02 (`de522241`, `a228e22b`, `77375bda`): Core contract questions 53 to 58, the E3 contents, 11 design differences, and R13 fixed on Core master in `0a382949a`. Open: move the spec and the plan to `done/` after the last checkpoint.

**Description:** Record what slice 5 learned. `docs/core-contract-questions.md`: any new contract fact. `docs/model-results.md`: the E3 run and the Clef threshold. `design/README.md`: any new difference from the S artboards. Move the spec and the plan to `done/` after the last checkpoint.

**Acceptance criteria:**
- [x] Each fact cites its Core line or its saved dev response.
- [x] No case, client, or submission data in any doc.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** All tasks.
**Files likely touched:** `docs/core-contract-questions.md`, `docs/model-results.md`, `design/README.md`, `docs/index.md`.
**Estimated scope:** Small.

### Checkpoint: Complete

- [ ] Spec success criteria 1 to 9 pass, or Nic recorded why one was dropped.
- [ ] Ready to move to `done/`.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The mapping quality is too low, as in the experiment. | High | Phase 1 gives a working form with no model. E3 gates the model. Code fills the conversions it can prove. |
| `questionsInPlay` differs from Core's triggers. | High | It follows `RuleEvaluationService.cs` line by line. Core's check stays the gate, so a difference shows as an invalid question, never as a bad write. |
| A test type that the code cannot evaluate. | Medium | It is reported, and the question shows as possibly in play. The check decides. |
| A quote on labs or beta emails a real broker or client. | High | The Confirm box says so. Phase 4 is tested on dev first. |
| A synthetic submission keeps a real detail. | High | Nic reads each file before it is committed. |
| The check runs too often on live. | Low | It runs only after a change with no open decision, as on the other environments. Nic decided this. |
| `LoopWorkspace.tsx` conflicts with slice 4. | Low | The second to merge resolves it. |

## Progress notes

- 2026-11-27: Tasks 1 to 8, 10, and 12 are merged. Task 12 came before Phase 4, because it needs no UI. Each ticked criterion has a test. Manual checks and checkpoints stay open until Nic runs them.
- Task 7: Nic still checks each file for real details. No test counts the residential and commercial submissions, so that criterion stays open.
- Tasks 9, 9b, 9d, 9g, 9h, 9i, and 18c are merged. Tasks 11, 13 to 17, and 19 have not started. The E3 checkpoint gates Task 11.
- Not in a task: `feat/slice-5-route-submission`, merged in `7757beb`, sends a typed request that is not a scheme edit, such as a submission, to the drop. `fix/slice-5-resolve-rowpart`, merged in `4d9f0e3`, fixes the parts of a composite decision for Task 10.
- Not in a task: `fix/conversation-and-context-names`, merged in `bd342fa`. The conversation has no "Proposal N is ready." line and no proposal link. History in the top bar selects a proposal. Context names each data lookup by its name, and the question set as "Question set, new business".

- 2026-12-02: The status lines were behind git. Tasks 11, 13 to 18, 18b, 9k, 9m, 9n, 9o, 9q, 9r, 9t, 9u, 18d, and 18e are merged, and each now has a status line with its merge commit. Open: Task 9l (not started, Nic plans it first) and Task 19 (docs). The quote request input is Tasks 21 to 25 of [its own plan](slice-5-quote-request-input-plan.md), all merged. The e2e tests are Tasks 26 to 34 of [their plan](slice-5-ingestion-e2e-tests-plan.md).

## Open questions

None.
