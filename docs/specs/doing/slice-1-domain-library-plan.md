---
type: Guide
title: "Plan: Slice 1, the domain library"
description: Ordered tasks with acceptance criteria and checkpoints for slice 1. Question-set types and parser, find and open a scheme, the question-set tree, the check runner, the fail and warn checks, and the docs.
tags: [plan, slice-1]
timestamp: 2026-11-25T00:00:00Z
---

# Plan: Slice 1, the domain library

Status: approved by Nic, 2026-11-25.
Spec: [Slice 1, the domain library](slice-1-domain-library.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 1 builds in three phases:

1. Open a scheme. The types and the parser carry the most risk, so they come first. Then find, open, and the tree. At the end of this phase, Nic opens a real scheme on dev.
2. The checks. The runner and its UI come with the first check. Each later task adds a group of checks that shows in the UI at once.
3. The docs.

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
T3 to T9 ── T10 docs
```

T1 and T2 can run in parallel. T6 to T9 can run in parallel after T5. T7 depends on the name index from T6.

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

**Description:** Add the checks `risk-group-exists`, `trigger-target-exists`, and `validator-target-exists`.

**Acceptance criteria:**
- [ ] `risk-group-exists` checks questions, columns, discounts, and charges. It gives `not evaluated` when the risk groups were not read.
- [ ] `trigger-target-exists` accepts the bare column name, the `<question>_<column>` name, and the question name, as `SER:298-300` does. A page trigger matches by page id only.
- [ ] A test with one synthetic set that holds one fault for each check gives exactly the expected findings. This is spec success criterion 5.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/checks/warn/*.ts`, `src/domain/checks/all-checks.test.ts`, `test/fixtures/question-sets/one-fault-each.json`.
**Estimated scope:** Medium.

### Checkpoint: The checks

- [ ] Spec success criteria 1, 4, and 5 pass.
- [ ] Nic opens two dev schemes and reviews part 2.

### Phase 3: Docs

#### Task 10: Docs

**Description:** Record what slice 1 established.

**Acceptance criteria:**
- [ ] `docs/core-contract-questions.md` has the answers to questions 6, 7, 8, and 9, with file and line, from the spec's "Facts from Core".
- [ ] The slice table in `docs/rewrite-brief.md` says that apply and diff are in slice 2.
- [ ] `docs/testing-patterns.md` describes the synthetic question-set fixtures and the rule that no fixture comes from `inputs/`.

**Verification:** `/harness-audit` reports no tier-1 drift.
**Dependencies:** Tasks 3 to 9.
**Files likely touched:** `docs/core-contract-questions.md`, `docs/rewrite-brief.md`, `docs/testing-patterns.md`.
**Estimated scope:** Small. Docs only.

### Checkpoint: Complete

- [ ] All tests pass and the build is clean.
- [ ] Spec success criteria 1 to 9 are met.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The parser rejects a real response because a type is wrong. | High in Task 3 | Task 1 types follow Core's models line by line. Task 3's manual check on dev finds a mismatch early. Nic may save a `/saved` response in `inputs/` to compare locally. |
| Slice 0 changes to `proposal.ts` conflict with Task 5. | Medium | Start after `fix/slice-0-echo-polish` merges. |
| The reserved list in Core changes. | Low | The list cites the Core commit. Task 7's test checks the length and the last entries. |
| A large set slows the tree. | Medium | Pages start closed. The tree renders an open page only. |

## Open questions

None.
