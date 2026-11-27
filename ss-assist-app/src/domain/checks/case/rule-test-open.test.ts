import { describe, expect, it } from "vitest";
import { ruleTestOpen } from "./rule-test-open";
import { statusInput } from "./test-input";

const SHOWN = {
  state: "failed",
  findings: [{ target: "case record 900101", message: "Some consequences may run. Assist cannot say." }],
};

describe("rule-test-open", () => {
  it("shows when the consequences block has a rule that is not evaluated", () => {
    expect(ruleTestOpen.run(statusInput({ consequences: { mayRun: 1, unanswered: 0 } }))).toEqual(SHOWN);
  });

  it("shows when the consequences block has a question with no answer", () => {
    expect(ruleTestOpen.run(statusInput({ consequences: { mayRun: 0, unanswered: 2 } }))).toEqual(SHOWN);
  });

  it("does not show when every rule is evaluated and every question has an answer", () => {
    expect(ruleTestOpen.run(statusInput({ consequences: { mayRun: 0, unanswered: 0 } })).state).toBe("passed");
  });

  it.each([undefined, null])("is not evaluated when Assist did not run the rule test (%s)", (consequences) => {
    const outcome = ruleTestOpen.run(statusInput({ consequences }));
    expect(outcome.state).toBe("not evaluated");
    expect(outcome.findings).toEqual([]);
    expect(outcome.state === "not evaluated" && outcome.reason).toBe("Assist did not run the rule test for the status change.");
  });

  it("names the slice 3 rule test as its source", () => {
    expect(ruleTestOpen.source).toContain("Slice 3 rule test");
  });
});
