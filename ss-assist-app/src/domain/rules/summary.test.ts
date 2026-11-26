import { describe, expect, it } from "vitest";
import rulesRaw from "../../../test/fixtures/rules/scheme-rules.json?raw";
import { parseRules } from "./parse";
import { summarizeRules } from "./summary";
import type { Rule } from "./types";

function fixtureRules(): Rule[] {
  return parseRules(JSON.parse(rulesRaw)).rules;
}

describe("summarizeRules", () => {
  it("counts the rules of the synthetic fixture", () => {
    expect(summarizeRules(fixtureRules())).toEqual({
      rules: 3,
      insurerScopes: 1,
      recordTypes: 1,
      statuses: 1,
      switchedOff: 1,
    });
  });

  it("counts each distinct insurer, record type, and status, with any insurer as one scope", () => {
    const [first] = fixtureRules();
    const rules: Rule[] = [
      { ...first!, ruleId: 1, insurerId: 0, caseRecordType: "All", caseRecordStatus: "Quotation" },
      { ...first!, ruleId: 2, insurerId: 41, caseRecordType: "Renewal", caseRecordStatus: "On Cover", enabled: false },
      { ...first!, ruleId: 3, insurerId: 42, caseRecordType: "Renewal", caseRecordStatus: "Quotation" },
      { ...first!, ruleId: 4, insurerId: 41, caseRecordType: null, caseRecordStatus: null, enabled: false },
    ];
    expect(summarizeRules(rules)).toEqual({
      rules: 4,
      insurerScopes: 3,
      recordTypes: 3,
      statuses: 3,
      switchedOff: 2,
    });
  });

  it("gives zero counts for no rules", () => {
    expect(summarizeRules([])).toEqual({ rules: 0, insurerScopes: 0, recordTypes: 0, statuses: 0, switchedOff: 0 });
  });
});
