import { describe, expect, it } from "vitest";
import { caseOf, house } from "../../../../test/rating-case";
import { baseItems, specItems, specSet } from "../../../../test/rating-items";
import type { RatingBody } from "../../change/rating-names";
import { buildRating } from "./build-rating";
import type { PriceCase } from "./case";
import type { RatingSpec } from "./items";
import { prepareSet } from "./prepare-set";
import { priceRating, type RatingPrice } from "./price";

// Slice 12 Task 18: the calculator that runs a built rating as the engine does. IPT of 12% is made up.

function ratingOf(spec: RatingSpec, iptRate: string | null = "12") {
  const prepared = prepareSet(specSet(), spec);
  if (!prepared.ok) throw new Error(prepared.reason);
  const built = buildRating(spec, prepared.prepared, iptRate === null ? {} : { iptRate });
  if (!built.ok) throw new Error(built.reasons.join(" "));
  return { set: prepared.prepared.set, body: built.built.body };
}
function price(spec: RatingSpec, priced: PriceCase): RatingPrice {
  const { body, set } = ratingOf(spec);
  const result = priceRating(body, set, priced);
  if (!result.ok) throw new Error(result.reason);
  return result.price;
}
const refusal = (change: (body: RatingBody) => void) => {
  const { body, set } = ratingOf(baseItems());
  change(body);
  const result = priceRating(body, set, caseOf([house()]));
  return result.ok ? undefined : result.reason;
};

describe("priceRating", () => {
  it("gives the buildings example of the spec: 340.00, 40.80, and 430.80", () => {
    expect(price(baseItems(), caseOf([house()]))).toMatchObject({ net: "340.00", ipt: "40.80", fee: "50.00", total: "430.80", insurerCommission: "85.00" });
  });

  it("gives the price of each of two properties, and the total", () => {
    const flat = house({ PropertyType: "Flat", BuildingsSI: "200000", ContentsCover: "Yes", ContentsSI: "10000" });
    expect(price(baseItems(), caseOf([house(), flat]))).toMatchObject({
      properties: [{ Buildings: "340.0000", Contents: "0.0000" }, { Buildings: "150.0000", Contents: "20.0000" }],
      groups: { Main: "0.00", Buildings: "490.00", Contents: "20.00" },
      net: "510.00",
    });
  });

  it("calculates the loadings of a property in order, each one on the result of the one before", () => {
    const both = house({ Empty: "Yes", EmptyDays: "45", Listed: "Grade II" });
    // 340 x 1.25 x 1.10 = 467.50. One claim gives no loading.
    expect(price(specItems(), caseOf([both], { ClaimCount: "1", TotalClaims: "500" })).net).toBe("467.50");
  });

  it("raises a premium below the minimum, and shows the amount", () => {
    expect(price(baseItems(), caseOf([house({ BuildingsSI: "100000" })]))).toMatchObject({ groups: { Main: "165.00", Buildings: "85.00" }, minimumLoad: "165.00", net: "250.00", ipt: "30.00" });
    expect(price(baseItems(), caseOf([house()])).minimumLoad).toBe("0.00");
  });

  it("leaves a premium of zero at zero, because the rating sets the minimum only when there is a premium", () => {
    expect(price(baseItems(), caseOf([house({ PropertyType: "Other" })]))).toMatchObject({ net: "0.00", minimumLoad: "0.00" });
  });

  it("raises a premium of zero when the minimum has no condition, as the engine does", () => {
    const { body, set } = ratingOf(baseItems());
    for (const row of body.tables.flatMap(({ rows }) => rows)) if (row.actions[0].name === "SetMinNet") row.conditions = [];
    expect(priceRating(body, set, caseOf([house({ PropertyType: "Other" })]))).toMatchObject({ ok: true, price: { net: "250.00" } });
  });

  it("rounds a half away from zero", () => {
    // 588,100 x 0.085 / 100 = 499.885.
    expect(price(baseItems(), caseOf([house({ BuildingsSI: "588100" })])).net).toBe("499.89");
  });

  it("takes the fee and the IPT rate of the scheme when the rating does not set them", () => {
    const { body, set } = ratingOf(baseItems(), null);
    expect(priceRating(body, set, caseOf([house()]), { iptRate: "10" })).toMatchObject({ ok: true, price: { ipt: "34.00", total: "424.00" } });
  });

  it("matches an answer of 0 to a text condition with no range, as the engine does", () => {
    expect(price(baseItems(), caseOf([house({ PropertyType: "0" })])).net).toBe("700.00");
  });

  it("refuses each thing that it does not know", () => {
    const fee = (body: RatingBody) => body.tables.flatMap(({ rows }) => rows).flatMap(({ actions }) => actions).find(({ name }) => name === "SetFee")!;
    expect(refusal((body) => void (fee(body).name = "SetResult"))).toBe("Assist cannot calculate the action SetResult.");
    expect(refusal((body) => void (fee(body).parameter = "TotalPremium"))).toBe("Assist cannot calculate SetFee of TotalPremium.");
    expect(refusal((body) => void (fee(body).value = "[Basic_1_Result]*2"))).toBe("Assist cannot calculate the value [Basic_1_Result]*2.");
    expect(refusal((body) => void (body.tables[1].rows[0].actions[0].value = "[MP_BuildingsSI_Cover]*2"))).toBe("Assist cannot calculate the value [MP_BuildingsSI_Cover]*2.");
    expect(refusal((body) => void (body.tables[1].rows[0].conditions[0].name = "CLR"))).toBe("Assist cannot calculate the condition CLR.");
    expect(refusal((body) => void (body.tables[1].rows[0].conditions[0].parameter = "MP_Nothing"))).toBe("The case has no answer for MP_Nothing.");
    expect(refusal((body) => void (body.tables[1].rows[0].conditions[0] = { name: "Result", parameter: "PolicyFee", value: "1", columnIndex: 0 }))).toBe("Assist cannot calculate the condition Result of PolicyFee.");
    expect(refusal((body) => void (body.recordType = "Renewal"))).toBe("Assist cannot calculate a Renewal rating.");
    expect(refusal((body) => void body.tables.at(-3)?.rows[0].conditions.push({ name: "Answer", parameter: "MP_PropertyType", value: "House", columnIndex: 9 }))).toBe("Assist cannot calculate SetFee of PolicyFee for one property.");
  });

  it("refuses a minimum when the set does not have its loading", () => {
    const { body, set } = ratingOf(baseItems());
    set.riskGroups[0].modifiers = [];
    expect(priceRating(body, set, caseOf([house()]))).toEqual({ ok: false, reason: "The question set has no AutoLoad_Total_Main, so SchemeServe cannot set a minimum." });
  });
});
