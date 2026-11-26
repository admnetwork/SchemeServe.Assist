---
type: Guide
title: "Spec: Slice 2, scheme edit"
description: The first write. The person asks for one change to a question set in words. GLM 5.3 proposes it, code applies it, checks it, and diffs it. One Confirm saves the set, reads it back, and then publishes it, with Publish as a step that the person can leave out.
tags: [spec, slice-2, question-set, write, publish, model]
timestamp: 2026-11-25T00:00:00Z
---

# Spec: Slice 2, scheme edit

Status: approved by Nic, 2026-11-25.
Source: slice 2 in [Rewrite Brief](../../rewrite-brief.md#slice-order). Core facts cite `../SchemeServe.Core` at commit `247c7db46`.
Depends on: [Slice 1](../done/slice-1-domain-library.md), including its E1 evaluation, and [Model Analysis](model-analysis.md).

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Facts from Core](#facts-from-core)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [The operations](#the-operations)
- [The new checks](#the-new-checks)
- [The loop](#the-loop)
- [Contracts](#contracts)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

Slice 2 is the first write. It is the loop that ran on dev first in the experiment: load a question set, propose one change, Confirm, read back, Publish.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`, with a scheme open from slice 1.

User stories:

1. As a staff member, I open a scheme on the Saved version. I type a request in words, for example "Add a yes or no question after the trading name that asks if the business has a website".
2. Assist shows a proposal. Part 1 shows the scheme, the saved set, and the curated context that went to the model. Part 2 shows the method "model", the model id, the duration, the model's change as evidence, and every check result on the changed set.
3. Part 3 shows two steps. Step 1, "Save the question set", lists each changed item with its before and after values. Step 2, "Publish the saved set", lists what Publish does. Step 2 is included by default. I can leave it out.
4. When a fail check fails, Confirm is blocked, and the reason names the check.
5. I select Confirm. Assist reads the saved set again. If it changed since the load, Assist does not save, and it offers to load the set again.
6. Assist saves. It compares the set that Core returns with the proposed set. Part 4 shows "done" or "failed" for step 1, with the read-back result.
7. If step 2 is included and step 1 passed its read-back, Assist publishes. It reads the published set and compares it with the saved set. Part 4 shows the result of step 2.
8. When the request asks for a question that exists, the proposal names that question and has no steps.
9. On live, the proposal shows, but it has no steps. Confirm is blocked with the reason "Live is read-only".

Out of scope: a form editor for a person's own edit, more than one change in one proposal, risk group changes other than the main insurer and the removal of modifier insurer values, triggers, validators, columns (including a column's lookup), a change to the Published version without a save, the rules view, case work, and Clef.

## Decisions for this slice

Nic's answers on 2026-11-25:

| Topic | Decision |
|---|---|
| Who states the change | GLM 5.3 proposes it from the person's words. E1, in the slice 1 plan, measures this task and gates slice 2. |
| Operations | Add a question, change fields of a question, remove a question, add an option, and change an option. |
| Publish | Step 2 of the same proposal. One Confirm runs save, read-back, then Publish. The person can leave out step 2 before Confirm. |
| A save by someone else | Just before the save, read the saved set again. If it differs from the set that the proposal used, do not save. Offer to load it again. |

Decisions that follow from these answers and from the rules. Nic confirmed each one on 2026-11-25:

| Topic | Decision | Reason |
|---|---|---|
| Base version | A change applies to the Saved version only. On the Published version, the composer says "Open the Saved version to make a change." | Save writes the saved file. Publish reads the saved file (`QSD:68-71`). |
| Context sent to the Worker | The browser sends a curated context to `POST /api/act`: page ids and titles in order, and for each question its form name, control type, text, help text, info text, required flag, and options. Since plan Task 15, it also holds each risk group name with the name of its insurer, and the names of the scheme's insurers. It never holds an insurer id or another risk group field. No modifier, trigger, validator, or rate goes to the Worker. | The model needs the names to place a change. Nic decided on 2026-11-26 that the model needs the risk group and insurer names to set an insurer, and code finds the id. Slice 1 kept the set out of the Worker, because Act needed no model there. The brief allows scheme data in the Worker for the length of one request. |
| Where apply runs | The Worker returns the model's change only. The browser parses it, applies it, runs the checks, and builds the diff. | Before and after values come from the record, never from model text. One copy of the set stays in the browser. |
| E1 for the new operations | Add cases for remove-question, update-option, and the `infoText` field to E1, and run E1 again before the model proposes them. | Model Analysis: build each set before the slice that uses the task. |
| Risk groups not read | When the risk groups were not read, step 1 is blocked. | Save needs at least one risk group (`QuestionSetInput.cs:21-22`). Publish deletes each risk group, except `Main`, that the set does not hold (`QSD:525-532`). An empty list would delete them. |
| Write routes | The client allows a non-GET call only to the two routes of this slice. | The brief keeps a write allowlist. Today `canSend` lets any non-GET call through when `canWrite` is true. |
| Orphan test question | A warn check reports a trigger rule that tests a missing question. Nic's answer on 2026-11-26. | Core saves it without a check, and the read keeps it. |
| Repeated option value | `update-option` refuses a value that another option of the question has, as `add-option` does. Nic's answer on 2026-11-26. | The same rule for both option operations. |
| Output method | `response_format` with `strict: true`. `json` is the fallback. | The first E1 run, in [Model Results](../../model-results.md#choices). |

## Facts from Core

`QSA` is `SchemeServe.QuestionSetsApi`. `SER` is `QSA/BLL/QuestionSetSerializerService.cs`. `QSD` is `QSA/DAL/QuestionSetsData.cs`. `QSS` is `QSA/BLL/QuestionSetsService.cs`.

Write routes:

| Need | Route | Source |
|---|---|---|
| Save | `POST /questionsets/scheme/{id}/`. Body: the whole `QuestionSetInput`. Returns the last saved set, read again. | `QSA/Controllers/QuestionSetsController.cs:164-184`, `QSD:123-131` |
| Publish | `POST /questionsets/scheme/{id}:publish` with no query. Publishes the saved file `qbuilding.xml`. Returns the published set. | `QuestionSetsController.cs:192-221`, `QSD:68-71`, `QSD:98-121` |

- `Administrators` has `C` on `/questionsets/scheme/{id}` and `U` on `/questionsets/scheme/{id}:publish` (`BaseApi/PermissionsJson/Administrators.json:1061-1087`).
- The body needs at least one page and at least one risk group (`QuestionSetInput.cs:17-22`).

Save:

- Core runs `ValidateQuestionSet` first. A failure gives 400 with a JSON object of form name to a list of errors (`QSS:341-472`, the throw at `:470`). These are the slice 1 fail checks.
- The validation changes the input: a question that is not a `Spacer` and has empty text gets the text `" "` (`QSS:459-463`).
- Core converts the set to XML and writes it as one file, `questions/scheme_id_{id}/qbuilding.xml`. It first copies the old file to a backup with the date, time, and user name in its name (`QSD:386-404`).
- There is no concurrency token. The write replaces the file (`QSD:401`). The last save wins.
- After the write, Core reads the set again and returns it (`QSD:129`). So the response passes through the read changes that slice 1 lists.

Publish:

- Publish creates a new template row in the database (`QSD:469`).
- It patches each risk group whose name matches an existing one, and creates the others (`QSD:476-519`).
- It deletes each existing risk group, except `Main`, whose id the set does not hold (`QSD:523-532`).
- It publishes the pages in parallel and waits for all of them (`QSD:534-546`). Nothing wraps these writes in one transaction. A failure can leave a partial publish.
- Publish refuses a load or discount type on a page, after it writes the template row. Slice 1 check `no-load-discount-on-page` covers this (`QSD:641-644`).

Defects that the new checks guard:

- **Test types with no read.** The save writes a validator or trigger rule with the test type `NOT_CONTAINS`, `EMAIL`, or `DATATYPE` (`SER:1285`, `:1307`, `:1432`). The read has no case for these three, and throws "Unhandled Test Type" (`SER:455-536`). So the save writes the file, then answers 500. Every later read of the saved set fails until someone repairs the file.
- **Modifier insurer values.** The save writes each insurer value as attributes of the modifier element, not of the `InsurerValue` element. Each `InsurerValue` element is empty (`SER:1379-1389`). Slice 1 records that this gives 500 at save. Task 1 of the plan confirms the failure point in Core. The read also fails on a set that holds insurer values: the parser calls `Add` on a null dictionary (`TemplateParser.cs:359-368`). So a set read from Core never holds them.

These facts answer the save half of questions 6 and 7 in [Core Contract Questions](../../core-contract-questions.md#question-sets-and-risk-groups). Write the answers there in this slice.

## Tech stack

No change from slice 1. No new dependency.

## Commands

No change. See CLAUDE.md Common Commands.

## Project structure

New files only. The slice 1 layout stays.

```
ss-assist-app/
  src/
    domain/change/
      one-change.ts        # from slice 1 E1: the type, parseOneChange, checkOneChange. Extended here.
      apply.ts             # applyChange(set, change): the new set, or problems
      diff.ts              # diffSets(before, after): DiffEntry[]
      read-back.ts         # compareReadBack(expected, returned): match, or differences
      context.ts           # curatedContext(set): the context for the model
    domain/checks/fail/
      rule-test-type.ts    # new
      modifier-insurer-values.ts  # new
    client/question-sets.ts  # saveQuestionSet, publishQuestionSet
    client/allowlist.ts      # gains the write-route allowlist
    worker/routes/act.ts     # gains the scheme-edit task
    worker/prompts/one-change.ts  # the fixed part of the prompt
    ui/
      useSchemeEdit.ts     # request, then proposal
      useConfirm.ts        # the step runner for this proposal
      StepDiff.tsx         # before and after rows of a step
  eval/e1/cases.json       # gains the cases for the new operations
```

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

### domain/change

- `one-change.ts`: slice 1 builds `OneChange`, `parseOneChange`, and `checkOneChange` for `add-question`, `update-question`, `add-option`, and `duplicate`. Slice 2 adds `remove-question` and `update-option`, and the field `infoText`. See [The operations](#the-operations).
- `apply.ts`: `applyChange(set, change): { ok: true; set: QuestionSet } | { ok: false; problems: Problem[] }`. It never changes its input. It calls `checkOneChange` first. It never throws.
- `diff.ts`: `diffSets(before, after): DiffEntry[]`. A `DiffEntry` has `kind` (`added`, `removed`, `changed`), `path` (page id, form name, field, option key), `before`, and `after`. Both values come from the two sets. The order is page order, then question order.
- `read-back.ts`: `compareReadBack(expected, returned)`. It parses the returned set and diffs it with the expected set. It ignores the changes that Core makes on read and on save, as listed in [Facts from Core](#facts-from-core) and in the slice 1 facts. Each ignored change has its source in a comment. Any other difference is a mismatch.
- `context.ts`: `curatedContext(set)`. It returns the fields in the decision table, and the name index. It returns no risk group, modifier, trigger, validator, or rate.

### client

- `question-sets.ts`: `saveQuestionSet(api, schemeId, set)` and `publishQuestionSet(api, schemeId)`. Publish returns the `ApiResult`. Save returns `SaveResult`: the `ApiResult`, or an `invalid` result with typed issues for a 400. Core writes the 400 as ProblemDetails, with the object of form name to errors as JSON text in `title` (`BaseApi/.../BadRequestExceptionWriter.cs:58-73`).
- `allowlist.ts`: `canSend` allows a non-GET call only to an entry in `WRITE_ROUTES`: `POST /questionsets/scheme/{id}/` and `POST /questionsets/scheme/{id}:publish`, where `{id}` is a whole number. The auth routes stay as they are.

### worker

- `routes/act.ts`: a new task, `scheme-edit`. The body holds the request text and the curated context. The Worker calls GLM 5.3 through the adapter, with the output method that won E1. It parses the reply with `parseOneChange`. It returns the change, the model id, and the duration. It does not apply the change. A reply that does not parse gives a blocking issue, and no change.
- The Worker stores nothing from the body, and logs no field of the context.
- `prompts/one-change.ts`: the fixed part of the prompt goes first, so that cached input applies (Model Analysis, GLM rule 4).

### ui

- `useSchemeEdit.ts`: the composer sends the request when a Saved set is open. It runs the loop below.
- `useConfirm.ts`: the step runner. It runs the included steps in order. A step that depends on a failed step is "not run".
- `StepDiff.tsx`: one row for each `DiffEntry`: path in mono, before, after. A removed question shows its whole before value.
- Part 3 shows the include control on step 2. Step 1 cannot be left out.

## The operations

Each operation changes one item. The model returns one change for each request.

| `op` | Fields | Problems that `checkOneChange` finds |
|---|---|---|
| `add-question` | `page`, `after` (form name or `null` for the start), `question`: `formName`, `controlType`, `text`, `required`, optional `options` | No such page. `after` is not on that page. The form name exists in the name index. The control type is a multi-row, load, or discount type. |
| `update-question` | `formName`, `field` (`text`, `helpText`, `infoText`, `required`, `controlType`), `value` | No such question. The field is not in the list. A control type change to or from a multi-row, load, or discount type. A change to a type with options when the question has none. |
| `remove-question` | `formName` | No such question. The question is on the calculation page. |
| `add-option` | `formName`, `option`: `key`, `value` | No such question. The question has no options list. The key exists on that question. |
| `update-option` | `formName`, `key`, `value` | No such question. No option with that key. Another option of the question has the value. |
| `duplicate` | `formName`, `reason` | No such question. |

A `duplicate` change makes a proposal with no steps. Part 2 shows the named question and the reason.

`remove-question` shows each trigger and validator that names the question in part 3, as a side effect:

- Core removes a question trigger whose `TargetQuestion` is the removed question, on the next read (`SER:288-326`). The warn check `trigger-target-exists` reports it.
- Core removes a validator when any of its rules names the removed question, on the next read (`SER:328-368`). The warn check `validator-target-exists` reports it.
- A trigger whose rule tests the removed question as its `TestQuestion` stays. The save writes it without a check (`SER:1270-1290`). The warn check `test-question-exists` reports it. Part 3 lists it as a trigger that stays.

## Quote types and lookup questions

Status: decided. Nic approved the lookup design on 2026-11-26.

### Quote types (decided)

Nic's answers on 2026-11-26. Many schemes have questions that show on one quote type only.

- `add-question` takes three optional flags: `showOnFirstPremiumQuote`, `showOnMtaQuote`, and `showOnRenewalQuote`. A flag that the change leaves out is true. Core's XML default is true (`QSA/Models/SchemeServeObjects/QuestionFromXml.cs:93`, `:103-104`). A false flag skips the question for that quote type (`SchemeServe.QuoteApi/DAL/ValidationData.cs:83-96`).
- `update-question` may change each of the three flags. Each is a boolean field.
- Part 3 shows the three flags of an added question, so the person sees them before Confirm.

### Lookup questions (decided)

Nic needs to create questions that use a data lookup. Today the operations cannot carry the lookup, so a lookup question would save with no lookup.

Facts from Core:

- The question field is `fileLookup`. It holds the id of a data lookup (`QSA/Models/QuestionSets/Question.cs:105`). The save adds the prefix `DATALOOKUP_ID_` to an id that starts with a digit (`SER:1048-1054`). The read removes it (`SER:694-698`).
- Core keeps `fileLookup` only for `FileLookup`, `DataLookupCascade`, and `TextValidationFromLookup` (`SER:108-113`). For any other type, the save and the read clear it (`SER:1043-1046`, `SER:676-679`).
- `GET /datalookups/?search=` lists the data lookups, with paging (`SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:57-58`). `Administrators` may read it (`BaseApi/PermissionsJson/Administrators.json:686-687`).

Design:

1. **Load.** When a Saved set is open, the browser also reads every page of `GET /datalookups/`. It records a source with the count. It keeps each lookup's id and name in memory. It reads no lookup rows.
2. **Context.** Some accounts have thousands of lookups, so the curated context sends a shortlist, not every lookup. Code picks the lookups whose names share a word with the request, and sends their ids and names. It sends no lookup rows and no columns. Part 1 says how many lookups went out of how many, for example "Lookups: 12 of 2,340 sent, matched by words in the request".
3. **add-question** takes an optional `fileLookup`, the lookup id. It is required for the three lookup types, and refused for every other type.
4. **update-question** of `controlType` to a lookup type must carry a `fileLookup` in the same change. A change from a lookup type to another type is allowed. Part 3 then shows that Core clears the lookup.
5. **update-question** may also change `fileLookup` alone on a lookup question.
6. `checkOneChange` refuses a `fileLookup` that is not in the full loaded list, not only the shortlist. When the request needs a lookup and the model finds none on the shortlist that fits, the proposal shows the blocking issue "Name the lookup to use." The model never guesses a lookup id. When Assist could not read the list, it refuses every change that sets a `fileLookup`, and `notRead` says why.
7. Before the build, Task 13 reads Core to learn whether `DataLookupCascade` or `TextValidationFromLookup` needs more than the lookup id, for example a parent question or a column. If one does, the build stops and asks Nic.
8. Columns stay out of scope. A table column also has `fileLookup` (`TableColumn.cs:50`), but slice 2 does not edit columns.

Nic's answers on 2026-11-26:

1. One lookup id for each lookup question is enough.
2. Some accounts have thousands of lookups. So the context sends a shortlist, as point 2 says.

## Add a page, and changes in order

Status: decided. Nic's answers on 2026-11-26, after he asked to add a new page for a new question.

| Topic | Decision |
|---|---|
| Add a page | A new operation, `add-page`. The model gives the page id, the page title, the short title, the three quote-type flags, and the position (after a named page, or at the start). The checks: the id is unique and has no whitespace, the page is not the calculation page, and the page comes before the post-quote pages. It uses the same save, read-back, and Publish as the other operations. A left-out flag is true, as for a question. |
| Changes in order | One request can give an ordered list of changes. Assist shows a proposal for the first change. After the person confirms it and the save passes its read-back, Assist applies the next change to the saved set, runs the checks again, and shows its proposal. The person types nothing more. If a later change no longer applies, its proposal says why and has no steps. Assist never guesses. A later change can name a page or question that an earlier change adds. |
| One proposal, one change | Each proposal still holds one change and one Confirm. |

## Additions from the Mono editor review

Status: decided. Nic's answers on 2026-11-26, after [Question Set Editor Review](../../question-set-editor-review.md).

| Topic | Decision |
|---|---|
| Question search | In slice 2. The question-set tree gets a search. It matches form name, question text, control type, and `<question>_<column>` names, as the Mono editor does, and also page titles. The match is case-insensitive and partial. A matching page title shows the whole page. Proposals keep exact form names. |
| Question row details | In slice 2. Each row in the tree shows icons for required, has triggers, is used in a trigger, and has validators, and a button that copies the form name. A column row copies its full `<question>_<column>` name. |
| Compare versions | In slice 2. A structured diff of two versions (for example Saved against Published), with `diffSets`. No revert. |
| Main risk group insurer | In slice 2. A new operation, `risk-group.set-insurer`. It writes `defaultInsurer` through the question-set save, and Core updates the risk group record at Publish (`QuestionSetsData.cs:484-485`). Assist loads every page of the scheme's insurers. Code resolves an insurer name to an id. The model never gives an id. The checks: the risk group exists, the id is on the scheme, `Main` is not renamed, and no modifier has insurer values. Before and after values show insurer names. For this change, Publish is required: step 2 cannot be left out. The rating engine reads the value at quote time. |
| Edit lock | In slice 2, changed on 2026-11-26. Core has no read-only route for the lock: `POST /interfaceaccess/access` takes or extends it, and gives 423 when another user holds it ([Core Contract Questions](../../core-contract-questions.md), question 47). Nic decided: after Confirm, Assist takes the lock just before the save. On 423 it stops before any write and says that another user is editing the scheme in SchemeServe. It lets the lock go on every path. Nothing writes to the lock store before Confirm. Tasks 19 and 21 are one task. |
| Insurer values on modifiers | Not reachable, found on 2026-11-26. Core cannot read a set whose modifiers hold insurer values (`TemplateParser.cs:359-368`), so Assist never loads one, and a removal proposal could never run. Task 20 built it and reverted it. The fail check `modifier-insurer-values` stays as a guard. A scheme whose file holds insurer values fails at open, with Core's error. |
| Get quote | In slice 5, case quotes, as a link after Publish on dev, labs, and beta. |
| Edit modes for pages and risk groups | A "maybe" slice, if time allows. See the brief's slice table. |

## The new checks

The first two are fail checks. Each makes Core fail at save, as [Facts from Core](#facts-from-core) shows. `test-question-exists` is a warn check, which Nic chose on 2026-11-26.

| Id | Condition | Source | On a read set |
|---|---|---|---|
| `rule-test-type` | A trigger or validator rule has the test type `NotContains`, `Email`, or `DataType`. | `SER:455-536`, `SER:1285`, `:1307`, `:1432` | No: the read fails first |
| `modifier-insurer-values` | A risk group modifier has a non-empty `insurerValues`. | `SER:1379-1389` | Yes |
| `test-question-exists` (warn) | A question trigger, page trigger, or validator rule tests a question that does not exist. Core saves it without a check. | `SER:1270-1290` | Yes |

`modifier-insurer-values` can fail on a set that Assist did not change. Then no save of that set can pass. Part 2 says so, and Confirm is blocked.

## The loop

1. **Load.** Slice 1 loaded the scheme and the Saved set. The loaded set stays in memory as the base. It records the sources as in slice 1.
2. **Act.**
   1. The browser builds the curated context and posts it with the request to `/api/act`.
   2. The Worker returns one change, or a blocking issue.
   3. The browser applies the change to a copy of the base, runs every check on the new set, and diffs the base with the new set.
   4. The browser builds the proposal and validates it. A failed fail check, a blocked step, or a change that does not apply blocks Confirm.
3. **Apply.** After Confirm:
   1. Read the Saved set again. Compare it with the base. On any difference, stop. Step 1 is "not run" with the reason "The saved set changed after the load." Offer "Load again".
   2. Step 1: save the new set. On 400, show Core's errors and stop. On another error, stop and say that the save may have landed. Offer "Load again".
   3. Compare the returned set with the new set with `compareReadBack`. A mismatch marks step 1 "failed" with each difference.
   4. Step 2, if included and step 1 is "done": publish. Then read the Published set and compare it with the returned set of step 1. On an error, say that Publish may be partial.
   5. Part 4 shows each step's result and the read-back.

After Apply, the base becomes the returned set of step 1. A second request starts from it.

## Contracts

The proposal shape does not change. This slice fills `change.steps` and `result.steps` for the first time.

Step 1:

- `operation`: `question-set.save`. `target`: `scheme {id}, saved question set`.
- `before` and `after`: the `DiffEntry` values, from the base and the new set.
- `checks`: the check results on the new set.

Step 2:

- `operation`: `question-set.publish`. `target`: `scheme {id}, published question set`. `dependsOn: [1]`. `included` is true by default.
- `before`: the risk group names in the Published set, when Assist read it. `after`: the risk group names in the new set.
- `comment`: what Publish does: it creates a template row, writes the pages, and deletes each risk group, except `Main`, that the set does not hold.

`validateProposal` adds three checks:

- A `question-set.save` step has a non-empty `before` or `after`.
- A `question-set.publish` step depends on a `question-set.save` step in the same proposal.
- A proposal with a `duplicate` change has no steps.

The act request gains `task: "scheme-edit"` with `request` and `context`. The act reply gains `change: OneChange | null`.

## Code style

Same as slice 1. In addition:

- Each operation is one case in `apply.ts`, with a test file for each operation.
- Each ignored read-back difference has a comment with its Core source.

```ts
export function applyChange(set: QuestionSet, change: OneChange): ApplyResult {
  const problems = checkOneChange(change, set, buildNameIndex(set));
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, set: OPERATIONS[change.op](structuredClone(set), change) };
}
```

## Testing strategy

- vitest. Tests sit beside the code.
- `domain/change`: for each operation, one test that applies and one test for each problem in the table. `applyChange` leaves its input unchanged. `diffSets` gives exactly the expected entries for each operation. `compareReadBack` accepts each ignored Core change and reports any other difference.
- `domain/checks`: the two new checks, each with a passing and a failing test.
- `client`: `saveQuestionSet` and `publishQuestionSet` with a fake `fetch`. The allowlist refuses every non-GET path that is not in `WRITE_ROUTES`, a path with a non-numeric id, and every write on live.
- `worker`: the `scheme-edit` task with the fake AI binding: a valid change, a reply that does not parse, and a model error. A test proves that the Worker logs no context field.
- `ui`: one test runs the whole loop with a fake `fetch` and the fake model: request, proposal, Confirm, save, read-back, Publish, read-back. Other tests cover: a changed saved set at Confirm, a 400 from save, a read-back mismatch, step 2 left out, a `duplicate` change, and a live session.
- Fixtures: the slice 1 synthetic sets and the E1 set. No fixture comes from `inputs/`.
- E1: the new cases, scored offline. Nic runs E1 again with `wrangler dev --remote`.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Cite Core file and line for every operation rule, check, and ignored read-back difference.
- Run `pnpm test` and `pnpm build` before each commit.
- Read the saved set again just before each save.

Ask first:

- Add a dependency.
- Add an operation, a field, or a write route that this spec does not list.
- Send a field to the Worker that the decision table does not list.
- Change the proposal shape.

Never:

- Write on live, or send a write to an unknown base.
- Save when the saved set changed since the load.
- Save a set whose risk groups were not read.
- Take a before or after value from model text.
- Store the scheme, the question set, or the curated context in browser storage or in the Worker.
- Retry a save or a publish without a new Confirm.
- Call SchemeServe from an agent session. Nic runs every write on dev.

## Success criteria

1. `pnpm test` and `pnpm build` pass.
2. E1, with the new cases, has a GLM 5.3 run recorded in `docs/model-results.md`. Nic accepts its valid proposal rate before the UI calls the model.
3. On localhost, signed in to dev, Nic asks for each of the five operations on a dev scheme. Each proposal shows the correct before and after values from the record.
4. Nic confirms one proposal with step 2 left out. The saved set changes. The published set does not change. The read-back passes.
5. Nic confirms one proposal with step 2 included. The published set equals the saved set.
6. A request for a question that exists gives a proposal with no steps.
7. A save by another user between the load and Confirm stops the save. A test proves it, and Nic sees it once on dev with a second session.
8. On a live hostname, the proposal has no steps, and the client sends no call other than GET.
9. No request to `/api/act` holds a risk group, modifier, trigger, validator, or rate. A test proves it.
10. `docs/core-contract-questions.md` has the save half of questions 6 and 7, with file and line.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The read-back finds a difference that Core makes and the spec does not list, for example a generated `TEMPID` column name. | Medium | The first save on dev shows it. Add the case to `compareReadBack` with its source. Until then, the step shows "failed" with the difference, never a silent pass. |
| Publish fails part way. | High | Step 2 says that Publish may be partial, and offers to read the Published set. Assist does not retry. |
| Publish deletes a risk group that the person expected to keep. | High | Step 2 shows the risk group names before and after. The Saved set already holds the person's risk groups, because slice 2 does not change them. |
| A save lands but the response is lost. | Medium | Step 1 says the save may have landed. "Load again" reads the saved set. |
| E1 shows a low valid rate for GLM 5.3. | High | The UI does not call the model until Nic accepts the E1 result. A form editor is the fallback, in a new decision. |
| A large set makes a large curated context. | Low | GLM 5.3 has a 1,048,576 token window. The context holds names and text only. Measure the size in E1. |

## Open questions

None.
