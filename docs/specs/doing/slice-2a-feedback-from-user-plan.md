---
cardLabel: S2a
type: Guide
title: "Plan: Slice 2a, feedback from user"
description: Ordered tasks with acceptance criteria and checkpoints for slice 2a. Coverage and the column update first, then the change flow, then the session and layout, then the rules view, the import page, Clarity, and R9.
tags: [plan, slice-2a]
timestamp: 2026-12-03T00:00:00Z
---

# Plan: Slice 2a, feedback from user

Status: approved by Nic, 2026-12-04.
Spec: [Slice 2a, feedback from user](slice-2a-feedback-from-user.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards. The new parts use the existing proposal, conversation, and import parts.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 2a builds in the phase order of the spec:

1. **Phase A, coverage and columns.** Tasks 1 to 5. Nic can repeat James's "all Yes/No to Text" and see every column.
2. **Phase B, the change flow.** Tasks 6 to 10.
3. **Phase E, session and layout.** Tasks 11 to 14.
4. **Phase C, the rules view.** Tasks 15 to 17.
5. **Phase D, the import page.** Task 18.
6. **Phase F, Clarity.** Task 19.
7. **Core request and docs.** Tasks 20 and 21.

**Deploy while in flight.** Each task merges alone and leaves dev usable, so Nic can deploy dev at any point. A task that changes the model instructions (Tasks 2, 3, and 9) merges only after its E1 run passes. Clarity stays off on every environment until Task 22.

**Start condition.** Build on `main`. Slice 10 tasks may run at the same time. Both slices touch `src/ui/bundle/ImportPanel.tsx` (Task 18) and `src/domain/bundle/import-map.ts` (Task 16). The second to merge resolves the conflict.

## Facts found while planning

- **No column operation exists.** The ops are in `src/domain/change/one-change.ts:130-155`. `findQuestion` (`:490-497`, `apply.ts:33-40`) searches questions only. A column is `Question.columns: TableColumn[]` (`src/domain/question-set/types.ts:291`, `:179-233`). The name index lists it as `<question>_<column>` with kind "column" (`names.ts:62-68`).
- **A Yes/No column is Radio with Yes and No.** Core reads YesNo as Radio (`QuestionSetSerializerService.cs:744-758`). Coverage must match a column by that shape, as for a question.
- **Core writes column options for any type** (`QuestionSetSerializerService.cs:1206-1218`). The question apply also keeps options on a type change (`apply.ts:117-129`). Nic decided: a change to Text clears the options, for questions and columns (2026-12-04).
- **Core writes the column text as its `Name` and `QuestionName`** (`QuestionSetSerializerService.cs:1149-1153`). The read takes the `FormName` attribute when it exists, and the `Name` only when it does not (`TemplateParser.cs:392-399`, `:464-467`). So a text change is safe for a column that has a form name. For a column with no form name, a text change renames it and can break triggers and rules.
- **The diff has no column level.** `diff.ts:205` gives one "changed" entry with the whole `columns` array.
- **The read-back already compares columns one by one** (`read-back.ts:241`, `:299-341`). A column lookup reads back as FileLookup, with no allowance.
- **The model gets no columns and no earlier proposal.** `curatedContext` (`context.ts:87-111`) sends every page and question, with no columns. The act body is `task, request, context` (`act.ts:461-462`). A new field changes the E1 prompt hash (`prompts/one-change.ts:1-6`, `eval/runner.ts:272`). So E1 runs again after Tasks 2, 3, and 9.
- **Many changes live in an in-memory queue.** `send` presents change 1 (`useSchemeEdit.ts:454-467`). `presentOne` keeps the rest (`:342-353`). `afterRun` applies the next change with the first request's context (`:547-610`). No list of all changes exists.
- **The history lines name no question.** `ORDER_TEXT.saved` (`change-order.ts:17`). `Conversation.tsx:13-33` renders a flat list.
- **The context after a save is the save response.** `replaceBase` (`useOpenScheme.ts:432-442`) sets the base. Assist sends no new GET. Each proposal shows the counts of its own base (`LoopWorkspace.tsx:423`). The cause of James's stale counts is not known. Task 8 finds it first.
- **A timer exists.** `WorkingLine` shows the seconds (`parts/WorkingLine.tsx:17-21`). It counts from its mount, so it resets on a remount. A timeout has no error kind of its own (`model.ts:301-312`).
- **The two document rules check compares scopes only.** `scopesOverlap` (`run-order.ts:37-41`) checks the insurer and the record type. Each condition has `conditionTypeName`, `operator`, `testValue`, and `parameters` (`rules/types.ts:46-53`). `ALL_CONDITIONS` (`readings.ts:158-167`) says that a rule fires only when every condition is true.
- **The import map cannot show "not complete".** It holds the done batches, not the total (`import-map.ts:97-99`). The rules view knows the scheme id, not the bundle id.
- **The import page.** `ImportPanel.tsx:569-760` is one article. The map download shows inside `ImportProposal.tsx:304-312` only when the map has entries. The mapping choices are React state (`useMapping.ts:54`). No Close action exists.
- **The session.** On a 401, `api.ts:185-188` signs out. The browser reads the cookie once (`App.tsx:130`) and reads no `exp` claim. `claimsOf` (`src/client/claims.ts`) can decode it. A write that gets a 401 returns "unauthorized-after-send" (`api.ts:197`).
- **The layout.** `.app:has(> .workspace) { height:100% }` (`layout.css:5-7`) depends on `:has()`. The divider is a 1px border with a grip that shows only on hover (`layout.css:172-203`, `Divider.tsx:86`).
- **Tests.** Tests sit next to the code. The AI fake is `test/fake-ai.ts`. `test/fixtures/question-sets/valid.json` holds a MultiPage and a TableControl.

## Architecture decisions

- **Coverage is code, not model.** `src/domain/change/coverage.ts` finds the matches of a request kind in the set. The model plans the changes. Code compares the two and lists each match that the plan does not cover. A model claim of "none" never hides a match.
- **One new op, `update-column`.** It names the question `formName` and the column `formName`. Fields: `controlType` (not to or from a multi-row, load, or discount type), `required`, `helpText`, `infoText`, the three quote-type flags, and `text` (Nic, 2026-12-04). A `text` change is refused for a column with no form name. The apply always sends the column's form name, so a text change never renames a column.
- **Each change stays one `Confirm`.** The list of planned changes is read-only.
- **The previous proposal record is names only.** Request text, the changed names (question or `<question>_<column>`), and the coverage list. No answer and no case data.
- **The import map gets an optional `total` per bundle.** The format stays version 1. The rules view scans the keys of this environment for a scheme entry with the target id.
- **The cookie is read again only for GETs.** A write keeps "unauthorized-after-send", because its result is not known.

## Tasks

### Phase A: coverage and columns

#### Task 1: Coverage of a request kind

Status: done. Merged to `main` on 2026-12-04, last code commit `153353bc` before the rebase. Nic decided that the Yes/No kind also matches YesNoDropDown and a DropDown with exactly Yes and No (2026-12-04).

**Description:** Add `coverage.ts`. For a request that names a kind of question, code lists every match in the set, columns included. The first kind is the control type: Yes/No (Radio with exactly the options Yes and No, or YesNo), and each other control type by name. The proposal shows the matches that the planned changes cover, and each match that they do not cover, with the reason. Until Task 3, the reason for a column is "Assist cannot change a column yet."

**Acceptance criteria:**
- [ ] Code finds Yes/No questions and Yes/No columns of a MultiPage and a TableControl.
- [ ] The proposal lists the uncovered matches, by page, with the reason.
- [ ] A request with no kind gives no coverage section.
- [ ] The model text never sets the match list.

**Verification:**
- [ ] `coverage.test.ts`: questions and columns, a plan that covers all, a plan that misses the columns.
- [ ] Manual check on dev: "all Yes/No to Text" on a copy of Property Owners v0.1 lists the multi-page columns as not covered.

**Dependencies:** None
**Files likely touched:** `src/domain/change/coverage.ts`, `src/ui/scheme-edit-proposal.ts`, `src/ui/Proposal.tsx`, `src/ui/useSchemeEdit.ts`
**Estimated scope:** Medium

#### Task 2: Columns in the model context

Status: done. Merged to `main` in `9b14259a` on 2026-12-04. E1 scored 71/71 with hash `23e6f77e`.

**Description:** `curatedContext` sends the columns of each multi-row question with the same fields as a question. `readCuratedContext` accepts them. Update the E1 prompt hash.

**Acceptance criteria:**
- [ ] The context of a set with a MultiPage holds its columns.
- [ ] The strict reader accepts the new field and refuses an unknown key.
- [ ] The prompt hash changes, and the eval runner records it.

**Verification:**
- [ ] `context.test.ts`: columns present, reader round trip.
- [ ] E1 runs once after this task (the agent runs it, after other test runs stop).

**Dependencies:** None
**Files likely touched:** `src/domain/change/context.ts`, `src/worker/prompts/one-change.ts`, `eval/runner.ts`
**Estimated scope:** Small

#### Task 3: The `update-column` operation

Status: done. Merged to `main` on 2026-12-04, last code commit `20e219f6` before the rebase. E1 scored 71/71 with hash `134edcf2`. Nic decided that a change to any type that does not use options clears them (2026-12-04). The column types follow Core's permitted lists for each parent. Moved to Task 4: refuse composite and configured column types (Address, DvlaLookup, ApiCallback, and the like).

**Description:** Add the op to the parse, the schema, the prompt rules, the problem kinds and texts, the apply, and the plain text. `findColumn` resolves the question and the column by form name. Coverage (Task 1) counts a column as covered when the plan changes it.

**Acceptance criteria:**
- [ ] A column type change from Radio Yes/No to Text applies and clears the options. A question type change to Text clears its options too.
- [ ] A change to or from a multi-row, load, or discount type is refused with a reason.
- [ ] An unknown question or column gives a problem that names it.
- [ ] A `text` change applies to a column with a form name, and the form name stays the same.
- [ ] A `text` change to a column with no form name is refused with a reason.

**Verification:**
- [ ] `apply-update-column.test.ts` and `one-change.test.ts` cases for a MultiPage and a TableControl.
- [ ] `change-problems` text for each new problem kind.

**Dependencies:** Task 2
**Files likely touched:** `src/domain/change/one-change.ts`, `one-change-schema.ts`, `apply.ts`, `src/worker/prompts/one-change.ts`, `src/ui/change-problems.ts`, `src/ui/plain-change.ts`, `src/domain/change/coverage.ts`
**Estimated scope:** Large

#### Task 4: Column diff and read-back

Status: done. Merged to `main` on 2026-12-04, last code commit `3ffccb93` before the rebase. E1 scored 71/71 with hash `ae93e914`. Assist also refuses a column change to a type that needs setup, and a change from a composite type.

**Description:** Add a column level to the diff, so each changed column field is its own entry. The read-back compares the changed column, with the existing allowances, and an allowance for a column lookup that reads back as FileLookup. Delete the "Slice 2 does not change columns" notes.

**Acceptance criteria:**
- [ ] The diff shows one entry for each changed column field, with before and after from the record.
- [ ] The read-back of a column type change passes when Core stores YesNo as Radio.
- [ ] A difference fails the step and names the column and the field.
- [ ] After a `text` change, the read-back fails if the column form name changed.

**Verification:**
- [ ] `diff.test.ts` and `read-back.test.ts` column cases.
- [ ] Manual check on dev: change one multi-page column to Text, `Confirm`, and see the read-back pass.

**Dependencies:** Task 3
**Files likely touched:** `src/domain/change/diff.ts`, `read-back.ts`, `src/ui/StepDiff.tsx`
**Estimated scope:** Medium

#### Task 5: E1 cases for columns

Status: done. Merged to `main` on 2026-12-04, last code commit `e45de4b1` before the merge. E1 scored 76/76 with hash `d44b722a`. Prompt rule 30 now asks for the `update-column` with a type that the parent does not permit, so that Assist shows a blocking issue.

**Description:** Add the column cases to E1: "all Yes/No to Text" on a set with Yes/No columns, and "change column X to Text". Add James's move request (a column to a single page) to [E1 with harder requests](../idea/e1-hard-requests.md) as a stub. Run E1.

**Acceptance criteria:**
- [ ] The new cases run, and the results are in `docs/model-results.md`.
- [ ] The move request is in the stub, marked as not built.

**Verification:**
- [ ] E1 run by the agent, one run, low load.

**Dependencies:** Task 4
**Files likely touched:** `eval/`, `docs/model-results.md`, `docs/specs/idea/e1-hard-requests.md`
**Estimated scope:** Small

#### Checkpoint A: after Tasks 1 to 5

- [ ] Tests pass. Build passes.
- [ ] Nic repeats James's "all Yes/No to Text" on a copy of Property Owners v0.1 on dev. Every Yes/No column is planned, or listed with a reason.

### Phase B: the change flow

#### Task 6: The list of planned changes

Status: done. Merged to `main` on 2026-12-04, last code commit `8169e931` before the rebase. The builder is in `src/ui/planned-changes.ts`. Two review points stay open. A test must show that a read-back that differs leaves the row as the current change. A current or saved add-insurer row must show the insurer name.

**Description:** When a request gives more than one change, the proposal shows all planned changes above the current change, grouped by page. Each row opens to show its before and after. Rows that are done show as saved. `Confirm` writes only the current change.

**Acceptance criteria:**
- [ ] The list shows every change of the queue, grouped by page.
- [ ] The current change is marked. Saved changes are marked.
- [ ] The list has no `Confirm` or write action.

**Verification:**
- [ ] `changes-in-order.test.tsx`: grouping, marks, no write action.

**Dependencies:** None
**Files likely touched:** `src/ui/useSchemeEdit.ts`, `src/ui/Proposal.tsx`, `src/ui/change-order.ts`
**Estimated scope:** Medium

#### Task 7: History lines and folding

Status: done. Merged to `main` on 2026-12-04, last code commit `9b69cbbe` before the rebase. Deferred: clear the last saved lines in memory when a queue retires. Add a test that a request with one change gets no saved line.

**Description:** Each saved line names the question or column, its label, the page, and the change. The conversation shows the latest line of a request and folds the older lines. An example of a saved line: "Saved change 15 of 16: `PackageAdjustmentYN` on Commercial Adjustments, Yes/No to Text."

**Acceptance criteria:**
- [ ] Each saved line holds the form name, the page, and the field change.
- [ ] The older lines of the same request fold, and open on request.

**Verification:**
- [ ] `change-order.test.ts` and a `Conversation` test.

**Dependencies:** None
**Files likely touched:** `src/ui/change-order.ts`, `src/ui/Conversation.tsx`, `src/ui/useSchemeEdit.ts`
**Estimated scope:** Small

#### Task 8: Context after a save

Status: done. Merged to `main` on 2026-12-04, last code commit `62c417f7` before the rebase. Cause: a test of James's steps showed no stale data. Assist already used the saved set for the counts and for the next request. The gap of 2 pages and 9 questions most likely comes from two count rules. With Debug off, the head of the context pane leaves out the calculation page and the underwriting page that SchemeServe makes. The source cards count them. Also, after a save the read time and the Debug Reads sizes still showed the first read. Assist now reads the set again after the last save of a request and before each new request. It shows that read with its own time and counts. The tests are in `useOpenScheme.test.tsx` and `changes-in-order.test.tsx`, not `loop.test.tsx`. Open for Nic: one count rule for both places, or a label on the head. The manual check on dev is still open.

**Description:** First find the cause of James's stale counts with a test that follows his steps: 16 changes, then a new request. Then read the question set from Core after the last save of a queue and before a new request. The next request and the context pane use that read.

**Acceptance criteria:**
- [ ] The cause is written in the task status.
- [ ] After a save, the context pane shows the counts of the saved set.
- [ ] A new request after a queue uses a fresh read of the set.

**Verification:**
- [ ] A `loop.test.tsx` case for the counts after a queue.
- [ ] Manual check on dev: counts match SchemeServe after a queue of changes.

**Dependencies:** None
**Files likely touched:** `src/ui/useOpenScheme.ts`, `src/ui/useSchemeEdit.ts`, `src/ui/LoopWorkspace.tsx`
**Estimated scope:** Medium

#### Task 9: The record of the previous proposal

Status: done. Merged to `main` on 2026-12-04, last code commit `e485bc82` before the rebase. E1 scored 78/78 with hash `8d0cab8a`. The record is the last proposal, not the last save. A follow-up replaces the record with its own. The browser keeps a record only when the Worker rules accept it, and a 400 drops it.

**Description:** The act body gets an optional `previous` field. It holds the request text, the changed names, and the coverage list of the last proposal on the same subject. The Worker checks its size and keys. The prompt tells the model how to use it. Update the prompt hash and run E1 with a follow-up case: "you missed the ones on page MP".

**Acceptance criteria:**
- [ ] `previous` holds names only. A test proves that no answer or case field can enter it.
- [ ] The follow-up case proposes the missed columns.

**Verification:**
- [ ] `act.test.ts` and `context.test.ts` cases.
- [ ] E1 follow-up case, one run.

**Dependencies:** Task 1, Task 3
**Files likely touched:** `src/worker/routes/act.ts`, `src/worker/prompts/one-change.ts`, `src/domain/change/context.ts`, `src/ui/useSchemeEdit.ts`, `eval/`
**Estimated scope:** Medium

#### Task 10: Model time

Status: done. Merged to `main` on 2026-12-04, last code commit `6ce29fdb` before the rebase. Slice 11 Task 36 took out the time-limit message on 2026-12-24, because every model call streams. The text below is the record of the first design. The working line counts from the send. The time-limit check uses the time of the act request only, because the platform limit applies to the one model call. Later item: the other model tasks, such as `map-submission` and `extract-facts`, still show their old text at the time limit.

**Description:** The timer counts from the send and survives a remount. A stop near the platform limit (about 235 s) gets its own error kind and message. The message says that the request took too long, and that a narrower request can help, for example one page.

**Acceptance criteria:**
- [ ] The timer does not reset on a remount.
- [ ] An "unavailable" error after 200 s or more shows the time-limit message. An earlier one shows the current message.

**Verification:**
- [ ] `WorkingLine` and `useSchemeEdit` tests with the fake AI and a fake clock.

**Dependencies:** None
**Files likely touched:** `src/ui/parts/WorkingLine.tsx`, `src/ui/Proposal.tsx`, `src/ui/useSchemeEdit.ts`, `src/worker/model.ts`
**Estimated scope:** Small

#### Checkpoint B: after Tasks 6 to 10

- [ ] Tests pass. Build passes. E1 results recorded.
- [ ] Nic runs a 10-change request on dev. He sees the list, the named history lines, the fresh counts, and a working follow-up request.

### Phase E: session and layout

#### Task 11: Session warning

Status: done. Merged to `main` on 2026-12-04, last code commit `c0118aaa` before the rebase. The header change is in `src/ui/TopBar.tsx`, not `SubjectBar.tsx`. The review moved one item to Task 12: read the cookie at each check.

**Description:** In cookie mode, read the `exp` claim of `ss_access` with `claimsOf`. Show the time left in the header. Warn 5 minutes before the end.

**Acceptance criteria:**
- [ ] The header shows the time left.
- [ ] A warning shows at 5 minutes, and says to use SchemeServe in the other tab to keep the session.

**Verification:**
- [ ] `cookie-session.test.ts` with a fake clock.

**Dependencies:** None
**Files likely touched:** `src/client/cookie-session.ts`, `src/ui/App.tsx`, `src/ui/SubjectBar.tsx`
**Estimated scope:** Small

#### Task 12: Read the cookie again on a 401

Status: done. Merged to `main` on 2026-12-04, last code commit `63bc5592` before the rebase. Scope added from the Task 11 review: Assist also reads the cookie at each 30 s check. A new token is adopted only with the same UserId, MasterAccountId and AccessGroup, and an Assist group. A cookie with no `ss_access` entry, or a second 401 after the retry, ends the session.

**Description:** On a 401 to a GET, read `document.cookie` again. When it holds a new valid token, use it and send the GET once more. Otherwise end the session. The message says to sign in to SchemeServe, then reload Assist. A write keeps "unauthorized-after-send".

**Acceptance criteria:**
- [ ] A GET with a new cookie succeeds after one retry.
- [ ] A write is never sent again.
- [ ] The new message names the reload.

**Verification:**
- [ ] `api.test.ts` and `cookie-session.test.ts` cases.

**Dependencies:** Task 11
**Files likely touched:** `src/client/api.ts`, `src/client/cookie-session.ts`, `src/ui/App.tsx`
**Estimated scope:** Small

#### Task 13: Keep the import choices

Status: done. Merged to `main` on 2026-12-04, last code commit `715bab89` before the rebase. The key is `assist.import-choices.<environment>.<bundleId>`. A complete run clears the kept choices. Task 18 must call `forget()` from Close. The manual check on dev is still open.

**Description:** Keep the mapping choices and the edits of an import in browser storage, keyed by environment and bundle id. Load them when the same bundle loads again. Clear them when the import closes or completes. They hold ids and scheme configuration only.

**Acceptance criteria:**
- [ ] After a reload and the same bundle, the choices come back.
- [ ] Storage holds no case or client data.

**Verification:**
- [ ] `useMapping` tests with a fake storage.
- [ ] Manual check on dev: reload in the middle of a mapping.

**Dependencies:** None
**Files likely touched:** `src/ui/bundle/useMapping.ts`, `src/ui/bundle/ImportPanel.tsx`
**Estimated scope:** Medium

#### Task 14: Height and divider

Status: done. Merged to `main` on 2026-12-04, last code commit `320f9105` before the rebase. The class `app--workspace` replaces the `:has()` selector. Nic must still check the window height in Safari at James's window size, with and without the alert bars.

**Description:** Make the workspace fill the window without `:has()`, or with a fallback. Make the divider visible, with a handle, at rest.

**Acceptance criteria:**
- [ ] The workspace fills the window in Safari, Chrome, and Firefox, with and without the alert bar.
- [ ] The divider handle is visible at rest.

**Verification:**
- [ ] Manual check by Nic in Safari at James's window size.

**Dependencies:** None
**Files likely touched:** `src/ui/layout.css`, `src/ui/shell.css`, `src/ui/Divider.tsx`
**Estimated scope:** Small

#### Checkpoint E: after Tasks 11 to 14

- [ ] Tests pass. Build passes.
- [ ] Nic sees the session warning, keeps his import choices after a reload, and sees the full-height workspace.

### Phases C and D: rules view and import page

#### Task 15: Two document rules compare conditions

Status: done. Merged to `main` on 2026-12-04, last code commit `4c9261f4` before the rebase. Nic's decisions (2026-12-04): a pass needs GET /rules/{id} to show that the deciding conditions are live, because the list also holds deleted conditions. Rules run in order, so a pass also needs no rule in the scheme with an action that can change the answer (`src/domain/rules/answer-changers.ts`). A rule that does not parse stops a pass. Open: the action type of Ben's rule that clears and sets an answer, for the safe list.

**Description:** Two rules cannot both fire when each has a Get Answer condition with `Equal_To` on the same question and a different fixed value. Mark such a pair as passed. A Formula condition that `parseFormula` reads as a plain equal test counts the same way. Any other pair keeps the warning.

**Acceptance criteria:**
- [ ] James's case (different document versions, and a renewal transfer test) passes.
- [ ] Two rules with no such difference still warn.

**Verification:**
- [ ] `two-document-rules.test.ts` cases with synthetic rules.

**Dependencies:** None
**Files likely touched:** `src/domain/checks/rules/two-document-rules.ts`, `src/domain/rules/`
**Estimated scope:** Medium

#### Task 16: Import not complete

Status: done. Merged to `main` on 2026-12-04, last code commit `a1c25d49` before the merge.

**Description:** The import map records the batch total of the bundle (optional `total`, format version 1). The rules view scans the maps of this environment for a scheme entry with the open scheme id. When the done batches are fewer than the total, the rules view and its warnings show a note.

**Acceptance criteria:**
- [ ] A partial import shows the note. A complete one does not.
- [ ] An old map with no `total` shows no note.

**Verification:**
- [ ] `import-map.test.ts` and a `RulesColumn` test.

**Dependencies:** None
**Files likely touched:** `src/domain/bundle/import-map.ts`, `src/ui/bundle/useImportRun.ts`, `src/ui/rules/RulesColumn.tsx`
**Estimated scope:** Small

#### Task 17: Tabs and counts

Status: done. Merged to `main` on 2026-12-04, last code commit `d1a3d1be` before the rebase. The Rules tab summary now counts the rules on the scheme, the same number as the reply "I read N rules". It also names the rules that Assist did not read.

**Description:** The Rules tab summary names the Warnings count and links to the tab. The counts say what they count: rules, switched-on rules, and warnings.

**Acceptance criteria:**
- [ ] The rule count agrees across tabs, or says why it differs.

**Verification:**
- [ ] `warnings-tab.test.tsx` and a `RulesColumn` test.

**Dependencies:** None
**Files likely touched:** `src/ui/rules/RulesColumn.tsx`
**Estimated scope:** Small

#### Task 18: The import page

Status: done. Merged to `main` on 2026-12-04, last code commit `ef1bbbfc` before the rebase. The close button reads "Yes, close this import", because `Confirm` is the word for a write. Close deletes the kept choices and keeps the import map of the batches that are done. The map section shows only the map of the loaded bundle.

**Description:** Add a section list at the top of the import page with a link to each part. The import map gets a fixed section. Before the first build, it says when the map appears. Add "Close this import". It asks first when the person made choices, then clears the import and the stored choices.

**Acceptance criteria:**
- [ ] Each section has a link.
- [ ] The map section is always present.
- [ ] Close asks first when needed, and clears the import.

**Verification:**
- [ ] `ImportPanel` tests.

**Dependencies:** Task 13
**Files likely touched:** `src/ui/bundle/ImportPanel.tsx`, `src/ui/bundle/ImportProposal.tsx`
**Estimated scope:** Medium

#### Checkpoint C and D: after Tasks 15 to 18

- [ ] Tests pass. Build passes.
- [ ] Nic opens the rules of Dev Golf on dev: no false document-rule warning. He closes an import that he does not want.

### Phase F: Clarity, R9, and docs

Task 22 can run after Task 21.

#### Task 19: Clarity

Status: done. Merged to `main` on 2026-12-04, last code commit `bca0c397` before the rebase. The Worker gives the id in the session answer, only after the access check. The tags are `masterAccountId`, `userId`, `accessGroup`, `masterUrl`, and `app=assist-local` on a local host. When an id is set, the Worker CSP allows `https://*.clarity.ms` and `https://c.bing.com` for scripts, images, and connections, as the Microsoft Clarity CSP page says. The manual checks are still open.

**Description:** Add `@microsoft/clarity` 1.0.2. The Worker gives the project id from the var `CLARITY_PROJECT_ID`. No id means off. This task sets no id in `wrangler.toml`, so a deploy to dev stays off until Task 22. For the local test, Nic puts the project id of the SchemeServe frontend in the git-ignored `.dev.vars`. The agent does not read that file. Each local session gets the tag `app=assist-local`, so the frontend team can filter it out. After the access check passes, call `init`, `consentV2` (ad storage denied, analytics storage granted), `identify` with the user id, and the tags of the SchemeServe frontend. Mark the context, the proposal, the ingestion views, and the conversation with `data-clarity-mask="true"`.

**Acceptance criteria:**
- [ ] With no id, Assist loads no Clarity code.
- [ ] `wrangler.toml` sets no `CLARITY_PROJECT_ID` in any environment.
- [ ] Each panel that can show case or client data has the mask.
- [ ] Clarity starts only after the access check.

**Verification:**
- [ ] Tests for the config and the mask attributes.
- [ ] Manual check on local `pnpm dev` with the frontend project id: a recording shows masked panels.
- [ ] Manual check on dev after the deploy: no Clarity request.

**Dependencies:** None.
**Files likely touched:** `package.json`, `pnpm-lock.yaml`, `wrangler.toml`, `src/worker/index.ts`, `src/ui/App.tsx`, `src/ui/clarity.ts`, panel components
**Estimated scope:** Medium

#### Task 20: R9 evidence

Status: done. Merged to `main` on 2026-12-04. R9 now has the sections "Cost to Assist" and "Gain of a fix". The Favro card of R9 does not change, because `tools/favro_sync.py` does not edit the text of a card.

**Description:** Add the new evidence to [R9](../../core-issues/r9-rules-list-deleted-children.md): the export reads each rule by id (`src/ui/bundle/useExport.ts:399`). 137 rules took more than 3 minutes with rate limits. Some DOA schemes have about 2,000 rules. Run `tools/favro_sync.py --apply` if the card text changes.

**Acceptance criteria:**
- [ ] R9 holds the evidence and the gain of a fix.

**Verification:**
- [ ] Nic reads it before his Core meeting.

**Dependencies:** None
**Files likely touched:** `docs/core-issues/r9-rules-list-deleted-children.md`
**Estimated scope:** Small

#### Task 21: Docs

Status: in progress. Each task records its E1 result in `docs/model-results.md`. The last E1 run scored 78/78 with hash `8d0cab8a`. The section "Open items" below lists what is still open. The spec and the plan stay in `docs/specs/doing/` until the manual checks are done. Then they move to `docs/specs/done/`.

**Description:** Update the slice 2a row of the brief to done, move the spec and plan to `docs/specs/done/`, and record the E1 results.

**Dependencies:** Tasks 1 to 20
**Files likely touched:** `docs/rewrite-brief.md`, `docs/specs/`
**Estimated scope:** Small

#### Task 22: Turn on Clarity in the platform project

Status: done. On dev since 2026-12-22. The deploy script in the Workers repo allows `CLARITY_PROJECT_ID` for the UI Worker. The first local recording showed masked panels but no styles. The built CSS files are now public (Nic, 2026-12-22). On 2026-12-23, Nic checked a dev recording: the tag is `app=assist`, the panels are masked, and the page has its styles.

**Description:** Assist records to the Clarity project "SchemeServe platform" (Nic, 2026-12-22). This replaces the plan for a separate Assist project. Set `CLARITY_PROJECT_ID` in `[env.dev.vars]` of `wrangler.toml` only (Nic, 2026-12-22). After the access check, the UI Worker writes the id into the page as the meta tag `clarity-project-id`, and allows the Clarity hosts in the CSP. The API Worker does not know Clarity. This replaces the id in the session answer of Task 19. A page from Vite on port 5174 has no tag, so it does not record. Give each session an `app` tag: `assist` on a SchemeServe host, and `assist-local` in local dev. Set the labs id at the labs release.

**Acceptance criteria:**
- [x] Dev records to the platform project, with masked panels.
- [x] Each session has one `app` tag.
- [x] Labs, beta, and live have no id.
- [x] The UI Worker serves a built CSS file without a session. Every other path stays behind the page gate.

**Verification:**
- [x] Manual check on dev: a recording with the tag `app=assist` shows masked panels, with styles.

**Dependencies:** Task 19.
**Files likely touched:** `wrangler.toml`, `src/worker/ui.ts`, `src/worker/index.ts`, `src/worker/routes/session.ts`, `src/domain/clarity.ts`, `src/ui/clarity.ts`, `src/ui/App.tsx`, `README.md`
**Estimated scope:** Small

## Decisions from Nic

1. **Options on a type change to Text.** Clear them, for questions and columns (2026-12-04).
2. **Column text.** Include it in `update-column`, with the form name guard (2026-12-04).
3. **The Yes/No kind.** It also matches YesNoDropDown, and a DropDown with exactly Yes and No (2026-12-04).
4. **Deleted conditions in Task 15.** A pass needs GET /rules/{id} to show that the deciding conditions are live (2026-12-04).

## Open items

On 2026-12-04, Tasks 1 to 20 are merged. These items are still open.

Decisions for Nic:

1. **Count rule.** The head of the context pane leaves out the 2 pages that SchemeServe makes when Debug is off. The source cards count them. Use one rule for both, or add a label on the head (Task 8).
2. **Ben's action type.** Name the action type of the rule that clears an answer and sets it again, for the safe list of Task 15.

Manual checks by Nic:

1. Checkpoint A: a request for all Yes/No questions and columns on dev.
2. Checkpoint B: a request of 10 changes on dev, with the list, the history lines, the fresh counts, and a follow-up request.
3. Checkpoint C and D: the rules of Dev Golf with no false document rule warning, and a close of an import.
4. The session warning, the import choices after a reload, and the full-height workspace, also in Safari (Task 14).
5. Done on 2026-12-22: a local recording with masked panels (Task 19).

Later items from the reviews:

1. Task 6: a test that a read-back that differs leaves the row as the current change. Also, the insurer name on a current or saved add-insurer row.
2. Task 7: clear the last saved lines in memory when a queue retires. Also, a test that a request with one change gets no saved line.
3. Task 10: slice 11 Task 36 closes this item. Every model call streams, so no task needs a text for the time limit.
