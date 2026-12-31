import { describe, expect, it } from "vitest";
import { caseOf, house } from "../../../../test/rating-case";
import { baseItems, itemOf, specItems } from "../../../../test/rating-items";
import type { PriceCase } from "./case";
import { expectedPrice, type ExpectedPrice } from "./expected-price";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// Slice 12 Task 18: the price that comes directly from the rating items, with no rating. IPT of 12% is made up.

function expected(priced: PriceCase, settings: Partial<RatingSettings> = {}, spec = specItems()): ExpectedPrice {
  const result = expectedPrice(spec, priced, { iptRate: "12", settings: { ...RATING_SETTINGS, ...settings } });
  if (!result.ok) throw new Error(result.reason);
  return result.price;
}
const CLAIM = { ClaimCount: "1", TotalClaims: "500" };

describe("expectedPrice", () => {
  it("gives the buildings example of the spec", () => {
    expect(expected(caseOf([house()]), {}, baseItems())).toMatchObject({ net: "340.00", ipt: "40.80", fee: "50.00", total: "430.80", refers: [], open: [] });
  });

  it("multiplies the loadings, or adds them when the setting says so", () => {
    const both = caseOf([house({ Empty: "Yes", EmptyDays: "45", Listed: "Grade II" })], CLAIM);
    expect(expected(both).net).toBe("467.50");
    expect(expected(both, { loadings: "add" }).net).toBe("459.00");
  });

  it("puts IPT on the fee when the setting says so", () => {
    expect(expected(caseOf([house()], CLAIM), { iptOnFee: true }).ipt).toBe("46.80");
  });

  it("uses the covers of the settings for a loading", () => {
    const priced = caseOf([house({ ContentsCover: "Yes", ContentsSI: "20000", Alarm: "Monitored" })], CLAIM);
    expect(expected(priced)).toMatchObject({ covers: { Buildings: "340.00", Contents: "38.00" } });
    expect(expected(priced, { theftExposedCovers: ["Buildings"] })).toMatchObject({ covers: { Buildings: "323.00", Contents: "40.00" } });
  });

  it("names each cell that refers, and each cover with no price", () => {
    const priced = caseOf([house({ PropertyType: "Other", ContentsCover: "Yes", ContentsSI: "20000", Occupancy: "Owner occupied" })], { ClaimCount: "2", TotalClaims: "500" });
    expect(expected(priced)).toMatchObject({ refers: ["Property 1: Other property type", "Two claims"], open: ["Property 1: Owner occupied"] });
  });

  it("gives no minimum to a premium of zero, and names the cell that gives no price", () => {
    expect(expected(caseOf([house({ PropertyType: "Other" })]))).toMatchObject({ net: "0.00", ipt: "0.00", noPrice: ["Property 1: Other property type"] });
    // A loading that refers has a price, so it is not in the list.
    expect(expected(caseOf([house({ Listed: "Grade I" })])).noPrice).toEqual([]);
  });

  it("names a number that no cell of a rate covers", () => {
    const spec = baseItems();
    itemOf(spec, "buildings-rate").cells.splice(0, 1);
    expect(expected(caseOf([house()]), {}, spec).open).toEqual(["Property 1: Buildings base rate has no cell for the answers."]);
  });

  it("names a cover that the client wants with a blank sum, so that it is not free with no word", () => {
    // Buildings: 400 x 0.85 = 340.00, less 10% = 306.00.
    expect(expected(caseOf([house({ ContentsCover: "Yes", ContentsSI: "" })]))).toMatchObject({ net: "306.00", open: ["Property 1: The sum insured of Contents is blank."] });
    expect(expected(caseOf([house({ ContentsCover: "No", ContentsSI: "" })])).open).toEqual([]);
  });

  it("says that a number is above the last band of a loading", () => {
    const empty = (days: string) => expected(caseOf([house({ Empty: "Yes", EmptyDays: days })])).notes;
    expect(empty("200")).toEqual(["Property 1: Unoccupied property has no loading above 180."]);
    expect(empty("180")).toEqual([]);
    expect(empty("10")).toEqual([]);
    expect(expected(caseOf([house({ Empty: "No", EmptyDays: "200" })])).notes).toEqual([]);
    // The band above 50% refers, so the specification says what happens there.
    expect(expected(caseOf([house({ FlatRoof: "70" })])).notes).toEqual([]);
  });

  it("puts a loading on each cover of the items when the specification names none", () => {
    const spec = specItems();
    spec.covers[0].name = "Kennels";
    itemOf(spec, "buildings-rate").target = { kind: "cover", cover: "Kennels" };
    // 340.00 less 10%.
    expect(expected(caseOf([house()]), {}, spec).net).toBe("306.00");
  });

  it("refuses a case with no answer for a question", () => {
    const priced = caseOf([house()]);
    delete priced.properties[0].MP_PropertyType;
    expect(expectedPrice(specItems(), priced)).toEqual({ ok: false, reason: "The case has no answer for MP_PropertyType." });
  });

  it("refuses a sum that is not a plain number, and reads a blank one as zero", () => {
    expect(expectedPrice(specItems(), caseOf([house({ BuildingsSI: "400,000" })]))).toEqual({ ok: false, reason: "MP_BuildingsSI has the answer 400,000, and it is not a plain number." });
    expect(expected(caseOf([house({ BuildingsSI: "" })])).net).toBe("0.00");
  });

  it("names a cover with no rate, and refuses two rates or two fees for one case", () => {
    const none = specItems();
    none.items = none.items.filter(({ id }) => id !== "contents-rate");
    expect(expected(caseOf([house({ ContentsCover: "Yes", ContentsSI: "100000" })]), {}, none).open).toEqual(["Contents has no rate."]);
    for (const id of ["buildings-rate", "fee"]) {
      const two = specItems();
      two.items.push({ ...structuredClone(itemOf(two, id)), id: "copy" });
      expect(expectedPrice(two, caseOf([house()]))).toMatchObject({ ok: false });
    }
  });
});
