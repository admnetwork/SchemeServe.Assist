---
cardLabel: S15
type: Guide
title: "Plan: Slice 15, system id change"
description: Ordered tasks with acceptance criteria and checkpoints for slice 15. First the change inside the question set, with a block on each outside reference. Then the outside references, one place at a time. Then the write in steps, with resume, and Publish for a scheme in use.
tags: [plan, slice-15, question-set, system-id, rules, ratings]
timestamp: 2026-12-14T00:00:00Z
---

# Plan: Slice 15, system id change

Status: draft for Nic, 2026-12-14.
Spec: [Slice 15, system id change](slice-15-system-id-change.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.
The spec holds the design. A task cites the spec and does not restate it. Read the cited section before you start a task.

## Overview

Slice 15 builds in three phases. Each phase ends with a feature that Nic can use in the UI on dev.

1. **Phase A, the change inside the set.** Tasks 1 to 5, and Task 15. Assist proposes a system id change and updates the references inside the question set. Assist finds each reference outside the set and blocks sign-off when one exists. So no task leaves a scheme broken.
2. **Phase B, the references outside the set.** Tasks 6 to 11. Each task removes the block for one place: rules, ratings, endorsements and email templates. Rates and DOCX templates get their final check or warning.
3. **Phase C, the write.** Tasks 12 to 14. The write keeps its steps in browser storage and continues from a failed step. A scheme in use publishes in the same write.

## Facts found while planning

The interview of 2026-12-14 and a Core read closed the open questions of the spec.

| Fact | Source |
|---|---|
| `POST /rates` and `PATCH /rates/{id}` are `ServiceAuthorise`. `Administrators` can only read `/rates`. Only Publish writes a rate, as a service call. So the person's token cannot copy a rate. | `RatesApi/Controllers/RatesController.cs:73`, `:91`, `BaseApi/PermissionsJson/Administrators.json:1129-1146`, `QuestionSetsApi/DAL/QuestionSetsData.cs:593-807` |
| `POST /ratings` makes a new rating, then removes the previous rating of the same scheme, insurer, and risk group. No old version stays. | `RatingsApi/BLL/RatingsService.cs:31-60` |
| `Administrators` has create and read on `/ratings`, and read and remove on `/ratings/{id}`. | `Administrators.json:1151-1200` |
| The rating check reads the last saved set. Quotes read the published set. | `RatingsService.cs:84` |
| `PATCH /rules/{id}` cannot change a parameter value. The read gives the parameters as a lazy query, and the save makes new objects. Only a condition `testValue` can change. Slice 15 found this on 2026-12-16 (Core issue R2, item 4). | `RulesApi/DAL/RulesData.cs:67-78`, `:179-212`, `:257-265`, `docs/core-issues/r2-rule-patch-skips-row.md` |
| The scheme record has `Disabled`. The scheme settings show it as hidden or visible. | `SchemesApi/Models/Schemes/Scheme.cs:46` |
| The email template route is `emails/templates`, with `PATCH /emails/templates/{id}` and `UpdateAuthorise`. | `EmailsApi/Controllers/EmailTemplatesController.cs:18`, `:131` |
| Scheme 14709 on labs has no email template. Its 134 endorsements name no system id. Their only bracket tokens are fill-in text, such as `[Amount]`. The endorsement body is HTML. | ss-query run `20261214T215821-05bf91`, approved by Nic on 2026-12-14 |

Nic's answers of 2026-12-14:

| Topic | Decision |
|---|---|
| Rates | Changed on 2026-12-16. Assist does not read the rates. Assist blocks a change of a rate name, and a change to a rate name (spec, Core fact 10). No Core request is necessary. |
| In use | `Disabled` false (visible) means in use. The write then runs set save, Publish, rules, and ratings in one go. `Disabled` true (hidden) means Publish stays a separate step, as in slice 2. |
| Tokens | Email templates and endorsements use the formula token forms. The finder matches `[`, a system id of the set with an optional known suffix, and `]`, with no case (Nic, 2026-12-16). A fill-in token such as `[Amount]` is not a system id, so the finder ignores it. |

## Architecture decisions

- **Block first, then remove each block.** Phase A finds every outside reference and blocks sign-off. Each Phase B task removes the block for one place. Each merge leaves a safe product.
- **One reference finder.** One pure function returns every reference to each old name, by place, with its record id and its field. The proposal, the checks, the write, and the read-back all use it.
- **Code changes names, never the model.** The model can only give `change-system-id` with a new name. Code computes every reference change.
- **The write is a list of steps.** Each step names its API, its records, and its read-back. A step reads its records before it writes and skips a record that already has the new names. So a step can run a second time.

## Tasks

### Phase A: the change inside the set

#### Task 1: The op and its checks

**Description:** Add the op `change-system-id` to the change schema and to `checkOneChange`. It names a question `formName`, an optional `column`, and `newName`. Add the checks of the spec, "Checks before the proposal is ready". Add the block on `IPT` and `PolicyFee`.

**Acceptance criteria:**
- [ ] A change of an unknown system id is a blocking issue.
- [ ] A change to a reserved name, to a name with whitespace, or to a name that exists is a blocking issue.
- [ ] A new name that differs only in case from another name of the set is a blocking issue.
- [ ] A change of `IPT` or `PolicyFee`, and a change to either name, is a blocking issue.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/change/one-change-schema.ts`, `src/domain/change/one-change.ts`, `src/domain/question-set/names.ts`, tests.
**Estimated scope:** M.

Status: done. Commit: `2bfc634e`. The op is not in `OPS` or the model schema yet: Task 5 adds it, because the schema is part of the prompt.

#### Task 2: The apply and the references inside the set

**Description:** Apply the op to the set: the question `formName` or the column `formName`. Change each reference inside the set: `TargetQuestion`, `TestQuestionName`, `CoverSourceColumnName`, `PercentageOf`, and each derived name. Build on the reference search of `remove-effects.ts`. The diff and the read-back show each change.

**Acceptance criteria:**
- [ ] A change of a question with columns changes the derived names of each column.
- [ ] After the apply, no reference inside the set names an old name.
- [ ] The read-back compares the saved set with the proposal for each new name and each reference.
- [ ] Two changes to the same new name are a blocking issue in the planned changes. Two changes of the same system id are a blocking issue. A change to a name that an earlier change derives is a blocking issue.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/change/apply.ts`, `src/domain/change/remove-effects.ts`, `src/domain/change/diff.ts`, `src/domain/change/read-back.ts`, `src/ui/planned-changes.ts`, tests.
**Estimated scope:** M.

Status: done. Commit: `146281d8`. A temporary block, `system-id-outside-not-checked`, stops the save of a system id change. Task 3 removes it.

#### Task 3: The reference finder and the blocks

**Description:** Read the rules, the ratings, the rates, the endorsements, the email templates, and the document templates of the scheme. Find each reference to each old name. Show the references in the proposal, by place, with a count. In this phase, each reference outside the set is a blocking issue that says which slice 15 task removes it.

**Acceptance criteria:**
- [ ] The finder finds each name form of the spec table, with synthetic data.
- [ ] A fill-in token such as `[Amount]` is not a reference.
- [ ] A proposal with an outside reference cannot be signed off. A proposal with none can.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2.
**Files likely touched:** `src/domain/change/system-id-references.ts` (new), the scheme reads in `src/ui/`, tests.
**Estimated scope:** M.

Status: done. Commit: `8eec133e`. The finder reads rules, ratings, draft ratings, endorsements, email templates, and document templates. It does not read rates (Nic, 2026-12-16).

#### Task 4: The list reader

**Description:** Code reads the items `<SystemId> - <old> => <new>` of a request, on one line or many. See the spec, "The list reader". The items give `change-system-id` changes with no model call. A request with only items makes no model call.

**Acceptance criteria:**
- [ ] Nic's request of 2026-12-14, on one line, gives one change for each item, with synthetic names in the test.
- [ ] `<old>` missing or found twice is a blocking issue for that item. `<old>` equal to `<new>` gives a note and no change.
- [ ] A request with only items shows the proposal with no model time.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/change/system-id-list.ts` (new), the scheme edit send path, tests.
**Estimated scope:** M.

Status: done. Commit: `a56e71d5`. Assist blocks an item whose old text is in the question part of a column id (Nic, 2026-12-16). `<new>` can hold only letters, digits, and underscores, as a guard of the parse.

#### Task 15: One proposal for the system id changes of a request

**Description:** All `change-system-id` changes of one request form one proposal. Each item names a system id of the set as the request read it. Code applies all the items together to one copy of the set, with one map from each old name to its new name. The checks run on the set after all the changes. The proposal shows one diff, one list of checks, and one sign-off. One save writes the set. The issues of each list item name that item. Other ops of a request keep the queue of slice 2. Nic approved this task on 2026-12-16, because the spec asks for one proposal and one sign-off.

**Acceptance criteria:**
- [ ] A list of ten items gives one proposal with ten system id changes and one sign-off.
- [ ] A swap of two system ids (A to B, and B to A) gives one proposal that can be signed off.
- [ ] Two items for the same system id, or two items to the same new name, are blocking issues that name the items.
- [ ] The read-back compares each new name and each reference of all the items.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 2, Task 4.
**Files likely touched:** `src/domain/change/system-id-apply.ts`, `src/domain/change/apply.ts`, `src/ui/useSchemeEdit.ts`, `src/ui/scheme-edit-proposal.ts`, `src/ui/planned-changes.ts`, tests.
**Estimated scope:** M.

Status: done. Commit: `b3e1ebd7`. Code groups the changes as the op `change-system-ids`. The op is not in `OPS`.

Notes for Task 5 from the review:
- The system id changes come before the other ops of a request. A later change that names an old system id then fails. The model must name the new names, or code must map the later changes.
- The evidence of a model change quotes the group that code made. Quote the changes of the model as they came.
- The issue titles say "Item n of the list". Use other words for changes from the model.

#### Task 5: The model path and the mixed request

**Description:** Add a prompt rule: a request to change a system id gives `change-system-id`, never `duplicate`. For a mixed request, the model gets the other words, with the item changes in its context. One proposal holds both. Run E1 again, because the prompt hash changes.

**Acceptance criteria:**
- [ ] A request in words such as "change system id X to Y" gives `change-system-id`.
- [ ] A mixed request gives one proposal with the item changes first.
- [ ] E1 shows no drop from its last result.

**Verification:** `pnpm test`, `pnpm build`, E1 (see `docs/model-results.md`).
**Dependencies:** Task 3, Task 4, Task 15.
**Files likely touched:** `src/worker/prompts/one-change.ts`, `eval/prompt.test.ts`, `docs/model-results.md`.
**Estimated scope:** S.

Status: done. Commit: `8909a665`. E1 scored 83/83 with the prompt hash `d4f1adfa` (2026-12-16). A mixed request sends only the other words to the model.

#### Checkpoint A

- [ ] All tests pass. The build succeeds.
- [ ] On a hidden scheme on dev with no outside reference, Nic changes system ids with a list and with words. Each change and each set reference shows. Save and Publish work.
- [ ] On a scheme with an outside reference, Assist blocks sign-off and names each reference.

### Phase B: the references outside the set

#### Task 6: The write steps and the rule test values

**Description:** Nic split this task on 2026-12-16, because Core cannot patch a parameter value (R2, item 4). Make the write a list of steps, as in "Architecture decisions". Put the set save, its read-back, and the Publish of slice 2 in the step model. Add the rules step for the condition `testValue` only. Add `PATCH /rules/{id}` to the write allowlist. A reference in a rule parameter stays a blocking issue. Its text names Core issue R2, not a slice 15 task. Task 16 rewrites the parameters after R2.

**Acceptance criteria:**
- [ ] The write runs as a list of steps. Each step names its API, its records, and its read-back.
- [ ] Each `testValue` reference changes, and each rule reads back with the new names.
- [ ] A reference in a rule parameter blocks sign-off, and the issue names R2.
- [ ] `PATCH /rules/{id}` stays refused on live.

**Verification:** `pnpm test`, `pnpm build`. Manual: a rule that tests a changed question in its `testValue` still runs in the rules view.
**Dependencies:** Task 5 (Checkpoint A).
**Files likely touched:** `src/domain/change/write-steps.ts` (new), `src/domain/bundle/question-map.ts`, `src/domain/formula/`, `src/client/allowlist.ts`, tests.
**Estimated scope:** M.

Status: done. Commits: `7ece1714`, `c39bfe24`. Each rule patch holds a `test` op on the old test value before its replace, because Core reads the conditions with no order. The first write on dev is the proof of the patch path. The manual check in the rules view is open for Nic.

#### Task 7: The rating body

**Description:** Find the body of `POST /ratings` (contract question 28). Read the Core create path and its input model. If the code does not answer it, write one probe for Nic to run on dev. Record the answer in `docs/core-contract-questions.md`.

**Acceptance criteria:**
- [ ] Question 28 has an answer with a file and a line, or a probe result.
- [ ] The answer says how a rating read gives a body that a post accepts.

**Verification:** a doc review by Nic.
**Dependencies:** None.
**Files likely touched:** `docs/core-contract-questions.md`.
**Estimated scope:** S.

Status: done. Commit: `9feb51f2`. Query E in `docs/core-contract-questions.md` is open for Nic.

#### Task 8: The ratings step

**Description:** Change the row `Parameter` and `Name` and the `[Name]` placeholders of each rating that names an old name. Post the rating after the set save. Add `POST /ratings/` to the write allowlist. Remove the ratings block.

**Acceptance criteria:**
- [ ] Each changed rating posts and reads back with the new names.
- [ ] The ratings step comes after the set save.
- [ ] A rating that Assist cannot rebuild exactly from the read stays a blocking issue.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6, Task 7.
**Files likely touched:** `src/domain/change/rating-names.ts` (new), `src/domain/change/write-steps.ts`, `src/client/allowlist.ts`, tests.
**Estimated scope:** M.

Status: done. Commits: `99c3a510`, `f362df98`. The step posts a new rating and reads it back. Then it checks that Core removed the old rating. It never posts twice. The write plan holds the ids, two content hashes, and the changed names only, because some rating parameters hold credentials. These ratings still block:
- A draft rating. No draft write route is in scope. This differs from the References table of the spec.
- A rating that has another live rating with the same scheme, insurer, and risk group. The Core removal ignores the record type.
- A reference in a place that is not a question slot of the item. Examples are a lookup name, a lookup column, and a later parameter part.
- A reference to a name that is not in the set after the change.

The read cannot show a range with more than 4 decimal places, or an empty table or row. Query E counts them. The first post on dev is the proof of the post path.

#### Task 9: Endorsements and email templates

**Description:** Change the tokens in the endorsement body and title, and in the email template subject and body. Change the token text only, inside the HTML. Add `PATCH /emails/templates/{id}` to the write allowlist. Remove the two blocks.

**Acceptance criteria:**
- [ ] A token changes. The HTML around it stays the same, byte for byte.
- [ ] Each changed record reads back with the new tokens.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/change/text-tokens.ts` (new), `src/domain/change/write-steps.ts`, `src/client/allowlist.ts`, tests.
**Estimated scope:** M.

Status: done. Commits: `94d9f9f3`, `1704f72c`. Each patch holds a `test` op on the old text before its replace. Assist takes the endorsement text from `GET /endorsements/{id}`, not from the list. These still block:
- A token in the email template `BodyJson`. Core never reads `BodyJson`, but an email editor can make the body again from it.
- A default SchemeServe email template (`MasterAccountId` 0). Core makes a new account template and does not change the template that Assist read (`EmailTemplatesService.cs:99-104`).
- A token split by a tag or written with an entity.

The plan holds the field text before and after. Task 12 must decide what it stores. Open for Nic on dev: an Administrator may get 403 on email templates (`Administrators.json:770-783`).

#### Task 10: The rate name check

**Description:** Nic changed this task on 2026-12-16. Assist does not read the rates. Add a check to the system id checks. A change of a rate name, or a change to a rate name, is a blocking issue. The rate names are in the spec, Core fact 10: `Basic_N`, `Net_N`, `Commission_N`, `CommissionFromInsurer_N`, `RISKGROUP_ID_N_*`, and each risk group modifier name. `IPT` and `PolicyFee` are blocked already (Task 1). Match the names with no case. Give Nic Query R to run on dev.

**Acceptance criteria:**
- [ ] A change of a rate name, and a change to a rate name, is a blocking issue that names the rate name.
- [ ] A change of an ordinary question or column passes this check.

**Verification:** `pnpm test`, `pnpm build`. Nic runs Query R.
**Dependencies:** Task 3.
**Files likely touched:** `src/domain/change/one-change.ts`, `src/ui/change-problems.ts`, tests.
**Estimated scope:** S.

Status: done. Commit: `0e470923`. The check covers each name that follows from the item, such as a column name. `RISKGROUP_ID_N_*` comes from `QSD:496-515`. Query R is open for Nic.

Query R must give no row. If it gives a row, an ordinary question has a rate, and the decision must change. Before you run it, check the value of `QuestionGroup` for the calculation page.

```sql
SELECT sr.SchemeId, qn.Name, COUNT(*) AS Rates
FROM dbo.SchemeRates sr JOIN dbo.QuestionNames qn ON qn.QuestionNameId = sr.QuestionNameId
WHERE sr.DeletedById = 0
  AND qn.Name NOT IN ('IPT','PolicyFee')
  AND qn.Name NOT LIKE 'Basic[_]%' AND qn.Name NOT LIKE 'Net[_]%'
  AND qn.Name NOT LIKE 'Commission[_]%' AND qn.Name NOT LIKE 'CommissionFromInsurer[_]%'
  AND EXISTS (SELECT 1 FROM dbo.Questions q
              WHERE q.QuestionNameId = sr.QuestionNameId AND q.QuestionGroup <> 'Calculation')
GROUP BY sr.SchemeId, qn.Name;
```

#### Task 11: The DOCX warning

**Description:** Read each document template file of the scheme. A token with an old name gives a warning that names the template and the token. The warning does not block sign-off.

**Acceptance criteria:**
- [ ] The warning names each template and each token.
- [ ] A DOCX reference does not block sign-off.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 3.
**Files likely touched:** `src/domain/change/system-id-references.ts`, the DOCX read of slice 7, tests.
**Estimated scope:** S.

Status: done. Commit: `8e37b726`. A template that Assist cannot read, and a failed read of the template list, also give a warning that does not block. Each warning line gives the new token.

#### Task 16: The rule parameters

**Description:** Change the name parameters (`QuestionName`, `QuestionName1`, `QuestionName2`, `ColumnName`) and the formula tokens of each rule, through the parser. Write each rule with `PATCH /rules/{id}`, and read it back. Remove the block that names R2. This task waits for Core issue R2, item 4.

**Acceptance criteria:**
- [ ] Each rule parameter reference changes, and each rule reads back with the new names.
- [ ] A formula that the parser refuses stays a blocking issue.

**Verification:** `pnpm test`, `pnpm build`. A probe on dev after the R2 change.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/change/write-steps.ts`, `src/domain/bundle/question-map.ts`, `src/domain/formula/`, tests.
**Estimated scope:** M.

Status: blocked on Core R2, item 4 (Nic, 2026-12-16).

#### Checkpoint B

- [ ] All tests pass. The build succeeds.
- [ ] On a copy of a scheme with ratings on dev, Nic changes a system id. The rule test values, the ratings, and the endorsements read back with the new name. A rule parameter that names the old system id blocks the change until Task 16.
- [ ] A quote after Publish gives the same premium as before the change.

### Phase C: the write

#### Task 12: Resume from the failed step

**Description:** Keep the write plan and the state of each step in browser storage, for each user, environment, and scheme. Keep names, ids, content hashes, and the changed names and test values. After a failure or a reload, show what Assist wrote, what it did not write, and what a continue writes. The person can continue from the failed step. A continue of Publish takes the edit lock and publishes only the saved set that step 1 saved.

**Acceptance criteria:**
- [ ] A stop at each step, then a continue, gives the same result as a write with no stop.
- [ ] A step that runs a second time writes nothing new.
- [ ] The stored plan holds no case or client data.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 8, Task 9, Task 10, Task 11 (Checkpoint B).
**Files likely touched:** `src/domain/change/write-steps.ts`, the job store in `src/ui/`, tests.
**Estimated scope:** M.

Status: done. Commits: `6c10641a`, `d4725687`. The key is `assist.write-plan.{env}.{userId}.{schemeId}`. Assist stores only a plan with a step after Publish. Before Continue, the panel shows each rename and each change that Assist did not write. A set save with no clear result continues only when the saved set has the hash of the set that the person signed off. Otherwise the person checks the scheme and dismisses the plan.

#### Task 13: Publish in the same write for a scheme in use

**Description:** Read `Disabled` from the scheme record. For a visible scheme, the steps are set save, Publish, rules, ratings, then the other places. For a hidden scheme, Publish stays a separate step. The proposal says which kind the scheme is.

**Acceptance criteria:**
- [ ] A visible scheme publishes directly after the set save, before the rules.
- [ ] A hidden scheme does not publish in the write.
- [ ] The proposal warns that a quote during the write can fail on a visible scheme.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 12.
**Files likely touched:** `src/domain/change/write-steps.ts`, the publish path, tests.
**Estimated scope:** S.

Status: done. Commits: `6c17836f`, `9d8a52de`. On a visible scheme, Publish runs as step 2, and the person cannot leave it out. On a hidden scheme, Publish is the last step. The person can leave it out. If the hidden flag is not known, sign-off stops. Step 1 reads the scheme again and stops if the visibility changed after the open. Before a Publish that is not step 2, Assist checks that the saved set did not change.

#### Task 14: The warnings

**Description:** Add the warnings of the spec: existing cases, the Acturis name match on a scheme with Acturis pages, and report columns.

**Acceptance criteria:**
- [ ] Each warning shows when it applies and does not block sign-off.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 3.
**Files likely touched:** `src/domain/change/system-id-references.ts`, the proposal view, tests.
**Estimated scope:** S.

Status: done. Commit: `8f025125`. The cases warning shows for each change, with text by the hidden flag. The Acturis warning names only the changes with an Acturis section name. Assist does not read the report columns.

#### Checkpoint C

- [x] All tests pass. The build succeeds. 12087 tests on 2026-12-16.
- [ ] Nic sends his list of 2026-12-14 on a copy of scheme 14709 on labs. The success criteria of the spec hold.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| A rating that Assist reads cannot post back unchanged. | Task 7 answers the body first. Task 8 blocks a rating that Assist cannot rebuild exactly. |
| A name form that the finder does not know stays in a record. | The read-back after each step searches for each old name as plain text, and reports each hit. |
| A quote runs during the write on a visible scheme. | Task 13 publishes directly after the set save and warns the person. |
| E1 drops after the prompt rule. | Task 5 runs E1 before the merge. |

## Open questions

None on 2026-12-14.
