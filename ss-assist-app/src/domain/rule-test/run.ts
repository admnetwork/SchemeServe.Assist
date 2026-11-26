// runRuleTest(rules, facts, inputs): Assist's reading of what the rules of a scheme would do on one case.
// It selects the rules that apply, walks them in run order, decides each rule with ruleFires, applies the actions of
// each rule that fired, and gives the trace, the combined result, the coverage, and any questions.
// See "domain/rule-test" and "Assist's reading of the rules" in docs/specs/doing/slice-3-rules-view.md.
// Each assumption is a reading in src/domain/rules/readings.ts. The functions here are pure, except that runRuleTest
// changes the working state of the facts that it gets. Give it a new caseFacts for each run.
import type { AgentAnswers } from "../formula/evaluate";
import { isMultiRow } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { isAnyInsurer, isAnyRecordType, rulesInRunOrder, type ScopeGroup } from "../rules/run-order";
import type { Rule, RuleCondition } from "../rules/types";
import { applyFiredActions, applyNotEvaluatedActions, EVEN_IF_REFERRED, type MadeUnknown, type ResultLine } from "./actions";
import { evaluateCondition, type ConditionContext, type ConditionOutcome } from "./conditions";
import { rowAnswerName, type Facts, type WorkingFacts } from "./facts";

export type RuleOutcome =
  | { kind: "fired" }
  | { kind: "did not fire" }
  | { kind: "not evaluated"; reason: string }
  | { kind: "question"; fields: string[] };

export const NO_CONDITION_REASON =
  "The rule has no condition. No source says whether the platform runs a rule with no condition.";

// Reading ALL_CONDITIONS, an assumption: a rule fires when every condition is true. Core stores no AND or OR
// (RA/Models/RuleCondition.cs:32-43). A false condition decides the rule even when another condition is not evaluated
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

export type RuleTestInputs = {
  // The record type of the case. Null when the case record has no type.
  recordType: string | null;
  // The status to test. The person can change it.
  status: string;
  // The insurer of the test. Null until the person chooses one.
  insurerId: number | null;
  // CaseRecord.referred: the case has a referral that is not deleted.
  referred: boolean;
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
};

export type TraceEntry = {
  rule: Rule;
  // The run position at the status, from 1. It counts the rules of this test only.
  position: number;
  group: ScopeGroup;
  // A switched-off rule that the person included. The UI shows "Included by you".
  includedByYou: boolean;
  outcome: RuleOutcome;
  conditions: { condition: RuleCondition; outcome: ConditionOutcome }[];
  // The answers that the conditions read and an earlier rule of this run set, with those rules in order.
  usedSetAnswers: { questionName: string; setBy: number[] }[];
  // The endorsement identifiers that the conditions read and an earlier rule of this run added or removed.
  usedEndorsementChanges: { identifier: string; changedBy: number[] }[];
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
  // The Agent fields that the run needs. Empty when the run completed.
  questions: string[];
  // The rule that stopped the run with a question, or null.
  stoppedAt: number | null;
  // The rules that the person included and that do not run in this test, with the reason.
  notApplied: { ruleId: number; reason: string }[];
};

type Scope = "applies" | "does not apply" | { reason: string };

// Reading RULES_THAT_APPLY: caseRecordType All or the case type, and insurerId 0 or the test insurer.
// The status is checked by rulesInRunOrder.
function scopeOf(rule: Rule, inputs: RuleTestInputs): Scope {
  const reasons: string[] = [];
  if (!isAnyRecordType(rule)) {
    if (inputs.recordType === null) reasons.push("The case has no record type, so Assist does not know whether the rule applies.");
    else if (rule.caseRecordType !== inputs.recordType) return "does not apply";
  }
  if (!isAnyInsurer(rule)) {
    if (inputs.insurerId === null) reasons.push("The test has no insurer, so Assist does not know whether the rule applies.");
    else if (rule.insurerId !== inputs.insurerId) return "does not apply";
  }
  return reasons.length > 0 ? { reason: reasons.join(" ") } : "applies";
}

function notAppliedReason(id: number, rules: readonly Rule[], inputs: RuleTestInputs): string | null {
  const rule = rules.find((item) => item.ruleId === id);
  if (!rule) return `No rule of the scheme has the id ${id}.`;
  if (rule.caseRecordStatus !== inputs.status) {
    return `The rule is at the status ${rule.caseRecordStatus ?? "(none)"}, and the test is at the status ${inputs.status}.`;
  }
  if (scopeOf(rule, inputs) === "does not apply") return "The rule is under another insurer or another record type than the test.";
  return null;
}

// A view of the facts that records the answers and the endorsement identifiers that the conditions read.
function recording(facts: WorkingFacts): { view: Facts; answers: Set<string>; endorsements: Set<string> } {
  const answers = new Set<string>();
  const endorsements = new Set<string>();
  const counts = (parent: string) => {
    answers.add(`${parent}_RowCount`);
    answers.add(`${parent}_DeletedRowCount`);
  };
  const view: Facts = {
    answer: (name) => (answers.add(name), facts.answer(name)),
    rowAnswer: (name, row) => (answers.add(rowAnswerName(name, row)), facts.rowAnswer(name, row)),
    rowCount: (parent) => (counts(parent), facts.rowCount(parent)),
    rowIndexes: (parent) => (counts(parent), facts.rowIndexes(parent)),
    matrixValue: (name, field) => facts.matrixValue(name, field),
    matrixRowValue: (name, row, field) => facts.matrixRowValue(name, row, field),
    record: (field) => facts.record(field),
    riskGroupInsurerName: (id) => facts.riskGroupInsurerName(id),
    hasEndorsement: (identifier) => (endorsements.add(identifier), facts.hasEndorsement(identifier)),
    now: () => facts.now(),
  };
  return { view, answers, endorsements };
}

// Reading COMBINED_RESULT: a later Set Answer of the same question, or a later add or remove of the same identifier
// with exact case, replaces an earlier line of another rule.
function markReplaced(lines: readonly ResultLine[]): void {
  const keyOf = (line: ResultLine): string | null => {
    const value = (name: string) => line.parameters.find((item) => item.name === name)?.value;
    if (line.kind === "answer") return value("QuestionName") === undefined ? null : `answer|${value("QuestionName")}`;
    if (line.kind === "endorsement-add" || line.kind === "endorsement-remove") {
      return value("EndorsementValue") === undefined ? null : `endorsement|${value("EndorsementValue")}`;
    }
    return null;
  };
  lines.forEach((line, index) => {
    const key = keyOf(line);
    if (key === null) return;
    const later = lines.slice(index + 1).find((other) => other.ruleId !== line.ruleId && keyOf(other) === key);
    if (later) line.replacedBy = later.ruleId;
  });
}

// Reading REFERRED_EMAIL: an email action without "(Even if Referred)" may not send when the case is referred.
function markEmails(lines: readonly ResultLine[], inputs: RuleTestInputs, referRules: number[], mayReferRules: number[]): void {
  const reasons: string[] = [];
  if (inputs.referred) reasons.push("The case is referred.");
  if (referRules.length > 0) reasons.push(`Rule ${[...new Set(referRules)].join(", rule ")} of this test refers the case.`);
  if (mayReferRules.length > 0) {
    reasons.push(`Rule ${mayReferRules.join(", rule ")} may refer the case, and Assist did not decide it.`);
  }
  for (const line of lines) {
    if (line.kind !== "email") continue;
    const evenIfReferred = line.actionType.trim().endsWith(EVEN_IF_REFERRED);
    if (evenIfReferred || reasons.length === 0) {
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

export function runRuleTest(rules: readonly Rule[], facts: WorkingFacts, inputs: RuleTestInputs): RuleTestResult {
  const chosen = new Set(inputs.includeRuleIds ?? []);
  const included = (rule: Rule) => !rule.enabled && (inputs.includeSwitchedOff === true || chosen.has(rule.ruleId));
  const ordered = rulesInRunOrder(rules, inputs.status, {
    runs: (rule) => (rule.enabled || included(rule)) && scopeOf(rule, inputs) !== "does not apply",
  }).filter((item) => item.position !== null);

  const context: ConditionContext = { answers: inputs.agentAnswers, columns: inputs.columns };
  const trace: TraceEntry[] = [];
  const combined: ResultLine[] = [];
  const referRules: number[] = [];
  const mayReferRules: number[] = [];
  const coverage: Coverage = { rules: ordered.length, fired: 0, didNotFire: 0, notEvaluated: 0, questions: 0, notReached: 0 };
  let questions: string[] = [];
  let stoppedAt: number | null = null;

  for (const { rule, position, group } of ordered) {
    if (stoppedAt !== null) {
      coverage.notReached += 1;
      continue;
    }
    const read = recording(facts);
    const conditions = rule.conditions.map((condition) => ({ condition, outcome: evaluateCondition(condition, read.view, context) }));
    const scope = scopeOf(rule, inputs);
    const outcomes: ConditionOutcome[] = conditions.map((item) => item.outcome);
    if (typeof scope === "object") outcomes.push({ kind: "not evaluated", reason: scope.reason });
    const outcome = ruleFires(outcomes);

    const usedSetAnswers = [...read.answers].flatMap((questionName) => {
      const setBy = facts.answerSetBy(questionName);
      return setBy.length > 0 ? [{ questionName, setBy }] : [];
    });
    const usedEndorsementChanges = [...read.endorsements].flatMap((identifier) => {
      const changedBy = facts.endorsementChangedBy(identifier);
      return changedBy.length > 0 ? [{ identifier, changedBy }] : [];
    });

    let madeUnknown: MadeUnknown = { answers: [], endorsements: [] };
    switch (outcome.kind) {
      case "fired": {
        coverage.fired += 1;
        const lines = applyFiredActions(rule, facts);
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
      usedSetAnswers,
      usedEndorsementChanges,
      madeUnknown,
    });
  }

  markReplaced(combined);
  markEmails(combined, inputs, referRules, mayReferRules);
  const notApplied = [...chosen].flatMap((ruleId) => {
    const reason = notAppliedReason(ruleId, rules, inputs);
    return reason === null ? [] : [{ ruleId, reason }];
  });
  return { trace, combined, coverage, questions, stoppedAt, notApplied };
}
