import {
  checkOneChange,
  normalizeText,
  parseOneChange,
  type ChangeProblem,
  type NewOption,
  type NewQuestion,
  type OneChange,
} from "../../src/domain/change/one-change";
import { parseControlType } from "../../src/domain/question-set/control-types";
import type { NameIndex } from "../../src/domain/question-set/names";
import type { ParseIssue } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ModelErrorKind } from "../../src/worker/model";

// The E1 scorer. README.md in this folder is the one source of the scoring rules.
// It never calls a model. It compares each reply with the expected change of its case, and counts the totals.

export type FreeField = "question.formName" | "question.text" | "options.key" | "option.key";

// One case of cases.json.
export type E1Case = {
  id: string;
  kind: string;
  request: string;
  expected: unknown;
  free?: FreeField[];
  accept?: { controlType: string[] };
};

// The reply of one run for one case: the structured value (ModelReply.value), or the kind of the ModelError.
export type E1Reply = { value: unknown } | { error: ModelErrorKind };

// The score of one reply. issues and problems hold identifiers and fixed text only.
// opMatches is true when the reply is valid and its op equals the expected op.
export type CaseScore = {
  id: string;
  kind: string;
  error?: ModelErrorKind;
  valid: boolean;
  opMatches: boolean;
  target: boolean;
  afterValue: boolean;
  duplicateCheck: boolean;
  issues: ParseIssue[];
  problems: ChangeProblem[];
};

// A count of correct cases, of the cases that the measure applies to. rate is in 0..1, or null when `of` is 0.
export type Measure = { count: number; of: number; rate: number | null };

// Target and after value have two denominators: the cases with a valid reply of the expected op, and all cases.
export type TwoDenominators = { whereOpMatches: Measure; overAll: Measure };

export type E1Totals = {
  cases: number;
  valid: Measure;
  target: TwoDenominators;
  afterValue: TwoDenominators;
  duplicateCheck: { all: Measure; duplicateCases: Measure; otherCases: Measure };
  errors: Partial<Record<ModelErrorKind, number>>;
};

export type E1RunScore = { cases: CaseScore[]; totals: E1Totals };

type Rules = { free: ReadonlySet<FreeField>; accept: readonly string[] };

function sameTarget(reply: OneChange, expected: OneChange): boolean {
  switch (expected.op) {
    case "add-question":
      return reply.op === "add-question" && reply.page === expected.page && reply.after === expected.after;
    case "update-question":
      return reply.op === "update-question" && reply.formName === expected.formName && reply.field === expected.field;
    case "add-option":
    case "duplicate":
      return reply.op === expected.op && reply.formName === expected.formName;
  }
}

// The control type of the reply is the expected type, or a type in accept. The match ignores case.
function sameControlType(reply: string, expected: string, rules: Rules): boolean {
  const type = parseControlType(reply);
  if (type === null) return false;
  return [expected, ...rules.accept].some((item) => parseControlType(item) === type);
}

function optionEntry(option: NewOption, freeKey: boolean): string {
  const value = normalizeText(option.value);
  return freeKey ? value : JSON.stringify([option.key, value]);
}

// The options as a set. The order has no effect. A key is compared exactly unless it is free.
function sameOptions(reply: readonly NewOption[], expected: readonly NewOption[], freeKey: boolean): boolean {
  const replySet = new Set(reply.map((option) => optionEntry(option, freeKey)));
  const expectedSet = new Set(expected.map((option) => optionEntry(option, freeKey)));
  return replySet.size === expectedSet.size && [...expectedSet].every((entry) => replySet.has(entry));
}

function sameQuestion(reply: NewQuestion, expected: NewQuestion, rules: Rules): boolean {
  if (!rules.free.has("question.formName") && reply.formName !== expected.formName) return false;
  if (!rules.free.has("question.text") && normalizeText(reply.text) !== normalizeText(expected.text)) return false;
  if (reply.required !== expected.required) return false;
  if (!sameControlType(reply.controlType, expected.controlType, rules)) return false;
  const replyOptions = reply.options ?? [];
  // An accepted YesNo has no options. checkOneChange refuses a YesNo with options, so the reply here has none.
  if (parseControlType(reply.controlType) === "YesNo" && parseControlType(expected.controlType) !== "YesNo") return replyOptions.length === 0;
  return sameOptions(replyOptions, expected.options ?? [], rules.free.has("options.key"));
}

function sameAfterValue(reply: OneChange, expected: OneChange, rules: Rules): boolean {
  switch (expected.op) {
    case "add-question":
      return reply.op === "add-question" && sameQuestion(reply.question, expected.question, rules);
    case "update-question": {
      if (reply.op !== "update-question" || reply.formName !== expected.formName || reply.field !== expected.field) return false;
      if (expected.field === "required") return reply.value === expected.value;
      if (expected.field === "controlType") return typeof reply.value === "string" && sameControlType(reply.value, expected.value, rules);
      return typeof reply.value === "string" && normalizeText(reply.value) === normalizeText(expected.value);
    }
    case "add-option":
      return (
        reply.op === "add-option" &&
        reply.formName === expected.formName &&
        (rules.free.has("option.key") || reply.option.key === expected.option.key) &&
        normalizeText(reply.option.value) === normalizeText(expected.option.value)
      );
    case "duplicate":
      // The op has formName and reason. The README never compares the reason.
      return reply.op === "duplicate" && reply.formName === expected.formName;
  }
}

function expectedChange(c: E1Case): OneChange {
  const parsed = parseOneChange(c.expected);
  if (!parsed.ok) throw new Error("The expected change of a case does not parse.");
  return parsed.change;
}

// Score one reply against its case. A reply that is an error, or that does not parse, is incorrect on every measure.
export function scoreCase(c: E1Case, reply: E1Reply, set: QuestionSet, nameIndex: NameIndex): CaseScore {
  const expected = expectedChange(c);
  const none = { id: c.id, kind: c.kind, valid: false, opMatches: false, target: false, afterValue: false, duplicateCheck: false };
  if ("error" in reply) return { ...none, error: reply.error, issues: [], problems: [] };
  const parsed = parseOneChange(reply.value);
  if (!parsed.ok) return { ...none, issues: parsed.issues, problems: [] };
  const change = parsed.change;
  const problems = checkOneChange(change, set, nameIndex);
  const valid = problems.length === 0;
  const rules: Rules = { free: new Set(c.free ?? []), accept: c.accept?.controlType ?? [] };
  const duplicateCheck = expected.op === "duplicate" ? change.op === "duplicate" && change.formName === expected.formName : change.op !== "duplicate";
  return {
    id: c.id,
    kind: c.kind,
    valid,
    opMatches: valid && change.op === expected.op,
    target: valid && sameTarget(change, expected),
    afterValue: valid && sameAfterValue(change, expected, rules),
    duplicateCheck,
    issues: [],
    problems,
  };
}

function measure(count: number, of: number): Measure {
  return { count, of, rate: of === 0 ? null : count / of };
}

function countOf(scores: readonly CaseScore[], test: (score: CaseScore) => boolean): number {
  return scores.filter(test).length;
}

function twoDenominators(scores: readonly CaseScore[], test: (score: CaseScore) => boolean): TwoDenominators {
  const matched = scores.filter((score) => score.opMatches);
  return { whereOpMatches: measure(countOf(matched, test), matched.length), overAll: measure(countOf(scores, test), scores.length) };
}

export function totalsOf(scores: readonly CaseScore[]): E1Totals {
  const duplicates = scores.filter((score) => score.kind === "duplicate");
  const others = scores.filter((score) => score.kind !== "duplicate");
  const isCorrect = (score: CaseScore) => score.duplicateCheck;
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of scores) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  return {
    cases: scores.length,
    valid: measure(countOf(scores, (score) => score.valid), scores.length),
    target: twoDenominators(scores, (score) => score.target),
    afterValue: twoDenominators(scores, (score) => score.afterValue),
    duplicateCheck: {
      all: measure(countOf(scores, isCorrect), scores.length),
      duplicateCases: measure(countOf(duplicates, isCorrect), duplicates.length),
      otherCases: measure(countOf(others, isCorrect), others.length),
    },
    errors,
  };
}

// Score one run: one reply for each case id. A case with no reply is a broken run, so the function throws.
export function scoreRun(cases: readonly E1Case[], replies: ReadonlyMap<string, E1Reply>, set: QuestionSet, nameIndex: NameIndex): E1RunScore {
  const scores = cases.map((c) => {
    const reply = replies.get(c.id);
    if (reply === undefined) throw new Error("No reply for a case.");
    return scoreCase(c, reply, set, nameIndex);
  });
  return { cases: scores, totals: totalsOf(scores) };
}
