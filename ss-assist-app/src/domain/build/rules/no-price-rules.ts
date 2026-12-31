import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "./record";
import { checkResult, type CheckedResult } from "./result";
import type { Review } from "./review";

// The referral of each cover that the person can choose and that has no price in the rating (slice 12 Part B Task 26b). SchemeServe gives
// a price that leaves such a cover out, and it says nothing. So a case with the cover refers to an underwriter by default (Nic, 2026-12-31).
//
// The rule is never fixed. A switch for each cover takes it out, and an underwriter can take the rule out in SchemeServe later. Some schemes
// have agents who pay in bulk and in arrears, and they can need another behaviour.

// chosenBy: each answer that chooses the cover. Empty when the specification names no question for it.
export type NoPriceCover = { name: string; chosenBy: { question: string; answer: string }[] };

// What the rules of the specification give (specReferrals).
// - withoutRules: the person imports with no rules, so the bundle cannot have the referral.
// - accepted: the rules that go in the bundle. levels: the different authority levels that the person chose for its referrals.
export type SpecReferrals = { withoutRules?: boolean; accepted?: readonly RuleSource[]; levels?: readonly number[] };

// - refers: the bundle gets the rule of source.
// - refers-already: a rule of the specification refers the same answer. references has the codes of these rules.
// - without: the person gives a price without the cover.
// - needs-level: the person must give an authority level, because Assist does not make one up.
// - no-rule: no rule can refer the case. reason says why.
export type NoPriceView = { cover: string; chosenBy: NoPriceCover["chosenBy"] } & (
  | { state: "refers"; level: number; source: RuleSource }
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
  noRules: "You import with no rules, so no rule refers the case.",
} as const;

const nameKey = (name: string) => name.trim().toLowerCase();
const isLevel = (level: number | undefined): level is number => level !== undefined && Number.isInteger(level) && level >= 1 && level <= 10;

type Tests = CheckedResult["rules"][number];
const keysOf = (tests: Tests) => tests.map((one) => JSON.stringify([one.measure, one.question, one.column, one.operator, one.testValue]));
// True when the rule applies to each case that has the answer. A rule for one insurer does not.
const refersFor = ({ result, insurerId = 0 }: RuleSource, tests: Tests) => {
  const own = keysOf(tests);
  return result.kind === "refer" && insurerId === 0 && result.rules.some((rule) => rule.length > 0 && keysOf(rule).every((key) => own.includes(key)));
};

export function noPriceRules({ covers, set, rules = {}, pricedWithout, level: given }: NoPriceInput): NoPriceView[] {
  const levels = rules.levels ?? [];
  const level = given ?? (levels.length === 1 ? levels[0] : undefined);
  const without = new Set(pricedWithout.map(nameKey));
  return covers.map(({ name, chosenBy }): NoPriceView => {
    const base = { cover: name, chosenBy };
    const checked = checkResult(
      {
        unitId: `no-price:${name}`,
        kind: "refer",
        anyOf: chosenBy.map(({ question, answer }) => [{ question, measure: "answer", test: "is", answers: [answer] }]),
        reason: noPriceText(name),
        authorityLevel: isLevel(level) ? level : null,
        endorsement: null,
        untested: null,
        untestedKinds: [],
      },
      { set, endorsements: [] },
    );
    if (checked.ok && !rules.withoutRules) {
      const same = checked.result.rules.map((tests) => (rules.accepted ?? []).filter((source) => refersFor(source, tests)));
      if (same.every((found) => found.length > 0)) return { ...base, state: "refers-already", references: [...new Set(same.flat().flatMap(({ reference }) => reference ?? []))] };
    }
    if (without.has(nameKey(name))) return { ...base, state: "without" };
    if (chosenBy.length === 0) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noQuestion };
    if (rules.withoutRules) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules };
    if (!checked.ok) return { ...base, state: "no-rule", reason: checked.faults.map(({ text }) => text).join(" ") };
    return isLevel(level) ? { ...base, state: "refers", level, source: { result: checked.result, reference: null } } : { ...base, state: "needs-level" };
  });
}

// The rules for rulesParts (hand-over-rules.ts). Give none with "Import with no ratings".
export const noPriceReferrals = (views: readonly NoPriceView[]): RuleSource[] => views.flatMap((view) => (view.state === "refers" ? [view.source] : []));

// What the review of the rules gives. Only a level that the person chose counts, and not a level of the specification.
export function specReferrals({ items, accepted }: Pick<Review, "items" | "accepted">, withoutRules = false): SpecReferrals {
  const levels = items.flatMap(({ state, rule, choice }) => (state === "built" && rule?.result.kind === "refer" && choice.level !== undefined ? [choice.level] : []));
  return { withoutRules, accepted: accepted.rules, levels: [...new Set(levels)] };
}
