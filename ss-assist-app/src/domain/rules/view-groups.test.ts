import { describe, expect, it } from "vitest";
import type { Rule } from "./types";
import { groupByInsurer, groupByRecordType, groupByStatus, rulesInViewOrder } from "./view-groups";

// Synthetic rules. No value comes from inputs/.
function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [],
    ...fields,
  };
}

// Quotation: 1 (any, 10), 2 (any, 20, off), 3 (41, 5), 4 (42, Renewal), 5 (41, 30).
// Pending: 6 (41). No status: 7.
const RULES = [
  rule(5, { insurerId: 41, priority: 30 }),
  rule(7, { caseRecordStatus: null, insurerId: 42 }),
  rule(6, { insurerId: 41, caseRecordStatus: "Pending" }),
  rule(4, { insurerId: 42, caseRecordType: "Renewal" }),
  rule(3, { insurerId: 41, priority: 5 }),
  rule(2, { priority: 20, enabled: false }),
  rule(1),
];

const ids = (items: { rule: Rule }[]) => items.map((item) => item.rule.ruleId);

describe("rulesInViewOrder", () => {
  it("lists the statuses in display order, each in run order, then the rules with no status", () => {
    const ordered = rulesInViewOrder(RULES);
    expect(ids(ordered)).toEqual([1, 2, 3, 5, 4, 6, 7]);
    expect(ordered.map((item) => item.position)).toEqual([1, null, 2, 3, 4, 1, null]);
  });
});

describe("groupByInsurer", () => {
  it("puts any insurer first, then the named insurers by count, and keeps each run position at its status", () => {
    const groups = groupByInsurer(rulesInViewOrder(RULES));
    expect(groups.map((group) => group.insurerId)).toEqual([0, 41, 42]);
    expect(groups.map((group) => ids(group.rules))).toEqual([[1, 2], [3, 5, 6], [4, 7]]);
    expect(groups[1].rules.map((item) => [item.rule.caseRecordStatus, item.position])).toEqual([
      ["Quotation", 2],
      ["Quotation", 3],
      ["Pending", 1],
    ]);
  });

  it("orders two named insurers with the same count by id", () => {
    const groups = groupByInsurer(rulesInViewOrder([rule(1, { insurerId: 52 }), rule(2, { insurerId: 51 })]));
    expect(groups.map((group) => group.insurerId)).toEqual([51, 52]);
  });
});

describe("groupByRecordType", () => {
  it("puts All first, then the record types by name, then no record type", () => {
    const rules = [rule(1, { caseRecordType: "Renewal" }), rule(2, { caseRecordType: null }), rule(3), rule(4, { caseRecordType: "First Premium" })];
    const groups = groupByRecordType(rulesInViewOrder(rules));
    expect(groups.map((group) => group.recordType)).toEqual(["All", "First Premium", "Renewal", null]);
  });
});

describe("groupByStatus", () => {
  it("groups a list in view order by status, and puts no status last", () => {
    const groups = groupByStatus(rulesInViewOrder(RULES));
    expect(groups.map((group) => group.status)).toEqual(["Quotation", "Pending", null]);
    expect(groups.map((group) => ids(group.rules))).toEqual([[1, 2, 3, 5, 4], [6], [7]]);
  });
});
