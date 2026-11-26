import { describe, expect, it } from "vitest";
import { notEvaluated } from "../types";
import { RULE_CHECKS, runRuleChecks, warningCount, warningsByRule } from "./run-rule-checks";
import { include, rule } from "./test-rules";
import { ruleNotEvaluated, type RuleCheck } from "./types";

describe("runRuleChecks", () => {
  it("runs the checks in order, each as a warn check with its id, title, and source", () => {
    const results = runRuleChecks({ rules: [rule(1)], insurerIds: [41, 42] }, RULE_CHECKS);
    const ids = results.map((result) => result.id);
    expect(ids.slice(0, 2)).toEqual(["same-rule-two-types", "include-without-remove"]);
    expect(ids).toContain("two-document-rules");
    expect(ids).toContain("insurer-few-rules");
    expect(ids.indexOf("insurer-few-rules")).toBe(ids.indexOf("two-document-rules") + 1);
    for (const result of results) {
      expect(result.level).toBe("warn");
      expect(result.state).not.toBe("failed");
      expect(result.title).not.toBe("");
      expect(result.source).toMatch(/^(Underwriter convention|Underwriter need|Platform fact)/);
    }
  });

  it("gives not evaluated with a fixed reason when a check throws", () => {
    const throws: RuleCheck = {
      id: "throws",
      title: "A check that throws",
      source: "Test only",
      run: () => {
        throw new Error("synthetic");
      },
    };
    expect(runRuleChecks({ rules: [] }, [throws])).toEqual([
      {
        id: "throws",
        level: "warn",
        title: "A check that throws",
        source: "Test only",
        ...notEvaluated("The check stopped with an error, so Assist shows no result for it."),
      },
    ]);
  });
});

describe("warning counts", () => {
  const rules = [rule(1, { actions: [include("SYN01", 1), include("SYN02", 2)] }), rule(2, { actions: [include("SYN03")] }), rule(3)];
  const results = runRuleChecks({ rules }, RULE_CHECKS);

  it("counts one warning for each finding of a failed check", () => {
    expect(warningCount(results)).toBe(3);
  });

  it("counts the warnings of each rule by the first rule that the finding names", () => {
    const byRule = warningsByRule(results);
    expect(byRule.get(1)).toBe(2);
    expect(byRule.get(2)).toBe(1);
    expect(byRule.get(3)).toBeUndefined();
  });

  it("counts no warning for a check that was not evaluated", () => {
    expect(warningCount([{ id: "x", level: "warn", title: "X", source: "S", ...ruleNotEvaluated("Not read.") }])).toBe(0);
  });
});
