import { describe, expect, it } from "vitest";
import { kennelRuleSet } from "../../../../test/rule-result";
import type { SpecReferrals } from "../rules/no-price-rules";
import { emptyNumbers } from "./empty-number";
import type { Cell, Cover, RatingItem, RatingSpec } from "./items";
import { pricedQuestions } from "./priced-questions";
import { RATING_SETTINGS } from "./settings";

// The questions whose answer sets a price (slice 18), and which of them can go through with no answer. All values are synthetic.

const FULL = kennelRuleSet();
const SET = { ...FULL, questionPages: FULL.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
const cell = (when: Cell["when"], more: Partial<Cell> = {}) => ({ label: "x", when, state: "built", value: "5", ...more }) as Cell;
const yes = { kind: "answers" as const, answers: ["Yes"] };
const any = { kind: "any" as const };
const item = (more: Partial<RatingItem>): RatingItem => ({ id: "one", label: "One", basis: "loading", target: { kind: "policy" }, factors: [], cells: [cell([])], source: { section: "", text: "" }, ...more });
const CARE: Cover = { name: "Care", sumInsured: "Fee", selectedBy: { question: "LicenceYN", answer: "Yes" } };
const RATE = item({ id: "care", basis: "per-1000", target: { kind: "cover", cover: "Care" } });
const ask = (question: string) => ({ factors: [{ question, kind: "answers" as const }], cells: [cell([yes])] });

function priced(spec: RatingSpec, { without = [], rules = { levels: [5] } }: { without?: string[]; rules?: SpecReferrals } = {}) {
  const referCells = emptyNumbers({ needs: new Map(), referrals: [], spec, set: SET, rules, noPrice: [], without, level: undefined });
  return [...pricedQuestions({ spec, referCells, settings: RATING_SETTINGS })].sort();
}

describe("pricedQuestions", () => {
  it("has the question of a rate, a fixed price, a loading, and the choice of a cover", () => {
    const fixed = item({ id: "visit", basis: "fixed", target: { kind: "cover", cover: "Visit" }, ...ask("AlarmYN") });
    const spec = { covers: [CARE, { name: "Visit" }], items: [{ ...RATE, ...ask("Region") }, fixed, item(ask("VetYN"))] };
    expect(priced(spec)).toEqual([["AlarmYN", "price"], ["LicenceYN", "cover"], ["Region", "price"], ["VetYN", "price"]]);
  });

  it("leaves out a sum and its bands when an empty answer refers the case, and has them when the person took the referral out", () => {
    const spec = { covers: [CARE], items: [{ ...RATE, ...ask("Fee") }] };
    expect(priced(spec)).toEqual([["LicenceYN", "cover"]]);
    expect(priced(spec, { rules: {} })).toEqual([["LicenceYN", "cover"]]);
    const [referral] = emptyNumbers({ needs: new Map(), referrals: [], spec, set: SET, rules: { levels: [5] }, noPrice: [], without: [], level: undefined });
    for (const more of [{ without: [referral!.key] }, { rules: { withoutRules: true } }]) expect(priced(spec, more)).toEqual([["Fee", "price"], ["LicenceYN", "cover"]]);
  });

  it("does not take the referral of one cover for the loading of another cover", () => {
    const spec = { covers: [CARE, { name: "Yard", sumInsured: "Dogs", selectedBy: { question: "VetYN", answer: "Yes" } }], items: [RATE, { ...RATE, id: "yard", target: { kind: "cover" as const, cover: "Yard" } }, item({ ...ask("Fee"), covers: ["Yard"] })] };
    expect(priced(spec)).toContainEqual(["Fee", "price"]);
    expect(priced({ ...spec, items: [RATE, item({ ...ask("Fee"), covers: ["Care"] })] })).not.toContainEqual(["Fee", "price"]);
  });

  it("has a sum of a cover that no question chooses, and says that its empty answer can mean no cover", () => {
    expect(priced({ covers: [{ name: "Care", sumInsured: "Fee" }], items: [RATE] })).toEqual([["Fee", "cover"]]);
  });

  it("has no question that changes no price", () => {
    const unused = [item({ factors: [{ question: "Region", kind: "answers" }], cells: [cell([any]), cell([yes], { state: "not-built" }), cell([yes], { state: "refer" })] }), item({ ...ask("VetYN"), covers: [] })];
    expect(priced({ covers: [CARE], items: unused })).toEqual([]);
  });

  it("has the number of a price for each thing only when nothing refers an empty one", () => {
    const spec = { covers: [{ name: "Visit" }], items: [item({ id: "visit", basis: "fixed", target: { kind: "cover", cover: "Visit" }, each: "Dogs" })] };
    expect(priced(spec)).toEqual([]);
    expect(priced(spec, { rules: { withoutRules: true } })).toEqual([["Dogs", "price"]]);
  });
});
