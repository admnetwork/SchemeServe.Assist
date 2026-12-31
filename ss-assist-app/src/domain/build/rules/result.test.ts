import { describe, expect, it } from "vitest";
import { hide, rule, show } from "../../../../test/property-owners-set";
import { DECLARATIONS, kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import type { QuestionSet } from "../../question-set/types";
import { checkResult, MAX_REASON_CHARS, readRuleResult, RULE_FAULT, type RuleResult, type RuleResultCondition, type UntestedKind } from "./result";

// The result of the model for one unit, and the faults that code refuses (slice 18 Task 5). All values are synthetic.

const set = kennelRuleSet();
const check = (result: RuleResult, of: QuestionSet = set) => checkResult(result, { set: of, endorsements: ["K-01", "k-02"] });
const faults = (result: RuleResult, of?: QuestionSet) => {
  const checked = check(result, of);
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
    expect(faultsOf(test("Dogs", "more-than", ""))).toEqual([RULE_FAULT.number("Dogs", "more-than")]);
    expect(faultsOf(test("Dogs", "more-than", "ten"))).toEqual([RULE_FAULT.number("Dogs", "more-than")]);
    expect(faultsOf(test("Dogs", "more-than", "5", "10"))).toEqual([RULE_FAULT.number("Dogs", "more-than", 2)]);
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

  it("permits a table with no key column for a warning, because a trigger reads the row of its own question", () => {
    expect(faults(ruleResult([[test("Loose_Roof", "is", "Thatch"), test("Loose_HeatedYN", "is", "Yes")], [test("Loose_Built", "less-than", "1900")]], { kind: "warning" }))).toEqual([]);
  });

  it("refuses the rows of two tables for a warning, because a trigger cannot test a row of another table", () => {
    expect(faults(ruleResult([[test("Kennels_Roof", "is", "Thatch"), test("Claims_HeatedYN", "is", "Yes")]], { kind: "warning" }))).toEqual([RULE_FAULT.twoTables]);
  });

  it("builds them for a table with a key column, and beside a question of the policy", () => {
    expect(rulesOf(ruleResult([[test("Kennels_Roof", "is", "Thatch"), test("Kennels_HeatedYN", "is", "Yes"), test("Region", "is", "North")]]))).toEqual([["Kennels.Roof Equal_To Thatch", "Kennels.HeatedYN Equal_To Yes", "Region Equal_To North"]]);
  });
});

describe("a test that a box has no tick", () => {
  const shownBy = (name: string) => rule(name, "EQUAL", "String", "Yes");
  const triggered = (page: number, target: string, by: string): QuestionSet => ({ ...set, questionPages: set.questionPages.map((item, index) => (index === page ? { ...item, questionTriggers: [show(target, shownBy(by))] } : item)) });
  const untickedCover = test("FireCover", "is-not", "ticked");
  const uninspected = test("Kennels_Inspected", "is-not", "ticked");

  it("is refused when a trigger can hide the box, unless the entry tests the question that controls it", () => {
    const own = triggered(0, "FireCover", "TruthYN");
    expect(faults(ruleResult([[untickedCover]]), own)).toEqual([RULE_FAULT.hiddenTick("FireCover", ["TruthYN"])]);
    expect(faults(ruleResult([[untickedCover], [test("TruthYN", "is", "Yes")]]), own)).toEqual([RULE_FAULT.hiddenTick("FireCover", ["TruthYN"])]);
    expect(faults(ruleResult([[untickedCover, test("truthyn", "is", "Yes")]]), own)).toEqual([]);
    expect(faults(ruleResult([[test("FireCover", "is", "ticked")]]), own)).toEqual([]);
    expect(faults(ruleResult([[untickedCover]]))).toEqual([]);
  });

  it("needs both questions of a trigger with two conditions, but only one of two triggers", () => {
    const withTriggers = (...questionTriggers: QuestionSet["questionPages"][number]["questionTriggers"]): QuestionSet => ({ ...set, questionPages: set.questionPages.map((item, index) => (index === 0 ? { ...item, questionTriggers } : item)) });
    const [truth, vet] = [test("TruthYN", "is", "Yes"), test("VetYN", "is", "Yes")];
    const both = withTriggers(show("FireCover", shownBy("TruthYN"), shownBy("VetYN")));
    const fault = [RULE_FAULT.hiddenTick("FireCover", ["TruthYN and VetYN"])];
    for (const more of [[], [truth], [vet]]) expect(faults(ruleResult([[untickedCover, ...more]]), both)).toEqual(fault);
    expect(faults(ruleResult([[untickedCover, truth, vet]]), both)).toEqual([]);

    const either = withTriggers(show("FireCover", shownBy("TruthYN")), show("FireCover", shownBy("VetYN")));
    expect(faults(ruleResult([[untickedCover]]), either)).toEqual([RULE_FAULT.hiddenTick("FireCover", ["TruthYN", "VetYN"])]);
    expect(faults(ruleResult([[untickedCover, vet]]), either)).toEqual([]);
    const mixed = withTriggers(show("FireCover", shownBy("TruthYN"), shownBy("VetYN")), show("FireCover", shownBy("FenceYN")));
    expect(faults(ruleResult([[untickedCover, truth]]), mixed)).toEqual([RULE_FAULT.hiddenTick("FireCover", ["TruthYN and VetYN", "FenceYN"])]);
    expect(faults(ruleResult([[untickedCover, test("FenceYN", "is", "Yes")]]), mixed)).toEqual([]);
  });

  it("needs one question of each Hide trigger, and also those of a Show trigger", () => {
    const hiddenBy = (name: string) => rule(name, "EQUAL", "String", "No");
    const withTriggers = (...questionTriggers: QuestionSet["questionPages"][number]["questionTriggers"]): QuestionSet => ({ ...set, questionPages: set.questionPages.map((item, index) => (index === 0 ? { ...item, questionTriggers } : item)) });
    const [truth, vet, fence] = ["TruthYN", "VetYN", "FenceYN"].map((name) => test(name, "is", "Yes"));
    const fault = (...names: string[]) => RULE_FAULT.hiddenTick("FireCover", names);

    const twoHide = withTriggers(hide("FireCover", hiddenBy("TruthYN")), hide("FireCover", hiddenBy("VetYN")));
    expect(faults(ruleResult([[untickedCover, truth!]]), twoHide)).toEqual([fault("VetYN")]);
    expect(faults(ruleResult([[untickedCover]]), twoHide)).toEqual([fault("TruthYN"), fault("VetYN")]);
    expect(faults(ruleResult([[untickedCover, truth!, vet!]]), twoHide)).toEqual([]);

    // One false condition of a Hide trigger is sufficient to show the box.
    const oneHide = withTriggers(hide("FireCover", hiddenBy("TruthYN"), hiddenBy("VetYN")));
    expect(faults(ruleResult([[untickedCover]]), oneHide)).toEqual([fault("TruthYN", "VetYN")]);
    expect(faults(ruleResult([[untickedCover, vet!]]), oneHide)).toEqual([]);

    const showAndHide = withTriggers(show("FireCover", shownBy("TruthYN")), hide("FireCover", hiddenBy("FenceYN")));
    expect(faults(ruleResult([[untickedCover, truth!]]), showAndHide)).toEqual([fault("FenceYN")]);
    expect(faults(ruleResult([[untickedCover, fence!]]), showAndHide)).toEqual([fault("TruthYN")]);
    expect(faults(ruleResult([[untickedCover, truth!, fence!]]), showAndHide)).toEqual([]);
  });

  it("follows the order of the triggers, as SchemeServe does", () => {
    const hiddenBy = (name: string) => rule(name, "EQUAL", "String", "No");
    const withTriggers = (...questionTriggers: QuestionSet["questionPages"][number]["questionTriggers"]): QuestionSet => ({ ...set, questionPages: set.questionPages.map((item, index) => (index === 0 ? { ...item, questionTriggers } : item)) });
    const [truth, vet, fence] = ["TruthYN", "VetYN", "FenceYN"].map((name) => test(name, "is", "Yes"));
    const fault = (...names: string[]) => RULE_FAULT.hiddenTick("FireCover", names);
    // A later Show trigger that is true shows the box again.
    const hideFirst = withTriggers(hide("FireCover", hiddenBy("TruthYN")), show("FireCover", shownBy("VetYN"), shownBy("FenceYN")));
    expect(faults(ruleResult([[untickedCover, vet!, fence!]]), hideFirst)).toEqual([]);
    expect(faults(ruleResult([[untickedCover, vet!]]), hideFirst)).toEqual([fault("TruthYN")]);
    // With the Hide trigger first, the box shows when that trigger is false.
    expect(faults(ruleResult([[untickedCover, truth!]]), hideFirst)).toEqual([]);
    // A Hide trigger after it still hides the box.
    const between = withTriggers(hide("FireCover", hiddenBy("TruthYN")), show("FireCover", shownBy("VetYN")), hide("FireCover", hiddenBy("FenceYN")));
    expect(faults(ruleResult([[untickedCover, vet!]]), between)).toEqual([fault("FenceYN")]);
    expect(faults(ruleResult([[untickedCover, vet!, fence!]]), between)).toEqual([]);
  });

  it("needs each trigger of a page, because one false trigger hides the page", () => {
    const pageTrigger = (name: string) => ({ action: "Show" as const, pageName: set.questionPages[0]!.questionPageId, rules: [shownBy(name)] });
    const paged: QuestionSet = { ...set, pageTriggers: [pageTrigger("TruthYN"), pageTrigger("VetYN")] };
    const [truth, vet] = ["TruthYN", "VetYN"].map((name) => test(name, "is", "Yes"));
    expect(faults(ruleResult([[untickedCover, vet!]]), paged)).toEqual([RULE_FAULT.hiddenTick("FireCover", ["TruthYN"])]);
    expect(faults(ruleResult([[untickedCover, truth!, vet!]]), paged)).toEqual([]);
  });

  it("is refused also when a trigger can hide the column, its table, or its page", () => {
    const fault = [RULE_FAULT.hiddenTick("Kennels_Inspected", ["TruthYN"])];
    expect(faults(ruleResult([[uninspected]]), triggered(1, "Kennels", "TruthYN"))).toEqual(fault);
    expect(faults(ruleResult([[uninspected]]), { ...set, pageTriggers: [{ action: "Show", pageName: "Page2", rules: [shownBy("TruthYN")] }] })).toEqual(fault);
    const column = triggered(1, "Kennels_Inspected", "Kennels_HeatedYN");
    expect(faults(ruleResult([[uninspected]]), column)).toEqual([RULE_FAULT.hiddenTick("Kennels_Inspected", ["Kennels_HeatedYN"])]);
    expect(faults(ruleResult([[uninspected, test("Kennels_HeatedYN", "is", "Yes")]]), column)).toEqual([]);
  });

  it("is not refused for a warning, because a hidden question shows no other question", () => {
    expect(faults(ruleResult([[untickedCover]], { kind: "warning" }), triggered(0, "FireCover", "TruthYN"))).toEqual([]);
  });
});

describe("a rule that always applies or never applies", () => {
  it("refuses two entries that differ only in the answers of an is-not", () => {
    const other = test("TruthYN", "is", "No");
    expect(faults(ruleResult([[test("Region", "is-not", "North")], [test("Region", "is-not", "South")]]))).toEqual([RULE_FAULT.always("Region")]);
    expect(faults(ruleResult([[test("Kennels_Roof", "is-not", "Tile"), other], [other, test("Kennels_Roof", "is-not", "Thatch")]]))).toEqual([RULE_FAULT.always("Kennels_Roof")]);
    expect(faults(ruleResult([[test("Region", "is-not", "North", "South")]]))).toEqual([]);
    expect(faults(ruleResult([[test("Region", "is-not", "North"), other], [test("Region", "is-not", "South")]]))).toEqual([]);
  });

  it("refuses two answers of one question in one entry", () => {
    expect(faultsOf(test("Region", "is", "North"), test("Region", "is", "South"))).toEqual([RULE_FAULT.never("Region")]);
    expect(faultsOf(test("Kennels_Roof", "is", "Tile"), test("Kennels_Roof", "is", "Thatch"))).toEqual([RULE_FAULT.never("Kennels_Roof")]);
    expect(faultsOf(test("Loose_Roof", "is", "Tile"), test("Loose_Roof", "is", "Thatch"))).toEqual([RULE_FAULT.noKey("Loose")]);
  });

  it("keeps the answers that two conditions have in common", () => {
    expect(rulesOf(ruleResult([[test("Region", "is", "North", "South"), test("Region", "is", "South", "East")]]))).toEqual([["Region Equal_To South"]]);
  });
});

describe("the rules of a result", () => {
  it("gives one rule for the same number or the same entry", () => {
    expect(rulesOf(ruleResult([[test("Dogs", "is", "5", "5.0", "05")]]))).toEqual([["Dogs Equal_To 5"]]);
    const [north, truth] = [test("Region", "is", "North"), test("TruthYN", "is", "No")];
    const south = [test("Region", "is", "South")];
    expect(rulesOf(ruleResult([[north, truth], south, [truth, north]]))).toEqual([["Region Equal_To North", "TruthYN Equal_To No"], ["Region Equal_To South"]]);
  });

  it("reads GBP as pounds, and refuses the unit of another type", () => {
    expect(rulesOf(ruleResult([[test("Fee", "more-than", "GBP 25,000")], [test("Fee", "more-than", "£100.50")], [test("Load", "more-than", "50%")]]))).toEqual([["Fee Greater_Than 25000"], ["Fee Greater_Than 100.5"], ["Load Greater_Than 50"]]);
    expect(faultsOf(test("Fee", "more-than", "50%"))).toEqual([RULE_FAULT.unit("Fee", "Money")]);
    expect(faultsOf(test("Load", "more-than", "£50"))).toEqual([RULE_FAULT.unit("Load", "Percentage")]);
    expect(faultsOf(test("Load", "more-than", "GBP 50"))).toEqual([RULE_FAULT.unit("Load", "Percentage")]);
  });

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

  it("refuses a reason that is too long, and does not cut it", () => {
    const anyOf = [[test("Region", "is", "North")]];
    expect(faults(ruleResult(anyOf, { reason: "a".repeat(MAX_REASON_CHARS) }))).toEqual([]);
    for (const kind of ["refer", "decline"] as const) expect(faults(ruleResult(anyOf, { kind, reason: "a".repeat(MAX_REASON_CHARS + 1) }))).toEqual([RULE_FAULT.longReason(MAX_REASON_CHARS + 1)]);
    expect(faults(ruleResult(anyOf, { kind: "warning", reason: "a".repeat(MAX_REASON_CHARS + 1) }))).toEqual([]);
  });

  it("refuses an endorsement that does not exist, and takes the identifier of the specification", () => {
    const trigger = (endorsement: string | null) => ruleResult([[test("Region", "is", "North")]], { kind: "endorsement-trigger", reason: null, authorityLevel: null, endorsement });
    expect(faults(trigger("K-09"))).toEqual([RULE_FAULT.endorsement("K-09")]);
    // The text names none, so the person chooses it.
    expect(faults(trigger(null))).toEqual([]);
    expect(check(trigger("K-02"))).toMatchObject({ ok: true, result: { endorsement: "k-02" } });
  });

  it("gives the kinds of an untested text one time each, in one order", () => {
    const kinds = (...untestedKinds: UntestedKind[]) => check(ruleResult([[test("Region", "is", "North")]], { untested: "A text", untestedKinds }));
    expect(kinds("remark", "exception", "remark", "missing-fact")).toMatchObject({ ok: true, result: { untestedKinds: ["exception", "missing-fact", "remark"] } });
  });

  it("keeps only the fields of the kind", () => {
    expect(check(ruleResult([[test("Cats", "is", "Yes")]], { kind: "none" }))).toEqual({ ok: true, result: { unitId: "unit-1", kind: "none", rules: [], reason: null, authorityLevel: null, endorsement: null, untested: null, untestedKinds: [] } });
    expect(check(ruleResult([[test("Region", "is", "North")]], { kind: "decline", endorsement: "K-01" }))).toMatchObject({ ok: true, result: { authorityLevel: null, endorsement: null } });
  });
});

describe("the form of a reply", () => {
  it("reads a result, and refuses a field that the shape does not have, such as an id", () => {
    const result = ruleResult([[test("Region", "is", "North")]]);
    expect(readRuleResult(structuredClone(result), "$")).toEqual({ ok: true, result });
    expect(readRuleResult({ ...result, insurerId: 5 }, "$[0]")).toEqual({ ok: false, issues: [{ path: "$[0]", message: "expected an object with only unitId, kind, anyOf, reason, authorityLevel, endorsement, untested, untestedKinds" }] });
    expect(readRuleResult({ ...result, anyOf: [[{ ...test("Region", "is", "North"), conditionTypeId: 4 }]] }, "$")).toEqual({ ok: false, issues: [{ path: "$.anyOf[0][0]", message: "expected an object with only question, measure, test, answers" }] });
  });

  it("names each field with a wrong value", () => {
    const wrong = { ...ruleResult([[{ ...test("Region", "is", "North"), test: "near" as never, answers: "North" as never }]]), kind: "maybe", authorityLevel: "9" };
    const read = readRuleResult(wrong, "$");
    expect(read.ok ? [] : read.issues.map(({ path }) => path)).toEqual(["$.kind", "$.authorityLevel", "$.anyOf[0][0].test", "$.anyOf[0][0].answers"]);
    expect(readRuleResult(null, "$").ok).toBe(false);
  });
});
