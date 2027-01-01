import type { QuestionSet } from "../../question-set/types";
import type { AcceptedQuestion } from "../spec-suggest";
import type { SettingChoice } from "./decision-questions";
import type { RuleSource } from "./record";
import { checkResult, type CheckedResult } from "./result";
import type { Review } from "./review";

// The referral of each cover that the person can choose and that has no price in the rating (slice 12 Part B Task 26b). SchemeServe gives
// a price that leaves such a cover out, and it says nothing. So a case with the cover refers to an underwriter by default (Nic, 2026-12-31).
//
// The rule is never fixed. A switch for each cover takes it out, and an underwriter can take the rule out in SchemeServe later. Some schemes
// have agents who pay in bulk and in arrears, and they can need another behaviour.

// chosenBy: each answer that chooses the cover. Empty when the specification names no question for it.
// always: each case has the cover, so its rule has no test and always applies.
export type NoPriceCover = { name: string; chosenBy: { question: string; answer: string }[]; always?: true };

// What the rules of the specification give (specReferrals).
// - withoutRules: the person imports with no rules, so the bundle cannot have the referral.
// - accepted, warnings: the rules and the warnings that go in the bundle. leftOut: the ones that the person left out. levels: the different authority levels that the person chose for its referrals.
// - required: what decides if a question is required after the rating (decision-questions.ts). They are lists, so that two values can be compared.
export type SpecReferrals = { withoutRules?: boolean; accepted?: readonly RuleSource[]; warnings?: readonly RuleSource[]; leftOut?: readonly RuleSource[]; levels?: readonly number[]; required?: { optional: readonly string[]; choices: readonly (readonly [string, SettingChoice])[]; added: readonly AcceptedQuestion[] } };

// - refers: the bundle gets the rule of source.
// - refers-already: a rule of the specification refers the same answer. references has the codes of these rules.
// - without: the person gives a price without the cover.
// - needs-level: the person must give an authority level, because Assist does not make one up.
// - no-rule: no rule can refer the case. reason says why.
// isMinimum: the smallest premium of a cover. about: what the rule tests, when Assist chose the question. more: its rules for the other types of quote.
export type NoPriceView = { cover: string; chosenBy: NoPriceCover["chosenBy"]; always?: true; isMinimum?: true; about?: string } & (
  | { state: "refers"; level: number; source: RuleSource; more?: RuleSource[] }
  | { state: "refers-already"; references: string[] }
  | { state: "without" }
  | { state: "needs-level" }
  | { state: "no-rule"; reason: string }
);

// pricedWithout and level are choices of the person (pricedWithout and noPriceLevel in ratings/settings.ts).
export type NoPriceInput = { covers: readonly NoPriceCover[]; set: QuestionSet; rules: SpecReferrals | undefined; pricedWithout: readonly string[]; level: number | undefined };

// A rule in SchemeServe has no name. Its reason is the text that the underwriter sees.
export const noPriceText = (cover: string) => `${cover} has no price in the rating. An underwriter must set it.`;

export const NO_PRICE_RULE_TEXT = {
  noQuestion: "The specification names no question that chooses this cover, so no rule can refer the case.",
  leftOut: "You left out the rule of the specification that refers this case.",
  noRules: "You import with no rules, so no rule refers the case.",
} as const;

const nameKey = (name: string) => name.trim().toLowerCase();
export const isLevel = (level: number | undefined): level is number => level !== undefined && Number.isInteger(level) && level >= 1 && level <= 10;

type Tests = CheckedResult["rules"][number];
type Test = Tests[number];
const number = (text: string) => (text.trim() === "" ? NaN : Number(text));

// True when each case of the tests makes the wanted test true. It can say false for a true one, and never the other way round.
function implies(tests: Tests, want: Test): boolean {
  const own = tests.filter(({ measure, question, column, measuredAt }) => measure === want.measure && measuredAt === want.measuredAt && question === want.question && column === want.column);
  const value = number(want.testValue);
  return own.some(({ operator, testValue }) => {
    const given = number(testValue);
    const isExact = operator === "Equal_To";
    if (isExact || operator === want.operator) if (testValue === want.testValue && (operator === want.operator || want.operator === "Greater_Than_Or_EqualTo" || want.operator === "Less_Than_Or_Equal_To")) return true;
    if (want.operator === "Not_Equal_To") {
      // A test of an answer or of a limit is false for an empty answer, or it has its own test for one (result.ts).
      if (want.testValue === "") return isExact || operator.startsWith("Greater") || operator.startsWith("Less");
      if (isExact) return testValue !== want.testValue;
      if (Number.isNaN(value) || Number.isNaN(given)) return false;
      return (operator === "Greater_Than" && given >= value) || (operator === "Greater_Than_Or_EqualTo" && given > value) || (operator === "Less_Than" && given <= value) || (operator === "Less_Than_Or_Equal_To" && given < value);
    }
    if (Number.isNaN(value) || Number.isNaN(given)) return false;
    const [isLow, isHigh] = [isExact || operator.startsWith("Greater"), isExact || operator.startsWith("Less")];
    if (want.operator === "Greater_Than") return isLow && (given > value || (given === value && operator === "Greater_Than"));
    if (want.operator === "Greater_Than_Or_EqualTo") return isLow && given >= value;
    if (want.operator === "Less_Than") return isHigh && (given < value || (given === value && operator === "Less_Than"));
    return want.operator === "Less_Than_Or_Equal_To" && isHigh && given <= value;
  });
}

// The codes of the rules that refer each case of the result, or undefined when a case has no rule. A rule for one insurer does not count.
export function refersEachCase(sources: readonly RuleSource[], { rules }: CheckedResult): string[] | undefined {
  const same = rules.map((tests) =>
    sources.filter(({ result, insurerId = 0, recordType }) => result.kind === "refer" && insurerId === 0 && recordType === undefined && result.rules.some((rule) => rule.length > 0 && rule.every((want) => implies(tests, want)))),
  );
  return same.every((found) => found.length > 0) ? [...new Set(same.flat().flatMap(({ reference }) => reference ?? []))] : undefined;
}

export function noPriceRules({ covers, set, rules = {}, pricedWithout, level: given }: NoPriceInput): NoPriceView[] {
  const levels = rules.levels ?? [];
  const level = given ?? (levels.length === 1 ? levels[0] : undefined);
  const without = new Set(pricedWithout.map(nameKey));
  return covers.map(({ name, chosenBy, always }): NoPriceView => {
    const base = { cover: name, chosenBy, ...(always ? { always } : {}) };
    const tested = checkResult(
      {
        unitId: `no-price:${name}`,
        kind: "refer",
        anyOf: chosenBy.map(({ question, answer }) => [{ question, measure: "answer", test: "is", answers: [answer] }]),
        reason: noPriceText(name),
        authorityLevel: isLevel(level) ? level : null,
        endorsement: null,
        // A result with no condition needs a text here. The rule does not keep it.
        untested: always ? "each case" : null,
        untestedKinds: [],
      },
      { set, endorsements: [] },
    );
    const checked = tested.ok && always ? { ok: true as const, result: { ...tested.result, untested: null, rules: [[]] } } : tested;
    const same = (sources: readonly RuleSource[] | undefined) => (checked.ok && !rules.withoutRules ? refersEachCase(sources ?? [], checked.result) : undefined);
    const already = same(rules.accepted);
    if (already !== undefined) return { ...base, state: "refers-already", references: already };
    if (without.has(nameKey(name))) return { ...base, state: "without" };
    if (chosenBy.length === 0 && !always) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noQuestion };
    if (rules.withoutRules) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules };
    if (same(rules.leftOut) !== undefined) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut };
    if (!checked.ok) return { ...base, state: "no-rule", reason: checked.faults.map(({ text }) => text).join(" ") };
    return isLevel(level) ? { ...base, state: "refers", level, source: { result: checked.result, reference: null } } : { ...base, state: "needs-level" };
  });
}

// The rules for the covers. ratingReferrals (ratings/hand-over-ratings.ts) gives them together with the rules for the cells.
export const noPriceReferrals = (views: readonly NoPriceView[]): RuleSource[] => views.flatMap((view) => (view.state === "refers" ? [view.source, ...(view.more ?? [])] : []));

// What the review of the rules gives. Only a level that the person chose counts, and not a level of the specification.
export function specReferrals({ items, accepted }: Pick<Review, "items" | "accepted">, withoutRules = false): SpecReferrals {
  const levels = items.flatMap(({ state, rule, choice }) => (state === "built" && rule?.result.kind === "refer" && choice.level !== undefined ? [choice.level] : []));
  const leftOut = items.flatMap(({ state, rule }) => (state === "left-out" && rule?.result.kind === "refer" ? [rule] : []));
  return { withoutRules, accepted: accepted.rules, warnings: accepted.warnings.map(({ result }) => ({ result, reference: null })), leftOut, levels: [...new Set(levels)] };
}
