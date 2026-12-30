import { applyChange, type ApplyProblem } from "../../src/domain/change/apply";
import { planCoverage } from "../../src/domain/change/coverage";
import { addedInsurer, withAddedInsurer, type InsurerList } from "../../src/domain/change/insurers";
import {
  normalizeText,
  parseChanges,
  parseOneChange,
  QUOTE_TYPE_FLAGS,
  type LoadedLookups,
  type NewOption,
  type NewPage,
  type NewQuestion,
  type OneChange,
} from "../../src/domain/change/one-change";
import { parseControlType } from "../../src/domain/question-set/control-types";
import type { NameIndex } from "../../src/domain/question-set/names";
// nameIndex stays in the signatures for the callers. applyChange builds the index of each set that it checks.
import type { ParseIssue } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ModelErrorKind } from "../../src/worker/model";

// The E1 scorer. README.md in this folder is the one source of the scoring rules.
// It never calls a model. It compares each reply with the expected change of its case, and counts the totals.

export type FreeField = "question.formName" | "question.text" | "options.key" | "option.key" | "page.questionPageId" | "page";

// One case of cases.json. expected is one change, or for a case of the kind "in-order" a list of changes in order.
// blocked is the problem kind that the expected change gives, for a request that Assist must block, such as a request
// to clear an insurer. README.md, "Valid". anyOrder marks an in-order case whose changes may come in any order, such as
// the changes of "all Yes/No questions". README.md, "A list of changes". previous marks a follow-up case: the request
// and the changes of the previous proposal. The runner sends their record (slice 2a Task 9). README.md, "The case shape".
export type E1Case = {
  id: string;
  kind: string;
  request: string;
  expected: unknown;
  free?: FreeField[];
  // Only in parts.json: another list of changes that is right too.
  other?: unknown[];
  accept?: { controlType: string[] };
  blocked?: ApplyProblem["kind"];
  anyOrder?: boolean;
  previous?: { request: string; changes: unknown[] };
  // Only in parts.json: the first message of a request in two messages. request starts with it, as the chat joins the messages.
  before?: string;
  // Only in parts.json: the reply of the chat between the two messages, when the second message answers a question in it.
  answered?: string;
  // Through the chat only: a reply with no change is right too. question: the chat asks for what is missing. exists: it says that the
  // scheme has it already. Without this field, a question counts as a wrong case.
  goodReply?: { kind: "question" | "exists"; reason: string };
  // Only in parts.json: the proposal of the first message is still open.
  open?: true;
};

// The reply of one run for one case: the structured value (ModelReply.value), or the kind of the ModelError. The value
// is the reply of the model: an object with a list of changes (CHANGES_SCHEMA).
export type E1Reply = { value: unknown } | { error: ModelErrorKind };

// The score of one reply. issues and problems hold identifiers and fixed text only.
// expectedOp is the op of the first expected change. The totals group the cases by it.
// parsed is true when the reply parses with parseChanges, even when checkOneChange finds problems.
// count is true when the reply has as many changes as the case expects.
// opMatches is true when the reply is valid, the count is correct, and the op of each change equals the expected op.
export type CaseScore = {
  id: string;
  kind: string;
  expectedOp: OneChange["op"];
  error?: ModelErrorKind;
  parsed: boolean;
  count: boolean;
  valid: boolean;
  opMatches: boolean;
  target: boolean;
  afterValue: boolean;
  duplicateCheck: boolean;
  issues: ParseIssue[];
  // The problems of the first change that does not apply. "apply-failed" is a failed internal step of applyChange.
  problems: ApplyProblem[];
  // Only for a request that names a kind of question: the matches of the kind in the set that the reply covers
  // (planCoverage in src/domain/change/coverage.ts). An extra measure, not part of the E1 score. README.md, "Coverage".
  coverage?: { covered: number; of: number };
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
  // The coverage of the cases whose request names a kind: the number of such cases, and the covered matches of all
  // of them. README.md, "Coverage".
  coverage: { cases: number; matches: Measure };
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
    case "update-column":
      // The question, the column, and the field, as for update-question.
      return reply.op === "update-column" && reply.formName === expected.formName && reply.column === expected.column && reply.field === expected.field;
    case "add-page":
      // The place of the new page. after: null means the start of the set.
      return reply.op === "add-page" && reply.after === expected.after;
    case "risk-group.set-insurer":
      // The risk group name is an identifier, so its match is exact.
      return reply.op === "risk-group.set-insurer" && reply.riskGroup === expected.riskGroup;
    case "risk-group.clear-insurer":
      return reply.op === "risk-group.clear-insurer" && reply.riskGroup === expected.riskGroup;
    case "scheme.add-insurer":
      // The target is the open scheme, so the op alone is the target.
      return reply.op === "scheme.add-insurer";
    case "not-scheme-edit":
      // The request has no target in the set, so the op alone is the target.
      return reply.op === "not-scheme-edit";
    case "change-system-id":
      // The question and the column. parseOneChange does not read this op yet (slice 15 Task 5), so no case has it.
      return reply.op === "change-system-id" && reply.formName === expected.formName && reply.column === expected.column;
    case "change-system-ids":
      // Code makes the group from the changes of a reply. The model never gives it, so no case has it.
      return false;
  }
}

// An insurer name as code matches it (resolveInsurer in src/domain/change/insurers.ts): trim it and fold the case.
function insurerKey(name: string): string {
  return name.trim().toLowerCase();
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
    case "update-column": {
      if (reply.op !== "update-column" || reply.formName !== expected.formName || reply.column !== expected.column || reply.field !== expected.field) return false;
      // required and the quote-type flags hold true or false.
      if (typeof expected.value === "boolean") return reply.value === expected.value;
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
    case "risk-group.set-insurer":
      // The after value also needs the target, as for update-question.
      return reply.op === "risk-group.set-insurer" && reply.riskGroup === expected.riskGroup && insurerKey(reply.insurerName) === insurerKey(expected.insurerName);
    case "risk-group.clear-insurer":
      // The op has only riskGroup.
      return reply.op === "risk-group.clear-insurer" && reply.riskGroup === expected.riskGroup;
    case "scheme.add-insurer":
      return reply.op === "scheme.add-insurer" && insurerKey(reply.insurerName) === insurerKey(expected.insurerName);
    case "not-scheme-edit":
      // The after value is the reason, from the closed list.
      return reply.op === "not-scheme-edit" && reply.reason === expected.reason;
    case "change-system-id":
      // A system id is an identifier, so its match is exact.
      return reply.op === "change-system-id" && reply.formName === expected.formName && reply.column === expected.column && reply.newName === expected.newName;
    case "change-system-ids":
      // Code makes the group from the changes of a reply. The model never gives it, so no case has it.
      return false;
  }
}

function expectedItem(json: unknown): OneChange {
  const parsed = parseOneChange(json);
  if (!parsed.ok) throw new Error("The expected change of a case does not parse.");
  return parsed.change;
}

// The expected changes of a case, in order. A case with one expected change gives a list of one.
function expectedChanges(c: E1Case): OneChange[] {
  const list = Array.isArray(c.expected) ? c.expected : [c.expected];
  if (list.length === 0) throw new Error("A case expects no change.");
  return list.map(expectedItem);
}

// The reply of the model that holds the expected changes of the case. The tests give it as a correct reply.
export function expectedReply(c: E1Case): { changes: unknown[] } {
  return { changes: Array.isArray(c.expected) ? [...c.expected] : [c.expected] };
}

// The identifiers that earlier changes of the list added: the expected id and the id of the reply, for a free page id
// or a free form name. A later expected change that names an added page or question is compared through this map.
type Renames = Map<string, string>;

function rename(id: string, renames: Renames): string {
  return renames.get(id) ?? id;
}

// The expected change, with each page id and form name that an earlier change added given as the reply named it.
function renamed(expected: OneChange, renames: Renames): OneChange {
  if (renames.size === 0) return expected;
  switch (expected.op) {
    case "add-question":
      return { ...expected, page: rename(expected.page, renames), after: expected.after === null ? null : rename(expected.after, renames) };
    case "add-page":
      return { ...expected, after: expected.after === null ? null : rename(expected.after, renames) };
    case "risk-group.set-insurer":
    case "risk-group.clear-insurer":
    case "scheme.add-insurer":
    case "not-scheme-edit":
    case "change-system-ids":
      // No change in the list adds a risk group, and an insurer name and a reason are not renamed. The model never gives
      // a group of system id changes.
      return expected;
    default:
      return { ...expected, formName: rename(expected.formName, renames) };
  }
}

// After a change of the list, record the id that the reply gave to a page or a question that the change adds.
function recordRename(reply: OneChange, expected: OneChange, renames: Renames): void {
  if (reply.op === "add-page" && expected.op === "add-page") renames.set(expected.page.questionPageId, reply.page.questionPageId);
  if (reply.op === "add-question" && expected.op === "add-question") renames.set(expected.question.formName, reply.question.formName);
}

// The scheme's insurer list after a change that applies. An add of an insurer adds the account insurer that it names,
// so a later change of the list can set it on a risk group (plan Task 25). In the browser, the later proposal reads the
// scheme's insurers again after the add. Any other change keeps the list.
export function nextInsurers(change: OneChange, insurers: InsurerList, accountInsurers: InsurerList): InsurerList {
  if (change.op !== "scheme.add-insurer") return insurers;
  const insurer = addedInsurer(change.insurerName, accountInsurers);
  return insurer === undefined ? insurers : withAddedInsurer(insurers, insurer);
}

// The problems of the first change of the list that does not apply. Each change is checked on the set and the scheme's
// insurer list after the changes before it, so a change can name a page or a question that an earlier change adds, or
// an insurer that an earlier change adds to the scheme. applyChange runs checkOneChange on that set.
function listProblems(changes: readonly OneChange[], set: QuestionSet, lookups: LoadedLookups, insurers: InsurerList, accountInsurers: InsurerList): ApplyProblem[] {
  let current = set;
  let schemeInsurers = insurers;
  for (const change of changes) {
    const applied = applyChange(current, change, lookups, schemeInsurers, accountInsurers);
    if (!applied.ok) return applied.problems;
    current = applied.set;
    schemeInsurers = nextInsurers(change, schemeInsurers, accountInsurers);
  }
  return [];
}

// The duplicate check of a list. For a case that expects a duplicate: the count is correct, and each change is a
// duplicate of the expected question where the case expects one, and is not a duplicate elsewhere. For any other
// case: no change of the reply is a duplicate. For one change, this is the rule of README.md.
function duplicateCheckOf(changes: readonly OneChange[], expected: readonly OneChange[]): boolean {
  if (!expected.some((item) => item.op === "duplicate")) return changes.every((change) => change.op !== "duplicate");
  if (changes.length !== expected.length) return false;
  return expected.every((item, index) => {
    const change = changes[index];
    if (change === undefined) return false;
    return item.op === "duplicate" ? change.op === "duplicate" && change.formName === item.formName : change.op !== "duplicate";
  });
}

// The changes of the reply in the order of the expected changes, for an anyOrder case with the right count. Each
// expected change takes the first unused change of the reply with the same target. An expected change with no such
// change gets undefined, so the case is wrong on op, target, and after value. README.md, "A list of changes".
function inExpectedOrder(changes: readonly OneChange[], expected: readonly OneChange[]): (OneChange | undefined)[] {
  const unused = [...changes];
  return expected.map((item) => {
    const index = unused.findIndex((change) => sameTarget(change, item));
    return index < 0 ? undefined : unused.splice(index, 1)[0];
  });
}

// The coverage of a reply, or undefined when the request names no kind. A reply that does not parse covers nothing.
function coverageOf(c: E1Case, set: QuestionSet, changes: readonly OneChange[]): { covered: number; of: number } | undefined {
  const statement = planCoverage(set, c.request, changes);
  if (statement === undefined) return undefined;
  return { covered: statement.entries.filter((entry) => entry.covered).length, of: statement.entries.length };
}

function withCoverage<T extends object>(score: T, coverage: { covered: number; of: number } | undefined): T & { coverage?: { covered: number; of: number } } {
  return coverage === undefined ? score : { ...score, coverage };
}

// Score one reply against its case. A reply that is an error, or that does not parse, is incorrect on every measure.
// lookups holds the ids of the E1 lookups (lookupIds of lookups.json), insurers the E1 insurer list of the scheme
// (insurers.json), and accountInsurers the E1 insurer list of the account (account-insurers.json), which
// checkOneChange takes.
// A list scores the count first. Then target and after value compare each change with the expected change at the same
// place, in order. README.md, "A list of changes".
// With other in the case, a reply that is right against it gets that score.
export function scoreCase(...[c, ...rest]: Parameters<typeof scoreExpected>): CaseScore {
  const score = scoreExpected(c, ...rest);
  if (c.other === undefined || (score.count && score.target && score.afterValue)) return score;
  const second = scoreExpected({ ...c, expected: c.other }, ...rest);
  return second.count && second.target && second.afterValue ? second : score;
}

function scoreExpected(
  c: E1Case,
  reply: E1Reply,
  set: QuestionSet,
  _nameIndex: NameIndex,
  lookups: LoadedLookups,
  insurers: InsurerList,
  accountInsurers: InsurerList,
): CaseScore {
  const expected = expectedChanges(c);
  // expectedChanges gives at least one change.
  const expectedOp = expected[0].op;
  const none = { id: c.id, kind: c.kind, expectedOp, parsed: false, count: false, valid: false, opMatches: false, target: false, afterValue: false, duplicateCheck: false };
  if ("error" in reply) return withCoverage({ ...none, error: reply.error, issues: [], problems: [] }, coverageOf(c, set, []));
  const parsed = parseChanges(reply.value);
  if (!parsed.ok) return withCoverage({ ...none, issues: parsed.issues, problems: [] }, coverageOf(c, set, []));
  const changes = parsed.changes;
  const problems = listProblems(changes, set, lookups, insurers, accountInsurers);
  // A blocked case is valid when each problem is the problem of the case, so the proposal shows that blocking issue.
  const valid = c.blocked === undefined ? problems.length === 0 : problems.length > 0 && problems.every((problem) => problem.kind === c.blocked);
  const count = changes.length === expected.length;
  const rules: Rules = { free: new Set(c.free ?? []), accept: c.accept?.controlType ?? [] };
  const renames: Renames = new Map();
  let ops = count;
  let target = count;
  let afterValue = count;
  if (count) {
    const compared = c.anyOrder === true ? inExpectedOrder(changes, expected) : changes;
    compared.forEach((change, index) => {
      const item = expected[index];
      if (item === undefined) return;
      if (change === undefined) {
        ops = target = afterValue = false;
        return;
      }
      const named = renamed(item, renames);
      // With "page" free, the request names no page of the set, so any page that exists is right. valid checks that it exists.
      const anyPlace = rules.free.has("page");
      // A question on a page that the list adds must be on that page.
      const isOnNew = item.op === "add-question" && renames.has(item.page);
      const want =
        anyPlace && !isOnNew && named.op === "add-question" && change.op === "add-question"
          ? { ...named, page: change.page, after: change.after }
          : anyPlace && named.op === "add-page" && change.op === "add-page"
            ? { ...named, after: change.after }
            : named;
      ops &&= change.op === want.op;
      target &&= sameTarget(change, want);
      afterValue &&= sameAfterValue(change, want, rules);
      recordRename(change, item, renames);
    });
  }
  const score = {
    id: c.id,
    kind: c.kind,
    expectedOp,
    parsed: true,
    count,
    valid,
    opMatches: valid && ops,
    target: valid && target,
    afterValue: valid && afterValue,
    duplicateCheck: duplicateCheckOf(changes, expected),
    issues: [],
    problems,
  };
  return withCoverage(score, coverageOf(c, set, changes));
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
    coverage: coverageTotals(scores),
  };
}

function coverageTotals(scores: readonly CaseScore[]): E1Totals["coverage"] {
  const measured = scores.flatMap((score) => (score.coverage === undefined ? [] : [score.coverage]));
  const sum = (pick: (item: { covered: number; of: number }) => number) => measured.reduce((total, item) => total + pick(item), 0);
  return { cases: measured.length, matches: measure(sum((item) => item.covered), sum((item) => item.of)) };
}

// Check that the run has exactly one reply for each case id. A broken run is a broken rule, so the function throws.
function checkRunInput(cases: readonly E1Case[], replies: ReadonlyMap<string, E1Reply>): void {
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("A case id repeats.");
  if (replies.size !== cases.length) throw new Error("The number of replies is not the number of cases.");
  for (const id of replies.keys()) if (!ids.has(id)) throw new Error("A reply id is not a case id.");
}

// Score one run: one reply for each case id.
export function scoreRun(
  cases: readonly E1Case[],
  replies: ReadonlyMap<string, E1Reply>,
  set: QuestionSet,
  nameIndex: NameIndex,
  lookups: LoadedLookups,
  insurers: InsurerList,
  accountInsurers: InsurerList,
): E1RunScore {
  checkRunInput(cases, replies);
  const scores = cases.map((c) => {
    const reply = replies.get(c.id);
    // checkRunInput makes sure that each case has a reply.
    if (reply === undefined) throw new Error("A case has no reply.");
    return scoreCase(c, reply, set, nameIndex, lookups, insurers, accountInsurers);
  });
  return { cases: scores, totals: totalsOf(scores) };
}
