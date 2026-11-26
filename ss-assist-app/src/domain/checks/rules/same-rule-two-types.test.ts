import { describe, expect, it } from "vitest";
import { sameRuleTwoTypes } from "./same-rule-two-types";
import { getAnswer, MUTUAL, refer, rule } from "./test-rules";

const TYPES = { caseRecordType: "First Premium" } as const;
const RENEWAL = { caseRecordType: "Renewal" } as const;

describe("same-rule-two-types", () => {
  it("passes when one rule sits under All", () => {
    expect(sameRuleTwoTypes.run({ rules: [rule(1)] })).toEqual({ state: "passed", findings: [] });
  });

  it("fails for two rules with the same insurer, status, conditions, and actions under two named record types", () => {
    const outcome = sameRuleTwoTypes.run({ rules: [rule(11, TYPES), rule(12, RENEWAL), rule(13)] });
    expect(outcome).toEqual({
      state: "failed",
      findings: [
        {
          target: "11",
          ruleIds: [11, 12],
          message:
            "Rule 11 under First Premium has the same insurer, status, conditions, and actions as rule 12 under Renewal. The convention is one rule under All, with a formula on the record type.",
        },
        {
          target: "12",
          ruleIds: [12, 11],
          message:
            "Rule 12 under Renewal has the same insurer, status, conditions, and actions as rule 11 under First Premium. The convention is one rule under All, with a formula on the record type.",
        },
      ],
    });
  });

  it("names each other rule of a group of three", () => {
    const outcome = sameRuleTwoTypes.run({
      rules: [rule(21, TYPES), rule(22, RENEWAL), rule(23, { caseRecordType: "Adjustment" })],
    });
    expect(outcome.state).toBe("failed");
    expect(outcome.findings[0]).toMatchObject({
      ruleIds: [21, 22, 23],
      message: expect.stringMatching(/^Rule 21 under First Premium has the same .* as rule 22 under Renewal and rule 23 under Adjustment\./),
    });
  });

  it("ignores the order of conditions and actions, their ids, and empty parameters", () => {
    const a = rule(31, { ...TYPES, conditions: [getAnswer("A", "Yes", 1), getAnswer("B", "No", 2)], actions: [refer("R", 1)] });
    const b = rule(32, { ...RENEWAL, conditions: [getAnswer("B", "No", 7), getAnswer("A", "Yes", 8)], actions: [refer("R", 9)] });
    b.conditions[0].parameters = b.conditions[0].parameters.filter((parameter) => parameter.value !== "");
    expect(sameRuleTwoTypes.run({ rules: [a, b] }).state).toBe("failed");
  });

  it("passes when the insurer, the status, a test value, or a parameter differs", () => {
    expect(sameRuleTwoTypes.run({ rules: [rule(41, TYPES), rule(42, { ...RENEWAL, insurerId: MUTUAL })] }).state).toBe("passed");
    expect(sameRuleTwoTypes.run({ rules: [rule(41, TYPES), rule(42, { ...RENEWAL, caseRecordStatus: "Pending" })] }).state).toBe("passed");
    expect(sameRuleTwoTypes.run({ rules: [rule(41, TYPES), rule(42, { ...RENEWAL, conditions: [getAnswer("SYN_Trade", "No")] })] }).state).toBe(
      "passed",
    );
    expect(sameRuleTwoTypes.run({ rules: [rule(41, TYPES), rule(42, { ...RENEWAL, actions: [refer("Other reason")] })] }).state).toBe("passed");
  });

  it("passes for two equal rules under the same record type, or under All and a named type", () => {
    expect(sameRuleTwoTypes.run({ rules: [rule(51, TYPES), rule(52, TYPES)] }).state).toBe("passed");
    expect(sameRuleTwoTypes.run({ rules: [rule(51), rule(52, RENEWAL)] }).state).toBe("passed");
  });

  it("reads switched-on rules only", () => {
    expect(sameRuleTwoTypes.run({ rules: [rule(61, TYPES), rule(62, { ...RENEWAL, enabled: false })] }).state).toBe("passed");
  });
});
