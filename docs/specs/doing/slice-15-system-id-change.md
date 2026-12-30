---
type: Guide
title: "Spec: Slice 15, system id change"
description: Change the system id of one or more questions or columns of a question set. Update each reference to the old system id in the same proposal. Code reads a list of changes. The model reads other words.
tags: [spec, slice-15, question-set, system-id, rules, ratings]
timestamp: 2026-12-14T00:00:00Z
---

# Spec: Slice 15, system id change

Status: draft. Nic approved the intent on 2026-12-14. The spec text waits for his review.
Source: Nic's request on labs on 2026-12-14, on scheme 14709, his answers of 2026-12-14 in session, and his interview of 2026-12-14. Nic named the slice on 2026-12-14.
Depends on: [Slice 2](../done/slice-2-scheme-edit.md), [Slice 2a](../doing/slice-2a-feedback-from-user.md), [Slice 3](../done/slice-3-rules-view.md), and [Slice 10](../doing/slice-10-copy-gaps.md) Task 5.

- [Objective](#objective)
- [Decisions](#decisions)
- [Core facts](#core-facts)
- [Design](#design)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

A scheme builder must correct the system ids of a question set, for example the case of a word or a spelling error.
On 2026-12-14 Nic asked Assist to change 15 system ids on scheme 14709 in one request. Assist made no proposal, because no operation changes a system id.
At the second attempt, the model gave op `duplicate` with a system id that the set does not have. The checks blocked sign-off.

The system id of a question is its `formName`. The system id of a column is `<Question>_<Column>`. The SchemeServe UI calls it "System ID". This spec uses "system id".

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`. Scheme builders change system ids often. Most changes occur during the build. Some occur on schemes in use, so a change must not break quotes.
Success: the person sends a list of system id changes. Assist shows one proposal that changes each system id and each reference to it. After one sign-off, the scheme works as before with the new system ids.

## Decisions

Nic's answers of 2026-12-14:

| Topic | Decision |
|---|---|
| References | Assist updates each reference to the old system id in the same proposal. |
| Existing cases | Out of scope. Assist shows a warning that existing cases keep their answers under the old system id. Assist changes no case. |
| Input | Code reads a list of changes in the form `SystemId - old => new`. The model reads a request in other words. |
| Columns | In scope. A change can name a question or a column. |
| Frequency | Often. Mostly during the build, and also on schemes in use. |
| Rates | On 2026-12-16 Nic chose a name check and no rates read. Publish makes a rate only for the rate names of Core fact 10, never for an ordinary question. Assist blocks a change of a rate name, and a change to a rate name. The rates list gives no name, so Assist does not read it. No Core request is necessary. |
| In use | `Disabled` false (visible in the scheme settings) means in use. Publish then runs in the same write, directly after the set save. `Disabled` true (hidden) means Publish stays a separate step. |
| Documents | Assist updates the references in email templates and endorsements. For a DOCX template, Assist shows a warning that names the template and the token. A DOCX reference does not block sign-off. |
| Mixed request | One proposal covers the list items and the other words of the request. |
| Partial write | Assist continues from the failed step. It does not undo the completed steps. |
| `PageCalculation` | Allowed, with one exception. Assist blocks a change of `IPT` and `PolicyFee`, and a change that gives either name to another question. |

## Core facts

A sub-agent read Core on 2026-12-14. These facts change the design. `SER` is `QuestionSetsApi/BLL/QuestionSetSerializerService.cs`. `QSD` is `QuestionSetsApi/DAL/QuestionSetsData.cs`. `QSS` is `QuestionSetsApi/BLL/QuestionSetsService.cs`.

1. The save has no question id. `formName` is the only key (`docs/core-contract-questions.md:74`). Core sees no change of a system id. After the save, the old name does not exist.
2. The save rewrites no reference (`SER:903-1110`).
3. The next read removes a trigger whose `TargetQuestion` is missing (`SER:289-319`). It also removes a validator whose `TestQuestionName` is missing (`SER:329-368`). It gives no error. A stale trigger condition stays (`SER:304-313`).
4. The save refuses a reserved name and a name with whitespace (`QSS:377-381`, `:396-400`). The exemption for a name in the last saved set matches by name only (`QSS:353-367`). So a change to a reserved name fails.
5. Each name must be unique across the set, with the composite names `<Name>_<Part>` and `<Q>_<C>` (`QSS:383-452`). The check compares with case. Answer matching ignores case (`docs/core-contract-questions.md:195`).
6. A change of a parent system id changes the reference name of each of its columns (`SER:298-300`).
7. Rules: `PATCH /rules` writes a rule. The parameters `QuestionName`, `QuestionName1`, `QuestionName2`, and `ColumnName` hold a name (`docs/core-contract-questions.md:517-536`). `FormulaOne` holds tokens such as `[Name_Value]`.
8. Ratings: `PATCH` throws `NotImplementedException` (`RatingsService.cs:207-210`, `DraftRatingsService.cs:214-217`). Only `POST` writes a rating. The row `Parameter` and `Name` and the formula placeholders `[Name]` hold names.
9. Rating `POST` checks the names against the last saved set (`RatingsService.cs:83`). So the set save must come first.
10. Publish finds rates by `QuestionNameId` (`QSD:850-866`). Publish makes a rate only for these names: `IPT` and `PolicyFee` (`QSD:579-639`), `Basic_<riskGroupId>` (`:652-677`), each risk group modifier (`:680-746`), `Net_<riskGroupId>` (`:748-773`), `Commission_<riskGroupId>` (`:774-809`), and `CommissionFromInsurer_<riskGroupId>` (`:810-846`). An ordinary question or column never has a rate. Only Publish writes a rate in Core (`RatesController.cs:73`, `:91`). The rates list gives `QuestionNameId` and no name (`RatesApi/DAL/RatesDb.cs:96-116`). `QuestionNames` is one global table keyed by name (`QuestionsDb.cs:157-168`), so a question named `Basic_12` shares the rate of the Publish name `Basic_12`.
11. Acturis stores no mapping. The mappers match system ids by name pattern (`ActurisRequestInputMapper.cs:186-199`, `ActurisResponseOutputMapper.cs:372-402`). A change can break the match.
12. Report columns take the name from the global `QuestionNames` table. They are account configuration, not scheme configuration.
13. Not found in Core: the token syntax of document templates, email templates, and endorsements. Also not found: the parent link of a `DataLookupCascade`, and whether an automation `SendTo` can name a question.

Facts 2, 7, 8, and 9 mean that one atomic write is not possible. The change touches the question set, the rules, and the ratings, through three APIs.

## Design

### Operation

One new op, `change-system-id`. It names the question `formName`, an optional `column`, and `newName`.
A request can hold many changes. The proposal shows each change and each reference that it updates.
The model must give `change-system-id` for a request to change a system id. It must never give `duplicate` for such a request. A new prompt rule says this. The prompt hash then changes, so E1 must run again.

### The list reader

Code reads the request first. It finds each item in the form `<SystemId> - <old> => <new>`.
The items can be on separate lines or on one line, separated by spaces. Nic's request of 2026-12-14 was on one line.
For each item:

1. `<SystemId>` must be a question system id or a column system id of the set. Otherwise the item is a blocking issue.
2. `<old>` must occur exactly once in `<SystemId>`, with case. Otherwise the item is a blocking issue.
3. Code replaces `<old>` with `<new>` and gives the new system id.
4. When `<old>` equals `<new>`, the item changes nothing. Assist shows a note and drops the item.
5. `<new>` can contain only letters, digits, and underscores. This guards the parse. Core has no such rule.

A request that holds no item goes to the model, with the curated set.
A request that mixes items and other words gives one proposal. Code reads the items. The model gets the other words, with the changes of the items in its context.

### References

Code finds each reference to an old system id and to each derived name. The derived names are:

- the composite parts `<Name>_<Part>`
- the column names `<Name>_<Column>`
- `<Name>_RowCount`, `<Name>_DeletedRowCount`, and `<Name>_<Column>_Row#n`

A trigger, a page trigger, or a validator can name a column by its own form name. The quote takes the first multi-row column `<Q>_<C>` whose name ends with `_<C>` (`QuoteApi/DAL/ValidationData.cs:798-808`). Each question with that form name is also a match.

A risk group modifier name `<Modifier>_<RiskGroup>` is not a derived name. It belongs to the modifier, not to a question (`QSD:683-685`, `SER:1352-1357`). Code never changes it.

| Place | Field | Update |
|---|---|---|
| Question set | `QuestionTriggers[].TargetQuestion`, the `TestQuestionName` of triggers, page triggers, and validators, the `TestValue` of a rule whose `TestValueType` is `Field`, `CoverSourceColumnName`, `PercentageOf` | In the set save. A plain column name changes only when it names one column before and after the change. Otherwise it is a blocking issue that names the reference |
| Rules | the condition `testValue`, and the parameters `QuestionName`, `QuestionName1`, `QuestionName2`, `ColumnName`, and the tokens in `FormulaOne` | `PATCH /rules`, one rule at a time. Core can patch only the `testValue` today. A reference in a parameter blocks sign-off until Core issue R2, item 4 |
| Ratings and draft ratings | row `Parameter` and `Name`, `[Name]` placeholders in `Formula`, `TableFormula`, and `DATA` | A new rating by `POST` |
| Rates | a rate name of Core fact 10, as the old name or the new name | No read and no write. A change of a rate name, or to a rate name, blocks sign-off |
| Email templates and endorsements | name tokens in the text, in the formula forms, with no case. The finder also reads the HTML with the tags removed and the entities decoded | `PATCH`, one record at a time |
| DOCX templates | name tokens in the file | A warning that names the template and the token |
| Acturis | the name pattern | A warning on a scheme with Acturis pages |
| Report columns | account configuration | A warning |

The rule rewrite uses the reader of slice 10 Task 5 (`testedQuestionNames`, `domain/bundle/question-map.ts`). The formula rewrite uses the parser in `domain/formula/`. A formula that the parser refuses is a blocking issue. Assist never changes a formula as plain text.

Note for Task 3: Task 2 does not find these derived names. Task 3 must examine them:

- `<Name>_<Charge>`, with the suffixes `_Rate` and `_Result` (`ImportsApi/BLL/ImportsTemplateService.cs:465-485`)
- `<Name>_RISKGROUP_ID_<id>_SubTotal` and `<Name>_RISKGROUP_ID_<id>_Total_Row#n` (`QuoteApi/BLL/CaseRecordCreationService.cs:1916-1921`)

### Checks before the proposal is ready

- Each new system id passes Core's checks: no reserved name, no whitespace, unique across the set with the composite names.
- No new system id differs only in case from another system id of the set. Core passes such a name, but answer matching ignores case.
- No two changes give the same new system id.
- No change touches `IPT` or `PolicyFee`, as the old name or the new name. Publish finds both by name (`QSD:296-336`).
- Each reference of each kind has an update, or a warning that names it. A count shows the references found and the references updated.

### The write

The order follows fact 9:

1. Save the question set with the new system ids and the updated references in the set.
2. Read the set back. Check each new system id and each reference.
3. Write each changed rule with `PATCH /rules`. Read each rule back.
4. Post each changed rating. Read it back.
5. Write each changed email template and endorsement. Read each one back.
6. The person publishes, as in slice 2.

On a visible scheme, Publish runs in the write, directly after step 2. Rules and ratings take effect when Assist writes them, and the new names take effect at Publish. This order keeps the time with mixed names short.

A failure stops the write. Assist shows what it wrote and what it did not write.
The person can continue the write from the failed step. Assist keeps the plan and the state of each step in browser storage, for each user, environment, and scheme. A reload does not lose them. Only the user who signed off the write can continue it. The plan holds names, ids, content hashes, and the changed names and test values. It holds no case or client data.
Each step must be safe to run a second time. Before a step writes, it reads the record. It skips a record that already has the new names.
Assist never undoes a completed step. Assist never writes a rollback without the person's sign-off.

### Warnings

- Existing cases keep their answers under the old system id. Assist changes no case.
- On a scheme with Acturis pages, a change can break the Acturis name match.
- Report columns that name the old system id do not change.
- A DOCX template that names the old system id does not change. The warning names the template and the token.

## Tech stack

No change. TypeScript, React, Vite, vitest, Cloudflare Workers, Workers AI through `env.AI`. See `CLAUDE.md`.

## Commands

Run each command from `ss-assist-app/` with Node 22. See `CLAUDE.md`, "Common Commands".

```bash
pnpm test
pnpm typecheck
pnpm build
```

## Project structure

- `src/domain/change/` - the op, its schema, the list reader, and its checks.
- `src/domain/question-set/` - the reference finder for the set.
- `src/domain/rules/` and `src/domain/bundle/question-map.ts` - the rule rewrite.
- `src/domain/formula/` - the formula rewrite, on the parser.
- `src/worker/prompts/one-change.ts` - the new rule for the op.
- `src/ui/` - the proposal view of the changes, the references, and the warnings.

## Code style

As in the repo. Pure functions in `src/domain/`. No request and no model in `src/domain/`. Comments in ASD-STE100.

## Testing strategy

- vitest, offline, with synthetic names. No name from `inputs/` or from a real scheme goes into a fixture.
- The list reader: each item form, one line and many lines, `<old>` missing, `<old>` twice, `<old>` equal to `<new>`.
- The reference finder: each place in the table, each derived name, a column change, a parent change with columns.
- The formula rewrite: each token form, and a refused formula.
- The checks: a reserved name, whitespace, a duplicate, a case-only duplicate.
- The write: the order, the read-back, a stop at each step, and a continue from each step. A step that runs a second time writes nothing new.
- The rate name check, and the email template and endorsement rewrite.
- A mixed request: the items and the model's changes in one proposal.
- A change of `IPT` or `PolicyFee`, and a change to either name.
- E1 runs again after the prompt change.

## Boundaries

- Always: show the before and after values from the record. Check the proposal before the UI shows it as ready.
- Always: write with the person's own token, only after the person's sign-off.
- Ask first: a write to a DOCX template.
- Never: write on live. Change a case. Change a formula as plain text. Write a rollback without the person's sign-off.

## Success criteria

1. Nic sends his list of 2026-12-14 on a copy of scheme 14709 on labs. Assist shows one proposal with each change and each reference.
2. After sign-off, the set, the rules, the ratings, the email templates, and the endorsements use the new system ids. The read-back finds no old system id.
3. After Publish, a quote on the scheme gives the same premium as before the change.
4. A write that fails at a step can continue from that step, and the result equals a write with no failure.
5. The rules view of the scheme shows no rule that tests a missing question.
6. A request in other words gives `change-system-id`, never `duplicate`.
7. Each check above blocks a bad name with a clear issue.

## Risks

- The write touches five APIs and is not atomic. A failure leaves the scheme in a part-changed state until the person continues the write.
- A reference in a place that Core does not show, such as a document template, can break with no error.
- A rating `POST` makes a new rating. The effect on a scheme with many rating versions is not known.
- Administrators.json gives `/emails` and `/emails/{id}`, but not `/emails/templates`. An Administrator probably gets 403 on the email templates read. Then Assist blocks the change. Nic accepts this for now (2026-12-16). The Task 9 card holds the note.
- Assist reads only the email templates of the scheme. A template of the account (scheme id 0) can name a question of the scheme, and Assist does not read it.
- Legacy code outside Core can write `SchemeRates` directly (`QSD:276-279`). Query R in the plan checks that no ordinary question has a rate.

## Open questions

None on 2026-12-14. The plan records the answers and the facts that closed them: [Plan: Slice 15](slice-15-system-id-change-plan.md), "Facts found while planning".
