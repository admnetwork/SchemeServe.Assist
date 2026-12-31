// Assist's reading of the rules. The platform cannot test rules, so the rules view and the rule test
// use these readings. Each reading has a source, or its basis is "assumption".
// The Debug view lists READINGS. See "Assist's reading of the rules" in docs/specs/done/slice-3-rules-view.md.

export type Reading = {
  id: string;
  topic: string;
  reading: string;
  // "source" when a Core file, a corpus page, a saved response, or the package of the rule engine supports the reading.
  // "assumption" when no source confirms it.
  basis: "source" | "assumption";
  source: string;
};

// Source: Core's list does not filter deleted conditions, actions, or parameters
// (RA/DAL/RulesDb.cs:209-228, :247-266, :280-288). The list item has no audit field (RA/Models/RuleCondition.cs:71-79).
export const NO_DELETED_MARKER: Reading = {
  id: "no-deleted-marker",
  topic: "Deleted conditions",
  reading:
    "Core's list gives no marker for a deleted condition. Assist cannot leave a deleted condition, action, or parameter out of a rule.",
  basis: "source",
  source:
    "RA/DAL/RulesDb.cs:209-228, :247-266, :280-288 do not filter deleted children. RA/Models/RuleCondition.cs:71-79 has no audit field. The saved GET /rules?Schemes=76344 response from dev, 2026-11-26, has no audit field on any condition, action, or parameter.",
};

// Source: the grounding corpus and the slice 3 spec. See run-order.ts scopeGroup.
export const SCOPE_GROUPS: Reading = {
  id: "scope-groups",
  topic: "Scope groups",
  reading:
    "Rules at one status run in four scope groups: 1 any insurer and All, 2 any insurer and a named record type, 3 a named insurer and All, 4 a named insurer and a named record type.",
  basis: "source",
  source:
    'The four groups: grounding corpus, product/domain/studio/rules-and-referrals.md, "Rule ordering". The split by status: docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules".',
};

// Source: Core's list sorts by priority only. See run-order.ts rulesInRunOrder.
export const PRIORITY_IN_GROUP: Reading = {
  id: "priority-in-group",
  topic: "Inside a group",
  reading: "Inside a scope group, rules run by priority, from low to high.",
  basis: "source",
  source: "RA/DAL/RulesDb.cs:187 orders the list by [Priority].",
};

// Source: query A. See run-order.ts isAnyInsurer.
export const ANY_INSURER: Reading = {
  id: "any-insurer",
  topic: "Any insurer",
  reading: "A rule with insurerId 0 applies to any insurer. Each other insurerId is a named insurer.",
  basis: "source",
  source:
    "Query A on dev, scheme 71616, 2026-11-25: insurerId 0 holds 114 rules, the other rules sit under six insurer ids. docs/core-contract-questions.md, Query A.",
};

// Source: query A. See run-order.ts isAnyRecordType.
export const ANY_RECORD_TYPE: Reading = {
  id: "any-record-type",
  topic: "Any record type",
  reading:
    "A rule with caseRecordType All applies to any record type. Each other value is a named record type.",
  basis: "source",
  source:
    "Query A on dev, scheme 71616, 2026-11-25: the record type holds All, First Premium, Adjustment, and Renewal. All is the any type filing. docs/core-contract-questions.md, Query A.",
};

// Assumption. See run-order.ts isAnyRecordType and rulesInRunOrder.
export const EXACT_CASE_SELECTORS: Reading = {
  id: "exact-case-selectors",
  topic: "Case of the selectors",
  reading:
    "Assist compares the record type and the status of a rule with their exact case. For example, all is not All, and quotation is not Quotation.",
  basis: "assumption",
  source:
    "Query A shows the stored values, not how the platform compares them. A SQL collation is usually case-insensitive. Question 23 in docs/core-contract-questions.md, on case, is open.",
};

// Assumption. See run-order.ts isAnyRecordType.
export const NULL_RECORD_TYPE: Reading = {
  id: "null-record-type",
  topic: "No record type",
  reading:
    "A rule with a null caseRecordType is not under All. Assist puts it in a named record type group, and counts null as one record type.",
  basis: "assumption",
  source:
    "Core allows null for the string (RA/Models/Rule.cs:37). Query A on dev shows no null value. No source says how the platform runs such a rule.",
};

// Assumption. See run-order.ts rulesInRunOrder.
export const NULL_STATUS: Reading = {
  id: "null-status",
  topic: "No status",
  reading:
    "A rule with a null caseRecordStatus matches no status, so it is in no status group. The rules view must count such rules, so that no rule is hidden without a count.",
  basis: "assumption",
  source:
    "Core allows null for the string (RA/Models/Rule.cs:38). Query A on dev shows no null value. No source says how the platform runs such a rule.",
};

// Source: Core's rule store. See status-groups.ts RULE_ONLY_STATUSES.
export const RULE_ONLY_STATUS_GROUPS: Reading = {
  id: "rule-only-status-groups",
  topic: "Referral and On Save Questions in the view",
  reading:
    "The admin status list of a rule also has Referral and On Save Questions. A rule at either status is in its own status group, with its own run order, after the case statuses. The status filter offers each status that a rule uses.",
  basis: "source",
  source:
    "Core keeps the status of a rule as text with no list of values: RulesApi/Models/Rule.cs:38, RulesApi/BLL/RuleTranslationService.cs:36 and :54. RulesApi/DAL/RulesDb.cs:150 filters by the same text. The names come from the status list of a rule in ../SchemeServe.QA at commit 949cdaf, api/tests/playwright/data/dataBuilder/rulesapi/rulesAPI_data.ts:8-21.",
};

// Assumption from Nic's statement. See rule-test-choices.ts statusOptions, view-request.ts checkViewRequest, and
// rule-test/facts.ts record.
export const ON_SAVE_QUESTIONS_TESTED: Reading = {
  id: "on-save-questions-tested",
  topic: "On Save Questions in the rule test",
  reading:
    "The rule test offers On Save Questions as the status to test, with this reason: The platform runs these rules when a status change is written. A test at On Save Questions runs only the rules filed under that status. [Record.Status] reads the status of the case record, because On Save Questions is not a status that a case record can have. No source says which status [Record.Status] reads when the platform runs these rules. The platform probably reads the status that the change writes, but the rule test has no target status, so it reads the current status. A request in words can ask for a test at On Save Questions. The match ignores case and the spaces at the ends.",
  basis: "assumption",
  source:
    "Nic stated on 2026-11-27: the platform runs the rule set on certain actions, and a status change is one. The rules run when the status change is written, for example a change to User Saved. The rules filed under On Save Questions run when the status change is written. The case record statuses of Core do not have the name On Save Questions: CasesApi/Models/CaseRecordsSearch.cs:20-43 for a read, and QuoteApi/BLL/CaseRecordCreationService.cs:2458-2471 for :setstatus. Core's source has no On Save Questions status. The rules run in admSchemeServeDBLib, which is not in Core's source. For example, QuoteApi/BLL/CaseRecordCreationService.cs:343 calls SetCancelledAndRunRules in it.",
};

// Assumption from Nic's statement. See rule-test/consequences.ts consequencesOf and rule-test/facts.ts record.
export const ON_SAVE_QUESTIONS_ON_STATUS_CHANGE: Reading = {
  id: "on-save-questions-on-status-change",
  topic: "On Save Questions in the consequences block",
  reading:
    'The consequences block of a status change runs two groups: the rules at the target status, and the rules filed under On Save Questions. It runs one test for each stored form of On Save Questions. The match ignores case and the spaces at the ends. The stored forms of On Save Questions run in text order. The order of the platform across the stored forms is not known. In the On Save Questions group, [Record.Status] reads the target status, because the platform runs these rules when the change to the target is written. The rule test has no target, so there it reads the status of the case record (reading on-save-questions-tested). Each group starts from the case read. The block does not carry the answers or endorsements that one group sets into the other group. Each line names its group: "at <target>" or "on save questions". The rules filed under Referral never run in the block.',
  basis: "assumption",
  source:
    "Nic decided on 2026-11-27 that the block runs the target status rules and the On Save Questions rules, and marks the group of each line. Nic stated on 2026-11-27 that the platform runs the rule set when a status change is written, and that the rules filed under On Save Questions run when the status change is written. No source says which status [Record.Status] reads in these rules, or in which order the platform runs the two groups. The rules run in admSchemeServeDBLib, which is not in Core's source.",
};

// Assumption from Nic's statement. See rule-test-choices.ts statusOptions and view-request.ts checkViewRequest.
export const REFERRAL_NOT_TESTED: Reading = {
  id: "referral-not-tested",
  topic: "Referral in the rule test",
  reading:
    "The rule test does not offer Referral as the status to test, and refuses a test request in words at it. Referral is a status that the rules apply. A change to it does not run the rules. The match ignores case and the spaces at the ends.",
  basis: "assumption",
  source:
    "Nic stated on 2026-11-27 that Referral (Referred) is a status that the rules apply, and that a change to it does not run the rules. The case record statuses of Core do not have the name Referral: CasesApi/Models/CaseRecordsSearch.cs:20-43 for a read, and QuoteApi/BLL/CaseRecordCreationService.cs:2458-2471 for :setstatus. Core has Referral as a status at which a document was made: DocumentsApi/Models/Document.cs:15-28 declares it, and Document.GeneratedAtStatus at :114 uses it. Libs/SchemeServe.Core.Router/OpenApi/DocumentsApi.json:1296-1335 lists it. The rules run in admSchemeServeDBLib, which is not in Core's source.",
};

// Assumption. See run-order.ts rulesInRunOrder. The view and the trace show no tie mark.
export const TIES: Reading = {
  id: "ties",
  topic: "Ties",
  reading:
    "Assist orders two rules in one scope group with the same priority by rule id, from low to high. The view and the trace show no tie mark. A tie counts only the rules that run. A switched-off rule does not run.",
  basis: "assumption",
  source:
    "An underwriter observed on 2026-11-26 that rules run in the order that the admin \"Editing Rules\" screen shows. No Core source confirms the order by rule id. Core's list sorts by priority only (RA/DAL/RulesDb.cs:187).",
};

// Source: the rule engine, docs/rule-engine.md. See rule-test/run.ts decideRule and ruleFires.
export const ALL_CONDITIONS: Reading = {
  id: "all-conditions",
  topic: "Conditions",
  reading:
    "A rule fires when every condition is true. A false condition decides the rule: the rule does not fire, also when another condition is not evaluated or needs an answer. With no false condition, a condition that needs an answer makes the rule a question, because the answer can decide it. Otherwise a condition that is not evaluated makes the rule not evaluated. Two or more conditions on rows of tables work together (reading MULTI_ROW_READINGS), so such a rule can stay off when each condition alone is true. A rule with no condition is not evaluated. The rule engine runs such a rule when it gets one, but Assist did not read the database procedure that chooses the rules.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-26: RuleConditions.Evaluate stops at the first false condition. No test on dev confirms it. docs/rule-engine.md. Core stores no AND or OR between conditions, and no order of conditions (RA/Models/RuleCondition.cs:32-43). One corpus screenshot shows AND.",
};

// Assumption. See checks/rules/types.ts rulesThatRun.
export const RULE_CHECKS_READ_ON_RULES: Reading = {
  id: "rule-checks-read-on-rules",
  topic: "Switched-off rules in the checks",
  reading:
    "The rule checks read switched-on rules only. A switched-off rule gets no warning, and it does not count as a match for another rule, such as an earlier remove.",
  basis: "assumption",
  source:
    'The spec does not say it for same-rule-two-types and include-without-remove. include-without-remove compares run order, and a switched-off rule has no run position (reading TIES). The spec names switched-on rules for two-document-rules and insurer-few-rules. docs/specs/done/slice-3-rules-view.md, "The six checks".',
};

// Source: the reading of the rules that apply to a test. See run-order.ts scopesOverlap.
export const OVERLAPPING_SCOPES: Reading = {
  id: "overlapping-scopes",
  topic: "Overlapping scopes",
  reading:
    "The scopes of two rules overlap when some case can get both rules: insurer 0 or the same insurer on one side, and All or the same record type on one side. Any insurer overlaps every insurer, and All overlaps every record type. A null record type overlaps only All and null (reading NULL_RECORD_TYPE).",
  basis: "source",
  source:
    'A rule applies to a case when its insurerId is 0 or the test insurer, and its caseRecordType is All or the case type. docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules", the four selectors.',
};

// Assumption. See rules/document-actions.ts, read by checks/rules/two-document-rules.ts and missing-reference.ts.
export const DOCUMENT_NAME_PARAMETER: Reading = {
  id: "document-name-parameter",
  topic: "Document actions",
  reading:
    "Each of the four document action types names its document in the DocumentName parameter. The action type name gives the recipient kind: document only, to agent, to client, or to client and agent.",
  basis: "assumption",
  source:
    "Query D1 on dev, scheme 71616, shows DocumentName on Generate Document only. The scheme uses no Generate document and send to agent, to client, or to client and agent action. Query B gives the four type names. docs/core-contract-questions.md, queries B and D1.",
};

// Assumption. See rules/exclusive-conditions.ts, read by checks/rules/two-document-rules.ts.
export const EXCLUSIVE_EQUAL_TESTS: Reading = {
  id: "exclusive-equal-tests",
  topic: "Rules that cannot both fire",
  reading:
    'Two rules cannot both fire when each has an Equal_To test of the same answer with a different fixed value. This depends on reading ALL_CONDITIONS: a rule fires only when every condition is true. A test is a Get Answer condition with only QuestionName, or a Formula condition with Equal_To and the test value true whose formula is one "=" between [Name_Value] and a text or a number. The question names compare with exact case. Two values differ only when no reading makes them equal: an empty value, a date, a month name, a text that Date.parse accepts, case after NFC, or the spaces at the ends keep the doubt. Two numbers differ when their values differ. The list of GET /rules does not mark a deleted condition, so a pair passes only when Assist reads both rules with GET /rules/{id} and their live conditions also differ. Until the reads complete, or when a read fails, the pair keeps the warning. The answer must also stay the same during the run, because a rule can clear an answer and set it again. So a pair passes only when no rule of the scheme, at any status or scope, switched on or off, in the list or read by id, has an action that can change the answer. An action can change it when its type is not one that Assist rules out, when it has no type name, or when a parameter value holds the question name in any case. A parameter value that names the parent of a row cell question also counts: the question name starts with the value and "_". Set Answer changes only the answer that QuestionName names. Set Rate, Set Excess, and the email types count as actions that can change any answer, because no D1 row shows their parameters. They can return to the list of safe types after Nic runs D1 on a scheme that uses them. When a rule of the scheme does not parse, its actions are not known, so no pair passes and Assist reads no rule by id. Answers that change outside rule actions, such as calculated or default questions, are out of scope. Assist reads each rule by id with at most 4 reads at one time. Any other condition keeps the doubt, and the check keeps its warning.',
  basis: "assumption",
  source:
    "Reading ALL_CONDITIONS. Reading CONDITION_OPERATORS for Equal_To. Query D1 gives QuestionName for Get Answer and FormulaOne for Formula (docs/core-contract-questions.md). Core has no source for the rule engine. The list does not filter deleted conditions (RA/DAL/RulesDb.cs:209-230, RA/DAL/RulesData.cs:229-236, reading NO_DELETED_MARKER). GET /rules/{id} gives deletedById and deletedDate on each condition (RA/Models/RuleCondition.cs:80-109). Nic decided the confirmation by id and the rule about actions that change the answer on 2026-12-04. Core has no list of action types (RA/Models/MethodWrapper.cs:12-17, RA/DAL/RulesData.cs:40-44): the type names come from query B and the parameters from query D1, so the list in rules/answer-changers.ts is an assumption. docs/specs/doing/slice-2a-feedback-from-user.md, Phase C.",
};

// Source: the slice 3 spec. See compare.ts ruleKey.
export const RULE_MATCH: Reading = {
  id: "rule-match",
  topic: "Equal rules",
  reading:
    "Two rules are equal when they have the same status, the same record type, the same conditions by type, operator, test value, and parameters, and the same actions by type and parameters. Insurer and the ids are not part of the match. The order of conditions, actions, and parameters is not part of the match, and an empty parameter is left out. The switch and the priority are not part of the match.",
  basis: "source",
  source:
    'docs/specs/done/slice-3-rules-view.md, "Requests in words" and the compare.ts entry in "Module structure". Core stores no order of conditions or actions (RA/Models/RuleCondition.cs:32-43). A type stores empty rows for the parameters that it does not use (query D1).',
};

// Assumption. See compare.ts pairKey and pairRules.
export const RULE_PAIR: Reading = {
  id: "rule-pair",
  topic: "Rules that differ in a value",
  reading:
    "Two rules with no equal rule are a pair that differs in a value when they have the same status, the same record type, the same condition types on the same questions, columns, and formulas, and the same action types. The operator, the test value, and the other parameters are values. A rule takes the free candidate with the most conditions in common, then the first in run order. A rule with two or more conditions needs at least one condition in common. Each rule is in at most one pair. The left rules choose in run order, one at a time, so the pairs can change when the two sides change places.",
  basis: "assumption",
  source:
    "docs/specs/done/slice-3-rules-view-plan.md, Task 22. No source says which two rules of two insurers are the same rule with another value.",
};

// Assumption. See compare.ts switchedOnRulesOf and pairRules, and insurer-change.ts.
export const COMPARE_READS_ON_RULES: Reading = {
  id: "compare-reads-on-rules",
  topic: "Switched-off rules in a comparison",
  reading:
    "A comparison of two insurers and an insurer change read switched-on rules only. A switched-off rule is not listed, and it does not count as a match for another rule. Rules under any insurer belong to neither side.",
  basis: "assumption",
  source:
    "The spec does not say it. It follows the reading RULE_CHECKS_READ_ON_RULES: a switched-off rule does not run. An insurer id names one insurer, so a rule under any insurer (insurerId 0) is under no named insurer (reading ANY_INSURER).",
};

// Assumption. See insurer-change.ts.
export const INSURER_RUN_OFF: Reading = {
  id: "insurer-run-off",
  topic: "Run-off of an insurer",
  reading:
    "A run-off of an insurer touches each switched-on rule under that insurer. Assist lists each such rule by status. Assist does not say what the change to each rule is.",
  basis: "assumption",
  source:
    'docs/specs/done/slice-3-rules-view.md, user story 17 and the insurer-change.ts entry in "Module structure". No source says which rules a run-off changes, or how.',
};

// Assumption. See insurer-change.ts.
export const INSURER_ADD: Reading = {
  id: "insurer-add",
  topic: "Add an insurer",
  reading:
    "A new insurer needs each switched-on rule of the old insurer that has no equal switched-on rule under the new insurer or under any insurer (reading RULE_MATCH). A rule under any insurer (insurerId 0) already applies to the new insurer (reading ANY_INSURER). Assist lists each such rule by status.",
  basis: "assumption",
  source:
    'docs/specs/done/slice-3-rules-view.md, user story 17 and the insurer-change.ts entry in "Module structure". No source says that a new insurer needs every rule of the old insurer.',
};

// Assumption. See the Formula template in rules/words.ts.
export const FORMULA_RESULT: Reading = {
  id: "formula-result",
  topic: "Formula condition",
  reading:
    "The formula in FormulaOne gives a value. The condition compares that value with the test value through the operator.",
  basis: "assumption",
  source:
    'Query D1 on dev, scheme 71616, shows FormulaOne as the only parameter of a Formula condition. The test value is True or true on 790 of 797 formula conditions of the scheme. docs/specs/done/slice-3-rules-view.md, "The formula subset".',
};

// Assumption. See formula/parse.ts readReference and rules/formula-words.ts.
export const BARE_QUESTION_REFERENCE: Reading = {
  id: "bare-question-reference",
  topic: "Bare question reference",
  reading:
    "A formula reference with no suffix of the subset, such as [SynthTrade], gives the answer to that question. A bare name that is not a question of the Published set gives no words.",
  basis: "assumption",
  source:
    'The grounding corpus says that a bare name usually fails or reads the wrong value. The spec counts 29 bare references on scheme 71616 on dev. The parser reads 28 in the 794 formulas that it reads, after it refuses a known suffix in another case. docs/specs/done/slice-3-rules-view.md, "The formula subset".',
};

// Assumption: no source says which matrix questions apply to which insurer. See forInsurer in src/domain/rule-test/facts.ts.
export const MATRIX_OTHER_INSURER: Reading = {
  id: "matrix-other-insurer",
  topic: "Matrix values and the test insurer",
  reading:
    "The rule test leaves out a matrix question under a named insurer other than the test insurer. A question under insurer 0 applies to every insurer. With no test insurer, every question applies.",
  basis: "assumption",
  source:
    "CA/Models/MatrixQuestions.cs:95-96 gives each matrix question an insurerId, and leaves it out when it is 0. No Core file or saved response says how the platform picks a value for one insurer.",
};

// Assumption, decided by Nic. See formula/evaluate.ts compareValues and rule-test/facts.ts hasEndorsement.
export const FORMULA_TWO_READINGS: Reading = {
  id: "formula-two-readings",
  topic: "Numbers, text, and case in a comparison",
  reading:
    "When both sides of a comparison read as numbers (reading FORMULA_TEXT_AS_NUMBER), they compare as numbers only. The formula language is open question 41. When one side is not a number, the sides compare as text. When the test value is an empty text, or a formula compares with the empty text \"\", the sides compare as text (reading EMPTY_TEST_VALUE). The operators <, >, <=, and >= between a value that reads as a number and a text that is not empty and does not read as a number are not evaluated. A text comparison works out two readings: exact case, and case ignored. When the two readings differ, the comparison is not evaluated, and the reason names open question 23. Assist never chooses one reading of case.",
  basis: "assumption",
  source:
    'Nic decided the rule for numbers and text on 2026-11-26. The rule for case: docs/specs/done/slice-3-rules-view.md, "Two readings, one outcome". Questions 23 and 41 in docs/core-contract-questions.md are open.',
};

// Assumption, decided by Nic. See formula/evaluate.ts compareValues.
export const EMPTY_TEST_VALUE: Reading = {
  id: "empty-test-value",
  topic: "An empty test value",
  reading:
    'An empty test value compares as text with a number or a text. The rule covers the test value only. Reading CONDITION_EMPTY_ANSWER covers an empty answer in a condition. A formula comparison with the empty text "" on either side compares as text. Each text that is not empty is after the empty text. So each value is >= the empty text, and each value that is not empty is > it. No value is < the empty text, and only an empty value is <= it. = and <> compare as text. The case readings cannot differ. The alternative reading is that the platform reads an empty text as 0. Assist does not use that reading.',
  basis: "assumption",
  source:
    'Nic decided the rule for an empty test value on 2026-11-26: the platform compares it as text. On scheme 71616, 95 of 191 conditions with <, >, <=, or >= and all 16 Table Row Count conditions have an empty test value. docs/specs/done/slice-3-rules-view.md, "Two readings, one outcome".',
};

// Assumption. For a formula only. See formula/evaluate.ts textNumber and asText. A condition uses reading CONDITION_NUMBERS.
export const FORMULA_TEXT_AS_NUMBER: Reading = {
  id: "formula-text-as-number",
  topic: "A text as a number",
  reading:
    "A text is a number when, with no space at the start or end, it is digits with an optional minus sign and an optional decimal part. A text with a thousands separator, such as 1,000, is not a number. Arithmetic, MIN, MAX, and FLOOR read such a text as a number. For the text reading of a comparison, a number becomes its shortest decimal text, such as 500 or 0.5.",
  basis: "assumption",
  source:
    "The legacy library holds the formula language, and Core has no source for it (question 41 in docs/core-contract-questions.md). Answers from /answers are texts.",
};

// Assumption. See formula/evaluate.ts compare.
export const FORMULA_TEXT_ORDER: Reading = {
  id: "formula-text-order",
  topic: "Order of text",
  reading:
    "The operators <, >, <=, and >= order two texts by their character codes, from the first character. The case-ignored reading orders the lower-case texts in the same way. In a condition, the order is not evaluated when one of the first characters that differ is not a letter from a to z, a digit, or a space. .NET can put such a character at another place, or read over it.",
  basis: "assumption",
  source: "No source says how the platform orders text. A .NET culture order can differ from a character code order.",
};

// Assumption. See formula/evaluate.ts parseDate, dateLiteral, and the now reference.
export const FORMULA_DATES: Reading = {
  id: "formula-dates",
  topic: "Dates in a formula",
  reading:
    "A date text is in the form year-month-day, with an optional time and an optional zone. A text with no zone is UTC. A date literal, such as #2026-11-01#, is midnight UTC. A _DateValue answer and a date field of the case record, such as Record.InceptionDate, are read as dates. Any other date text is not evaluated. Two dates compare by time. A date does not compare with a number or a text, and arithmetic on a date is not evaluated. [Now] is the time of the test, from the test inputs.",
  basis: "assumption",
  source:
    "Core returns record dates in the form year-month-day with a time and no zone (rule-test/case.ts). No source gives the time zone of the platform or the form of a _DateValue answer. Near midnight in British Summer Time, a comparison with [Now] can differ by one hour.",
};

// Assumption. See formula/evaluate.ts arithmetic.
export const FORMULA_ARITHMETIC: Reading = {
  id: "formula-arithmetic",
  topic: "Arithmetic in a formula",
  reading:
    "+, -, *, /, MIN, MAX, and FLOOR use binary floating-point numbers. A division by zero, or a result that is not a finite number, is not evaluated. Arithmetic on a text that is not a number, a date, or true or false is not evaluated. Assist does not join two texts with +, but a platform engine may join them. This is open with question 41.",
  basis: "assumption",
  source:
    "No source says whether the platform uses decimal or binary numbers, what it does on a division by zero, or whether + joins two texts. Question 41 in docs/core-contract-questions.md is open.",
};

// Assumption. See formula/evaluate.ts logic and call.
export const FORMULA_LOGIC: Reading = {
  id: "formula-logic",
  topic: "AND, OR, and IF",
  reading:
    "A false side decides AND, and a true side decides OR, also when the other side is not evaluated. A side that is not true or false stops AND and OR. IF evaluates its test, then only the value that the test chooses.",
  basis: "assumption",
  source:
    "No source says whether the platform evaluates both sides of AND and OR, or both values of IF. If the platform evaluates both and one fails, the outcome can differ.",
};

// Assumption. See formula/evaluate.ts answerValue.
export const FORMULA_EMPTY_ANSWER: Reading = {
  id: "formula-empty-answer",
  topic: "An answer with no value",
  reading: "A formula reference to an answer with no value is not evaluated. Assist does not read it as an empty text or as 0.",
  basis: "assumption",
  source: "Core can return an answer with a null value (CA/Models/Answer.cs:8-44). No source says how the platform reads it in a formula.",
};

// Assumption. See formula/evaluate.ts reference, the row case.
export const FORMULA_ROW_COLUMN: Reading = {
  id: "formula-row-column",
  topic: "Row cells in a formula",
  reading:
    "In [Name_Row#N_Column], a column of Cover, Result, or Rate reads the matrix value of the cell. A column of Value reads the answer <Name>_Row#N as a text, and DateValue reads it as a date. Any other column is not evaluated.",
  basis: "assumption",
  source:
    'The spec gives [Property_SumInsured_Row#0_Cover] as the only example (docs/specs/done/slice-3-rules-view.md, "The formula subset"). No source says what a column such as [Parent_Row#0_Child] holds.',
};

// Source for the fields, assumption for the empty fields. See rule-test/record-fields.ts and formula/evaluate.ts
// reference, the record case. Nic decided on 2026-11-26 to add each field of the case record to the subset.
export const FORMULA_RECORD_FIELDS: Reading = {
  id: "formula-record-fields",
  topic: "Record fields in a formula",
  reading:
    "[Record.<Field>] reads a field of the case record, with exact case. [Record.Status] is the status of the test, from the test inputs, except at On Save Questions, where it is the status of the case record (reading on-save-questions-tested). In the consequences block, a rule filed under On Save Questions reads the target status (reading on-save-questions-on-status-change). A date field reads as a date, a number field as a number, a text field as a text, and Referred as true or false. A list field, CaseRecordRiskGroups or Tags, is not evaluated. A field that the case record does not hold is not evaluated. A name that is not a field of the case record is refused, so a wrong name never reads as a value.",
  basis: "assumption",
  source:
    "The fields and their types: SchemeServe.CasesApi/Models/CaseRecord.cs:14-32, :69-117. AccountId and SharedToMasterAccountId are JsonIgnore (:115-116). Core leaves RenewalDueDate and the ModifiedLast and Deleted fields out when they hold the default value (:82-113). Assist does not read a left-out field as 0 or as a default date. No source says how the platform names a Record field, or whether it ignores the case of a field name.",
};

// Assumption. See formula/evaluate.ts reference, the policy case.
export const FORMULA_POLICY_DATE: Reading = {
  id: "formula-policy-date",
  topic: "Policy inception date",
  reading:
    "[Policy.InceptionDate] reads the record inception date. On an adjustment or a renewal, the record inception date can differ from the policy inception date. This is open for Nic.",
  basis: "assumption",
  source:
    'The spec says that Policy.InceptionDate comes from the case record (docs/specs/done/slice-3-rules-view.md, "The formula subset"). The case record has one inception date, and no source says that it is the inception date of the policy.',
};

// Assumption. See rule-test/operators.ts compare.
export const CONDITION_OPERATORS: Reading = {
  id: "condition-operators",
  topic: "Operators of a condition",
  reading:
    "The value of the condition is on the left and the test value is on the right. Equal_To is =, Not_Equal_To is <>, Greater_Than is >, Greater_Than_Or_EqualTo is >=, Less_Than is <, and Less_Than_Or_Equal_To is <=. They use the rule of reading FORMULA_TWO_READINGS, with the numbers of reading CONDITION_NUMBERS. Contains is true when the value holds the test value, and Not_Contains is its opposite. Contains and Not_Contains read a number as its decimal text, and use the two readings of case. A test value with no value reads as an empty text. An operator that is not one of the 13 is not evaluated. Open question 23 also asks in which direction a validator fires. That half is open too: no source confirms that the condition value is on the left.",
  basis: "assumption",
  source:
    "RA/Models/RuleCondition.cs:15-30 gives the names of the 13 operators only. The rule engine is in the legacy library, and Core has no source for it. Question 23 in docs/core-contract-questions.md, on case, is open.",
};

// Assumption. See rule-test/operators.ts regularExpression and NET_ONLY_CONSTRUCTS.
export const REGULAR_EXPRESSION_ENGINE: Reading = {
  id: "regular-expression-engine",
  topic: "Regular_Expression",
  reading:
    "The test value is a pattern. The condition is true when the pattern matches the value at any position, as .NET Regex.IsMatch does. Assist uses the JavaScript engine, with the two readings of case. A pattern with a construct that .NET and JavaScript read differently is not evaluated: inline options, atomic groups, named groups in quotes, balancing groups, conditionals, comments, class subtraction, Unicode categories, the anchors \\A, \\Z, \\z, and \\G, lookbehind, the escapes \\a and \\e, an escape of a letter that .NET does not know, a quantifier after a quantifier, a ] at the start of a class, and a group number with named groups. A shorthand such as \\d or \\w on a value outside ASCII, $ on a value that ends with a line end, and . on a value with a carriage return are also not evaluated. A nested quantifier, such as (a+)+, and a repeated group with an alternation, such as (a|b)*, are not evaluated. Such a pattern can take a very long time to match, and JavaScript cannot stop a match in the browser. A pattern that does not compile is not evaluated.",
  basis: "assumption",
  source:
    "No source says whether the platform uses Regex.IsMatch, or which RegexOptions it sets. The construct list comes from the .NET and JavaScript regular expression references. Lookbehind is in both engines, but Assist does not prove that both read it the same.",
};

// Assumption. See rule-test/operators.ts operatorReason.
export const FILE_AND_LIST_OPERATORS: Reading = {
  id: "file-and-list-operators",
  topic: "In_File, Not_In_File, In_Sanctions_Data, and Contained_In_List",
  reading:
    "In_File, Not_In_File, and In_Sanctions_Data need data that Assist cannot read, so they are not evaluated. Contained_In_List is not evaluated, because no source gives the form of the list in the test value.",
  basis: "assumption",
  source:
    'Query C on dev, scheme 71616, 2026-11-25, shows In_File and In_Sanctions_Data in use. docs/specs/done/slice-3-rules-view.md, "The rule test" and "operators.ts". No source gives the list separator of Contained_In_List.',
};

// Assumption. See rule-test/conditions.ts.
export const ALWAYS_RUN: Reading = {
  id: "always-run",
  topic: "Always Run",
  reading: "An Always Run condition is true. Its operator and its test value have no effect.",
  basis: "assumption",
  source: "The type name. Query D1 on dev, scheme 71616, shows only empty parameters on Always Run.",
};

// Assumption, from the spec. See rule-test/conditions.ts.
export const GET_ANSWER: Reading = {
  id: "get-answer",
  topic: "Get Answer",
  reading:
    "Get Answer compares the answer that QuestionName names with the test value. When TestValueHidden has the same text as the test value, it has no effect. When it has another text, the condition is not evaluated. The same applies to each other condition type.",
  basis: "assumption",
  source:
    'Query D1 on dev, scheme 71616: QuestionName on 257 uses, TestValueHidden on 16. No source gives the purpose of TestValueHidden. In one saved bundle of a real scheme, read on 2026-12-31, the two texts are the same in 62 of 62 uses: 55 on Get Answer and 7 on Get Multipage Child (by name). docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules".',
};

// Source: the package of the rule engine. See rule-test/conditions.ts answerText and compareAnswer.
export const CONDITION_EMPTY_ANSWER: Reading = {
  id: "condition-empty-answer",
  topic: "A condition on an answer with no value",
  reading:
    "A Get Answer condition on an answer that the case does not hold, or on an answer with no value, compares the answer as an empty text. A cell of a multi-row question that the case holds with no value also compares as an empty text. A cell that the case does not hold is left out (reading MULTI_ROW_READINGS). An empty answer is no number and no date, so the rule engine compares it as text. It is then less than each number and each date, also a number below 0. So <, <=, and <> are true, and >, >=, and = are false. With an empty test value, reading EMPTY_TEST_VALUE applies. An answer of spaces only is not an empty answer. An ordered operator between it and another value is not evaluated, because no test confirms how the engine orders the spaces. The rule does not cover a reference in a formula. Reading FORMULA_EMPTY_ANSWER covers it.",
  basis: "source",
  source:
    "Nic decided this rule on 2026-12-31: Assist does as the rule engine does. This replaces the part of his decision of 2026-11-26 that did not evaluate an ordered operator between an empty answer and a number. Core can return an answer with a null value (CA/Models/Answer.cs:8-44). The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-26: RuleCondition.EvaluateRawValue compares two values as numbers, then as dates, then as text. RuleCondition.EvaluateString reads no value as an empty text. Endorsement.GetTableChildValues leaves out a cell with no stored answer. No test on dev confirms it. docs/rule-engine.md.",
};

// Source: the package of the rule engine. See rule-test/operators.ts isFormulaText.
export const CONDITION_TEST_VALUE: Reading = {
  id: "condition-test-value",
  topic: "A test value that is a formula",
  reading:
    "For =, <>, <, <=, >, and >=, a test value is a formula when it has a reference in [ ] with two or more characters. The rule engine works it out before it compares. Assist does not work it out, so the condition is not evaluated. The one exception is an empty answer with the limit of an age or a period: the limit is always a date, and the empty answer is less than it. A test value with no such reference is a plain text, also 50*2. The rule engine changes that text before it compares: a single quote becomes a double quote, a backslash with a single quote becomes a single quote, a long dash becomes a hyphen, the bold tags go, and five HTML codes become their characters. So the test value O'Brien does not match the answer O'Brien, and the trace says why. The other operators read the test value as it is. For each operator that compares texts, a long dash in the answer is a hyphen also.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-31: RuleCondition.Evaluate, RuleCondition.EvaluateString, the constructor of AdmScript, and AdmScript.GetResultFromFormula, which gives the text back when it finds no reference. docs/rule-engine.md.",
};

// Source: the package of the rule engine. See rule-test/test-value.ts engineNumber.
export const CONDITION_NUMBERS: Reading = {
  id: "condition-numbers",
  topic: "A number in a condition",
  reading:
    "For =, <>, <, <=, >, and >=, a condition reads more forms of a number than a formula does. A comma after the first digit has no effect, so 1,000 is 1000 and 10,20 is 1020. An exponent, a sign after the number, and brackets for a number below 0 are also permitted. A currency sign and a percent sign give a text. Two numbers compare as numbers, before Assist looks for dates. For Contains, Not_Contains, and Regular_Expression, two numbers become texts with two decimals, so 1000 does not contain 100. For Regular_Expression, the condition is not evaluated when the decimal sign of the server changes the result. When both values are numbers, and one has more than 15 digits or is very large, the condition is not evaluated: the rule engine can round the test value.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-31: RuleCondition.EvaluateDecimal makes the two decimals. RuleCondition.EvaluateRawValue uses decimal.TryParse with NumberStyles.Any and the invariant culture, and AdmScript.GetResultFromFormula reads the test value as a double first. The forms: a run of decimal.TryParse on 2026-12-31. No test on dev confirms it. docs/rule-engine.md.",
};

// Source: the package of the rule engine. See rule-test/dates.ts.
export const CONDITION_DATES: Reading = {
  id: "condition-dates",
  topic: "Two dates in a condition",
  reading:
    "When the answer and the test value are dates with the year first, <, <=, >, >=, =, and <> compare them by day and time. A date with no time is the start of the day. For another form, such as 05/01/2026 or 5 Jan 2026, the settings of the server decide, so the condition is not evaluated. Two bands of numbers, such as 1-5 and 6-10, can read as dates too: they are different, and they have no order. When a date has an offset, the condition is not evaluated if the zone of the server can change the result. A date and a text that is no date compare as text. Two texts that are the same are equal.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-31: RuleCondition.EvaluateRawValue and RuleCondition.EvaluateDateTime. The forms that .NET reads as dates: a run of DateTime.TryParse with three cultures on 2026-12-31. No test on dev confirms it. docs/rule-engine.md.",
};

// Assumption. See rule-test/conditions.ts parametersOf.
export const CONDITION_PARAMETERS: Reading = {
  id: "condition-parameters",
  topic: "Parameters of a condition",
  reading:
    "A condition reads only the parameters that have a value. A parameter with a value that its type does not use makes the condition not evaluated. Two different values of one parameter also make it not evaluated.",
  basis: "assumption",
  source:
    "Query D1 on dev, scheme 71616: a type stores empty rows for the parameters that it does not use. No source says what the platform does with a value in such a row.",
};

// Assumption. See rule-test/conditions.ts.
export const ROW_COLUMN_BY_NAME: Reading = {
  id: "row-column-by-name",
  topic: "Get Multipage Child (by name), Get Table Column (by name)",
  reading:
    "QuestionName is the parent and ColumnName is the child. The value of row n is the answer <QuestionName>_<ColumnName>_Row#n.",
  basis: "assumption",
  source:
    'The experiment\'s dev reads, for Get Multipage Child (by name). Get Table Column (by name) has the same parameters in query D1. The cell names: QuoteApi/BLL/MultiRowIterator.cs:112. docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules".',
};

// Source: the rule engine, docs/rule-engine.md. See rule-test/conditions.ts byColumnIndex.
export const COLUMN_INDEX: Reading = {
  id: "column-index",
  topic: "Get Table Column, Get Multipage",
  reading:
    "QuestionName is the table, and ColumnIndex is the column in question-set order. The first column is 0. An index with no column is not evaluated. The condition reads the rows from 0 and stops at the first row with no stored answer or a null value. It does not stop at an empty text. It does not read the rows after the row where it stops.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-26: Endorsement.GetTableColumn. No test on dev confirms it. docs/rule-engine.md. Nic decided on 2026-11-26 that the first column is 0. Evidence: 47 of 76 ColumnIndex conditions on scheme 71616 on dev use index 0. The order: the experiment's dev reads.",
};

// Source: the rule engine, docs/rule-engine.md. See rule-test/rows.ts combineRows.
export const MULTI_ROW_READINGS: Reading = {
  id: "multi-row-readings",
  topic: "Rows of a multi-row answer",
  reading:
    "A condition on a column of a multi-row question is true when one or more rows match, for each operator. A negative operator is true when one row is different. A row with no stored answer is left out. A question with no rows to read makes the condition false. Two conditions on one table with a key column need one row that matches both. With no key column, the rule engine accepts different rows, but Assist has not confirmed it. So the rule is not evaluated when only different rows match. The same applies when Assist did not read if the table has a key column. With a key column, the rule engine compares the rows of the conditions by position. So a rule is not evaluated when its conditions read different rows, or different tables, and the position can change the outcome. The rule engine also reads deleted rows, and the case read does not give their answers. So a condition is not evaluated when a deleted row can change its outcome.",
  basis: "source",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-26: RuleCondition.EvaluateMultiItem and AddToMultiRowList, Endorsement.GetTableChildValues and GetTableColumn. No test on dev confirms it. docs/rule-engine.md. Nic decided on 2026-11-26 that a table with no rows makes the condition false. The key column: QSA/Models/QuestionSets/TableColumn.cs:21-22. The case read leaves out deleted answers (CA/DAL/CaseRecordsDb.cs:412).",
};

// Assumption. See rule-test/facts.ts tableCount and rule-test/conditions.ts walkRows.
export const ROW_COUNT_MISSING: Reading = {
  id: "row-count-missing",
  topic: "Table Row Count",
  reading:
    "Table Row Count reads the answer <QuestionName>_RowCount, the count of rows that are not deleted. A multi-row condition by ColumnName reads the same count. When the case has no such answer and no other answer whose name starts with <QuestionName>_, with case ignored, the table has 0 rows. When the case has such an answer and no count answer, Assist walks the rows from 0 to 99, as the rule engine does. It stops at the first row with no value in any column. This needs the columns of the Published question set. When Assist did not read them, the condition is not evaluated. When an earlier rule set or may set such an answer, the condition is not evaluated, and the trace names the rule.",
  basis: "assumption",
  source:
    "The package admSchemeServeDBLib 4.0.0-ci-2026-08-07.1, read as a decompiled copy on 2026-12-26: TableRowCount and TableIterator. No test on dev confirms it. docs/rule-engine.md. Core stores the count when it writes the case (QuoteApi/BLL/CaseRecordCreationService.cs:1236-1239). It writes the count only when the request holds answers of the table (:1247, :1498-1520). With no count answer, the quote API also walks rows 0 to 99 when it writes the case (QuoteApi/BLL/MultiRowIterator.cs:89-90). Core has no source for the rule engine (question 36 in docs/core-contract-questions.md).",
};

// See formula/parse.ts readReference and formula/evaluate.ts.
export const ROW_COUNT_REFERENCE: Reading = {
  id: "row-count-reference",
  topic: "The count of rows in a formula",
  reading:
    "A formula reference with the suffix _RowCount, such as [SynthTable_RowCount], gives the answer <Name>_RowCount. It is the count of the rows that are not deleted. When the case has no such answer, the formula is not evaluated.",
  basis: "source",
  source:
    "Core counts the rows that are not deleted and stores the count as the answer <Name>_RowCount (QuoteApi/BLL/CaseRecordCreationService.cs:1259-1275, :1521-1550, read on 2026-12-31). The grounding corpus uses the suffix in a formula to check if a table has rows (docs/schemeserve-rules/02-SchemeServe-Build-Configuration-Standards-v23.md:458, :468).",
};

// Assumption. See synthetic/case.ts.
export const COLUMN_TOTAL_REFERENCE: Reading = {
  id: "column-total-reference",
  topic: "The total of a column in a formula",
  reading:
    "A formula reference such as [SynthTable_SynthSum_Total] gives the total of a numeric column over the rows that are not deleted. An empty cell counts as 0. When a cell of a made-up case is not a plain number, the total is not evaluated. A made-up case gets this total. A real case gives it only when its answers hold it.",
  basis: "assumption",
  source:
    "Core adds the cells of each numeric column and stores the total as the cover of <Table>_<Column>_Total (QuoteApi/BLL/CaseRecordCreationService.cs:1475-1521, :1985-2031, :2128-2135, read on 2026-12-31). The assumption is that a reference with no suffix reads that amount (reading BARE_QUESTION_REFERENCE).",
};

// Assumption. See rule-test/conditions.ts, Formula.
export const FORMULA_BOOLEAN_TEST_VALUE: Reading = {
  id: "formula-boolean-test-value",
  topic: "A true or false formula result",
  reading:
    "When a formula gives true or false, a test value of true or false in any case reads as true or false. Each other test value with such a result is not evaluated. The other reading compares the text of the result, True or False, with the test value with exact case. Under that reading, a test value of true does not match. Assist does not use that reading. Case is open question 23.",
  basis: "assumption",
  source:
    'Nic decided on 2026-11-26. The test value is True or true on 790 of 797 formula conditions of scheme 71616 on dev. docs/specs/done/slice-3-rules-view.md, "The formula subset". .NET bool.Parse ignores case, but no source says that the platform uses it.',
};

// Source: the spec. See rule-test/run.ts scopeOf and runRuleTest.
export const RULES_THAT_APPLY: Reading = {
  id: "rules-that-apply",
  topic: "Rules that apply to a test",
  reading:
    "A rule applies to a test when its caseRecordStatus is the test status, its caseRecordType is All or the case type, its insurerId is 0 or the test insurer, and it is switched on (enabled). A switched-off rule that the person includes also applies, and runs at its own run position.",
  basis: "source",
  source:
    'docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules", "Rules that apply to a test", and user story 10. The four selectors: RA/Models/Rule.cs:21-27, :37-38.',
};

// Assumption. See rule-test/run.ts scopeOf.
export const TEST_WITHOUT_RECORD_TYPE: Reading = {
  id: "test-without-record-type",
  topic: "A case with no record type",
  reading:
    "When the case record has no record type, a rule under a named record type is not evaluated, unless a false condition decides it. A rule under All applies.",
  basis: "assumption",
  source:
    "Core allows null for the record type of a case (CA/Models/CaseRecord.cs:14-32). No source says which rules the platform runs on such a case.",
};

// Source: the spec. See rule-test/run.ts runRuleTest and NO_INSURER_REASON.
export const TEST_NEEDS_INSURER: Reading = {
  id: "test-needs-insurer",
  topic: "The insurer of a test",
  reading:
    "When the test has no insurer, and a switched-on or included rule at the test status is under a named insurer, Assist does not run the test. It asks the person to choose the insurer. When every such rule is under any insurer, the test runs.",
  basis: "source",
  source:
    'docs/specs/done/slice-3-rules-view.md, "Decisions for this slice", "Insurer for the test": when the case does not give exactly one insurer, the person chooses from the scheme\'s insurers.',
};

// Assumption. See rule-test/actions.ts matrixEffects and answerMatrix, and rule-test/facts.ts setMatrixUnknown.
export const MATRIX_AFTER_ACTIONS: Reading = {
  id: "matrix-after-actions",
  topic: "Matrix values after an action",
  reading:
    "Assist does not work out a new rating during the test. After a Set Cover, Set Fee, or Set Rate, the cover, result, and rate of each question in QuestionName and QuestionName1 are unknown for the later rules, with the cells of a multi-row question. After a Set Answer of a question, the matrix values of that question and every result value are unknown, because a changed answer can change the totals. After a Set Cover, Set Fee, Set Rate, Set Excess, or commission action, every result value is unknown. After a commission action, every rate and cover whose name holds the RiskGroup id as one part between underscores is unknown, such as CommissionFromInsurer_<id>_Rate. With no RiskGroup, every rate and cover is unknown. A rule that is not evaluated has the same effect. A later condition that reads such a value is not evaluated, and its reason names the rule. A mark on a question also marks each matrix name whose text before the first underscore is that question, as Core keys a multi-row question. So Assist can mark more values than the action changes. This errs toward unknown.",
  basis: "assumption",
  source:
    "The matrix values come from the last rating of the case (GET /cases/caserecords/{id}/matrix, CA/Models/MatrixQuestions.cs:13-84). Core keys a multi-row question by the text before the first underscore (CA/Models/Matrix.cs:79). No source says whether the platform rates again between rules, or what a later rule reads after such an action. No source gives the form of a commission matrix name. The two forms in the reading come from the code review of Task 14.",
};

// Assumption. See rule-test/actions.ts applyNotEvaluatedActions.
export const NOT_EVALUATED_ACTIONS: Reading = {
  id: "not-evaluated-actions",
  topic: "A rule that is not evaluated",
  reading:
    "A rule that is not evaluated applies no action, and its actions are not in the combined result. Each answer that its Set Answer may change, and each endorsement that it may include or remove, becomes unknown for the later rules. A later condition that reads such a fact is not evaluated, and its reason names the rule. A change to the value that the fact already has does not make the fact unknown. A Refer of such a rule makes an email action \"may not send\".",
  basis: "assumption",
  source:
    'The spec does not say how later rules see the actions of a rule that is not evaluated. Assist never shows a guess as an outcome (docs/specs/done/slice-3-rules-view.md, "Boundaries"), so a fact that such a rule may change is not known.',
};

// Assumption. See rule-test/actions.ts setAnswerProblem.
export const SET_ANSWER_VALUE: Reading = {
  id: "set-answer-value",
  topic: "Set Answer",
  reading:
    "Set Answer sets the answer that QuestionName names to the text in AnswerValue, for the later rules. When AnswerValue is empty, or holds a reference in [ ], such as ##[Name]##, Assist does not know the new value, so the answer becomes unknown for the later rules. Set Answer from Lookup Next and Delete also makes its answer unknown, because Assist does not read the lookup.",
  basis: "assumption",
  source:
    'Query D1 on dev, scheme 71616: QuestionName and AnswerValue on 140 Set Answer actions. The saved GET /rules?Schemes=71616 response from dev holds 8 AnswerValue texts with a reference in [ ], and 2 with no value. No source says how the platform reads them.',
};

// Assumption. See rule-test/run.ts markReplaced and rule-test/actions.ts.
export const COMBINED_RESULT: Reading = {
  id: "combined-result",
  topic: "The combined result",
  reading:
    "The combined result lists each action of each rule that fired, in run order, with its rule and its parameters from the rule record. A later Set Answer of the same question replaces an earlier one: the last Set Answer wins. A later Include Endorsement or Remove Endorsement of the same identifier, with exact case, replaces an earlier one. A later rule that is not evaluated, and that may change the same answer or identifier, may replace the line, and the line says so. Assist does not combine any other action: every Refer, Decline, document, email, Set Cover, Set Fee, Set Rate, Set Excess, commission, and other action is listed. When one rule sets two values for one answer, or includes and removes one identifier, the fact becomes unknown, because Core stores no order of the actions of a rule.",
  basis: "assumption",
  source:
    'Core stores no order of conditions, actions, or parameters (docs/specs/done/slice-3-rules-view.md, "Facts from Core", RA/Models/RuleAction.cs:47-55). No source says how the platform combines two actions of the same kind.',
};

// Assumption, from the spec. See rule-test/actions.ts isEmailAction and rule-test/run.ts markEmails.
export const REFERRED_EMAIL: Reading = {
  id: "referred-email",
  topic: "Email actions on a referred case",
  reading:
    'An action type whose name holds Email is an email action. An email action without "(Even if Referred)" may not send when the case is referred, when a rule of the test refers it, or when a rule that is not evaluated may refer it. The result says "may not send". A document action is not an email action in this reading. The combined result also shows the email that a document sends, in the group of the emails, with no "may not send".',
  basis: "assumption",
  source:
    'The action names in query B: Send Email, Send Email (Even if Referred), Send Email Template, Send Email Template (Even if Referred), and Send Welcome Email (username and password). docs/specs/done/slice-3-rules-view.md, "Assist\'s reading of the rules", "Referred cases". The referral of the case: CA/Models/CaseRecord.cs:64-66, :79. Nic stated on 2026-11-27 that an email action with "(Even if Referred)" still sends on a referred case.',
};

// Assumption. See rule-test/consequences.ts consequencesOf.
export const REFERRED_OR_DECLINED_SENDS: Reading = {
  id: "referred-or-declined-sends",
  topic: "Documents and emails of a status change on a referred or declined record",
  reading:
    'In the consequences block of a status change, a document action, and an email action without "(Even if Referred)", may not send when the record is referred or declined. That is the case when the record is referred, when the target status is Declined, when a Refer of the test would run, or when a rule that is not evaluated may refer the case. The block says "may not send" and gives the reason. An email action with "(Even if Referred)" sends on a referred case.',
  basis: "assumption",
  source:
    'POST /quote/{id}:setstatus calls SetStatusNoDocumentsIfReferredOrDeclined (QuoteApi/BLL/CaseRecordCreationService.cs:2481). The source of that method is in the legacy library and not in Core, so Assist cannot read when it checks the referral or which actions it holds. Nic stated on 2026-11-27 that an email action with "(Even if Referred)" still sends on a referred case.',
};

export const READINGS: readonly Reading[] = [
  NO_DELETED_MARKER,
  SCOPE_GROUPS,
  PRIORITY_IN_GROUP,
  ANY_INSURER,
  ANY_RECORD_TYPE,
  EXACT_CASE_SELECTORS,
  NULL_RECORD_TYPE,
  NULL_STATUS,
  RULE_ONLY_STATUS_GROUPS,
  ON_SAVE_QUESTIONS_TESTED,
  ON_SAVE_QUESTIONS_ON_STATUS_CHANGE,
  REFERRAL_NOT_TESTED,
  TIES,
  ALL_CONDITIONS,
  RULE_CHECKS_READ_ON_RULES,
  OVERLAPPING_SCOPES,
  DOCUMENT_NAME_PARAMETER,
  EXCLUSIVE_EQUAL_TESTS,
  RULE_MATCH,
  RULE_PAIR,
  COMPARE_READS_ON_RULES,
  INSURER_RUN_OFF,
  INSURER_ADD,
  FORMULA_RESULT,
  BARE_QUESTION_REFERENCE,
  MATRIX_OTHER_INSURER,
  FORMULA_TWO_READINGS,
  EMPTY_TEST_VALUE,
  FORMULA_TEXT_AS_NUMBER,
  FORMULA_TEXT_ORDER,
  FORMULA_DATES,
  FORMULA_ARITHMETIC,
  FORMULA_LOGIC,
  FORMULA_EMPTY_ANSWER,
  FORMULA_ROW_COLUMN,
  FORMULA_RECORD_FIELDS,
  FORMULA_POLICY_DATE,
  CONDITION_OPERATORS,
  REGULAR_EXPRESSION_ENGINE,
  FILE_AND_LIST_OPERATORS,
  ALWAYS_RUN,
  GET_ANSWER,
  CONDITION_EMPTY_ANSWER,
  CONDITION_TEST_VALUE,
  CONDITION_NUMBERS,
  CONDITION_DATES,
  CONDITION_PARAMETERS,
  ROW_COLUMN_BY_NAME,
  COLUMN_INDEX,
  MULTI_ROW_READINGS,
  ROW_COUNT_MISSING,
  FORMULA_BOOLEAN_TEST_VALUE,
  RULES_THAT_APPLY,
  NOT_EVALUATED_ACTIONS,
  SET_ANSWER_VALUE,
  COMBINED_RESULT,
  REFERRED_EMAIL,
  REFERRED_OR_DECLINED_SENDS,
  TEST_WITHOUT_RECORD_TYPE,
  TEST_NEEDS_INSURER,
  MATRIX_AFTER_ACTIONS,
];
