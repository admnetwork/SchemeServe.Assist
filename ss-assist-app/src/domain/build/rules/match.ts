import type { QuestionSet } from "../../question-set/types";
import { specQuoteFinder } from "../spec-quote";
import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { firstWhole, pagesOf } from "../spec-suggest";
import { MAX_PART_CHARS } from "../spec-suggest-parts";
import type { GivenResult, RulesInput, RulesReply } from "./match-reply";
import { checkResult, type CheckedResult, type RuleFault } from "./result";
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

// The words of the faults that checkResult does not find. The model gets quote, and a person reads all of them in the review.
export const MATCH_FAULT = {
  quote: "The text of the unit does not have the words of the quote.",
  missing: "The model gave no result for this text.",
  unreadable: "The model gave a result for this text that Assist cannot read.",
  fewer: "The model gave fewer results the second time. Compare them with the text.",
} as const;

// - call-failed: message is the fixed text of the act route.
// - too-large: a new call fails again.
export type MatchFailure = { kind: "call-failed"; message: string } | { kind: "too-large" } | { kind: "unreadable" };
export type MatchOutcome = { reply: RulesReply } | { failure: MatchFailure };

// given is null before the first entry that code can read. problem is the problem of the last reply.
type UnitMatch = { unit: SpecUnit; above: string[]; before: string; given: GivenResult[] | null; problem: string | null };
// pass is the next call of the group: the first one, the one with the faults, or none.
export type MatchGroup = { id: string; unitIds: string[]; pass: "first" | "again" | "ended"; failure: MatchFailure | null };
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
    units: new Map(units.map((unit) => [unit.id, { unit, above: above.get(unit.sectionId) ?? [], before: outline.before(unit.start).trimEnd(), given: null, problem: null }])),
    unknown: 0,
    identifierIn: finderIn(sections.map(({ text }) => text).join("")),
  };
}

// quote is the place of the words in the text of the unit.
export type MatchedResult = { given: GivenResult; result: CheckedResult; quote: { start: number; end: number } };
export type WrongResult = { given: GivenResult; faults: (RuleFault | { kind: "quote"; text: string; question?: undefined })[] };

function checkUnit({ identifierIn }: RuleMatch, { unit, given }: UnitMatch, set: QuestionSet): { results: MatchedResult[]; wrong: WrongResult[] } {
  const results: MatchedResult[] = [];
  const wrong: WrongResult[] = [];
  const find = specQuoteFinder(unit.text);
  for (const one of given ?? []) {
    const { quote: words, ...fields } = one;
    const quote = find(words);
    // The unit of an endorsement has its identifier. A trigger can name an endorsement of another section.
    const known = one.endorsement === null ? null : one.kind === "endorsement" ? finderIn(unit.text)(one.endorsement) : identifierIn(one.endorsement);
    const checked = checkResult({ unitId: unit.id, ...fields }, { set, endorsements: known === null ? [] : [known] });
    if (quote !== null && checked.ok) results.push({ given: one, result: checked.result, quote });
    else wrong.push({ given: one, faults: [...(quote === null ? [{ kind: "quote" as const, text: MATCH_FAULT.quote }] : []), ...(checked.ok ? [] : checked.faults)] });
  }
  return { results, wrong };
}

// The units of a group with no result or with a problem. A new call of the group has only these.
function openUnits(match: RuleMatch, { unitIds }: MatchGroup, set: QuestionSet) {
  return unitIds.map((id) => match.units.get(id)!).flatMap((one) => {
    const checked = checkUnit(match, one, set);
    return one.given !== null && one.problem === null && checked.wrong.length === 0 ? [] : [{ ...one, ...checked }];
  });
}

const groupOf = (match: RuleMatch, id: string) => match.groups.find((group) => group.id === id);

// The input of the next call of a group, or null when it needs no call.
export function matchInput(match: RuleMatch, groupId: string, set: QuestionSet): RulesInput | null {
  const group = groupOf(match, groupId);
  if (group === undefined || group.pass === "ended") return null;
  const open = openUnits(match, group, set);
  if (open.length === 0) return null;
  const once = firstWhole();
  const units = open.map(({ unit, above, before, given, results, wrong }) => ({
    id: unit.id,
    sectionTitle: unit.sectionTitle,
    above: above.map(once),
    before: once(before),
    header: unit.header,
    text: unit.text,
    ...(given === null ? {} : { earlier: { done: results.map((one) => one.given), wrong: wrong.map((one) => ({ result: one.given, faults: one.faults.map(({ text }) => text) })) } }),
  }));
  return { units, pages: pagesOf(set), shownWhen: shownWhen(set) };
}

// The groups that "Go on" calls. A group that was too large needs "Run again".
export function openGroups(match: RuleMatch, set: QuestionSet): string[] {
  return match.groups.filter((group) => group.pass !== "ended" && group.failure?.kind !== "too-large" && openUnits(match, group, set).length > 0).map(({ id }) => id);
}

// Without the results that are the same in each field. compare.ts of Task 7 finds the ones that are the same in other words.
function withoutRepeats(results: readonly GivenResult[]): GivenResult[] {
  const keys = results.map(({ quote, kind, anyOf, reason, authorityLevel, endorsement, untested }) =>
    JSON.stringify([quote, kind, anyOf.map((entry) => entry.map(({ question, measure, test, answers }) => [question, measure, test, answers])), reason, authorityLevel, endorsement, untested]),
  );
  return results.filter((_, index) => keys.indexOf(keys[index]!) === index);
}

const withGroup = (match: RuleMatch, id: string, change: Partial<MatchGroup>): MatchGroup[] => match.groups.map((group) => (group.id === id ? { ...group, ...change } : group));

// Records the end of a call that had the input of matchInput. A failure keeps each good result.
export function recordMatch(match: RuleMatch, groupId: string, outcome: MatchOutcome, set: QuestionSet): RuleMatch {
  const group = groupOf(match, groupId);
  if (group === undefined) return match;
  if ("failure" in outcome) return { ...match, groups: withGroup(match, groupId, { failure: outcome.failure }) };
  const { units: entries } = outcome.reply;
  const open = openUnits(match, group, set);
  const asked = new Set(open.map(({ unit }) => unit.id));
  const units = new Map(match.units);
  for (const { results, wrong, ...one } of open) {
    const { unit, given } = one;
    const own = entries.filter(({ unitId }) => unitId === unit.id);
    const next = ((): Pick<UnitMatch, "given" | "problem"> => {
      if (own.length === 0) return { given, problem: MATCH_FAULT.missing };
      if (own.some((entry) => entry.results === null)) return { given, problem: MATCH_FAULT.unreadable };
      // Two entries for one unit can hold a different rule each, so code joins them.
      const added = withoutRepeats(own.flatMap((entry) => entry.results ?? []));
      const problem = added.length < wrong.length ? MATCH_FAULT.fewer : null;
      // With no new result, the wrong ones stay, so that a person can see them.
      return added.length === 0 && problem !== null ? { given, problem } : { given: withoutRepeats([...results.map((item) => item.given), ...added]), problem };
    })();
    units.set(unit.id, { unit, above: one.above, before: one.before, ...next });
  }
  const recorded = { ...match, units, unknown: match.unknown + entries.filter(({ unitId }) => !asked.has(unitId)).length };
  const pass = group.pass === "first" && openUnits(recorded, group, set).length > 0 ? "again" : "ended";
  return { ...recorded, groups: withGroup(match, groupId, { pass, failure: null }) };
}

// "Run again" of one group: a new call for its units with no good result, and one correction.
export function runGroupAgain(match: RuleMatch, groupId: string): RuleMatch {
  const group = groupOf(match, groupId);
  return group === undefined ? match : { ...match, groups: withGroup(match, groupId, { pass: group.pass === "ended" ? "first" : group.pass, failure: null }) };
}

// The state of a unit:
// - done: each result is good. With no result, the unit has no rule.
// - not-built: the calls ended with a problem or a fault. results still has the good ones.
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
  failure: MatchFailure | null;
  openLines: string[];
};

function openLinesOf(text: string, given: readonly GivenResult[]): string[] {
  if (given.length === 0 || !text.includes("\n")) return [];
  const find = specQuoteFinder(text);
  const quotes = given.flatMap(({ quote }) => find(quote) ?? []);
  let after = 0;
  const lines = text.split("\n").map((line) => ({ line, start: after, end: (after += line.length + 1) - 1 }));
  return lines.filter(({ line, start, end }) => /[\p{L}\p{N}]/u.test(line) && !quotes.some((quote) => quote.start < end && start < quote.end)).map(({ line }) => line.trim());
}

// Each unit of the specification one time, in order, with its results for the set.
export function matchedUnits(match: RuleMatch, set: QuestionSet): MatchedUnit[] {
  return match.groups.flatMap(({ id: groupId, unitIds, pass, failure }) =>
    unitIds.map((unitId): MatchedUnit => {
      const one = match.units.get(unitId)!;
      const { results, wrong } = checkUnit(match, one, set);
      const isGood = one.given !== null && one.problem === null && wrong.length === 0;
      const state = isGood ? "done" : failure !== null ? "failed" : pass === "ended" ? "not-built" : "waiting";
      return { unit: one.unit, groupId, state, results, wrong, problem: one.problem, failure: isGood ? null : failure, openLines: openLinesOf(one.unit.text, one.given ?? []) };
    }),
  );
}

// The counts add up to the number of the units.
export function matchCounts(units: readonly MatchedUnit[]): { done: number; notBuilt: number; failed: number; waiting: number } {
  const count = (state: MatchedUnit["state"]) => units.filter((unit) => unit.state === state).length;
  return { done: count("done"), notBuilt: count("not-built"), failed: count("failed"), waiting: count("waiting") };
}
