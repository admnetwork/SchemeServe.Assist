import { describe, expect, it } from "vitest";
import { lostPremiums } from "./fixed-premium-check";

// The fixed premiums of a published set (slice 12 Task 24). All names are made up.

const published = { questionPages: [{ questions: [{ formName: "TowingOwn", controlType: "Money", group: "Calculation", riskGroup: "Towing" }] }] };
const wanted = [{ question: "TowingCalc", group: "Towing" }];

describe("The risk group of a fixed premium", () => {
  it("is found by the name that the person gave the question on the target", () => {
    expect(lostPremiums(wanted, published, [{ name: "Towing" }], { TowingCalc: "TowingOwn" })).toEqual([]);
    expect(lostPremiums(wanted, published, [{ name: "Towing" }], {})).toHaveLength(1);
  });

  it("is lost when no record has its name", () => expect(lostPremiums(wanted, published, [{ name: "Other" }], { TowingCalc: "TowingOwn" })).toHaveLength(1));
});
