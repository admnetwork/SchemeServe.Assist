import { describe, expect, it } from "vitest";
import type { Rule } from "../../rules/types";
import { FEW_RULES_SHARE, insurerFewRules } from "./insurer-few-rules";
import { MUTUAL, RE, rule } from "./test-rules";

// Synthetic rules. No value comes from inputs/. Insurer 43 is a third synthetic named insurer.
const THIRD = 43;

let nextId = 1;
function rulesUnder(insurerId: number, count: number, fields: Partial<Rule> = {}): Rule[] {
  return Array.from({ length: count }, () => rule(nextId++, { insurerId, ...fields }));
}

describe("insurer-few-rules", () => {
  it("uses a quarter of the median as its threshold", () => {
    expect(FEW_RULES_SHARE).toBe(0.25);
  });

  it("fails for an insurer with 12 rules beside two with over 100", () => {
    const rules = [...rulesUnder(MUTUAL, 12), ...rulesUnder(RE, 110), ...rulesUnder(THIRD, 120), ...rulesUnder(0, 30)];
    expect(insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD] })).toEqual({
      state: "failed",
      findings: [
        {
          target: `insurer ${MUTUAL}`,
          ruleIds: [],
          message: `Insurer ${MUTUAL} has 12 switched-on rules. The other named insurers on the scheme have a median of 115 switched-on rules. 12 is below a quarter of that median.`,
        },
      ],
    });
  });

  it("names the insurer when Assist read its name, and gives its id when Assist did not", () => {
    const rules = [...rulesUnder(MUTUAL, 12), ...rulesUnder(RE, 110), ...rulesUnder(THIRD, 120)];
    const named = insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD], insurerNames: new Map([[MUTUAL, "Synthetic Mutual"]]) });
    expect(named.findings.map((finding) => finding.message)).toEqual([
      "Synthetic Mutual has 12 switched-on rules. The other named insurers on the scheme have a median of 115 switched-on rules. 12 is below a quarter of that median.",
    ]);
    expect(named.findings[0].target).toBe(`insurer ${MUTUAL}`);
    const other = insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD], insurerNames: new Map([[RE, "Synthetic Re"]]) });
    expect(other.findings[0].message).toMatch(new RegExp(`^Insurer ${MUTUAL} has 12 switched-on rules\\.`));
  });

  it("passes when no insurer is below a quarter of the median of the others", () => {
    const rules = [...rulesUnder(MUTUAL, 40), ...rulesUnder(RE, 110), ...rulesUnder(THIRD, 120)];
    expect(insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD] })).toEqual({ state: "passed", findings: [] });
  });

  it("counts switched-on rules only", () => {
    const rules = [...rulesUnder(MUTUAL, 12), ...rulesUnder(MUTUAL, 100, { enabled: false }), ...rulesUnder(RE, 110), ...rulesUnder(THIRD, 120)];
    const outcome = insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD] });
    expect(outcome.state).toBe("failed");
    expect(outcome.findings.map((finding) => finding.target)).toEqual([`insurer ${MUTUAL}`]);
  });

  it("fails for an insurer on the scheme with no rules", () => {
    const rules = [...rulesUnder(RE, 110), ...rulesUnder(THIRD, 120)];
    const outcome = insurerFewRules.run({ rules, insurerIds: [MUTUAL, RE, THIRD] });
    expect(outcome.findings.map((finding) => finding.message)).toEqual([
      `Insurer ${MUTUAL} has 0 switched-on rules. The other named insurers on the scheme have a median of 115 switched-on rules. 0 is below a quarter of that median.`,
    ]);
  });

  it("does not run with fewer than two named insurers", () => {
    const rules = rulesUnder(MUTUAL, 12);
    const one = insurerFewRules.run({ rules, insurerIds: [MUTUAL] });
    expect(one.state).toBe("not evaluated");
    expect(one).toMatchObject({ reason: "The scheme has fewer than two named insurers, so Assist has no insurers to compare." });
    // Insurer 0 is any insurer, not a named insurer.
    expect(insurerFewRules.run({ rules, insurerIds: [0, MUTUAL] }).state).toBe("not evaluated");
  });

  it("does not run when Assist did not read the insurers of the scheme", () => {
    const rules = rulesUnder(MUTUAL, 12);
    const expected = { state: "not evaluated", findings: [], reason: "Assist did not read the insurers of the scheme." };
    expect(insurerFewRules.run({ rules, insurerIds: null })).toEqual(expected);
    expect(insurerFewRules.run({ rules })).toEqual(expected);
  });
});
