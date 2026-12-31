import { describe, expect, it } from "vitest";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { KENNEL_FIRST, KENNEL_SECOND, kennel, kennelSet, wedding, WEDDING_CASE, weddingSet } from "../../../../test/rating-prose";
import { ruleItems } from "../rules/record";
import { withParts } from "../built-parts";
import { ratingsPart } from "./hand-over-ratings";
import { exampleCases } from "./example-cases";
import { expectedPrice } from "./expected-price";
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

  it("has a rule that always applies, when no question chooses the cover", () => {
    const own = review(kennel());
    const view = own.noPrice.find(({ cover }) => cover === "Boarding")!;
    expect(view).toMatchObject({ state: "refers", always: true, chosenBy: [] });
    // The rule tests no answer, so a case with an empty answer refers too.
    const [item] = ruleItems(view.state === "refers" ? [view.source] : [], { set, authorityLevel: 1 });
    expect(item!.rules.map(({ rule }) => rule.conditions.map(({ conditionTypeName, testValue }) => [conditionTypeName, testValue]))).toEqual([[["Always Run", "true"]]]);
    expect(own.open.find(({ label }) => label === TO_COME)!.reason).toContain("Each case of this scheme refers to an underwriter.");
  });

  it("needs no required question for that rule", () => {
    const plain = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
    const own = reviewRating({ read: withTax(kennel({}, plain).spec), set: plain, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(own.noPrice.find(({ cover }) => cover === "Boarding")).toMatchObject({ state: "refers", always: true });
  });

  it.each(["The boarding rate is 4.5 per thousand.", "The boarding price is ninety pounds.", "The boarding price is a hundred pounds."])("blocks and quotes the text when it has a number: %s", (text) => {
    const own = review(kennel({ first: [...KENNEL_FIRST, text] }));
    expect(own.open.filter(({ label }) => label === TO_COME)).toEqual([]);
    expect(own.open.filter(({ kind }) => kind === "cell")).toEqual([expect.objectContaining({ label: "Boarding price", reason: expect.stringContaining(text.slice(0, -1)) })]);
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
    expect(pairs[0]).toMatchObject({ reason: "Some of these can apply together: Fence, Camera and Excess. If two of them never do, leave one of them out.", does: "Use all of them" });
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
  const blocking = (read: ReturnType<typeof kennel>) => review(read).open.filter((one) => isOtherBlock(one) && one.label !== "Walkers");
  const entries = (read: ReturnType<typeof kennel>) => blocking(read).flatMap(({ label, reason, texts }) => (label === GROUP ? texts!.filter(({ isPlain }) => !isPlain).map((one) => [one.label, one.text]) : [[label, reason]]));
  const plain = (read: ReturnType<typeof kennel>) => blocking(read).flatMap(({ texts = [] }) => texts.filter(({ isPlain }) => isPlain).map((one) => [one.label, one.text, one.words]));
  const RIVER = [SECTION, "We add 12% for a kennel near a river"];

  it("belong to the item that uses them, and a number with no item has the name of the section", () => {
    expect(entries(kennel())).toEqual([RIVER]);
    expect(plain(kennel())).toEqual(["Here is the money part", "The tables come in another file, but this is the idea of it", "Please let the page find the age from the birthday, so nobody has to type it"].map((text) => [SECTION, text, []]));
  });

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
    ["a period of a cover that is not built", "Walkers get cover for the whole day.", [SECTION, "Walkers get cover for the whole day"]],
    ["a limit of the prices", "These prices are for Wales only.", [SECTION, "These prices are for Wales only"]],
    ["a price for each thing", "The premium is for each dog.", [SECTION, "The premium is for each dog"]],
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

describe("A sentence that no item uses", () => {
  const own = weddingSet();
  const NO_QUESTION = "No question says";
  const listOf = (read: ReturnType<typeof wedding>) => reviewRating({ read: withTax(read.spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } }).open.filter((one) => isOtherBlock(one) && !one.reason.startsWith(NO_QUESTION));
  const linesOf = (read: ReturnType<typeof wedding>) => listOf(read).flatMap(({ texts, label, reason }) => texts?.map(({ text, isPlain }) => ({ text, isPlain: isPlain === true })) ?? [{ text: `${label}: ${reason}`, isPlain: false }]);

  it("is not there in a full price", () => {
    const price = expectedPrice(withTax(wedding().spec), WEDDING_CASE, { iptRate: "12" });
    expect(price).toMatchObject({ ok: true, price: { net: "335.00" } });
    expect(linesOf(wedding())).toEqual([]);
  });

  it.each([
    ["Jets pay a third more.", false],
    ["Taxis pay fifty percent more.", false],
    ["Wales is dearer by a quarter.", false],
    ["A taxi adds twenty pounds.", false],
    ["A taxi adds a hundred pounds.", false],
    ["Everything is payable monthly.", false],
    ["Taxis get a surcharge.", false],
    ["Jets pay the lot again.", false],
    ["Drivers pay separately.", false],
    ["A second driver pays the same again.", false],
    ["All of this is for one insured.", false],
    ["Each insured pays this.", false],
    ["All of this is for a taxi.", true],
    ["Taxis go to the underwriter.", true],
    ["Refer a taxi.", true],
    ["Drivers are looked at one by one, as follows.", false],
    ["Now the money.", true],
  ])("gives one line: %s", (text, isPlain) => {
    const line = { text: text.slice(0, -1), isPlain };
    expect(linesOf(wedding({ extra: [text] }))).toEqual([line]);
    expect(listOf(wedding({ extra: [text] }))).toHaveLength(1);
    // Also in a paragraph of its own that is not beside the prices.
    expect(linesOf(wedding({ apart: ["See the next page.", text] }))).toContainEqual(line);
  });

  it("gives no line with no content word", () => expect(linesOf(wedding({ extra: ["This is the premium."] }))).toEqual([]));

  const GUEST = "Guest injury is a flat £70 for each insured";
  it.each([
    [{ guest: `${GUEST}, and jets pay £80 more for any cover.` }, "£80"],
    [{ guest: `${GUEST}, and jets pay 40% more for any cover.` }, "40%"],
    [{ guest: `${GUEST}, and jets pay a third more for any cover.` }, "third"],
    [{ guest: `${GUEST}, and all other prices are doubled for jets.` }, "doubled"],
    [{ guest: `${GUEST}. Guest injury and all other prices are doubled for jets.` }, "doubled"],
    [{ guest: `${GUEST}. But everything is doubled for jets.` }, "doubled"],
    [{ guest: `${GUEST}, and all other prices are monthly.` }, "monthly"],
    [{ guest: `${GUEST}. But everything is monthly.` }, "monthly"],
    [{ guest: `${GUEST}, and the total has a £90 charge in Wales.` }, "£90"],
  ])("has the other price of a sentence whose item is not built: %o", (lines, word) => {
    const read = wedding({ lines });
    expect(read.spec.notBuilt?.map(({ label }) => label)).toEqual(["Guest injury"]);
    const texts = listOf(read).flatMap((one) => one.texts ?? []);
    expect(texts).toHaveLength(1);
    expect(texts[0]!.words).toContain(word);
  });

  it("quotes the full sentence of an item that is not built, and no other sentence", () => {
    const text = `${GUEST}, unless it is for a jet of the family.`;
    const read = wedding({ lines: { guest: text } });
    expect(read.spec.notBuilt).toMatchObject([{ label: "Guest injury", source: text }]);
    const all = reviewRating({ read: withTax(read.spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    const { notes } = withParts({ set: own, lookups: [] }, { ratings: ratingsPart({ review: all, settings: RATING_SETTINGS, units: [] }) }).added;
    expect(notes.find((note) => note.startsWith("Guest injury is not in the rating."))).toContain(`The specification says: "${text}"`);
  });

  it("has no line for the price of an item that is not built", () => expect(linesOf(wedding({ lines: { guest: `${GUEST}.` } }))).toEqual([]));
});
