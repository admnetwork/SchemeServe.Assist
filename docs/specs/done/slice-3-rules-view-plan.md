---
cardLabel: S3
type: Guide
title: "Plan: Slice 3, rules view and rule test"
description: Ordered tasks with acceptance criteria and checkpoints for slice 3. The rules view and its six checks, the formula subset and the rule test, requests in words with E5, and the docs.
tags: [plan, slice-3]
timestamp: 2026-11-26T00:00:00Z
---

# Plan: Slice 3, rules view and rule test

Status: approved by Nic, 2026-11-26.
Spec: [Slice 3, rules view and rule test](slice-3-rules-view.md). The plan of record is this file. `/build` reads it directly.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing.

## Overview

Slice 3 builds in four phases:

1. The rules view. Open the rules of a scheme, read them in run order and in words, filter and search them, and see the six checks. At the end of this phase, Nic and an underwriter use it on dev and on live.
2. The rule test. The formula subset first, because it carries the most risk. Then the case read, the evaluators, and the trace. At the end, Nic runs the manual check on known cases.
3. Requests in words. The `ViewRequest` and the comparisons in code, then E5, then the model in the UI.
4. The docs.

**Start condition.** Build on `main`, after this plan and the spec merge to `main`. Slice 2 is not merged. Slice 3 and slice 2 both change `src/ui/LoopWorkspace.tsx`, `src/ui/StartingPoints.tsx`, and `src/ui/parts/SchemeSourceRow.tsx`. Task 3 keeps its change to these files small: one new view kind and one control. The second slice to merge resolves the conflict.

## Facts found while planning

- **No deleted marker in the list.** Nic saved `GET /rules?Schemes=76344` from dev on 2026-11-26. No condition, action, or parameter in it has an audit field. This matches Core's list types (`RA/Models/RuleCondition.cs:71-79`). So Assist cannot find a deleted condition in the list. Query D found 1 deleted condition under a live rule on scheme 71616. Task 1 records this as a reading, and the view says so. The spec changes in the same way.
- **The 76344 response has no formula.** Scheme 76344 has 20 rules, with `Get Multipage Child (by name)` and `Get Answer` conditions only.
- **The 71616 formulas.** Nic saved `GET /rules?Schemes=71616` on 2026-11-26. It has 1,003 rules and 797 formulas. The corpus subset reads 77.3%. Nic added four forms the same day: `[RiskGroup_N.Insurer.Name]`, bare question references, `[Record].HasEndorsement("X")`, and `Policy.*` and `Agent.*`. With them, the subset reads 99.9%. The spec's formula subset lists them with their counts.
- **The deleted condition is in the list.** The 71616 list holds 2,071 conditions. Query D counts 2,070 live ones.
- **Insurer names.** `GET /insurers/{id}` returns the insurer with its `name`. Administrators have R on it (`InsurersApi/Controllers/InsurersController.cs:61-65`, `Models/Insurer.cs:39`, `Administrators.json:888-895`).

## Architecture decisions

- The rules view is a new view kind in `LoopWorkspace`, beside "running", "failed", and "proposal". It shows when the person opens the rules and no proposal is selected. Selecting a proposal shows the proposal. A "Rules" control brings the view back. Design note in `canvas.json`.
- The rules, the library, the templates, the insurer names, the Published set, and the case stay in React state only. `Source` records hold counts and field names, as in slice 1.
- Rule checks have their own contract, `RuleCheck`, and their own runner. Each returns the slice 1 `CheckOutcome`, so `CheckList` shows the results without change.
- The formula parser, the formula evaluator, and the rule-test evaluators are pure functions in `domain`. They read facts only through interfaces, so tests use plain objects.
- Each reading in the spec's "Assist's reading of the rules" is one exported constant or function with its source. `READINGS` lists them for the Debug view.
- Phase 3 adds one task to the existing `/api/act` route. It reuses the adapter, the output method from E1, and the E1 runner pattern.

## Dependency graph

```
T1 rule types and parser ── T2 run order ── T3 open the rules view ──┬── T4 words and rule detail ── T5 group, filter, search
                                                                     ├── T6 rule check runner and two checks ──┬── T7 library, templates, two checks
                                                                     │                                         └── T8 two document rules, few rules
                                                                     └── T9 narrow width
T10 formula parser ── T11 formula evaluator ──┐
T3 ── T12 open a case on the Test tab ─────────────────────────────────┼── T13 operators and conditions ── T14 run and actions ── T15 trace UI ── T16 questions and included rules
T1 ── T17 compare, insurer change, ViewRequest ── T18 E5 cases and scorer ── T19 worker task and E5 runner ── Nic runs E5 ── T20 requests in the UI
All ── T21 docs
```

T4, T6, and T9 can run in parallel after T3. T10 depends only on Task 4 for words. T11 depends only on T10. T17 needs only T1.

## Task list

### Phase 1: The rules view

#### Task 1: Rule types and parser

**Description:** Add `src/domain/rules/types.ts` with `Rule`, `RuleCondition`, `RuleAction`, and `RuleParameter`, each with its Core file and line. Add `parse.ts` with `parseRules(json)`, which returns the rules and a list of problems and never throws. A missing `conditions` or `actions` is an empty list (`RA/Models/Rule.cs:71-72`). A field of the wrong type is a problem that names the rule. The rule stays out of the result, and "Not read" counts it. The 13 operators are a union type. An unknown operator is kept as text and marked, so a later evaluator gives "not evaluated". Add `READINGS` in `src/domain/rules/readings.ts`, starting with "Core's list gives no marker for a deleted condition".

**Acceptance criteria:**
- [x] A synthetic fixture with the shape of the saved 76344 response parses with no problems. A test proves that each field of the fixture reaches the result.
- [x] A rule with a missing child list, a wrong field type, an unknown operator, and a parameter with an empty value each has a test.
- [x] `parseRules` never throws on any JSON value. A test tries `null`, an object, and a list of numbers.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** None.
**Files likely touched:** `src/domain/rules/types.ts`, `parse.ts`, `readings.ts`, `fixtures/`, tests.
**Estimated scope:** Medium.

#### Task 2: Run order and tie marks

**Description:** Add `src/domain/rules/run-order.ts`. `scopeGroup(rule)` gives 1 to 4 from the insurer and the record type. `rulesInRunOrder(rules, status)` gives the rules of that status in group order, then by priority, then by rule id. Each rule that shares its priority with another rule in its group has `tieWith` set to the other rule ids. Add `summary.ts`: counts of rules, insurer scopes, record types, statuses, and switched-off rules.

**Acceptance criteria:**
- [x] A test with one rule in each of the four groups, with priorities that would sort them in another order, gives the group order.
- [x] A tie of two rules in one group marks both. Rules with the same priority in two groups are not a tie.
- [x] The group rule and the tie rule are in `READINGS`, with their sources.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/rules/run-order.ts`, `summary.ts`, `readings.ts`, tests.
**Estimated scope:** Small.

#### Task 3: Open the rules view

**Description:** The first vertical slice in the UI. Add `getRules(api, schemeId)` in `src/client/rules.ts`, with the collection option and no filter. Add `getInsurer(api, id)`. Add `useRules`, which reads the rules and the names of the scheme's insurers, parses, and orders. Add a "Rules" control on the scheme source row and a "Rules" starting point. Add the view kind in `LoopWorkspace`. Add `RulesColumn` with the three tabs of `R01`: Rules works, Warnings and Test on a case show "Not built yet". The Rules tab shows the summary line, the statuses as groups, the four scope groups inside each status, and one row for each rule: run position, id, priority, insurer name, record type, status, on or off, action kinds, and the tie note. Rows show the raw condition and action types, not words. A group shows its first 5 rows and "N more rules in this group". Switched-off rules are hidden by default, with the count and "Show them". Context lists the rules and the insurers as sources, with times and counts.

**Acceptance criteria:**
- [x] A test with a fake `fetch` proves the call: `GET /rules/?Schemes=<id>`, and one `GET /insurers/<id>` for each insurer of the scheme. A 403 shows Core's reason in a `LoopFailure` and does not retry.
- [x] The view on the fixture shows the groups, the order, the tie note, and the hidden count of `R01`. A live session shows the same view. Nic checked scheme 71616 on dev on 2026-11-26: 1,003 rules, 237 switched off. The tie note was removed later at Nic's request.
- [x] Nothing new goes to browser storage. A test proves it.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens the rules of scheme 71616 on dev. The counts match query A: 1,003 rules, 237 switched off. Spec success criterion 2.
**Dependencies:** Task 2.
**Files likely touched:** `src/client/rules.ts`, `src/ui/rules/useRules.ts`, `src/ui/rules/RulesColumn.tsx`, `src/ui/rules/RuleRow.tsx`, `src/ui/LoopWorkspace.tsx`, `src/ui/StartingPoints.tsx`, `src/ui/parts/SchemeSourceRow.tsx`, tests.
**Estimated scope:** Large. Split the client and hook from the column if review asks for it.

#### Task 4: Words and the rule open in place

**Description:** Add `src/domain/rules/words.ts`. `conditionWords` and `actionWords` give plain words from fixed templates for the supported condition types and for the action types that query D lists. They use the question text from the Published set, or the form name in mono. They return null for any other type, and for a `Formula` condition until Task 10. `ruleSummary` joins them: "Refers when buildings sum insured is over 1,000,000". Read the Published set in `useRules` as a source. The row shows the summary. The open rule shows each condition and action in words with the raw form under it, "Fires when all conditions are true" with the assumption marked, the run position, and the rules just before and after it at that status, as in `R02`. A condition with no words shows the raw form only, as in `R04`.

**Acceptance criteria:**
- [x] Each supported condition type and each listed action type has a words test. An empty parameter is skipped.
- [x] A rule whose words are null shows the raw form and "No wording from code". A test proves it.
- [x] The question text is plain text. Words never hold an answer value from a case.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens three rules of scheme 71616 and reads them against the admin screen.
**Dependencies:** Task 3.
**Files likely touched:** `src/domain/rules/words.ts`, `src/ui/rules/RuleRow.tsx`, `src/ui/rules/RuleDetail.tsx`, `src/ui/rules/useRules.ts`, tests.
**Estimated scope:** Medium.

#### Task 5: Group by, filters, and search

**Description:** Add `src/domain/rules/search.ts` and `filter.ts`. Add the controls of `R01` and `R02`: group by status, insurer, or record type, filters for insurer, record type, and status, on, off, or both, and the search box. A search lists each match with the place it matched: "matched in condition C1, formula text". A search or a filter shows every match, with no "N more". The view state is one plain object, `RulesViewState`, so that Task 20 can set it.

**Acceptance criteria:**
- [x] A search for a form name finds it in a condition parameter, in an action parameter, and in a formula. A test proves each. Spec success criterion 3.
- [x] Grouped by insurer, the rows still show their run position at their status, as in `R04`.
- [x] Each control has a label and a visible focus state. A keyboard test reaches each control.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic searches for a question name on scheme 71616.
**Dependencies:** Task 4.
**Files likely touched:** `src/domain/rules/search.ts`, `filter.ts`, `src/ui/rules/RulesView.tsx`, tests.
**Estimated scope:** Medium.

#### Task 6: Rule check runner and the first two checks

**Description:** Add `src/domain/checks/rules/types.ts` with `RuleCheck` and `RuleCheckInput`, and `run-rule-checks.ts`. Add `same-rule-two-types` and `include-without-remove`, which need the rules only. Add the Warnings tab with `CheckList`, as in `R03`, and the warning count on each rule row and in the open rule. Each finding names its rules, and each rule id opens the rule.

**Acceptance criteria:**
- [x] Each check has a passing and a failing test. `include-without-remove` passes when a remove sits earlier in a wider scope, and fails when it sits later.
- [x] The Warnings tab shows each check with its state, its source, and its findings. A warning never blocks anything.
- [x] The summary line counts the warnings.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 3.
**Files likely touched:** `src/domain/checks/rules/types.ts`, `run-rule-checks.ts`, `same-rule-two-types.ts`, `include-without-remove.ts`, `src/ui/rules/WarningsTab.tsx`, tests.
**Estimated scope:** Medium.

#### Task 7: Library, templates, and two checks

**Description:** Add `getEndorsementLibrary` and `getDocumentTemplates` in `src/client/library.ts`. Each reads every page and returns the items with the count that Core reported. A difference is a problem in "Not read", never a silent cut. Read both in `useRules` as sources. Add `missing-manual-twin` and `missing-reference`. `missing-reference` checks endorsement identifiers, document names, insurer ids, and question names. Lookup names stay out, with the reason in the check.

**Acceptance criteria:**
- [x] A test walks three pages with a fake `fetch`, and a test with a short count reports the difference.
- [x] Each check has a passing, a failing, and a "not run" test, where the source was not read.
- [x] `missing-manual-twin` does not run when the library holds no twin pair.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/client/library.ts`, `src/domain/checks/rules/missing-manual-twin.ts`, `missing-reference.ts`, `src/ui/rules/useRules.ts`, tests.
**Estimated scope:** Medium.

#### Task 8: The document check and the insurer check

**Description:** Add `two-document-rules` and `insurer-few-rules`. Recipient kinds come from the action type names: document only, to agent, to client, to client and agent. The threshold of `insurer-few-rules` is one constant, a quarter of the median, with a comment that names spec open question 4.

**Acceptance criteria:**
- [x] `two-document-rules` fails for two switched-on rules at one status, in overlapping scopes, with the same document and recipient kind. It passes when the scopes do not overlap.
- [x] `insurer-few-rules` fails for an insurer with 12 rules beside two with over 100. It does not run with fewer than two named insurers.
- [x] All six checks show in the Warnings tab. Spec success criterion 4.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 6.
**Files likely touched:** `src/domain/checks/rules/two-document-rules.ts`, `insurer-few-rules.ts`, `run-rule-checks.ts`, tests.
**Estimated scope:** Small.

#### Task 9: Narrow width

**Description:** Follow the panel note in `canvas.json` and `R09a`. With the rules view open, below 1000 pixels, Context collapses to its rail first. One press opens it over the view. Below 640 pixels, the selector chips and action labels wrap under the id. A rule row never drops a selector.

**Acceptance criteria:**
- [x] A `Workspace` test at 990 pixels with the rules view open shows the Context rail. At 990 pixels with a proposal open, the slice 1 behaviour stays.
- [x] A row at 600 pixels shows every selector.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic narrows the window on localhost.
**Dependencies:** Task 3.
**Files likely touched:** `src/ui/Workspace.tsx`, `src/ui/rules/rules.css`, tests.
**Estimated scope:** Small.

### Checkpoint: The rules view

- [x] `pnpm test` and `pnpm build` pass.
- [x] Spec success criteria 2, 3, 4, and 6 pass on dev. Done on dev on 2026-11-26: criterion 2 (the 71616 counts), and Nic read three rules of 71616 against the admin screen (Task 4). Nic checked criteria 3, 4, and 6 and the narrow window of Task 9 on dev on 2026-11-26. Nic dropped the live check for this slice on 2026-11-26.
- [x] Nic shows the view to James or Ben. Their notes go here.
  - 2026-11-26, Ben, from a screenshot in Slack: the large gain is a request that adds a targeted new rule to any site in any environment, so that rules do not need manual entry on the admin page. Rules are the hardest part of a scheme to copy or move, so the other parts follow from them. In time, a scheme specification could give proposals for each part: question set, rating, rules, endorsements, and documents. Proposals only, with a person's approval. Live stays read-only in this project. Ben will send examples later.
  - Questions for James and Ben:
    - Does the platform ignore the case of a formula suffix? One formula on 71616 uses a known suffix in another case. It is probably old data.
    - Does an empty test value compare as text?
- [x] Review with Nic before phase 2. Not recorded at the time. Nic marked it not needed on 2026-11-26.

### Phase 2: The rule test

#### Task 10: Formula parser

**Description:** Add `src/domain/formula/lexer.ts` and `parse.ts` for the subset in the spec, including the four forms that Nic added on 2026-11-26. The form counts are in "Facts found while planning" and in the spec. `parseFormula` returns a tree or a refusal with the position. Words for a parsed `Formula` condition come from the tree. The rules view shows the count: "Formula wording: N of M formulas read".

**Acceptance criteria:**
- [x] Each form in the subset has a test, and each refusal has a test. No refused formula gives a partial tree.
- [x] The count on scheme 71616 is at least 95%, and the planning measure was 99.9%. Spec success criterion 5. If it is lower, stop and review the subset with Nic.
- [x] Fixtures are synthetic formulas with the same forms. No formula text from `inputs/` is in a test or a commit.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic reads the count on dev.
**Dependencies:** Task 4.
**Files likely touched:** `src/domain/formula/lexer.ts`, `parse.ts`, `src/domain/rules/words.ts`, tests.
**Estimated scope:** Medium.

#### Task 11: Formula evaluator

**Description:** Add `src/domain/formula/evaluate.ts`. `evaluate(tree, facts)` returns a value with a kind, or "not evaluated" with the reason. `Facts` gives an answer, a matrix value, a row cell, a record field, a risk group's insurer name, the case's endorsement identifiers, and now. A reference that `Facts` cannot give is "not evaluated". `Agent.*` gives a question for the person. Number and text comparisons use the two-readings rule from the spec.

**Acceptance criteria:**
- [x] Each operator and function of Task 10 has a test with numbers, text, and dates.
- [x] A comparison where case changes the result is "not evaluated", with the reason that names question 23.
- [x] Division by zero and a wrong kind give "not evaluated", never an exception.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 10.
**Files likely touched:** `src/domain/formula/evaluate.ts`, tests.
**Estimated scope:** Medium.

#### Task 12: Open a case on the Test tab

**Description:** Add `getCaseRecord`, `getAnswers`, `getMatrix`, and `getCaseEndorsements` in `src/client/cases.ts`. `getCaseEndorsements` reads every page. Add `src/domain/rule-test/facts.ts` with `caseFacts`. On the Test tab, the person enters a case record id. Assist reads the three routes, and the case shows in the subject bar and in Context, as in `R06`. A case on another scheme refuses the test, names the scheme, and offers one control that opens that scheme. The test inputs show the record type from the case, the status to test, with the case status as default, and the insurer from `/matrix` when exactly one exists, or a choice of the scheme's insurers.

**Acceptance criteria:**
- [x] A fake `fetch` test proves the four calls, and that an id that is not a whole number sends no call.
- [x] A case on another scheme shows the refusal and the control. A test proves that no test runs.
- [x] The case, its answers, and its matrix are not in browser storage. Spec success criterion 8.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic opens a dev case on scheme 71616 and checks that its type and status labels match the rule labels. Nic saves the four responses in `inputs/`, as spec open question 2 asks.
**Dependencies:** Task 3.
**Files likely touched:** `src/client/cases.ts`, `src/domain/rule-test/facts.ts`, `src/ui/rules/RuleTest.tsx`, `src/ui/rules/useRuleTest.ts`, `src/ui/SubjectBar.tsx`, tests.
**Estimated scope:** Medium.

#### Task 13: Operators and conditions

**Description:** Add `src/domain/rule-test/operators.ts` with `compare`, and `conditions.ts` with one evaluator for each of the eight supported condition types. Each returns true, false, not evaluated with a reason, or a question. `In_File` and `In_Sanctions_Data` are "not evaluated". `Regular_Expression` refuses a .NET-only construct. A multi-row condition applies the any-row and every-row readings. Each assumption goes in `READINGS`.

**Acceptance criteria:**
- [x] Each operator has a test with the two readings of case, including one where they differ. Only the readings of case can differ. When both sides are numbers, the numbers decide. An ordered operator (`<`, `>`, `<=`, `>=`) between a value that reads as a number and a value that does not, such as an empty text, is not evaluated.
- [x] Each condition type has a true, a false, and a not-evaluated test. `Get Answer` with a `TestValueHidden` value is not evaluated.
- [x] An unsupported type gives "not evaluated" with its type name.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 11, Task 12.
**Files likely touched:** `src/domain/rule-test/operators.ts`, `conditions.ts`, `src/domain/rules/readings.ts`, tests.
**Estimated scope:** Medium.

#### Task 14: Run and actions

**Description:** Add `src/domain/rule-test/actions.ts` and `run.ts`. `runRuleTest(rules, facts, inputs)` selects the rules that apply, walks them in run order, decides each rule with `ruleFires`, applies `Set Answer` to the working state, and adds each other action to the combined result. It returns the trace, the combined result, the coverage, and any questions. The trace shows no tie mark. Task 14 supplies `ConditionContext.columns` from the Published set: the child form names of each table or multi-page question, in question-set order.

**Acceptance criteria:**
- [x] A `Set Answer` that makes a later rule fire has a test. The trace names the rule that set the value.
- [x] A false condition decides a rule even when another condition is not evaluated. A test proves it.
- [x] An email action without "(Even if Referred)" on a referred case shows "may not send".

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 13.
**Files likely touched:** `src/domain/rule-test/actions.ts`, `run.ts`, tests.
**Estimated scope:** Medium.

#### Task 15: The trace and the combined result

**Description:** Show the result of `R06` on the Test tab: the coverage line, the trace with fired, did not fire, and not evaluated rows with reasons, a filter by outcome, and the combined result with the rule that caused each line. Each result carries "Assist's reading of the rules, not a platform run." The conversation gets one line made by code.

**Acceptance criteria:**
- [x] The trace on a fixture case matches the `R06` states. Colour is never the only signal for an outcome.
- [x] The label "Assist's reading of the rules, not a platform run." shows on the trace and on the combined result. A test proves it.
- [x] The Debug view lists `READINGS`.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs the test on a dev case.
**Dependencies:** Task 14.
**Files likely touched:** `src/ui/rules/RuleTest.tsx`, `src/ui/rules/TraceRow.tsx`, `src/ui/rules/CombinedResult.tsx`, tests.
**Estimated scope:** Medium.

#### Task 16: Questions and included rules

**Description:** Show a question from the run with the existing question card, as in `R05`. One answer applies to the whole test, and "Change answer" runs the test again. Add the include controls of `R07`: the switched-off rules at the status, and one rule that the person chooses. An included rule is marked "Included by you" in the trace.

**Acceptance criteria:**
- [x] An `Agent` condition stops the run with a question. With the answer, the run completes. A test proves both.
- [x] One switched-off rule, included, runs at its own run position. A test proves it.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 15.
**Files likely touched:** `src/ui/rules/RuleTest.tsx`, `src/ui/rules/TestInputs.tsx`, `src/domain/rule-test/conditions.ts`, tests.
**Estimated scope:** Small.

### Checkpoint: The rule test

- [x] `pnpm test` and `pnpm build` pass. 2026-11-26 on main: 3417 tests, 148 files.
- [x] Spec success criterion 7: dropped by Nic on 2026-11-26. Not run.
- Case 6285861 on dev (scheme 71616, Markel, Quotation, Renewal) gave 32 of 75 rules not evaluated on 2026-11-26. Most came from tables with no rows and missing answers. Nic then decided two readings on 2026-11-26: a table with no rows makes a multi-row condition false, and a missing answer compares as an empty text. See "Two readings, one outcome" in the spec.
- [x] Spec success criterion 9: not needed to close the slice, Nic on 2026-11-26. It waits for James and Ben to get access. The deploy waits for Nic's GitHub permission or the approval of the Workers PR.

### Phase 3: Requests in words

#### Task 17: Compare, insurer change, and the ViewRequest

**Description:** Add `src/domain/rules/compare.ts` with `ruleKey` and `compareRuleSets`, `insurer-change.ts`, and `view-request.ts` with the `ViewRequest` union, `parseViewRequest`, and `checkViewRequest`. All of it is code, with no model.

**Acceptance criteria:**
- [x] Two equal rules under two insurers match. One different parameter value, operator, or status is no match. Empty parameters do not change the key.
- [x] Each `ViewRequest` kind parses. An extra field, a missing field, and an id that is not in the context are refused.
- [x] `run-off` and `add` lists each give a reason for each line.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 1.
**Files likely touched:** `src/domain/rules/compare.ts`, `insurer-change.ts`, `view-request.ts`, tests.
**Estimated scope:** Medium.

#### Task 18: E5 cases and scorer

**Description:** Turn `eval/e5/seed-requests.md` and the requests from James and Ben into `eval/e5/cases.json`, with a synthetic fixture context. Remove every client name and detail first. Add `eval/e5/score.ts`: kind first, then each field. A refuse case is correct only as `not-understood`.

**Acceptance criteria:**
- [x] Every expected `ViewRequest` in `cases.json` passes `checkViewRequest` on the fixture context.
- [x] The scorer gives 100% on the expected answers, and a test scores one wrong kind and one wrong field.
- [x] No case holds a client name, a person, or a real case id.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 17, and the requests from James and Ben.
**Files likely touched:** `eval/e5/cases.json`, `eval/e5/score.ts`, tests.
**Estimated scope:** Small.

#### Task 19: The worker task and the E5 runner

**Description:** Add the `rules-request` task to `src/worker/routes/act.ts` with its prompt in `src/worker/prompts/rules-request.ts`. The fixed part of the prompt goes first. Extend the E1 runner so that `pnpm eval:e5` runs the E5 cases through the local Worker and writes the scores.

**Acceptance criteria:**
- [x] With the fake AI binding: a valid reply, a reply that does not parse, and a model error each have a test.
- [x] A test proves that the body holds no rule body, case, or answer, and that the Worker logs no context field.
- [x] `pnpm eval:e5` runs offline against the fake binding in a test.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic runs E5 with `wrangler dev --remote`.
**Dependencies:** Task 18.
**Files likely touched:** `src/worker/routes/act.ts`, `src/worker/prompts/rules-request.ts`, `eval/runner.ts`, `package.json`, tests.
**Estimated scope:** Medium.

### Checkpoint: E5

- [x] `docs/model-results.md` records the E5 run. 2026-11-26: with `response_format` and strict on, 48/48 valid, 48/48 kind, 44/48 fields.
- [x] Nic accepts the result. The UI does not call the model before this. Spec success criterion 10. Nic accepted on 2026-11-26 and asked for a fix of the two weak prompt rules. With the fix, E5 gave 52/52 valid and 50/52 fields.

#### Task 20: Requests in the UI

**Description:** With the rules view open, the composer sends the request with the curated context to `/api/act`. The browser checks the `ViewRequest` and runs it: it sets `RulesViewState`, opens a rule, fills the test inputs, opens the Warnings tab, or shows a comparison or an insurer-change list as a group with counts. For `open-warnings` with a `checkId`, the Warnings tab scrolls to that check and expands it. For `compare-schemes`, it reads the other scheme's rules first. The reply comes from a fixed template for each kind. A request for a write gets the reply that the write comes in a later slice.

**Acceptance criteria:**
- [x] With the fake model, each kind sets the view as expected. Each control stays editable after it.
- [x] A test proves that the `/api/act` body holds only the fields of the curated context.
- [x] A `compare-insurers` and a `run-off` list come from code. Each line names its rule and its reason. Spec success criterion 11.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic compares two insurers and asks for a run-off on scheme 71616 on dev.
**Dependencies:** Task 19, the E5 checkpoint, Task 5, Task 16.
**Files likely touched:** `src/ui/rules/useRulesRequest.ts`, `src/ui/rules/RulesView.tsx`, `src/ui/LoopWorkspace.tsx`, `src/ui/rules/ComparisonGroup.tsx`, `src/ui/rules/WarningsTab.tsx`, tests.
**Estimated scope:** Medium.

### Checkpoint: Requests in words

- [x] `pnpm test` and `pnpm build` pass.
- [x] Spec success criteria 10 and 11 pass on dev. Nic, 2026-11-26: the comparison is good. The run-off is a list only, and that is accepted.

### Phase 4: Docs

#### Task 21: Docs

**Description:** Record what slice 3 learned. In `docs/core-contract-questions.md`: the list's missing deleted marker, the insurer read, the case label check, and the answers to questions 41 to 44 that this slice found. In `docs/model-results.md`: the E5 run. Move the spec and the plan to `done/` after the last checkpoint.

**Acceptance criteria:**
- [x] Each new fact has its file and line, or the saved response that shows it.
- [x] `docs/index.md` lists every changed doc. Both changed docs were listed already. The move to `done/` waits for the last checkpoint.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** All other tasks.
**Files likely touched:** `docs/core-contract-questions.md`, `docs/model-results.md`, `docs/index.md`.
**Estimated scope:** Small.

### Phase 5: A comparison that a person can read

Nic tested Task 20 on dev on 2026-11-26: "Compare China with Accelerant" on scheme 71616. The result was correct and hard to read. It gave two flat lists of 202 and 128 lines. Each line gave a rule id and the same fixed reason. Two causes: `ruleKey` matches all or nothing, so a rule that differs in one value shows as two unrelated lines; and the lines do not use `ruleSummary`. The group also does not follow the design language of the rules view. Nic approved this task on 2026-11-26.

#### Task 22: A readable comparison and run-off list

**Status:** code done, 2026-11-26, on branch `feat/slice-3-readable-compare`. Beyond the plan: `FormulaOne` is part of the subject, a rule with two or more conditions needs a condition in common, an insurer add pairs only the missing rules, and a pair shows the values in quotes when the words of both sides read the same. `compareRuleSets` and `compareInsurers` are removed. The manual check on scheme 71616 waits for Nic.

**Description:** All code, with no model and no prompt change. In `src/domain/rules/compare.ts`, add a pair key: the status, the record type, the sorted condition types with their test question or subject, and the sorted action types, with no values. Two rules with the same pair key and different `ruleKey` are a pair that differs in a value. When more than one candidate has the pair key, match by the most conditions in common, then by run order. Each rule is in at most one pair. For each pair, list only the values that differ, each in words. `ComparisonGroup` then shows, in this order:
1. A summary line: the count of the same, of the pairs that differ in a value, and of the rules under one insurer only, for each insurer.
2. The pairs that differ in a value. Each row names the rule in words and shows each differing value side by side, under the two insurer names.
3. The rules under one insurer only, one group for each insurer. Each line says in words what the rule does, from `ruleSummary`. The rule id is a small link that opens the rule. The lines are grouped by status in run order, and each status group is collapsed, with its count.
4. The rules that are the same: a count, and an expand that lists them in words.

The run-off and the other insurer-change lists use the same line: the rule in words, the id as a link, and the reason. They do not repeat one fixed text on every line.

Follow the design language of the rules view: `design/handoff/assist-main-screen/R01-rules-view.dc.html`, `R04-rules-by-insurer.dc.html`, `A05-rules-update.dc.html`, and the components in `B02-components.dc.html`. Use the existing tokens and classes of the rules view. Add no new colour.

**Acceptance criteria:**
- [x] `pairRules` has tests: a pair that differs in one value; two candidates, matched by the most conditions in common, then by run order; a rule in at most one pair; and a rule with no candidate stays "only under". The counts of the summary add up to the switched-on rules of each insurer.
- [x] A differing value shows in words. A condition value uses the words of `conditionWords`, and an action parameter shows its name and its value. Raw text shows only in Debug.
- [x] No line of the comparison or the run-off repeats one fixed reason. Each line says what the rule does.
- [x] The status groups and the same-rules list are collapsed at first, and each one shows its count. Each control can be reached with the keyboard.
- [x] The group follows the listed designs in light and dark, and at 1000 px and below. Nic checked on dev on 2026-11-26.
- [x] A test with 1,000 synthetic rules shows the group in under 200 ms in the test environment.

**Verification:** `pnpm test`, `pnpm build`. Manual: Nic compares China with Accelerant, and asks for a run-off of China, on scheme 71616 on dev.
**Dependencies:** Task 20.
**Files likely touched:** `src/domain/rules/compare.ts`, `src/domain/rules/insurer-change.ts`, `src/ui/rules/request-text.ts`, `src/ui/rules/ComparisonGroup.tsx`, the rules view styles, tests.
**Estimated scope:** Medium. Split the domain pairing and the UI into two tasks if it grows past 8 files.

### Checkpoint: Complete

- [x] Spec success criteria 1 to 11 pass, or Nic recorded why one was dropped. Criterion 7 is dropped, and criterion 9 waits for access. Both are above.
- [x] Ready to move to `done/`. Nic closed slice 3 on 2026-11-26.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Task 3 conflicts with slice 2 in `LoopWorkspace`. | Medium | Keep the change to one view kind and one control. The second slice to merge resolves it. |
| The formula count on 71616 is below 95%. | Medium | Task 10 stops and reviews the subset with Nic before the evaluator. |
| A deleted condition shows as live. | Low | The view and `READINGS` say that Core's list gives no marker. Query D found 1 of 2,070 on scheme 71616. |
| James and Ben send few requests. | Low | The 34 seed requests run E5 alone. Their requests are added when they come. |

## Open questions

1. Core's list gives no marker for a deleted condition. Should Nic raise a Core request, R9, for the list to leave deleted children out? It is one line in `RulesDb.cs:209-228`. Nic decided on 2026-11-26 to record it as a stub: see [R9](/docs/core-issues/r9-rules-list-deleted-children.md). It is not raised yet.
