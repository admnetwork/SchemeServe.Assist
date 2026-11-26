// Assist's reading of the rules. The platform cannot test rules, so the rules view and the rule test
// use these readings. Each reading has a source, or its basis is "assumption".
// The Debug view lists READINGS. See "Assist's reading of the rules" in docs/specs/doing/slice-3-rules-view.md.

export type Reading = {
  id: string;
  topic: string;
  reading: string;
  // "source" when a Core file, a corpus page, or a saved response supports the reading.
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
    'The four groups: grounding corpus, product/domain/studio/rules-and-referrals.md, "Rule ordering". The split by status: docs/specs/doing/slice-3-rules-view.md, "Assist\'s reading of the rules".',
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

// Assumption. See words.ts and the open rule in src/ui/rules/RuleDetail.tsx.
export const ALL_CONDITIONS: Reading = {
  id: "all-conditions",
  topic: "Conditions",
  reading: "A rule fires when every condition is true.",
  basis: "assumption",
  source:
    "Core stores no AND or OR between conditions, and no order of conditions (RA/Models/RuleCondition.cs:32-43). One corpus screenshot shows AND.",
};

// Assumption. See checks/rules/types.ts rulesThatRun.
export const RULE_CHECKS_READ_ON_RULES: Reading = {
  id: "rule-checks-read-on-rules",
  topic: "Switched-off rules in the checks",
  reading:
    "The rule checks read switched-on rules only. A switched-off rule gets no warning, and it does not count as a match for another rule, such as an earlier remove.",
  basis: "assumption",
  source:
    'The spec does not say it for same-rule-two-types and include-without-remove. include-without-remove compares run order, and a switched-off rule has no run position (reading TIES). The spec names switched-on rules for two-document-rules and insurer-few-rules. docs/specs/doing/slice-3-rules-view.md, "The six checks".',
};

// Source: the reading of the rules that apply to a test. See run-order.ts scopesOverlap.
export const OVERLAPPING_SCOPES: Reading = {
  id: "overlapping-scopes",
  topic: "Overlapping scopes",
  reading:
    "The scopes of two rules overlap when some case can get both rules: insurer 0 or the same insurer on one side, and All or the same record type on one side. Any insurer overlaps every insurer, and All overlaps every record type. A null record type overlaps only All and null (reading NULL_RECORD_TYPE).",
  basis: "source",
  source:
    'A rule applies to a case when its insurerId is 0 or the test insurer, and its caseRecordType is All or the case type. docs/specs/doing/slice-3-rules-view.md, "Assist\'s reading of the rules", the four selectors.',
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

// Source: the slice 3 spec. See compare.ts ruleKey.
export const RULE_MATCH: Reading = {
  id: "rule-match",
  topic: "Equal rules",
  reading:
    "Two rules are equal when they have the same status, the same record type, the same conditions by type, operator, test value, and parameters, and the same actions by type and parameters. Insurer and the ids are not part of the match. The order of conditions, actions, and parameters is not part of the match, and an empty parameter is left out. The switch and the priority are not part of the match.",
  basis: "source",
  source:
    'docs/specs/doing/slice-3-rules-view.md, "Requests in words" and the compare.ts entry in "Module structure". Core stores no order of conditions or actions (RA/Models/RuleCondition.cs:32-43). A type stores empty rows for the parameters that it does not use (query D1).',
};

// Assumption. See compare.ts compareInsurers and insurer-change.ts.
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
    'docs/specs/doing/slice-3-rules-view.md, user story 17 and the insurer-change.ts entry in "Module structure". No source says which rules a run-off changes, or how.',
};

// Assumption. See insurer-change.ts.
export const INSURER_ADD: Reading = {
  id: "insurer-add",
  topic: "Add an insurer",
  reading:
    "A new insurer needs each switched-on rule of the old insurer that has no equal switched-on rule under the new insurer or under any insurer (reading RULE_MATCH). A rule under any insurer (insurerId 0) already applies to the new insurer (reading ANY_INSURER). Assist lists each such rule by status.",
  basis: "assumption",
  source:
    'docs/specs/doing/slice-3-rules-view.md, user story 17 and the insurer-change.ts entry in "Module structure". No source says that a new insurer needs every rule of the old insurer.',
};

// Assumption. See the Formula template in rules/words.ts.
export const FORMULA_RESULT: Reading = {
  id: "formula-result",
  topic: "Formula condition",
  reading:
    "The formula in FormulaOne gives a value. The condition compares that value with the test value through the operator.",
  basis: "assumption",
  source:
    'Query D1 on dev, scheme 71616, shows FormulaOne as the only parameter of a Formula condition. The test value is True or true on 790 of 797 formula conditions of the scheme. docs/specs/doing/slice-3-rules-view.md, "The formula subset".',
};

// Assumption. See formula/parse.ts readReference and rules/formula-words.ts.
export const BARE_QUESTION_REFERENCE: Reading = {
  id: "bare-question-reference",
  topic: "Bare question reference",
  reading:
    "A formula reference with no suffix of the subset, such as [SynthTrade], gives the answer to that question. A bare name that is not a question of the Published set gives no words.",
  basis: "assumption",
  source:
    'The grounding corpus says that a bare name usually fails or reads the wrong value. The spec counts 29 bare references on scheme 71616 on dev. The parser reads 28 in the 794 formulas that it reads, after it refuses a known suffix in another case. docs/specs/doing/slice-3-rules-view.md, "The formula subset".',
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

export const READINGS: readonly Reading[] = [
  NO_DELETED_MARKER,
  SCOPE_GROUPS,
  PRIORITY_IN_GROUP,
  ANY_INSURER,
  ANY_RECORD_TYPE,
  EXACT_CASE_SELECTORS,
  NULL_RECORD_TYPE,
  NULL_STATUS,
  TIES,
  ALL_CONDITIONS,
  RULE_CHECKS_READ_ON_RULES,
  OVERLAPPING_SCOPES,
  DOCUMENT_NAME_PARAMETER,
  RULE_MATCH,
  COMPARE_READS_ON_RULES,
  INSURER_RUN_OFF,
  INSURER_ADD,
  FORMULA_RESULT,
  BARE_QUESTION_REFERENCE,
  MATRIX_OTHER_INSURER,
];
