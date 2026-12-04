// answerChangers(rules, question): the rules with an action that can change the answer of the question during a run.
// Reading EXCLUSIVE_EQUAL_TESTS: two rules that test different fixed values of one answer can both fire when a rule
// clears the answer and sets it again between them (Nic, 2026-12-04).
//
// Core has no list of the action types: the types are rows of [dbo].[MethodWrappers], and no enum or route names
// them (RA/Models/MethodWrapper.cs:12-17, RA/DAL/RulesData.cs:40-44, docs/core-contract-questions.md:241). The type
// names come from query B, and the parameters from query D1 (docs/core-contract-questions.md:413, :525-541).
// So the list below is an assumption, and it is conservative:
// - An action whose type is not in the list, or that has no type name, can change any answer.
// - An action of any type that names the question in a parameter value can change it. The match ignores case and
//   finds the name inside a longer text, such as ##[Name_Value]##. A value that names the parent of a row cell also
//   counts: the question name starts with the value and "_", for example SYN_Table for SYN_Table_Version.
// - Set Answer changes only the answer that QuestionName names (reading SET_ANSWER_VALUE), so the second rule
//   finds it. Set Answer from Lookup Next and Delete is not in the list.
import { DOCUMENT_ACTION_TYPES } from "./document-actions";
import type { Rule, RuleAction } from "./types";

// The action types that change no answer other than one that a parameter names. Query B gives the names, and query D1
// shows the parameters of each one on scheme 71616. Set Rate, Set Excess, and the email types are not here, because
// no D1 row shows their parameters. They can return to the list after Nic runs D1 on a scheme that uses them.
export const ANSWER_SAFE_ACTION_TYPES: ReadonlySet<string> = new Set([
  "Set Answer",
  "Refer",
  "Decline",
  "Include Endorsement",
  "Remove Endorsement",
  "Set Cover",
  "Set Fee",
  "Set Risk Group Commission",
  "Set Risk Group Insurer Commission",
  ...DOCUMENT_ACTION_TYPES.keys(),
]);

function canChange(action: RuleAction, question: string): boolean {
  const type = action.actionTypeName;
  if (type === null || !ANSWER_SAFE_ACTION_TYPES.has(type)) return true;
  const name = question.toLowerCase();
  return action.parameters.some(({ value }) => {
    const text = value?.trim().toLowerCase() ?? "";
    return text !== "" && (text.includes(name) || name.startsWith(`${text}_`));
  });
}

// The ids of the rules with such an action, each once, from low to high. The caller passes every rule of the scheme:
// any status, any scope, switched on or off, and the rules read by id.
export function answerChangers(rules: Iterable<Rule>, question: string): number[] {
  const ids = new Set<number>();
  for (const rule of rules) {
    if (rule.actions.some((action) => canChange(action, question))) ids.add(rule.ruleId);
  }
  return [...ids].sort((a, b) => a - b);
}
