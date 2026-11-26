import { describe, expect, it } from "vitest";
import { includeWithoutRemove } from "./include-without-remove";
import { include, MUTUAL, RE, remove, rule } from "./test-rules";

// The include sits in scope group 4: a named insurer and a named record type, at priority 50.
const INCLUDE = rule(100, { insurerId: MUTUAL, caseRecordType: "Renewal", priority: 50, actions: [include("SYN84A")] });

function run(...rules: ReturnType<typeof rule>[]) {
  return includeWithoutRemove.run({ rules });
}

describe("include-without-remove", () => {
  it("passes when no rule includes an endorsement", () => {
    expect(run(rule(1))).toEqual({ state: "passed", findings: [] });
  });

  it("fails for an include with no remove at all", () => {
    expect(run(INCLUDE)).toEqual({
      state: "failed",
      findings: [
        {
          target: "100",
          ruleIds: [100],
          message:
            "Rule 100 includes endorsement SYN84A at Quotation. No earlier rule at that status, in the same or a wider scope, removes SYN84A. On a requote the endorsement can stay on when it should not.",
        },
      ],
    });
  });

  it("passes when a remove sits earlier in a wider scope", () => {
    // Scope group 1, any insurer and All, runs before group 4, even with a higher priority.
    expect(run(INCLUDE, rule(200, { priority: 90, actions: [remove("SYN84A")] })).state).toBe("passed");
    // Scope group 3, the same insurer and All.
    expect(run(INCLUDE, rule(201, { insurerId: MUTUAL, priority: 90, actions: [remove("SYN84A")] })).state).toBe("passed");
  });

  it("passes when a remove sits earlier in the same scope", () => {
    expect(run(INCLUDE, rule(202, { insurerId: MUTUAL, caseRecordType: "Renewal", priority: 40, actions: [remove("SYN84A")] })).state).toBe(
      "passed",
    );
  });

  it("fails when the only remove sits in the same rule, because Core stores no order of actions", () => {
    expect(run(rule(203, { actions: [remove("SYN84A", 1), include("SYN84A", 2)] })).state).toBe("failed");
  });

  it("fails when the remove sits later in run order", () => {
    const later = rule(300, { insurerId: MUTUAL, caseRecordType: "Renewal", priority: 60, actions: [remove("SYN84A")] });
    const outcome = run(INCLUDE, later);
    expect(outcome.state).toBe("failed");
    expect(outcome.findings.map((finding) => finding.target)).toEqual(["100"]);
  });

  it("fails when the remove sits earlier in a narrower scope", () => {
    // The include is under any insurer and All. A remove under one insurer does not cover the other insurers.
    const wide = rule(110, { priority: 50, actions: [include("SYN84A")] });
    const narrow = rule(310, { insurerId: MUTUAL, priority: 1, actions: [remove("SYN84A")] });
    expect(run(wide, narrow).state).toBe("failed");
  });

  it("fails when the remove is under another insurer, another record type, or another status", () => {
    expect(run(INCLUDE, rule(320, { insurerId: RE, priority: 1, actions: [remove("SYN84A")] })).state).toBe("failed");
    expect(run(INCLUDE, rule(321, { caseRecordType: "First Premium", priority: 1, actions: [remove("SYN84A")] })).state).toBe("failed");
    expect(run(INCLUDE, rule(322, { caseRecordStatus: "Pending", priority: 1, actions: [remove("SYN84A")] })).state).toBe("failed");
  });

  it("fails when the earlier remove is of another identifier", () => {
    expect(run(INCLUDE, rule(330, { priority: 1, actions: [remove("SYN84M")] })).state).toBe("failed");
  });

  it("does not count a switched-off remove, and gives no finding for a switched-off include", () => {
    expect(run(INCLUDE, rule(340, { priority: 1, enabled: false, actions: [remove("SYN84A")] })).state).toBe("failed");
    expect(run({ ...INCLUDE, enabled: false }).state).toBe("passed");
  });

  it("skips an include with an empty identifier", () => {
    expect(run(rule(350, { actions: [include("")] })).state).toBe("passed");
  });

  it("gives one finding for each include with no earlier remove", () => {
    const two = rule(360, { actions: [include("SYN01", 1), include("SYN02", 2)] });
    const outcome = run(two, rule(361, { priority: 1, actions: [remove("SYN01")] }));
    expect(outcome.findings).toHaveLength(1);
    expect(outcome.findings[0].message).toMatch(/^Rule 360 includes endorsement SYN02 at Quotation\./);
  });
});
