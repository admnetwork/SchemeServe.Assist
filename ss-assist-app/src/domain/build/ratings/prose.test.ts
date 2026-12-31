import { describe, expect, it } from "vitest";
import { KENNEL_FIRST, KENNEL_SECOND, kennel, kennelSet } from "../../../../test/rating-prose";
import { exampleCases } from "./example-cases";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A specification with its prices in prose, and with the rate table in another file (slice 12 Part B Task 24). The scheme is made up.

const set = kennelSet();
type Edits = Parameters<typeof reviewRating>[0]["edits"];
const review = (read: ReturnType<typeof kennel>, edits: Edits = []) => reviewRating({ read: withTax(read.spec), set, edits, settings: RATING_SETTINGS, cases: exampleCases(withTax(read.spec), set), rules: { levels: [7] } });

describe("A cover with a rate table that is still to come", () => {
  const TO_COME = "Rates that are still to come";
  const typed = (value: string): Edits => {
    const item = review(kennel()).spec.items.find(({ label }) => label === "Boarding price")!;
    return [{ kind: "result", item: item.id, cell: { label: "Boarding price", when: [] }, was: { state: "refer" }, to: { state: "built", value } }];
  };

  it("refers each case, and does not block", () => {
    const own = review(kennel());
    expect(own.spec.items.find(({ label }) => label === "Boarding price")).toMatchObject({ factors: [], cells: [{ state: "refer" }] });
    expect(own.open.filter(({ kind }) => kind === "cell")).toEqual([]);
    const open = own.open.filter(({ label }) => label === TO_COME);
    expect(open).toHaveLength(1);
    expect(open[0]!.blocks).toBeUndefined();
    expect(open[0]!.reason).toContain("Boarding price");
    expect(own.open.filter(({ label, blocks }) => blocks && label === "Boarding")).toEqual([]);
    expect(own.faults).toEqual([]);
    expect(own.rating.ok).toBe(true);
  });

  it("has a rule for each case, when no question chooses the cover", () => {
    const view = review(kennel()).noPrice.find(({ cover }) => cover === "Boarding");
    expect(view).toMatchObject({ state: "refers", chosenBy: [{ question: "LicensedYN", answer: "Yes" }, { question: "LicensedYN", answer: "No" }] });
  });

  it("takes a price that the person types", () => {
    const own = review(kennel(), typed("310"));
    expect(own.spec.items.find(({ label }) => label === "Boarding price")!.cells).toMatchObject([{ state: "built", value: "310" }]);
    expect(own.open.filter(({ label }) => label === TO_COME)).toEqual([]);
    expect(own.noPrice.map(({ cover }) => cover)).not.toContain("Boarding");
    expect(own.faults).toEqual([]);
  });

  it("stays a question of the person when the text has a number for it", () => {
    const first = ["The boarding price is £90 or £120."];
    const own = review(kennel({ first, change: ({ covers, items }) => ({ covers, items: items.filter(({ label, cells }) => label === "Boarding price" || cells[0]!.unitId !== items[0]!.cells[0]!.unitId) }) }));
    expect(own.open.filter(({ kind }) => kind === "cell").map(({ label }) => label)).toEqual(["Boarding price"]);
  });
});

describe("Loadings and discounts that can change the same case", () => {
  it("have one question", () => {
    const pairs = review(kennel()).open.filter(({ reason }) => reason.includes("apply together"));
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ reason: "All of these can apply together: Fence, Camera and Excess. If two of them never do, leave one of them out.", does: "Use all of them" });
    expect(pairs[0]!.blocks).toBeUndefined();
  });
});

describe("A price that depends on an age", () => {
  const reasons = (read: ReturnType<typeof kennel>) => read.aside.find(({ given }) => given.label === "Charge for each walker")!.reasons.join(" ");

  it("says that Assist cannot use an age from a date yet", () => {
    expect(reasons(kennel())).toContain("Assist cannot use an age from a date in a rating yet.");
    expect(reasons(kennel())).not.toContain("No question asks this");
  });

  it("says that no question asks the fact when it is not an age", () => {
    const other = kennel({ change: ({ covers, items }) => ({ covers, items: items.map((item) => (item.label === "Charge for each walker" ? { ...item, factors: [{ question: null, fact: "The number of storage sites" }, item.factors[1]!] } : item)) }) });
    expect(reasons(other)).toContain("No question asks this: The number of storage sites");
  });

  it("names the table of an answer that the policy does not have", () => {
    expect(reasons(kennel())).toContain('It depends on an answer of each row of "Walkers"');
  });
});

describe("The sentences of a paragraph with more than one price", () => {
  const GROUP = "These words are not in the rating";
  const SECTION = "1. Charges";
  // No question of the scheme chooses the walkers, and that question of the review is not about words.
  const blocking = (read: ReturnType<typeof kennel>) => review(read).open.filter(({ blocks, label }) => blocks && label !== "Walkers");
  const entries = (read: ReturnType<typeof kennel>) => blocking(read).flatMap(({ label, reason, texts }) => (label === GROUP ? texts!.map((one) => [one.label, one.text]) : [[label, reason]]));
  const RIVER = [SECTION, "We add 12% for a kennel near a river"];

  it("belong to the item that uses them, and a number with no item has the name of the section", () => expect(entries(kennel())).toEqual([RIVER]));

  it("have the price of a cover, also when another sentence is for each thing", () => {
    const own = review(kennel());
    expect(own.spec.items.find(({ label }) => label === "Grooming")!.cells).toMatchObject([{ state: "built", value: "60" }]);
    expect(kennel().aside.map(({ given }) => given.label)).toEqual(["Charge for each walker", "Walker with a second job", "Feed"]);
  });

  it("still ask at the item for a word that changes its price", () => {
    const first = KENNEL_FIRST.map((text) => (text.startsWith("Grooming") ? "Grooming cover is a flat £60 in Wales." : text.startsWith("A fence") ? "A fence takes 4% off and a camera takes off another 4%, doubled at night." : text));
    const found = entries(kennel({ first }));
    expect(found).toContainEqual(["Grooming", "Grooming cover is a flat £60 in Wales"]);
    expect(found).toContainEqual(["Fence", expect.stringContaining('"doubled"')]);
    expect(found).toHaveLength(3);
  });

  it.each([
    ["a price with no item", "Collars are £8.", [SECTION, "Collars are £8"]],
    ["a number in words", "A kennel by the sea costs a third more.", [SECTION, "A kennel by the sea costs a third more"]],
    ["a multiplier", "At night everything is doubled.", [SECTION, "At night everything is doubled"]],
    ["a cover with no price here", "Walkers get cover for the whole day.", undefined],
    ["a limit of the prices", "These prices are for Wales only.", [SECTION, "These prices are for Wales only"]],
    ["a price for each thing", "The premium is for each dog.", [SECTION, "The premium is for each dog"]],
    ["no number and no cover", "Now you know how we think about it.", undefined],
  ])("never lose %s", (_, text, entry) => {
    const found = entries(kennel({ first: [...KENNEL_FIRST, text] }));
    expect(found).toHaveLength(entry === undefined ? 1 : 2);
    expect(found).toEqual(expect.arrayContaining(entry === undefined ? [RIVER] : [RIVER, entry]));
  });

  it("go on with the item of the sentence before, when they start with a word such as It", () => {
    const first = KENNEL_FIRST.flatMap((text) => (text.startsWith("Grooming") ? [text, "It is for small dogs."] : [text]));
    expect(entries(kennel({ first }))).toEqual(expect.arrayContaining([["Grooming", "It is for small dogs"]]));
  });

  it("have another number of a cover at that cover", () => {
    const found = entries(kennel({ second: [...KENNEL_SECOND, "Transport in winter is £95."] }));
    expect(found).toContainEqual(["Transport", expect.stringContaining('"£95"')]);
  });

  it("have an entry also when no item of the paragraph is in the rating", () => {
    const read = kennel({ second: ["Feed cover is charged at £2.10 for every £100 of the feed.", "The premium for bowls is £3."], change: ({ covers, items }) => ({ covers, items: items.filter(({ label }) => !["Smallest premium", "Transport"].includes(label)) }) });
    expect(entries(read)).toEqual([RIVER, [SECTION, "The premium for bowls is £3"]]);
  });

  it("need one answer for the whole list", () => {
    const open = blocking(kennel())[0]!;
    const edits: Edits = [{ kind: "agree", item: open.item, reason: open.reason, label: open.label }];
    expect(review(kennel(), edits).open.filter(({ label }) => label === GROUP)).toEqual([]);
  });
});
