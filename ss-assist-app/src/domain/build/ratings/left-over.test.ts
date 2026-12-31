import { describe, expect, it } from "vitest";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { garage, garageSet } from "../../../../test/rating-fixed";
import { defaultOf, inUse } from "./choice";
import { agree } from "./edits";
import type { RatingSpec } from "./items";
import { prepareSet } from "./prepare-set";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";
import { isFree } from "./price-words";

// The words of a price that the rating does not use (slice 12 Part B Task 24). Both calculations use the same reading, so they agree on a
// wrong price. The garage is a made-up scheme.

const set = garageSet();
const review = (spec: RatingSpec, own = set) => reviewRating({ read: withTax(spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
const asked = (lines: Record<string, string>, label: string, own = set) => review(garage(own, null, lines).spec, own).open.filter((one) => one.label === label && one.blocks === true);
const GROUP = "These words are not in the rating";

describe("The words that the reading did not use", () => {
  it("asks nothing when the rating uses each number", () => {
    expect(review(garage().spec).open.filter(isOtherBlock)).toEqual([]);
  });

  it.each([
    ["a second amount", "- Breakdown costs £48 for the policy and £10 on top", "£10"],
    ["a number as a word", "- Breakdown costs £48 for the policy with three call outs", "three"],
    ["the next sentence", "- Breakdown costs £48 for the policy. The owner pays the first £25", "£25"],
    ["the next bullet with the name", "- Breakdown costs £48 for the policy\n- For breakdown abroad, add £17", "£17"],
  ])("asks about %s, with the words", (_, text, left) => {
    const open = asked({ "- Breakdown": text }, "Breakdown");
    expect(open).toHaveLength(1);
    expect(open[0]!.reason).toContain(`"${left}"`);
    expect(open[0]!.reason).toContain(text.split(/\n- |\. /).at(-1)!.replace("- ", ""));
  });

  it.each([
    ["a condition", "- Breakdown costs £48 for the policy unless the garage is new", "unless the garage is new"],
    ["the next bullet with no name", "- Breakdown costs £48 for the policy\n- Never below the premium of last year", "Never below the premium of last year"],
  ])("puts %s in the one question of the scheme", (_, text, left) => {
    const open = asked({ "- Breakdown": text }, GROUP);
    expect(open).toHaveLength(1);
    expect(open[0]!.reason).toContain(left);
  });

  it("stops to ask when the person agrees", () => {
    const { spec } = garage(set, null, { "- Breakdown": "- Breakdown costs £48 for the policy and £10 on top" });
    const read = withTax(spec);
    const base = { read, set, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } };
    const open = reviewRating({ ...base, edits: [] }).open.find(isOtherBlock)!;
    const after = reviewRating({ ...base, edits: agree([], open.item, open.reason, open.label) });
    expect(after.open.filter(isOtherBlock)).toEqual([]);
    expect(after.agreed).toHaveLength(1);
  });

  it("asks about a minimum that leaves a cover out, and says what the rating does", () => {
    const open = asked({ "- The smallest": "- The smallest premium of a policy is £100. It doesn't count road liability" }, GROUP);
    expect(open).toHaveLength(1);
    expect(open[0]!.reason).toContain("It doesn't count road liability");
    // The words of Assist are not in the quote of the specification.
    expect(open[0]!.reason).toContain(`It doesn't count road liability" (3. Premiums). The minimum of the rating is on the premium of all covers together`);
  });

  it("asks when a cover can belong to the things of a table, and the text does not say that the price is for the policy", () => {
    const own = garageSet();
    own.questionPages[0]!.questions[0]!.text = "Vehicles with breakdown cover";
    expect(asked({}, "Breakdown", own)).toEqual([]);
    const open = asked({ "- Breakdown": "- Breakdown costs £48" }, "Breakdown", own);
    expect(open).toEqual([expect.objectContaining({ does: "Charge it one time for each policy" })]);
    expect(open[0]!.reason).toContain("Vehicles with breakdown cover");
  });
});

describe("A price for each thing", () => {
  it.each([
    ["£48 a vehicle", { "- Breakdown": "- Breakdown costs £48 a vehicle" }, "vehicle"],
    ["£48 times the number of vehicles", { "- Breakdown": "- Breakdown costs £48 times the number of vehicles" }, "vehicles"],
    ["the line above", { "## 3.": "## 3. Premiums\n\nThe premium is for each vehicle:" }, "vehicle"],
    ["a month", { "- Breakdown": "- Breakdown costs £48 a month" }, "month"],
  ])("goes aside with %s", (_, lines, thing) => {
    const { spec, aside } = garage(set, null, lines as Record<string, string>);
    expect(aside.find(({ given }) => given.label === "Breakdown")?.reasons).toEqual([`The specification gives this premium for each ${thing}, and Assist can build a fixed premium for the policy only.`]);
    expect(spec.noPrice?.map(({ name }) => name)).toContain("Breakdown");
  });
});

describe("The words for a price of zero", () => {
  it.each(["£1 million | Included", "Included", "Free of charge", "No extra premium"])("takes %s", (text) => expect(isFree(text)).toBe(true));
  it.each(["Included with a stock of new cars", "£1 million | Included for a garage in Wales", "Not included", "Cover isn't included", "Included if the garage has an alarm", "Free only with breakdown"])("does not take %s", (text) => expect(isFree(text)).toBe(false));

  it("asks for the price of a limit that is not included", () => {
    const { spec } = garage(set, null, { "| £1": "| £1 million | Not included |" });
    expect(spec.items.find(({ label }) => label === "Road liability")!.cells[0]).toMatchObject({ state: "decision" });
  });
});

describe("The default of the specification", () => {
  const labels = ["£1 million", "£2 million", "£5 million"];
  const about = ["The limit of the road liability"];
  it.each(["The standard limit is £2m.", "The limit is £2m unless we agree another one."])("takes: %s", (text) => {
    expect(defaultOf(labels, [text], about)).toEqual({ used: "£2 million", source: text });
  });
  it.each([["The standard limit is £2m.", false], ["The standard limit should be £2m unless the insurer confirms otherwise.", false], ["The standard limit is £2m for a garage in Wales.", true]])("asks about another word of the sentence: %s", (text, asks) => {
    const { spec } = garage(set, null, { "The standard limit": text });
    const [open] = review(spec).open.filter(({ label }) => label === "Road liability");
    expect(open!.reason).toContain(text.replace(/\.$/, ""));
    expect(open!.blocks === true).toBe(asks);
  });
  it.each(["The standard limit is not £2m.", "The standard excess is £2m.", "The standard excess of the road liability is £2m.", "For a garage with more than ten staff, the standard limit is £2m.", "The standard limit is £2m if the garage has an alarm."])("does not take: %s", (text) => {
    expect(defaultOf(labels, [text], about)).toBeUndefined();
  });
});

describe("The limit that the rating assumes", () => {
  it("is in the question of SchemeServe, and beside the example price", () => {
    const { spec } = garage();
    const prepared = prepareSet(set, inUse(spec));
    if (!prepared.ok) throw new Error(prepared.reason);
    const texts = prepared.prepared.set.questionPages.flatMap(({ questions }) => questions).filter(({ group }) => group === "Calculation").map(({ text }) => text);
    expect(texts).toContain("Road liability premium, limit £2 million assumed");
    expect(texts).toContain("Breakdown premium");
    const answers = { LiabilityYN: "Yes", BreakdownYN: "No", KeysYN: "No", WindscreenYN: "No", ClaimsYN: "No" };
    const cases = [answers, { ...answers, LiabilityYN: "No" }].map((one, index) => ({ id: String(index), label: "", priced: { answers: one, properties: [{ MP_StockSI: "100000", MP_Alarm: "None" }] } }));
    const { examples } = reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases, rules: { levels: [7] } });
    expect(examples.map(({ now }) => ("notes" in now ? now.notes : now.text))).toEqual([["Road liability: limit £2 million assumed."], []]);
  });
});

describe("A minimum charge for an adjustment", () => {
  it("is not in the rating, and the minimum of the policy stays", () => {
    const { spec, aside } = garage(set, null, {}, (reply) => ({ ...reply, items: [...reply.items, { ...reply.items.find(({ basis }) => basis === "minimum")!, label: "Smallest adjustment", appliesTo: "adjustment" }] }));
    expect(aside.map(({ given, reasons }) => [given.label, reasons.join(" ")])).toContainEqual(["Smallest adjustment", expect.stringContaining("keeps the minimum of the policy")]);
    expect(spec.items.filter(({ basis }) => basis === "minimum")).toHaveLength(1);
    expect(spec.notBuilt).toContainEqual(expect.objectContaining({ label: "Smallest adjustment", isOtherType: true }));
  });
});
