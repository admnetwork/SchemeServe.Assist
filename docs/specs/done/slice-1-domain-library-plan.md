---
cardLabel: S1
type: Guide
title: "Plan: Slice 1, the domain library"
description: Ordered tasks with acceptance criteria and checkpoints for slice 1. Question-set types and parser, find and open a scheme, the question-set tree, the check runner, the fail and warn checks, and the docs.
tags: [plan, slice-1]
timestamp: 2026-11-25T00:00:00Z
---

# Plan: Slice 1, the domain library

Status: approved by Nic, 2026-11-25. Complete, 2026-11-26. Moved to `done/`.
Spec: [Slice 1, the domain library](slice-1-domain-library.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 1 builds in four phases:

1. Open a scheme. The types and the parser carry the most risk, so they come first. Then find, open, and the tree. At the end of this phase, Nic opens a real scheme on dev.
2. The checks. The runner and its UI come with the first check. Each later task adds a group of checks that shows in the UI at once.
3. E1, the evaluation of one change. [Model Analysis](../doing/model-analysis.md#decisions) decision 3 puts E1 in this slice, and E1 gates slice 2. Added on 2026-11-25 at Nic's request.
4. The docs, with the first E1 result.

**Start condition.** Start after `fix/slice-0-echo-polish` merges to `main`. That branch changes `src/domain/proposal.ts` and `src/domain/validate-proposal.ts`, and Task 5 changes them too. Slice 0 Tasks 11 and 12 do not block slice 1.

## Architecture decisions

- The checks run in the browser. `useOpenScheme` loads, parses, and runs the checks. It makes no call to `/apps/assist/api/*`. Spec decision: "Where the checks run".
- An open-scheme proposal joins the same session list as the echo loop proposals, so the "This session" strip shows both. `useOpenScheme` adds to the list that `useLoop` owns. It does not keep a second list.
- The question set stays in React state only. The `Source` record holds counts and field names. `SourceRow` takes an optional `body` for the tree, so the tree reads the set from memory.
- Each check is one file. `runChecks` takes the list of checks as data, so a test can run one check alone.
- `savedNames` is the set's own names when the version is Saved, and `null` when it is Published. With `null`, the reserved-name and whitespace checks are not evaluated. Spec: "The checks".

## Dependency graph

```
T1 types and parser ──┬── T3 open a scheme ── T4 tree
T2 find a scheme ─────┘         │
                                └── T5 runner and first check ──┬── T6 name checks
                                                                ├── T7 reserved and whitespace
                                                                ├── T8 type and field checks
                                                                └── T9 warn checks
T1 + T6 ── T11 change schema and E1 cases ──┬── T12 E1 scorer ──┐
            T13 model output methods ───────┴───────────────────┴── T14 E1 runner ── Nic runs E1
T3 to T9, T14, the E1 run ── T10 docs
```

T1 and T2 can run in parallel. T6 to T9 can run in parallel after T5. T7 depends on the name index from T6.
T13 depends on nothing in this slice and can start at once. T11 needs the name index from T6. T12 and T13 can run in parallel.

## Task list

### Phase 1: Open a scheme

#### Task 1: Question-set types and parser

**Status:** done, 2026-11-25. Every list is typed as not null, because the read always builds it, and a null list gives a parse issue. `insurerValues` and `Question.options` are the exceptions. `TableColumn.controlType` may be null, because the read has no fallback for a column (`SER:776`). An enum accepts the strings that Core writes, and `group` and `cancellationCalculation` also accept a string of digits.

**Description:** Add `src/domain/question-set/types.ts` with one type for each Core model in the `QuestionSet` tree, each with its Core file and line. Add `parse.ts` with `parseQuestionSet(json)`, which returns the typed set or a list of parse issues and never throws. Add `summary.ts` for the Source row counts. Key names are camelCase.

**Acceptance criteria:**
- [ ] The types cover every property that Core serializes for `QuestionSet`, `QuestionPage`, `Question`, `TableColumn`, `QuestionOption`, `TableDiscount`, `TableCharge`, `RiskGroup`, `RiskGroupModifier`, `PageTrigger`, `QuestionTrigger`, `Validator`, and `Rule`.
- [ ] `parseQuestionSet` gives a parse issue for a missing list or a wrong type, keeps null where Core's type allows it, and ignores an unknown field.
- [ ] `summarizeQuestionSet` returns counts of pages, questions, columns, triggers, validators, and risk groups, and no values.

**Verification:**
- [ ] `pnpm test`: parse tests on synthetic fixtures in `test/fixtures/question-sets/`.
- [ ] `pnpm build`.

**Dependencies:** None.
**Files likely touched:** `src/domain/question-set/types.ts`, `parse.ts`, `summary.ts`, `parse.test.ts`, `test/fixtures/question-sets/*.json`.
**Estimated scope:** Medium. The type file is long but plain.

#### Task 2: Find a scheme

**Status:** done, 2026-11-25. `isSafePath` keeps the strict checks for the route part. The query part may hold only unreserved characters, `=`, `&`, and valid `%XX` escapes, so a search for `24/7` reaches Core. A 404 on an id shows "No scheme matches.". A 403 shows "You do not have access to scheme {id}." (`LoggedInUserController.cs:35-37`). Find stays usable while a search runs, and the latest search wins. `FindScheme` calls `onOpen({ schemeId, name, version })`. Task 3 wires it.

**Description:** Add `src/client/schemes.ts` with `findSchemes`, `getScheme`, and `getQuestionSet(api, id, version)`. Make "Open or find" in the subject bar active. It opens `FindScheme`, with a text box, the result rows, and the Saved or Published choice. A whole number opens `GET /schemes/{id}`. Other text calls `GET /schemes/?Search=&Size=100`.

**Acceptance criteria:**
- [ ] A test with a fake `fetch` proves each call is a GET, an id uses `/schemes/{id}`, and a name uses `Search` with `Size=100`.
- [ ] A full page of 100 shows "Showing 100 of more. Type more of the name."
- [ ] An API failure shows its message in the panel. It does not close the panel.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: on localhost against dev, Nic finds a scheme by part of its name and by its id.

**Dependencies:** None.
**Files likely touched:** `src/client/schemes.ts`, `schemes.test.ts`, `src/ui/FindScheme.tsx`, `src/ui/SubjectBar.tsx`, a UI test.
**Estimated scope:** Medium.

#### Task 3: Open a scheme end to end

**Status:** done, 2026-11-25. `SubjectBar` moved into `LoopWorkspace`, because the open uses the loop that `LoopWorkspace` owns. `useLoop` has `begin`, `stop`, and `add`, and `useOpenScheme` uses them, so one session list holds both kinds of proposal. Each open-scheme entry keeps `questionSet` and `riskGroupsRead` in memory, for Tasks 4 and 5. Departure from the spec: an empty risk-group list always counts as not read, whatever the account, because Core also hides the list from a sub-account user (`LoggedInUser.cs:322`) and refuses a save with no `Main` group. After a failed open, the chip shows "Not opened", and a version click reads again.

**Description:** Add `useOpenScheme`. On a choice in `FindScheme`, it reads the scheme, then the chosen version of the question set. It parses the set and builds a proposal with two sources, method `code`, no steps, and part 3 "Nothing to confirm". `SchemeChip` shows name, id, and version. A change of version reads that version again and adds a new proposal. A result that arrives after the person opens another scheme is discarded.

**Acceptance criteria:**
- [ ] A UI test runs from "Open or find" to the proposal with a fake `fetch`. Part 1 shows the scheme source and the question-set source with counts.
- [ ] A parse failure gives a blocking issue in part 2 and no tree.
- [ ] A test proves that no request goes to `/apps/assist/api/*`, and that no question-set data is in `localStorage` or `sessionStorage`.
- [ ] An empty risk-group list adds a `notRead` row with the reason from the spec.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: Nic opens the saved set, then the published set, of one dev scheme.

**Dependencies:** Tasks 1 and 2.
**Files likely touched:** `src/ui/useOpenScheme.ts`, `src/ui/SchemeChip.tsx`, `src/ui/LoopWorkspace.tsx`, `src/ui/useLoop.ts`, a UI test.
**Estimated scope:** Medium.

#### Task 4: Question-set tree

**Status:** done, 2026-11-25. The tree is a list of buttons, not an ARIA `tree`, because that role needs arrow-key navigation. Any question with columns lists them. `SourceRow` takes `body` and `bodyLabel`. `QuestionSetTree` is memoised, and `ContextPart` is keyed by the proposal id, so typing in the composer does not render the tree again and each proposal keeps its own open pages. Nic's manual check of a large dev scheme in light and dark themes is still to do.

**Description:** Add `QuestionSetTree` as the open body of the question-set source row. Pages show in order and start closed. An open page lists its questions in order: form name in mono, control type, and text. A table or multi-page question lists its columns.

**Acceptance criteria:**
- [ ] The tree renders the questions of an open page only.
- [ ] The order of pages, questions, and columns matches the parsed set. A test checks it.
- [ ] `SourceRow` keeps the "Field names" body for a source with no `body` prop.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: Nic opens a large dev scheme and checks the tree in light and dark themes.

**Dependencies:** Task 3.
**Files likely touched:** `src/ui/QuestionSetTree.tsx`, `src/ui/parts/SourceRow.tsx`, `src/ui/ContextPart.tsx`, `parts.css`, a UI test.
**Estimated scope:** Small to medium.

### Checkpoint: Open a scheme

- [ ] Spec success criteria 2, 3, 6, and 7 pass on localhost.
- [ ] Nic reviews before phase 2.

### Phase 2: The checks

#### Task 5: Check runner and the first check

**Status:** done, 2026-11-25. Departure from the spec: `Check.run` returns a `CheckOutcome`, and `runChecks` adds the id, level, title, and source to make the `CheckResult`, so a check cannot report the wrong metadata. `validateProposal` adds a blocking `check:<id>` issue for each failed fail check, so the Confirm rule is in one place. A fail check that is not evaluated gives an issue that does not block, and its row uses the warning tokens. `savedNames` is in `useOpenScheme.ts`. Task 6 moves it to the domain.

**Description:** Add `src/domain/checks/types.ts` and `run-checks.ts`. Add `action.checks?: CheckResult[]` to the proposal. `validateProposal` refuses a check result with an empty source. A failed fail check adds a blocking issue. A failed warn check adds an issue that does not block. Add `CheckList` to part 2. Add the first check, `main-risk-group`.

**Acceptance criteria:**
- [ ] A check that throws gives `not evaluated` with the reason. `runChecks` never throws.
- [ ] `main-risk-group` has a passing, a failing, and a not-evaluated test.
- [ ] Part 2 shows each check with its state, title, level, and source. A failed row opens to its findings.

**Verification:**
- [ ] `pnpm test`, `pnpm build`.
- [ ] Manual: Nic opens a dev scheme and sees `main-risk-group` in part 2.

**Dependencies:** Task 3.
**Files likely touched:** `src/domain/checks/types.ts`, `run-checks.ts`, `fail/main-risk-group.ts`, `src/domain/proposal.ts`, `src/domain/validate-proposal.ts`, `src/ui/CheckList.tsx`, tests.
**Estimated scope:** Medium.

#### Task 6: Name index and name checks

**Status:** done, 2026-11-25. `control-types.ts` has the 57 values of `All`, the 9 composite types, and the 2 multi-row types. `names.ts` has `buildNameIndex` and `formNames`, and `savedNames` uses `formNames`. `name-collisions.ts` repeats Core's save-check pass and its serializer pass. Uniqueness and suffix conflicts are case-sensitive, as in Core. Known gaps, for later tasks: the serializer also adds nine calculation-page names when no `PageCalculation` page exists (`SER:924-936`), which goes to Task 7. `byName` can hold two entries for one name that Core accepts, so Task 11 must test a new name with Core's two passes, not with `byName` alone.

**Description:** Add `names.ts` with `buildNameIndex`, and `control-types.ts` with the `All` list, the multi-row types, the composite suffixes, and the load and discount types. Add the checks `unique-form-name` and `composite-suffix-conflict`.

**Acceptance criteria:**
- [ ] The index lists question names, `<question>_<column>` names, and generated composite names, each with page and position.
- [ ] The control-type match ignores case, as `QCT:628-637` does.
- [ ] Each check has a passing and a failing test. The failing test names the exact targets.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 5.
**Files likely touched:** `src/domain/question-set/names.ts`, `control-types.ts`, `src/domain/checks/fail/unique-form-name.ts`, `fail/composite-suffix-conflict.ts`, tests.
**Estimated scope:** Medium.

#### Task 7: Reserved name and whitespace checks

**Status:** done, 2026-11-25. `reserved-names.ts` holds Core's 269 entries in Core's order, with its repeats and its names with spaces. A script compared it with Core entry by entry. `whitespace.ts` lists the characters of .NET `char.IsWhiteSpace`, because JavaScript `\s` differs. `calculation-page.ts` holds the nine names that the serializer adds when no `PageCalculation` page exists. `NameIndex.addedByCore` holds them, and `serializerCollisions` takes only the index. `new-names.ts` gives the names that are not in `savedNames`.

**Description:** Add `reserved-names.ts` with the list from `QuestionSetsService.cs:23-292`. Add the checks `reserved-form-name` and `form-name-whitespace`, with the `savedNames` exemption.

**Acceptance criteria:**
- [ ] A test compares the list length with the Core list and checks the last three entries, `Total`, `RowCount`, and `DeletedRowCount`.
- [ ] Both checks test the `<question>_<column>` name for a multi-row question, and exempt a name in `savedNames`.
- [ ] Both checks give `not evaluated` when `savedNames` is `null`.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/question-set/reserved-names.ts`, `src/domain/checks/fail/reserved-form-name.ts`, `fail/form-name-whitespace.ts`, tests.
**Estimated scope:** Small.

#### Task 8: Type and field checks

**Status:** done, 2026-11-25. ASP.NET model validation reads properties only, so the field annotations on `TableDiscount` and `TableCharge` are not enforced, and the check skips them. `[Required]` on a string refuses null and .NET white space, through `blank.ts`. `required-fields` also covers `Rule.TestValue` (`[NotNull]`), the hex colour, and a non-negative modifier `InsurerId` and `Value`. It guards every nested list against null, but not `questionPages` or `riskGroups` at the top. The shared fixture used `Currency` and `PolicyTerm`, which Core does not accept, so they became `Money` and `TermChoice`.

**Description:** Add the checks `control-type-known`, `required-fields`, and `no-load-discount-on-page`.

**Acceptance criteria:**
- [ ] `required-fields` covers every field in the spec table. One failing test exists for each field.
- [ ] `control-type-known` checks questions and columns.
- [ ] `no-load-discount-on-page` names the four types from `QCT:150-156`.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6, for `control-types.ts`.
**Files likely touched:** `src/domain/checks/fail/control-type-known.ts`, `fail/required-fields.ts`, `fail/no-load-discount-on-page.ts`, tests.
**Estimated scope:** Medium.

#### Task 9: Warn checks

**Status:** done, 2026-11-25. `risk-group-exists` checks page questions only. It matches `Name` or `ReportName`, with case, as `QuestionSetsData.cs:557-576` does. Core's API `TableColumn` has no risk group. Discounts and charges keep their risk group at save, and the quote matches them later (`CaseRecordCreationService.cs:1630`, `:1731`), so they are a candidate check for slice 5. `trigger-target-exists` and `validator-target-exists` copy Core's read-time removal exactly. A validator matches only names on its own page, and only bare column names. `all-checks.test.ts` holds one fault for each of the 11 checks and compares the full findings.

**Description:** Add the checks `risk-group-exists`, `trigger-target-exists`, and `validator-target-exists`.

**Acceptance criteria:**
- [ ] `risk-group-exists` checks page questions only, and matches a risk group by `Name` or `ReportName`, with case (`QSD:557-576`). It gives `not evaluated` when the risk groups were not read. Columns have no risk group in Core's API model. Discounts and charges belong to slice 5, because Core resolves their risk group at quote time.
- [ ] `trigger-target-exists` accepts the bare column name, the `<question>_<column>` name, and the question name, as `SER:298-300` does. A page trigger matches by page id only.
- [ ] A test with one synthetic set that holds one fault for each check gives exactly the expected findings. This is spec success criterion 5.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/checks/warn/*.ts`, `src/domain/checks/all-checks.test.ts`, `test/fixtures/question-sets/one-fault-each.json`.
**Estimated scope:** Medium.

### Checkpoint: The checks

- [ ] Spec success criteria 1, 4, and 5 pass.
- [ ] Nic opens two dev schemes and reviews part 2.

### Phase 3: E1, the evaluation of one change

Spec: [E1 evaluation](slice-1-domain-library.md#e1-evaluation).

#### Task 11: The one-change schema and the E1 cases

**Status:** done, 2026-11-25. `checkOneChange` tests a new form name with `newNameCollisions`, which copies Core's save-check and serializer passes, including the calculation-page names. It also checks whitespace, reserved names, a select type for options, and repeated option keys and values. An empty option list is allowed on any type (`SER:681-690`). The E1 set has 5 pages, 43 questions, and one `TableControl`, and it passes every fail check. A case can mark fields as `free` and list `accept.controlType`, so that a request in natural words still has one correct answer. `eval/e1/README.md` is the one source of the scoring rules for Task 12. `normalizeText` holds the text steps.

**Description:** Add `src/domain/change/one-change.ts` with the `OneChange` type and `parseOneChange(json)`, which never throws. Add `checkOneChange(change, set, nameIndex)`, which returns the problems of a parsed change against a set: a missing target, a new form name that exists, or a field that the operation does not allow. Add the E1 fixture set and the 30 cases in `eval/e1/`.

**Acceptance criteria:**
- [ ] `OneChange` covers the four operations in the spec: add a question, change a field of a question, add an option, and report a duplicate.
- [ ] `checkOneChange` uses the name index from Task 6. It finds a missing page or question, an existing form name on an add, and a field that is not allowed.
- [ ] `eval/e1/question-set.json` is synthetic and parses with `parseQuestionSet`. `eval/e1/cases.json` holds 30 cases in the spec's mix, and a test checks that each expected change passes `checkOneChange`, except the duplicate cases, which name a question that exists.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Tasks 1 and 6.
**Files likely touched:** `src/domain/change/one-change.ts`, its test, `eval/e1/question-set.json`, `eval/e1/cases.json`, `eval/e1/cases.test.ts`.
**Estimated scope:** Medium.

#### Task 12: The E1 scorer

**Status:** done, 2026-11-25. `eval/e1/score.ts` exports `scoreCase`, `scoreRun`, and `totalsOf`. It implements `eval/e1/README.md` exactly. The README now also records four readings: the after value of a duplicate, the same `field` for an update, fixed option keys compared with their values, and the target form name inside the after value of update and add-option. The duplicate check has two denominators, `whereParsed` and `overAll`, so an error reply does not lower the duplicate rate. `scoreRun` refuses a repeated case id, a reply count that differs from the case count, and a reply id that is not a case id. A test scores the 30 expected changes and gets 100% on every measure.

**Description:** Add `eval/e1/score.ts`. It takes the cases and the replies of one run, and returns the four measures for each case and in total. It never calls a model.

**Acceptance criteria:**
- [ ] For each case it records: valid (the reply parses and passes `checkOneChange`), correct target, correct after value, and, for a duplicate case, whether the reply named the right question.
- [ ] Totals: valid proposal rate, target accuracy, after-value accuracy, and duplicate check accuracy, each as a count of the cases that apply and a rate.
- [ ] Offline tests with written replies cover a correct reply, a reply that does not parse, a wrong target, a wrong value, a missed duplicate, and a false duplicate.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 11.
**Files likely touched:** `eval/e1/score.ts`, `eval/e1/score.test.ts`.
**Estimated scope:** Small to medium.

#### Task 13: Model output methods in the adapter

**Status:** done, 2026-11-25. `ModelRequest.output` is `tools`, `response_format`, or `json`. `tools` and `response_format` take an optional `strict`, which the adapter sends only when it is set, so E1 can measure both settings. `tools` sends `tool_choice: "required"` and `parallel_tool_calls: false`. All three methods need a JSON object. A `finish_reason` other than `stop` or `tool_calls` is a `bad-reply`, and so is the platform error "JSON Mode couldn't be met". `ModelReply` has optional `value`, `promptTokens`, and `completionTokens`. Source: the GLM 5.3 model page and its `sync-output.json`, read 2026-11-25.

**Description:** [Model Analysis](../doing/model-analysis.md#rules-for-glm-53-calls) rule 3 measures three output methods: `tools` with `tool_choice: required`, `response_format`, and plain JSON that code parses. Add an optional `output` to `ModelRequest` that selects one of them with a JSON schema. The reply gives the structured value for `tools` and `response_format`. With no `output`, the adapter works as now.

**Acceptance criteria:**
- [ ] With no `output`, the request to `env.AI` is unchanged. The existing tests pass without change.
- [ ] For `tools` and `response_format`, the adapter sends the schema in the form the Workers AI docs give for the model, and reads the reply strictly. A reply with no structured value is a `bad-reply` error.
- [ ] The adapter still sends no token cap and no reasoning setting. Tests use the fake AI binding.

**Verification:** `pnpm test`, `pnpm build`. Read the Workers AI docs for GLM 5.3 function calling and JSON mode first, and cite them in a comment.
**Dependencies:** None.
**Files likely touched:** `src/worker/model.ts`, `src/worker/model.test.ts`, `test/fake-ai.ts`.
**Estimated scope:** Small to medium.

#### Task 14: The E1 runner

**Status:** done, 2026-11-25. `eval/worker.ts` with `eval/wrangler.toml` is a local eval Worker with no route, no workers.dev URL, and no preview URL. It calls the same `workersAiModel` as the act route. `eval/prompt.ts` builds a fixed system part with the `OneChange` JSON schema (`one-change-schema.ts`), then the curated E1 context, then the request. Its SHA-256 hash is the prompt hash. `eval/runner.ts` paces at least 3 s between calls and retries a 429. Only a value or a `bad-reply` marks a pair as done, so a resume calls a pair again after a setup or platform error. The run stops after 3 such errors in a row. The prompt hash is checked before the first call. `run-e1.mjs` loads the runner through Vite `ssrLoadModule`. `scripts/copy-files.sh` leaves `eval/` out of the Workers copy, and a test proves it. The five configurations are `tools` and `response_format`, each with `strict` off and on, and `json`. The GLM 5.3 schema gives no `strict` default for `response_format`.

**Description:** Add a local eval Worker, `eval/worker.ts` with `eval/wrangler.toml`, that calls the same adapter as the act route. Add `eval/run-e1.mjs`, which sends each case to that Worker for each output method, paces the calls under 20 a minute, scores the replies with Task 12, and writes the results to `inputs/eval-runs/<date>/`. Nic runs it with `wrangler dev --remote`. The copy to the Workers repo leaves out `eval/`.

**Acceptance criteria:**
- [ ] Each run records the model id, the output method, the prompt hash, the duration of each call, tokens in and out where the reply gives them, and each 429.
- [ ] The eval Worker has no route and no deploy environment. `scripts/copy-to-workers.sh` leaves out `eval/`, and its test proves it.
- [ ] An offline test runs the runner against the eval Worker with the fake AI binding and a fixed reply for each case, and checks the result file.
- [ ] `README.md` has the run command for Nic.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs E1 on GLM 5.3.
**Dependencies:** Tasks 12 and 13.
**Files likely touched:** `eval/worker.ts`, `eval/wrangler.toml`, `eval/prompt.ts`, `eval/run-e1.mjs`, its test, `scripts/copy-to-workers.sh`, `README.md`.
**Estimated scope:** Medium.

### Checkpoint: E1

- [ ] Spec success criteria 10 and 11 pass offline.
- [ ] Nic runs E1 on GLM 5.3 with all three output methods and saves the results in `inputs/eval-runs/`.

### Phase 4: Docs

#### Task 10: Docs

**Status:** done, 2026-11-26. `docs/model-results.md` records the first E1 run. GLM 5.3 scores 30/30 on every measure with `json` and with `response_format`, strict on or off. `tools` with strict off sends nested values as text and scores 10/30. `tools` with strict on hangs to the provider limit on half its calls. The choice for slice 2 is `response_format` with strict on. E1 is saturated for GLM 5.3, so a harder set is needed to compare methods. An agent session ran E1 with Nic's approval, in the sandpit account. Both specs now record that approval. `testing-patterns.md` describes the synthetic question-set fixtures, the one-fault test, and the E1 tests.

**Description:** Record what slice 1 established, and the first E1 result.

**Acceptance criteria:**
- [x] `docs/core-contract-questions.md` has the answers to questions 6, 7, 8, and 9, with file and line. Done early on 2026-11-25, so that slice 2 can plan.
- [x] The slice table in `docs/rewrite-brief.md` says that apply and diff are in slice 2, and that E1 is in slice 1. Done early on 2026-11-25.
- [x] `docs/core-contract-questions.md` question 9 still holds after Task 6. The path of `control-types.ts` is correct.
- [ ] `docs/testing-patterns.md` describes the synthetic question-set fixtures and the rule that no fixture comes from `inputs/`.
- [ ] `docs/model-results.md` records the E1 run: model, output method, the four measures, duration, cost, and the method to keep. It holds no case or client data.
- [ ] `docs/index.md` lists the slice 1 spec and plan, and `docs/model-results.md`.

**Verification:** `/harness-audit` reports no tier-1 drift.
**Dependencies:** Tasks 3 to 9, Task 14, and Nic's E1 run.
**Files likely touched:** `docs/testing-patterns.md`, `docs/model-results.md`, `docs/index.md`.
**Estimated scope:** Small. Docs only.

### Phase 5: Dev test feedback

Nic tested phases 1 and 2 on dev on 2026-11-26. Find worked, including names with `/`. These four tasks fix the rest. Nic's decisions on 2026-11-26:

- Debug details sit behind a Debug switch in the top bar. The switch shows only in local dev and for `AdmSuperUsers`.
- Part 2 shows one summary line and the exceptions only. The checks that passed sit in a closed list.
- On Published, the checks that apply only to the saved version are left out.
- A question whose risk group is blank or white space only is correct. A rule or a rating file formula fills it.

#### Task 15: Debug switch

**Status:** done, 2026-11-26. `src/ui/debug.tsx` has `DebugProvider` and `useDebug()`. The Worker's session route decides: local dev mode, or an `AdmSuperUsers` access group in cookie mode. Own login opens only in local dev, so it needs no claim check.

**Description:** Add a Debug switch to the top bar. It shows only in local dev mode, or when the session's access group is `AdmSuperUsers`. Its state is kept in `localStorage` under `ss-assist.debug`, wrapped in try and catch, and the default is off. The UI reads it through one React context, `useDebug()`.

**Acceptance criteria:**
- [ ] The switch does not show for an `Administrators` user on a deployed host. A test proves it.
- [ ] The switch shows in local dev mode and for `AdmSuperUsers`. Its state survives a reload.
- [ ] With storage that throws, the page works and the switch is off.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic turns the switch on and off on localhost.
**Dependencies:** None.
**Files likely touched:** `src/ui/TopBar.tsx`, `src/ui/debug.tsx`, `src/ui/App.tsx`, tests.
**Estimated scope:** Small.

#### Task 16: The scheme source as the design shows it

**Status:** done, 2026-11-26. Part 1 shows one scheme row, open in place, with the A02 icons. Each question shows on one line: plain text, then the form name, then a type label from `control-type-labels.ts`. `plain-text.ts` parses with an inert `DOMParser` document only when the text holds `<` or `&`. The calculation page and the underwriting page, which SchemeServe generates and the admin screen does not show, are left out with Debug off, by Nic's decision. With Debug on, they show tagged, together with the API paths, the read times, and the field names. Departures from A02: no "N more" rows, because the pages start closed, and no "change lands here", because opening a scheme makes no change.

**Description:** Follow the source row of design A02 and B02.
- Part 1 shows one source row for the open scheme: the scheme name, the environment tag, the scheme id in mono, the time read, and "N pages, M questions". The row is open in place.
- The page rows show a chevron, the page title, the page id in mono, and "N questions" on the right.
- An open page lists one line for each question: the question text as plain text, then the form name in mono, then a plain type label on the right.
- The question text has its HTML tags removed and its entities decoded. It never renders as HTML. A long text is cut with an ellipsis, and the full text is in the `title`.
- A table or a multi-page question lists its columns the same way, indented.
- In Debug, the row also shows the API paths, the read time of each read, and the field names. The proposal data still holds two sources.

**Acceptance criteria:**
- [ ] One source row for the scheme, open in place, with the design's fields. No API path and no field names show when Debug is off.
- [ ] A question line shows plain text: `<b>Can you confirm</b>` shows as "Can you confirm". A test proves that no element from the text reaches the DOM.
- [ ] The type labels come from one map in `src/ui/control-type-labels.ts`. Examples: `DropDown` is "List", `Radio` with only the options Yes and No is "Yes/No", any other `Radio` is "Choice", `TableControl` is "Table". A type with no label shows its Core name. A test covers each label.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic compares part 1 with A02 in light and dark themes.
**Dependencies:** Task 15.
**Files likely touched:** `src/ui/QuestionSetTree.tsx`, `src/ui/parts/SourceRow.tsx`, `src/ui/LoopWorkspace.tsx`, `src/ui/control-type-labels.ts`, `src/ui/plain-text.ts`, `parts.css`, tests.
**Estimated scope:** Medium.

#### Task 17: Checks in plain words

**Status:** done, 2026-11-26. Part 2 shows the Code badge with a summary, then the problems, notes, and checks that did not run, in plain words. The checks that passed sit in a closed list. A row shows 5 findings, and the rest sit under "Show N more". The Core source, the check id, the finding target, and the parse path show only in Debug. On Published, `checksForVersion` leaves out the two saved-only checks and adds a note. A page is named by its title and page id, and a page that SchemeServe generates says so. The `check:<id>` issues still control Confirm, and part 2 shows each failure once.

**Description:** Part 2 shows the Code badge with one summary line, for example "11 checks: 10 passed, 1 note.". Below it, only the checks that failed or did not run show, each in plain words. A closed list, "Show all checks", holds the checks that passed.
- Each check has a plain title and a plain message for each finding. For example: "The question CommissionFromInsurer names a risk group that does not exist."
- Each check keeps its Core source, but the source shows only in Debug.
- On Published, `reserved-form-name` and `form-name-whitespace` are left out and not counted. A note says "Two checks apply to the saved version only."
- A check that did not run gives a reason in plain words, such as "The risk groups are visible only to a user of the owning account."

**Acceptance criteria:**
- [ ] With Debug off, part 2 shows no Core path. With Debug on, each row shows its source.
- [ ] The summary counts match the results. A Published proposal does not list or count the two saved-only checks.
- [ ] Every finding message and every reason that does not run is plain words, with no Core terms such as "save-check pass". A test lists each message.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens a scheme with Saved and with Published, and reads part 2.
**Dependencies:** Task 15.
**Files likely touched:** `src/ui/CheckList.tsx`, `src/ui/Proposal.tsx`, `src/domain/checks/*.ts` (titles and messages), `src/ui/useOpenScheme.ts`, tests.
**Estimated scope:** Medium.

#### Task 18: A blank risk group is correct

**Status:** done, 2026-11-26. `risk-group-exists` uses `isBlank`, so a null, empty, or white-space-only risk group gives no finding. A non-blank unknown name still does.

**Description:** `risk-group-exists` treats a risk group that is null, empty, or white space only as "no group", and gives no finding for it. Core files such a question under group 0, and Nic confirmed that this result is intended: a rule or a rating file formula fills it. A name that is not blank and matches no group stays a finding.

**Acceptance criteria:**
- [ ] A question whose risk group is `" "` gives no finding. A test proves it, together with the one-fault test.
- [ ] The spec row for `risk-group-exists` records Nic's decision.

**Verification:** `pnpm test`, `pnpm build`. Manual: scheme 71616 on dev shows no risk-group finding.
**Dependencies:** None.
**Files likely touched:** `src/domain/checks/warn/risk-group-exists.ts`, its test, `src/domain/checks/all-checks.test.ts`, `docs/specs/done/slice-1-domain-library.md`.
**Estimated scope:** Small.

#### Task 19: Theme control

**Status:** done, 2026-11-26. `src/ui/theme.tsx` keeps the choice in `localStorage` and sets `data-theme` on the root element. The top bar shows three toggle buttons for System, Light, and Dark beside the Debug switch, and `main.tsx` applies the stored theme before React renders.

**Description:** Nic asked on 2026-11-26 why he could not see a light and dark toggle. The design has none, and the theme follows the system. Add a theme control to the top bar, beside the Debug switch, for every user. The choices are System (the default), Light, and Dark. The choice stays in `localStorage` under `ss-assist.theme`.

**Acceptance criteria:**
- [ ] The control shows for every user, in the top bar beside the Debug switch, in light and dark.
- [ ] Light and Dark set `data-theme` on the root element. System removes it. A test proves each.
- [ ] The choice survives a reload (storage double). With storage that throws, the page works and the theme is System.
- [ ] No flash of the wrong theme on load (inline script or early apply), and the CSP still holds.

**Verification:** `pnpm test`, `pnpm build`. Manual: choose each theme, reload, and check that the choice stays.
**Dependencies:** Task 15.
**Files likely touched:** `src/ui/theme.tsx`, its test, `src/ui/TopBar.tsx`, its test, `src/ui/App.tsx`, `src/ui/main.tsx`, `src/ui/shell.css`.
**Estimated scope:** Small.

### Checkpoint: Dev test feedback

- [ ] Nic opens scheme 71616 with Saved and with Published, with Debug off and on, and compares part 1 with design A02.

### Checkpoint: Complete

- [ ] All tests pass and the build is clean.
- [ ] Spec success criteria 1 to 12 are met.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The parser rejects a real response because a type is wrong. | High in Task 3 | Task 1 types follow Core's models line by line. Task 3's manual check on dev finds a mismatch early. Nic may save a `/saved` response in `inputs/` to compare locally. |
| Slice 0 changes to `proposal.ts` conflict with Task 5. | Medium | Start after `fix/slice-0-echo-polish` merges. |
| The reserved list in Core changes. | Low | The list cites the Core commit. Task 7's test checks the length and the last entries. |
| A large set slows the tree. | Medium | Pages start closed. The tree renders an open page only. |
| The `OneChange` schema does not fit what slice 2 needs. | Medium | Slice 2 may extend the schema. The E1 cases and the scorer then change with it, and E1 runs again. |
| A GLM 5.3 call for one case takes long, and 90 calls at 20 a minute take at least 5 minutes. | Low | The runner paces the calls, writes each result as it arrives, and can resume from the last case. |

## Open questions

None.
