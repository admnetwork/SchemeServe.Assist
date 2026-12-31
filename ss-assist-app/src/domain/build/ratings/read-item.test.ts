import { describe, expect, it } from "vitest";
import { answers, BUILDINGS, givenCell, givenItem, gradeItem, rateItem, shedSections, unitIdIn } from "../../../../test/rating-read";
import { specSet } from "../../../../test/rating-items";
import { rateUnits } from "./units";
import { readItem, type ItemContext, type ReadItem } from "./read-item";
import type { GivenItem } from "./reply";

// Slice 12 Task 19: one item of a reply as a rating item, with its checks.

const units = rateUnits(shedSections()).groups.flat();
const id = unitIdIn(units);
const LIABILITY = { name: "Liability", sumInsured: null, chosenBy: null };
const context: ItemContext = { set: specSet(), units: new Map(units.map((unit) => [unit.id, unit])), covers: [BUILDINGS, LIABILITY] };
const read = (given: GivenItem, more: Partial<ItemContext> = {}): ReadItem => readItem(given, { ...context, ...more }, "one");
const faults = (given: GivenItem, more?: Partial<ItemContext>) => {
  const result = read(given, more);
  return result.state === "wrong" ? result.faults : result.state;
};
const reasons = (given: GivenItem) => {
  const result = read(given);
  return result.state === "aside" ? result.reasons : result.state;
};
const rate = rateItem(id);
const cellOf = (change: Partial<GivenItem["cells"][number]>, at = 0): GivenItem => ({ ...rate, cells: rate.cells.map((cell, index) => (index === at ? { ...cell, ...change } : cell)) });

describe("readItem", () => {
  it("makes a rating item with the number of the text, and with the source text from the units", () => {
    const result = read(rate);
    expect(result).toMatchObject({ state: "built", item: { id: "one", basis: "per-1000", target: { kind: "cover", cover: "Buildings" }, factors: [{ question: "MP_PropertyType", kind: "answers" }] } });
    if (result.state !== "built") return;
    expect(result.item.cells.map(({ label, state }) => [label, state])).toEqual([["House", "built"], ["Flat", "built"], ["Each other kind", "built"], ["Other", "refer"]]);
    expect(result.item.cells[0]).toMatchObject({ value: "0.85", when: [{ kind: "answers", answers: ["House"] }] });
    // The editor shows the row of the specification beside its value (Task 20b).
    expect(result.item.cells[0]).toMatchObject({ source: "| House | £0.85 |" });
    expect(result.item.source).toEqual({ section: "2. Prices", header: ["Kind | Rate"], context: "2. Prices\nKind | Rate", text: ["| House | £0.85 |", "| Flat | £0.75 |", "| Each other kind | £1.25 |", "| Other | Ask us |", "The rate for each £1,000 of the building:"].join("\n") });
  });

  it("keeps a loading with a referral, and says when a cell has no loading or no decision", () => {
    expect(read(gradeItem(id))).toMatchObject({ state: "built", item: { basis: "loading", target: { kind: "policy" }, cells: [{ state: "built", value: "10", alsoRefers: true }, { state: "not-built" }] } });
    expect(read(givenItem("Fee", "fee", [givenCell(id("- A new"), "Fee", null, [], { result: "not-decided", reason: "Who pays?" })]))).toMatchObject({ item: { cells: [{ state: "decision", reason: "Who pays?" }] } });
  });

  it("gives the covers of a loading, and finds the words for theft", () => {
    const named = new Map(units.map((unit) => [unit.id, { ...unit, text: unit.id === id("- Grade II") ? "- Grade II: we look at the case, and buildings and liability cost 10% more" : unit.text }]));
    expect(read({ ...gradeItem(id), covers: ["buildings", "Liability"] }, { units: named })).toMatchObject({ item: { covers: ["Buildings"] } });
    expect(read({ ...gradeItem(id), target: "cover", cover: "Buildings" }, { units: named })).toMatchObject({ item: { covers: ["Buildings"], target: { kind: "policy" } } });
    const theft = "- Theft covers get 10% off";
    const own = new Map(units.map((unit) => [unit.id, { ...unit, text: unit.id === id("- Grade II") ? theft : unit.text }]));
    expect(read({ ...gradeItem(id), cells: gradeItem(id).cells.map((cell, index) => (index === 0 ? { ...cell, isDiscount: true } : cell)), coverWords: "Theft covers" }, { units: own })).toMatchObject({ item: { theftExposedOnly: true } });
  });

  it.each<[string, GivenItem, string]>([
    ["a converted rate", cellOf({ value: "0.085" }), "The unit of the cell House does not give the number 0.085."],
    ["a number of another row", cellOf({ value: "0.75" }), "The unit of the cell House does not give the number 0.75."],
    ["a number with a sign", cellOf({ value: "£0.85" }), 'The cell House has no plain number in "value".'],
    ["a number beside a referral", cellOf({ value: "0.85" }, 3), "The cell Other has a number, and its result is refer."],
    ["a unit that is not in the call", cellOf({ unitId: "unit-ffffffff" }), "The cell House names a unit that is not in the call."],
    ["a cell with too many matches", cellOf({ when: [answers("House"), answers("Yes")] }), 'The cell House does not have one entry in "when" for each factor.'],
    ["a discount that is not a loading", cellOf({ isDiscount: true }), "The cell House is a discount, and the basis of the item is not loading."],
    ["an unknown question", { ...rate, factors: [{ question: "MP_Kind", fact: "The kind" }] }, "The question set has no question MP_Kind."],
    ["an unknown answer", cellOf({ when: [answers("Castle")] }), "MP_PropertyType has no answer Castle."],
    ["an unknown cover", { ...rate, cover: "Sheds" }, 'The list "covers" of the reply has no cover Sheds.'],
    ["a rate with no cover", { ...rate, target: "policy", cover: null }, "The basis rate-per-1000 needs the target cover."],
    ["words that the text does not have", { ...gradeItem(id), coverWords: "all risks" }, 'The text of the units does not have the words "all risks".'],
    ["an answer with no cell", { ...rate, cells: rate.cells.slice(0, 3) }, "No cell covers Other."],
  ])("finds %s", (_, given, fault) => {
    expect(faults(given)).toContain(fault);
  });

  it("finds a cover with a wrong sum insured, and one with two of them", () => {
    expect(faults(rate, { covers: [{ ...BUILDINGS, sumInsured: "ClaimCount" }] })).toEqual(["Buildings: ClaimCount is not a money question."]);
    expect(faults(rate, { covers: [{ ...BUILDINGS, sumInsured: "TotalClaims" }] })).toEqual(["Buildings: MP_BuildingsCover is a question of each property, and the sum insured of Buildings is for the policy."]);
    expect(faults(rate, { covers: [BUILDINGS, { ...BUILDINGS, sumInsured: "MP_ContentsSI" }] })).toContain("Buildings has two sums insured: MP_BuildingsSI and MP_ContentsSI.");
  });

  it.each<[string, GivenItem, string]>([
    ["a tax of a renewal", givenItem("Tax", "tax", [givenCell(id("- Grade II"), "Tax", "10")], { appliesTo: "renewal" }), "Assist uses one IPT rate for each type of quote."],
    ["a fixed premium that depends on a property", givenItem("Flat", "flat-premium", [givenCell(id("- A new"), "Flat", "50", [answers("House")])], { target: "cover", cover: "Liability", factors: [{ question: "MP_PropertyType", fact: "The kind" }] }), "It depends on an answer of each row of \"Shop name\", and Assist can build a fixed premium for the policy only."],
    ["a minimum for each property", givenItem("Low", "minimum", [givenCell(id("- The smallest"), "Low", "250")], { target: "property" }), "SchemeServe has no action for a minimum for each property."],
    ["a cover with no sum insured", { ...rate, cover: "Liability" }, "No question gives the sum insured of Liability."],
    ["a fact that no question asks", { ...rate, factors: [{ question: null, fact: "The colour" }] }, "No question asks this: The colour"],
  ])("puts %s aside with the reason", (_, given, reason) => {
    expect(reasons(given)).toEqual([reason]);
  });

  it("finds a wrong number also in an item that goes aside", () => {
    expect(faults(givenItem("Fee", "fee", [givenCell(id("- A renewal"), "Fee", "31")], { appliesTo: "renewal" }))).toEqual(["The unit of the cell Fee does not give the number 31."]);
  });
});
