import { describe, expect, it } from "vitest";
import { kennelSet, kennelSpec } from "../../../../test/rating-kennel";
import { checkItems } from "./check-items";
import { exampleCases } from "./example-cases";
import { reviewRating } from "./review";
import { RATING_SETTINGS } from "./settings";

// The made-up kennel specification of the editor (test/rating-kennel.ts) passes the checks, so its pictures show real prices.

describe("The kennel specification", () => {
  it("has no fault, and gives the hand prices", () => {
    expect(checkItems(kennelSpec(), kennelSet()).faults).toEqual([]);
    const cases = exampleCases(kennelSpec(), kennelSet());
    const { examples } = reviewRating({ read: kennelSpec(), set: kennelSet(), edits: [], settings: RATING_SETTINGS, cases });
    const totals = examples.map(({ now }) => ("amounts" in now ? now.amounts : now.text));
    expect(totals).toMatchObject([
      // 400 x 1.20 = 480.00. IPT 57.60, fee 35.00.
      { net: "480.00", ipt: "57.60", total: "572.60" },
      // 480.00 and 50 x 2.50 = 125.00 give 605.00. IPT 72.60.
      { net: "605.00", ipt: "72.60", total: "712.60" },
      // 15% on each cover: 552.00 and 143.75 give 695.75. IPT 83.49.
      { net: "695.75", ipt: "83.49", total: "814.24" },
      // The alarm also takes 5% off the contents: 143.75 less 7.19 is 136.56. 688.56 with IPT of 82.63 and the fee.
      { net: "688.56", ipt: "82.63", total: "806.19" },
    ]);
  });
});
