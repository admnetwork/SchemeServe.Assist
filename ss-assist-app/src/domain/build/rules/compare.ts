import { isNumberControl } from "../../ingest/check-mapping";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl, listAnswers, type Control } from "../spec-conditions";
import type { MatchedResult, MatchedUnit } from "./match";
import { referenceOf, type RuleSource } from "./record";
import { checkResult, type CheckedResult, type RuleTest } from "./result";
import { shownWhen, type ShownWhen } from "./shown-when";

// The compare of the units of a specification (slice 18 Task 7). It finds results that are the same and results that disagree, so that the
// review of Task 8 can show one item for two sources, and ask the person about the others. It compares the checked results, not the words
// of the model. The one exception is the text of a warning, because that text is the question that the broker sees.
//
// The same: two results with the same action, endorsement, and insurer that are true for the same answers. They become one item.
// - The order of the conditions, the answers, and the entries has no effect. "is No" is the same as "is-not Yes".
// - A condition that a trigger already needs to show another question of the rule has no effect. The item takes the rules of the source
//   that has it, because a hidden question can keep an old answer.
// - Different levels, or an exception in "untested", do not make two items. The person decides about them in the one item.
// - A result with no condition is never the same as another one, because code has nothing to compare.
//
// Pairs that the person decides about. Code never leaves out one of the two:
// - conflict: one refers and the other declines for the same answer. A decline with a stricter limit than the referral is not a conflict,
//   such as "refer over 50, decline over 75".
// - limits: two units give the same action, with the same level or with none, but with another limit.
// - maybe-same: code cannot prove that the two are the same. Examples: "over 30" and "31 or more", a condition on a question that possibly
//   controls the other one, one trigger with two warning texts, and one endorsement with two wordings.
//
// Not detected:
// - A conflict in a result with no condition, such as for a question that the build does not have. Its item has isCompared false, and its
//   untested text already needs a decision. When the person adds the question and the match runs again, the compare can find the conflict.
// - A conflict between two different questions, or between two rules that each test a question that the other one does not. A case can
//   match both rules, but code cannot know that they are about the same risk.
// - Two results of the same action when the answers of one contain the answers of the other, with no other limit.
// - A result with a fault. It has no checked form.

// id is the same for the same unit, quote, and kind. So Task 8 can keep a choice of the person when the results of another unit change.
export type ItemSource = { id: string; unitId: string; result: CheckedResult; reference: string | null };

// One item of the review. ruleItems (record.ts) takes the items as they are.
// - id: the id of the first source.
// - result, reference: those of the first source that gives an authority level, or else of the first source.
// - levels: the different authority levels of the sources. More than one needs a decision.
// - untested: the different texts of the sources about what no condition tests. Each one needs a decision.
// - needsDecision: true for more than one level, for an untested text, and for an item of a pair.
export type ComparedItem = RuleSource & { id: string; insurerId: number; sources: ItemSource[]; levels: number[]; untested: string[]; isCompared: boolean; needsDecision: boolean };
export type ItemPair = { kind: "conflict" | "limits" | "maybe-same"; itemIds: [string, string] };

// units has each unit one time, also a unit with no result, so that the counts of the review add up.
export type Comparison = { items: ComparedItem[]; pairs: ItemPair[]; units: { unitId: string; itemIds: string[] }[] };

// set is the set that checked the results. insurers has the choice of the person by the id of a source. No choice means any insurer.
export type CompareOptions = { set: QuestionSet; insurers?: ReadonlyMap<string, number> };

// The numbers that make a condition true. not has the numbers between the limits that do not.
type Range = { low: number; hasLow: boolean; high: number; hasHigh: boolean; not: number[]; isWhole: boolean };
// The answers that make a condition true: a range, or a sorted list of options.
type Answers = Range | string[];
// name is the form name of the question. A case must match each part of a rule.
type Part = { name: string; answers: Answers };
type Parts = ReadonlyMap<string, Part>;

const isRange = (answers: Answers): answers is Range => !Array.isArray(answers);
const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
const subjectOf = (test: RuleTest) => `${test.measure} ${nameOf(test)}`;
const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];

function rangeOf(tests: readonly RuleTest[], isWhole: boolean): Range {
  const range: Range = { low: -Infinity, hasLow: false, high: Infinity, hasHigh: false, not: [], isWhole };
  const atLeast = (limit: number, has: boolean) => void ((limit > range.low || (limit === range.low && !has)) && Object.assign(range, { low: limit, hasLow: has }));
  const atMost = (limit: number, has: boolean) => void ((limit < range.high || (limit === range.high && !has)) && Object.assign(range, { high: limit, hasHigh: has }));
  for (const { operator, testValue } of tests) {
    // The test for an empty answer comes from code (result.ts), and it is there for each operator that needs it.
    if (testValue === "") continue;
    const limit = Number(testValue);
    if (operator === "Equal_To" || operator === "Greater_Than_Or_EqualTo") atLeast(limit, true);
    if (operator === "Equal_To" || operator === "Less_Than_Or_Equal_To") atMost(limit, true);
    if (operator === "Greater_Than") atLeast(limit, false);
    if (operator === "Less_Than") atMost(limit, false);
    if (operator === "Not_Equal_To") range.not.push(limit);
  }
  return { ...range, not: unique(range.not).sort((a, b) => a - b) };
}

// The same range for whole numbers: "over 30" is "31 or more".
function wholeRange(range: Range): Range {
  const low = range.hasLow ? Math.ceil(range.low) : Math.floor(range.low) + 1;
  const high = range.hasHigh ? Math.floor(range.high) : Math.ceil(range.high) - 1;
  return { ...range, low, hasLow: Number.isFinite(low), high, hasHigh: Number.isFinite(high) };
}

const holds = ({ low, hasLow, high, hasHigh, not }: Range, value: number) => (value > low || (hasLow && value === low)) && (value < high || (hasHigh && value === high)) && !not.includes(value);

function overlaps(a: Answers, b: Answers): boolean {
  if (!isRange(a) || !isRange(b)) return !isRange(a) && !isRange(b) && a.some((answer) => b.includes(answer));
  const [low, high] = [Math.max(a.low, b.low), Math.min(a.high, b.high)];
  return low < high || (low === high && holds(a, low) && holds(b, low));
}

// True when each answer of a is also an answer of b.
function isInside(a: Answers, b: Answers): boolean {
  if (!isRange(a) || !isRange(b)) return !isRange(a) && !isRange(b) && a.every((answer) => b.includes(answer));
  const fitsLow = a.low > b.low || (a.low === b.low && (b.hasLow || !a.hasLow));
  const fitsHigh = a.high < b.high || (a.high === b.high && (b.hasHigh || !a.hasHigh));
  return fitsLow && fitsHigh && b.not.every((value) => !holds(a, value));
}

const isSame = (a: Answers, b: Answers) => isInside(a, b) && isInside(b, a);

const keyOfAnswers = (answers: Answers) => (isRange(answers) ? [String(answers.low), answers.hasLow, String(answers.high), answers.hasHigh, answers.not] : answers);
const keyOf = (parts: Parts) => JSON.stringify([...parts].map(([subject, { answers }]) => [subject, keyOfAnswers(answers)]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)));
const keyOfAll = (rules: readonly Parts[]) => JSON.stringify(unique(rules.map(keyOf)).sort());

// Joins the rules that differ only in the options of one question, so "is A or B" is one rule, as "is-not C" is.
function joinOptions(rules: readonly Parts[]): Parts[] {
  const subjects = unique(rules.flatMap((parts) => [...parts].flatMap(([subject, { answers }]) => (isRange(answers) ? [] : [subject])))).sort();
  return subjects.reduce<Parts[]>((list, subject) => {
    const joined = new Map<string, Parts>();
    for (const parts of list) {
      const part = parts.get(subject);
      const key = `${part !== undefined} ${keyOf(new Map([...parts].filter(([other]) => other !== subject)))}`;
      const same = joined.get(key)?.get(subject);
      const options = [...((same?.answers ?? []) as string[]), ...((part?.answers ?? []) as string[])];
      joined.set(key, part === undefined ? parts : new Map([...parts, [subject, { ...part, answers: unique(options).sort() }]]));
    }
    return [...joined.values()];
  }, [...rules]);
}

// Reads the rules of the results as answers, with the triggers of the set.
function readerOf(set: QuestionSet) {
  const controls = controlsOf(set);
  const shown = shownWhen(set);
  const byName = new Map(controls.map((control) => [control.name, control]));

  function answersOf(tests: readonly RuleTest[]): Answers {
    const [{ measure }, name] = [tests[0]!, nameOf(tests[0]!)];
    const control = byName.get(name);
    if (control === undefined) throw new Error(`The question set has no question "${name}".`);
    const { field } = control;
    if (measure === "row-count") return wholeRange(rangeOf(tests, true));
    const type = parseControlType(field.controlType);
    if (measure === "total" || isNumberControl(field.controlType)) return rangeOf(tests, type === "Number");
    // A box with no tick has an empty answer.
    const options = type === "CheckBox" ? ["", "checked"] : listAnswers(field, []).options;
    return unique(options).filter((option) => tests.every(({ operator, testValue }) => (option === testValue) === (operator === "Equal_To"))).sort();
  }

  function partsOf(tests: readonly RuleTest[]): Parts {
    const subjects = unique(tests.map(subjectOf));
    return new Map(subjects.map((subject) => {
      const own = tests.filter((test) => subjectOf(test) === subject);
      return [subject, { name: nameOf(own[0]!), answers: answersOf(own) }];
    }));
  }

  // The triggers of a question: its own, those of its table, and those of its page.
  function triggersOf(name: string): ShownWhen[] {
    const control: Control | undefined = byName.get(name);
    const names = [name, control?.table?.formName, control?.page.questionPageId];
    return shown.filter((trigger) => names.includes(trigger.name));
  }

  // The answers that a condition of a trigger needs, or null when a result cannot have such a condition.
  const conditions = new Map<string, [string, Part] | null>();
  function conditionOf({ question, test, answer }: ShownWhen["anyOf"][number][number]): [string, Part] | null {
    const key = JSON.stringify([question, test, answer]);
    const known = conditions.get(key);
    if (known !== undefined) return known;
    const asked = { question, measure: "answer" as const, test: test as "is", answers: [answer] };
    const read = test === "cannot-write" ? null : checkResult({ unitId: "", kind: "warning", anyOf: [[asked]], reason: "Trigger", authorityLevel: null, endorsement: null, untested: null }, { set, endorsements: [] });
    const found = read?.ok === true ? ([...partsOf(read.result.rules[0]!)][0] ?? null) : null;
    conditions.set(key, found);
    return found;
  }

  // True when the question with the name shows only for these answers. A trigger can need a question that has its own trigger.
  function isNeeded([subject, part]: [string, Part], name: string, seen: readonly string[] = []): boolean {
    if (seen.includes(name)) return false;
    return triggersOf(name).some(({ action, anyOf }) =>
      action === "show" && anyOf.every((entry) =>
        entry.some((condition) => {
          const own = conditionOf(condition);
          return own !== null && ((own[0] === subject && isInside(own[1].answers, part.answers)) || isNeeded([subject, part], own[1].name, [...seen, name]));
        }),
      ),
    );
  }

  // True when a trigger of the question reads the other question, in any way.
  function isControlled(name: string, by: string, seen: readonly string[] = []): boolean {
    if (seen.includes(name)) return false;
    const names = unique(triggersOf(name).flatMap(({ anyOf }) => anyOf.flat()).map(({ question }) => findControl(controls, question)?.name ?? question));
    return names.includes(by) || names.some((next) => isControlled(next, by, [...seen, name]));
  }

  // The parts that no other part makes unnecessary. One part always stays.
  function without(parts: Parts, isExtra: (part: [string, Part], name: string) => boolean): Parts {
    const kept = new Map([...parts].sort(([a], [b]) => (a < b ? -1 : 1)));
    for (const part of [...kept]) if ([...kept].some(([subject, { name }]) => subject !== part[0] && isExtra(part, name))) kept.delete(part[0]);
    return kept;
  }

  const once = (rules: readonly Parts[]) => [...new Map(rules.map((parts) => [keyOf(parts), parts])).values()];
  return {
    // The rules as answers, with no condition that a trigger already needs.
    rulesOf(result: CheckedResult): Parts[] {
      const rules = joinOptions(once(result.rules.map(partsOf)));
      return joinOptions(once(rules.map((parts) => without(parts, isNeeded))));
    },
    withoutControllers: (rules: readonly Parts[]) => joinOptions(once(rules.map((parts) => without(parts, ([, { name: by }], name) => isControlled(name, by))))),
  };
}

// True for a referral and a decline that a case can match together, about the same questions, with no stricter limit in the decline.
function isConflict(refer: Parts, decline: Parts): boolean {
  const shared = [...refer.keys()].filter((subject) => decline.has(subject));
  if (shared.length === 0 || shared.length < Math.min(refer.size, decline.size)) return false;
  const answersOf = (subject: string) => [refer.get(subject)?.answers, decline.get(subject)!.answers] as const;
  if (!shared.every((subject) => overlaps(refer.get(subject)!.answers, decline.get(subject)!.answers))) return false;
  const limits = [...decline.keys()].filter((subject) => isRange(decline.get(subject)!.answers)).map(answersOf);
  const isStricter = limits.every(([own, other]) => own === undefined || isInside(other, own)) && limits.some(([own, other]) => own === undefined || !isSame(own, other));
  return !isStricter;
}

// True for two rules that differ only in their limits, when a case can match both.
function hasOtherLimit(a: Parts, b: Parts): boolean {
  if (a.size !== b.size || ![...a.keys()].every((subject) => b.has(subject))) return false;
  const both = [...a].map(([subject, { answers }]) => [answers, b.get(subject)!.answers] as const);
  const other = both.filter(([own, answers]) => !isSame(own, answers));
  return other.length > 0 && other.every(([own, answers]) => isRange(own) && overlaps(own, answers));
}

const plain = (text: string | null) => (text ?? "").trim().toLowerCase().replace(/\s+/g, " ");

type Read = { source: ItemSource; insurerId: number; rules: Parts[] };
type Group = { item: ComparedItem; reads: Read[]; rules: Parts[] };

// The source with the most conditions in each rule. The sources of an item differ only in conditions that a trigger already needs.
function fullRules(reads: readonly Read[]): RuleTest[][] {
  const sizeOf = ({ source: { result }, rules }: Read) => {
    const subjects = (tests: readonly RuleTest[]) => unique(tests.map(subjectOf)).length;
    return rules.length === 0 ? 0 : Math.min(...result.rules.map(subjects));
  };
  return reads.reduce((best, read) => (sizeOf(read) > sizeOf(best) ? read : best)).source.result.rules;
}

function groupOf(reads: Read[]): Group {
  const results = reads.map(({ source }) => source.result);
  const levels = unique(results.flatMap(({ authorityLevel }) => authorityLevel ?? []));
  const untested = unique(results.flatMap((result) => result.untested ?? []));
  const { source: main, insurerId, rules } = reads.find(({ source }) => source.result.authorityLevel !== null) ?? reads[0]!;
  const item: ComparedItem = {
    id: reads[0]!.source.id,
    result: { ...main.result, rules: fullRules(reads), untested: main.result.untested ?? untested[0] ?? null },
    reference: main.reference,
    insurerId,
    sources: reads.map(({ source }) => source),
    levels,
    untested,
    isCompared: rules.length > 0,
    needsDecision: levels.length > 1 || untested.length > 0,
  };
  return { item, reads, rules };
}

function sourcesOf(units: readonly ComparedUnit[]): ItemSource[] {
  const seen = new Map<string, number>();
  return units.flatMap(({ unit, results }) =>
    results.map(({ result, quote }) => {
      const id = `${unit.id}:${result.kind}:${quote.start}-${quote.end}`;
      const count = (seen.get(id) ?? 0) + 1;
      seen.set(id, count);
      return { id: count === 1 ? id : `${id}:${count}`, unitId: unit.id, result, reference: referenceOf(unit) };
    }),
  );
}

// A unit of matchedUnits (match.ts). Only its checked results take part in the compare.
export type ComparedUnit = Pick<MatchedUnit, "unit"> & { results: readonly Pick<MatchedResult, "result" | "quote">[] };

// The items are in the order of their first source.
export function compareUnits(units: readonly ComparedUnit[], { set, insurers }: CompareOptions): Comparison {
  const reader = readerOf(set);
  const reads = sourcesOf(units).map((source): Read => ({ source, insurerId: insurers?.get(source.id) ?? 0, rules: reader.rulesOf(source.result) }));
  const byKey = new Map<string, Read[]>();
  for (const read of reads) {
    const { kind, endorsement, reason } = read.source.result;
    const key = read.rules.length === 0 ? read.source.id : JSON.stringify([kind, endorsement, read.insurerId, kind === "warning" ? plain(reason) : null, keyOfAll(read.rules)]);
    byKey.set(key, [...(byKey.get(key) ?? []), read]);
  }
  const groups = [...byKey.values()].map(groupOf);

  // The forms of the rules that are the same only when code makes a guess: whole numbers, and no controlling question.
  const whole = (rules: readonly Parts[]): Parts[] => rules.map((parts) => new Map([...parts].map(([subject, part]) => [subject, isRange(part.answers) && part.answers.isWhole ? { ...part, answers: wholeRange(part.answers) } : part])));
  const guesses = new Map(groups.map(({ item, rules }) => [item.id, { own: keyOfAll(whole(rules)), short: keyOfAll(whole(reader.withoutControllers(rules))) }]));

  function pairKind(a: Group, b: Group): ItemPair["kind"] | null {
    const [one, two] = [a.item, b.item];
    const kinds = [one.result.kind, two.result.kind];
    const anyRule = (test: (first: Parts, second: Parts) => boolean) => a.rules.some((first) => b.rules.some((second) => test(first, second)));
    // No insurer means any insurer.
    if (one.insurerId !== two.insurerId && one.insurerId !== 0 && two.insurerId !== 0) return null;
    if (kinds.includes("refer") && kinds.includes("decline")) return anyRule((first, second) => (kinds[0] === "refer" ? isConflict(first, second) : isConflict(second, first))) ? "conflict" : null;
    if (kinds[0] !== kinds[1] || one.result.endorsement !== two.result.endorsement || one.insurerId !== two.insurerId) return null;
    if (kinds[0] === "endorsement") return "maybe-same";
    if (!one.isCompared || !two.isCompared) return null;
    const [first, second] = [guesses.get(one.id)!, guesses.get(two.id)!];
    if (first.own === second.own || first.own === second.short || first.short === second.own) return "maybe-same";
    // Two levels with two limits are a scale, and one unit that gives two limits does so on purpose.
    const isScale = one.levels.length > 0 && two.levels.length > 0 && !one.levels.some((level) => two.levels.includes(level));
    const isOneUnit = one.sources.some(({ unitId }) => two.sources.some((other) => other.unitId === unitId));
    return kinds[0] !== "warning" && !isScale && !isOneUnit && anyRule(hasOtherLimit) ? "limits" : null;
  }

  const pairs = groups.flatMap((a, index) =>
    groups.slice(index + 1).flatMap((b): ItemPair[] => {
      const kind = pairKind(a, b);
      return kind === null ? [] : [{ kind, itemIds: [a.item.id, b.item.id] }];
    }),
  );
  const inPair = new Set(pairs.flatMap(({ itemIds }) => itemIds));
  const items = groups.map(({ item }) => ({ ...item, needsDecision: item.needsDecision || inPair.has(item.id) }));
  return { items, pairs, units: units.map(({ unit }) => ({ unitId: unit.id, itemIds: items.filter(({ sources }) => sources.some(({ unitId }) => unitId === unit.id)).map(({ id }) => id) })) };
}
