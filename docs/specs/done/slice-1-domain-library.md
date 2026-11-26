---
type: Guide
title: "Spec: Slice 1, the domain library"
description: Question-set types from Core's contract, a parser for the Core response, the name index, and the first checks. In the UI, open a scheme, choose the saved or the published question set, and see its pages, questions, and check results. No writes.
tags: [spec, slice-1, domain, question-set, checks]
timestamp: 2026-11-25T00:00:00Z
---

# Spec: Slice 1, the domain library

Status: approved by Nic, 2026-11-25. Complete, 2026-11-26. Moved to `done/`.
Source: slice 1 in [Rewrite Brief](../../rewrite-brief.md#slice-order). Core facts cite Core at commit `247c7db46`.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Facts from Core](#facts-from-core)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [The checks](#the-checks)
- [Contracts](#contracts)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

Slice 1 gives Assist its first domain code for schemes: types for a question set, a parser for the Core response, a name index, and a check runner.
Slice 2 adds the first operation, apply, and diff on top of it.

It ends with one feature that Nic can use in the UI on dev: open a scheme and see its question set and the check results. Nothing writes.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`.

User stories:

1. As a staff member, I select "Open or find" in the subject bar. I type part of a scheme name, or a scheme id. I see the matching schemes with name and id.
2. I choose a scheme and the version: Saved (the default) or Published. The subject bar shows a chip with the scheme name, id, and version.
3. Part 1 Context shows two sources: the scheme and its question set, with counts. I open the question-set source and see its pages in order, and the questions of each page in order, with form name, control type, and text.
4. Part 2 Action shows the method "code" and one row for each check: passed, failed, or not evaluated. A failed check lists each finding with its target and its source in Core or the named convention.
5. Part 3 reads "Nothing to confirm". Part 4 is empty.
6. I change the version chip from Saved to Published. Assist reads that version and shows a new proposal.
7. On a live hostname, the same flow works, because it only reads.

Out of scope: any write, apply and diff, Publish, the rules view, case work, a model call for this flow, and storage of the scheme or the question set.

Slice 1 also builds E1, the evaluation of one change, because E1 gates slice 2. See [E1 evaluation](#e1-evaluation). E1 adds the shape of one change, not its apply.

## Decisions for this slice

Nic's answers on 2026-11-25:

| Topic | Decision |
|---|---|
| Apply and diff | Move to slice 2, with its first operation. Slice 1 builds the types, the parser, the name index, and the checks. Update the brief's slice table in this slice. |
| E1 | In this slice, as [Model Analysis](../doing/model-analysis.md#decisions) decision 3 requires. Added on 2026-11-25. The E1 scorer checks a proposed change against the set without an apply, so apply stays in slice 2. |
| Version | Read either version. The open step offers Saved (default) and Published. A change of version reads that version again. |
| Warn checks | Only where Core changes the set without an error. Source: Core file and line. See [The checks](#the-checks) for which of them a read set can show. |
| Where the checks run | In the browser. The question set never goes to the Worker. The proposal method is `code`. The Worker keeps the model calls. This is a departure from "Act is Worker code" in the loop contract. It applies when Act needs no model. |

## Facts from Core

Each fact cites `../SchemeServe.Core` at `247c7db46`. `QSA` is `SchemeServe.QuestionSetsApi`. `SER` is `QSA/BLL/QuestionSetSerializerService.cs`. `QSD` is `QSA/DAL/QuestionSetsData.cs`. `QCT` is `QSA/Models/SchemeServeObjects/QuestionControlTypes.cs`.

Read routes:

| Need | Route | Source |
|---|---|---|
| Find schemes | `GET /schemes/?Search=&Skip=&Size=`. `Search` is `Name LIKE %x%`. `Size` is 1 to 100, default 20. No id filter. | `CrudController.cs:116-127`, `SchemeQueryOptions.cs:6-22`, `SchemesDb.cs:98-103`, `PageOptions.cs:25-50` |
| One scheme | `GET /schemes/{id}`. Returns `Scheme`. | `SchemesController.cs:52-89` |
| Saved set | `GET /questionsets/scheme/{id}/saved`. Returns `QuestionSet`. | `QSA/Controllers/QuestionSetsController.cs:69-85` |
| Published set | `GET /questionsets/scheme/{id}/published`. Returns `QuestionSet`. | `QuestionSetsController.cs:39-55` |

- Both `Administrators` and `AdmSuperUsers` may call these routes. `Administrators.json:1067-1087`, `:1273-1294`. `AdmSuperUsers.json:1`.
- The scheme list hides disabled schemes from a master user. `SchemesDb.cs:83-85`.
- The question set has no paging. Core returns the whole set. `QSD:203-255`.
- Risk groups are in the response only for a master user of the owning account. Other users get an empty list. `SER:144-153`.
- `FormName` is the question key. The read does not set `QuestionId`. A column has no id. Its reference name is `<question>_<column>`. `SER:298-300`, `SER:622-674`.
- The read changes the set before it returns it:
  - It removes a question trigger or page trigger whose target is missing. `SER:139`, `SER:289-326`.
  - It removes a validator whose rule names a missing question. `SER:329-368`.
  - It turns `YesNo` and `YesNoDropDown` into `Radio` and `DropDown`. `SER:589-603`, `SER:744-758`.
  - It turns an unknown control type into `Text`. `SER:581-587`.
  - It gives a column with no form name a generated `TEMPID` name. `SER:829-833`.
- Every question-set read calls `GetOrCreateQuestionName("IPT")` and `("PolicyFee")`. If a name row is missing, Core inserts it. `QSD:296-297`, `QSA/DAL/QuestionsDb.cs:157-165`. This is a Core side effect of a GET. Assist sends no write.

These facts answer questions 6, 7, 8, and 9 in [Core Contract Questions](../../core-contract-questions.md#question-sets-and-risk-groups). Write the answers there in this slice.

## Tech stack

No change from slice 0. No new dependency.

## Commands

No change from slice 0. See CLAUDE.md Common Commands.

## Project structure

New files only. The slice 0 layout stays.

```
ss-assist-app/src/
  domain/question-set/
    types.ts            # the QuestionSet tree, from Core's models
    control-types.ts    # the accepted control types, multi-row types, composite suffixes, load and discount types
    reserved-names.ts   # Core's reserved form names
    parse.ts            # parseQuestionSet(json): typed set or parse issues
    names.ts            # the name index
    summary.ts          # counts for the Source row
  domain/checks/
    types.ts            # Check, CheckResult, Finding
    run-checks.ts       # runs every check, never throws
    fail/*.ts           # one file for each fail check
    warn/*.ts           # one file for each warn check
  client/schemes.ts     # findSchemes, getScheme, getQuestionSet(version)
  ui/
    FindScheme.tsx      # the find panel
    SchemeChip.tsx      # the subject chip with the version choice
    QuestionSetTree.tsx # the open body of the question-set source row
    CheckList.tsx       # the check rows in part 2
    useOpenScheme.ts    # load, then checks, then the proposal
```

## Module structure

The slice 0 import rule stays: `domain` imports nothing from the other parts.

### domain/question-set

- `types.ts`: one type for each Core model in the `QuestionSet` tree: `QuestionSet`, `QuestionPage`, `Question`, `TableColumn`, `QuestionOption`, `TableDiscount`, `TableCharge`, `RiskGroup`, `RiskGroupModifier`, `InsurerValue`, `PageTrigger`, `QuestionTrigger`, `Validator`, `Rule`, and the enums. Each type has a comment with its Core file and line. The types cover every property that Core serializes, so that slice 2 can send a set back without loss.
- `control-types.ts`: the `All` list (`QCT:519-590`), the multi-row types (`TableControl`, `MultiPage`), the composite suffixes (`QCT:163-290`), and the load and discount types (`QCT:150-156`). The match ignores case, as Core does (`QCT:628-637`).
- `reserved-names.ts`: the list in `QSA/BLL/QuestionSetsService.cs:23-292`, copied as data. The match is exact and case-sensitive, as Core does.
- `parse.ts`: `parseQuestionSet(json: unknown): { ok: true; set: QuestionSet } | { ok: false; issues: ParseIssue[] }`. It checks the shape at the boundary. It never throws. A missing list becomes a parse issue, not an empty list.
- `names.ts`: `buildNameIndex(set)`. It lists every question form name, every `<question>_<column>` name, and every generated composite name, with the page and position of each.
- `summary.ts`: counts for the Source row: pages, questions, columns, triggers, validators, risk groups. Counts and field names only.

### domain/checks

- A `Check` has `id`, `level` (`fail` or `warn`), `source` (Core file and line), `title`, and `run(input): CheckResult`.
- The input is `{ set, nameIndex, version, savedNames, riskGroupsRead }`. `savedNames` is the set of form names in the last saved set, or `null` when Assist did not read it.
- A `CheckResult` has `state` (`passed`, `failed`, or `not evaluated`), `findings` (target and message), and `reason` when not evaluated.
- `runChecks(input)` runs every check. A check that throws gives `not evaluated` with the reason. It never shows a guess.

### client

- `schemes.ts`: `findSchemes(api, text)`. If the text is a whole number, call `GET /schemes/{id}`. Otherwise call `GET /schemes/?Search=` with `Size=100`. `getScheme(api, id)`. `getQuestionSet(api, id, version)`. Each returns the slice 0 `ApiResult`. No call other than GET.

### ui

- `SubjectBar.tsx`: "Open or find" becomes active. With a scheme open, it shows `SchemeChip`.
- `FindScheme.tsx`: a text box and a result list. Each row shows name and id. A version choice: Saved (default) and Published. It shows "Showing 100 of more. Type more of the name." when the page is full.
- `SchemeChip.tsx`: scheme name, id in mono, and the version. A change of version opens the scheme again with that version.
- `useOpenScheme.ts`: the loop, see below. It discards a result that arrives after the person opens another scheme.
- `QuestionSetTree.tsx`: pages in order. Under each page, its questions in order: form name in mono, control type, text. A table or multi-page question shows its columns. The tree reads the set from memory only.
- `CheckList.tsx`: one row for each check: state, title, level, source. A failed row opens to its findings.

The loop for "open a scheme":

1. **Load.** The browser reads `GET /schemes/{id}`, then the chosen version of the question set. It records two sources. Each source holds counts and field names, never values.
2. **Act.** The browser parses the set, builds the name index, and runs the checks. The method is `code`. A parse failure gives a blocking issue and no check results.
3. **Apply.** Part 3 has no steps. The Confirm box is blocked with the reason "Nothing to confirm".

`notRead` lists what Assist did not read, for example "Risk groups: Core returns them only to a user of the owning account" when the list is empty and the user is not of the owning account.

## The checks

A fail check is a condition that makes Core refuse the next save of this set. A warn check is a condition where Core changes the set without an error.
Each check carries its source. The `On a read set` column says whether a set that Core returned can show a finding. Checks that cannot are still built and tested now, because slice 2 runs them on a proposed set.

Fail checks:

| Id | Condition | Source | On a read set |
|---|---|---|---|
| `main-risk-group` | No risk group has the name `Main`. Not evaluated when the risk groups were not read. | `QuestionSetsService.cs:346-350` | Yes |
| `unique-form-name` | A question form name or a `<question>_<column>` name occurs twice, in the save-check pass or in the serializer pass. The serializer pass also holds the nine calculation-page names when the set has no `PageCalculation` page. | `QuestionSetsService.cs:383-395`, `:427-437`, `QuestionSetSerializerService.cs:924-936`, `:954-957`, `:1099-1102`, `QuestionPage.cs:42-166` | Yes |
| `reserved-form-name` | A form name or a `<question>_<column>` name is in the reserved list, and is not in `savedNames`. Not evaluated when `savedNames` is `null`. | `QuestionSetsService.cs:377-381`, `:419-425` | No: on the saved set every name is in `savedNames` |
| `form-name-whitespace` | A form name or a `<question>_<column>` name has whitespace, and is not in `savedNames`. Not evaluated when `savedNames` is `null`. | `QuestionSetsService.cs:397-401`, `:440-444` | No, as above |
| `composite-suffix-conflict` | A generated `<name>_<suffix>` of a composite type equals another name. | `QuestionSetsService.cs:403-413`, `:446-456`, suffixes `QCT:163-290` | Yes |
| `control-type-known` | A question or a column has a control type that is not in `All`. | `QCT:685-699`, `TableColumn.cs:44-46` | No: the read turns it into `Text` |
| `required-fields` | A required field is missing: question and column `FormName` and `ControlType`, `QuestionPageId`, risk group `Name`, modifier `Text` and `FormName`, discount and charge `RiskGroup`, trigger `Rules`, `PageName`, `TargetQuestion`, rule `TestQuestionName`. Or `QuestionPages` is empty. | `Question.cs:76-77,107-108`, `TableColumn.cs:24-47`, `QuestionPage.cs:17-32`, `QuestionSetInput.cs:17-23`, `RiskGroup.cs:17-19`, `RiskGroupModifier.cs:32-47`, `TableDiscount.cs:23`, `TableCharge.cs:20`, `PageTrigger.cs:10-17`, `QuestionTrigger.cs:10-17`, `Rule.cs:77-83` | Rarely |
| `no-load-discount-on-page` | A page question has type `TotalLoad`, `TotalDiscount`, `TableLoad`, or `TableDiscount`. Core refuses this at publish, after it writes the template row. | `QSD:641-644`, `QCT:150-156` | Yes |

Warn checks:

| Id | Condition | Source | On a read set |
|---|---|---|---|
| `risk-group-exists` | A page question names a `riskGroup` that no risk group has as its `Name` or `ReportName`. The match is case-sensitive. Publish then files the question under group 0. A blank or white-space-only risk group is not a finding, by Nic's decision of 2026-11-26: a rule or a rating file formula fills it. Not evaluated when the risk groups were not read. | `QSD:557-576` | Yes |
| `trigger-target-exists` | A question trigger names a missing question, or a page trigger names a missing page id. Core removes the trigger on read. | `SER:289-326` | No: the read removed it |
| `validator-target-exists` | A validator rule names a missing question. Core removes the validator on read. | `SER:329-368` | No, as above |

On the saved set, most fail checks are expected to pass, because Core ran them at the last save.
The value in slice 1 is the runner, the types, and a first view of a real set. Slice 2 runs the same checks on each proposed change.

Not in slice 1: the experiment's other candidate checks. Core does not reject them, and they have no named underwriter source. The two known Core defects that give 500 at save (modifier `InsurerValues`, and the `NotContains`, `Email`, and `DataType` test types) become checks in slice 2, where a save can hit them.

## Contracts

The proposal shape gains one optional field, `action.checks: CheckResult[]`. Slice 0 code ignores it.
A failed fail check also adds a blocking issue. A failed warn check also adds an issue that does not block. This keeps the Confirm rule in one place for slice 2.

`validateProposal` adds one check: every `CheckResult` has a non-empty `source`.

## E1 evaluation

Source: [Model Analysis](../doing/model-analysis.md#evaluation-sets), rows E1 and "How a run works". E1 measures GLM 5.3 on the slice 2 task: propose one change to a question set from a request in words.

### The one-change shape

`src/domain/change/one-change.ts`. The model returns one JSON object. Code reads it strictly.

| `op` | Fields | Meaning |
|---|---|---|
| `add-question` | `page` (page id), `after` (form name or `null` for the start), `question`: `formName`, `controlType`, `text`, `required`, optional `options` | Add a new question to a page. |
| `update-question` | `formName`, `field` (`text`, `helpText`, `required`, `controlType`), `value` | Change one field of one question. |
| `add-option` | `formName`, `option`: `key`, `value` | Add an option to a select question. |
| `duplicate` | `formName`, `reason` | The request asks for a question that exists. Name it, and make no change. |

`checkOneChange(change, set, nameIndex)` returns the problems of a change: the page or question does not exist, an added form name exists, the field is not allowed for the operation, or an option is added to a question that has no options. It uses the name index from Task 6. It does not apply the change. Slice 2 adds the apply, and may extend this shape.

### The cases

`eval/e1/question-set.json` is one synthetic set, written from Core's models and from the shape of the exports, with no name, label, or value from an export (Model Analysis decision 1). It has at least 4 pages, 40 questions, one table, and select questions with options.

`eval/e1/cases.json` holds 30 cases. Each has an id, the request in words, and the expected change.

| Kind | Cases |
|---|---|
| Add a question | 12 |
| Change one field | 8 |
| Add an option | 6 |
| A request for a question that exists | 4 |

### The scorer

`eval/e1/score.ts` measures by coverage, for each case and in total:

- **Valid proposal rate.** The reply parses as one change and `checkOneChange` finds no problem.
- **Correct target.** The page and position, or the form name, equal the expected ones.
- **Correct after value.** The new question, the field value, or the option equals the expected one. Text compares after trim and case fold.
- **Duplicate check accuracy.** For the 4 duplicate cases, the reply is `duplicate` and names the right question. For the other 26, the reply is not `duplicate`.

### The run

1. `eval/worker.ts` is a local Worker with its own `eval/wrangler.toml`. It has no route and no deploy environment. It calls the same model adapter as the act route.
2. `eval/run-e1.mjs` sends each case for each output method: `tools`, `response_format`, and plain JSON. It paces the calls under 20 a minute.
3. Nic runs it with `wrangler dev --remote`, so the AI binding is real. An agent session does not run it.
4. The results go to `inputs/eval-runs/<date>/`, which git ignores. Each run records the model id, the output method, the prompt hash, the duration of each call, tokens in and out, and each 429.
5. The agent writes the summary in `docs/model-results.md`, with no case or client data.

The model adapter gets an optional `output` setting for the three methods. With no setting it works as in slice 0. It still sends no token cap and no reasoning setting.

## Code style

Same as slice 0. In addition:

- Each check is one file with one exported `Check`. Its `source` is a string with the Core path and line.
- Domain code returns typed results. It throws only for a broken rule.

```ts
export const mainRiskGroup: Check = {
  id: "main-risk-group",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350",
  title: "A risk group named Main exists",
  run: ({ set, riskGroupsRead }) =>
    !riskGroupsRead
      ? notEvaluated("The risk groups were not read.")
      : set.riskGroups.some((g) => g.name === "Main")
        ? passed()
        : failed([{ target: "riskGroups", message: 'No risk group has the name "Main".' }]),
};
```

## Testing strategy

- vitest. Tests sit beside the code.
- `domain/question-set`: parse tests for a valid set, each missing list, a wrong type, and an unknown field. Name index tests for columns and composite suffixes.
- `domain/checks`: for each check, one test that passes, one that fails, and one that is not evaluated where the check allows it. A test asserts that every check has a source.
- Fixtures: synthetic question sets in `test/fixtures/question-sets/`, written from Core's models. No fixture comes from `inputs/`.
- `client`: `findSchemes` with a fake `fetch`: an id, a name, a full page, and an error. A test proves that each call is a GET.
- `ui`: one test runs "open a scheme" with a fake `fetch`, from "Open or find" to the check list. One test changes the version and proves a second read. One test proves that the question set is not in `localStorage` or `sessionStorage` and is not sent to `/api/*`.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Cite Core file and line for every type and every check.
- Run `pnpm test` and `pnpm build` before each commit.

Ask first:

- Add a dependency.
- Add a check that has no Core source or named convention.
- Change the proposal shape beyond `action.checks`.

Never:

- Write to SchemeServe, or send a non-GET call, in this slice.
- Send the scheme or the question set to the Worker. The E1 eval Worker is local only, and it reads only the synthetic E1 set.
- Run E1 against the real AI binding from an agent session without Nic's approval. Nic approved the run of 2026-11-26.
- Store the scheme or the question set in browser storage.
- Commit a file from `inputs/`, or build a fixture from one.
- Call SchemeServe from an agent session.

## Success criteria

1. `pnpm test` and `pnpm build` pass.
2. On localhost, signed in to dev, Nic finds a scheme by part of its name and by its id.
3. Nic opens the saved set, then the published set, of one scheme. The tree shows every page and question in Core's order.
4. Part 2 shows every check with its state and source. No check shows a result that it did not evaluate.
5. A synthetic set with one fault for each check gives exactly the expected findings in a test.
6. No request to `/api/*` holds question-set data. A test proves it.
7. On a live hostname the flow works, and the client sends no call other than GET.
8. `docs/core-contract-questions.md` has the answers to questions 6, 7, 8, and 9, with file and line.
9. The brief's slice table says that apply and diff are in slice 2.
10. The E1 cases, `checkOneChange`, and the scorer have offline tests that pass.
11. The E1 runner runs offline against the fake AI binding in a test, and `eval/` is not in the copy to the Workers repo.
12. A GLM 5.3 run of E1 records the valid proposal rate, the accuracy measures, the duration of each call, and the cost for each output method, in `docs/model-results.md`.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A large set, with many pages, questions, or options, makes a large tree. | Medium | Pages start closed. The tree renders the questions of an open page only. |
| The types differ from the JSON that the API sends, for example in null handling or a property that Core adds. | Medium | Key names are camelCase, as the exports in `inputs/` show. The parser accepts null where Core's type allows it. Before the build, Nic may save one `/saved` and one `/published` response in `inputs/`, to compare locally. That file is never committed. |
| A question-set read can insert the `IPT` or `PolicyFee` name row in Core. | Low | Core's side effect, once for each database. Recorded here and in the contract questions. |
| An AdmSuperUser of another account gets no risk groups. | Low | The risk-group checks are not evaluated, and `notRead` says why. |

## Open questions

None.
