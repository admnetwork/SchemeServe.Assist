import type { QuestionSet } from "../../question-set/types";
import { insideFinder } from "../rules/compare";
import { checkResult, type CheckedResult, type RuleResultCondition } from "../rules/result";
import type { ReviewItem } from "../rules/review";
import type { Cell, RatingItem } from "./items";

// The rule of the specification that refers a cell of a rate table (slice 12 Task 20b, slice 18 Task 9). A cell can say "Refer", but only a
// rule refers a case. A rule refers the cell when it refers or declines each case of the cell. A rule for some of the cases is no answer,
// because SchemeServe can then give a price for the others.

// isOpen: the rule needs a decision, so the bundle does not have it yet.
export type ReferringRule = { text: string; isOpen: boolean };
export type ReferringItem = Pick<ReviewItem, "state" | "rule" | "sources">;

const textOf = ({ sources: [source], rule }: ReferringItem): string => {
  const quote = source?.quote ?? null;
  return quote === null ? (rule?.result.reason ?? "") : source!.unit.text.slice(quote.start, quote.end).trim();
};

// The cases of the cell, as a referral that code can compare. Undefined when the cell has no condition, or one that no rule can test.
function casesOf({ factors, cells }: RatingItem, index: number, set: QuestionSet): CheckedResult | undefined {
  const tests = factors.flatMap(({ question }, factor): RuleResultCondition[] => {
    const match = cells[index]?.when[factor];
    if (match === undefined || match.kind === "any") return [];
    if (match.kind === "answers") return [{ question, measure: "answer", test: "is", answers: match.answers }];
    const limit = (test: "at-least" | "at-most", value: string | undefined): RuleResultCondition[] => (value === undefined ? [] : [{ question, measure: "answer", test, answers: [value] }]);
    return [...limit("at-least", match.from), ...limit("at-most", match.to)];
  });
  if (tests.length === 0) return undefined;
  const checked = checkResult({ unitId: "", kind: "refer", anyOf: [tests], reason: "Refer", authorityLevel: null, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  return checked.ok ? checked.result : undefined;
}

// set has the questions of the rules and of the rates. The editor asks again at each render, so the answer of a cell stays.
export function ruleFinder(set: QuestionSet, items: readonly ReferringItem[]): (cell: { item: RatingItem; cell: number }) => ReferringRule | undefined {
  const isInside = insideFinder(set);
  const rules = items
    .filter(({ state, rule }) => (state === "built" || state === "decision") && (rule?.result.kind === "refer" || rule?.result.kind === "decline"))
    .sort((a, b) => Number(a.state === "decision") - Number(b.state === "decision"));
  const known = new WeakMap<Cell, ReferringRule | null>();
  return ({ item, cell }) => {
    const key = item.cells[cell];
    if (key === undefined) return undefined;
    let found = known.get(key);
    if (found === undefined) {
      const cases = casesOf(item, cell, set);
      const rule = cases === undefined ? undefined : rules.find((one) => isInside(cases, one.rule!.result));
      found = rule === undefined ? null : { text: textOf(rule), isOpen: rule.state === "decision" };
      known.set(key, found);
    }
    return found ?? undefined;
  };
}
