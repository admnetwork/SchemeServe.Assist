import { describe, expect, it } from "vitest";
import { CALCULATION_PAGE_ID, CALCULATION_PAGE_NAMES } from "./calculation-page";

describe("calculation page", () => {
  it("has Core's page id and the nine question names in Core's order", () => {
    expect(CALCULATION_PAGE_ID).toBe("PageCalculation");
    expect(CALCULATION_PAGE_NAMES).toEqual([
      "BasicPremiumTotal",
      "PackageDiscount",
      "TotalPremiumNet",
      "IPT",
      "PolicyFee",
      "TotalPremium",
      "CommissionFromInsurer",
      "Commission",
      "DueFromBroker",
    ]);
  });
});
