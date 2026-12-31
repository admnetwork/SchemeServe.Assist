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
    expect(state(caseOf([house()]))).toMatchObject({ kind: "price", text: null, reasons: [] });
    expect(state(caseOf([house({ Listed: "Grade II" })]))).toMatchObject({ kind: "price", text: "Refers.", reasons: ["Property 1: Grade II"] });
  });

  it("has no price when the only property refers", () => {
    expect(state(caseOf([OTHER]))).toMatchObject({ kind: "none", text: "Refers, no price.", reasons: ["Property 1: Other property type"] });
  });

  it("has a part of the price when one of two properties refers", () => {
    expect(state(caseOf([house(), OTHER]))).toMatchObject({ kind: "part", text: "Refers. The price leaves out a part of the case.", reasons: ["Property 2: Other property type"] });
  });

  it("has no price when the specification gives no rate for the answer", () => {
    const contents = house({ BuildingsCover: "No", ContentsCover: "Yes", ContentsSI: "20000", Occupancy: "Owner occupied" });
    expect(state(caseOf([contents]))).toMatchObject({ kind: "none", text: "No price. A rate or a sum insured is missing.", reasons: ["Property 1: Owner occupied"] });
    expect(state(caseOf([house(), contents]))).toMatchObject({ kind: "part", text: "The price leaves out a part of the case, because a rate or a sum insured is missing." });
  });

  it("names each minimum that the rating does not have", () => {
    const small = house({ PropertyType: "Flat", BuildingsSI: "40000" });
    // The house gives 340.00 and the flat 30.00. The specification has 75 for each property, so its price is 415.00.
    expect(state(caseOf([house(), small], { ClaimCount: "1", TotalClaims: "500" })).notBuilt).toEqual(["Minimum property premium: SchemeServe has no action for a minimum for each property."]);
  });

  it("has a part of the price when a sum insured is blank, and keeps the notes", () => {
    expect(state(caseOf([house({ ContentsCover: "Yes", ContentsSI: "" })]))).toMatchObject({ kind: "part", reasons: ["Property 1: The sum insured of Contents is blank."] });
    expect(state(caseOf([house({ Empty: "Yes", EmptyDays: "200" })]))).toMatchObject({ kind: "price", notes: ["Property 1: Unoccupied property has no loading above 180."] });
  });

  it("has no price when no cover is selected, and no minimum", () => {
    expect(state(caseOf([house({ BuildingsCover: "No" })]))).toMatchObject({ kind: "none", text: "No price. The premium is 0.00." });
  });

  it("has no price when nothing is insured", () => {
    expect(state(caseOf([house({ BuildingsSI: "0" })]))).toMatchObject({ kind: "none", text: "No price. The premium is 0.00.", reasons: [] });
  });
});
