import { describe, expect, it } from "vitest";
import { matchPlaces, searchFields, searchQuery, type SearchNames } from "./search";
import type { Rule, RuleAction, RuleCondition } from "./types";

// Synthetic names. No value comes from inputs/.
const NAMES: SearchNames = {
  questionTexts: new Map([["SynthBuildingSI", "Buildings sum insured"]]),
  insurerLabel: (insurerId) => (insurerId === 0 ? "Any insurer" : insurerId === 41 ? "Synthetic Mutual" : `Insurer ${insurerId}`),
};

let nextId = 1;

function params(values: Record<string, string>) {
  return Object.entries(values).map(([name, value]) => ({ parameterValueId: nextId++, name, value }));
}

function condition(type: string, values: Record<string, string>, testValue = "500000"): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 900,
    conditionTypeName: type,
    operator: { known: true, name: "Greater_Than" },
    testValue,
    parameters: params(values),
  };
}

function action(type: string, values: Record<string, string>): RuleAction {
  return { actionId: nextId++, actionTypeId: 910, actionTypeName: type, parameters: params(values) };
}

function rule(fields: Partial<Rule>): Rule {
  return {
    ruleId: 48190,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 90,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [action("Refer", { Reason: "Synthetic reason" })],
    ...fields,
  };
}

function places(target: Rule, text: string): string[] {
  const query = searchQuery(text);
  if (query === null) throw new Error("empty query");
  return matchPlaces(searchFields(target, NAMES), query);
}

describe("searchQuery", () => {
  it("gives null for an empty or blank text, and the trimmed lower-case text otherwise", () => {
    expect(searchQuery("")).toBeNull();
    expect(searchQuery("   ")).toBeNull();
    expect(searchQuery("  SynthBuildingSI ")).toBe("synthbuildingsi");
  });
});

describe("search for a form name", () => {
  it("finds it in a condition parameter", () => {
    const target = rule({ conditions: [condition("Get Answer", { QuestionName: "SynthBuildingSI", ColumnName: "" })] });
    expect(places(target, "SynthBuildingSI")).toEqual(["condition C1, parameter QuestionName"]);
  });

  it("finds it in an action parameter", () => {
    const target = rule({
      conditions: [condition("Always Run", {}, "")],
      actions: [action("Refer", { Reason: "Synthetic reason" }), action("Set Answer", { QuestionName: "SynthBuildingSI", AnswerValue: "0" })],
    });
    expect(places(target, "synthbuildingsi")).toEqual(["action A2, parameter QuestionName"]);
  });

  it("finds it in a formula, and calls the place formula text", () => {
    const target = rule({
      conditions: [
        condition("Get Answer", { QuestionName: "SynthOther" }),
        condition("Formula", { FormulaOne: "[SynthBuildingSI_Cover] > 500000", QuestionName: "" }, "true"),
      ],
    });
    expect(places(target, "SynthBuildingSI")).toEqual(["condition C2, formula text"]);
  });
});

describe("search places", () => {
  it("finds the rule id", () => {
    expect(places(rule({}), "4819")).toEqual(["rule id"]);
  });

  it("finds the insurer name, the record type, and the status", () => {
    const target = rule({ insurerId: 41, caseRecordType: "First Premium", caseRecordStatus: "On Cover" });
    expect(places(target, "mutual")).toEqual(["insurer"]);
    expect(places(target, "first prem")).toEqual(["record type"]);
    expect(places(target, "on cover")).toEqual(["status"]);
  });

  it("finds the question text in the words of the condition and in the summary", () => {
    const target = rule({ conditions: [condition("Get Answer", { QuestionName: "SynthBuildingSI" })] });
    expect(places(target, "buildings sum")).toEqual(["summary", "condition C1, words"]);
  });

  it("finds the type, the operator, and the test value of a condition", () => {
    const target = rule({ conditions: [condition("Table Row Count", { QuestionName: "SynthStock" }, "12345")] });
    expect(places(target, "table row")).toEqual(["condition C1, type"]);
    expect(places(target, "greater_than")).toEqual(["condition C1, operator"]);
    expect(places(target, "12345")).toEqual(["condition C1, test value"]);
    // The words have separators (slice 19, RU8), so the number as the page shows it also finds the rule.
    expect(places(target, "12,345")).toEqual(["summary", "condition C1, words"]);
  });

  it("finds an endorsement code and a document name in action parameters", () => {
    const target = rule({
      actions: [
        action("Include Endorsement", { EndorsementValue: "SYN084A" }),
        action("Generate Document", { DocumentName: "Synthetic schedule", SendEmail: "False", Visible: "True" }),
      ],
    });
    expect(places(target, "syn084a")).toEqual(["summary", "action A1, parameter EndorsementValue", "action A1, words"]);
    expect(places(target, "synthetic schedule")).toEqual(["summary", "action A2, parameter DocumentName", "action A2, words"]);
  });

  it("does not search the parameter names or the empty parameters", () => {
    const target = rule({ conditions: [condition("Get Answer", { QuestionName: "SynthOther", ColumnName: "" })] });
    expect(places(target, "QuestionName")).toEqual([]);
    expect(places(target, "ColumnName")).toEqual([]);
  });

  it("gives no place for a text that the rule does not hold", () => {
    expect(places(rule({}), "nothing like this")).toEqual([]);
  });
});
