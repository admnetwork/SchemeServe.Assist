import {
  checkOneChange,
  normalizeText,
  parseOneChange,
  QUOTE_TYPE_FLAGS,
  type ChangeProblem,
  type LoadedLookups,
  type NewOption,
  type NewPage,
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

export type FreeField = "question.formName" | "question.text" | "options.key" | "option.key" | "page.questionPageId";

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
// expectedOp is the op of the expected change. The totals group the cases by it.
// parsed is true when the reply parses with parseOneChange, even when checkOneChange finds problems.
// opMatches is true when the reply is valid and its op equals the expected op.
export type CaseScore = {
  id: string;
  kind: string;
  expectedOp: OneChange["op"];
  error?: ModelErrorKind;
  parsed: boolean;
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

// The duplicate check has two denominators: the cases with a reply that parses, and all cases.
export type ParsedDenominators = { whereParsed: Measure; overAll: Measure };

// The totals of one case group: the cases whose id has the same prefix, such as e1-lookup.
export type GroupTotals = { cases: number; valid: Measure; target: TwoDenominators; afterValue: TwoDenominators };

export type E1Totals = {
  cases: number;
  valid: Measure;
  target: TwoDenominators;
  afterValue: TwoDenominators;
  duplicateCheck: { all: ParsedDenominators; duplicateCases: ParsedDenominators; otherCases: ParsedDenominators };
  errors: Partial<Record<ModelErrorKind, number>>;
  // The totals of each case group, by the id prefix. The E1 checkpoint needs the valid rate of each kind of change.
  groups: Record<string, GroupTotals>;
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
    case "remove-question":
    case "duplicate":
      return reply.op === expected.op && reply.formName === expected.formName;
    case "update-option":
      // The key names the option, so it is part of the target.
      return reply.op === "update-option" && reply.formName === expected.formName && reply.key === expected.key;
    case "add-page":
      // The place of the new page. after: null means the start of the set.
      return reply.op === "add-page" && reply.after === expected.after;
  }
}

// The fields of a new page: the id exactly unless it is free, the title and the short title as text, and the flags.
function samePage(reply: NewPage, expected: NewPage, rules: Rules): boolean {
  if (!rules.free.has("page.questionPageId") && reply.questionPageId !== expected.questionPageId) return false;
  if (normalizeText(reply.pageTitle) !== normalizeText(expected.pageTitle)) return false;
  if (normalizeText(reply.stubTitle) !== normalizeText(expected.stubTitle)) return false;
  // A flag that a page leaves out is true.
  return QUOTE_TYPE_FLAGS.every((flag) => (reply[flag] ?? true) === (expected[flag] ?? true));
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
  // A flag that a question leaves out is true.
  if (QUOTE_TYPE_FLAGS.some((flag) => (reply[flag] ?? true) !== (expected[flag] ?? true))) return false;
  // A lookup id is an identifier, so its match is exact.
  if (reply.fileLookup !== expected.fileLookup) return false;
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
      // required and the quote-type flags hold true or false.
      if (typeof expected.value === "boolean") return reply.value === expected.value;
      if (expected.field === "controlType") {
        const fileLookup = reply.field === "controlType" ? reply.fileLookup : undefined;
        return typeof reply.value === "string" && sameControlType(reply.value, expected.value, rules) && fileLookup === expected.fileLookup;
      }
      // A lookup id is an identifier, so its match is exact.
      if (expected.field === "fileLookup") return reply.value === expected.value;
      return typeof reply.value === "string" && normalizeText(reply.value) === normalizeText(expected.value);
    }
    case "add-option":
      return (
        reply.op === "add-option" &&
        reply.formName === expected.formName &&
        (rules.free.has("option.key") || reply.option.key === expected.option.key) &&
        normalizeText(reply.option.value) === normalizeText(expected.option.value)
      );
    case "update-option":
      return reply.op === "update-option" && reply.formName === expected.formName && reply.key === expected.key && normalizeText(reply.value) === normalizeText(expected.value);
    case "remove-question":
      // The op has only formName.
      return reply.op === "remove-question" && reply.formName === expected.formName;
    case "duplicate":
      // The op has formName and reason. The README never compares the reason.
      return reply.op === "duplicate" && reply.formName === expected.formName;
    case "add-page":
      // As for add-question, the after value does not compare the place.
      return reply.op === "add-page" && samePage(reply.page, expected.page, rules);
  }
}

function expectedChange(c: E1Case): OneChange {
  const parsed = parseOneChange(c.expected);
  if (!parsed.ok) throw new Error("The expected change of a case does not parse.");
  return parsed.change;
}

// Score one reply against its case. A reply that is an error, or that does not parse, is incorrect on every measure.
// lookups holds the ids of the E1 lookups (lookupIds of lookups.json), which checkOneChange takes.
export function scoreCase(c: E1Case, reply: E1Reply, set: QuestionSet, nameIndex: NameIndex, lookups: LoadedLookups): CaseScore {
  const expected = expectedChange(c);
  const none = { id: c.id, kind: c.kind, expectedOp: expected.op, parsed: false, valid: false, opMatches: false, target: false, afterValue: false, duplicateCheck: false };
  if ("error" in reply) return { ...none, error: reply.error, issues: [], problems: [] };
  const parsed = parseOneChange(reply.value);
  if (!parsed.ok) return { ...none, issues: parsed.issues, problems: [] };
  const change = parsed.change;
  const problems = checkOneChange(change, set, nameIndex, lookups);
  const valid = problems.length === 0;
  const rules: Rules = { free: new Set(c.free ?? []), accept: c.accept?.controlType ?? [] };
  const duplicateCheck = expected.op === "duplicate" ? change.op === "duplicate" && change.formName === expected.formName : change.op !== "duplicate";
  return {
    id: c.id,
    kind: c.kind,
    expectedOp: expected.op,
    parsed: true,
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

// A reply with no parsed op (an error, or a reply that does not parse) counts only in the overAll denominator.
function duplicateDenominators(scores: readonly CaseScore[]): ParsedDenominators {
  const isCorrect = (score: CaseScore) => score.duplicateCheck;
  const parsed = scores.filter((score) => score.parsed);
  return { whereParsed: measure(countOf(parsed, isCorrect), parsed.length), overAll: measure(countOf(scores, isCorrect), scores.length) };
}

// The group of a case: its id less the final "-" and number. "e1-update-option-02" is in "e1-update-option".
export function groupOf(id: string): string {
  return id.replace(/-\d+$/, "");
}

function groupTotals(scores: readonly CaseScore[]): Record<string, GroupTotals> {
  const groups = new Map<string, CaseScore[]>();
  for (const score of scores) groups.set(groupOf(score.id), [...(groups.get(groupOf(score.id)) ?? []), score]);
  return Object.fromEntries(
    [...groups].map(([group, list]) => [
      group,
      {
        cases: list.length,
        valid: measure(countOf(list, (score) => score.valid), list.length),
        target: twoDenominators(list, (score) => score.target),
        afterValue: twoDenominators(list, (score) => score.afterValue),
      },
    ]),
  );
}

export function totalsOf(scores: readonly CaseScore[]): E1Totals {
  const duplicates = scores.filter((score) => score.expectedOp === "duplicate");
  const others = scores.filter((score) => score.expectedOp !== "duplicate");
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of scores) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  return {
    cases: scores.length,
    valid: measure(countOf(scores, (score) => score.valid), scores.length),
    target: twoDenominators(scores, (score) => score.target),
    afterValue: twoDenominators(scores, (score) => score.afterValue),
    duplicateCheck: {
      all: duplicateDenominators(scores),
      duplicateCases: duplicateDenominators(duplicates),
      otherCases: duplicateDenominators(others),
    },
    errors,
    groups: groupTotals(scores),
  };
}

// Check that the run has exactly one reply for each case id. A broken run is a broken rule, so the function throws.
function checkRunInput(cases: readonly E1Case[], replies: ReadonlyMap<string, E1Reply>): void {
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("A case id repeats.");
  if (replies.size !== cases.length) throw new Error("The number of replies is not the number of cases.");
  for (const id of replies.keys()) if (!ids.has(id)) throw new Error("A reply id is not a case id.");
}

// Score one run: one reply for each case id.
export function scoreRun(cases: readonly E1Case[], replies: ReadonlyMap<string, E1Reply>, set: QuestionSet, nameIndex: NameIndex, lookups: LoadedLookups): E1RunScore {
  checkRunInput(cases, replies);
  const scores = cases.map((c) => {
    const reply = replies.get(c.id);
    // checkRunInput makes sure that each case has a reply.
    if (reply === undefined) throw new Error("A case has no reply.");
    return scoreCase(c, reply, set, nameIndex, lookups);
  });
  return { cases: scores, totals: totalsOf(scores) };
}
