import type { QuestionSet } from "../../question-set/types";
import { oncePer } from "../once-per-source";
import { specQuoteFinder } from "../spec-quote";
import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { pagesOf } from "../spec-suggest";
import { MAX_PART_CHARS } from "../spec-suggest-parts";
import type { GivenResult, RulesInput, RulesReply } from "./match-reply";
import { wantedCoverFinder, withOneCover } from "./one-cover";
import { leftOutWords, ruleQuoteFinder } from "./row-quote";
import { amountsIn, doubtfulNumbers, type DoubtfulNumber } from "./quote-numbers";
import { ALL_ROWS_TEXT, checkResult, hasNoNumber, isOnRow, UNTESTED_KINDS, type CheckedResult, type ResultTest, type RuleFault } from "./result";
import { shownWhen } from "./shown-when";
import { specUnits, type SpecUnit } from "./units";

// The match of the units of a specification with the questions of a build (slice 18 Task 6). Each call takes a group of units. Code checks
// each result, and it sends the units with a fault or with no result one more time. The module makes no network call.
//
// The state holds what the model gave, and not the checked result. So the results stay when the set of the build changes, for example
// after the person accepts a suggested question, and matchedUnits checks them against the new set.

// The size of a group sets how long the person waits, and what one failed call loses. The numbers are our choice until the first
// evaluation. A unit that is longer than the limit has its own group.
export const MAX_GROUP_UNITS = 40;
export const MAX_GROUP_CHARS = MAX_PART_CHARS;
// The units in one of the last calls, for the results that had the same fault two times. A small call is another task for the model.
export const MAX_LAST_UNITS = 5;

// The words of the faults that checkResult does not find. The model gets quote, and a person reads all of them in the review.
export const MATCH_FAULT = {
  quote: "The text of the unit does not have the words of the quote.",
  missing: "The model gave no result for this text.",
  unreadable: "The model gave a result for this text that Assist cannot read.",
  wrong: "Assist does not use a result with a fault. Compare it with the text.",
  added: (questions: readonly string[]) => `The build has new questions: ${questions.join(", ")}. When one of them gives a fact in "untested", test it with a condition. Otherwise give the result again with no change.`,
  numbers: (numbers: readonly string[]) => (numbers.length === 0 ? 'The words of the quote have no digits. A number can be in words there, such as "ten". Give it as a number.' : `The words of the quote have: ${numbers.join(", ")}.`),
  endorsement: (identifier: string) => `The text of the unit and the text above it have no endorsement "${identifier}".`,
} as const;

// - call-failed: message is the fixed text of the act route.
// - too-large: a new call fails again.
export type MatchFailure = { kind: "call-failed"; message: string } | { kind: "too-large" } | { kind: "unreadable" };
export type MatchOutcome = { reply: RulesReply } | { failure: MatchFailure };

// given is null before the first entry that code can read. unread counts the results that code could not read and that no later result
// answered. problem says why the last reply had no list for the unit, and it does not keep the unit open.
// added has the names of the questions that the person added for the unit. It keeps the unit open until the next reply.
type UnitMatch = { unit: SpecUnit; above: string[]; before: string; given: GivenResult[] | null; unread: number; problem: string | null; added: string[] };
// pass is the next call of the group: the first one, the one with the faults, a last one, or none. left has the units that the last calls
// still ask, because the second call gave the same fault again. Each last call has MAX_LAST_UNITS units at most.
export type MatchGroup = { id: string; unitIds: string[]; pass: "first" | "again" | "last" | "ended"; left?: string[]; failure: MatchFailure | null };
// unknown counts the entries of the replies for a unit that was not in the call.
export type RuleMatch = { groups: MatchGroup[]; units: ReadonlyMap<string, UnitMatch>; unknown: number; identifierIn: (identifier: string) => string | null };

// The words that the text has for an identifier, as whole words, or null.
function finderIn(text: string): (words: string) => string | null {
  const find = specQuoteFinder(text);
  return (words) => {
    const place = find(words);
    return place === null ? null : text.slice(place.start, place.end);
  };
}

// The groups in the order of the specification. A section stays together when it fits in one group.
function groupsOf(units: readonly SpecUnit[]): MatchGroup[] {
  const size = (list: readonly SpecUnit[]) => list.reduce((sum, { text }) => sum + text.length, 0);
  const fits = (list: readonly SpecUnit[]) => list.length <= MAX_GROUP_UNITS && size(list) <= MAX_GROUP_CHARS;
  // Puts each list in the last group when it fits there.
  const joined = (lists: readonly SpecUnit[][]) =>
    lists.reduce<SpecUnit[][]>((groups, list) => {
      const last = groups.at(-1);
      return last !== undefined && fits([...last, ...list]) ? [...groups.slice(0, -1), [...last, ...list]] : [...groups, list];
    }, []);
  const sections = [...new Set(units.map(({ sectionId }) => sectionId))].map((id) => units.filter(({ sectionId }) => sectionId === id));
  const parts = sections.flatMap((list) => (fits(list) ? [list] : joined(list.map((unit) => [unit]))));
  return joined(parts).map((list, index) => ({ id: `group-${index + 1}`, unitIds: list.map(({ id }) => id), pass: "first", failure: null }));
}

// The state before the first call. It has each unit of each section, also of a section that the plan page does not name as rules.
export function startMatch(sections: readonly SpecSection[]): RuleMatch {
  const { units } = specUnits(sections);
  const outline = specOutline(sections);
  const above = new Map(sections.map(({ id }, index) => [id, outline.above(index)]));
  return {
    groups: groupsOf(units),
    units: new Map(units.map((unit) => [unit.id, { unit, above: above.get(unit.sectionId) ?? [], before: outline.before(unit.start).trimEnd(), given: null, unread: 0, problem: null, added: [] }])),
    unknown: 0,
    identifierIn: finderIn(sections.map(({ text }) => text).join("")),
  };
}

// The number that Assist took from the text for a condition that the model gave with no number. The person must accept it.
export type ProposedNumber = { question: string; test: ResultTest; number: string };
// quote is the place of the words in the text of the unit. doubtful is absent when the words have each number of the conditions.
export type MatchedResult = { given: GivenResult; result: CheckedResult; quote: { start: number; end: number }; proposed?: ProposedNumber; doubtful?: DoubtfulNumber[] };
export type WrongResult = { given: GivenResult; faults: (RuleFault | { kind: "quote" | "added"; text: string; question?: undefined })[] };

// The words of a text about all rows of a table together. A condition on a column is true when one row matches (docs/rule-engine.md).
const ALL_ROWS = /\b(neither|no|none|not one|not any|all|every)\b/i;

// A decline on a column whose words can be about all rows. The model does not always say it, and the rule can then decline a good case.
function withAllRows(result: CheckedResult, words: string): CheckedResult {
  const isOnRows = result.rules.some((tests) => tests.some(isOnRow));
  if (result.kind !== "decline" || !isOnRows || !ALL_ROWS.test(words) || result.untestedKinds.includes("all-rows")) return result;
  const kinds = [...result.untestedKinds, "all-rows"];
  return { ...result, untested: result.untested === null ? ALL_ROWS_TEXT : `${result.untested} ${ALL_ROWS_TEXT}`, untestedKinds: UNTESTED_KINDS.filter((kind) => kinds.includes(kind)) };
}

// The words of a row that the quote does not have ask the person, as a part of the text that no condition tests. They are no remark, because
// a remark makes no question.
const withLeftOut = (result: CheckedResult, text: string | null): CheckedResult => (text === null ? result : { ...result, untestedKinds: result.untestedKinds.filter((kind) => kind !== "remark"), untested: result.untested === null ? text : `${result.untested} ${text}` });

// The questions of a set that ask for a cover are found once, because each unit needs them.
const wantedCoverIn = oncePer(wantedCoverFinder);

function checkUnit({ identifierIn }: RuleMatch, { unit, above, before, given }: UnitMatch, set: QuestionSet, isLast = false): { results: MatchedResult[]; wrong: WrongResult[] } {
  const results: MatchedResult[] = [];
  const wrong: WrongResult[] = [];
  // Most units have no rule, and the two finders below take most of the time of a check.
  if (given === null || given.length === 0) return { results, wrong };
  const find = ruleQuoteFinder(unit.text);
  const identifierNear = finderIn([...above, unit.sectionTitle, before, unit.text].join("\n"));
  for (const one of given) {
    const { quote: words, ...fields } = one;
    const quote = find(words);
    // An endorsement has its identifier in its unit or in the text above it. A trigger can name an endorsement of another section.
    const isWording = one.kind === "endorsement";
    const known = one.endorsement === null ? null : (isWording ? identifierNear : identifierIn)(one.endorsement);
    const checked = checkResult({ unitId: unit.id, ...fields }, { set, endorsements: known === null ? [] : [known], isLast });
    if (quote !== null && checked.ok) {
      // The quote of a row can lack the words in quotation marks.
      const said = unit.text.slice(quote.start, quote.end);
      const doubtful = doubtfulNumbers({ ...one, quote: said }, set);
      results.push({ given: one, result: withLeftOut(withOneCover(withAllRows(checked.result, said), wantedCoverIn(set)), leftOutWords(unit.text, words)), quote, ...(doubtful.length === 0 ? {} : { doubtful }) });
    }
    else wrong.push({ given: one, faults: [...(quote === null ? [{ kind: "quote" as const, text: MATCH_FAULT.quote }] : []), ...(checked.ok ? [] : checked.faults.map((fault) => {
      if (fault.kind === "number") return { ...fault, text: `${fault.text} ${MATCH_FAULT.numbers([...new Set(amountsIn(words, one.authorityLevel).map(({ text }) => text))])}` };
      return isWording && fault.kind === "endorsement" ? { ...fault, text: MATCH_FAULT.endorsement(one.endorsement ?? "") } : fault;
    }))] });
  }
  return { results, wrong };
}

// The result with the one number of its quote, when one condition has no number and nothing else is wrong. Code cannot know that the number
// belongs to the condition, so it goes to the person as a question, and only after the last call.
function withNumber(match: RuleMatch, unit: UnitMatch, { given, faults }: WrongResult, set: QuestionSet): MatchedResult | null {
  if (!faults.every(({ kind }) => kind === "number")) return null;
  const amounts = amountsIn(given.quote, given.authorityLevel);
  const numbers = [...new Set(amounts.flatMap(({ values }) => values))].map(String);
  const open = given.anyOf.flat().filter((condition) => hasNoNumber(condition) && condition.answers.length <= 1);
  const [first] = open;
  if (numbers.length !== 1 || !amounts.every(({ isPlain }) => isPlain) || first === undefined || open.some((one) => one.question !== first.question || one.measure !== first.measure || one.test !== first.test)) return null;
  const [number] = numbers as [string];
  const filled = { ...given, anyOf: given.anyOf.map((entry) => entry.map((condition) => (open.includes(condition) ? { ...condition, answers: [number] } : condition))) };
  const [result] = checkUnit(match, { ...unit, given: [filled] }, set).results;
  return result === undefined ? null : { ...result, proposed: { question: first.question, test: first.test, number } };
}

// A unit is open with no list, with a result that code could not read, with a wrong result, or with a new question. A change of the set
// can close it.
const isOpen = ({ given, unread, added }: UnitMatch, wrong: readonly WrongResult[]) => given === null || unread > 0 || wrong.length > 0 || added.length > 0;

// The results for the next call. With a new question, each result with an "untested" text goes back, so that a new one can take its place.
function resultsToSend(match: RuleMatch, one: UnitMatch, set: QuestionSet): ReturnType<typeof checkUnit> {
  const { results, wrong } = checkUnit(match, one, set);
  if (one.added.length === 0) return { results, wrong };
  const fault = { kind: "added" as const, text: MATCH_FAULT.added(one.added) };
  const back = results.filter(({ given }) => given.untested !== null).map(({ given }): WrongResult => ({ given, faults: [fault] }));
  return { results: results.filter(({ given }) => given.untested === null), wrong: [...wrong.map((item) => ({ ...item, faults: [...item.faults, fault] })), ...back] };
}

// The open units of a group. A new call of the group has only these.
function openUnits(match: RuleMatch, { unitIds }: MatchGroup, set: QuestionSet) {
  return unitIds.map((id) => match.units.get(id)!).flatMap((one) => {
    const checked = resultsToSend(match, one, set);
    return isOpen(one, checked.wrong) ? [{ ...one, ...checked }] : [];
  });
}

// The units of the next call of a group.
function unitsToCall(match: RuleMatch, group: MatchGroup, set: QuestionSet) {
  const open = openUnits(match, group, set);
  return group.pass === "last" ? open.filter(({ unit }) => group.left?.includes(unit.id)).slice(0, MAX_LAST_UNITS) : open;
}

const groupOf = (match: RuleMatch, id: string) => match.groups.find((group) => group.id === id);

// The input of the next call of a group, or null when it needs no call.
export function matchInput(match: RuleMatch, groupId: string, set: QuestionSet): RulesInput | null {
  const group = groupOf(match, groupId);
  if (group === undefined || group.pass === "ended") return null;
  const open = unitsToCall(match, group, set);
  if (open.length === 0) return null;
  const units = open.map(({ unit, above, before, given, results, wrong }) => ({
    id: unit.id,
    sectionTitle: unit.sectionTitle,
    above,
    before,
    header: unit.header,
    text: unit.text,
    ...(given === null ? {} : { earlier: { done: results.map((one) => one.given), wrong: wrong.map((one) => ({ result: one.given, faults: one.faults.map(({ text }) => text) })) } }),
  }));
  return { units, pages: pagesOf(set), shownWhen: shownWhen(set) };
}

// The groups that "Go on" calls. A group that was too large needs "Run again".
export function openGroups(match: RuleMatch, set: QuestionSet): string[] {
  return match.groups.filter((group) => group.pass !== "ended" && group.failure?.kind !== "too-large" && unitsToCall(match, group, set).length > 0).map(({ id }) => id);
}

// Without the results that are the same in each field. compare.ts of Task 7 finds the ones that are the same in other words.
function withoutRepeats(results: readonly GivenResult[]): GivenResult[] {
  const keys = results.map(({ quote, kind, anyOf, reason, authorityLevel, endorsement, untested }) =>
    JSON.stringify([quote, kind, anyOf.map((entry) => entry.map(({ question, measure, test, answers, measuredAt }) => [question, measure, test, answers, measuredAt])), reason, authorityLevel, endorsement, untested]),
  );
  return results.filter((_, index) => keys.indexOf(keys[index]!) === index);
}

const ruleOf = ({ kind, anyOf, authorityLevel, endorsement }: GivenResult) =>
  JSON.stringify([kind, anyOf.map((entry) => entry.map(({ question, measure, test, answers, measuredAt }) => [question, measure, test, answers, measuredAt])), authorityLevel, endorsement]);

// The results to keep of a second reply, and the wrong results that none of them answers. Each new result answers one wrong result at most.
// - A good result that comes back, also with another reason, is not kept. With another untested it is kept, so that its text is not lost.
//   It is an answer only when the rule has no condition, because untested is then the only difference between two rules.
// - A new result answers a wrong one of the same kind when their quotes touch. A wrong quote has no place in the text, so each new
//   result of the kind can answer it.
function answersOf(text: string, done: readonly GivenResult[], wrong: readonly GivenResult[], added: readonly GivenResult[]) {
  const find = ruleQuoteFinder(text);
  const read = (one: GivenResult) => ({ one, kind: one.kind, rule: ruleOf(one), at: find(one.quote) });
  type Read = ReturnType<typeof read>;
  const touches = ({ at: a }: Read, { at: b }: Read) => a !== null && b !== null && a.start < b.end && b.start < a.end;
  const [good, old] = [done.map(read), wrong.map(read)];
  const kept = added.map(read).flatMap((item) => {
    const same = good.filter((other) => other.rule === item.rule && touches(other, item));
    if (same.some(({ one }) => one.untested === item.one.untested)) return [];
    return [{ ...item, isNew: same.length === 0 || item.one.anyOf.length === 0 }];
  });
  const fresh = kept.filter(({ isNew }) => isNew);
  // The index of the wrong result that each new result answers.
  const answered = new Map<number, number>();
  const isSameKind = (one: Read, other: Read) => one.kind === other.kind;
  // Finds a new result for a wrong one. It moves another wrong result to its other new result when that is necessary.
  const place = (index: number, isLike: (one: Read, other: Read) => boolean, seen: Set<number>): boolean => {
    const own = old[index]!;
    return fresh.some((one, at) => {
      if (seen.has(at) || !isLike(one, own) || !(own.at === null || touches(own, one))) return false;
      seen.add(at);
      const other = answered.get(at);
      if (other !== undefined && !place(other, isSameKind, seen)) return false;
      answered.set(at, index);
      return true;
    });
  };
  // The same rule first, so that the wrong result that stays is the one that did not come back.
  for (const isLike of [(one: Read, other: Read) => one.rule === other.rule, isSameKind]) {
    for (const index of old.keys()) if (![...answered.values()].includes(index)) place(index, isLike, new Set());
  }
  const taken = new Set(answered.values());
  return { kept: kept.map(({ one }) => one), unanswered: wrong.filter((_, index) => !taken.has(index)), free: fresh.length - answered.size };
}

const withGroup = (match: RuleMatch, id: string, change: Partial<MatchGroup>): MatchGroup[] => match.groups.map((group) => (group.id === id ? { ...group, ...change } : group));

// Records the end of a call that had the input of matchInput. A failure keeps each good result.
export function recordMatch(match: RuleMatch, groupId: string, outcome: MatchOutcome, set: QuestionSet): RuleMatch {
  const group = groupOf(match, groupId);
  if (group === undefined) return match;
  if ("failure" in outcome) return { ...match, groups: withGroup(match, groupId, { failure: outcome.failure }) };
  const { units: entries } = outcome.reply;
  const open = unitsToCall(match, group, set);
  const asked = new Set(open.map(({ unit }) => unit.id));
  const units = new Map(match.units);
  for (const { results, wrong, ...one } of open) {
    const { unit, given, unread, added: questions } = one;
    const own = entries.filter(({ unitId }) => unitId === unit.id);
    const next = ((): Pick<UnitMatch, "given" | "unread" | "problem" | "added"> => {
      if (own.length === 0) return { given, unread, problem: MATCH_FAULT.missing, added: questions };
      if (own.some((entry) => entry.results === null)) return { given, unread, problem: MATCH_FAULT.unreadable, added: questions };
      // Two entries for one unit can hold a different rule each, so code joins them.
      const all = own.flatMap((entry) => entry.results ?? []);
      const added = withoutRepeats(all.filter((item) => item !== null));
      const done = results.map((item) => item.given);
      const { kept, unanswered, free } = answersOf(unit.text, done, wrong.map((item) => item.given), added);
      // A wrong result with no answer stays, so that the next call has it and a person can see it.
      const still = Math.max(all.filter((item) => item === null).length, unread - free);
      return { given: withoutRepeats([...done, ...kept, ...unanswered]), unread: still, problem: null, added: [] };
    })();
    units.set(unit.id, { unit, above: one.above, before: one.before, ...next });
  }
  const recorded = { ...match, units, unknown: match.unknown + entries.filter(({ unitId }) => !asked.has(unitId)).length };
  const still = openUnits(recorded, group, set);
  if (group.pass === "first") return { ...recorded, groups: withGroup(match, groupId, { pass: still.length > 0 ? "again" : "ended", failure: null }) };
  // The units whose correction has the same fault again. After a last call: the ones that it did not ask.
  const faultsOf = ({ wrong }: { wrong: readonly WrongResult[] }) => wrong.flatMap(({ faults }) => faults.map(({ kind, text }) => (kind === "number" ? kind : text)));
  const before = new Map(open.map((one) => [one.unit.id, faultsOf(one)]));
  const isNext = (one: (typeof still)[number]) => (group.pass === "last" ? group.left!.includes(one.unit.id) && !asked.has(one.unit.id) : faultsOf(one).some((fault) => before.get(one.unit.id)?.includes(fault)));
  const left = still.filter(isNext).map(({ unit }) => unit.id);
  return { ...recorded, groups: withGroup(match, groupId, left.length === 0 ? { pass: "ended", left: undefined, failure: null } : { pass: "last", left, failure: null }) };
}

// "Run again" of one group: a new call for its open units, and one correction. A group with no open unit stays the same.
export function runGroupAgain(match: RuleMatch, groupId: string, set: QuestionSet): RuleMatch {
  const group = groupOf(match, groupId);
  return group === undefined || openUnits(match, group, set).length === 0 ? match : { ...match, groups: withGroup(match, groupId, { pass: group.pass === "ended" ? "first" : group.pass, failure: null }) };
}

// The units that a new question is for, with the names of the questions in the set.
export type NewQuestion = { unitIds: readonly string[]; questions: readonly string[] };

// Puts these units in new groups, so that a call has only them. The state and the results of each other unit stay, also in the same group.
export function askUnitsAgain(match: RuleMatch, asks: readonly NewQuestion[]): { match: RuleMatch; groupIds: string[] } {
  const added = new Map<string, string[]>();
  for (const { unitIds, questions } of asks) for (const id of unitIds) if (match.units.has(id)) added.set(id, [...new Set([...(added.get(id) ?? []), ...questions])]);
  if (added.size === 0) return { match, groupIds: [] };
  const units = new Map([...match.units].map(([id, one]) => [id, added.has(id) ? { ...one, added: [...new Set([...one.added, ...added.get(id)!])] } : one]));
  const kept = match.groups.map((group) => ({ ...group, unitIds: group.unitIds.filter((id) => !added.has(id)) })).filter(({ unitIds }) => unitIds.length > 0);
  const last = Math.max(...match.groups.map(({ id }) => Number(id.replace(/^\D+/, ""))));
  const groups = groupsOf([...units.values()].flatMap(({ unit }) => (added.has(unit.id) ? [unit] : []))).map((group, index) => ({ ...group, id: `group-${last + index + 1}` }));
  return { match: { ...match, units, groups: [...kept, ...groups] }, groupIds: groups.map(({ id }) => id) };
}

// The state of a unit:
// - done: each result is good. With no result, the unit has no rule.
//   A result with a number that Assist proposes, or that the text does not have, counts as good here, and the review asks the person about it.
// - not-built: the calls ended, and the unit is open. results still has the good ones. problem says why.
// - failed: the call of the group failed. waiting: a call is still necessary.
// openLines has the lines of the text that no quote touches, for a unit with a result and more than one line. A rule can be there that the
// model did not give, for example in a table of a PDF.
export type MatchedUnit = {
  unit: SpecUnit;
  groupId: string;
  state: "done" | "not-built" | "failed" | "waiting";
  results: MatchedResult[];
  wrong: WrongResult[];
  problem: string | null;
  // The number of the results that code could not read. They are in neither list.
  unread: number;
  failure: MatchFailure | null;
  openLines: string[];
};

function openLinesOf(text: string, given: readonly GivenResult[]): string[] {
  if (given.length === 0 || !text.includes("\n")) return [];
  const find = ruleQuoteFinder(text);
  const quotes = given.flatMap(({ quote }) => find(quote) ?? []);
  let after = 0;
  const lines = text.split("\n").map((line) => ({ line, start: after, end: (after += line.length + 1) - 1 }));
  return lines.filter(({ line, start, end }) => /[\p{L}\p{N}]/u.test(line) && !quotes.some((quote) => quote.start < end && start < quote.end)).map(({ line }) => line.trim());
}

// Each unit of the specification one time, in order, with its results for the set.
export function matchedUnits(match: RuleMatch, set: QuestionSet): MatchedUnit[] {
  const groupBy = new Map(match.groups.flatMap((group) => group.unitIds.map((id) => [id, group] as const)));
  return [...match.units].map(([unitId, one]): MatchedUnit => {
    const { id: groupId, pass, left, failure } = groupBy.get(unitId)!;
    const isFinal = pass === "ended" || (pass === "last" && !left?.includes(unitId));
    const checked = checkUnit(match, one, set, isFinal);
    const filled = checked.wrong.map((item) => (isFinal ? withNumber(match, one, item, set) : null));
    const results = [...checked.results, ...filled.filter((item) => item !== null)];
    const wrong = checked.wrong.filter((_, index) => filled[index] === null);
    const isGood = !isOpen(one, wrong);
    const problem = isGood ? null : (one.problem ?? (one.unread > 0 ? MATCH_FAULT.unreadable : wrong.length > 0 ? MATCH_FAULT.wrong : null));
    const state = isGood ? "done" : failure !== null && !isFinal ? "failed" : isFinal ? "not-built" : "waiting";
    return { unit: one.unit, groupId, state, results, wrong, problem, unread: one.unread, failure: isGood ? null : failure, openLines: openLinesOf(one.unit.text, one.given ?? []) };
  });
}

// The counts add up to the number of the units.
export function matchCounts(units: readonly MatchedUnit[]): { done: number; notBuilt: number; failed: number; waiting: number } {
  const count = (state: MatchedUnit["state"]) => units.filter((unit) => unit.state === state).length;
  return { done: count("done"), notBuilt: count("not-built"), failed: count("failed"), waiting: count("waiting") };
}
