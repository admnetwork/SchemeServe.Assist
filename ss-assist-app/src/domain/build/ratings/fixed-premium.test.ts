import { describe, expect, it } from "vitest";
import { garage, garageSet, guestHouse, guestSet, limitQuestion, staffQuestion } from "../../../../test/rating-fixed";
import type { QuestionSet } from "../../question-set/types";
import { ratingReferrals } from "./hand-over-ratings";
import { bundleRules } from "../rules/record";
import type { PriceCase } from "./case";
import { changeChoice, changeCovers, changeResult, type RatingEdit } from "./edits";
import { exampleCases } from "./example-cases";
import type { RatingSpec } from "./items";
import { reviewRating, withTax, type ReviewInput } from "./review";
import { RATING_SETTINGS } from "./settings";

// The covers with a fixed price for the policy (slice 12 Part B Task 24), with two made-up schemes. The hand calculations are in the comments.

const set = garageSet();
const { spec: read } = garage();
const idOf = (label: string, spec = read) => spec.items.find((item) => item.label === label)!.id;
const POLICY = { LiabilityYN: "Yes", BreakdownYN: "Yes", KeysYN: "Yes", WindscreenYN: "No", ClaimsYN: "No" };
const caseOf = (answers: Record<string, string> = {}): PriceCase => ({ answers: { ...POLICY, ...answers }, properties: [{ MP_StockSI: "100000", MP_Alarm: "None" }] });
const taxed = (spec: RatingSpec): { read: RatingSpec; edits: RatingEdit[] } => {
  const all = withTax(spec);
  return { read: all, edits: changeResult(all, [], "ipt", 0, { state: "built", value: "12" }) };
};

function review(answers: Record<string, string>[], more: Partial<Omit<ReviewInput, "edits">> & { edits?: (read: RatingSpec) => RatingEdit[] } = {}) {
  const { edits, read: own = read, ...others } = more;
  const base = taxed(own);
  return reviewRating({ set, settings: RATING_SETTINGS, cases: answers.map((one, index) => ({ id: `case-${index}`, label: "", priced: caseOf(one) })), rules: { levels: [7] }, ...others, read: base.read, edits: [...base.edits, ...(edits?.(base.read) ?? [])] });
}
const amounts = (...args: Parameters<typeof review>) => review(...args).examples.map(({ now }) => ("amounts" in now ? now.amounts : now.text));

describe("The read of a fixed price", () => {
  it("makes a cover with no sum insured, and takes the default limit from the sentence of the specification", () => {
    expect(read.covers).toContainEqual({ name: "Road liability", selectedBy: { question: "LiabilityYN", answer: "Yes" } });
    const item = read.items.find(({ label }) => label === "Road liability")!;
    expect(item).toMatchObject({ basis: "fixed", factors: [], choice: { fact: "The limit of the road liability", used: "£2 million", source: "The standard limit is £2m." } });
    expect(item.cells).toMatchObject([{ label: "£1 million", state: "built", value: "0" }, { label: "£2 million", state: "built", value: "85" }, { label: "£5 million", state: "refer" }]);
    expect(read.notBuilt ?? []).toEqual([]);
  });

  it("asks with the words of the specification, and does not block", () => {
    const { open, faults } = review([]);
    expect(faults).toEqual([]);
    const asked = open.filter(({ label }) => label === "Road liability");
    expect(asked).toEqual([expect.objectContaining({ kind: "check", does: "Use £2 million", reason: 'No question asks this: The limit of the road liability. The rating uses £2 million, because the specification says: "The standard limit is £2m."' })]);
    expect(asked[0]).not.toHaveProperty("blocks");
  });

  it("refers each case when the specification gives no default, and asks", () => {
    const { spec } = guestHouse();
    expect(spec.items.find(({ label }) => label === "Guest injury")).toMatchObject({ choice: { fact: "The amount of the cover", used: null } });
    const { noPrice, open } = review([], { read: spec, set: guestSet() });
    expect(noPrice.map(({ cover, state }) => [cover, state])).toContainEqual(["Guest injury", "refers"]);
    expect(open).toContainEqual(expect.objectContaining({ label: "Guest injury", does: "Refer each case", reason: "No question asks this: The amount of the cover. The specification gives no default, so each case with Guest injury refers to an underwriter." }));
  });

  it.each([["the row that refers in the reply", false], ["the row that refers given as a rule", true]])("refers each case with staff, with %s", (_, isLost) => {
    const { spec } = guestHouse({ isLost });
    const staff = spec.items.find(({ label }) => label === "Staff injury")!;
    expect(staff.cells.map(({ label, state }) => [label, state])).toEqual([["Office staff", "built"], ["Kitchen staff", "refer"]]);
    expect(staff.choice).toMatchObject({ used: null });
    const own = review([], { read: spec, set: guestSet() });
    expect(own.noPrice).toContainEqual(expect.objectContaining({ cover: "Staff injury", state: "refers" }));
  });

  it("puts a price for each thing aside, because the rating has one amount for the policy", () => {
    const { aside, spec } = guestHouse();
    expect(aside).toMatchObject([{ given: { label: "Boiler repair" }, reasons: ["The specification gives this premium for each boiler, and Assist can build a fixed premium for the policy only."] }]);
    expect(spec.noPrice).toMatchObject([{ name: "Boiler repair" }]);
  });
});

describe("The price of a policy with three fixed covers", () => {
  it("has the covers with IPT and the commission, and no loading changes them", () => {
    expect(amounts([{}, { ClaimsYN: "Yes" }, { LiabilityYN: "No", BreakdownYN: "No", KeysYN: "No" }])).toMatchObject([
      // 100 x 4.00 = 400.00. 400.00 + 85.00 + 48.00 + 12.00 = 545.00. IPT 65.40, fee 30.00. Commission 20% is 109.00.
      { net: "545.00", ipt: "65.40", fee: "30.00", total: "640.40", insurerCommission: "109.00" },
      // Only the stock gets 10%: 440.00 + 145.00 = 585.00. IPT 70.20.
      { net: "585.00", ipt: "70.20", total: "685.20" },
      { net: "400.00", ipt: "48.00", total: "478.00" },
    ]);
  });

  it.each([["multiply"], ["add"]] as const)("gets a loading when the person ticks the cover, with loadings that %s", (loadings) => {
    const edits = (spec: RatingSpec) => changeCovers(spec, [], idOf("Previous claims"), ["Stock", "Breakdown"], ["Stock"]);
    // 440.00 + 52.80 + 85.00 + 12.00 = 589.80. IPT 70.776.
    expect(amounts([{ ClaimsYN: "Yes" }], { edits, settings: { ...RATING_SETTINGS, loadings } })).toMatchObject([{ net: "589.80", ipt: "70.78", total: "690.58" }]);
  });

  it("counts for the smallest premium of the policy", () => {
    const small = (answers: Record<string, string>) => ({ ...caseOf(answers), properties: [{ MP_StockSI: "1000", MP_Alarm: "None" }] });
    const base = taxed(read);
    const { examples } = reviewRating({ ...base, set, settings: RATING_SETTINGS, rules: { levels: [7] }, cases: ([{}, { LiabilityYN: "No" }] as Record<string, string>[]).map((one, index) => ({ id: String(index), label: "", priced: small(one) })) });
    // 4.00 + 85.00 + 48.00 + 12.00 = 149.00. Without the liability it is 64.00, and the smallest premium is 100.00.
    expect(examples.map(({ now }) => now)).toMatchObject([{ amounts: { net: "149.00" } }, { amounts: { net: "100.00" } }]);
  });

  it("gives the uplift to each cover at a renewal, and half of the price back when an adjustment removes a cover", () => {
    const cases = ([{}, { BreakdownYN: "No" }] as Record<string, string>[]).map((one, index) => ({ id: String(index), label: "", priced: caseOf(one) }));
    const base = taxed(read);
    const { others } = reviewRating({ ...base, set, settings: RATING_SETTINGS, rules: { levels: [7] }, cases });
    const amountOf = (type: string) => others.find((one) => one.type === type)!.now;
    // The second case has no breakdown: 400.00 + 85.00 + 12.00 = 497.00. The difference is -48.00, and half of the term is -24.00.
    // IPT -2.88, fee 30.00: 3.12.
    expect(amountOf("adjustment")).toMatchObject({ amounts: { net: "-24.00", ipt: "-2.88", fee: "30.00", total: "3.12" } });
    // 497.00 x 1.05 = 521.85. IPT 62.622, fee 30.00: 614.47.
    expect(amountOf("renewal")).toMatchObject({ amounts: { net: "521.85", ipt: "62.62", total: "614.47" } });
    const { others: full } = reviewRating({ ...base, set, settings: RATING_SETTINGS, rules: { levels: [7] }, cases: cases.slice(0, 1) });
    // 545.00 x 1.05 = 572.25. IPT 68.67, fee 30.00: 670.92.
    expect(full.find(({ type }) => type === "renewal")!.now).toMatchObject({ amounts: { net: "572.25", ipt: "68.67", total: "670.92" } });
  });
});

describe("The choice of the person", () => {
  const liability = idOf("Road liability");
  const pick = (to: string | null) => (spec: RatingSpec) => changeChoice(spec, [], liability, to);

  it("changes the price, and Assist no longer asks", () => {
    const picked = review([{}], { edits: pick("£1 million") });
    // 545.00 without 85.00.
    expect(picked.examples[0]!.now).toMatchObject({ amounts: { net: "460.00" } });
    expect(picked.open.filter(({ label }) => label === "Road liability")).toEqual([]);
    expect(picked.places).toContainEqual(expect.objectContaining({ state: "applied", edit: expect.objectContaining({ kind: "choice", was: "£2 million", to: "£1 million" }) }));
    expect(changeChoice(read, pick("£1 million")(read), liability, "£2 million")).toEqual([]);
  });

  it.each([["£5 million"], [null]])("refers each case with %s, and a price takes the referral away", (to) => {
    expect(review([{}], { edits: pick(to) }).noPrice).toContainEqual(expect.objectContaining({ cover: "Road liability", state: "refers" }));
    expect(review([{}], { edits: pick("£2 million") }).noPrice.map(({ cover }) => cover)).toEqual(["Windscreen"]);
  });

  it("gives a cover that only refers a price, and the referral goes", () => {
    const edits = (spec: RatingSpec) => changeResult(spec, [], idOf("Windscreen"), 0, { state: "built", value: "9" });
    const own = review([{ WindscreenYN: "Yes" }], { edits });
    expect(own.noPrice).toEqual([]);
    expect(own.examples[0]!.now).toMatchObject({ kind: "price", amounts: { net: "554.00" } });
    expect(review([{ WindscreenYN: "Yes" }]).examples[0]!.now).toMatchObject({ kind: "part", reasons: ["Windscreen: Windscreen"] });
  });
});

describe("A question for the limit or the kind", () => {
  const tests = (own: ReturnType<typeof review>, of: QuestionSet) => bundleRules(ratingReferrals(own), { set: of, authorityLevel: 0 }).map(({ rule }) => rule.conditions.map(({ testValue, parameters }) => [parameters.at(-1)?.value, testValue]));

  it("gives the price of each answer, and one answer refers", () => {
    const own = garageSet(limitQuestion());
    const { spec } = garage(own, "RoadLimit");
    expect(spec.items.find(({ label }) => label === "Road liability")).not.toHaveProperty("choice");
    const result = review([{ RoadLimit: "1m" }, { RoadLimit: "2m" }, { RoadLimit: "5m" }], { read: spec, set: own });
    expect(result.faults).toEqual([]);
    expect(result.examples.map(({ now }) => ("amounts" in now ? [now.kind, now.amounts.net] : now.text))).toEqual([["price", "460.00"], ["price", "545.00"], ["part", "460.00"]]);
    expect(tests(result, own)).toContainEqual([["LiabilityYN", "Yes"], ["RoadLimit", "5m"]]);
  });

  it("does the same for the kind of staff", () => {
    const own = guestSet(staffQuestion());
    const { spec } = guestHouse({ staff: "StaffKind" }, own);
    const staff = spec.items.find(({ label }) => label === "Staff injury")!;
    expect(staff).toMatchObject({ factors: [{ question: "StaffKind", kind: "answers" }], cells: [{ value: "64" }, { state: "refer" }] });
    expect(tests(review([], { read: spec, set: own }), own)).toContainEqual([["StaffYN", "Yes"], ["StaffKind", "Kitchen"]]);
  });
});

it("has the covers with a price in the examples of the editor", () => {
  const { read: all, edits } = taxed(read);
  const cases = exampleCases(all, set);
  const { examples } = reviewRating({ read: all, set, edits, settings: RATING_SETTINGS, cases });
  // 400 x 4.00 = 1,600.00. The next example has 85.00, 48.00, and 12.00 too.
  expect(examples.slice(0, 2).map(({ now }) => now)).toMatchObject([{ kind: "price", amounts: { net: "1600.00" } }, { kind: "price", amounts: { net: "1745.00" } }]);
});

it("does not charge a cover that no question chooses, before the person agrees", () => {
  const spec = structuredClone(read);
  delete spec.covers.find(({ name }) => name === "Breakdown")!.selectedBy;
  expect(review([], { read: spec }).open).toContainEqual(expect.objectContaining({ label: "Breakdown", blocks: true, does: "Price it in each case" }));
});
