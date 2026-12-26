import { describe, expect, it } from "vitest";
import { DECLARATIONS, kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import { slotProblems } from "../../bundle/slots";
import { questionTextIndex } from "../../rules/question-text";
import type { Rule } from "../../rules/types";
import { ruleSummary, wordsText } from "../../rules/words";
import { referenceOf, ruleItems, withSchemeId, type RuleSource } from "./record";
import { checkResult, type RuleResult } from "./result";
import { specUnits } from "./units";

// The rule records of a specification build (slice 18 Task 5). All values are synthetic.

const set = kennelRuleSet();
const NAMES = questionTextIndex({ ...set, questionPages: [] }, (html) => html);

function source(result: RuleResult, fields: Partial<RuleSource> = {}): RuleSource {
  const checked = checkResult(result, { set, endorsements: ["K-01"] });
  if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
  return { result: checked.result, reference: null, ...fields };
}
const items = (...sources: RuleSource[]) => ruleItems(sources, { set, authorityLevel: 10 });
const rulesOf = (...sources: RuleSource[]) => items(...sources).flatMap(({ rules }) => rules.map(({ rule }) => rule));
const words = (rule: Rule) => {
  const summary = ruleSummary(rule, NAMES);
  return summary === null ? null : wordsText(summary);
};
const valueOf = (rule: Rule, name: string) => rule.actions[0]!.parameters.find((parameter) => parameter.name === name)?.value;
const reasons = (...sources: RuleSource[]) => rulesOf(...sources).map((rule) => valueOf(rule, "Reason"));

const NORTH = [[test("Region", "is", "North")]];

describe("the record of a rule", () => {
  it("has the shape of a SchemeServe rule, with ids from code", () => {
    const [item] = items(source(ruleResult([[test("Kennels_Built", "less-than", "1900")]]), { reference: "R8" }));
    expect(item!.unitId).toBe("unit-1");
    expect(item!.rules).toHaveLength(1);
    const { record } = item!.rules[0]!;
    const child = (operator: string, testValue: string) => ({ conditionTypeId: 54, operator, testValue, parameters: [{ name: "QuestionName", value: "Kennels" }, { name: "ColumnName", value: "Built" }] });
    expect(record.body).toEqual({
      schemeId: 0,
      insurerId: 0,
      enabled: true,
      priority: 1,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      conditions: [child("Less_Than", "1900"), child("Not_Equal_To", "")],
      actions: [{ actionTypeId: 6, parameters: [{ name: "AuthLevel", value: "9" }, { name: "Reason", value: "The kennel needs a review (R8)" }] }],
    });
    expect(record.sourceIds).toContainEqual({ path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 54, name: "Get Multipage Child (by name)" });
  });

  it("gets the scheme id of the bundle, and each slot fits", () => {
    const record = withSchemeId(items(source(ruleResult(NORTH), { insurerId: 7 }))[0]!.rules[0]!.record, "bundle-1");
    expect(record.body).toMatchObject({ schemeId: "bundle-1", insurerId: 7 });
    expect(record.sourceIds).toContainEqual({ path: "schemeId", idKind: "scheme", sourceId: "bundle-1" });
    expect(slotProblems("rules.json", [record])).toEqual([]);
  });

  it("gives each kind of condition and action words", () => {
    const sources = [
      source(ruleResult(NORTH)),
      source(ruleResult([[test("Claims_Value", "at-least", "500")]], { kind: "decline" })),
      source(ruleResult([[{ ...test("Kennels", "more-than", "10"), measure: "row-count" }]])),
      source(ruleResult([[{ ...test("Kennels_Value", "more-than", "5000"), measure: "total" }]])),
      source(ruleResult([[test("Kennels_Roof", "is", "Turf*")]], { kind: "endorsement-trigger", endorsement: "K-01" })),
    ];
    expect(rulesOf(...sources).map(words)).toEqual([
      "Refers when the answer to Region is North",
      "Declines when the answer to Value in Claims is 500 or over",
      "Refers when the number of rows in Kennels is over 10",
      "Refers when the total of column index 2 of Kennels is over 5000",
      "Adds endorsement K-01 when the answer to Roof in Kennels is Turf*",
    ]);
    expect(rulesOf(...sources).map(({ conditions }) => conditions[0]!.conditionTypeName)).toEqual(["Get Answer", "Get Table Column (by name)", "Table Row Count", "Table Column Total", "Get Multipage Child (by name)"]);
  });

  it("gives any of six declarations six rules in one item, each with its own id and priority", () => {
    const found = items(source(ruleResult(DECLARATIONS.map((name) => [test(name, "is", "No")])), { reference: "R22" }));
    expect(found.map(({ rules }) => rules.length)).toEqual([6]);
    expect(found[0]!.rules.map(({ record }) => record.unit)).toEqual([1, 2, 3, 4, 5, 6].map((sourceId) => ({ kind: "rule", sourceId })));
    expect(found[0]!.rules.map(({ rule }) => rule.priority)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("gives no rule for a unit that is not a rule, or that code cannot test", () => {
    expect(items(source(ruleResult([], { kind: "none" })), source(ruleResult(NORTH, { kind: "warning" })), source(ruleResult([], { untested: "No question asks it." }))).map(({ rules }) => rules)).toEqual([[], [], []]);
  });

  it("takes the level of the person when the specification gives none", () => {
    expect(rulesOf(source(ruleResult(NORTH, { authorityLevel: null }))).map((rule) => valueOf(rule, "AuthLevel"))).toEqual(["10"]);
  });
});

describe("the reason of a referral", () => {
  it("has the reference of its row, and a number when the unit has more than one rule", () => {
    expect(reasons(source(ruleResult(NORTH), { reference: "R8" }), source(ruleResult([...NORTH, [test("TruthYN", "is", "No")]]), { reference: "R9" }))).toEqual([
      "The kennel needs a review (R8)",
      "The kennel needs a review (R9.1)",
      "The kennel needs a review (R9.2)",
    ]);
  });

  it("is never the same for two referrals, also with no reference or the same one", () => {
    const same = source(ruleResult(NORTH, { reason: "the kennel needs a Review" }));
    expect(reasons(source(ruleResult(NORTH)), same, same)).toEqual(["The kennel needs a review", "the kennel needs a Review (2)", "the kennel needs a Review (3)"]);
    expect(reasons(source(ruleResult(NORTH), { reference: "P8" }), source(ruleResult(NORTH), { reference: "P8" }))).toEqual(["The kennel needs a review (P8)", "The kennel needs a review (P8) (2)"]);
  });

  it("stays as it is for a decline", () => {
    expect(reasons(source(ruleResult(NORTH, { kind: "decline" }), { reference: "D1" }))).toEqual(["The kennel needs a review"]);
  });
});

describe("the reference of a unit", () => {
  const referencesOf = (text: string) => specUnits([{ id: "section-1", title: "Rules", start: 0, end: text.length, text }]).units.map(referenceOf);

  it("is the code at the start of a row or of an item", () => {
    expect(referencesOf("Rules\n\n| Ref | Trigger |\n| --- | --- |\n| R8 | Thatch roof |\n| DCL10 | Turf roof |\n| Thatch over 50 | R9 |\n")).toEqual(["R8", "DCL10", null]);
    expect(referencesOf("Rules\n\n- K7: Refer a turf roof.\n- Refer a thatch roof.\n")).toEqual(["K7", null]);
  });
});
