import { describe, expect, it } from "vitest";
import { DECLARATIONS, kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import { checkResult, readRuleResult, RULE_FAULT, type RuleResult, type RuleResultCondition } from "./result";

// The result of the model for one unit, and the faults that code refuses (slice 18 Task 5). All values are synthetic.

const set = kennelRuleSet();
const check = (result: RuleResult) => checkResult(result, { set, endorsements: ["K-01", "k-02"] });
const faults = (result: RuleResult) => {
  const checked = check(result);
  return checked.ok ? [] : checked.faults.map(({ text }) => text);
};
const faultsOf = (...conditions: RuleResultCondition[]) => faults(ruleResult([conditions]));
// Each rule as its conditions in short: "Kennels.Built Less_Than 1900".
const rulesOf = (result: RuleResult) => {
  const checked = check(result);
  if (!checked.ok) throw new Error(checked.faults.map(({ text }) => text).join(" "));
  return checked.result.rules.map((tests) => tests.map(({ question, column, operator, testValue }) => `${question}${column === null ? "" : `.${column}`} ${operator} ${testValue}`));
};

describe("a condition that code refuses", () => {
  it("refuses a question that the set does not have, or that no person answers in the quote", () => {
    expect(faultsOf(test("Cats", "is", "Yes"))).toEqual([RULE_FAULT.question("Cats")]);
    expect(faultsOf(test("Kennels_Cats", "is", "Yes"))).toEqual([RULE_FAULT.question("Kennels_Cats")]);
    expect(faultsOf(test("AfterYN", "is", "Yes"))).toEqual([RULE_FAULT.question("AfterYN")]);
  });

  it("refuses an answer that the question does not have, and names its answers", () => {
    expect(faultsOf(test("Region", "is", "North", "West"))).toEqual([RULE_FAULT.option("West", "Region", ["North", "South", "East"])]);
    expect(faultsOf(test("TruthYN", "is-not", "Maybe"))).toEqual([RULE_FAULT.option("Maybe", "TruthYN", ["Yes", "No"])]);
    expect(faultsOf(test("FireCover", "is", "Gold"))).toEqual([RULE_FAULT.tick("FireCover")]);
  });

  it("refuses a number test on a question that holds no number", () => {
    expect(faultsOf(test("Notes", "more-than", "5"))).toEqual([RULE_FAULT.notNumber("Notes", [])]);
    expect(faultsOf(test("Region", "less-than", "5"))).toEqual([RULE_FAULT.notNumber("Region", ["North", "South", "East"])]);
    expect(faultsOf({ ...test("Kennels_Name", "more-than", "5"), measure: "total" })).toEqual([RULE_FAULT.total("Kennels_Name")]);
  });

  it("refuses a test of a text or of a date", () => {
    expect(faultsOf(test("Notes", "is", "Loud"))).toEqual([RULE_FAULT.type("Notes", "TextArea")]);
    expect(faultsOf(test("Start", "is", "2026-01-01"))).toEqual([RULE_FAULT.type("Start", "DatePicker")]);
    expect(faultsOf(test("Kennels", "is", "Yes"))).toEqual([RULE_FAULT.type("Kennels", "MultiPage")]);
  });

  it("refuses an empty value, and a value that is not one plain number", () => {
    expect(faultsOf(test("Region", "is"))).toEqual([RULE_FAULT.noAnswer("Region")]);
    expect(faultsOf(test("Region", "is", "North", " "))).toEqual([RULE_FAULT.noAnswer("Region")]);
    expect(faultsOf(test("Dogs", "more-than", ""))).toEqual([RULE_FAULT.noAnswer("Dogs")]);
    expect(faultsOf(test("Dogs", "more-than", "ten"))).toEqual([RULE_FAULT.number("Dogs")]);
    expect(faultsOf(test("Dogs", "more-than", "5", "10"))).toEqual([RULE_FAULT.number("Dogs")]);
  });

  it("refuses a count of a question with no rows", () => {
    expect(faultsOf({ ...test("Dogs", "more-than", "5"), measure: "row-count" })).toEqual([RULE_FAULT.rowCount("Dogs")]);
  });

  it("gives each fault one time", () => {
    expect(faults(ruleResult([[test("Cats", "is", "Yes")], [test("Cats", "is", "Yes"), test("Region", "is", "West")]]))).toEqual([RULE_FAULT.question("Cats"), RULE_FAULT.option("West", "Region", ["North", "South", "East"])]);
  });
});

describe("two conditions on the rows of a table", () => {
  it("refuses them for a table with no key column, also when code adds the second one", () => {
    expect(faultsOf(test("Loose_Roof", "is", "Thatch"), test("Loose_HeatedYN", "is", "Yes"))).toEqual([RULE_FAULT.noKey("Loose")]);
    expect(faultsOf(test("Loose_Built", "less-than", "1900"))).toEqual([RULE_FAULT.noKey("Loose")]);
    expect(rulesOf(ruleResult([[test("Loose_Roof", "is", "Thatch")]]))).toEqual([["Loose.Roof Equal_To Thatch"]]);
  });

  it("refuses conditions on the rows of two tables, or on rows and a total", () => {
    expect(faultsOf(test("Kennels_Roof", "is", "Thatch"), test("Claims_HeatedYN", "is", "Yes"))).toEqual([RULE_FAULT.twoTables]);
    expect(faultsOf(test("Kennels_Roof", "is", "Thatch"), { ...test("Kennels_Value", "more-than", "5"), measure: "total" })).toEqual([RULE_FAULT.twoTables]);
  });

  it("builds them for a table with a key column, and beside a question of the policy", () => {
    expect(rulesOf(ruleResult([[test("Kennels_Roof", "is", "Thatch"), test("Kennels_HeatedYN", "is", "Yes"), test("Region", "is", "North")]]))).toEqual([["Kennels.Roof Equal_To Thatch", "Kennels.HeatedYN Equal_To Yes", "Region Equal_To North"]]);
  });
});

describe("the rules of a result", () => {
  it("gives a test that an empty answer passes a second condition", () => {
    expect(rulesOf(ruleResult([[test("Kennels_Built", "less-than", "1900")]]))).toEqual([["Kennels.Built Less_Than 1900", "Kennels.Built Not_Equal_To "]]);
    expect(rulesOf(ruleResult([[test("Dogs", "at-most", "2")]]))).toEqual([["Dogs Less_Than_Or_Equal_To 2", "Dogs Not_Equal_To "]]);
    expect(rulesOf(ruleResult([[test("Region", "is-not", "North", "South")]]))).toEqual([["Region Not_Equal_To North", "Region Not_Equal_To South", "Region Not_Equal_To "]]);
  });

  it("gives no second condition to a count, a total, or a test that an empty answer fails", () => {
    expect(rulesOf(ruleResult([[{ ...test("Kennels", "less-than", "2"), measure: "row-count" }]]))).toEqual([["Kennels Less_Than 2"]]);
    expect(rulesOf(ruleResult([[{ ...test("Kennels_Value", "less-than", "500"), measure: "total" }]]))).toEqual([["Kennels.Value Less_Than 500"]]);
    expect(rulesOf(ruleResult([[test("Dogs", "more-than", "£5,000")], [test("Dogs", "at-least", "50%")]]))).toEqual([["Dogs Greater_Than 5000"], ["Dogs Greater_Than_Or_EqualTo 50"]]);
  });

  it("gives six rules for any of six declarations", () => {
    expect(rulesOf(ruleResult(DECLARATIONS.map((name) => [test(name, "is", "No")])))).toEqual(DECLARATIONS.map((name) => [`${name} Equal_To No`]));
  });

  it("gives one rule for each answer of one question", () => {
    expect(rulesOf(ruleResult([[test("Region", "is", "north", "South"), test("TruthYN", "is", "No")]]))).toEqual([["Region Equal_To North", "TruthYN Equal_To No"], ["Region Equal_To South", "TruthYN Equal_To No"]]);
  });

  it("does not need an answer to test that a box has no tick", () => {
    expect(rulesOf(ruleResult([[test("FireCover", "is", "ticked")], [test("FireCover", "is-not", "Yes")]]))).toEqual([["FireCover Equal_To checked"], ["FireCover Not_Equal_To checked"]]);
  });
});

describe("the other fields of a result", () => {
  it("refuses a rule with no condition, unless the model says what it cannot test", () => {
    expect(faults(ruleResult([]))).toEqual([RULE_FAULT.noCondition]);
    expect(faults(ruleResult([[]]))).toEqual([RULE_FAULT.noCondition]);
    expect(faults(ruleResult([[], [test("Region", "is", "North")]], { untested: "No question asks for the owner." }))).toEqual([RULE_FAULT.noCondition]);
    const open = check(ruleResult([], { untested: "No question asks for the owner." }));
    expect(open).toMatchObject({ ok: true, result: { rules: [], untested: "No question asks for the owner." } });
  });

  it("refuses a referral or a decline with no reason, and a level that is not from 1 to 10", () => {
    const anyOf = [[test("Region", "is", "North")]];
    expect(faults(ruleResult(anyOf, { reason: " " }))).toEqual([RULE_FAULT.reason]);
    expect(faults(ruleResult(anyOf, { kind: "decline", reason: null }))).toEqual([RULE_FAULT.reason]);
    expect(faults(ruleResult(anyOf, { authorityLevel: 11 }))).toEqual([RULE_FAULT.level]);
    expect(faults(ruleResult(anyOf, { authorityLevel: null }))).toEqual([]);
  });

  it("refuses an endorsement that does not exist, and takes the identifier of the specification", () => {
    const trigger = (endorsement: string | null) => ruleResult([[test("Region", "is", "North")]], { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement });
    expect(faults(trigger("K-09"))).toEqual([RULE_FAULT.endorsement("K-09")]);
    expect(faults(trigger(null))).toEqual([RULE_FAULT.noEndorsement]);
    expect(check(trigger("K-02"))).toMatchObject({ ok: true, result: { endorsement: "k-02" } });
  });

  it("keeps only the fields of the kind", () => {
    expect(check(ruleResult([[test("Cats", "is", "Yes")]], { kind: "none" }))).toEqual({ ok: true, result: { unitId: "unit-1", kind: "none", rules: [], reason: null, authorityLevel: null, endorsement: null, untested: null } });
    expect(check(ruleResult([[test("Region", "is", "North")]], { kind: "decline", endorsement: "K-01" }))).toMatchObject({ ok: true, result: { authorityLevel: null, endorsement: null } });
  });
});

describe("the form of a reply", () => {
  it("reads a result, and refuses a field that the shape does not have, such as an id", () => {
    const result = ruleResult([[test("Region", "is", "North")]]);
    expect(readRuleResult(structuredClone(result), "$")).toEqual({ ok: true, result });
    expect(readRuleResult({ ...result, insurerId: 5 }, "$[0]")).toEqual({ ok: false, issues: [{ path: "$[0]", message: "expected an object with only unitId, kind, anyOf, reason, authorityLevel, endorsement, untested" }] });
    expect(readRuleResult({ ...result, anyOf: [[{ ...test("Region", "is", "North"), conditionTypeId: 4 }]] }, "$")).toEqual({ ok: false, issues: [{ path: "$.anyOf[0][0]", message: "expected an object with only question, measure, test, answers" }] });
  });

  it("names each field with a wrong value", () => {
    const wrong = { ...ruleResult([[{ ...test("Region", "is", "North"), test: "near" as never, answers: "North" as never }]]), kind: "maybe", authorityLevel: "9" };
    const read = readRuleResult(wrong, "$");
    expect(read.ok ? [] : read.issues.map(({ path }) => path)).toEqual(["$.kind", "$.authorityLevel", "$.anyOf[0][0].test", "$.anyOf[0][0].answers"]);
    expect(readRuleResult(null, "$").ok).toBe(false);
  });
});
