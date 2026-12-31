---
type: Guide
title: "Spec: Slice 3, rules view and rule test"
description: Every rule of a scheme in one read-only view, in run order, in words, with six warn checks. Then a rule test that works out in the browser what the rules would do on one case. Then a model that turns a typed request into view actions and code comparisons. No write. Works on live.
tags: [spec, slice-3, rules, rule-test, read-only, model]
timestamp: 2026-11-26T00:00:00Z
---

# Spec: Slice 3, rules view and rule test

Status: approved by Nic, 2026-11-26. Done on 2026-11-26. Nic dropped success criterion 7. Criterion 9 waits for James and Ben to get access.
Source: slice 3 in [Rewrite Brief](../../rewrite-brief.md#slice-order), and [Underwriter needs](../../rewrite-brief.md#underwriter-needs). Core facts cite `../SchemeServe.Core` at commit `247c7db`.
Design: the R artboards in `design/handoff/assist-main-screen/`, from `design/PROMPT-rules-view.md`. See [design/README.md](../../../design/README.md#the-rules-handoff).
Depends on: [Slice 1](../done/slice-1-domain-library.md). Phase 3 also depends on [Model Analysis](model-analysis.md) and its evaluation set E5. It does not depend on slice 2.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Requests in words](#requests-in-words)
- [Facts from Core](#facts-from-core)
- [Facts from the dev database](#facts-from-the-dev-database)
- [Assist's reading of the rules](#assists-reading-of-the-rules)
- [The six checks](#the-six-checks)
- [The formula subset](#the-formula-subset)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [The loop](#the-loop)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

The underwriters' first two requests, from the session of 2026-11-23:

1. "See all the rules." Today one scheme's rules sit under four selectors in several browser tabs.
2. "Rule testing functionality would be amazing", "even if it just points at a case and tells you what you're going to get". Today a rule is tested when it is switched on, in live, on a real case.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`, with a scheme open from slice 1. The first users are the two internal underwriters.

User stories, phase 1, the rules view:

1. With a scheme open and no proposal open, I open the rules. The proposal column shows three tabs: Rules, Warnings, Test on a case. Artboard `R01`.
2. A summary line counts the rules, the insurer scopes, the record types, the statuses, the switched-off rules, and the warnings.
3. By default, the rules are grouped by status. Inside each status, the rules show in run order, in the four scope groups. Switched-off rules are hidden, and the view says how many it hides.
4. I can group by insurer or record type, filter by each selector and by on or off, and search across ids, conditions, actions, question names, endorsement codes, and document names. Artboards `R02`, `R04`.
5. Each rule row shows its run position, id, priority, the selectors, a summary in words, its action kinds, and a count of its warnings. A row shows no tie mark when two rules have the same priority. The `TIES` reading records the assumption.
6. An open rule shows each condition and action in words, with the raw form under it, and the rules just before and after it at the same status. When code has no words for a condition, it shows the raw form only.
7. The Warnings tab shows the six checks, each with its state, its source, and the rules it names. A warning never blocks anything. Artboard `R03`.
8. On live, the view works the same. Artboard `R08`.

User stories, phase 2, the rule test:

9. On the Test on a case tab, I enter the case id that the SchemeServe case screen shows. Assist reads the latest case record of that case, its answers, and its risk group values. The subject bar shows the case beside the scheme.
10. The test inputs show the record type of the case, the status to test, and the insurer. I can change the status and the insurer. I can include the switched-off rules at that status, or one rule that I choose. Artboards `R06`, `R07`.
11. When a condition needs a fact that the case does not hold, Assist asks with a question card. One answer applies to the whole test. Artboard `R05`.
12. The trace lists each rule that applies, in run order, as fired, did not fire, or not evaluated, each with its reason in words. A `Set Answer` changes the answer for the rules after it, and the trace says so.
13. The combined result lists what the rules that fired would do: answers set, referrals, declines, endorsements added and removed, fees, covers, rates, and excesses set, documents, emails, and other actions. Each line names its rule.
14. A coverage line counts the rules evaluated and not evaluated. Every result says "Assist's reading of the rules, not a platform run."

User stories, phase 3, requests in words:

15. I type a request, such as "Which rules touch MP_BuildingSI?", "Show the rules that Aldgate has and Brackwell does not", or "Test case 790312 at Renewal". Assist sets the search, the filters, the grouping, or the test inputs. The reply says what it did. I can change each control after it.
16. I ask to compare two insurers on the scheme, or this scheme with another scheme. Code works out the rules that one side has and the other side does not, by the same conditions and actions. The view shows the result as a group with counts.
17. I ask for a run-off of an insurer, or for the rules that a new insurer needs from an old one. Assist shows the rules that such a change would touch, as a read-only list with the reason for each. It writes nothing. Slices 7 and 8 add the writes.

Nic's direction on 2026-11-26: the model must take manual work away from the underwriters, so that their time goes to the important human decisions.

Out of scope: any write, a model that produces rule content or before and after values, a case search, a read of a case by reference, the history check, the panel of insurers, a rule edit, and the consequences block of a case proposal.

## Decisions for this slice

Nic's answers on 2026-11-26:

| Topic | Decision |
|---|---|
| Shape | One spec, three phases. Phase 1 is the rules view and its checks, with a UI checkpoint. Phase 2 is the rule test. Phase 3 is requests in words. |
| Condition types in the rule test | `Formula` (the subset below), `Get Answer`, `Get Multipage`, `Get Multipage Child (by name)`, `Get Table Column`, `Get Table Column (by name)`, `Table Row Count`, `Always Run`. Every other type shows "not evaluated". |
| History check | Deferred to a later slice. |
| Checks | All six checks of the brief. |
| Design | The R artboards, which Nic ran in Claude Design on 2026-11-26. |
| Open a case | By case id only. Assist reads `GET /cases/caserecords/?Cases=<id>` on every page (`CasesApi/Models/CaseRecordsSearch.cs:57`, `CasesApi/DAL/CaseRecordsDb.cs:288-291`). It keeps the items whose `caseId` is that id, and takes the largest `caseRecordId`. Then it reads that record. The list holds only the records of the signed-in site (`CaseRecordsDb.cs:227-230`). An empty list gives "Case N has no case record that your site can read." No route reads a case by reference (`CasesApi/Models/CasesSearch.cs:17-28`). Case search is slice 4. |
| A case on another scheme | The test is refused. Assist names the case's scheme and offers one control that opens it and reads its rules. |
| Insurer for the test | The `insurerId` of the case's risk groups in `/matrix`, when there is exactly one. Otherwise the person chooses from the scheme's insurers. The person can always change it. The case record has no insurer field (`CasesApi/Models/CaseRecord.cs:69-117`). |
| Question set for words | Read the Published question set as a source in Context. Rule words use question text, such as "Buildings sum insured". Cases run on the published set. |
| Where the rules view opens | A "Rules" control on the scheme source row, and the "Update rules" starting point. The "Update rules" card is the only active starting point. When the person clicks it, Assist opens the find-scheme panel and asks for a scheme name or id. When the person picks a scheme, Assist opens the scheme as usual, then shows the rules view of that scheme. The open-scheme proposal stays in the conversation, and the person can select it. If the person closes the panel or the search fails, the workspace stays empty and Assist reads no rules. "Open or find" in the subject bar does not change. |
| Check 4, names | Check 4 also checks the question names that rules use, against the Published set's name index. |
| Manual check on known cases | Keep success criterion 7. Nic may drop it at the phase 2 checkpoint. |
| The model | Phase 3. A model turns a typed request into view actions. Code does every comparison and every list. The model reads only, and writes nothing. The writes stay in slices 7 and 8. |

Assumptions that Nic did not correct on 2026-11-26:

| Topic | Decision |
|---|---|
| Writes | None. The slice adds no write route and no Confirm. It works on dev, labs, beta, and live. |
| Where code runs | The browser makes every SchemeServe call. Code in the browser orders, words, checks, compares, and evaluates the rules. The Worker checks access, and in phase 3 calls the model. |
| Storage | Rules, case data, and test answers stay in memory. Nothing new goes to browser storage. |
| Not supported | A condition type, operator, or formula form that Assist does not support shows "not evaluated". It never shows a guess. |

## Requests in words

Phase 3. GLM 5.3 maps a typed request to one `ViewRequest`. Code validates it, then runs it. The model never produces a rule, a count, or a value. Every list and count on the screen comes from code.

`ViewRequest` is one of these kinds:

| Kind | Fields | Code does |
|---|---|---|
| `search` | `text` | Sets the search box. |
| `filter` | any of `text`, `insurer`, `recordType`, `status`, `show` (on, off, both), `groupBy` | Sets the search box and the controls together. |
| `open-rule` | `ruleId` | Opens the rule in place. |
| `compare-insurers` | `left`, `right` (insurer ids of the scheme) | Lists the rules of one insurer with no match under the other, by status, record type, conditions, and actions. |
| `compare-schemes` | `otherSchemeId` | Reads the other scheme's rules, then lists the rules of each scheme with no match in the other. |
| `insurer-change` | `from`, `to` (insurer ids, `to` only for `add`), `mode`: `run-off` or `add` | Lists the rules under `from` that the change would touch, and for `add`, the rules that `to` lacks. Each line has its reason. Read-only. |
| `test` | `caseId`, the case id that the SchemeServe case screen shows, optional `status`, `insurer`, `includeOff`, `includeRuleId` | Fills the test inputs and runs the test. |
| `open-warnings` | optional `checkId` (one of the six check ids in [The six checks](#the-six-checks)) | Opens the Warnings tab. When `checkId` is present, the view scrolls to that check and expands it. |
| `not-understood` | `reason` | Shows the reason. Sets nothing. |

- Nic decided on 2026-11-26 to add `open-warnings`, so that a request for the warnings has one meaning. Before this kind, no kind opened the Warnings tab. The expected answer of such a request was a search or a filter, and neither one finds what a check finds.
- `checkId` is optional. A request such as "show me the warnings" names no check. A request about one pattern, such as one rule under two record types, names the check that finds it. The parser refuses a `checkId` that is not one of the six check ids.
- The Worker gets the request text and a curated context: the scheme id, the insurer ids and names, the record types and statuses in use, and the question form names. No rule body, case, or answer goes to the Worker.
- An id in a `ViewRequest` that is not in the context makes the request `not-understood`.
- The match of two rules is code: same status, same record type, the same conditions by type, operator, test value, and parameters, and the same actions. Insurer and rule id are left out of the match.
- A new evaluation set, E5, measures this task before the UI calls the model. See [Model Analysis](model-analysis.md).
- The reply in the conversation comes from a fixed template for each kind, filled by code. Example: "I searched the rules for `MP_BuildingSI`. 9 rules match."
- `not-understood` is the one exception to the fixed-template rule. The reply shows the model's reason inside a fixed template that marks the reason as the model's text. `parseViewRequest` refuses a reason of more than 300 characters.

## Facts from Core

`RA` is `SchemeServe.RulesApi`. `CA` is `SchemeServe.CasesApi`.

Rules:

| Need | Route or fact | Source |
|---|---|---|
| All rules of a scheme | `GET /rules?Schemes={id}`. A bare array, no paging. Each rule holds its conditions, actions, and parameters. One call reads a scheme. | `RA/Controllers/RulesController.cs:28-44`, `RA/DAL/RulesData.cs:84-92`, `:217-248` |
| Order | `ORDER BY [Priority]` only. Ties have no defined order. | `RA/DAL/RulesDb.cs:187` |
| Filters | Do not use them. The status filter replaces the record type filter. The condition and action filters also cut child rows. | `RulesDb.cs:146-151`, `:203-207`, `:241-245` |
| Deleted rules | The list leaves out deleted rules. | `RulesDb.cs:154-158` |
| Deleted children | The list does not filter deleted conditions, actions, or parameters. | `RulesDb.cs:209-228`, `:247-266`, `:280-288` |
| One rule | `GET /rules/{id}` has no access attribute. An Administrator probably gets 403. Assist does not call it. | `CrudRequirementHandler.cs:281-307`, inferred |
| Access | Administrators have R on `/rules`. One rule that fails the access check gives 403 for the whole list. | `Administrators.json:1243-1258`, `RulesController.cs:33-41` |

Rule shape (camelCase): `ruleId`, `schemeId`, `insurerId` (0 is any insurer), `enabled`, `priority`, `caseRecordType`, `caseRecordStatus`, `conditions` (left out when empty), `actions` (left out when empty) (`RA/Models/Rule.cs:21-27`, `:66-76`).
A condition has `conditionId`, `conditionTypeId`, `conditionTypeName`, `operator`, `testValue`, `parameters` (`RA/Models/RuleCondition.cs:32-43`, `:71-79`). An action has `actionId`, `actionTypeId`, `actionTypeName`, `parameters` (`RA/Models/RuleAction.cs:13-22`, `:47-55`). A parameter is `{ name, value, parameterValueId }` (`RA/Models/ParameterValue.cs:16-20`).
Core stores no AND or OR between conditions, and no order of conditions, actions, or parameters.
The 13 operators are an enum (`RuleCondition.cs:15-30`).

Cases:

| Need | Route | Source |
|---|---|---|
| Case records of a case | `GET /cases/caserecords/?Cases={caseId}`, paged, 100 a page, sorted by `EndorsementId`. Each item is a `CaseRecord` with `caseRecordId` and `caseId`. `totalItemCount` counts the whole list. | `CA/DAL/CaseRecordsDb.cs:202-363`, `:339`, `CA/BLL/CaseRecordsTranslationService.cs:37-39` |
| Case record | `GET /cases/caserecords/{id}`: `schemeId`, `status`, `type`, `inceptionDate`, `expiryDate`, `agentId`, `caseRecordRiskGroups`, `tags`, and others. No insurer. | `CA/Models/CaseRecord.cs:14-32`, `:69-117` |
| Answers | `GET /cases/caserecords/{id}/answers`: `questionId`, `questionName`, `value`, `questionType`. Multi-page and table answers come one row for each cell, named `<Parent>_<Child>_Row#<n>`. No cover, result, or rate. | `CA/Controllers/CaseRecordsController.cs:54-74`, `CA/Models/Answer.cs:8-44` |
| Case endorsements | `GET /cases/caserecords/{id}/endorsements`, paged, 100 a page. Items have `identifier`. For `.HasEndorsement`. | `CaseRecordsController.cs:76-95`, `CA/Models/Endorsement.cs:8-50` |
| Cover, result, rate, insurer | `GET /cases/caserecords/{id}/matrix`: risk groups with `insurerId`, and questions with `value`, `rate`, `result`. | `CaseRecordsController.cs:97-131`, `CA/Models/MatrixRiskGroup.cs:10-51`, `MatrixQuestions.cs:13-84` |
| Access | Administrators have R on these routes. | `Administrators.json:571-602` |

Sources for the checks:

| Need | Route | Source |
|---|---|---|
| Endorsement library | `GET /endorsements?Schemes={id}`, paged. Items have `identifier`, `title`, `insurerId`, `type`. | `EndorsementsApi/Controllers/EndorsementsController.cs:30-35`, `Models/EndorsementLibs.cs:39-58` |
| Document templates | `GET /documenttemplates?Schemes={id}`, paged. Items have `name`, `insurerId`, `limitedToType`, `limitedToStatus`. | `DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:47-49`, `DocumentTemplateListItem.cs:25-43` |
| Insurers of the scheme | `insurers` on the scheme record. | `SchemesApi/Models/Schemes/Scheme.cs:104` |
| Insurer name | `GET /insurers/{id}` gives `name`. | `InsurersApi/Controllers/InsurersController.cs:61-65`, `Models/Insurer.cs:39` |
| Lookups | Lookups belong to an account, not a scheme. `GET /datalookups?search=`. | `DataLookupsApi/Controllers/DataLookupsController.cs:57-58` |

The rule engine is in the legacy library, which has no source in Core (`QuoteApi/SchemeServe.QuoteApi.csproj:26`). `QuoteApi/BLL/RuleEvaluationService.cs` evaluates question-set validators and triggers, not scheme rules.
No route runs rules as a test, and no route says which rules fired.

## Facts from the dev database

From queries A to D on scheme 71616, in [Core Contract Questions](../../core-contract-questions.md#queries-for-nic-to-run):

- 1,003 rules. 237 switched off. 114 under any insurer, the rest under six insurers.
- Record types: `All`, `First Premium`, `Adjustment`, `Renewal`. Statuses: `Quotation`, `Pending`, `On Cover`, `Cancelled`, `Lapsed`, `NTU`, `Draft`.
- 2,070 conditions. `Get Multipage Child (by name)` 42%, `Formula` 38%, `Get Answer` 12%. The supported types cover more than 98%.
- Parameter names for each type are in query D1. A type stores empty rows for parameters it does not use.
- 1 deleted condition sits under a live rule.
- 904 rules have 1 to 3 conditions and 1 action. The most is 6 conditions or 9 actions.

## Assist's reading of the rules

The platform cannot test rules. So the rule test is Assist's own reading.
Each rule of reading below has a source or is marked as an assumption. The Debug view lists them.

**Readings with a source:**

| Topic | Reading | Source |
|---|---|---|
| Scope groups | 1 any insurer, `All`. 2 any insurer, named type. 3 named insurer, `All`. 4 named insurer, named type. | Grounding corpus, `rules-and-referrals.md` "Rule ordering" |
| Inside a group | By priority, from low to high. | `RulesDb.cs:187` |
| Rules that apply to a test | Same scheme, `caseRecordStatus` equal to the test status, `caseRecordType` `All` or equal to the case type, `insurerId` 0 or equal to the test insurer, `enabled`. Plus the rules that the person includes. | The four selectors |
| Any insurer | `insurerId` 0. | Query A |
| Checkbox values | The value `checked` is lower case and case-sensitive. | Grounding corpus, `rules-and-referrals.md` |
| Overlapping scopes | The scopes of two rules overlap when some case can get both rules. Any insurer overlaps every insurer, and `All` overlaps every record type. A null record type overlaps only `All` and null (`NULL_RECORD_TYPE`). `two-document-rules` uses it. The `OVERLAPPING_SCOPES` reading records it. | "Rules that apply to a test", above |

**Assumptions:**

| Topic | Reading | Why |
|---|---|---|
| Ties | Two rules with the same priority run by rule id. The view and the trace show no tie mark. The `TIES` reading records the assumption. | An underwriter observed on 2026-11-26 that rules run in the order that the admin "Editing Rules" screen shows. No Core source confirms the order by rule id. |
| Conditions | A rule fires when every condition is true. | Core stores no AND or OR. One corpus screenshot shows AND. |
| Formula condition | The formula in `FormulaOne` gives a value. The condition compares that value with `testValue` through the operator. | Query D1 shows the parameter shape. |
| Get Answer | Compares the answer that `QuestionName` names with `testValue`. When `TestValueHidden` has another text than the test value, the condition is not evaluated. | Query D1. No source gives the purpose of `TestValueHidden`. Since slice 19, the same text has no effect. |
| Get Multipage Child (by name) | `QuestionName` is the parent, `ColumnName` the child. | The experiment's dev reads. |
| Get Table Column, Get Multipage | `QuestionName` is the table, `ColumnIndex` the column, in question-set order. The first column is 0. | The experiment's dev reads. |
| Referred cases | An email action without "(Even if Referred)" may not send when the case is referred. The result says "may not send". | The action names. |
| Switched-off rules in the checks | The rule checks read switched-on rules only. A switched-off rule gets no warning. It does not count as a match for another rule, such as an earlier remove. The `RULE_CHECKS_READ_ON_RULES` reading records the assumption. | The six checks do not say it for `same-rule-two-types` and `include-without-remove`. `include-without-remove` compares run order, and a switched-off rule has no run position. `two-document-rules` and `insurer-few-rules` name switched-on rules. |
| Document actions | Each of the four document action types names its document in `DocumentName`. The action type name gives the recipient kind: `Generate Document` is document only, and `Generate document and send to agent`, `to client`, and `to client and agent` name the recipient. The `DOCUMENT_NAME_PARAMETER` reading records the assumption. | Query D1 shows `DocumentName` on `Generate Document` only. Scheme 71616 uses none of the other three types. Query B gives the four type names. |

**Two readings, one outcome.** Some open questions have two possible readings. For each one, the evaluator works out both. When both give the same outcome, it shows that outcome. When they differ, the condition is not evaluated, and the reason names the open question. It never chooses one reading.

| Open question | Readings |
|---|---|
| Case of text (question 23) | Exact case, and case ignored. |
| Rows of a multi-row answer | Since slice 18, a condition is true when one or more rows match, from the package of the rule engine ([Rule Engine](../../rule-engine.md)). Two conditions on one table need one row that matches both. The rule is not evaluated when only different rows match and the table has no key column. A table with no rows makes the condition false, so the rule does not fire. Nic decided this on 2026-11-26. Core writes `<Parent>_RowCount` only when the request holds answers of the table (`QuoteApi/BLL/CaseRecordCreationService.cs:1247`). So a table with no count answer and no other answer of its own has 0 rows. A table with answers and no count answer is not evaluated when Assist did not read its columns. The `MULTI_ROW_READINGS` and `ROW_COUNT_MISSING` readings record it. |
| A missing answer | Not two readings. Nic decided this rule on 2026-11-26. A condition on an answer that the case does not hold, or on an answer with no value, compares it as an empty text. This includes a cell of a multi-row question that the case holds with no value. Since slice 18, a cell that the case does not hold is left out. Until 2026-12-31, an ordered operator between it and a test value that reads as a number was not evaluated. Nic then decided that Assist does as the rule engine does: an empty answer is less than each number and each date. The `CONDITION_EMPTY_ANSWER` reading records it. |
| A number or a text (question 41) | Not two readings. Nic decided this rule on 2026-11-26. When both sides parse as numbers, compare as numbers only. When one side is not a number, compare as text. The operators `<`, `>`, `<=`, and `>=` between a value that reads as a number and a text that is not empty and does not read as a number give "not evaluated". An empty text follows the next row. |
| An empty test value | Not two readings. Nic decided this rule on 2026-11-26. An empty test value compares as text with a number or a text. The rule covers the test value only. The row "A missing answer" covers an empty case value in a condition. A formula comparison with `""` on either side compares as text. Each value is `>=` the empty text. Each value that is not empty is `>` it. No value is `<` it. Only an empty value is `<=` it. `=` and `<>` compare as text. So a number compares as text too: `"500" > ""` is true. The case readings cannot differ. The alternative is that the platform reads an empty text as 0. Assist does not use it. On scheme 71616, 95 of 191 conditions with `<`, `>`, `<=`, or `>=` and all 16 Table Row Count conditions have an empty test value. The `EMPTY_TEST_VALUE` reading records it. |
| A formula result of true or false (question 23) | Not two readings. Nic decided this rule on 2026-11-26. A test value of true or false in any case reads as true or false. Assist does not compare the result text, `True` or `False`, with the test value with exact case. The `FORMULA_BOOLEAN_TEST_VALUE` reading records it. |
| The base of `ColumnIndex` | Not two readings. Nic decided this rule on 2026-11-26. The first column is 0. 47 of 76 `ColumnIndex` conditions on scheme 71616 use index 0. The `COLUMN_INDEX` reading records it. |

## The six checks

Each check is a warn check. Each has a source. Each gives "not run" with a reason when a source that it needs was not read.

| Id | Finds | Source | Needs |
|---|---|---|---|
| `same-rule-two-types` | Two rules with the same scheme, insurer, status, conditions, and actions, under two named record types. | Underwriter convention: one rule under `All`, with a formula on the record type. Session of 2026-11-23. | Rules |
| `include-without-remove` | An `Include Endorsement` of an identifier, with no `Remove Endorsement` of the same identifier earlier in run order at the same status, in the same or a wider scope. | Underwriter convention, bespoke schemes. Session of 2026-11-23. | Rules |
| `missing-manual-twin` | An automatic endorsement identifier, such as `084A`, with no manual twin, such as `084M`, in the library. It runs only when the library holds at least one twin pair. | Underwriter convention, bespoke schemes. Session of 2026-11-23. | Rules, endorsement library |
| `missing-reference` | A rule that names an endorsement identifier, a document name, an insurer id, or a question name that is not on the scheme. | Platform fact. The rule test cannot evaluate a missing name. | Rules, library, templates, scheme insurers, Published set |
| `two-document-rules` | Two switched-on rules at one status, in overlapping scopes, that generate the same document for the same kind of recipient. Assist does not compare their conditions, so the finding says "can both fire". | Underwriter need. Session of 2026-11-23. | Rules |
| `insurer-few-rules` | A named insurer on the scheme whose count of switched-on rules is below a quarter of the median of the other named insurers. | Underwriter need, the panel of insurers. | Rules, scheme insurers |

The check contract is new, `RuleCheck`, with its own input. It returns the slice 1 `CheckOutcome`, so the slice 1 `CheckList` shows the results.
Lookup names stay out of check 4 until the parameter that names a lookup is known. Check 4 says so in its "not run" part.

## The formula subset

The formula language is in the legacy library. Assist supports a subset from the grounding corpus and from the formulas of scheme 71616 on dev. The parser either reads a whole formula or refuses it. It never reads part of a formula.

The 71616 response, saved on 2026-11-26, has 797 formulas. The corpus subset alone reads 616 (77.3%). Nic added the last four forms in the table on 2026-11-26. With them, the subset reads 794 (99.6%). Nic added each `Record.*` field of the case record on 2026-11-26. With it, the subset reads 795 (99.7%). Counts of forms only: no formula text is copied here.

| Form | Example | Reading |
|---|---|---|
| Answer reference | `[MP_BuildingSI_Value]`, `[Name_DateValue]` | The answer from `/answers` |
| Matrix reference | `[MP_BuildingSI_Cover]`, `_Result`, `_Rate` | The value from `/matrix` |
| Row reference | `[Property_SumInsured_Row#0_Cover]` | The row cell |
| Record reference | `[Record.Type]`, `[Record.Status]`, `[Record.InceptionDate]`, `[Record.TotalPremium]`, and each other field of the case record | `Status` comes from the test inputs. Follow-up, slice 4, 2026-11-27: at the test status On Save Questions, `Status` comes from the case record (`ON_SAVE_QUESTIONS_TESTED`). Each other field comes from `GET /cases/caserecords/{id}` (`CA/Models/CaseRecord.cs:14-32`, `:69-117`). The `FORMULA_RECORD_FIELDS` reading records it. |
| Now | `[Now]` | The time of the test |
| Risk group insurer | `[RiskGroup_1721.Insurer.Name]`. 170 uses. | The name of the test insurer, from `GET /insurers/{id}`, when risk group `1721` is on the case. Rules under any insurer use it to pick an insurer by formula. |
| Row count | `[Claims_RowCount]` | Since slice 19. The answer `<Name>_RowCount`, the count of the rows that are not deleted. Reading `ROW_COUNT_REFERENCE`. |
| Bare question reference | `[MP_Trade]`. 29 uses. | The answer from `/answers`. The corpus says that a bare name usually fails or reads the wrong value, so this is an assumption in the readings. |
| Endorsement method | `[Record].HasEndorsement("084A")`. 21 uses. | True when the case has an endorsement with that identifier, from `GET /cases/caserecords/{id}/endorsements`. The test's own adds and removes change it. |
| Policy and agent | `[Policy.InceptionDate]`, `[Agent.AccountRef]`. 19 uses. | `Policy.InceptionDate` comes from the case record. `Agent.*` is asked with the question card. |
| Literals | `"Yes"`, `'Renewal'`, `500000`, `#2026-11-01#` | Text, number, date |
| Operators | `+ - * /`, `( )`, `=`, `<`, `>`, `<=`, `>=`, `<>`, `AND`, `OR` | Arithmetic, comparison, logic. `OR` has 945 uses on 71616. |
| Functions | `IF(c, a, b)`, `MIN`, `MAX`, `FLOOR` | As named |

A reference with a suffix that is not in the table, a `Policy.*` field other than `InceptionDate`, a function or method not in the table, and any text that does not parse, give "not evaluated". `.Days`, with 1 use, is not in the subset.
A known suffix in another case, such as `_result`, is refused, with 1 formula on 71616. No source says whether the platform ignores the case of a suffix. This question is open for Nic.
Each field of the case record that `GET /cases/caserecords/{id}` returns is in the subset, with exact case. Nic decided this rule on 2026-11-26. `rule-test/record-fields.ts` holds the fields, their JSON keys, and their kinds. A date field reads as a date, a number field as a number, and a text field as a text. A field that the case record does not hold, and a list field, give "not evaluated". The parser refuses a name that is not a field of the case record, so a wrong name never reads as a value. `AccountId` and `SharedToMasterAccountId` are `JsonIgnore`, so the parser refuses them (`CA/Models/CaseRecord.cs:115-116`). The one `Record.*` formula that the parser refused on 71616 now parses.
`<>`, `OR`, `<`, `>`, and `>=` occur in the 71616 formulas. `<=` does not occur, and the parser accepts it because the corpus operators include it.
The formula test value is `True` or `true` on 790 of 797 conditions. This supports the reading that the formula result is compared with `testValue`.
The rules view counts the formulas that parse: "Formula wording: 795 of 797 formulas read". This count is the measure of the subset.

## Tech stack

No change from slice 1. No new dependency. The formula parser is hand-written.

## Commands

No change. See CLAUDE.md Common Commands.

## Project structure

New files only. The slice 1 layout stays.

```
ss-assist-app/src/
  domain/rules/
    types.ts            # Rule, Condition, Action, Parameter, from Core's list shape
    parse.ts            # parseRules(json): rules and problems. Strict. Drops nothing silently.
    run-order.ts        # scopeGroup, rulesInRunOrder(rules, status), tie marks
    words.ts            # conditionWords, actionWords, ruleSummary: string or null
    search.ts           # the search index over ids, formulas, parameters
    compare.ts          # ruleKey, pairKey, pairRules(left, right): the same, the pairs, and the rules on one side only
    view-request.ts     # ViewRequest, parseViewRequest, checkViewRequest(request, context)
    insurer-change.ts   # the read-only list for a run-off or an added insurer
  domain/formula/
    lexer.ts            # tokens of the subset
    parse.ts            # parseFormula(text): an expression tree, or a refusal with the position
    evaluate.ts         # evaluate(tree, facts): a value, or "not evaluated" with the reason
  domain/rule-test/
    record-fields.ts    # the fields of the case record: the Record name, the JSON key, the kind, and the words
    facts.ts            # caseFacts(record, answers, matrix): the working answers and values
    operators.ts        # compare(operator, left, right): true, false, or not evaluated, with the two readings of case
    conditions.ts       # one evaluator for each supported condition type
    actions.ts          # the effect of each action on the working state and on the result
    run.ts              # runRuleTest(rules, facts, inputs): trace, combined result, coverage, questions
  domain/checks/rules/
    types.ts            # RuleCheck and RuleCheckInput
    *.ts                # the six checks, each with its test
    run-rule-checks.ts
  client/
    rules.ts            # getRules(api, schemeId)
    cases.ts            # getCaseRecord, getAnswers, getMatrix
    library.ts          # getEndorsementLibrary, getDocumentTemplates: every page, with a coverage check
  worker/routes/act.ts  # gains the rules-request task
  worker/prompts/rules-request.ts  # the fixed part of the prompt
  ../eval/e5/           # cases.json, score.ts: the rules-request evaluation set, in ss-assist-app/eval/
  ui/rules/
    RulesColumn.tsx     # the three tabs
    RulesView.tsx       # summary, group by, filters, search, groups
    RuleRow.tsx         # the row and the rule open in place
    WarningsTab.tsx     # the six checks in CheckList
    RuleTest.tsx        # inputs, question card, trace, combined result, coverage
    useRules.ts         # load the rules and the check sources
    useRuleTest.ts      # load the case and run the test
    useRulesRequest.ts  # send the request, validate the ViewRequest, run it
```

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

### domain/rules

- `parse.ts`: `parseRules(json): { rules: Rule[]; problems: Problem[] }`. A rule with a wrong field type is a problem that names the rule. The rule stays out of the view, and "Not read" counts it. No rule is dropped silently. A missing `conditions` or `actions` is an empty list (`Rule.cs:71-72`). Core's list gives no marker for a deleted child. The saved `GET /rules?Schemes=76344` response from dev, 2026-11-26, has no audit field on any condition, action, or parameter. So Assist cannot leave a deleted condition out. The readings say so, and the Debug view shows it.
- `run-order.ts`: `rulesInRunOrder(rules, status)` returns the rules of that status in the four scope groups, by priority, then by id. Each rule that shares its priority with another rule in its group has a tie mark.
- `words.ts`: plain words from code, for an underwriter. `conditionWords(condition, names)` and `actionWords(action, names)` return a string or null. `names` maps a form name to its question text, from the Published set. When the text is not found, the words use the form name in mono. Null means "no wording from code". The UI then shows the raw form only.
- `search.ts`: one lower-case text for each rule, from its id, its selectors, its raw conditions and actions, and its words.

- `compare.ts`: `ruleKey(rule)` is a stable text of the status, the record type, and the sorted conditions and actions with their non-empty parameters. It leaves out the insurer and the ids. `pairKey(rule)` keeps the status, the record type, the sorted condition types with their question, column, or formula, and the sorted action types, with no value. `pairRules(left, right)` gives the rules that are the same, the pairs that differ in a value, and the rules on each side only. Reading `RULE_PAIR` gives the match rules.
- `view-request.ts`: `parseViewRequest` reads the model's JSON strictly. `checkViewRequest` refuses an insurer id, scheme id, rule id, or status that is not in the context.
- `insurer-change.ts`: for `run-off`, the rules under `from`, by status. For `add`, the rules under `from` with no equal key under `to`. Each line has a reason in words.
- `request-context.ts`: `RulesRequestContext` holds the Worker context of a request in words. `readRulesRequestContext` reads it strictly and refuses any other field.
- `view-request-schema.ts`: `VIEW_REQUEST_SCHEMA` is the JSON schema of one `ViewRequest`. The prompt and the output methods of the adapter use it.

### domain/formula

- `parseFormula(text)` returns a tree or a refusal. A refusal names the position and the form that is not supported.
- `evaluate(tree, facts)` returns a value with a kind (number, text, date, boolean) or "not evaluated" with the reason. It reads facts only through the `Facts` interface, so a test fakes it.
- The parser and the evaluator have no knowledge of rules.

### domain/rule-test

- `facts.ts`: the working answers come from `/answers`. Cover, result, and rate come from `/matrix`. The status and now come from the test inputs. Each other `Record.*` field comes from the case record. A `Set Answer` changes the working answer and records the rule that set it.
- `operators.ts`: `compare(operator, left, right)` applies the two readings of case, and Nic's rule for a number or a text. `In_File` and `In_Sanctions_Data` give "not evaluated". `Regular_Expression` uses the JavaScript engine, and gives "not evaluated" for a pattern with a .NET-only construct.
- `conditions.ts`: one evaluator for each supported type. Each returns true, false, not evaluated with a reason, or a question for the person.
- `actions.ts`: `Set Answer` changes the working state. Every other action adds a line to the combined result. An action type with no line shows "would run" with its type name.
- `run.ts`: `runRuleTest(rules, facts, inputs)` walks the rules in run order. When a condition needs an answer to a question, the run stops and returns the questions. With the answers in `inputs`, it runs again from the start.

### domain/checks/rules

`RuleCheckInput` has `rules`, and each optional source: `library`, `templates`, `insurerIds`, `nameIndex`. A source that was not read is `null`. A check that needs it gives "not run" with a reason.

### client

- `getRules(api, schemeId)`: `GET /rules?Schemes={id}` with the collection option. It returns the raw JSON. `parseRules` checks it.
- `getCaseRecord`, `getAnswers`, `getMatrix`: GET only. `getCaseRecord` refuses an id that is not a whole number.
- `getEndorsementLibrary`, `getDocumentTemplates`: read every page. Each result says how many items it read and how many Core reported. A difference is a problem, never a silent cut.
- No change to `allowlist.ts`. Every call in this slice is a GET.

### worker

- `routes/act.ts`: a new task, `rules-request`. The body holds the request text and the curated context in [Requests in words](#requests-in-words). The Worker calls GLM 5.3 through the adapter. It parses the reply with `parseViewRequest`. It returns the request, the model id, and the duration. If the reply does not parse, it returns null and one blocking issue. The browser parses the request again and runs `checkViewRequest`.
- The Worker stores nothing from the body, and logs no field of the context.

### ui/rules

- The column follows the R artboards. Context lists the sources: the rules, the library, the templates, the insurers, the Published set, and in phase 2 the case. "Not read" lists what was not read, with the reason.
- Rows render in groups. A group shows its first rows and "N more rules in this group". A search or a filter shows every match.
- A search or a filter shows every match, with no "N more" control. This is different from artboard `R02`, which shows "3 more matching rules at this status". A person who searches must see every rule that matches, so no match is hidden behind a control.
- The Debug view adds the raw rule JSON fields, the API paths, the readings table, and the formula count.
- The case in the rule test is different from artboard `R06` in four ways:
  - The subject bar chip and the Context row say "Case N", with the case id. The record id of the latest case record shows beside it. They do not show a client name, because the case record holds only a client id. Nic reported a bug on 2026-11-26. The tab asked for a case record id and sent it to `GET /cases/caserecords/{id}`. People have the case id from the case screen, so the read gave 403. Core gives 403 when the record belongs to another site (`BaseApi/Controllers/CrudController.cs:48-58`, `Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47`). The tab now takes the case id and shows which record Assist used: "Case N, record M (the latest of K records)".
  - The Context row of the case shows counts and field names only. It does not list answer values, because a `Source` record never holds a value.
  - The Load stage of the loop strip counts the sources of the rules view. It does not count the case.
  - The combined result shows each `Set Answer` line separately. When a later rule sets the same answer, the earlier line says "Replaced by rule N." `R06` shows the two values on one merged line. Separate lines keep one rule for each line, so each line names the rule that caused it.

## The loop

The rules view is a Load with no Act and no Apply. The header says "no proposal open". The loop strip shows Load done, and Act and Apply with nothing to do.

1. **Load.** Read the rules, the endorsement library, the document templates, and the Published set. The scheme record is already read. Each source shows in Context with its time and size.
2. **Act.** Code orders the rules, puts them in words, and runs the six checks. The Code badge shows the duration.
3. **Apply.** Nothing.

The rule test:

1. **Load.** Read the case record, its answers, and its matrix. Check that the case is on the open scheme.
2. **Act.** Run the test. Show the questions, then the trace, the combined result, and the coverage.
3. **Apply.** Nothing. The test changes nothing on the case or the scheme.

A request in words:

1. **Load.** The rules and the view context are already read. For `compare-schemes`, read the other scheme's rules.
2. **Act.** The model gives a `ViewRequest`. Code checks it, then sets the controls or works out the comparison. The Model badge shows the model id and the duration. The Code badge shows the comparison.
3. **Apply.** Nothing.

## Code style

Same as slice 1. In addition:

- Each reading in [Assist's reading of the rules](#assists-reading-of-the-rules) is a named constant or function, with its source or the word "assumption" in a comment.
- Each condition evaluator and each check is one file with one test file.
- Words for the UI come from fixed templates, never from case values alone. A case value in a reason shows in the record style, as in the design.

```ts
// Assumption: a rule fires when every condition is true. Core stores no AND or OR (RuleCondition.cs:32-43).
export function ruleFires(outcomes: readonly ConditionOutcome[]): RuleOutcome {
  if (outcomes.length === 0) return { kind: "not evaluated", reason: NO_CONDITION_REASON };
  if (outcomes.some((o) => o.kind === "false")) return { kind: "did not fire" };
  const fields = outcomes.flatMap((o) => (o.kind === "question" ? o.fields : []));
  if (fields.length > 0) return { kind: "question", fields: [...new Set(fields)] };
  const open = outcomes.find((o) => o.kind === "not evaluated");
  return open ? { kind: "not evaluated", reason: open.reason } : { kind: "fired" };
}
```

A false condition decides the rule even when another condition is not evaluated or needs an answer. All conditions must be true ([Rule Engine](../../rule-engine.md)), so the rule cannot fire. With no false condition, a question comes before "not evaluated", because the answer of the person can decide the rule. A rule with no condition is not evaluated, because Assist did not read the stored procedure that chooses the rules. The `ALL_CONDITIONS` reading records these rules.

## Testing strategy

- vitest. Tests sit beside the code.
- Fixtures are synthetic. A fixture copies the shape of the saved dev responses, never their values. No fixture comes from `inputs/`.
- `domain/rules`: parse with each missing and wrong field. Run order with all four scope groups and a tie. Words for each supported type, and null for an unsupported one.
- `domain/formula`: one test for each form in the subset table, one for each refusal, and a test that a refused formula is never partly evaluated.
- `domain/rule-test`: each condition evaluator. Each operator with the two readings of case, including a case where they differ. Only the readings of case can differ. When both sides are numbers, the numbers decide. A `Set Answer` that makes a later rule fire. A question that stops the run, and the run again with the answer. A switched-off rule that the person includes.
- `domain/checks/rules`: each check with a passing, a failing, and a "not run" test.
- `client`: each read with a fake `fetch`: the path, the method, and the page walk with a count that differs.
- `ui`: the view with the fixture: grouping, filters, search, an open rule, the warnings, and a live session. The test: a question, a result, and a case on another scheme.
- `domain/rules/compare.ts`: equal rules under two insurers match. A difference in one parameter value, in the operator, or in the status is no match. Empty parameters do not change the key.
- `view-request.ts`: each kind parses. An extra field, a missing field, and an id that is not in the context are refused.
- `worker`: the `rules-request` task with the fake AI binding: a valid reply, a reply that does not parse, and a model error. A test proves that the body holds no rule body, case, or answer.
- E5: the cases are scored offline. Nic runs E5 with `wrangler dev --remote`.
- A test proves that no rule, case, or answer data goes to browser storage, and that no call other than GET is sent.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Cite the Core file and line, the corpus page, or the session for every reading and check.
- Say "Assist's reading of the rules, not a platform run" on every test result.
- Run `pnpm test` and `pnpm build` before each commit.

Ask first:

- Add a dependency, such as a formula library.
- Add a condition type, an operator, or a formula form that this spec does not list.
- Change a reading from "assumption" to a fact without a source.
- Add a route, or any call other than GET.
- Add a `ViewRequest` kind, or a field to the curated context.

Never:

- Write to SchemeServe in this slice.
- Show a guess as an outcome. A guess is "not evaluated" with a reason.
- Evaluate part of a formula.
- Let the model produce a rule, a count, a list, or a before or after value. The model only chooses a `ViewRequest`.
- Send a rule body, a case, or an answer to the Worker.
- Store rules, a case, answers, or test answers in browser storage or in the Worker.
- Use the rules list filters (`RulesDb.cs:146-151`, `:203-207`).
- Call SchemeServe from an agent session. Nic saves each response in `inputs/`.

## Success criteria

1. `pnpm test` and `pnpm build` pass.
2. On localhost, signed in to dev, Nic opens scheme 71616. The view shows 1,003 rules, 237 switched off, in the four scope groups for each status. The counts match query A.
3. A search for a question name finds every rule that names it, in conditions and in actions.
4. Each of the six checks shows passed, failed with findings, or not run with a reason.
5. The formula count reads at least 95% of the formulas of scheme 71616.
6. On live, the view works, and the client sends no call other than GET.
7. Nic runs the test on three dev cases whose platform outcome he knows. For each case, every referral, decline, and endorsement that the platform gave shows in the trace as fired or not evaluated. A rule that Assist says fired, but the platform did not fire, is recorded with its reason in the plan's checkpoint.
8. A test proves that a case on another scheme is refused, and that no case data reaches browser storage.
9. James or Ben uses the view and the test on dev, and their notes go into the plan's checkpoint.
10. E5 has a GLM 5.3 run recorded in `docs/model-results.md`. Nic accepts its result before the UI calls the model.
11. On dev, Nic compares two insurers of scheme 71616, and a run-off of one insurer. Each list comes from code, and each line names its rule and its reason.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A reading is wrong, for example the conditions combine in another way. | High | Each reading is named in the Debug view. Success criterion 7 tests the readings on real cases. A wrong reading changes in one place. |
| The formula subset reads too few formulas. | Medium | The count in the view measures it. Phase 2 starts from the formulas of scheme 71616. |
| The rules list is large, such as 1,000 rules in one response. | Low | One call. Rows render in groups. Measure the time on dev. |
| A deleted condition shows as live. | Low | Core's list gives no marker. Query D found 1 of 2,070 conditions on scheme 71616. The readings say so. |
| The list gives 403 because one rule fails the access check. | Medium | Show the 403 with Core's reason. Do not read rules one at a time. |
| The model picks the wrong view action. | Medium | Code checks every id against the context. Each control stays visible and editable after the action. E5 measures the rate before the UI calls the model. |
| A request asks for a write, such as "add the run-off rules". | Medium | The kind list has no write. The reply says that the write comes in a later slice, and shows the read-only list. |

## Open questions

Nic or the underwriters answer these. None blocks phase 1 from its start.

1. Answered on 2026-11-26. Nic saved `GET /rules?Schemes=71616` and `GET /rules?Schemes=76344` from dev. Neither has a deleted marker. The 71616 list holds 2,071 conditions, and query D counts 2,070 live ones, so the list returns the deleted condition. The formula subset now comes from the 71616 formulas.
2. Save the responses of `/cases/caserecords/{id}`, `/answers`, `/matrix`, and `/endorsements` for one dev case on scheme 71616 in `inputs/`. They confirm that the case `type` and `status` labels match the rule labels, such as `First Premium` and `On Cover`. Phase 2 needs them before the facts task.
3. Does an Administrator get 403 on `GET /rules/{id}`? Not needed by this slice. Record the answer when one call shows it.
4. The threshold of `insurer-few-rules`: a quarter of the median. Nic or the underwriters may choose another.
5. E5 needs real requests. Can James and Ben write ten each, in their own words, for the view, the test, a comparison, and a run-off? Phase 3 needs them before the E5 task.
