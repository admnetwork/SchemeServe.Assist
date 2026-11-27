import { describe, expect, it } from "vitest";
import { isOnSaveQuestionsStatus, isReferralRuleStatus, isRuleOnlyStatus, RULE_ONLY_STATUSES, statusGroups } from "./status-groups";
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

describe("statusGroups", () => {
  it("gives each status with its four scope groups, in run order", () => {
    const result = statusGroups([
      rule(4, { insurerId: 41, caseRecordType: "Renewal" }),
      rule(3, { insurerId: 41 }),
      rule(2, { caseRecordType: "Renewal" }),
      rule(1),
    ]);
    expect(result.statuses).toHaveLength(1);
    const [quotation] = result.statuses;
    expect(quotation.status).toBe("Quotation");
    expect(quotation.groups.map((group) => group.group)).toEqual([1, 2, 3, 4]);
    expect(quotation.groups.map((group) => group.rules.map((item) => item.rule.ruleId))).toEqual([[1], [2], [3], [4]]);
    expect(quotation.groups.flatMap((group) => group.rules.map((item) => item.position))).toEqual([1, 2, 3, 4]);
  });

  it("keeps an empty scope group, so that the view shows all four", () => {
    const [quotation] = statusGroups([rule(1)]).statuses;
    expect(quotation.groups.map((group) => group.rules.length)).toEqual([1, 0, 0, 0]);
  });

  it("gives a switched-off rule no run position and no tie mark", () => {
    const [quotation] = statusGroups([
      rule(1, { priority: 20 }),
      rule(2, { priority: 20, enabled: false }),
      rule(3, { priority: 20 }),
    ]).statuses;
    const items = quotation.groups[0].rules;
    expect(items.map((item) => [item.rule.ruleId, item.position, item.tieWith])).toEqual([
      [1, 1, [3]],
      [2, null, []],
      [3, 2, [1]],
    ]);
  });

  it("counts the rules that are on and off at each status", () => {
    const [quotation] = statusGroups([rule(1), rule(2, { enabled: false }), rule(3, { insurerId: 41 })]).statuses;
    expect(quotation.on).toBe(2);
    expect(quotation.off).toBe(1);
  });

  it("orders the known statuses as the design does, then the other statuses by name", () => {
    const statuses = ["Draft", "Zeta", "Lapsed", "Cancelled", "NTU", "Alpha", "On Cover", "Pending", "Quotation"];
    const result = statusGroups(statuses.map((status, index) => rule(index + 1, { caseRecordStatus: status })));
    expect(result.statuses.map((group) => group.status)).toEqual([
      "Quotation",
      "Pending",
      "On Cover",
      "NTU",
      "Cancelled",
      "Lapsed",
      "Draft",
      "Alpha",
      "Zeta",
    ]);
  });

  it("keeps a rule with a null status out of every status group and gives it back to count", () => {
    const result = statusGroups([rule(1), rule(2, { caseRecordStatus: null })]);
    expect(result.statuses.map((group) => group.status)).toEqual(["Quotation"]);
    expect(result.noStatus.map((item) => item.ruleId)).toEqual([2]);
  });
  // Task 6 of slice 4. The admin status list of a rule also has Referral and On Save Questions. Core stores the status
  // of a rule as text (RA/BLL/RuleTranslationService.cs:36, :54), so a rule at either status comes back with that text.
  it("gives a rule at Referral and a rule at On Save Questions each its own status group, after the case statuses", () => {
    const result = statusGroups([
      rule(3, { caseRecordStatus: "Referral", insurerId: 41 }),
      rule(1, { caseRecordStatus: "On Save Questions" }),
      rule(2, { caseRecordStatus: "Referral" }),
      rule(4),
    ]);
    expect(result.statuses.map((group) => group.status)).toEqual(["Quotation", "On Save Questions", "Referral"]);
    const referral = result.statuses[2];
    expect(referral.groups.map((group) => group.rules.map((item) => item.rule.ruleId))).toEqual([[2], [], [3], []]);
    expect(referral.groups.flatMap((group) => group.rules.map((item) => item.position))).toEqual([1, 2]);
    expect(result.statuses[1].groups[0].rules.map((item) => item.rule.ruleId)).toEqual([1]);
    expect(result.noStatus).toEqual([]);
  });
});

describe("RULE_ONLY_STATUSES", () => {
  it("names the two statuses of the admin status list of a rule that are not case statuses", () => {
    expect(RULE_ONLY_STATUSES).toEqual(["Referral", "On Save Questions"]);
    expect(isRuleOnlyStatus("Referral")).toBe(true);
    expect(isRuleOnlyStatus("On Save Questions")).toBe(true);
    expect(isRuleOnlyStatus("Quotation")).toBe(false);
    expect(isRuleOnlyStatus("Referrals")).toBe(false);
  });

  // The rule test must not offer a rule-only status with another case or extra spaces.
  it("ignores case and spaces at the ends", () => {
    for (const text of ["referral", "Referral ", " REFERRAL", "on save questions", "On Save Questions  "]) {
      expect(isRuleOnlyStatus(text)).toBe(true);
    }
  });

  // The rule test offers On Save Questions and keeps Referral out. Nic stated this on 2026-11-27.
  it("tells On Save Questions from Referral, with any case and spaces at the ends", () => {
    for (const text of ["On Save Questions", "on save questions", " ON SAVE QUESTIONS "]) {
      expect(isOnSaveQuestionsStatus(text)).toBe(true);
      expect(isReferralRuleStatus(text)).toBe(false);
    }
    for (const text of ["Referral", "referral ", " REFERRAL"]) {
      expect(isReferralRuleStatus(text)).toBe(true);
      expect(isOnSaveQuestionsStatus(text)).toBe(false);
    }
    for (const text of ["Quotation", "Referred", "Referrals", "On Save"]) {
      expect(isOnSaveQuestionsStatus(text)).toBe(false);
      expect(isReferralRuleStatus(text)).toBe(false);
    }
  });

  it("keeps the view grouping exact, so referral and Referral are two status groups", () => {
    const result = statusGroups([rule(1, { caseRecordStatus: "Referral" }), rule(2, { caseRecordStatus: "referral" })]);
    expect(result.statuses.map((group) => group.status)).toEqual(["Referral", "referral"]);
  });
});
