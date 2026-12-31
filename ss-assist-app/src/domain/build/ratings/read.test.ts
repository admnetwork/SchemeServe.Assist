import { describe, expect, it } from "vitest";
import { BUILDINGS, givenCell, givenItem, goodReply, rateItem, shedSections, unitIdIn, unitsIn } from "../../../../test/rating-read";
import { caseOf, house } from "../../../../test/rating-case";
import { specSet } from "../../../../test/rating-items";
import { buildRating } from "./build-rating";
import { expectedPrice } from "./expected-price";
import { prepareSet } from "./prepare-set";
import { priceRating } from "./price";
import { groupsWith, openReadGroups, readFromStart, ratingSpecOf, readInput, readUnits, READ_PROBLEM, recordRead, runReadAgain, startRead, type RatingRead } from "./read";
import type { GivenItem, RatingsReply } from "./reply";

// Slice 12 Task 19: the state of the read of the rate tables, with one correction.

const set = specSet();
const start = startRead(shedSections());
const GROUP = "group-1";
const id = unitIdIn(unitsIn(start));
const GOOD = goodReply(id);
const record = (read: RatingRead, reply: RatingsReply) => recordRead(read, GROUP, { reply }, set);
const stateOf = (read: RatingRead, startOfText: string) => readUnits(read, set).find(({ unit }) => unit.text.startsWith(startOfText))!;
// The rate of a house as a converted rate, and no entry for the last unit.
const wrongRate = { ...rateItem(id), cells: rateItem(id).cells.map((cell, index) => (index === 0 ? { ...cell, value: "0.085" } : cell)) };
const FAULTY: RatingsReply = { ...GOOD, items: [wrongRate, ...GOOD.items.slice(1)], noRate: [] };

describe("the first call", () => {
  it("has each unit of the group with the text above it, and no earlier items", () => {
    const input = readInput(start, GROUP, set)!;
    expect(input.units.map(({ id: unitId }) => unitId)).toEqual(start.groups[0].unitIds);
    expect(input.units.find(({ text }) => text.startsWith("| House"))).toMatchObject({ sectionTitle: "2. Prices", header: ["Kind", "Rate"], before: expect.stringContaining("for each £1,000") });
    expect(input).not.toHaveProperty("earlier");
    expect(input.pages.length).toBeGreaterThan(0);
  });

  it("ends the group when each unit has an item or a reason", () => {
    const read = record(start, GOOD);
    expect(read.groups[0]).toMatchObject({ pass: "ended", failure: null });
    expect(readInput(read, GROUP, set)).toBeNull();
    expect(openReadGroups(read, set)).toEqual([]);
    expect(new Set(readUnits(read, set).map(({ state }) => state))).toEqual(new Set(["item", "no-rate", "not-sent"]));
    expect(stateOf(read, "- Print")).toMatchObject({ state: "no-rate", reason: "document" });
  });
});

describe("the correction", () => {
  const read = record(start, FAULTY);

  it("sends only the units with a fault or with no item, with the faults", () => {
    const input = readInput(read, GROUP, set)!;
    expect(input.units.map(({ text }) => text.slice(0, 9))).toEqual(["The rate ", "| House |", "| Flat | ", "| Each ot", "| Other |", "- Print t"].map((text) => text.slice(0, 9)));
    expect(input.earlier).toEqual({ covers: [BUILDINGS], done: ["Listed building", "Smallest premium", "Policy fee", "Renewal fee"], wrong: [{ item: wrongRate, faults: ["The unit of the cell House does not give the number 0.085."] }] });
  });

  it("takes the new item, keeps the good ones, and does not add a good one two times", () => {
    const ended = record(read, { covers: [BUILDINGS], items: [rateItem(id), GOOD.items[3]], noRate: GOOD.noRate });
    expect(ended.groups[0].pass).toBe("ended");
    expect(ended.groups[0].items.map(({ label }) => label)).toEqual(["Listed building", "Smallest premium", "Policy fee", "Renewal fee", "Buildings rate"]);
    expect(readUnits(ended, set).every(({ state }) => state !== "not-built")).toBe(true);
  });

  it("happens one time only, and then says what is not built", () => {
    const ended = record(read, { covers: [], items: [wrongRate], noRate: [] });
    expect(ended.groups[0].pass).toBe("ended");
    expect(readInput(ended, GROUP, set)).toBeNull();
    expect(stateOf(ended, "| House")).toMatchObject({ state: "not-built", problem: READ_PROBLEM.wrong });
    expect(stateOf(ended, "- Print")).toMatchObject({ state: "not-built", problem: READ_PROBLEM.missing });
    expect(ratingSpecOf(ended, set).wrong).toHaveLength(1);
  });

  it("keeps a wrong item that the second reply does not answer", () => {
    const ended = record(read, { covers: [], items: [], noRate: GOOD.noRate });
    expect(ended.groups[0].items).toContainEqual(wrongRate);
  });

  it("calls again for an item that code could not read, with its units", () => {
    const again = record(start, { ...GOOD, items: [null, ...GOOD.items.slice(1)] });
    expect(readInput(again, GROUP, set)!.units.map(({ text }) => text.slice(0, 7))).toContain("| House");
  });

  it("can run again after its end", () => {
    const ended = record(read, { covers: [], items: [], noRate: [] });
    const again = runReadAgain(ended, GROUP, set);
    expect(readInput(again, GROUP, set)).not.toBeNull();
    const done = record(start, GOOD);
    expect(runReadAgain(done, GROUP, set)).toBe(done);
  });
});

describe("a question that goes after the read", () => {
  it("names the groups with the question, and reads them from the start", () => {
    const read = record(start, GOOD);
    expect(groupsWith(read, new Set(["Other"]))).toEqual([]);
    for (const name of ["MP_PropertyType", BUILDINGS.sumInsured, BUILDINGS.chosenBy.question]) expect(groupsWith(read, new Set([name]))).toEqual([GROUP]);
    expect(readInput(readFromStart(read, [GROUP]), GROUP, set)).toEqual(readInput(start, GROUP, set));
  });
});

describe("a failed call", () => {
  it("names its units, keeps the good items, and can go on", () => {
    const failure = { kind: "call-failed" as const, message: "The model call failed." };
    const failed = recordRead(start, GROUP, { failure }, set);
    expect(readUnits(failed, set).filter(({ state }) => state === "failed").map(({ unit }) => unit.id)).toEqual(start.groups[0].unitIds);
    expect(openReadGroups(failed, set)).toEqual([GROUP]);
    const later = recordRead(record(start, FAULTY), GROUP, { failure }, set);
    expect(stateOf(later, "- A new").state).toBe("item");
    expect(stateOf(later, "| House")).toMatchObject({ state: "failed", failure });
    expect(record(later, { covers: [], items: [rateItem(id)], noRate: GOOD.noRate }).groups[0]).toMatchObject({ pass: "ended", failure: null });
  });

  it("does not go on by itself with a group that is too large", () => {
    expect(openReadGroups(recordRead(start, GROUP, { failure: { kind: "too-large" } }, set), set)).toEqual([]);
  });
});

describe("the amounts that no item uses", () => {
  it("names an amount of a unit that the model left out", () => {
    const text = "- The smallest premium of a policy is £250";
    const read = record(start, { ...GOOD, items: [...GOOD.items.slice(0, 2), givenItem("Smallest premium", "minimum", [givenCell(id(text), "Smallest", null, [], { result: "not-decided" })]), ...GOOD.items.slice(3)] });
    expect(stateOf(read, text).openAmounts).toEqual(["£250"]);
    expect(stateOf(record(start, GOOD), text).openAmounts).toEqual([]);
  });
});

describe("ratingSpecOf", () => {
  it("gives items that build a rating with the right price", () => {
    const { spec, aside, wrong } = ratingSpecOf(record(start, GOOD), set);
    expect(wrong).toEqual([]);
    expect(aside).toEqual([]);
    expect(spec.items.map(({ label, appliesTo }) => [label, appliesTo]).slice(-2)).toEqual([["Policy fee", undefined], ["Renewal fee", "renewal"]]);
    expect(spec.covers).toEqual([{ name: "Buildings", sumInsured: "MP_BuildingsSI", selectedBy: { question: "MP_BuildingsCover", answer: "Yes" } }]);
    const prepared = prepareSet(set, spec);
    if (!prepared.ok) throw new Error(prepared.reason);
    const built = buildRating(spec, prepared.prepared, { iptRate: "12" });
    if (!built.ok) throw new Error(built.reasons.join(" "));
    // 400 x 0.85 x 1.10 = 374.00. IPT 44.88. Fee 50.00.
    expect(priceRating(built.built.body, prepared.prepared.set, caseOf([house({ Listed: "Grade II" })]))).toMatchObject({ ok: true, price: { net: "374.00", total: "468.88" } });
  });

  it("puts a second fee aside, so that the last one does not win with no word", () => {
    const second = givenItem("Admin charge", "fee", [givenCell(id("- A new"), "Admin charge", "50")]);
    const { spec, aside } = ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items, second] }), set);
    expect(spec.items.filter(({ basis, appliesTo }) => basis === "fee" && appliesTo === undefined)).toHaveLength(1);
    expect(aside.at(-1)).toMatchObject({ given: { label: "Admin charge" }, reasons: ["Policy fee gives this already. Compare the two."] });
  });

  it("gives an uplift of a renewal each cover, and names an item of a renewal that it cannot build", () => {
    const uplift = givenItem("Uplift", "loading", [givenCell(id("- Grade II"), "Uplift", "10")], { appliesTo: "renewal" });
    const second = givenItem("Second fee", "fee", [givenCell(id("- A new"), "Second fee", "50")], { appliesTo: "renewal" });
    const { spec } = ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items, uplift, second] }), set);
    expect(spec.items.at(-1)).toMatchObject({ label: "Uplift", appliesTo: "renewal", covers: ["Buildings"] });
    expect(spec.notBuilt).toContainEqual(expect.objectContaining({ label: "Second fee", reason: "It is for a renewal. Renewal fee gives this already. Compare the two." }));
  });

  it("names the covers with no price, and an open point with an amount", () => {
    const liability = { name: "Liability", sumInsured: null, chosenBy: null };
    const { spec } = ratingSpecOf(record(start, { ...GOOD, covers: [...GOOD.covers, liability], items: GOOD.items.filter((item) => item?.label !== "Smallest premium"), noRate: [...GOOD.noRate, { unitId: id("- The smallest"), reason: "open-point" }] }), set);
    expect(spec.notBuilt).toContainEqual(expect.objectContaining({ reason: "The specification leaves this open, and it gives £250.", source: expect.stringContaining("The smallest") }));
    expect(spec.noPrice).toEqual([{ name: "Liability", chosenBy: [] }]);
  });

  it("keeps the question that chooses a cover with no price, from each call", () => {
    const covers = [...GOOD.covers, { name: "Liability", sumInsured: null, chosenBy: null }, { name: "liability", sumInsured: null, chosenBy: { question: "MP_BuildingsCover", answer: "No" } }];
    expect(ratingSpecOf(record(start, { ...GOOD, covers }), set).spec.noPrice).toEqual([{ name: "Liability", chosenBy: [{ question: "MP_BuildingsCover", answer: "No" }] }]);
  });

  it("puts a copy of a loading aside", () => {
    const { spec, aside } = ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items, { ...GOOD.items[1]!, label: "Grade" }] }), set);
    expect(spec.items.filter(({ basis }) => basis === "loading")).toHaveLength(1);
    expect(aside.at(-1)).toMatchObject({ given: { label: "Grade" } });
  });

  it("keeps the name of a cover with no rate, and of a minimum that it cannot build, for the price", () => {
    const each = givenItem("Smallest for one building", "minimum", [givenCell(id("- The smallest"), "Smallest", "250")], { target: "property" });
    const contents = { name: "Contents", sumInsured: "MP_ContentsSI", chosenBy: null };
    const { spec } = ratingSpecOf(record(start, { ...GOOD, covers: [BUILDINGS, contents], items: [...GOOD.items, each] }), set);
    expect(spec.notBuilt).toMatchObject([
      { label: "Contents", reason: "No rate item gives its price." },
      { label: "Smallest for one building", reason: "SchemeServe has no action for a minimum for each property.", source: expect.stringContaining("£250") },
    ]);
    const price = expectedPrice(spec, caseOf([house()]));
    expect(price.ok && price.price.notBuilt).toEqual(["Contents: No rate item gives its price.", "Smallest for one building: SchemeServe has no action for a minimum for each property."]);
  });

  it("puts a fee that depends on an answer aside", () => {
    const fee = { ...GOOD.items[3]!, factors: [{ question: "MP_Listed", fact: "The grade" }], cells: [{ ...GOOD.items[3]!.cells[0], when: [{ answers: null, from: null, to: null }] }] };
    const { aside } = ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items.slice(0, 3), fee, GOOD.items[4]] }), set);
    expect(aside.map(({ reasons }) => reasons)).toContainEqual([expect.stringMatching(/^Assist cannot build a fee that depends on an answer yet\. The specification gives £/)]);
  });
});

// The review of the editor, E-6: a loading that is not in the rating makes the price wrong, so the editor names it.
describe("What the rating does not have", () => {
  it("names an item with a fault, an item with no question, and a text with no item, each with its source text", () => {
    const wrong = { ...GOOD.items[1]!, cells: [{ ...GOOD.items[1]!.cells[0]!, isDiscount: true }, GOOD.items[1]!.cells[1]!] };
    const twice = record(record(start, { ...GOOD, items: GOOD.items.map((item, index) => (index === 1 ? wrong : item)) }), { covers: [], items: [wrong], noRate: [] });
    expect(ratingSpecOf(twice, set).spec.notBuilt).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Listed building", source: expect.stringContaining("Grade II costs 10% more") })]));
    const noQuestion = { ...GOOD.items[1]!, factors: [{ question: null, fact: "The grade" }] };
    const aside = ratingSpecOf(record(start, { ...GOOD, items: GOOD.items.map((item, index) => (index === 1 ? noQuestion : item)) }), set).spec.notBuilt;
    expect(aside).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Listed building", reason: expect.stringMatching(/question/), source: expect.stringContaining("Grade II costs 10% more") })]));
    const lost = { ...GOOD, items: GOOD.items.filter((_, index) => index !== 1) };
    expect(ratingSpecOf(record(record(start, lost), { covers: [], items: [], noRate: [] }), set).spec.notBuilt).toEqual(expect.arrayContaining([expect.objectContaining({ reason: READ_PROBLEM.missing, source: expect.stringContaining("Grade II costs 10% more") })]));
  });
});

describe("A second item, and a row that the item does not have", () => {
  it("names a second item only when it has another number", () => {
    const second = (value: string) => ({ ...GOOD.items[2]!, label: "Lowest price", cells: [{ ...GOOD.items[2]!.cells[0]!, value }] });
    const labels = (item: GivenItem) => (ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items, item] }), set).spec.notBuilt ?? []).map(({ label }) => label);
    expect(labels(second("250"))).not.toContain("Lowest price");
    const grade = { ...GOOD.items[1]!, label: "Grade", cells: [{ ...GOOD.items[1]!.cells[0]!, isDiscount: true }, GOOD.items[1]!.cells[1]!] };
    const { spec, wrong } = ratingSpecOf(record(start, { ...GOOD, items: [...GOOD.items, grade] }), set);
    expect([...(spec.notBuilt ?? []).map(({ label }) => label), ...wrong.map(({ given }) => given.label)]).toContain("Grade");
  });

  it("names a row of a rate table that the model gave as a rule, because the price does not have it", () => {
    const rate = rateItem(id);
    const reply: RatingsReply = { ...GOOD, items: [{ ...rate, cells: rate.cells.slice(0, 3).map((cell, index) => (index === 2 ? { ...cell, when: [{ answers: [...cell.when[0]!.answers!, "Other"], from: null, to: null }] } : cell)) }, ...GOOD.items.slice(1)], noRate: [...GOOD.noRate, { unitId: id("| Other"), reason: "rule" }] };
    const { spec } = ratingSpecOf(record(start, reply), set);
    expect(spec.notBuilt).toEqual([{ label: "Buildings rate", reason: "No cell of the item has this row of its table.", source: "| Other | Ask us |" }]);
  });
});
