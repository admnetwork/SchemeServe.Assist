import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME, isDocumentAction } from "../../rules/document-actions";
import { answerChangers } from "../../rules/answer-changers";
import { decidingQuestions, fixedEqualTest } from "../../rules/exclusive-conditions";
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
// Equal_To for a different fixed value cannot both fire. The list of GET /rules does not mark a deleted condition
// (reading NO_DELETED_MARKER). So the pair passes only when the rules that GET /rules/{id} gives, with their live
// conditions only, also differ in this way (input liveRules). rulesToConfirm names the rules to read. Until then, or
// when a read fails, the pair keeps the warning. The answer must also stay the same during the run: when any rule of
// the scheme has an action that can change the answer, the pair keeps the warning (rules/answer-changers.ts).
// Assist does not compare other conditions, so the finding says "can both fire".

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

// Why a pair of rules keeps the warning, or "apart" when the pair cannot both fire.
type PairVerdict =
  | { kind: "apart" }
  | { kind: "plain" }
  // The rules whose read by id failed, or whose live conditions lost the deciding test.
  | { kind: "unconfirmed"; ruleIds: number[] }
  // The rules with an action that can change a deciding question.
  | { kind: "changed"; ruleIds: number[]; questions: string[] }
  // Rules of the scheme that Assist did not read, so an action that changes a deciding question cannot be ruled out.
  | { kind: "not-read"; count: number; questions: string[] };

const ruleWords = (ids: readonly number[]) => joinWords(ids.map((id) => `rule ${id}`));
const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const sortedUnique = (ids: Iterable<number>) => [...new Set(ids)].sort((a, b) => a - b);

function finding(subject: Rule, others: readonly { rule: Rule; verdict: PairVerdict }[], actionTypeName: string, documentName: string): RuleFinding {
  const rules = joinWords([subject, ...others.map(({ rule }) => rule)].map((rule) => `rule ${rule.ruleId}`));
  const fire = others.length === 1 ? "can both fire" : "can all fire";
  const sentences = [`${capital(rules)} ${fire} at ${subject.caseRecordStatus}, in overlapping scopes. Each has the action ${actionTypeName}, with document ${documentName}.`];
  const plain = others.filter(({ verdict }) => verdict.kind === "plain").map(({ rule }) => rule.ruleId);
  if (plain.length === others.length) sentences.push("No answer has an Equal_To test with a different fixed value in each rule.");
  else if (plain.length > 0) sentences.push(`${capital(ruleWords([subject.ruleId, ...plain]))} have no answer with an Equal_To test of a different fixed value in each rule.`);
  const unconfirmed = sortedUnique(others.flatMap(({ verdict }) => (verdict.kind === "unconfirmed" ? verdict.ruleIds : [])));
  if (unconfirmed.length > 0) sentences.push(`Assist could not confirm the conditions of ${ruleWords(unconfirmed)} with GET /rules/{id}, so the warning stays.`);
  const changers = sortedUnique(others.flatMap(({ verdict }) => (verdict.kind === "changed" ? verdict.ruleIds : [])));
  const questions = [...new Set(others.flatMap(({ verdict }) => (verdict.kind === "changed" ? verdict.questions : [])))];
  if (changers.length > 0) {
    sentences.push(`${capital(ruleWords(changers))} ${changers.length === 1 ? "has" : "have"} an action that can change ${joinWords(questions)}, so the warning stays.`);
  }
  const notRead = others.flatMap(({ verdict }) => (verdict.kind === "not-read" ? [verdict] : []));
  if (notRead.length > 0) {
    const count = notRead[0].count;
    const subjectWords = count === 1 ? "1 rule of the scheme was" : `${count} rules of the scheme were`;
    const changes = joinWords([...new Set(notRead.flatMap((verdict) => verdict.questions))]);
    sentences.push(`${subjectWords} not read, so Assist cannot rule out an action that changes ${changes}.`);
  }
  sentences.push("Assist does not compare other conditions.");
  return {
    target: String(subject.ruleId),
    ruleIds: [subject.ruleId, ...others.map(({ rule }) => rule.ruleId)],
    message: sentences.join(" "),
  };
}

type DocumentGroup = { actionTypeName: string; documentName: string; rules: Rule[] };

// The switched-on rules with a status, grouped by status, action type, and document name, in rule id order.
function documentGroups(rules: readonly Rule[]): DocumentGroup[] {
  const groups = new Map<string, Rule[]>();
  for (const rule of rulesThatRun(rules)) {
    if (rule.caseRecordStatus === null) continue;
    for (const key of documentKeys(rule)) {
      const group = groups.get(key);
      if (group) group.push(rule);
      else groups.set(key, [rule]);
    }
  }
  return [...groups].map(([key, group]) => {
    const [, actionTypeName, documentName] = JSON.parse(key) as [string, string, string];
    return { actionTypeName, documentName, rules: [...group].sort((a, b) => a.ruleId - b.ruleId) };
  });
}

// The deciding questions of a pair whose answer no rule can change. Reading EXCLUSIVE_EQUAL_TESTS.
function steadyQuestions(questions: readonly string[], everyRule: readonly Rule[]): string[] {
  return questions.filter((question) => answerChangers(everyRule, question).length === 0);
}

// The ids of the rules that the check must read with GET /rules/{id} before a pair can pass: each rule of a pair
// whose listed conditions differ on a question that no listed rule can change. Each id once, from low to high.
// None when a rule of the scheme was not read, because no pair can then pass.
export function rulesToConfirm(rules: readonly Rule[], rulesNotRead = 0): number[] {
  if (rulesNotRead > 0) return [];
  const ids = new Set<number>();
  for (const { rules: group } of documentGroups(rules)) {
    for (const a of group) {
      for (const b of group) {
        if (a === b || !scopesOverlap(a, b)) continue;
        if (steadyQuestions(decidingQuestions(a, b), rules).length > 0) ids.add(a.ruleId).add(b.ruleId);
      }
    }
  }
  return [...ids].sort((a, b) => a - b);
}

// True when the live rule still has the fixed test of the listed rule on one of the questions.
function keepsTest(live: Rule, listed: Rule, questions: readonly string[]): boolean {
  const liveTests = live.conditions.map(fixedEqualTest);
  return listed.conditions
    .map(fixedEqualTest)
    .some((test) => test !== null && questions.includes(test.question) && liveTests.some((other) => other?.question === test.question && other.value === test.value));
}

function verdictOf(
  a: Rule,
  b: Rule,
  liveRules: ReadonlyMap<number, Rule> | null | undefined,
  everyRule: readonly Rule[],
  rulesNotRead: number,
): PairVerdict {
  const listed = decidingQuestions(a, b);
  if (listed.length === 0) return { kind: "plain" };
  if (rulesNotRead > 0) return { kind: "not-read", count: rulesNotRead, questions: listed };
  const liveOf = (rule: Rule) => {
    const live = liveRules?.get(rule.ruleId);
    return live !== undefined && live.ruleId === rule.ruleId ? live : undefined;
  };
  const liveA = liveOf(a);
  const liveB = liveOf(b);
  const confirmed = liveA && liveB ? decidingQuestions(liveA, liveB).filter((question) => listed.includes(question)) : [];
  if (confirmed.length === 0) {
    const lost = [a, b].filter((rule) => {
      const live = liveOf(rule);
      return live === undefined || !keepsTest(live, rule, listed);
    });
    return { kind: "unconfirmed", ruleIds: (lost.length > 0 ? lost : [a, b]).map((rule) => rule.ruleId) };
  }
  if (steadyQuestions(confirmed, everyRule).length > 0) return { kind: "apart" };
  return { kind: "changed", ruleIds: sortedUnique(confirmed.flatMap((question) => answerChangers(everyRule, question))), questions: confirmed };
}

export const twoDocumentRules: RuleCheck = {
  id: "two-document-rules",
  title: "Two document rules that can both fire at one status",
  source: "Underwriter need. Session of 2026-11-23.",
  run: ({ rules, liveRules, rulesNotRead = 0 }) => {
    const findings: RuleFinding[] = [];
    for (const rule of rulesThatRun(rules)) {
      if (rule.caseRecordStatus === null) continue;
      const unnamed = unnamedTypes(rule);
      if (unnamed.length > 0) findings.push(unnamedFinding(rule, unnamed));
    }
    // Every rule of the scheme, at any status and scope, switched on or off, and the rules read by id.
    const everyRule = [...rules, ...(liveRules?.values() ?? [])];
    for (const { actionTypeName, documentName, rules: group } of documentGroups(rules)) {
      if (group.length < 2) continue;
      for (const subject of group) {
        const others = group
          .filter((other) => other !== subject && scopesOverlap(subject, other))
          .map((other) => ({ rule: other, verdict: verdictOf(subject, other, liveRules, everyRule, rulesNotRead) }))
          .filter(({ verdict }) => verdict.kind !== "apart");
        if (others.length > 0) findings.push(finding(subject, others, actionTypeName, documentName));
      }
    }
    findings.sort((a, b) => a.ruleIds[0] - b.ruleIds[0]);
    return ruleFailed(findings);
  },
};
