import { describe, expect, it } from "vitest";
import { boats, boatSet, garage, garageSet } from "../../../../test/rating-fixed";
import { checkResult } from "../rules/result";
import type { SpecReferrals } from "../rules/no-price-rules";
import { agree } from "./edits";
import type { RatingSpec } from "./items";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The words of a price that are left when the words that the reading used are gone (slice 12 Part B Task 24). The schemes are made up.

const set = garageSet();
const GROUP = "These words are not in the rating";
const review = (spec: RatingSpec, own = set, rules: SpecReferrals = {}, edits: Parameters<typeof reviewRating>[0]["edits"] = []) => reviewRating({ read: withTax(spec), set: own, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7], ...rules } });
const blocking = (lines: Record<string, string>) => review(garage(set, null, lines).spec).open.filter(({ blocks }) => blocks);

describe("A text that the rating does not use in full", () => {
  // The hand price of the review is in the first column. No rating of Assist gives it, so a question must show.
  it.each([
    ["415.00", "Breakdown", { "- Breakdown": "- Breakdown costs £48 for the policy, doubled for jets" }, "doubled for jets", '"doubled"'],
    ["337.50", GROUP, { "- Breakdown": "- Breakdown costs £48 for the policy including tax" }, "including tax", undefined],
    ["1,115.00", "Breakdown", { "- Breakdown": "- Breakdown costs £48 for the policy, paid monthly" }, "monthly", '"monthly"'],
    ["332.50", GROUP, { "- The premium for": "- The premium for the stock is £4.00 for each £1,000 of its value, apart from gear" }, "apart from gear", undefined],
    ["112.00", GROUP, { "- The smallest": "- The smallest premium of a policy is £100 before key cover" }, "before key cover", undefined],
    ["520.00", "Previous claims", { "- Previous": "- Previous claims: 10% for each claim" }, "for each claim", '"for each claim"'],
    ["24.00", GROUP, { "- A policy": "- A policy has a fee of £30 plus VAT" }, "plus VAT", undefined],
    ["496.00", "Breakdown", { "- A renewal": "- A renewal has an uplift of 5%\n\n## 4. Other notes\n\n- Breakdown is £96 for a taxi" }, "for a taxi", '"£96"'],
  ])("asks when the hand price is %s, with the question %s", (_, label, lines, text, word) => {
    const open = blocking(lines as Record<string, string>);
    expect(open.map((one) => one.label)).toEqual([label]);
    expect(open[0]!.reason).toContain(text);
    if (word !== undefined) expect(open[0]!.reason).toContain(word);
  });

  // Ordinary sentences with nothing that changes the price.
  const HARMLESS: [string, string][] = [
    ["- Breakdown", "- Breakdown cover is £48 per policy"],
    ["- Breakdown", "- Breakdown is charged at £48 a year for the policy"],
    ["- Breakdown", "- Breakdown: £48 flat annual premium for the policy"],
    ["- Breakdown", "- Breakdown costs £48 for the policy if the client selects it"],
    ["- Breakdown", "- Breakdown adds £48 to the premium of the policy"],
    ["- Breakdown", "- Breakdown costs £48 for the policy, plus IPT"],
    ["- Key", "- Key cover is available at £12 for each policy"],
    ["- Key", "- Key cover is an optional cover with a fixed premium of £12 for the policy"],
    ["- The smallest", "- The smallest premium of a policy is £100 before IPT and the policy fee"],
    ["- The smallest", "- The smallest premium that we charge for a policy is never less than £100"],
    ["- A policy", "- A policy fee of £30 applies to each new policy"],
    ["- A policy", "- A policy has an administration fee of £30"],
    ["- Commission", "- Commission of 20% is payable on the premium"],
    ["- Commission", "- Commission: 20% of the premium, before IPT"],
    ["- The premium for", "- The premium for the stock is £4.00 per £1,000 of the sum insured"],
    ["- The premium for", "- The premium for stock should be calculated at £4.00 per mille on the full value"],
    ["- Previous", "- Previous claims: add 10% to the premium"],
    ["- Previous", "- Previous claims: the premium increases by 10%"],
    ["- A renewal", "- A renewal premium gets an uplift of 5%"],
    ["- A renewal", "- A renewal has 5% added to the renewal premium"],
  ];
  it.each(HARMLESS)("does not ask: %s: %s", (start, text) => expect(blocking({ [start]: text }).map(({ reason }) => reason)).toEqual([]));

  it("asks one question for the sentences of the scheme, and one answer agrees with all", () => {
    const { spec } = garage(set, null, { "- Breakdown": "- Breakdown costs £48 for the policy in Wales", "- A policy": "- A policy has a fee of £30 unless we agree another one" });
    const [open, ...others] = review(spec).open.filter(({ blocks }) => blocks);
    expect(others).toEqual([]);
    expect(open).toMatchObject({ label: GROUP, texts: [{ label: "Breakdown", section: "3. Other premiums", text: "Breakdown costs £48 for the policy in Wales" }, { label: "Policy fee", text: "A policy has a fee of £30 unless we agree another one" }] });
    const edits = agree([], open!.item, open!.reason, open!.label);
    expect(review(spec, set, {}, edits).open.filter(({ blocks }) => blocks)).toEqual([]);
    // Fewer texts need no new answer. Another text does.
    const { spec: fewer } = garage(set, null, { "- Breakdown": "- Breakdown costs £48 for the policy in Wales" });
    expect(review(fewer, set, {}, edits).open.filter(({ blocks }) => blocks)).toEqual([]);
    const { spec: other } = garage(set, null, { "- Breakdown": "- Breakdown costs £48 for the policy in Kent" });
    expect(review(other, set, {}, edits).open.filter(({ blocks }) => blocks)).toHaveLength(1);
  });

  it("says that an uplift of the expiring premium is on the current rates", () => {
    const open = blocking({ "- A renewal": "- A renewal has an uplift of 5% on the expiring premium" });
    expect(open.map(({ label }) => label)).toEqual(["Renewal uplift"]);
    expect(open[0]!.reason).toContain('"expiring premium"');
    expect(open[0]!.reason).toContain("current rates");
  });
});

describe("The notes of a rate table", () => {
  const notes = (text: string) => text.replace("| Steel hull |", "| Steel hull | Notes |").replace("| --- | --- | --- |", "| --- | --- | --- | --- |").replace("£1.00 |", "£1.00 | Lakes and rivers |").replace("£1.50 |", "£1.50 | Up to 5 cabins without referral |").replace("£1.20 |", "£1.20 | - |");
  const own = (rules?: SpecReferrals) => review(boats(undefined, notes).spec, boatSet(), rules).open.find(({ label }) => label === GROUP)?.texts;
  const cabins = (answer: string, reason: string): SpecReferrals => {
    const rule = checkResult({ unitId: "u", kind: "refer", anyOf: [[{ question: "MP_BoatSI", measure: "answer", test: "more-than", answers: [answer] }]], reason, authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [] }, { set: boatSet(), endorsements: [] });
    if (!rule.ok) throw new Error(JSON.stringify(rule.faults));
    return { accepted: [{ result: rule.result, reference: "R3" }] };
  };

  it("are one entry for the table, with each row", () => {
    expect(own()).toMatchObject([{ label: "Boat rate", text: "Sail: Lakes and rivers; Motor: Up to 5 cabins without referral" }]);
  });

  it("leave out a note only when an accepted rule tests the same number of the same thing", () => {
    expect(own(cabins("5", "More than 5 cabins"))).toMatchObject([{ text: "Sail: Lakes and rivers" }]);
    expect(own(cabins("6", "More than 6 cabins"))).toMatchObject([{ text: expect.stringContaining("5 cabins") }]);
    expect(own(cabins("5", "More than 5 owners"))).toMatchObject([{ text: expect.stringContaining("5 cabins") }]);
  });
});

describe("A row of the table that no item holds", () => {
  it("asks, also when its numbers are the numbers of another row", () => {
    const { spec } = boats(undefined, (text) => text.replace("| Motor", "| Floating home | £2.00 | £1.00 |\n| Motor"));
    const open = review(spec, boatSet()).open.filter(({ blocks }) => blocks);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ label: "Boat rate", does: "Use the table without this row" });
    expect(open[0]!.reason).toContain("Floating home | £2.00 | £1.00");
  });
});

describe("An option with a rate in another place", () => {
  const cellOf = (more: string) => boats(undefined, (text) => `${text}\n## 2. Notes\n\n${more}\n`).spec.items[0]!.cells.find(({ label }) => label === "Houseboat")!;

  it.each(["A houseboat has a rate of £5.00 for each £1,000", "For a houseboat, use the premium of a barge"])("blocks, and quotes it: %s", (text) => {
    const cell = cellOf(`- ${text}`);
    expect(cell).toMatchObject({ state: "decision", reason: expect.stringContaining(text) });
    expect(JSON.stringify(cell)).not.toContain("gives no rate");
  });

  it.each(["We insure a houseboat on a lake", "Refer a houseboat with a value of more than £50,000"])("refers with another text: %s", (text) => expect(cellOf(`- ${text}`)).toMatchObject({ state: "refer" }));

  it("is one line that does not block, with the names of the options", () => {
    const open = review(boats().spec, boatSet()).open.filter(({ label }) => label === "Options with no rate");
    expect(open).toHaveLength(1);
    expect(open[0]!.blocks).toBeUndefined();
    expect(open[0]!.reason).toContain("hull material Other");
    expect(open[0]!.reason).toContain("boat type Houseboat");
  });
});
