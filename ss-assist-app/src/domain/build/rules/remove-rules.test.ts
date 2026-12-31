import { describe, expect, it } from "vitest";
import { kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import { includeWithoutRemove } from "../../checks/rules/include-without-remove";
import type { Rule } from "../../rules/types";
import { bundleRules, type RuleSource } from "./record";
import { checkResult, type RuleResultCondition } from "./result";

// The rules that remove the endorsements before the triggers add them again (slice 18 Task 11). All values are synthetic.

const set = kennelRuleSet();

function trigger(endorsement: string, condition: RuleResultCondition, fields: Partial<RuleSource> = {}): RuleSource {
  const checked = checkResult(ruleResult([[condition]], { kind: "endorsement-trigger", endorsement }), { set, endorsements: ["K-01", "K-02", "K-03"] });
  if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
  return { result: checked.result, reference: null, ...fields };
}
const refer = (): RuleSource => {
  const checked = checkResult(ruleResult([[test("Region", "is", "North")]]), { set, endorsements: [] });
  if (!checked.ok) throw new Error("fault");
  return { result: checked.result, reference: null };
};
const POLICY = test("AlarmYN", "is", "No");
const ROW = test("Kennels_Roof", "is", "Thatch");

const rulesOf = (sources: readonly RuleSource[], from = set) => bundleRules(sources, { set: from, authorityLevel: 5 }).map(({ rule }) => rule);
const actions = ({ actions: all }: Rule) => all.map(({ actionTypeName, parameters }) => `${actionTypeName} ${parameters[0]!.value}`);
const conditions = ({ conditions: all }: Rule) => all.map(({ conditionTypeName, operator, testValue, parameters }) => [conditionTypeName, operator.known ? operator.name : "", testValue, ...parameters.map(({ value }) => value)]);

describe("the rules that remove endorsements", () => {
  it("removes each endorsement that a trigger adds, one time, in its own rule, before each rule that adds one", () => {
    const rules = rulesOf([refer(), trigger("K-01", POLICY), trigger("K-02", test("VetYN", "is", "No"), { insurerId: 7 }), trigger("K-01", test("FenceYN", "is", "No"))]);
    expect(rules.map(actions)).toEqual([["Remove Endorsement K-01"], ["Remove Endorsement K-02"], ["Refer 9"], ["Include Endorsement K-01"], ["Include Endorsement K-02"], ["Include Endorsement K-01"]]);
    expect(rules[0]).toMatchObject({ priority: 1, insurerId: 0, enabled: true, caseRecordType: "All", caseRecordStatus: "Quotation" });
    expect(rules.slice(0, 2).map(conditions)).toEqual([[["Always Run", "Equal_To", "true"]], [["Always Run", "Equal_To", "true"]]]);
    expect(rules.map(({ priority }) => priority)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(rules.map(({ ruleId }) => ruleId)).size).toBe(6);
  });

  it("also removes the endorsement of each property, with a condition that is true for each row", () => {
    const rules = rulesOf([trigger("K-01", POLICY), trigger("K-02", ROW), trigger("K-03", { ...test("Kennels_Value", "more-than", "5"), measure: "total" })]);
    expect(rules.slice(0, 5).map(actions)).toEqual([["Remove Endorsement K-01"], ["Remove Endorsement K-02"], ["Remove Endorsement K-03"], ["Remove Endorsement K-02"], ["Remove Endorsement K-03"]]);
    // The key column has an answer on each row, and each value is at least the empty text.
    for (const rule of rules.slice(3, 5)) expect(conditions(rule)).toEqual([["Get Multipage Child (by name)", "Greater_Than_Or_EqualTo", "", "Kennels", "Name"]]);
    expect(rules[3]).toMatchObject({ priority: 4, insurerId: 0, caseRecordType: "All" });
  });

  it("has no rule for the rows when SchemeServe adds the endorsement to the case", () => {
    const noKey = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, columns: one.columns.map((column) => ({ ...column, key: false })) })) })) };
    const count: RuleResultCondition = { ...test("Kennels", "more-than", "3"), measure: "row-count" };
    expect(rulesOf([trigger("K-01", test("Claims_Roof", "is", "Thatch"))])).toHaveLength(2);
    expect(rulesOf([trigger("K-01", count)])).toHaveLength(2);
    expect(rulesOf([trigger("K-01", ROW)], noKey)).toHaveLength(2);
  });

  // SchemeServe reads a comma or a slash as the end of an identifier, so such a rule would remove or add another endorsement.
  it.each(["K-01,K-02", "K-01/K-02"])("makes no rule for the identifier %s", (identifier) => {
    const one = trigger("K-01", POLICY);
    expect(() => rulesOf([{ ...one, result: { ...one.result, endorsement: identifier } }])).toThrow(/comma or a slash/);
  });

  it("makes no rule that removes when no trigger adds an endorsement", () => {
    expect(rulesOf([refer()]).map(actions)).toEqual([["Refer 9"]]);
    expect(rulesOf([])).toEqual([]);
  });

  it("passes the check for an include with no earlier remove", () => {
    const rules = rulesOf([trigger("K-01", POLICY), trigger("K-02", ROW, { insurerId: 7 })]);
    expect(includeWithoutRemove.run({ rules })).toEqual({ state: "passed", findings: [] });
    expect(includeWithoutRemove.run({ rules: rules.slice(2) }).state).toBe("failed");
  });
});
