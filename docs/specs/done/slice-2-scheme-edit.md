---
type: Guide
title: "Spec: Slice 2, scheme edit"
description: The first write. The person asks for one change to a question set in words. GLM 5.3 proposes it, code applies it, checks it, and diffs it. One Confirm saves the set, reads it back, and then publishes it, with Publish as a step that the person can leave out.
tags: [spec, slice-2, question-set, write, publish, model]
timestamp: 2026-11-26T00:00:00Z
---

# Spec: Slice 2, scheme edit

Status: approved by Nic, 2026-11-25. Plan Task 11 brought the text up to date with the build on 2026-11-26. Done on 2026-11-26: Nic signed off on labs, except the insurers. Plan Task 25 part B, the add of an insurer to a scheme, is blocked by Core request [R12](../../core-issues/r12-scheme-patch-not-implemented.md).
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
- [Quote types and lookup questions](#quote-types-and-lookup-questions)
- [Add a page, and changes in order](#add-a-page-and-changes-in-order)
- [Additions from the Mono editor review](#additions-from-the-mono-editor-review)
- [The new checks](#the-new-checks)
- [The loop](#the-loop)
- [Contracts](#contracts)
- [Read-back allowances](#read-back-allowances)
- [Known limits](#known-limits)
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

Out of scope: a form editor for a person's own edit, more than one change in one proposal, risk group changes other than the insurer of a risk group, a change to the scheme other than the add of an existing insurer (plan Task 25), the creation of an insurer, the removal of modifier insurer values (not reachable, see [Additions from the Mono editor review](#additions-from-the-mono-editor-review)), triggers, validators, columns (including a column's lookup), a change to the Published version without a save, the rules view, case work, and Clef.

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
| Write routes | The client allows a non-GET call only to the routes of this slice: save and publish, and since plan Task 21 the edit lock take and release. | The brief keeps a write allowlist. Before this slice, `canSend` let any non-GET call through when `canWrite` was true. |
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
- After the write, Core reads the set again and returns it (`QSD:130`). So the response passes through the read changes that slice 1 lists.

Publish:

- Publish creates a new template row in the database (`QSD:469`).
- It patches each risk group whose name matches an existing one, and creates the others (`QSD:476-519`).
- It deletes each existing risk group, except `Main`, whose id the set does not hold (`QSD:523-532`).
- It publishes the pages in parallel and waits for all of them (`QSD:534-546`). Nothing wraps these writes in one transaction. A failure can leave a partial publish.
- Publish refuses a load or discount type on a page, after it writes the template row. Slice 1 check `no-load-discount-on-page` covers this (`QSD:641-644`).

Defects that the new checks guard:

- **Test types with no read.** The save writes a validator or trigger rule with the test type `NOT_CONTAINS`, `EMAIL`, or `DATATYPE` (`SER:1285`, `:1307`, `:1432`). The read has no case for these three, and throws "Unhandled Test Type" (`SER:455-536`). So the save writes the file, then answers 500. Every later read of the saved set fails until someone repairs the file.
- **Modifier insurer values.** The save writes each insurer value as attributes of the modifier element, not of the `InsurerValue` element. Each `InsurerValue` element is empty (`SER:1379-1389`). Plan Task 1 confirmed the failure point: the save parses the XML before it writes the file (`QSD:125-126`, `SER:903-910`), and the parser throws on the `InsurerId` attribute (`TemplateParser.cs:280-284`). Core answers 500 and does not write the file. The read also fails on a set that holds insurer values: the parser calls `Add` on a null dictionary (`TemplateParser.cs:359-368`). So a set read from Core never holds them.

These facts answer the save half of questions 6 and 7, and the read half of question 6, in [Core Contract Questions](../../core-contract-questions.md#question-sets-and-risk-groups). Plan Task 11 wrote them there.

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
- `read-back.ts`: `compareReadBack(expected, returned)`. It parses the returned set and diffs it with the expected set. It ignores the changes that Core makes on read and on save, as listed in [Facts from Core](#facts-from-core) and in the slice 1 facts. Each ignored change has its source in a comment. Any other difference is a mismatch. [Read-back allowances](#read-back-allowances) lists each ignored change. Since plan Task 10, it also compares the published read with the set that the save returned.
- `context.ts`: `curatedContext(set)`. It returns the fields in the decision table: the pages with a post-quote mark, the question fields, each risk group name with the name of its insurer, the names of the scheme's insurers, and the lookup shortlist with its counts. It returns no id of an insurer or a risk group, no other risk group field, and no modifier, trigger, validator, or rate. Plan Tasks 13, 15, and 22 added the lookups, the risk group and insurer names, and the post-quote mark.

### client

- `question-sets.ts`: `saveQuestionSet(api, schemeId, set)` and `publishQuestionSet(api, schemeId)`. Publish returns the `ApiResult`. Save returns `SaveResult`: the `ApiResult`, or an `invalid` result with typed issues for a 400. Core writes the 400 as ProblemDetails, with the object of form name to errors as JSON text in `title` (`BaseApi/.../BadRequestExceptionWriter.cs:58-73`).
- `allowlist.ts`: `canSend` allows a non-GET call only to an entry in `WRITE_ROUTES`: `POST /questionsets/scheme/{id}/` and `POST /questionsets/scheme/{id}:publish`, where `{id}` is a whole number from 1 to 2147483647 with no leading zero. Since plan Task 21, `WRITE_ROUTES` also holds the edit lock take, `POST /interfaceaccess/access`, and the release, `POST /interfaceaccess/access/{accessId}:release`. The auth routes stay as they are. `canSend` also refuses the obsolete `GET questionsets/scheme/{id}/{fileName}` for a file name other than `saved` or `published`, because that route can save a set (`QSD:345-356`).
- `edit-lock.ts`: the take and the release of the edit lock (plan Task 21). Contract: [Core Contract Questions](../../core-contract-questions.md#edit-lock), question 47.
- `insurers.ts` and `risk-groups.ts`: the reads of the scheme's insurers and of the risk group records, with GET only (plan Task 15).

### worker

- `routes/act.ts`: a new task, `scheme-edit`. The body holds the request text and the curated context. The Worker calls GLM 5.3 through the adapter, with the output method that won E1. It parses the reply with `parseChanges`, which reads each item with the rules of `parseOneChange`. It returns the ordered list of changes, the model id, and the duration (plan Task 23). It does not apply a change. A JSON reply that does not parse gives a blocking issue, and no change. A reply that is not JSON, or a reply that the platform cut or filtered, gives 502 `bad-reply`. A rate limit gives 429. A prompt that is estimated above the model's window gives 413 `too_large_for_model`, with no model call.
- The Worker stores nothing from the body, and logs no field of the context.
- `prompts/one-change.ts`: the fixed part of the prompt goes first, so that cached input applies (Model Analysis, GLM rule 4).

### ui

- `useSchemeEdit.ts`: the composer sends the request when a Saved set is open. It runs the loop below.
- `useConfirm.ts`: the step runner. It runs the included steps in order. A step that depends on a step that is not "done" is "not run". The run takes the edit lock in step 1 and releases it after the last step, on every path.
- `StepDiff.tsx`: one row for each `DiffEntry`: path in mono, before, after. A removed question shows its whole before value. With Debug off, part 3 shows plain labels and record values, and hides paths (plan Task 24).
- Part 3 shows the include control on step 2. Step 1 cannot be left out. For a `risk-group.set-insurer` change, step 2 cannot be left out either.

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
| `add-page` (plan Task 22) | `questionPageId`, `pageTitle`, `stubTitle`, the three quote-type flags, `after` (page id or `null` for the start) | The id exists, has white space, or is `PageCalculation` or `PageUnderwriting`. No such `after` page. The place is at or after a post-quote page. |
| `risk-group.set-insurer` (plan Task 15) | `riskGroup`, `insurerName` | No such risk group, or more than one with the name. An empty insurer name: the request names no insurer. The insurer list is not read in full. No insurer, or more than one, has the name. The insurer is not on the scheme. The change alters a risk group field other than `defaultInsurer`. |
| `risk-group.clear-insurer` (plan Task 25) | `riskGroup` | Always blocked: Assist does not clear the insurer of a risk group. |
| `scheme.add-insurer` (plan Task 25) | `insurerName` | An empty insurer name: the request names no insurer. The account's insurer list or the scheme's insurer list is not read in full. No account insurer, or more than one, has the name: Assist cannot create an insurer. The insurer is on the scheme already. Another insurer of the scheme has the same name, so a later set could not tell the two apart. |

**Clear and empty insurer names (decided, plan Task 25).** An empty `insurerName` now means that the request names no insurer. Both `risk-group.set-insurer` and `scheme.add-insurer` then block with the reason "The request names no insurer. Name one insurer." Before Task 25, prompt rule 23 asked for an empty name for a request to clear an insurer. The two requests then gave the same change, so code could not give each its own reason. So a request to clear an insurer now gives its own op, `risk-group.clear-insurer`. Code always blocks it with the reason "Assist cannot clear the insurer of the risk group X. Name the insurer to set."

The rows for `add-question` and `update-question` do not show the quote-type flags and `fileLookup`. See [Quote types and lookup questions](#quote-types-and-lookup-questions).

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

The first two are fail checks. Each makes Core fail at save, as [Facts from Core](#facts-from-core) shows. Plan Task 1 confirmed where each one fails. `test-question-exists` is a warn check, which Nic chose on 2026-11-26.

| Id | Condition | Source | On a read set |
|---|---|---|---|
| `rule-test-type` | A question trigger, page trigger, or validator rule has the test type `NOT_CONTAINS`, `EMAIL`, or `DATATYPE`, the display names of `NotContains`, `Email`, and `DataType`. Core writes the file, then the read after the write fails with 500. The check also fails on a trigger whose target is missing, on purpose, although the read skips that trigger's rules (`TemplateParser.cs:200`, `:485-488`, `:562`). | `SER:455-536`, `SER:1285`, `:1307`, `:1432` | No: the read fails first |
| `modifier-insurer-values` | A risk group modifier has a non-empty `insurerValues`. Core answers 500 before it writes the file. | `SER:1379-1389`, `QSD:125-126`, `TemplateParser.cs:280-284` | No: the read fails first (`TemplateParser.cs:359-368`) |
| `test-question-exists` (warn) | A question trigger, page trigger, or validator rule tests a question that does not exist. Core saves it without a check. | `SER:1270-1290` | Yes |

`modifier-insurer-values` cannot fail on a set that Assist loads, because Core cannot read such a set. No operation of this slice adds insurer values. So the check is a guard: it fails only if a change adds them. Plan Task 20 found this, and the removal proposal is not built.

## The loop

Plan Tasks 9, 10, 15, 21, and 23 changed this section. The text below matches the build.

1. **Load.** Slice 1 loaded the scheme and the Saved set. The loaded set stays in memory as the base. It records the sources as in slice 1. When a Saved set opens, the browser also reads every page of the data lookups and of the scheme's insurers.
2. **Act.**
   1. The browser builds the curated context and posts it with the request to `/api/act`. A scheme edit waits for the lookups. Only a proposal whose own change sets an insurer waits for the insurer list.
   2. The Worker returns an ordered list of changes, or a blocking issue.
   3. The browser applies the first change to a copy of the base, runs every check on the new set, and diffs the base with the new set.
   4. The browser builds the proposal and validates it. A failed fail check, a blocked step, a repeated diff path, or a change that does not apply blocks Confirm.
3. **Apply.** After Confirm, the calls are, in this order: take the edit lock, GET the saved set, POST the save, then POST the publish and GET the published set when step 2 is included, then release the lock. A risk group insurer change adds `GET /riskgroups/scheme/{id}` after the published read. No other call goes out.
   1. If the base of the proposal is no longer the open base, or the base holds a field that Assist does not know, step 1 is "not run" and no call goes out.
   2. Take the edit lock with `POST /interfaceaccess/access`. On 423, stop before any write: step 1 is "not run", and the text says that another user has the scheme open in the SchemeServe question set editor, or had it open recently. A 403 or any other failure also stops the run before any write. After a timeout, a network failure, or a 5xx, the text says that the lock may stay until it ends by itself. A 200 with no body means that no lock applies, and the run goes on.
   3. Read the Saved set again. Compare its JSON, as Core sent it, with the JSON of the base. On any difference, stop. Step 1 is "not run" with the reason "The saved set changed after the load." Offer "Load again". A field that Assist does not know also stops the save.
   4. Step 1: save the new set. On 400, show Core's errors as "failed" and stop. A call that the client refused before the send is "not run". Any other failure after the send is "outcome unknown": a timeout after 120 s, a network failure, a 5xx, a 401 after the send, or a throw. The text says that the save may have landed, and offers "Load again". No proposal from that load can save until a new open.
   5. Compare the returned set with the new set with `compareReadBack`. A mismatch marks step 1 "failed" with each difference. A match makes the returned set the base.
   6. Step 2, if included and step 1 is "done": publish. Then read the Published set and compare it with the returned set of step 1, with `compareReadBack`. Every failure after the send is "outcome unknown". The text says that SchemeServe may have published part of the set, and offers to read the Published set. The base stays, because Publish does not write the saved file (`QSD:111-114`). A match makes the published read the base, because Core's saved read then returns the published row (`QSD:213-217`).
   7. For a `risk-group.set-insurer` change, after the published read matches, read `GET /riskgroups/scheme/{id}` and compare the first record with the risk group name, as Publish does (`QSD:471-485`). A failed read gives "outcome unknown".
   8. Release the lock with `POST /interfaceaccess/access/{accessId}:release`, once, on every path. Assist releases only an id that decodes to `question-set-editor_{schemeId}_{userId}` of this run. The next run waits for that release.
   9. Part 4 shows each step's result and the read-back.

No step runs again without a new proposal and a new Confirm.

After Apply, the base is the returned set of step 1, or the published read after a Publish that passed. A second request starts from it.

When the request gave more than one change, Assist builds the next proposal after the whole run, from the new base, with no model call (plan Task 23). A change with no steps, for example a duplicate, leads at once to the next change on the same set. Assist drops the later changes, and says why in the conversation, in each of these cases:

- A save does not pass.
- An included Publish does not end "done".
- The person leaves a change out.
- The person opens another scheme or version.
- A later change no longer applies.

## Contracts

The proposal shape does not change. This slice fills `change.steps` and `result.steps` for the first time.

Step 1:

- `operation`: `question-set.save`. `target`: `scheme {id}, saved question set`.
- `before` and `after`: the `DiffEntry` values, from the base and the new set, keyed by path.
- `checks`: the check results on the new set.
- `comment`: for `remove-question`, each trigger and validator that names the question.

Step 2:

- `operation`: `question-set.publish`. `target`: `scheme {id}, published question set`. `dependsOn: [1]`. `included` is true by default.
- `before`: `null`, because the slice does not read the Published set before Confirm. `after`: the risk group names in the new set.
- `comment`: what Publish does: it creates a template row, writes the pages, and deletes each risk group, except `Main`, that the set does not hold. For a `risk-group.set-insurer` change, it also says that Publish is required and publishes the whole saved set. The include control is then off, and the step always runs.

`validateProposal` adds three checks:

- A `question-set.save` step has a non-empty `before` or `after`.
- A `question-set.publish` step depends on a `question-set.save` step in the same proposal.
- A proposal with a `duplicate` change has no steps.

The act request gains `task: "scheme-edit"` with `request` and `context`, checked strictly. The act reply for this task is `{ changes: OneChange[], model, durationMs, issues }`. `changes` is in the order that the changes apply, and is empty when `issues` holds a blocking issue (plan Task 23).

## Read-back allowances

`compareReadBack` in `ss-assist-app/src/domain/change/read-back.ts` diffs the set that Assist expects with the set that Core returns. An allowance accepts a difference that Core makes on save, on read, or in its JSON. Each allowance accepts two values: the value that Assist sent, and Core's form of it. A difference that no allowance explains is a mismatch row. So a step shows "failed", never a false pass.

The code holds the same list, each with its source in a comment. Plan Task 11 checked that the two lists agree. `SER`, `QSS`, and `QSD` are as in [Facts from Core](#facts-from-core). `TP` is `QSA/Models/SchemeServeObjects/TemplateParser.cs`. `Q` is `QSA/Models/QuestionSets/Question.cs`. `QP` is `QSA/Models/QuestionSets/QuestionPage.cs`. `QCT` is `QSA/Models/SchemeServeObjects/QuestionControlTypes.cs`.

| Level | Field | What Core does | Core source |
|---|---|---|---|
| Question | `text` | A question that is not a `Spacer` and has empty text gets `" "`. | `QSS:459-463` |
| Question | `text` | A `Spacer` with empty text reads back with no text. | `SER:1008-1013`, `:672` |
| Question | `text`, `infoText` | The read HTML-decodes them. It does not decode `helpText`. | `SER:672`, `:641-642`, `:639` |
| Question | Fields with an empty value | A field that holds `""`, `null`, `false`, `0`, or `00:00:00` is absent in the JSON. The lists are `EMPTY_STRING_FIELDS`, `FALSE_FIELDS`, `ZERO_FIELDS`, and `defaultTime`. | `Q:79-203`, `SER:999-1002`, `:629-671` |
| Question | `riskGroup` | A `Calculation` question with no risk group gets `Main`. Another empty risk group is absent. | `TP:325-328`, `Q:177-178`, `SER:662` |
| Question | `riskGroupId`, `questionId` | The save does not write them, and the read does not set them. | `SER:965-1003`, `:663`, `:622-673` |
| Question | `maxQuestionsPerPage` | Absent for a type that is not multi-row. | `SER:653` |
| Question | `controlType` | The JSON gives Core's name of the type, in Core's case. `YesNo` reads as `Radio`, and `YesNoDropDown` as `DropDown`. This passes only with exactly the options Yes and No. | `QCT:628-637`, `:682`, `:689`, `SER:589-603` |
| Question | `uploadTypes` | No upload types read back as `""`. | `SER:999-1002`, `:673` |
| Question | `fileLookup` | A type that is not a lookup type has no lookup id. | `SER:1043-1046`, `:676-679` |
| Question | `fileLookup` | The read removes the prefix `DATALOOKUP_ID_`. | `SER:1048-1056`, `:694-698` |
| Question | `group` | The group `All` reads as `Calculation` for a load, discount, or `Total` type, and as `Standard` for each other type. | `TP:310-318` |
| Question | The question | The read leaves out a question with a blank form name. | `SER:576-579` |
| Option | `options` | A question with no options list reads with an empty list. | `SER:681-690` |
| Option | `options` | A `YesNo` or `YesNoDropDown` question gets the options Yes and No. | `SER:589-603` |
| Option | `options` | A lookup question reads with an empty list. | `SER:1048-1057`, `Q:71`, `:162-163`, `SER:681-692` |
| Option | `options` | Contact name question: the save drops an option that is a default title. The read puts the default titles first, then the saved options in the sent order. | `SER:1061-1080`, `:611-619`, `:605-606`, `:1065-1066` |
| Column | `formName` | A column with no form name reads with its text as the form name, or with a generated `TEMPID` name. | `SER:1149-1153`, `TP:393-399`, `:464-467`, `SER:783`, `:829-833` |
| Column | `text`, `infoText` | The read HTML-decodes them. It does not decode `helpText`. | `SER:784-786` |
| Column | `controlType`, `options` | A `YesNo` column reads as `Radio`, and `YesNoDropDown` as `DropDown`, with the options Yes and No. | `SER:1155-1169`, `:744-758` |
| Column | `uploadTypes` | No upload types read back as `""`. | `SER:770` |
| Risk group | `position` | The position is the place of the risk group in the list. | `TP:137-146` |
| Risk group | `reportName` | The save writes a null report name as the name. | `SER:1337` |
| Risk group | Modifier `isRate` | A modifier that is neither a rate nor a fee reads back as a rate. | `SER:209-234`, `:1365-1373` |
| Set | `questionSetId`, save | After a publish, the loaded set has a template id. The save response reads the file and leaves the id out. | `QSD:213-217`, `:126-130`, `:221`, `QSA/Models/QuestionSets/QuestionSet.cs:16-17` |
| Set | `questionSetId`, publish | The published read has the new template id. It passes only when it equals the id of the publish response. | `QSD:109`, `:116`, `:469`, `:234-250`, `SER:129` |
| Set | Page order | Post-quote pages read after the question pages. | `SER:1407-1414`, `:135-138` |
| Set | `pageTriggers` | The save does not write a trigger with no rules or with a missing page, and the read removes a trigger with a missing page. The read lists the triggers page by page. | `SER:1419`, `:1437-1450`, `TP:196-221`, `SER:283`, `:308-318` |
| Page | The page | Core adds its calculation page when the set has none, with Core's questions in Core's order. | `SER:924-936`, `QP:46-166` |
| Page | `isCalculationPage`, `isUnwritingPage` | The JSON computes both from the page id. | `QP:42-43` |
| Page | `pageType` | The save does not write it. The JSON leaves out a null value. | `SER:941-947`, `QP:36-37` |
| Page | `validators` | The save does not write a validator with no rules. The read removes a validator when a rule names no question or column on the same page. | `SER:1294`, `:329-368` |
| Page | `questionTriggers` | The save does not write a trigger with no rules. The read lists the triggers question by question, and removes a trigger whose target is missing or on another page. | `SER:1272`, `TP:485-509`, `:559-583`, `SER:727`, `:731`, `:289-327` |

Core changes with no allowance. Each gives a mismatch row:

- Rule fields that the read derives, such as `testValueType` (`SER:448`, `:881-899`). Slice 2 does not change rules.
- Risk group ids and report fields that the read takes from the risk group API (`SER:163-182`).
- A column lookup, which the read turns into the type `FileLookup` (`TP:424-428`). Slice 2 does not change columns.
- `defaultInsurer`. The read keeps it from the saved file (`TP:153`, `SER:175-182`), so any other value is a mismatch.
- An added or a removed risk group, and a move of a risk group.

Known false mismatches, never false passes: the trigger and validator predictions use the sent column names. Core uses the names that its read gives, for example a `TEMPID` name (`SER:783`).

The risk group record check after Publish is not part of `compareReadBack`. See [The loop](#the-loop), Apply step 7.

Plan Task 10 found one difference that the first list did not hold: the `questionSetId` of a save after a publish. It added the allowance. Plan Task 22 found that a new page needs no allowance.

## Known limits

Slice 2 knows these limits and does not fix them. The source is the plan task that found each one, and the code or Core line where one applies.

### Writes and results

| Limit | Source |
|---|---|
| A save or a publish that times out after 120 s can still land at Core. Assist does not send it again, and says that the outcome is unknown. A load within that time can read the old set. | Plan Task 9. `WRITE_TIMEOUT_MS` in `ss-assist-app/src/client/api.ts`. |
| GET reads have no timeout. A GET that never ends keeps its step waiting. | Plan Task 10. `ss-assist-app/src/client/api.ts` sets a timeout only on a call other than GET. |
| `JSON.parse` reads each number as a double. A C# decimal with more than about 15 significant digits loses precision in the read, and the save writes back the rounded value. The read-back cannot see it, because both sides hold the rounded value. | Plan Task 9. Comment above `saveStep` in `ss-assist-app/src/ui/save-step.ts`. |
| The runs live in the state of the component that calls `useConfirm`. If that component unmounts during a run, for example at a sign-out, the run still ends, but its result does not show. | Plan Task 9. Header comment of `ss-assist-app/src/ui/useConfirm.ts`. |
| Core's saved read compares the time of the template row with the time of the saved file (`QSD:213`). One is a local time and the other is UTC. So, in summer time, the saved read can return the wrong version for up to an hour after a publish, and a save read-back can show a false "failed". This depends on the time zone of the SchemeServe host, which is not yet known. | Plan Task 10. `QSD:213`. |
| An `AdmSuperUsers` user who works in a scheme of another master account can get a false "failed" on the publish read-back. A probable cause: the save builds the template with `AccountMasterAccountId` (`SER:908`), Publish with `MasterAccountId` (`QSD:107`), and the read gives risk groups only when `MasterAccountId` equals the account of the template (`SER:144-153`). Not checked on a real call. | Plan Task 10. |

### The model and the context

| Limit | Source |
|---|---|
| The E1 prompt hash covers the rules, the schema, the context, and the lookups. It does not cover the fixed words of the user message. A change to those words alone does not change the hash. | Plan Task 15. [Model Results](../../model-results.md#e1-with-the-risk-group-insurer-2026-11-26). |
| A change with no save, followed at once by a risk group insurer change on the same set, does not wait for the insurer list. If the read of the list has not finished, the insurer proposal says that Assist could not read the insurers. | Plan Task 15. Comment above `needsInsurers` in `ss-assist-app/src/ui/useSchemeEdit.ts`. |
| Core's insurer list holds only insurers of the user's master account that are not deleted. Assist cannot set an insurer outside that list. | Plan Task 15. `SchemeServe.InsurersApi/DAL/InsurersDb.cs:56-57`. |
| Nobody has measured the largest dev set, for the act body or for the tree. | Plan Tasks 7 and 16. |

### The tree, compare, and Debug

| Limit | Source |
|---|---|
| A search of one letter that matches the whole set renders every row. A large set may need a cap on the rows shown. | Plan Task 16. `ss-assist-app/src/ui/QuestionSetTree.tsx`, `question-search.ts`. |
| Each question set read replaces IPT and the policy fee with the current scheme rates, and can insert the question name "IPT". So the compare view cannot show a change to them. | Plan Task 18. `QSD:273-342`, `QSA/DAL/QuestionsDb.cs:157-167`. |
| Version times are SchemeServe server time. | Plan Task 18. |
| Core's `GetCurrentId` orders by its filter column, so the row that is "Published" is not defined when rows differ. A read-only query for Nic can check this. | Plan Task 18. `QSA/DAL/QuestionSetDb.cs:105-117`. |
| The Debug choice stays in `localStorage`. On a shared browser, it stays on for the next user. | Plan Task 24. `ss-assist-app/src/ui/debug.tsx`. |

### The edit lock

| Limit | Source |
|---|---|
| Core gives the same reply for a new lock and for the user's own lock with a new expiry. So the release also ends the same user's lock in a Mono editor tab. If another user opens the scheme in Mono before that tab refreshes, both users can edit, because Mono ignores the 423 on refresh. | Plan Task 21. `InterfaceAccessService.cs:63-75`, Mono `apps/questionseteditor/src/App/index.tsx:384-391`. |
| Core's save and publish do not check the lock. A lock that ends during a run lets the Mono editor open the scheme, but it cannot stop the run. | Plan Task 21. |
| Assist does not release a take that may have landed with no lock id: after a timeout, a 5xx, or a body with no id. The lock stays until it ends by itself. | Plan Task 21. Comment above the lock in `ss-assist-app/src/ui/save-step.ts`. |

### Not checked on a real call

The code follows Core's source for these items, but no call on dev has shown the reply.

| Item | Source |
|---|---|
| The lower-case `schemes=` key of `GET /insurers/`, its binding to `InsurerQueryOptions.Schemes`, and the field casing of the insurer reply. | Plan Task 15. `ss-assist-app/src/client/insurers.ts`. |
| The lock replies: 202 for a release, 423 for the lock of another user, and 200 with no body. Also the JSON casing of the lock body. | Plan Task 21. [Core Contract Questions](../../core-contract-questions.md#edit-lock), question 47. |
| That the session `userId` equals Core's `LoggedInUser.UserId`. Assist releases only an id that decodes with this user id. | Plan Task 21. `ss-assist-app/src/client/edit-lock.ts`. |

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
