import { describe, expect, it } from "vitest";
import { rulesInRunOrder, scopeGroup, scopesOverlap } from "./run-order";
import type { Rule } from "./types";

// A synthetic rule. Insurer 0 is any insurer. Insurer 41 is a named insurer with a synthetic id.
function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 900,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 1,
    conditions: [],
    actions: [],
    ...fields,
  };
}

const NAMED = 41;

describe("scopeGroup", () => {
  it("gives 1 for any insurer and All", () => {
    expect(scopeGroup(rule(1))).toBe(1);
  });

  it("gives 2 for any insurer and a named record type", () => {
    expect(scopeGroup(rule(1, { caseRecordType: "Renewal" }))).toBe(2);
  });

  it("gives 3 for a named insurer and All", () => {
    expect(scopeGroup(rule(1, { insurerId: NAMED }))).toBe(3);
  });

  it("gives 4 for a named insurer and a named record type", () => {
    expect(scopeGroup(rule(1, { insurerId: NAMED, caseRecordType: "First Premium" }))).toBe(4);
  });

  it("reads All with its exact case only (reading EXACT_CASE_SELECTORS)", () => {
    expect(scopeGroup(rule(1, { caseRecordType: "all" }))).toBe(2);
  });

  it("reads a null record type as a named record type, not as All", () => {
    expect(scopeGroup(rule(1, { caseRecordType: null }))).toBe(2);
    expect(scopeGroup(rule(1, { insurerId: NAMED, caseRecordType: null }))).toBe(4);
  });
});

describe("rulesInRunOrder", () => {
  it("gives the four scope groups in order, before priority", () => {
    const rules = [
      rule(101, { insurerId: NAMED, caseRecordType: "Adjustment", priority: 1 }),
      rule(102, { insurerId: NAMED, priority: 2 }),
      rule(103, { caseRecordType: "Adjustment", priority: 3 }),
      rule(104, { priority: 4 }),
    ];
    const ordered = rulesInRunOrder(rules, "Quotation");
    expect(ordered.map((entry) => entry.rule.ruleId)).toEqual([104, 103, 102, 101]);
    expect(ordered.map((entry) => entry.group)).toEqual([1, 2, 3, 4]);
    expect(ordered.map((entry) => entry.position)).toEqual([1, 2, 3, 4]);
  });

  it("orders a group by priority from low to high, then by rule id", () => {
    const rules = [rule(203, { priority: 5 }), rule(202, { priority: 5 }), rule(201, { priority: 9 }), rule(204, { priority: 1 })];
    expect(rulesInRunOrder(rules, "Quotation").map((entry) => entry.rule.ruleId)).toEqual([204, 202, 203, 201]);
  });

  it("gives only the rules of the status", () => {
    const rules = [
      rule(301),
      rule(302, { caseRecordStatus: "On Cover" }),
      rule(303, { caseRecordStatus: null }),
      rule(304, { caseRecordStatus: "quotation" }),
    ];
    expect(rulesInRunOrder(rules, "Quotation").map((entry) => entry.rule.ruleId)).toEqual([301]);
    expect(rulesInRunOrder(rules, "On Cover").map((entry) => entry.rule.ruleId)).toEqual([302]);
  });

  it("marks both rules of a tie in one group", () => {
    const rules = [rule(402, { priority: 7 }), rule(401, { priority: 7 }), rule(403, { priority: 8 })];
    const ordered = rulesInRunOrder(rules, "Quotation");
    expect(ordered.map((entry) => [entry.rule.ruleId, entry.tieWith])).toEqual([
      [401, [402]],
      [402, [401]],
      [403, []],
    ]);
  });

  it("marks each rule of a tie of three with the two other rule ids", () => {
    const rules = [rule(503, { priority: 2 }), rule(501, { priority: 2 }), rule(502, { priority: 2 })];
    expect(rulesInRunOrder(rules, "Quotation").map((entry) => entry.tieWith)).toEqual([
      [502, 503],
      [501, 503],
      [501, 502],
    ]);
  });

  it("does not mark rules with the same priority in two groups as a tie", () => {
    const rules = [rule(601, { priority: 3 }), rule(602, { insurerId: NAMED, priority: 3 })];
    const ordered = rulesInRunOrder(rules, "Quotation");
    expect(ordered.map((entry) => entry.tieWith)).toEqual([[], []]);
  });

  it("gives no tie mark when a switched-off rule shares its priority with a switched-on rule", () => {
    const rules = [rule(801, { priority: 4 }), rule(802, { priority: 4, enabled: false })];
    const ordered = rulesInRunOrder(rules, "Quotation", { runs: (entry) => entry.enabled });
    expect(ordered.map((entry) => [entry.rule.ruleId, entry.tieWith])).toEqual([
      [801, []],
      [802, []],
    ]);
  });

  it("keeps a rule that does not run at its sort place, with no position, and the positions skip it", () => {
    const rules = [rule(901, { priority: 1 }), rule(902, { priority: 2, enabled: false }), rule(903, { priority: 3 })];
    const ordered = rulesInRunOrder(rules, "Quotation", { runs: (entry) => entry.enabled });
    expect(ordered.map((entry) => [entry.rule.ruleId, entry.position])).toEqual([
      [901, 1],
      [902, null],
      [903, 2],
    ]);
  });

  it("marks a tie of switched-off rules when no runs option is given", () => {
    const rules = [rule(951, { priority: 4, enabled: false }), rule(952, { priority: 4 })];
    expect(rulesInRunOrder(rules, "Quotation").map((entry) => entry.tieWith)).toEqual([[952], [951]]);
  });

  it("does not change the list it gets", () => {
    const rules = [rule(702, { priority: 2 }), rule(701, { priority: 1 })];
    rulesInRunOrder(rules, "Quotation");
    expect(rules.map((entry) => entry.ruleId)).toEqual([702, 701]);
  });
});

describe("scopesOverlap", () => {
  it("reads any insurer as an overlap with every insurer, and All as an overlap with every record type", () => {
    expect(scopesOverlap(rule(1), rule(2, { insurerId: NAMED, caseRecordType: "Renewal" }))).toBe(true);
    expect(scopesOverlap(rule(1, { insurerId: NAMED, caseRecordType: "Renewal" }), rule(2, { insurerId: NAMED }))).toBe(true);
    expect(scopesOverlap(rule(1, { caseRecordType: "Renewal" }), rule(2, { caseRecordType: "Renewal" }))).toBe(true);
  });

  it("gives false for two named insurers, or for two named record types", () => {
    expect(scopesOverlap(rule(1, { insurerId: NAMED }), rule(2, { insurerId: 42 }))).toBe(false);
    expect(scopesOverlap(rule(1, { caseRecordType: "First Premium" }), rule(2, { caseRecordType: "Renewal" }))).toBe(false);
  });
});
