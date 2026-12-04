import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME, isDocumentAction } from "../../rules/document-actions";
import { conditionsExclude } from "../../rules/exclusive-conditions";
import { scopesOverlap } from "../../rules/run-order";
import type { Rule } from "../../rules/types";
import { joinWords, parameterValue, ruleFailed, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Underwriter need, from the session of 2026-11-23: two rules that send the same document to the same kind of
// recipient at one status can both fire, and the recipient then gets the document twice.
//
// The check finds two switched-on rules with:
// - the same status (reading NULL_STATUS: a rule with a null status is skipped),
// - overlapping scopes (reading OVERLAPPING_SCOPES),
// - a document action of the same type, with the same document name.
// The action type name gives the recipient kind (query B, action type ids 23, 65, 44, 45). The document name comes
// from the DocumentName parameter (reading DOCUMENT_NAME_PARAMETER). The name comparison is exact.
// The list of document action types is in rules/document-actions.ts. missing-reference reads the same list.
// An action with no document name cannot be compared. The check never skips it in silence: the rule gets a finding
// that says so, because a pass must not hide an action that the check did not read.
// The check compares one form of condition (reading EXCLUSIVE_EQUAL_TESTS): two rules that test the same answer with
// Equal_To for a different fixed value cannot both fire, so the pair passes. Assist does not compare other
// conditions, so the finding says "can both fire".

// The document actions of a rule, one for each action type and document name. An action with no name is left out.
function documentKeys(rule: Rule): string[] {
  const keys = rule.actions.filter(isDocumentAction).flatMap((action) => {
    const name = parameterValue(action.parameters, DOCUMENT_NAME);
    return name === null ? [] : [JSON.stringify([rule.caseRecordStatus, action.actionTypeName, name])];
  });
  return [...new Set(keys)];
}

// The action type names of the document actions of a rule that have no document name, without repeats.
function unnamedTypes(rule: Rule): string[] {
  const types = rule.actions
    .filter(isDocumentAction)
    .filter((action) => parameterValue(action.parameters, DOCUMENT_NAME) === null)
    .map((action) => action.actionTypeName);
  return [...new Set(types)];
}

function unnamedFinding(rule: Rule, types: readonly string[]): RuleFinding {
  const one = types.length === 1;
  const actions = one ? `a ${types[0]} action` : `${joinWords(types)} actions`;
  return {
    target: String(rule.ruleId),
    ruleIds: [rule.ruleId],
    message: `Rule ${rule.ruleId} has ${actions} with no ${DOCUMENT_NAME} value. Assist cannot compare ${one ? "this action" : "these actions"} with other document actions. Assist expects the document name in ${DOCUMENT_NAME}. This is an assumption.`,
  };
}

function finding(subject: Rule, others: readonly Rule[], actionTypeName: string, documentName: string): RuleFinding {
  const rules = joinWords([subject, ...others].map((rule) => `rule ${rule.ruleId}`));
  const fire = others.length === 1 ? "can both fire" : "can all fire";
  return {
    target: String(subject.ruleId),
    ruleIds: [subject.ruleId, ...others.map((other) => other.ruleId)],
    message: `${rules.charAt(0).toUpperCase()}${rules.slice(1)} ${fire} at ${subject.caseRecordStatus}, in overlapping scopes. Each has the action ${actionTypeName}, with document ${documentName}. No answer has an Equal_To test with a different fixed value in each rule. Assist does not compare other conditions.`,
  };
}

export const twoDocumentRules: RuleCheck = {
  id: "two-document-rules",
  title: "Two document rules that can both fire at one status",
  source: "Underwriter need. Session of 2026-11-23.",
  run: ({ rules }) => {
    const groups = new Map<string, Rule[]>();
    const findings: RuleFinding[] = [];
    for (const rule of rulesThatRun(rules)) {
      if (rule.caseRecordStatus === null) continue;
      const unnamed = unnamedTypes(rule);
      if (unnamed.length > 0) findings.push(unnamedFinding(rule, unnamed));
      for (const key of documentKeys(rule)) {
        const group = groups.get(key);
        if (group) group.push(rule);
        else groups.set(key, [rule]);
      }
    }
    for (const [key, group] of groups) {
      if (group.length < 2) continue;
      const [, actionTypeName, documentName] = JSON.parse(key) as [string, string, string];
      const ordered = [...group].sort((a, b) => a.ruleId - b.ruleId);
      for (const subject of ordered) {
        const others = ordered.filter(
          (other) => other !== subject && scopesOverlap(subject, other) && !conditionsExclude(subject, other),
        );
        if (others.length > 0) findings.push(finding(subject, others, actionTypeName, documentName));
      }
    }
    findings.sort((a, b) => a.ruleIds[0] - b.ruleIds[0]);
    return ruleFailed(findings);
  },
};
