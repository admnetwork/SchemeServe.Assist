import { describe, expect, it } from "vitest";
import { liveRule } from "./live-rule";

// A synthetic GET /rules/{id} body. No value comes from inputs/.
function body(conditions: unknown[]) {
  return {
    ruleId: 12,
    schemeId: 900,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "On Cover",
    masterAccountId: 1,
    conditions,
    actions: [],
  };
}

function condition(conditionId: number, deleted: { deletedById?: number; deletedDate?: string | null } = {}) {
  return {
    conditionId,
    conditionTypeId: 902,
    conditionTypeName: "Get Answer",
    operator: "Equal_To",
    testValue: "1",
    parameters: [{ parameterValueId: conditionId * 10, name: "QuestionName", value: "SYN_DocVersion" }],
    deletedById: 0,
    deletedDate: null,
    ...deleted,
  };
}

describe("liveRule", () => {
  it("keeps the live conditions and leaves out each deleted condition", () => {
    const rule = liveRule(body([condition(1), condition(2, { deletedById: 7 }), condition(3, { deletedDate: "2026-12-01T00:00:00" })]), 12);
    expect(rule?.conditions.map((item) => item.conditionId)).toEqual([1]);
  });

  it("gives null for a body that does not parse, or for another rule id", () => {
    expect(liveRule("not a rule", 12)).toBeNull();
    expect(liveRule(body([condition(1)]), 13)).toBeNull();
  });
});
