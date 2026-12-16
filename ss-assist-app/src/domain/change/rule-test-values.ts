import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import type { Rule } from "../rules/types";
import { modifierNames } from "./one-change";
import { findSystemIdReferences, ruleTestValueField, SUFFIX_NO_CASE, type OutsideReads, type SystemIdReference } from "./system-id-references";

// The rule test values of a system id change, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 6. Spec: docs/specs/doing/slice-15-system-id-change.md, "References" and "The write".
// Core can patch the testValue of a rule condition, but not a rule parameter (Core issue R2, item 4). So this module
// plans the test values only. A reference in a rule parameter stays a blocking issue until Task 16.
//
// The finder (system-id-references.ts) tells which test values name an old system id. This module gives each one its
// new value. Each old name gets its final name from the set before and the set after all the changes of the group, as
// the Task 15 apply gives them. So a question and its column in one group give one name with both new parts.
// The new value changes only the names that the finder matches: the whole value as one name, or each "[<name>]" token.
// The other text stays as it is. A name that can get two new names is a problem, and the proposal blocks it.
// Pure functions. No request, no model.

export type RuleTestValueEdit = { ruleId: number; conditionId: number; before: string; after: string };
export type RuleTestValueProblem = { ruleId: number; conditionId: number; text: string };
export type RuleTestValuePlan = { edits: RuleTestValueEdit[]; problems: RuleTestValueProblem[] };

// A key for a match with no case. The finder matches a rule name with no case.
function caseKey(name: string): string {
  return name.toUpperCase();
}

const ROW_CELL = /^_Row#(\d+)_(.+)$/i;
const TOKEN = /\[([^[\]]+)\]/g;

// The new name of a name: a string, null when the name does not name a changed item, or undefined when Assist cannot
// find one new name.
type NameMap = (name: string) => string | null | undefined;

// The map from each old name to its final name. The two sets have the same items in the same order, because the change
// of a system id changes names only. So the name entries pair one to one. Undefined when they do not pair.
export function systemIdNameMap(before: QuestionSet, after: QuestionSet): NameMap | undefined {
  const old = buildNameIndex(before);
  const next = buildNameIndex(after).entries;
  if (old.entries.length !== next.length) return undefined;
  const changed = new Map<string, Set<string>>();
  // For each old name of a column or a column part: the new question name and the rest of the new name after "_".
  const columns = new Map<string, Set<string>>();
  const others = new Set<string>([...old.addedByCore.map((entry) => caseKey(entry.name)), ...modifierNames(before).map(caseKey)]);
  const add = (map: Map<string, Set<string>>, key: string, value: string) => map.set(key, (map.get(key) ?? new Set<string>()).add(value));
  for (const [index, entry] of old.entries.entries()) {
    const pair = next[index];
    if (pair.pageIndex !== entry.pageIndex || pair.questionIndex !== entry.questionIndex || pair.columnIndex !== entry.columnIndex || pair.kind !== entry.kind) {
      return undefined;
    }
    if (pair.name === entry.name) {
      others.add(caseKey(entry.name));
      continue;
    }
    add(changed, caseKey(entry.name), pair.name);
    if (entry.columnIndex === null) continue;
    const question = after.questionPages[entry.pageIndex].questions[entry.questionIndex].formName ?? "";
    add(columns, caseKey(entry.name), JSON.stringify([question, pair.name.slice(question.length + 1)]));
  }
  // The one target of a key, or undefined when the key has two targets or also names an item that does not change.
  const one = (map: Map<string, Set<string>>, key: string): string | null | undefined => {
    const targets = map.get(key);
    if (targets === undefined) return null;
    return targets.size === 1 && !others.has(key) ? [...targets][0] : undefined;
  };
  return (name: string) => {
    const key = caseKey(name);
    if (changed.has(key)) return one(changed, key);
    if (others.has(key)) return null;
    const found = new Set<string>();
    let unclear = false;
    for (let at = name.indexOf("_"); at > 0; at = name.indexOf("_", at + 1)) {
      const base = name.slice(0, at);
      const rest = name.slice(at);
      if (!SUFFIX_NO_CASE.test(rest)) continue;
      // The row cell <Question>_Row#n_<Column> gets the new question name and the new column name.
      const cell = ROW_CELL.exec(rest);
      const column = cell ? one(columns, caseKey(`${base}_${cell[2]}`)) : null;
      if (cell && column !== null) {
        if (column === undefined) unclear = true;
        else {
          const [question, part] = JSON.parse(column) as [string, string];
          found.add(`${question}_Row#${cell[1]}_${part}`);
        }
        continue;
      }
      const target = one(changed, caseKey(base));
      if (target === undefined) unclear = true;
      else if (target !== null) found.add(`${target}${rest}`);
    }
    if (unclear || found.size > 1) return undefined;
    return found.size === 1 ? [...found][0] : null;
  };
}

// The test value with each name changed: the whole value as one name, or else each token. unresolved holds each name or
// token that can get two new names.
function rewrite(value: string, map: NameMap): { value: string; unresolved: string[] } {
  const whole = map(value);
  if (whole === undefined) return { value, unresolved: [value] };
  if (whole !== null) return { value: whole, unresolved: [] };
  const unresolved: string[] = [];
  const next = value.replace(TOKEN, (token: string, name: string) => {
    const target = map(name);
    if (target === undefined) unresolved.push(token);
    return typeof target === "string" ? `[${target}]` : token;
  });
  return { value: next, unresolved };
}

// The new test value of each rule condition that the finder found, from the record. before is the set before the
// changes and after the set after all of them. references are the finder's references for the same old system ids.
// The old system ids that the set after the changes does not have. A swap keeps both names, so the check below cannot
// see a stale name of a swap. It is a second check after the rewrite, not the only one.
function goneSystemIds(after: QuestionSet, references: readonly SystemIdReference[]): string[] {
  const index = buildNameIndex(after);
  const names = new Set([...index.entries, ...index.addedByCore].map((entry) => caseKey(entry.name)));
  return [...new Set(references.map((reference) => reference.systemId))].filter((systemId) => !names.has(caseKey(systemId)));
}

// True when the finder still finds an old system id in the new test value, in the set after the changes.
function keepsOldSystemId(rule: Rule, conditionId: number, value: string, after: QuestionSet, gone: readonly string[]): boolean {
  if (gone.length === 0) return false;
  const condition = rule.conditions.find((item) => item.conditionId === conditionId);
  if (condition === undefined) return true;
  const probe: Rule = { ...rule, conditions: [{ ...condition, testValue: value, parameters: [] }], actions: [] };
  const none = { status: "read", records: [] } as const;
  const reads: OutsideReads = { rules: { status: "read", records: [probe] }, ratings: none, endorsements: none, emailTemplates: none, documentTemplates: none };
  return findSystemIdReferences(after, gone, reads).references.length > 0;
}

// A test value that Assist cannot change with certainty is a problem. So is a new test value in which the finder still
// finds an old system id that the set after the changes does not have.
export function planRuleTestValues(before: QuestionSet, after: QuestionSet, rules: readonly Rule[], references: readonly SystemIdReference[]): RuleTestValuePlan {
  const map = systemIdNameMap(before, after);
  const fields = new Set(references.filter((reference) => reference.place === "rules").map((reference) => JSON.stringify([reference.recordId, reference.field])));
  const edits: RuleTestValueEdit[] = [];
  const problems: RuleTestValueProblem[] = [];
  const gone = goneSystemIds(after, references.filter((reference) => reference.place === "rules"));
  for (const rule of rules) {
    for (const { conditionId, testValue } of rule.conditions) {
      if (!fields.has(JSON.stringify([rule.ruleId, ruleTestValueField(conditionId)]))) continue;
      const result = map === undefined || testValue === null ? undefined : rewrite(testValue, map);
      if (result === undefined || result.unresolved.length > 0 || result.value === testValue || keepsOldSystemId(rule, conditionId, result.value, after, gone)) {
        problems.push({ ruleId: rule.ruleId, conditionId, text: testValue ?? "" });
        continue;
      }
      edits.push({ ruleId: rule.ruleId, conditionId, before: testValue ?? "", after: result.value });
    }
  }
  return { edits, problems };
}
