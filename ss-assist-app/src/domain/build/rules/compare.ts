import { isNumberControl } from "../../ingest/check-mapping";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { withAmounts, type ChosenAmounts } from "./which-amount";
import type { MeasuredAt } from "../../rules/date-limit";
import { controlsOf, findControl, listAnswers } from "../spec-conditions";
import type { MatchedResult, MatchedUnit, ProposedNumber } from "./match";
import { numbersIn, type DoubtfulNumber } from "./quote-numbers";
import { referenceOf, type RuleSource } from "./record";
import { isDateMeasure, isForEach, isOnRow, MAX_REASON_CHARS, type CheckedResult, type RuleTest } from "./result";
import { shownWhen, type ShownWhen } from "./shown-when";

// The compare of the units of a specification (slice 18 Task 7). It finds results that are the same and results that disagree, so that the
// review of Task 8 can show one item for two sources, and ask the person about the others. It compares the checked results, not the words
// of the model. The one exception is the text of a warning, because that text is the question that the broker sees.
//
// The same: two results with the same action, endorsement, and insurer that are true for the same answers. They become one item.
// - The order of the conditions, the answers, and the entries has no effect. "is No" is the same as "is-not Yes".
// - A condition on a question that controls another question of the rule has an effect, so the two are not the same. Another row can match
//   the rule with no such condition, and a count, a low limit, or a box with no tick can also match when the question is hidden.
// - Different levels, or an exception in "untested", do not make two items. The person decides about them in the one item.
// - A result with no condition is never the same as another one, because code has nothing to compare.
//
// Inside a wider rule: each case that matches the narrower result also matches one wider result with the same action, endorsement, and
// insurer. The narrower rule then adds nothing, so it is no item. The wider item shows it in covers. It stays an item when:
// - one of the two has an "untested" text, because the conditions are then not the whole rule. A text of the kind other-option only is not
//   such a text: the narrower rule can go under the wider one, and the wider item then has the text and the question
// - it has an authority level that is not the one level of the wider item
// - it tests a column, and the wider rule tests no column of the same table. SchemeServe works out a rule on a column for each row
//   (docs/rule-engine.md), so the wider rule then acts on the case, and not on the property
// - it is a referral with its own reason, and the wider item has no authority level. The underwriter then loses the exact reason. The same rule
//   from two texts is different: when each rule of the item is exactly a rule of the other one, with the same action and level, it goes under it
// - it has another limit of a number than the wider rule, or a pair, because the person then has a question
// - it is a trigger that also tests a question that the wider one does not, because the person then has a question (the pair "wider")
// - it is a warning, because the person who types the answers reads its text.
//
// A trigger whose text names no endorsement goes under the one endorsement that has a trigger for each of its cases, also with another limit.
// The person sees it there. With no such endorsement, or with two, the person chooses.
//
// Pairs that the person decides about. Code never leaves out one of the two:
// - conflict: one refers and the other declines for the same answer, also when each one has a different condition on a controlling question.
//   A decline with a stricter limit than the referral is not a conflict, such as "refer over 50, decline over 75". For a question of the type Number, "over 5" and "6 or more" are the same limit.
// - limits: two units give the same action and insurer with another limit, and the same level or none. Also when the stricter limit has the
//   lower level.
// - wider: two units add the same endorsement, and one of them also tests another question, such as "empty" and "empty for more than 30 days".
//   With both, the narrower rule does nothing, so the person says which text is right. A rule that is inside another one of the same side
//   makes no question of its own.
// - maybe-same: code cannot prove that the two are the same. Examples: "over 30" and "31 or more", a condition on a controlling question that
//   only one of them has, two rules that each have a different condition on a controlling question, the same rule for any insurer and for
//   one insurer, one trigger with two warning texts, and one endorsement with two wordings.
//
// Not detected:
// - A conflict in a result with no condition, such as for a question that the build does not have. Its item has isCompared false, and its
//   untested text already needs a decision. When the person adds the question and the match runs again, the compare can find the conflict.
// - A conflict between two different questions, or between two rules that each test a question that the other one does not, when it is not a
//   controlling question. A case can match both rules, but code cannot know that they are about the same risk.
// - A result whose rules are each inside a rule of another item. Only one wider item can cover it.
// - Two rules that each have a different condition on a controlling question, when they also differ in another condition.
// - A conflict that exists only because a hidden table has no rows, such as a count of at most 2 beside the answer that hides the table.
// - An excluded number that is outside the limit, such as "over 5 and is-not 3" beside "over 5". They stay two items.
// - Two limits when only one of the rules has the condition on the controlling question.
// - A result with a fault. It has no checked form.

// id is the same for the same unit, quote, and kind. So Task 8 can keep a choice of the person when the results of another unit change.
// quote is the place of the words in the text of the unit.
// isNamedByPerson: the text names no endorsement, and the result has the one that the person chose.
export type ItemSource = { id: string; unitId: string; result: CheckedResult; reference: string | null; quote: { start: number; end: number }; proposed?: ProposedNumber; doubtful?: DoubtfulNumber[]; isNamedByPerson?: true };

// One item of the review. ruleItems (record.ts) takes the items as they are.
// - id: the id of the first source.
// - result, reference: those of the first source that gives an authority level, or else of the first source. The reason has the reasons of all
//   the texts with the same rule, while the field has room. noRoom has the other ones. hasOtherNames: two of the reasons name different
//   levels, insurers, or amounts, so the texts are possibly two rules.
// - levels: the different authority levels of the sources. More than one needs a decision.
// - untested: the different texts of the sources and of covers about what no condition tests. Each one needs a decision.
// - covers: the sources of the narrower rules that are inside this one. They have no rule of their own.
// - needsDecision: true for more than one level, for an untested text, and for an item of a pair.
export type ComparedItem = RuleSource & { id: string; insurerId: number; sources: ItemSource[]; covers: ItemSource[]; noRoom?: string[]; hasOtherNames?: true; levels: number[]; untested: string[]; isCompared: boolean; needsDecision: boolean };
// isClosedInside: true for "limits" when each other limit is a closed range inside the wider rule, such as "31 to 90" and "over 30".
export type ItemPair = { kind: "conflict" | "limits" | "wider" | "maybe-same"; itemIds: [string, string]; isClosedInside: boolean };

// units has each unit one time, also a unit with no result, so that the counts of the review add up.
// near has the endorsements that a trigger with no endorsement can mean, by the id of its item: first the ones with a trigger for the same
// answers, and then the ones with a trigger that a case can match together with it.
// narrower has, by the id of a referral with no level, the ids of the referrals with a level that refer only some of its cases. This is no question,
// because the two can be right. But the person must see the narrower text before the choice of a level.
export type Comparison = { near: ReadonlyMap<string, string[]>; narrower: ReadonlyMap<string, string[]>; items: ComparedItem[]; pairs: ItemPair[]; units: { unitId: string; itemIds: string[] }[] };

// set is the set that checked the results. insurers has the choice of the person by the id of a source. No choice means any insurer.
// actions has the action that the person chose for a text that gives none, by the id of a source.
// endorsements has the endorsement that the person chose for a trigger that names none, by the id of a source.
// measuredAt has the date that the person chose for the ages and the periods of a text that does not say it, by the id of a source.
// amounts has the questions that the person chose for the amounts of a text, by the id of a source (which-amount.ts).
// notWide and notCovered have the ids of sources. The first ones cover no other rule, and the second ones are always in an item.
// levels has the authority level that the person chose, by the id of a source. onlyLevel has the ids of notCovered that have no other choice.
export type CompareOptions = { set: QuestionSet; insurers?: ReadonlyMap<string, number>; actions?: ReadonlyMap<string, "refer" | "decline">; endorsements?: ReadonlyMap<string, string>; measuredAt?: ReadonlyMap<string, MeasuredAt>; amounts?: ReadonlyMap<string, ChosenAmounts>; notWide?: ReadonlySet<string>; notCovered?: ReadonlySet<string>; levels?: ReadonlyMap<string, number>; onlyLevel?: ReadonlySet<string> };

// The numbers that make a condition true. not has the numbers between the limits that do not.
type Range = { low: number; hasLow: boolean; high: number; hasHigh: boolean; not: number[]; isWhole: boolean };
// The answers that make a condition true: a range, or a sorted list of options.
type Answers = Range | string[];
// name is the form name of the question. rowsOf is the table when the test is about the answer in one row, or else null. A case must match each part of a rule.
export type Part = { name: string; rowsOf: string | null; answers: Answers };
type Parts = ReadonlyMap<string, Part>;

export const isRange = (answers: Answers): answers is Range => !Array.isArray(answers);
const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
const subjectOf = (test: RuleTest) => `${test.measure}${test.measuredAt === "today" ? " today" : ""} ${nameOf(test)}`;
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

const wholeAnswers = (answers: Answers): Answers => (isRange(answers) && answers.isWhole ? wholeRange(answers) : answers);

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
export function readerOf(set: QuestionSet) {
  const controls = controlsOf(set);
  const shown = shownWhen(set);
  const byName = new Map(controls.map((control) => [control.name, control]));

  function answersOf(tests: readonly RuleTest[]): Answers {
    const [{ measure }, name] = [tests[0]!, nameOf(tests[0]!)];
    const control = byName.get(name);
    if (control === undefined) throw new Error(`The question set has no question "${name}".`);
    const { field } = control;
    // An age is a whole number of years, and another period is not.
    if (isDateMeasure(measure)) return rangeOf(tests, measure === "age");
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
      return [subject, { name: nameOf(own[0]!), rowsOf: isOnRow(own[0]!) ? own[0]!.question : null, answers: answersOf(own) }];
    }));
  }

  // The triggers of a question: its own, those of its table, and those of its page.
  function triggersOf(name: string): ShownWhen[] {
    const control = byName.get(name);
    const names = [name, control?.table?.formName, control?.page.questionPageId];
    return shown.filter((trigger) => names.includes(trigger.name));
  }

  // True when a trigger of the question reads the other question, in any way.
  function isControlled(name: string, by: string, seen: readonly string[] = []): boolean {
    if (seen.includes(name)) return false;
    const names = unique(triggersOf(name).flatMap(({ anyOf }) => anyOf.flat()).map(({ question }) => findControl(controls, question)?.name ?? question));
    return names.includes(by) || names.some((next) => isControlled(next, by, [...seen, name]));
  }

  // True when the question of the subject controls another part.
  const isController = (parts: Parts, subject: string) => [...parts].some(([other, { name }]) => other !== subject && isControlled(name, parts.get(subject)!.name));

  // The parts with no question that controls another part. One part always stays.
  function withoutControllers(parts: Parts): Parts {
    const kept = new Map([...parts].sort(([a], [b]) => (a < b ? -1 : 1)));
    for (const subject of [...kept.keys()]) if (isController(kept, subject)) kept.delete(subject);
    return kept;
  }

  const once = (rules: readonly Parts[]) => [...new Map(rules.map((parts) => [keyOf(parts), parts])).values()];
  return {
    isController,
    rulesOf: (result: CheckedResult) => joinOptions(once(result.rules.map(partsOf))),
    withoutControllers: (rules: readonly Parts[]) => joinOptions(once(rules.map(withoutControllers))),
  };
}

// True for a referral and a decline that a case can match together, about the same questions, with no stricter limit in the decline.
// A limit that only the decline has is stricter, but not when it only controls another question of the decline.
function isConflict(refer: Parts, decline: Parts, isController: (parts: Parts, subject: string) => boolean): boolean {
  const shared = [...refer.keys()].filter((subject) => decline.has(subject));
  if (shared.length === 0 || shared.length < Math.min(refer.size, decline.size)) return false;
  if (!shared.every((subject) => overlaps(refer.get(subject)!.answers, decline.get(subject)!.answers))) return false;
  const limits = [...decline].flatMap(([subject, { answers }]) => {
    const own = refer.get(subject)?.answers;
    return isRange(answers) && (own !== undefined || !isController(decline, subject)) ? [[own && wholeAnswers(own), wholeAnswers(answers)] as const] : [];
  });
  const isStricter = limits.every(([own, other]) => own === undefined || isInside(other, own)) && limits.some(([own, other]) => own === undefined || !isSame(own, other));
  return !isStricter;
}

// True when a tests a question that b does not.
const testsMore = (a: Parts, b: Parts) => [...a.keys()].some((subject) => !b.has(subject));

// True for two rules that differ in which controlling questions they test, when a case can match both. An example is a trigger with two
// conditions, when each rule has another one of them. short gives a rule with no controlling question.
function hasOtherController(a: Parts, b: Parts, short: (parts: Parts) => string): boolean {
  return (testsMore(a, b) || testsMore(b, a)) && short(a) === short(b) && [...a].every(([subject, { answers }]) => !b.has(subject) || overlaps(answers, b.get(subject)!.answers));
}

// True for two rules that differ only in their limits, when a case can match both.
function hasOtherLimit(a: Parts, b: Parts): boolean {
  if (a.size !== b.size || ![...a.keys()].every((subject) => b.has(subject))) return false;
  const both = [...a].map(([subject, { answers }]) => [answers, b.get(subject)!.answers] as const);
  const other = both.filter(([own, answers]) => !isSame(own, answers));
  return other.length > 0 && other.every(([own, answers]) => isRange(own) && overlaps(own, answers));
}

// True when the rules of the stricter limit have the lower authority levels.
function goesDown(wide: Group, strict: Group): boolean {
  if (Math.max(...strict.item.levels) >= Math.min(...wide.item.levels)) return false;
  return wide.rules.some((a) => strict.rules.some((b) => hasOtherLimit(a, b) && [...b].every(([subject, { answers }]) => isInside(answers, a.get(subject)!.answers))));
}

const plain = (text: string | null) => (text ?? "").trim().toLowerCase().replace(/\s+/g, " ");

type Read = { source: ItemSource; insurerId: number; rules: Parts[] };
type Group = { item: ComparedItem; rules: Parts[] };

// "No fence." and "No fence" are the same reason.
const reasonKey = (reason: string | null) => plain(reason).replace(/[.;,:\s]+$/, "");

// The numbers and the names in a reason, such as a level or an insurer. A name is a word with a capital that is not the first word. Code knows
// no name, so a reason where each long word has a capital gives none. One letter gives no name, so "group A" and "group B" are not found.
function namesIn(reason: string): Set<string> {
  const [, ...words] = reason.match(/[\p{L}\p{N}'’&-]+/gu) ?? [];
  const isTitle = words.filter((word) => word.length > 3).every((word) => /^\p{Lu}/u.test(word));
  const capitals = isTitle && words.some((word) => word.length > 3) && words.length > 1 ? [] : words.filter((word) => /^\p{Lu}[^\s]/u.test(word));
  return new Set([...capitals, ...numbersIn(reason).flatMap(({ values }) => values.map(String))]);
}

// True when each of two reasons names something that the other one does not. A name at the start of a reason is not found, because each reason
// starts with a capital.
function hasOtherNames(reasons: readonly string[]): boolean {
  return reasons.some((one, index) => reasons.slice(index + 1).some((other) => {
    const [a, b] = [namesIn(one), namesIn(other)];
    return [...a].some((name) => !b.has(name)) && [...b].some((name) => !a.has(name));
  }));
}

// One reason for the underwriter from the reasons of the same rule. The first one always stays.
function reasonsOf(main: ItemSource, all: readonly ItemSource[]): { reason: string | null; noRoom?: string[]; hasOtherNames?: true } {
  const { kind, reason } = main.result;
  if (reason === null || (kind !== "refer" && kind !== "decline")) return { reason };
  const others = [...new Map(all.flatMap(({ result }) => (result.reason === null ? [] : [[reasonKey(result.reason), result.reason] as const]))).entries()].filter(([key]) => key !== reasonKey(reason)).map(([, text]) => text);
  const joined = others.reduce<{ reason: string; noRoom: string[] }>((sofar, text) => {
    const both = `${sofar.reason.replace(/[.;\s]+$/, "")}; ${text}`;
    return both.length > MAX_REASON_CHARS ? { ...sofar, noRoom: [...sofar.noRoom, text] } : { ...sofar, reason: both };
  }, { reason, noRoom: [] });
  return { reason: joined.reason, ...(joined.noRoom.length === 0 ? {} : { noRoom: joined.noRoom }), ...(hasOtherNames([reason, ...others]) ? { hasOtherNames: true } : {}) };
}

// The item of these sources. The review also makes the parts of a divided item with it. needsDecision does not know the pairs.
export function itemOf(sources: ItemSource[], insurerId: number): ComparedItem {
  const results = sources.map(({ result }) => result);
  const levels = unique(results.flatMap(({ authorityLevel }) => authorityLevel ?? []));
  const untested = unique(results.flatMap((result) => result.untested ?? []));
  const main = sources.find(({ result }) => result.authorityLevel !== null) ?? sources[0]!;
  const { reason, ...reasons } = reasonsOf(main, sources);
  return {
    id: sources[0]!.id,
    result: { ...main.result, reason, untested: main.result.untested ?? untested[0] ?? null },
    reference: main.reference,
    insurerId,
    sources,
    covers: [],
    ...reasons,
    levels,
    untested,
    isCompared: main.result.rules.length > 0,
    needsDecision: levels.length > 1 || untested.length > 0,
  };
}

const groupOf = (reads: Read[]): Group => ({ item: itemOf(reads.map(({ source }) => source), reads[0]!.insurerId), rules: reads[0]!.rules });

// The results of one text that differ only in their conditions are one result, such as "any No answer refers" with one result for each
// question. Each reason stays, so results with different reasons stay apart.
function joinResults(results: ComparedUnit["results"]): ComparedUnit["results"] {
  const joined = new Map<string, ComparedUnit["results"][number]>();
  for (const [index, one] of results.entries()) {
    const { rules, reason, ...rest } = one.result;
    const key = rules.length === 0 ? String(index) : JSON.stringify([rest.kind, rest.authorityLevel, rest.endorsement, rest.untested, rest.untestedKinds, reasonKey(reason), one.quote.start, one.quote.end, one.proposed, one.doubtful]);
    const same = joined.get(key);
    joined.set(key, same === undefined ? one : { ...same, result: { ...same.result, rules: [...same.result.rules, ...rules] } });
  }
  return [...joined.values()];
}

export function sourcesOf(units: readonly ComparedUnit[]): ItemSource[] {
  const seen = new Map<string, number>();
  return units.flatMap(({ unit, results }) =>
    joinResults(results).map(({ result, quote, proposed, doubtful }) => {
      const id = `${unit.id}:${result.kind}:${quote.start}-${quote.end}`;
      const count = (seen.get(id) ?? 0) + 1;
      seen.set(id, count);
      return { id: count === 1 ? id : `${id}:${count}`, unitId: unit.id, result, reference: referenceOf(unit), quote, ...(proposed === undefined ? {} : { proposed }), ...(doubtful === undefined ? {} : { doubtful }) };
    }),
  );
}

// A unit of matchedUnits (match.ts). Only its checked results take part in the compare.
export type ComparedUnit = Pick<MatchedUnit, "unit"> & { results: readonly Pick<MatchedResult, "result" | "quote" | "proposed" | "doubtful">[] };

const rowsIn = (parts: Parts) => [...parts.values()].flatMap(({ rowsOf }) => rowsOf ?? []);

// True when each case that matches the narrow rule also matches the wide one, for the same rows, and the two have the same limit for each
// number.
const isInsideRule = (narrow: Parts, wide: Parts) =>
  rowsIn(narrow).every((table) => rowsIn(wide).includes(table)) &&
  [...wide].every(([subject, { answers }]) => {
    const own = narrow.get(subject)?.answers;
    return own !== undefined && (isRange(answers) ? isSame(own, answers) : isInside(own, answers));
  });

// If each case of the first result also matches the second one. It looks at the conditions only, for a caller that has cases and no rule.
export function insideFinder(set: QuestionSet): (cases: CheckedResult, rule: CheckedResult) => boolean {
  const { rulesOf } = readerOf(set);
  const fits = (narrow: Parts, wide: Parts) => [...wide].every(([subject, { answers }]) => narrow.has(subject) && isInside(wholeAnswers(narrow.get(subject)!.answers), wholeAnswers(answers)));
  return (cases, rule) => {
    const wide = rulesOf(rule);
    const narrow = rulesOf(cases);
    return narrow.length > 0 && narrow.every((one) => wide.some((other) => other.size > 0 && fits(one, other)));
  };
}

const isOnlyOption = ({ untestedKinds }: CheckedResult) => untestedKinds.length > 0 && untestedKinds.every((kind) => kind === "other-option");

// True for a trigger whose text names no endorsement.
export const isUnnamed = ({ kind, endorsement }: Pick<CheckedResult, "kind" | "endorsement">) => kind === "endorsement-trigger" && endorsement === null;

const isFit = (narrow: Parts, wide: Parts) =>
  rowsIn(narrow).every((table) => rowsIn(wide).includes(table)) && [...wide].every(([subject, { answers }]) => narrow.has(subject) && isInside(wholeAnswers(narrow.get(subject)!.answers), wholeAnswers(answers)));
const canMeet = (a: Parts, b: Parts) => [...a.keys()].some((subject) => b.has(subject)) && [...a].every(([subject, { answers }]) => !b.has(subject) || overlaps(answers, b.get(subject)!.answers));

// The items with a trigger that names an endorsement, for one that names none. same: each case of the unnamed one also gets the endorsement
// of the item, also with another limit. meets: only some cases do.
// A trigger for one insurer does nothing for a case of another one. The insurer 0 is any insurer.
// A trigger for each case says nothing about the text of another one. A text must name the endorsement. So the choice of the person for one trigger does not move the others, or open a question about them.
function namedFor({ item: { insurerId }, rules }: Group, groups: readonly Group[]): { same: Group[]; meets: Group[] } {
  const named = groups.filter(({ item }) => item.result.kind === "endorsement-trigger" && !isForEach(item.result) && item.sources.some(({ result, isNamedByPerson }) => result.endorsement !== null && !isNamedByPerson) && (item.insurerId === 0 || item.insurerId === insurerId));
  const same = named.filter((other) => rules.length > 0 && rules.every((one) => other.rules.some((wide) => isFit(one, wide))));
  return { same, meets: named.filter((other) => !same.includes(other) && rules.some((one) => other.rules.some((wide) => canMeet(one, wide)))) };
}

const isOnlyRemark = ({ untested, untestedKinds }: CheckedResult) => untested === null || (untestedKinds.length > 0 && untestedKinds.every((kind) => kind === "remark"));
// A remark of a text that names no endorsement says only that, and the person chose the endorsement.
const hasNoOpenText = ({ result, isNamedByPerson }: ItemSource) => result.untested === null || isOnlyOption(result) || (isNamedByPerson === true && isOnlyRemark(result));
const isWhole = ({ item }: Group) => item.sources.every(hasNoOpenText);

function isCovered({ item: narrow, rules }: Group, { item: wide, rules: wideRules }: Group): boolean {
  if (narrow.result.kind !== wide.result.kind || narrow.result.kind === "warning" || narrow.result.endorsement !== wide.result.endorsement || narrow.insurerId !== wide.insurerId) return false;
  if (![...narrow.sources, ...wide.sources].every(hasNoOpenText)) return false;
  const reasonsOf = ({ sources }: ComparedItem) => sources.map(({ result }) => reasonKey(result.reason));
  if (narrow.result.kind === "refer" && wide.levels.length === 0 && !reasonsOf(narrow).every((reason) => reasonsOf(wide).includes(reason))) return false;
  const hasSameLevel = narrow.levels.length === 0 || (narrow.levels.length === 1 && wide.levels.length === 1 && narrow.levels[0] === wide.levels[0]);
  return hasSameLevel && rules.length > 0 && rules.every((one) => wideRules.some((other) => isInsideRule(one, other)));
}

// True when each rule of the first item is exactly a rule of the second one, with the same action, insurer, and level. A level that the person
// chose for the first item must be the one of the second item.
function isRepeat({ item: one, rules }: Group, { item: other, rules: otherRules }: Group, chosen: ReadonlyMap<string, number> | undefined): boolean {
  if (one.result.kind !== other.result.kind || one.result.kind === "warning" || one.result.endorsement !== other.result.endorsement || one.insurerId !== other.insurerId) return false;
  if (![...one.sources, ...other.sources].every(hasNoOpenText)) return false;
  const levelsOf = ({ sources }: ComparedItem) => unique(sources.map(({ id }) => chosen?.get(id) ?? null));
  const own = levelsOf(one).filter((level) => level !== null);
  if (JSON.stringify(one.levels) !== JSON.stringify(other.levels) || (own.length > 0 && JSON.stringify(own) !== JSON.stringify(levelsOf(other)))) return false;
  const keys = new Set(otherRules.map(keyOf));
  return rules.length > 0 && rules.every((parts) => keys.has(keyOf(parts)));
}

// True when each case of the narrow rule is also a case of the wide one. An answer can have decimals, so "over 5" is not inside "6 or more".
const isFullyInside = (narrow: Parts, wide: Parts) =>
  rowsIn(narrow).every((table) => rowsIn(wide).includes(table)) && [...wide].every(([subject, { answers }]) => narrow.has(subject) && isInside(narrow.get(subject)!.answers, answers));

// The rule for a referral with no level, when a rule with a level already refers each of its cases. The limits can differ, because a referral
// with a lower limit loses no case. The text goes under the rule with the nearest limit. The cases can be in two rules, and the first one
// then shows the text. An example is a table of rates that
// says "Referral" for three or more claims, beside a referral rule for two or more. The level of the specification then stays.
function levelledHome({ item, rules }: Group, groups: readonly Group[], canHave: (other: Group) => boolean): Group | undefined {
  const isCertain = item.sources.every(({ proposed, doubtful }) => proposed === undefined && doubtful === undefined);
  if (item.result.kind !== "refer" || item.levels.length > 0 || rules.length === 0 || !isCertain || !isWhole({ item, rules })) return undefined;
  const wide = groups.filter((other) => other.item.result.kind === "refer" && other.item.levels.length === 1 && other.item.insurerId === item.insurerId && isWhole(other) && canHave(other));
  const homes = rules.map((one) => {
    const found = wide.flatMap((group) => group.rules.filter((rule) => isFullyInside(one, rule)).map((rule) => ({ group, rule })));
    // The nearest one has no other one inside it.
    return found.find(({ rule }) => !found.some((other) => isFullyInside(other.rule, rule) && !isFullyInside(rule, other.rule)))?.group;
  });
  return homes.every((home) => home !== undefined) ? homes[0] : undefined;
}

// True when each limit of the narrow item that differs from the wide one has two ends and is inside it. Another level stays a question.
function isClosedInside(narrow: Group, wide: Group): boolean {
  const { levels } = narrow.item;
  if (levels.length > 1 || (levels.length === 1 && (wide.item.levels.length !== 1 || levels[0] !== wide.item.levels[0]))) return false;
  const both = narrow.rules.flatMap((a) => wide.rules.filter((b) => hasOtherLimit(a, b)).map((b) => [a, b] as const));
  const isClosed = (answers: Answers) => isRange(answers) && Number.isFinite(answers.low) && Number.isFinite(answers.high);
  return both.length > 0 && both.every(([a, b]) => [...a].every(([subject, { answers }]) => {
    const other = b.get(subject)!.answers;
    return isSame(answers, other) || (isClosed(answers) && isInside(answers, other));
  }));
}

// True when each case of the narrow item is also a case of the wide one, and each of its rules also tests another question.
const isWiderFor = (wide: Group, narrow: Group) => narrow.rules.length > 0 && narrow.rules.every((one) => wide.rules.some((other) => isFit(one, other) && testsMore(one, other)));
const pairKey = (itemIds: readonly string[]) => JSON.stringify([...itemIds].sort());

const hasOne = ({ item }: Group, ids: ReadonlySet<string> | undefined) => item.sources.some(({ id }) => ids?.has(id));

// The wider item of each item that is inside one, by id. inPair has the items that the person has a question about.
// levelled has the ones of levelledHome.
function widerItems(groups: readonly Group[], inPair: ReadonlySet<string>, levelled: ReadonlyMap<string, string>, { notWide, notCovered, levels, onlyLevel }: Pick<CompareOptions, "notWide" | "notCovered" | "levels" | "onlyLevel">): Map<string, string> {
  const wider = new Map(levelled);
  for (const group of groups) {
    if (wider.has(group.item.id)) continue;
    const isFixed = hasOne(group, notCovered);
    if (inPair.has(group.item.id) || (isFixed && !group.item.sources.every(({ id }) => !notCovered?.has(id) || onlyLevel?.has(id)))) continue;
    // A trigger with no endorsement goes to the one endorsement that has a trigger for each of its cases.
    if (isUnnamed(group.item.result)) {
      if (isFixed) continue;
      const { same } = namedFor(group, groups);
      const home = same.find((other) => !hasOne(other, notWide) && isWhole(other));
      if (home !== undefined && unique(same.map(({ item }) => item.result.endorsement)).length === 1 && group.item.sources.every(({ result }) => isOnlyRemark(result))) wider.set(group.item.id, home.item.id);
      continue;
    }
    // An item that is inside another one covers nothing. So two items that are inside each other do not both go away.
    const home = groups.find((other) => other !== group && !wider.has(other.item.id) && !hasOne(other, notWide) && ((!isFixed && isCovered(group, other)) || isRepeat(group, other, levels)));
    if (home !== undefined) wider.set(group.item.id, home.item.id);
  }
  // The wider item can itself be inside one that comes later.
  const last = (id: string): string => (wider.has(id) ? last(wider.get(id)!) : id);
  return new Map([...wider.keys()].map((id) => [id, last(id)]));
}

// The items are in the order of their first source.
export function compareUnits(units: readonly ComparedUnit[], { set, insurers, actions, endorsements, measuredAt, amounts, ...apart }: CompareOptions): Comparison {
  const reader = readerOf(set);
  const withAction = (source: ItemSource): ItemSource => {
    const kind = actions?.get(source.id);
    return kind === undefined ? source : { ...source, result: { ...source.result, kind, ...(kind === "decline" ? { authorityLevel: null } : {}) } };
  };
  const withEndorsement = (source: ItemSource): ItemSource => {
    const endorsement = endorsements?.get(source.id);
    return endorsement === undefined || !isUnnamed(source.result) ? source : { ...source, isNamedByPerson: true, result: { ...source.result, endorsement } };
  };
  const withDate = (source: ItemSource): ItemSource => {
    const at = measuredAt?.get(source.id);
    if (at === undefined) return source;
    return { ...source, result: { ...source.result, rules: source.result.rules.map((tests) => tests.map((test) => (test.measuredAt === "not-said" ? { ...test, measuredAt: at } : test))) } };
  };
  const withAmount = (source: ItemSource): ItemSource => {
    const chosen = amounts?.get(source.id);
    return chosen === undefined ? source : { ...source, result: { ...source.result, rules: withAmounts(source.result.rules, chosen) } };
  };
  const reads = sourcesOf(units).map(withAmount).map(withAction).map(withEndorsement).map(withDate).map((source): Read => ({ source, insurerId: insurers?.get(source.id) ?? 0, rules: reader.rulesOf(source.result) }));
  const byKey = new Map<string, Read[]>();
  for (const read of reads) {
    const { kind, endorsement, reason } = read.source.result;
    const key = read.rules.length === 0 ? read.source.id : JSON.stringify([kind, endorsement, read.insurerId, kind === "warning" ? plain(reason) : null, keyOfAll(read.rules)]);
    byKey.set(key, [...(byKey.get(key) ?? []), read]);
  }
  const groups = [...byKey.values()].map(groupOf);

  // The forms of the rules that are the same only when code makes a guess: whole numbers, and no controlling question.
  const whole = (rules: readonly Parts[]): Parts[] => rules.map((parts) => new Map([...parts].map(([subject, part]) => [subject, { ...part, answers: wholeAnswers(part.answers) }])));
  const guesses = new Map(groups.map(({ item, rules }) => [item.id, { own: keyOfAll(whole(rules)), short: keyOfAll(whole(reader.withoutControllers(rules))) }]));

  // One time for each rule, because each pair of items reads it.
  const shortOf = new Map(groups.flatMap(({ rules }) => rules.map((parts) => [parts, keyOfAll(whole(reader.withoutControllers([parts])))] as const)));
  const short = (parts: Parts) => shortOf.get(parts)!;

  function pairKind(a: Group, b: Group): ItemPair["kind"] | null {
    const [one, two] = [a.item, b.item];
    const kinds = [one.result.kind, two.result.kind];
    const anyRule = (test: (first: Parts, second: Parts) => boolean) => a.rules.some((first) => b.rules.some((second) => test(first, second)));
    // No insurer means any insurer.
    if (one.insurerId !== two.insurerId && one.insurerId !== 0 && two.insurerId !== 0) return null;
    if (kinds.includes("refer") && kinds.includes("decline")) {
      const [refer, decline] = kinds[0] === "refer" ? [a, b] : [b, a];
      return refer.rules.some((first) => decline.rules.some((second) => isConflict(first, second, reader.isController) || (testsMore(first, second) && testsMore(second, first) && hasOtherController(first, second, short)))) ? "conflict" : null;
    }
    if (kinds[0] !== kinds[1] || one.result.endorsement !== two.result.endorsement || isUnnamed(one.result)) return null;
    if (kinds[0] === "endorsement") return "maybe-same";
    if (!one.isCompared || !two.isCompared) return null;
    const [first, second] = [guesses.get(one.id)!, guesses.get(two.id)!];
    if (first.own === second.own || first.own === second.short || first.short === second.own || (first.short === second.short && anyRule((rule, other) => hasOtherController(rule, other, short)))) return "maybe-same";
    // A person chose the insurer of an item, so another limit for it is no question.
    if (one.insurerId !== two.insurerId) return null;
    // Two levels that go up with the limits are a scale, and one unit that gives two limits does so on purpose.
    const isScale = one.levels.length > 0 && two.levels.length > 0 && !one.levels.some((level) => two.levels.includes(level)) && !goesDown(a, b) && !goesDown(b, a);
    const isOneUnit = one.sources.some(({ unitId }) => two.sources.some((other) => other.unitId === unitId));
    if (kinds[0] === "endorsement-trigger" && !isOneUnit && (isWiderFor(a, b) || isWiderFor(b, a))) return "wider";
    return kinds[0] !== "warning" && !isScale && !isOneUnit && anyRule(hasOtherLimit) ? "limits" : null;
  }

  const compared = groups.flatMap((a, index) =>
    groups.slice(index + 1).flatMap((b): ItemPair[] => {
      const kind = pairKind(a, b);
      return kind === null ? [] : [{ kind, itemIds: [a.item.id, b.item.id], isClosedInside: kind === "limits" && (isClosedInside(a, b) || isClosedInside(b, a)) }];
    }),
  );
  const byId = new Map(groups.map((group) => [group.item.id, group]));
  const wides = compared.flatMap(({ kind, itemIds: [one, two] }) => {
    if (kind !== "wider") return [];
    const [a, b] = [byId.get(one)!, byId.get(two)!];
    return [isWiderFor(a, b) ? { wide: a, narrow: b } : { wide: b, narrow: a }];
  });
  const inOther = new Set(compared.flatMap(({ kind, itemIds }) => (kind === "wider" ? [] : itemIds)));
  const goesUnder = (group: Group, other: Group) => !inOther.has(group.item.id) && !hasOne(group, apart.notCovered) && !hasOne(other, apart.notWide) && isCovered(group, other);
  const isRepeated = ({ wide, narrow }: { wide: Group; narrow: Group }) =>
    wides.some((other) => (other.narrow === narrow && other.wide !== wide && goesUnder(wide, other.wide)) || (other.wide === wide && other.narrow !== narrow && goesUnder(narrow, other.narrow)));
  const repeated = new Set(wides.filter(isRepeated).map(({ wide, narrow }) => pairKey([wide.item.id, narrow.item.id])));
  const asked = compared.filter(({ kind, itemIds }) => kind !== "wider" || !repeated.has(pairKey(itemIds)));
  const inConflict = new Set(asked.flatMap(({ kind, itemIds }) => (kind === "conflict" ? itemIds : [])));
  // The answer to a conflict puts the referral in notCovered. It must not open a question about the limits.
  const withHome = new Map(groups.flatMap((group) => {
    const home = hasOne(group, apart.notCovered) && !inConflict.has(group.item.id) ? undefined : levelledHome(group, groups, (other) => !hasOne(other, apart.notWide));
    return home === undefined ? [] : [[group.item.id, home.item.id] as const];
  }));
  // Such a referral makes no question about its limits. With a decline for the same answers it stays an item, because the person must choose.
  const pairs = asked.filter(({ kind, itemIds }) => kind === "conflict" || !itemIds.some((id) => withHome.has(id)));
  const levelled = new Map([...withHome].filter(([id]) => !inConflict.has(id)));
  const inPair = new Set(pairs.flatMap(({ itemIds }) => itemIds));
  const wider = widerItems(groups, inPair, levelled, apart);
  const coversOf = (id: string) => groups.flatMap(({ item }) => (wider.get(item.id) === id ? item.sources : []));
  // The texts under an item whose rules are exactly rules of the item.
  const repeatsOf = ({ item, rules }: Group) => {
    const keys = new Set(rules.map(keyOf));
    return groups.flatMap((other) => (wider.get(other.item.id) === item.id && other.rules.every((parts) => keys.has(keyOf(parts))) ? other.item.sources : []));
  };
  const items = groups.flatMap((group) => {
    const { item } = group;
    if (wider.has(item.id)) return [];
    const covers = coversOf(item.id);
    const main = item.sources.find(({ result }) => result.authorityLevel !== null) ?? item.sources[0]!;
    const { reason, ...reasons } = reasonsOf(main, [...item.sources, ...repeatsOf(group)]);
    const untested = unique([...item.untested, ...covers.flatMap(({ result }) => (isUnnamed(result) ? [] : (result.untested ?? [])))]);
    return [{ ...item, result: { ...item.result, reason }, ...reasons, covers, untested, needsDecision: item.needsDecision || isUnnamed(item.result) || item.sources.every(({ proposed }) => proposed !== undefined) || item.sources.some(({ doubtful }) => doubtful !== undefined) || untested.length > 0 || inPair.has(item.id) }];
  });
  // An endorsement that the person chose does not change what is near.
  const near = new Map(groups.filter(({ item }) => isUnnamed(item.result) || item.sources.every(({ isNamedByPerson }) => isNamedByPerson)).map((group) => {
    const { same, meets } = namedFor(group, groups);
    return [group.item.id, unique([...same, ...meets].flatMap(({ item }) => item.result.endorsement ?? []))] as const;
  }));
  const shown = groups.filter(({ item }) => !wider.has(item.id) && item.result.kind === "refer");
  const narrower = new Map(shown.filter(({ item }) => item.levels.length === 0).flatMap((wide) => {
    const own = shown.filter((other) => other.item.levels.length > 0 && other.item.insurerId === wide.item.insurerId && isWiderFor(wide, other)).map(({ item }) => item.id);
    return own.length === 0 ? [] : [[wide.item.id, own] as const];
  }));
  return { near, narrower, items, pairs, units: units.map(({ unit }) => ({ unitId: unit.id, itemIds: items.filter(({ sources, covers }) => [...sources, ...covers].some(({ unitId }) => unitId === unit.id)).map(({ id }) => id) })) };
}
