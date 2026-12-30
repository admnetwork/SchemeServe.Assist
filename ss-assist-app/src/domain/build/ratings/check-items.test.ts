import { describe, expect, it } from "vitest";
import { itemOf, specItems, specSet, STANDARD } from "../../../../test/rating-items";
import { checkItems } from "./check-items";
import type { RatingItem, RatingSpec } from "./items";

// Slice 12 Task 15: the checks of the rating items.

const checked = (change: (spec: RatingSpec) => void) => {
  const spec = specItems();
  change(spec);
  return checkItems(spec, specSet());
};
const kinds = (change: (spec: RatingSpec) => void) => checked(change).faults.map(({ kind, item }) => `${item}: ${kind}`);
const item = (spec: RatingSpec, id: string): RatingItem => itemOf(spec, id);

describe("checkItems", () => {
  it("finds no fault in the items of the test specification", () => {
    expect(checked(() => {}).faults).toEqual([]);
  });

  it("gives each cell with no answer from the specification as an open decision", () => {
    expect(checked(() => {}).decisions.map(({ item: id, label }) => [id, label])).toEqual([["contents-rate", "Owner occupied"], ["tax", "IPT"]]);
  });

  it("refuses an unknown question and an unknown answer", () => {
    expect(kinds((spec) => void (item(spec, "contents-rate").factors[0].question = "MP_Nothing"))).toEqual(["contents-rate: unknown-question"]);
    expect(kinds((spec) => void (item(spec, "contents-rate").cells[0].when[0] = { kind: "answers", answers: ["Let residential", "Castle"] }))).toEqual(["contents-rate: unknown-answer"]);
  });

  it("refuses an unknown cover, sum insured, and cover question", () => {
    expect(kinds((spec) => void (item(spec, "contents-rate").target = { kind: "cover", cover: "Terrorism" }))).toEqual(["contents-rate: unknown-cover"]);
    expect(kinds((spec) => void (spec.covers[0].sumInsured = "MP_PropertyType"))).toEqual(["Buildings: bad-sum-insured"]);
    expect(kinds((spec) => void (spec.covers[1].selectedBy = { question: "MP_ContentsCover", answer: "Maybe" }))).toEqual(["Contents: unknown-answer"]);
  });

  it("refuses a factor that does not fit the type of its question", () => {
    expect(kinds((spec) => void (item(spec, "flat-roof").factors[0].question = "MP_Listed"))).toEqual(["flat-roof: wrong-factor"]);
  });

  it("refuses a rate that is not in the source text, also when it is a part of another number", () => {
    const rate = (value: string) => kinds((spec) => void Object.assign(item(spec, "buildings-rate").cells[0], { value }));
    expect(rate("0.86")).toEqual(["buildings-rate: not-in-source"]);
    expect(rate("0.8")).toEqual(["buildings-rate: not-in-source"]);
    expect(rate("0.850")).toEqual([]);
    expect(rate("1e2")).toEqual(["buildings-rate: bad-number"]);
  });

  it("refuses a band end that the source text does not give", () => {
    expect(kinds((spec) => void (item(spec, "unoccupied").cells[1].when[1] = { kind: "range", from: "31", to: "80" }))).toContain("unoccupied: not-in-source");
  });

  it("refuses two bands that overlap with different values", () => {
    expect(kinds((spec) => void (item(spec, "unoccupied").cells[2].when[1] = { kind: "range", from: "90", to: "180" }))).toEqual(["unoccupied: overlap"]);
  });

  it("allows two built cells that overlap with the same value, because an 'or' makes them", () => {
    // Two claims, or a total from 10,000 to 25,000: both cells match two claims with a total of 12,000.
    expect(kinds(() => {})).toEqual([]);
    expect(kinds((spec) => void Object.assign(item(spec, "claims").cells[3], { value: "10" }))).toEqual(["claims: overlap"]);
  });

  it("refuses an option with no cell", () => {
    const result = checked((spec) => void item(spec, "contents-rate").cells.splice(3, 1));
    expect(result.faults.map(({ kind, message }) => [kind, message])).toEqual([["no-cell", "No cell covers HMO."]]);
  });

  it("refuses a combination of two factors with no cell", () => {
    const { faults } = checked((spec) => void item(spec, "buildings-rate").cells.splice(1, 1));
    expect(faults.map(({ message }) => message)).toEqual([`No cell covers Flat, ${STANDARD}.`]);
  });

  it("makes a gap between two bands an open decision, not a fault and not a zero", () => {
    const { faults, decisions } = checked((spec) => {
      const claims = item(spec, "claims");
      claims.cells[1].when[1] = { kind: "range", from: "0", to: "9000" };
      claims.source.text += " 9,000";
    });
    expect(faults).toEqual([]);
    expect(decisions.find(({ item: id }) => id === "claims")?.reason).toBe("No cell covers 1, 9000.01 to 9999.99.");
  });

  it("does not call the days below the first band of a loading a gap", () => {
    expect(checked(() => {}).decisions.some(({ item: id }) => id === "unoccupied")).toBe(false);
  });

  it("makes a number below the first band of a rate an open decision", () => {
    const { decisions } = checked((spec) => {
      const rate = item(spec, "contents-rate");
      rate.factors = [{ question: "MP_EmptyDays", kind: "range" }];
      rate.cells = [{ label: "a", when: [{ kind: "range", from: "1000", to: "1000" }], state: "built", value: "2.00" }];
    });
    expect(decisions.find(({ item: id }) => id === "contents-rate")?.reason).toBe("No cell covers less than 1000 and more than 1000.");
  });

  it("refuses an answer of zero, because SchemeServe matches it to each condition with no range", () => {
    const set = specSet();
    set.questionPages[0].questions[0].columns[5].options.push({ key: "0", value: "0" });
    expect(checkItems(specItems(), set).faults.map(({ kind }) => kind)).toContain("zero-answer");
  });

  it("refuses a cell whose matches do not agree with the factors, and an id that is there twice", () => {
    expect(kinds((spec) => void item(spec, "flat-roof").cells[0].when.push({ kind: "any" }))).toEqual(["flat-roof: wrong-cell"]);
    expect(kinds((spec) => void (item(spec, "listed").id = "security"))).toEqual(["security: same-id"]);
  });
});
