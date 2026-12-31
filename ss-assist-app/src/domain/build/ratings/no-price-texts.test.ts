import { describe, expect, it } from "vitest";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { garage, garageSet, list } from "../../../../test/rating-fixed";
import type { QuestionSet } from "../../question-set/types";
import type { SpecReferrals } from "../rules/no-price-rules";
import type { RuleSource } from "../rules/record";
import { agree, changeResult, type RatingEdit } from "./edits";
import { ratingsPart } from "./hand-over-ratings";
import type { Cell, RatingItem, RatingSpec } from "./items";
import { idleLine, NO_PRICE_TEXTS, withoutIdleWords } from "./no-price-texts";
import { wordsQuestion } from "./price-text";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The texts that Assist thinks change no price, and the ones that each block (slice 12 Part B Task 24). The garage and its texts are made up.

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
  return { left: made.spec.items[0]!.openWords?.flatMap(({ said }) => said?.words ?? []) ?? [], idle: made.idle.flatMap(({ idle = [] }) => idle.map(idleLine)) };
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
    ["the limit has a second amount", "A limit of £8,000 is £96", ["£8,000", "£96"], {}],
    ["the limit has another number", "The limit is £8,000 for 3 tows", ["£8,000"], {}],
    ["the option has another number", "Breakdown | £600 | £96", ["£600", "£96"], {}],
    ["the number is no whole number", "A trailer x 1.5", ["1.5"], {}],
    ["the count is large", "Two drivers, 96", ["96"], {}],
    ["a rule tests the same number, and the text has a percentage", "Vans: 50% off", ["50%"], { rules: [rule("BreakdownYN", "50", "Vans above 50")] }],
  ])("still blocks when %s", (_, text, words, given) => {
    expect(run(text, words, given)).toEqual({ left: words, idle: [] });
  });

  it("keeps the question for the other words only", () => {
    expect(run("Breakdown of two cars at £96", ["two", "£96"], { rules: [rule("BreakdownYN", "2", "Breakdown of more than two cars")] }).left).toEqual(["£96"]);
  });
});

// Code cannot prove that a text is harmless. So one question is for all of them.
describe("The question about the texts that change no price", () => {
  const review = (lines: Record<string, string>, { rules = {}, edits = [], textsWithPrice = [] }: { rules?: SpecReferrals; edits?: RatingEdit[]; textsWithPrice?: string[] } = {}) =>
    reviewRating({ read: withTax(garage(set, null, lines).spec), set, edits, settings: { ...RATING_SETTINGS, textsWithPrice }, cases: [], rules: { levels: [7], ...rules } });
  const one = { "- Breakdown": "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow" };
  const two = { "- Breakdown": "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow. The first two are the same" };
  const asked = ({ open }: ReturnType<typeof review>) => open.filter(({ label }) => label === NO_PRICE_TEXTS);
  const blocking = ({ open }: ReturnType<typeof review>) => open.filter(isOtherBlock);
  const yes = (found: ReturnType<typeof review>, edits: RatingEdit[] = []) => { const [own] = asked(found); return agree(edits, own!.item, own!.agreeTo!, own!.label); };
  const LINE = 'Breakdown: "The limit is £8,000 for any one tow". It is a limit of the cover.';

  it("is one question that blocks, for all of the texts", () => {
    const found = review(two);
    expect(blocking(found)).toEqual(asked(found));
    expect(asked(found)).toMatchObject([{ kind: "check", blocks: true, does: "They change no price", idle: [{ label: "Breakdown", text: "The limit is £8,000 for any one tow" }, { text: "The first two are the same" }] }]);
    expect(asked(found)[0]!.reason).toMatch(/^Assist thinks that these 2 texts change no price\. Is that correct\? /);
    expect(asked(review(one))[0]!.reason).toBe(`Assist thinks that this text changes no price. Is that correct? ${LINE}`);
  });

  it("does not block after the answer, and the hand over has the texts", () => {
    const found = review(one, { edits: yes(review(one)) });
    expect(blocking(found)).toEqual([]);
    expect(found.agreed.map(({ label }) => label)).toEqual([NO_PRICE_TEXTS]);
    const part = ratingsPart({ review: found, settings: RATING_SETTINGS, units: [] } as unknown as Parameters<typeof ratingsPart>[0])({ set, parts: { rules: [] } } as unknown as Parameters<ReturnType<typeof ratingsPart>>[0]);
    expect(part.notes).toContain(`The rating does not use these texts, because you said that they change no price. ${LINE}`);
  });

  it("opens again after a new text, and after a later change of the rating", () => {
    const edits = yes(review(one));
    expect(asked(review(two, { edits }))).toHaveLength(1);
    const { spec } = garage(set, null, one);
    const { id } = spec.items.find(({ label }) => label === "Breakdown")!;
    const later = changeResult(withTax(spec), edits, id, 0, { state: "built", value: "52" });
    const changed = review(one, { edits: later });
    expect(asked(changed)).toHaveLength(1);
    expect(asked(review(one, { edits: yes(changed, later) }))).toEqual([]);
  });

  it("gives a text its own question when the person says that it changes the price", () => {
    const [first, second] = asked(review(two))[0]!.idle!;
    const found = review(two, { textsWithPrice: [first!.key] });
    expect(asked(found)).toMatchObject([{ idle: [second] }]);
    expect(blocking(found).filter(({ label }) => label !== NO_PRICE_TEXTS)).toMatchObject([{ reason: expect.stringContaining('does not use "£8,000"') }]);
    expect(asked(review(two, { textsWithPrice: [first!.key, second!.key] }))).toEqual([]);
  });

  it("does not take the name of a class as a number", () => {
    expect(review({ "- Breakdown": "- Breakdown costs £48 for the policy of a C3 garage" }).open.flatMap(({ reason, blocks }) => (blocks && reason.includes('"3"') ? [reason] : []))).toEqual([]);
  });
});
