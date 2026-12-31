// runRuleTest(rules, read, inputs): Assist's reading of what the rules of a scheme would do on one case.
// It selects the rules that apply, walks them in run order, decides each rule with ruleFires, applies the actions of
// each rule that fired, and gives the trace, the combined result, the coverage, and any questions.
// See "domain/rule-test" and "Assist's reading of the rules" in docs/specs/done/slice-3-rules-view.md.
// Each assumption is a reading in src/domain/rules/readings.ts. The functions here are pure. runRuleTest builds new
// working facts from the case read for each run, and does not change its inputs.
import type { AgentAnswers } from "../formula/evaluate";
import { isMultiRow } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { isAnyInsurer, isAnyRecordType, rulesInRunOrder, type ScopeGroup } from "../rules/run-order";
import type { Rule, RuleCondition } from "../rules/types";
import {
  applyFiredActions,
  answersSetBy,
  applyNotEvaluatedActions,
  EVEN_IF_REFERRED,
  sendsEvenIfReferred,
  type MadeUnknown,
  type ResultLine,
} from "./actions";
import { isReferred, recordText, type CaseRead } from "./case";
import { evaluateConditionRows, type ConditionContext, type ConditionOutcome, type ConditionRead } from "./conditions";
import { caseFacts, type Facts, type MatrixField, type TestInputs } from "./facts";
import { combineRows, type HasKeyColumn } from "./rows";

export type RuleOutcome =
  // reason is there when conditions on the same table decided the rule together. It names the table and the rows.
  | { kind: "fired"; reason?: string }
  | { kind: "did not fire"; reason?: string }
  | { kind: "not evaluated"; reason: string }
  | { kind: "question"; fields: string[] };

export const NO_CONDITION_REASON =
  "The rule has no condition. The rule engine runs such a rule when it gets one, but Assist did not read the database procedure that chooses the rules.";

// Reading ALL_CONDITIONS: a rule fires when every condition is true (docs/rule-engine.md). A false condition decides the rule even when another condition is not evaluated
// or needs an answer: under the all-true reading, the rule cannot fire. Otherwise an answer of the person can decide
// the rule, so a question comes before "not evaluated".
export function ruleFires(outcomes: readonly ConditionOutcome[]): RuleOutcome {
  if (outcomes.length === 0) return { kind: "not evaluated", reason: NO_CONDITION_REASON };
  if (outcomes.some((outcome) => outcome.kind === "false")) return { kind: "did not fire" };
  const fields = outcomes.flatMap((outcome) => (outcome.kind === "question" ? outcome.fields : []));
  if (fields.length > 0) return { kind: "question", fields: [...new Set(fields)] };
  const open = outcomes.find((outcome) => outcome.kind === "not evaluated");
  return open?.kind === "not evaluated" ? { kind: "not evaluated", reason: open.reason } : { kind: "fired" };
}

// The conditions of a rule on the facts of a case, and the outcome of the rule. The conditions on the rows of tables work
// together (rows.ts), so a rule can stay off when each condition alone is true. more holds other outcomes that the rule
// needs, such as a scope that Assist does not know.
export function decideRule(
  rule: Pick<Rule, "conditions">,
  facts: Facts,
  context: ConditionContext = {},
  more: readonly ConditionOutcome[] = [],
): { conditions: TraceEntry["conditions"]; outcome: RuleOutcome } {
  const evaluated = rule.conditions.map((condition) => ({ condition, ...evaluateConditionRows(condition, facts, context) }));
  const conditions = evaluated.map(({ condition, outcome, read }) => ({ condition, outcome, read }));
  const others = [...evaluated.flatMap(({ outcome, rows }) => (rows === null || "unread" in rows ? [outcome] : [])), ...more];
  const onRows = evaluated.flatMap(({ rows }) => (rows === null || "unread" in rows ? [] : [rows]));
  const unread = evaluated.flatMap(({ rows }) => (rows !== null && "unread" in rows ? [rows.unread] : []));
  if (onRows.length === 0) return { conditions, outcome: ruleFires(others) };
  const together = combineRows(onRows, (table) => context.hasKeyColumn?.(table), unread);
  const outcome = ruleFires([...others, together.outcome]);
  const isDecidedByRows = outcome.kind === "fired" || (outcome.kind === "did not fire" && others.every(({ kind }) => kind !== "false"));
  return { conditions, outcome: isDecidedByRows && together.reason !== undefined ? { ...outcome, reason: together.reason } : outcome };
}

// The test inputs of Task 12 (status, insurerId, insurerName, now) and the inputs of the run. The record type and
// the referral come from the case record.
export type RuleTestInputs = TestInputs & {
  // The answers of the person to Agent questions, by field name. One answer applies to the whole test.
  agentAnswers?: AgentAnswers;
  // Include every switched-off rule at the status that applies to the test.
  includeSwitchedOff?: boolean;
  // Switched-off rules that the person includes one at a time.
  includeRuleIds?: readonly number[];
  // The child form names of each table or multi-page question of the Published set, in question-set order.
  // The caller gives columnsOf(publishedSet). Undefined when Assist did not read the Published set: a condition by
  // ColumnIndex is then not evaluated.
  columns?: ConditionContext["columns"];
  // If a table or multi-page question of the Published set has a key column. The caller gives keyColumnsOf(publishedSet).
  // Undefined when Assist did not read the Published set: two conditions on one table are then not evaluated when the key
  // column changes the outcome.
  hasKeyColumn?: HasKeyColumn;
};

export type SetAnswer = { questionName: string; before: string | null | undefined; after: string | null };

export type TraceEntry = {
  rule: Rule;
  // The run position at the status, from 1. It counts the rules of this test only.
  position: number;
  group: ScopeGroup;
  // A switched-off rule that the person included. The UI shows "Included by you".
  includedByYou: boolean;
  outcome: RuleOutcome;
  // read is the case value that a true or false condition read, or null. React state only. See ConditionRead.
  conditions: { condition: RuleCondition; outcome: ConditionOutcome; read: ConditionRead | null }[];
  // The answers that this rule set, with the value before the rule and the value after it. before is null when the case has no
  // answer, and undefined when Assist does not know the value. A Set Answer that Assist did not apply is not here.
  setAnswers: SetAnswer[];
  // The answers that this rule changed to a value that Assist does not know, such as a value from a lookup.
  setUnknown: string[];
  // The names of the answers that the conditions read.
  answersRead: string[];
  // The answers that the conditions read and an earlier rule of this run set, with those rules in order.
  usedSetAnswers: { questionName: string; setBy: number[] }[];
  // The endorsement identifiers that the conditions read and an earlier rule of this run added or removed.
  usedEndorsementChanges: { identifier: string; changedBy: number[] }[];
  // The matrix values that the conditions read and an earlier rule of this run made unknown.
  usedMatrixChanges: { question: string; field: MatrixField; changedBy: number[] }[];
  // For a rule that is not evaluated: the answers and endorsements that it made unknown for the later rules.
  madeUnknown: MadeUnknown;
};

export type Coverage = {
  // The rules that apply to the test.
  rules: number;
  fired: number;
  didNotFire: number;
  notEvaluated: number;
  questions: number;
  // The rules after the rule that stopped the run with a question.
  notReached: number;
};

export type RuleTestResult = {
  trace: TraceEntry[];
  // The lines of the rules that fired, in run order. Reading COMBINED_RESULT.
  combined: ResultLine[];
  coverage: Coverage;
  // The answers of the case that the conditions read, with the value on the case, in the order of the reads. React state only.
  answersRead: { questionName: string; value: string | null }[];
  // The Agent fields that the run needs. Empty when the run completed.
  questions: string[];
  // The rule that stopped the run with a question, or null.
  stoppedAt: number | null;
  // The switched-off rules that the person included and that apply to the test, in run order. It also holds the
  // rules after a stop with a question.
  includedRuleIds: number[];
  // The rules that the person included and that do not run in this test, with the reason.
  notApplied: { ruleId: number; reason: string }[];
  // The reason that Assist did not run the test, or null. Reading TEST_NEEDS_INSURER.
  refused: string | null;
};

export const NO_INSURER_REASON =
  "Choose the insurer of the test. A rule at this status is under a named insurer, so Assist cannot run the test without an insurer.";

type Scope = "applies" | "does not apply" | { reason: string };

// Reading RULES_THAT_APPLY: caseRecordType All or the case type, and insurerId 0 or the test insurer.
// The status is checked by rulesInRunOrder. Reading TEST_WITHOUT_RECORD_TYPE: with no record type on the case, a rule
// under a named record type is not evaluated. runRuleTest refuses a test with no insurer when a named-insurer rule
// can run, so here a test with no insurer has no such rule.
function scopeOf(rule: Rule, recordType: string | null, inputs: RuleTestInputs): Scope {
  if (!isAnyInsurer(rule) && rule.insurerId !== inputs.insurerId) return "does not apply";
  if (isAnyRecordType(rule)) return "applies";
  if (recordType === null) return { reason: "The case has no record type, so Assist does not know whether the rule applies." };
  return rule.caseRecordType === recordType ? "applies" : "does not apply";
}

function notAppliedReason(id: number, rules: readonly Rule[], recordType: string | null, inputs: RuleTestInputs): string | null {
  const rule = rules.find((item) => item.ruleId === id);
  if (!rule) return `No rule of the scheme has the id ${id}.`;
  if (rule.caseRecordStatus !== inputs.status) {
    return `The rule is at the status ${rule.caseRecordStatus ?? "(none)"}, and the test is at the status ${inputs.status}.`;
  }
  if (scopeOf(rule, recordType, inputs) === "does not apply") return "The rule is under another insurer or another record type than the test.";
  return null;
}

// A rule that is not evaluated, with the number of combined lines before it and the facts that it made unknown.
type OpenRule = { at: number; ruleId: number; unknown: MadeUnknown };

// Reading COMBINED_RESULT: a later Set Answer of the same question, or a later add or remove of the same identifier
// with exact case, replaces an earlier line of another rule. A later rule that is not evaluated, and that makes the
// same answer or identifier unknown, may replace the line. The identifier match of such a rule ignores case, as the
// working facts do.
function markReplaced(lines: readonly ResultLine[], open: readonly OpenRule[]): void {
  const keyOf = (line: ResultLine): string | null => {
    const value = (name: string) => line.parameters.find((item) => item.name === name)?.value;
    if (line.kind === "answer") return value("QuestionName") === undefined ? null : `answer|${value("QuestionName")}`;
    if (line.kind === "endorsement-add" || line.kind === "endorsement-remove") {
      return value("EndorsementValue") === undefined ? null : `endorsement|${value("EndorsementValue")}`;
    }
    return null;
  };
  const mayReplace = (line: ResultLine, rule: OpenRule): boolean => {
    const value = line.parameters.find((item) => item.name === (line.kind === "answer" ? "QuestionName" : "EndorsementValue"))?.value;
    if (value === undefined) return false;
    if (line.kind === "answer") return rule.unknown.answers.includes(value);
    return rule.unknown.endorsements.some((identifier) => identifier.toLowerCase() === value.toLowerCase());
  };
  lines.forEach((line, index) => {
    const key = keyOf(line);
    if (key === null) return;
    const laterIndex = lines.findIndex((other, otherIndex) => otherIndex > index && other.ruleId !== line.ruleId && keyOf(other) === key);
    if (laterIndex >= 0) line.replacedBy = lines[laterIndex].ruleId;
    const end = laterIndex >= 0 ? laterIndex : lines.length;
    const rules = open.filter((rule) => rule.at > index && rule.at <= end && mayReplace(line, rule)).map((rule) => rule.ruleId);
    if (rules.length > 0) line.mayBeReplacedBy = rules;
  });
}

// Reading REFERRED_EMAIL: an email action without "(Even if Referred)" may not send when the case is referred.
function markEmails(lines: readonly ResultLine[], referred: boolean, referRules: number[], mayReferRules: number[]): void {
  const reasons: string[] = [];
  if (referred) reasons.push("The case is referred.");
  if (referRules.length > 0) reasons.push(`Rule ${[...new Set(referRules)].join(", rule ")} of this test refers the case.`);
  if (mayReferRules.length > 0) {
    reasons.push(`Rule ${mayReferRules.join(", rule ")} may refer the case, and Assist did not decide it.`);
  }
  for (const line of lines) {
    if (line.kind !== "email") continue;
    if (sendsEvenIfReferred({ actionTypeName: line.actionType }) || reasons.length === 0) {
      line.send = "would send";
    } else {
      line.send = "may not send";
      line.sendReason = `${reasons.join(" ")} The action type has no "${EVEN_IF_REFERRED}", so the email may not send.`;
    }
  }
}

// The child form names of each table or multi-page question of a question set, in question-set order.
// A table whose name occurs twice, or with a column that has no form name, gives undefined: Assist does not guess
// the column order. Reading COLUMN_INDEX.
export function columnsOf(set: Pick<QuestionSet, "questionPages">): (table: string) => readonly string[] | undefined {
  const tables = new Map<string, string[] | null>();
  const seen = new Set<string>();
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      const name = question.formName;
      if (name === null) continue;
      if (seen.has(name)) {
        tables.set(name, null);
        continue;
      }
      seen.add(name);
      if (!isMultiRow(question.controlType)) continue;
      const names = question.columns.map((column) => column.formName);
      tables.set(name, names.every((item): item is string => item !== null) ? names : null);
    }
  }
  return (table) => tables.get(table) ?? undefined;
}

// If each table or multi-page question of a question set has a key column. The rule engine takes the first column with the
// key flag. Core leaves the flag out when it is false (QSA/Models/QuestionSets/TableColumn.cs:21-22).
// A name that occurs twice gives undefined, as for columnsOf. Reading MULTI_ROW_READINGS.
export function keyColumnsOf(set: Pick<QuestionSet, "questionPages">): HasKeyColumn {
  const questions = set.questionPages.flatMap((page) => page.questions);
  return (table) => {
    const named = questions.filter((question) => question.formName === table);
    if (named.length !== 1 || !isMultiRow(named[0]!.controlType)) return undefined;
    return named[0]!.columns.some((column) => column.key === true);
  };
}

const EMPTY_COVERAGE: Coverage = { rules: 0, fired: 0, didNotFire: 0, notEvaluated: 0, questions: 0, notReached: 0 };

export function runRuleTest(rules: readonly Rule[], read: CaseRead, inputs: RuleTestInputs): RuleTestResult {
  const recordType = recordText(read.record, "Type");
  const chosen = new Set(inputs.includeRuleIds ?? []);
  const included = (rule: Rule) => !rule.enabled && (inputs.includeSwitchedOff === true || chosen.has(rule.ruleId));

  // Reading TEST_NEEDS_INSURER. With no record type on the case, a rule under a named record type can run.
  const namedInsurerCanRun = rules.some(
    (rule) =>
      rule.caseRecordStatus === inputs.status &&
      (rule.enabled || included(rule)) &&
      !isAnyInsurer(rule) &&
      (isAnyRecordType(rule) || recordType === null || rule.caseRecordType === recordType),
  );
  if (inputs.insurerId === null && namedInsurerCanRun) {
    return { trace: [], combined: [], coverage: { ...EMPTY_COVERAGE }, answersRead: [], questions: [], stoppedAt: null, includedRuleIds: [], notApplied: [], refused: NO_INSURER_REASON };
  }
  const notApplied = [...chosen].flatMap((ruleId) => {
    const reason = notAppliedReason(ruleId, rules, recordType, inputs);
    return reason === null ? [] : [{ ruleId, reason }];
  });

  const ordered = rulesInRunOrder(rules, inputs.status, {
    runs: (rule) => (rule.enabled || included(rule)) && scopeOf(rule, recordType, inputs) !== "does not apply",
  }).filter((item) => item.position !== null);
  const includedRuleIds = ordered.filter((item) => included(item.rule)).map((item) => item.rule.ruleId);

  // The names that the conditions of the current rule read. The facts tell the observer each name.
  let reads = { answers: new Set<string>(), endorsements: new Set<string>(), matrix: new Map<string, [string, MatrixField]>() };
  const facts = caseFacts(read, inputs, {
    answer: (name) => reads.answers.add(name),
    endorsement: (identifier) => reads.endorsements.add(identifier),
    matrix: (name, field) => reads.matrix.set(`${name}|${field}`, [name, field]),
  });

  const allReads = new Set<string>();
  const context: ConditionContext = { answers: inputs.agentAnswers, columns: inputs.columns, hasKeyColumn: inputs.hasKeyColumn };
  const trace: TraceEntry[] = [];
  const combined: ResultLine[] = [];
  const open: OpenRule[] = [];
  const referRules: number[] = [];
  const mayReferRules: number[] = [];
  const coverage: Coverage = { ...EMPTY_COVERAGE, rules: ordered.length };
  let questions: string[] = [];
  let stoppedAt: number | null = null;

  for (const { rule, position, group } of ordered) {
    if (stoppedAt !== null) {
      coverage.notReached += 1;
      continue;
    }
    reads = { answers: new Set(), endorsements: new Set(), matrix: new Map() };
    const scope = scopeOf(rule, recordType, inputs);
    const { conditions, outcome } = decideRule(rule, facts, context, typeof scope === "object" ? [{ kind: "not evaluated", reason: scope.reason }] : []);

    const usedSetAnswers = [...reads.answers].flatMap((questionName) => {
      const setBy = facts.answerSetBy(questionName);
      return setBy.length > 0 ? [{ questionName, setBy }] : [];
    });
    const usedEndorsementChanges = [...reads.endorsements].flatMap((identifier) => {
      const changedBy = facts.endorsementChangedBy(identifier);
      return changedBy.length > 0 ? [{ identifier, changedBy }] : [];
    });
    const usedMatrixChanges = [...reads.matrix.values()].flatMap(([question, field]) => {
      const changedBy = facts.matrixChangedBy(question, field);
      return changedBy.length > 0 ? [{ question, field, changedBy }] : [];
    });

    // The actions below also read answers, so this copy holds the names of the conditions only.
    const conditionReads = [...reads.answers];
    for (const name of conditionReads) allReads.add(name);
    let setAnswers: SetAnswer[] = [];
    let setUnknown: string[] = [];
    let madeUnknown: MadeUnknown = { answers: [], endorsements: [] };
    switch (outcome.kind) {
      case "fired": {
        coverage.fired += 1;
        const names = answersSetBy(rule);
        const before = names.map((name) => facts.answer(name));
        const lines = applyFiredActions(rule, facts);
        setAnswers = names.flatMap((questionName, index) => {
          const after = facts.answer(questionName);
          const old = before[index]!;
          return after.kind === "known" ? [{ questionName, before: old.kind === "known" ? old.value : old.kind === "missing" ? null : undefined, after: after.value }] : [];
        });
        setUnknown = names.filter((name) => setAnswers.every(({ questionName }) => questionName !== name));
        if (lines.some((line) => line.kind === "refer")) referRules.push(rule.ruleId);
        combined.push(...lines);
        break;
      }
      case "did not fire":
        coverage.didNotFire += 1;
        break;
      case "not evaluated": {
        coverage.notEvaluated += 1;
        const { mayRefer, ...unknown } = applyNotEvaluatedActions(rule, facts);
        madeUnknown = unknown;
        open.push({ at: combined.length, ruleId: rule.ruleId, unknown });
        if (mayRefer) mayReferRules.push(rule.ruleId);
        break;
      }
      case "question":
        // The spec: when a condition needs an answer to a question, the run stops and returns the questions.
        coverage.questions += 1;
        questions = outcome.fields;
        stoppedAt = rule.ruleId;
        break;
    }
    trace.push({
      rule,
      position: position as number,
      group,
      includedByYou: included(rule),
      outcome,
      conditions,
      setAnswers,
      setUnknown,
      answersRead: conditionReads,
      usedSetAnswers,
      usedEndorsementChanges,
      usedMatrixChanges,
      madeUnknown,
    });
  }

  markReplaced(combined, open);
  markEmails(combined, isReferred(read.record), referRules, mayReferRules);
  // The facts of a new run have the values of the case, with no Set Answer.
  const ofCase = caseFacts(read, inputs);
  const answersRead = [...allReads].flatMap((questionName) => {
    const fact = ofCase.answer(questionName);
    return fact.kind === "known" ? [{ questionName, value: fact.value }] : [];
  });
  return { trace, combined, coverage, answersRead, questions, stoppedAt, includedRuleIds, notApplied, refused: null };
}
