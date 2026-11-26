import { describe, expect, it } from "vitest";
import { ruleOnlyNote } from "./RuleTest";

// The note under the status to test when a rule uses a rule-only status (reading RULE_ONLY_STATUS_NOT_TESTED).
// Each stored value shows in quotes, so that a stored space is visible.
const ONE = "It is a rule status, not a status that a case record can have. Assist does not know when the platform runs the rules at it.";
const MORE =
  "They are rule statuses, not statuses that a case record can have. Assist does not know when the platform runs the rules at them.";

describe("ruleOnlyNote", () => {
  it("quotes one value", () => {
    expect(ruleOnlyNote(["Referral"])).toBe(`Not offered: "Referral". ${ONE}`);
  });

  it("keeps a trailing space visible inside the quotes", () => {
    expect(ruleOnlyNote(["referral "])).toBe(`Not offered: "referral ". ${ONE}`);
  });

  it("joins two values with and", () => {
    expect(ruleOnlyNote(["On Save Questions", "Referral"])).toBe(`Not offered: "On Save Questions" and "Referral". ${MORE}`);
  });

  it("joins three values with commas and a final and", () => {
    expect(ruleOnlyNote(["Referral", "referral", "On Save Questions"])).toBe(
      `Not offered: "Referral", "referral" and "On Save Questions". ${MORE}`,
    );
  });
});
