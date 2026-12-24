import { describe, expect, it } from "vitest";
import { rawRule, rulesOf } from "../../../test/chat-reads";
import { callsService, safeRule } from "./withheld";

describe("callsService", () => {
  it.each(["API Request", "Send Http Post", "GetApiResponse", "ApiRequest", "PostcodePerilsInsurerLookup", "Web Service Call"])("holds back %s", (name) => {
    expect(callsService(name)).toBe(true);
  });

  it.each(["Refer", "Set Answer", "Set Capital", "SetRateFromLookup", "PostcodePerilsLookup", "Answer", null])("keeps %s", (name) => {
    expect(callsService(name)).toBe(false);
  });
});

describe("safeRule", () => {
  it("does not change a rule with nothing to hold back, and never changes its input", () => {
    const [plain, call] = rulesOf([
      rawRule(1, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "Made-up" } }]),
      rawRule(2, [{ type: "Always Run" }], [{ type: "API Request", values: { "Api Key": "synthetic" } }]),
    ]).rules;
    expect(safeRule(plain)).toEqual({ rule: plain, withheld: new Set() });
    const safe = safeRule(call);
    expect(safe.rule.actions[0].parameters).toEqual([]);
    expect([...safe.withheld]).toEqual([safe.rule.actions[0]]);
    expect(call.actions[0].parameters).toHaveLength(1);
  });
});
