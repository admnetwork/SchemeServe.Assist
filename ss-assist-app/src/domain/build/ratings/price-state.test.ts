import { describe, expect, it } from "vitest";
import { caseOf, house } from "../../../../test/rating-case";
import { specItems } from "../../../../test/rating-items";
import type { PriceCase } from "./case";
import { expectedPrice } from "./expected-price";
import { priceState } from "./price-state";

// Slice 12 Part B: what the review says about a price. A case that only refers has no price, so the review must not show the
// policy fee or the minimum as one.

function state(priced: PriceCase) {
  const result = expectedPrice(specItems(), priced, { iptRate: "12" });
  if (!result.ok) throw new Error(result.reason);
  return priceState(result.price);
}
const OTHER = house({ PropertyType: "Other" });

describe("priceState", () => {
  it("has a price, also when a loading refers", () => {
    expect(state(caseOf([house()]))).toEqual({ kind: "price", text: null, reasons: [] });
    expect(state(caseOf([house({ Listed: "Grade II" })]))).toEqual({ kind: "price", text: "Refers.", reasons: ["Property 1: Grade II"] });
  });

  it("has no price when the only property refers", () => {
    expect(state(caseOf([OTHER]))).toEqual({ kind: "none", text: "Refers, no price.", reasons: ["Property 1: Other property type"] });
  });

  it("has a part of the price when one of two properties refers", () => {
    expect(state(caseOf([house(), OTHER]))).toEqual({ kind: "part", text: "Refers. The price leaves out a part of the case.", reasons: ["Property 2: Other property type"] });
  });

  it("has no price when the specification gives no rate for the answer", () => {
    const contents = house({ BuildingsCover: "No", ContentsCover: "Yes", ContentsSI: "20000", Occupancy: "Owner occupied" });
    expect(state(caseOf([contents]))).toEqual({ kind: "none", text: "No price. The specification does not give a rate.", reasons: ["Property 1: Owner occupied"] });
    expect(state(caseOf([house(), contents]))).toMatchObject({ kind: "part", text: "The price leaves out a part of the case, because the specification does not give a rate." });
  });

  it("has no price when nothing is insured", () => {
    expect(state(caseOf([house({ BuildingsSI: "0" })]))).toEqual({ kind: "none", text: "No price. The premium is 0.00.", reasons: [] });
  });
});
