import { describe, expect, it } from "vitest";
import { boats, boatSet, garage, garageReply, garageSet, guestHouse, guestSet, staffQuestion } from "../../../../test/rating-fixed";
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
    expect(open).toMatchObject({ label: GROUP, texts: [{ label: "Policy fee", text: "A policy has a fee of £30 unless we agree another one", isLimit: true }, { label: "Breakdown", section: "3. Premiums", text: "Breakdown costs £48 for the policy in Wales", words: ["Wales"] }] });
    const edits = agree([], open!.item, open!.reason, open!.label);
    expect(review(spec, set, {}, edits).open.filter(({ blocks }) => blocks)).toEqual([]);
    // The entry with the limit is the first one. Fewer texts need no new answer. Another text does.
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

describe("The words around a price", () => {
  const table = (header: string) => ({ "| Limit": `| Limit | ${header} |` });
  // The hand prices: 570.00 for the first one, and 1,420.00 for the second one. No rating of Assist gives them.
  it.each([
    ["Premium (doubled for taxis)", '"doubled"'],
    ["Monthly premium", '"Monthly"'],
  ])("have a question of their own in the header: %s", (header, word) => {
    const open = blocking(table(header));
    expect(open.map(({ label }) => label)).toEqual(["Road liability"]);
    expect(open[0]!.reason).toContain(word);
    expect(open[0]!.reason).toContain(header);
  });

  it.each([
    ["Premium for garages in Wales", ["garages", "Wales"]],
    ["Premium including tax", ["including", "tax"]],
    ["Premium with an alarm", ["alarm"]],
  ])("are one entry of the list for the header: %s", (header, words) => {
    const open = blocking(table(header));
    expect(open.map(({ label }) => label)).toEqual([GROUP]);
    expect(open[0]!.texts).toHaveLength(1);
    expect(open[0]!.texts![0]).toMatchObject({ label: "Road liability", text: `Limit | ${header}`, words: expect.arrayContaining(words) });
  });

  it("ask about the line above the prices, one time", () => {
    const open = blocking({ "## 3.": "## 3. Premiums\n\nAdd 20% for taxis:" });
    expect(open).toHaveLength(1);
    expect(open[0]!.reason).toContain("Add 20% for taxis:");
    expect(blocking({ "## 3.": "## 3. Premiums\n\nFor taxis:" })).toMatchObject([{ label: GROUP, texts: [{ text: "For taxis:", words: ["taxis"] }] }]);
  });

  it("ask about the title of the section, one time", () => expect(blocking({ "## 3.": "## 3. Premiums for taxis" })).toMatchObject([{ label: GROUP, texts: [{ text: "3. Premiums for taxis" }] }]));

  it.each([
    ["a title and a header of the scheme", { "## 2.": "## 2. Road liability overview", "| Limit": "| Limit | Default premium of the scheme item |" }],
    ["a header with the basis", { "| Limit": "| Limit | Cover rating basis |" }],
    ["a title and a line that only introduces rules", { "## 3.": "## 3. Rating Requirements\n\nDefault rules for the scheme:" }],
  ])("ask nothing when each word is general in a heading: %s", (_, lines) => expect(blocking(lines as Record<string, string>)).toEqual([]));

  it.each([
    ["the sentence of a price", { "- Breakdown": "- Breakdown costs £48 for the policy by default" }, ["default"]],
    ["the sentence of a price with a basis", { "- Breakdown": "- Breakdown costs £48 for the policy on a scheme basis" }, ["scheme", "basis"]],
    ["a title with another word", { "## 3.": "## 3. Default rating for taxis" }, ["taxis"]],
    ["a line with another word", { "## 3.": "## 3. Premiums\n\nDefault rules for taxis:" }, ["taxis"]],
    ["a line that is a sentence", { "## 3.": "## 3. Premiums\n\nThe scheme has default premiums." }, ["scheme", "default"]],
  ])("still ask about these words in %s", (_, lines, words) => {
    const open = blocking(lines as Record<string, string>);
    expect(open.map(({ label }) => label)).toEqual([GROUP]);
    expect(open[0]!.texts![0]!.words).toEqual(expect.arrayContaining(words));
  });

  it("are beside each price", () => {
    const { spec } = garage(set, null, { "## 3.": "## 3. Premiums\n\nFor taxis:" });
    expect(spec.items.map(({ label, around }) => [label, around])).toEqual(expect.arrayContaining([["Breakdown", ["For taxis:"]], ["Policy fee", ["For taxis:"]], ["Road liability", undefined]]));
  });
});

describe("The last cases of the review", () => {
  // The reply has the value that the changed sentence gives.
  type Reply = ReturnType<typeof garageReply>;
  const VALUES: Record<string, string> = { "Smallest premium": "50", "Policy fee": "20", Breakdown: "70" };
  const blockingWith = (lines: Record<string, string>) => {
    const text = Object.values(lines).join("\n");
    const change = (reply: Reply): Reply => ({ ...reply, items: reply.items.map((item) => (text.includes(`£${VALUES[item.label]} `) || text.includes(`£${VALUES[item.label]},`) || text.endsWith(`£${VALUES[item.label]}`) ? { ...item, cells: item.cells.map((cell) => ({ ...cell, value: VALUES[item.label]! })) } : item)) });
    return review(garage(set, null, lines, change).spec).open.filter(({ blocks }) => blocks);
  };
  const after = (line: string, next: string) => ({ [line]: `${line} premium of a policy is £100\n${next}` });
  it.each([
    ["a minimum before the optional covers, hand price 120.00", { "- The smallest": "- The smallest premium is £50, plus any optional covers" }, ["plus", "optional"]],
    ["a minimum for each cover", { "- The smallest": "- The smallest premium is £50 for each cover" }, ["each", "cover"]],
    ["a minimum of the base premium", { "- The smallest": "- The smallest base premium of a policy is £50" }, ["base"]],
    ["a next text that adds a cover", after("- The smallest", "- Then add breakdown"), ["Then", "add"]],
    ["a fee plus IPT, hand price 408.80", { "- A policy": "- A policy fee is £20 plus IPT" }, ["IPT"]],
    ["a fee subject to IPT", { "- A policy": "- A policy fee is £20 subject to IPT" }, ["subject", "IPT"]],
    ["a price or more", { "- Breakdown": "- Breakdown costs £48 or more for the policy" }, ["or more"]],
    ["a loading or more", { "- Previous": "- Previous claims: 10% or more" }, ["or more"]],
    ["a cover that the insurer requires", { "- Breakdown": "- Breakdown costs £48 for the policy when the insurer requires it" }, ["when", "requires"]],
  ])("ask: %s", (_, lines, words) => {
    const open = blockingWith(lines as Record<string, string>);
    expect(open.map(({ label }) => label)).toEqual([GROUP]);
    expect(open[0]!.texts).toHaveLength(1);
    expect(open[0]!.texts![0]!.words).toEqual(expect.arrayContaining(words));
  });

  it("point to the switch for IPT on the fee", () => {
    const open = blockingWith({ "- A policy": "- A policy fee is £20 plus IPT" });
    expect(open[0]!.reason).toContain('The switch "IPT" says if the fee has IPT.');
  });

  // 3 insured at £70: the hand price is 485.00.
  it.each(["for one insured", "for an additional insured"])("ask in a question of their own: %s", (words) => {
    const open = blockingWith({ "- Breakdown": `- Breakdown costs £70 ${words}` });
    expect(open.map(({ label }) => label)).toEqual(["Breakdown"]);
    expect(open[0]!.reason).toContain(words.replace(/^for an? /, ""));
  });

  it("put a tax before the other words, and a taxi is not a tax", () => {
    const open = blocking({ "- Breakdown": "- Breakdown costs £48 for the policy for taxis", "- Key": "- Key cover costs £12 for the policy including tax" });
    expect(open[0]!.texts!.map(({ label, isLimit }) => [label, isLimit])).toEqual([["Key cover", true], ["Breakdown", undefined]]);
  });

  it("do not take the count of a row as a price for one thing", () => {
    expect(blocking({ "- Previous": "- Previous claims, one claim: 10% loading" }).map(({ reason }) => reason)).toEqual([]);
    expect(blocking({ "- Previous": "- Previous claims: 10% for one claim" }).map(({ label }) => label)).toEqual(["Previous claims"]);
  });

  it.each(["for each insured", "for each additional insured"])("go aside, because the rating has one price for the policy: %s", (words) => {
    const { aside } = garage(set, null, { "- Breakdown": `- Breakdown costs £48 ${words}` });
    expect(aside.map(({ given }) => given.label)).toContain("Breakdown");
  });

  it.each([
    ["## 4. Garages over 10 years", "- Breakdown is £96"],
    ["## 4. Garages below the value", "- Breakdown is £96"],
    ["## 4. Other notes", "- Breakdown is £96 above and under the ramp, between services"],
    ["## 4. Other notes", "- Breakdown has a loading of 15%"],
  ])("ask about a price of the cover in another section: %s, %s", (title, text) => {
    const open = blocking({ "- A renewal": `- A renewal has an uplift of 5%\n\n${title}\n\n${text}` });
    expect(open.map(({ label }) => label)).toContain("Breakdown");
  });

  it.each(["Breakdown costs £48 for the policy, and our broker can sell it", "Breakdown costs £48 for the policy, and the client can buy and keep it", "Breakdown: £48 for each policy that we issue", "The smallest premium for each policy is £100"])("does not ask: %s", (text) =>
    expect(blocking({ [text.includes("smallest") ? "- The smallest" : "- Breakdown"]: `- ${text}` }).map(({ reason }) => reason)).toEqual([]),
  );
});

describe("The word \"required\"", () => {
  const staffSet = guestSet(staffQuestion());
  const ofStaff = (lines: Record<string, string>, staff: string | null = "StaffKind") =>
    review(guestHouse({ staff, lines }, staffSet).spec, staffSet).open.flatMap(({ label, reason, texts = [] }) => (label === GROUP ? texts.filter((one) => one.label === "Staff injury").map(({ words }) => words) : label === "Staff injury" ? [[reason]] : []));

  it("asks nothing in the first cell of a row that an answer chooses", () => {
    expect(ofStaff({ "| No staff": "| Not required | £0 |", "| Office": "| Required for office staff | £64 |", "| Kitchen": "| Required for kitchen staff | Refer |" })).toEqual([]);
  });

  it("asks with another word in the same cell, and in the cell of the price", () => {
    expect(ofStaff({ "| Office": "| Required for office staff in Wales | £64 |" })).toEqual([["Wales"]]);
    expect(ofStaff({ "| Office": "| Office staff, required by the insurer | £64 |" })).toEqual([["required"]]);
    expect(ofStaff({ "| Office": "| Office staff | £64 with an alarm required |" })).toEqual([expect.arrayContaining(["required"])]);
  });

  it("asks in the sentence of a price", () => {
    expect(blocking({ "- Breakdown": "- Breakdown costs £48 for the policy, required for taxis" })[0]!.texts![0]!.words).toEqual(expect.arrayContaining(["required", "taxis"]));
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

  it("keep the word \"required\"", () => {
    const required = boats(undefined, (text) => notes(text).replace("Lakes and rivers", "Alarm required")).spec;
    expect(review(required, boatSet()).open.find(({ label }) => label === GROUP)?.texts?.[0]?.words).toContain("required");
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
