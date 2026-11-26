import { describe, expect, it } from "vitest";
import { DEFAULT_RULES_VIEW_STATE, filterChoices, isFiltered, passesFilters, revealRule, type RulesViewState } from "./filter";
import type { Rule } from "./types";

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

function state(fields: Partial<RulesViewState>): RulesViewState {
  return { ...DEFAULT_RULES_VIEW_STATE, ...fields };
}

describe("RulesViewState", () => {
  it("starts grouped by status, with the switched-on rules, no filter, no search, and no raw form", () => {
    expect(DEFAULT_RULES_VIEW_STATE).toEqual({
      text: "",
      groupBy: "status",
      show: "on",
      insurer: null,
      recordType: null,
      status: null,
      showRaw: false,
    });
  });

  it("is one plain object that JSON keeps without change", () => {
    const set = state({ text: "SynthBuildingSI", groupBy: "insurer", show: "both", insurer: 41, recordType: "Renewal", status: "Pending", showRaw: true });
    expect(JSON.parse(JSON.stringify(set))).toEqual(set);
  });
});

describe("isFiltered", () => {
  it("is false for the default state, a blank search, a grouping, Both, and the raw form", () => {
    expect(isFiltered(DEFAULT_RULES_VIEW_STATE)).toBe(false);
    expect(isFiltered(state({ text: "   " }))).toBe(false);
    expect(isFiltered(state({ groupBy: "recordType" }))).toBe(false);
    expect(isFiltered(state({ show: "both" }))).toBe(false);
    expect(isFiltered(state({ showRaw: true }))).toBe(false);
  });

  it("is true for a search, each selector filter, and Off only", () => {
    expect(isFiltered(state({ text: "x" }))).toBe(true);
    expect(isFiltered(state({ insurer: 0 }))).toBe(true);
    expect(isFiltered(state({ recordType: "All" }))).toBe(true);
    expect(isFiltered(state({ status: "Quotation" }))).toBe(true);
    expect(isFiltered(state({ show: "off" }))).toBe(true);
  });
});

describe("passesFilters", () => {
  const anyInsurer = rule(1);
  const named = rule(2, { insurerId: 41, caseRecordType: "Renewal", caseRecordStatus: "Pending" });
  const off = rule(3, { enabled: false });

  it("passes every rule that is on for the default state, and no rule that is off", () => {
    expect([anyInsurer, named, off].filter((item) => passesFilters(item, DEFAULT_RULES_VIEW_STATE))).toEqual([anyInsurer, named]);
  });

  it("filters on, off, or both", () => {
    expect([anyInsurer, off].filter((item) => passesFilters(item, state({ show: "off" })))).toEqual([off]);
    expect([anyInsurer, off].filter((item) => passesFilters(item, state({ show: "both" })))).toEqual([anyInsurer, off]);
  });

  it("filters by insurer scope, where 0 is any insurer", () => {
    expect([anyInsurer, named].filter((item) => passesFilters(item, state({ insurer: 0 })))).toEqual([anyInsurer]);
    expect([anyInsurer, named].filter((item) => passesFilters(item, state({ insurer: 41 })))).toEqual([named]);
  });

  it("filters by record type and by status with the exact case", () => {
    expect([anyInsurer, named].filter((item) => passesFilters(item, state({ recordType: "Renewal" })))).toEqual([named]);
    expect([anyInsurer, named].filter((item) => passesFilters(item, state({ recordType: "renewal" })))).toEqual([]);
    expect([anyInsurer, named].filter((item) => passesFilters(item, state({ status: "Pending" })))).toEqual([named]);
  });

  it("keeps a rule with a null record type or status out of a filter on that selector", () => {
    const blank = rule(4, { caseRecordType: null, caseRecordStatus: null });
    expect(passesFilters(blank, DEFAULT_RULES_VIEW_STATE)).toBe(true);
    expect(passesFilters(blank, state({ recordType: "All" }))).toBe(false);
    expect(passesFilters(blank, state({ status: "Quotation" }))).toBe(false);
  });
});

describe("filterChoices", () => {
  it("lists the insurer scopes, the record types, and the statuses in use, with no null", () => {
    const rules = [
      rule(1, { insurerId: 42, caseRecordType: "Renewal", caseRecordStatus: "Pending" }),
      rule(2, { insurerId: 41, caseRecordType: "First Premium" }),
      rule(3, { caseRecordType: null, caseRecordStatus: null }),
      rule(4, { caseRecordStatus: "Synthetic Status" }),
      rule(5),
    ];
    expect(filterChoices(rules)).toEqual({
      insurers: [0, 41, 42],
      recordTypes: ["All", "First Premium", "Renewal"],
      statuses: ["Quotation", "Pending", "Synthetic Status"],
    });
  });

  it("offers Referral and On Save Questions in the status filter when a rule uses them", () => {
    const rules = [rule(1, { caseRecordStatus: "Referral" }), rule(2, { caseRecordStatus: "On Save Questions" }), rule(3)];
    expect(filterChoices(rules).statuses).toEqual(["Quotation", "On Save Questions", "Referral"]);
  });
});

describe("revealRule", () => {
  const target = rule(9, { insurerId: 41, caseRecordType: "Renewal", caseRecordStatus: "Pending", enabled: false });

  it("changes nothing when the state already shows the rule", () => {
    const shown = state({ text: "x", groupBy: "insurer", show: "both", insurer: 41, recordType: "Renewal", status: "Pending", showRaw: true });
    expect(revealRule(shown, target, true)).toEqual(shown);
  });

  it("clears the search, each selector filter that hides the rule, and sets Both, but keeps the grouping and the raw form", () => {
    const hidden = state({ text: "x", groupBy: "recordType", show: "on", insurer: 0, recordType: "All", status: "Quotation", showRaw: true });
    expect(revealRule(hidden, target, false)).toEqual({ ...hidden, text: "", show: "both", insurer: null, recordType: null, status: null });
  });

  it("sets Both when Off only hides a switched-on rule", () => {
    expect(revealRule(state({ show: "off" }), rule(10), true).show).toBe("both");
  });

  it("groups by insurer for a rule with no status, because grouped by status that rule is in no group", () => {
    const noStatus = rule(11, { caseRecordStatus: null });
    expect(revealRule(state({ groupBy: "status" }), noStatus, true).groupBy).toBe("insurer");
    expect(revealRule(state({ groupBy: "recordType" }), noStatus, true).groupBy).toBe("recordType");
    expect(revealRule(state({ groupBy: "status" }), rule(12), true).groupBy).toBe("status");
  });
});
