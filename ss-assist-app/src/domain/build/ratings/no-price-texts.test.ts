import { describe, expect, it } from "vitest";
import { garage, garageSet, list } from "../../../../test/rating-fixed";
import type { QuestionSet } from "../../question-set/types";
import type { SpecReferrals } from "../rules/no-price-rules";
import type { RuleSource } from "../rules/record";
import { ratingsPart } from "./hand-over-ratings";
import type { Cell, RatingItem, RatingSpec } from "./items";
import { NO_PRICE_TEXTS, withoutIdleWords } from "./no-price-texts";
import { wordsQuestion } from "./price-text";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The texts that change no price, and the ones that still block (slice 12 Part B Task 24). The garage and its texts are made up.

const base = garageSet();
const set: QuestionSet = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...list("TowLimit", "£300", "£600"), text: "Breakdown limit of the tow" }, { ...list("KeyLimit", "£450"), text: "Limit of the keys" }] } : page)) };
const { spec: own } = garage(set, null);
const built = (value: string, more: Partial<Cell> = {}): Cell => ({ label: value, when: [], state: "built", value, ...more }) as Cell;
const labelOf = (wanted: string) => own.items.find(({ label }) => label === wanted)!;
type Case = { label?: string; item?: Partial<RatingItem>; spec?: Partial<RatingSpec>; rules?: RuleSource[] };
// The words that still block, and the closed list.
function run(text: string, words: string[], { label = "Breakdown", item = {}, spec = {}, rules = [] }: Case = {}) {
  const first: RatingItem = { ...labelOf(label), ...item };
  const items = [{ ...first, openWords: [wordsQuestion(text, words, first)] }, ...own.items.filter(({ id }) => id !== first.id), ...(spec.items ?? [])];
  const made = withoutIdleWords({ ...own, ...spec, items }, set, rules);
  return { left: made.spec.items[0]!.openWords?.flatMap(({ said }) => said?.words ?? []) ?? [], idle: made.idle.flatMap(({ idle = [] }) => idle) };
}
const rule = (question: string, testValue: string, reason: string): RuleSource => ({ reference: null, result: { unitId: "R1", kind: "refer", reason, authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [], rules: [[{ measure: "answer", question, column: null, operator: "Greater_Than", testValue }]] } });
const loading = (id: string, cells: Cell[], section = "s1"): RatingItem => ({ ...labelOf("Previous claims"), id, label: id, cells, adds: { section, quote: "Add them" } });
const group = { item: { ...loading("Lift", [built("12")]), id: "lift" }, spec: { items: [loading("Pit", [built("18", { when: [{ kind: "range", from: "1980" }] } as Partial<Cell>)])] } };

describe("A text that changes no price", () => {
  it.each<[string, string, string[], Case, string]>([
    ["a rule tests the number", "Breakdown of more than 7 vans", ["7"], { rules: [rule("BreakdownYN", "7", "Breakdown of more than 7 vans")] }, "A rule of the specification tests it."],
    ["a list has the limit", "Breakdown | £600", ["£600"], {}, 'It is an option of "Breakdown limit of the tow".'],
    ["the text gives a limit of the cover", "The limit is £8,000 for any one tow", ["£8,000"], {}, "It is a limit of the cover."],
    ["the points give the number", "Put 0.30% on that rate, so a van pays 0.75%", ["0.75%"], { item: { cells: [built("0.45"), built("0.75", { plus: { cell: 0, value: "0.30" } })] } }, "A rate or a loading of the rating has this number."],
    ["the factor has the word", "For a trailer, multiply it by 1.10", ["multiply"], { label: "Previous claims", item: { isFactor: true } }, "The rating multiplies by the factor."],
    ["an example of loadings that add", "A 1985 garage with a lift is plus 30%, and not 12% and then 18%", ["1985", "30%", "12%", "18%"], group, "It is an example of the loadings that add."],
    ["there is no price and no comparison", "The client can have two of these", ["two"], {}, "The text has no price, no percentage, and no comparison."],
  ])("goes in the closed list when %s", (_, text, words, given, reason) => {
    expect(run(text, words, given)).toEqual({ left: [], idle: [`${given.item?.label ?? given.label ?? "Breakdown"}: "${text}". ${reason}`] });
  });

  it("goes in the closed list when another question that blocks has the number", () => {
    const absent = { label: "Smallest charge", reason: "SchemeServe has no action for it.", source: "The smallest charge is £35.", changes: ["Breakdown"], values: ["35"] };
    const text = "The smallest charge is £35";
    expect(run(text, ["£35"], { spec: { notBuilt: [absent] } })).toEqual({ left: [], idle: [`Breakdown: "${text}". The question about "Smallest charge" has it.`] });
    // The question then has another number, another text, or no price that it changes.
    for (const other of [{ values: ["40"] }, { source: "Another text" }, { changes: [] }]) expect(run(text, ["£35"], { spec: { notBuilt: [{ ...absent, ...other }] } }).left).toEqual(["£35"]);
  });

  it("goes in the closed list when the fee for a change has the words", () => {
    const fee = { ...labelOf("Policy fee"), id: "change", appliesTo: "adjustment" as const, cells: [built("22")], source: { section: "", text: "£30 for a new policy, and £22 each time it changes" } };
    const text = "£30 for a new policy, and £22 each time it changes";
    expect(run(text, ["each time"], { label: "Policy fee", spec: { items: [fee] } }).left).toEqual([]);
    expect(run(text, ["each time"], { label: "Policy fee" }).left).toEqual(["each time"]);
    expect(run(text, ["each time"], { label: "Policy fee", spec: { items: [{ ...fee, cells: [built("25")] }] } }).left).toEqual(["each time"]);
  });
});

describe("A text that can change the price", () => {
  it.each<[string, string, string[], Case]>([
    ["nothing uses the amount", "Breakdown is £96 for a taxi", ["£96"], {}],
    ["nothing uses the percentage", "Vans are 4%", ["4%"], {}],
    ["the text charges for the limit", "For a limit of £600 the price is another one", ["£600"], {}],
    ["the limit has a condition", "Above a limit of £8,000 the second line applies", ["£8,000"], {}],
    ["the list is of another cover", "Breakdown | £450", ["£450"], {}],
    ["a rule tests the number of another thing", "Breakdown of more than 7 vans", ["7"], { rules: [rule("OtherQuestion", "7", "Too many boats")] }],
    ["a percentage of the example is no loading of the group", "With a lift it is plus 31%, and not 12% and then 18%", ["31%", "12%", "18%"], group],
    ["the group has a largest loading", "Never more than 30%, also with 12% and 18%", ["30%", "12%", "18%"], group],
    ["the number is a comparison", "More than two vans go in the second line", ["two"], {}],
    ["the text multiplies", "Two vans are double", ["Two", "double"], {}],
    ["the word is for each thing", "This is for each van", ["for each van"], {}],
    ["the item is no factor", "Multiply it for a trailer", ["Multiply"], { label: "Previous claims" }],
  ])("still blocks when %s", (_, text, words, given) => {
    expect(run(text, words, given)).toEqual({ left: words, idle: [] });
  });

  it("keeps the question for the other words only", () => {
    expect(run("Breakdown | £600 | £96", ["£600", "£96"]).left).toEqual(["£96"]);
  });
});

describe("The closed list", () => {
  const review = (lines: Record<string, string>, rules: SpecReferrals = {}) => reviewRating({ read: withTax(garage(set, null, lines).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7], ...rules } });
  const text = "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow";

  it("does not block, and the hand over has it", () => {
    const found = review({ "- Breakdown": text });
    expect(found.open.filter(({ blocks }) => blocks)).toEqual([]);
    expect(found.open.filter(({ label }) => label === NO_PRICE_TEXTS)).toMatchObject([{ kind: "check", idle: ['Breakdown: "The limit is £8,000 for any one tow". It is a limit of the cover.'] }]);
    const part = ratingsPart({ review: found, settings: RATING_SETTINGS, units: [] } as unknown as Parameters<typeof ratingsPart>[0])({ set, parts: { rules: [] } } as unknown as Parameters<ReturnType<typeof ratingsPart>>[0]);
    expect(part.notes).toContain('The rating does not use these texts, because they change no price. Breakdown: "The limit is £8,000 for any one tow". It is a limit of the cover.');
  });

  it("does not take the name of a class as a number", () => {
    expect(review({ "- Breakdown": "- Breakdown costs £48 for the policy of a C3 garage" }).open.flatMap(({ reason, blocks }) => (blocks && reason.includes('"3"') ? [reason] : []))).toEqual([]);
  });
});
