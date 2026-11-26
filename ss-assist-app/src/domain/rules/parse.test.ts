import { describe, expect, it } from "vitest";
import rulesRaw from "../../../test/fixtures/rules/scheme-rules.json?raw";
import { parseRules } from "./parse";
import { RULE_OPERATORS } from "./types";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture, read as plain JSON.
// It has the shape of the saved GET /rules?Schemes=76344 response, with synthetic values.
function fixture(): Node[] {
  return JSON.parse(rulesRaw) as Node[];
}

function list(node: Node, key: string): Node[] {
  return node[key] as Node[];
}

// The fixture as the parser must return it: each field kept, each operator read as a known operator.
function expectedRules(): unknown[] {
  return fixture().map((rule) => ({
    ...rule,
    conditions: list(rule, "conditions").map((condition) => ({
      ...condition,
      operator: { known: true, name: condition.operator },
    })),
  }));
}

describe("parseRules", () => {
  it("parses the synthetic fixture with no problems and keeps every field", () => {
    const result = parseRules(fixture());
    expect(result.problems).toEqual([]);
    expect(result.rules).toEqual(expectedRules());
  });

  it("keeps the order of rules, conditions, actions, and parameters", () => {
    const { rules } = parseRules(fixture());
    expect(rules.map((rule) => rule.ruleId)).toEqual([5001, 5002, 5003]);
    expect(rules[0]!.conditions.map((condition) => condition.conditionId)).toEqual([7001, 7002]);
    expect(rules[2]!.actions.map((action) => action.actionId)).toEqual([8003, 8004]);
    expect(rules[0]!.conditions[0]!.parameters.map((parameter) => parameter.name)).toEqual([
      "QuestionName",
      "ColumnName",
    ]);
  });

  it("reads each of the 13 operators as a known operator", () => {
    expect(RULE_OPERATORS).toHaveLength(13);
    for (const name of RULE_OPERATORS) {
      const json = fixture();
      list(json[0]!, "conditions")[0]!.operator = name;
      const { rules, problems } = parseRules(json);
      expect(problems).toEqual([]);
      expect(rules[0]!.conditions[0]!.operator).toEqual({ known: true, name });
    }
  });

  it.each(["conditions", "actions"])("reads a rule with no %s as an empty list (Rule.cs:71-72)", (key) => {
    const json = fixture();
    delete json[1]![key];
    const { rules, problems } = parseRules(json);
    expect(problems).toEqual([]);
    expect(rules).toHaveLength(3);
    expect(rules[1]![key as "conditions" | "actions"]).toEqual([]);
  });

  it("leaves out a rule with a field of the wrong type and names the rule in a problem", () => {
    const json = fixture();
    json[1]!.priority = "20";
    const { rules, problems } = parseRules(json);
    expect(rules.map((rule) => rule.ruleId)).toEqual([5001, 5003]);
    expect(problems).toEqual([
      { index: 1, ruleId: 5002, issues: [{ path: "$[1].priority", message: "expected a whole number" }] },
    ]);
  });

  it("names the rule when a field of a child has the wrong type", () => {
    const json = fixture();
    list(list(json[2]!, "actions")[1]!, "parameters")[0]!.value = 12;
    const { rules, problems } = parseRules(json);
    expect(rules.map((rule) => rule.ruleId)).toEqual([5001, 5002]);
    expect(problems).toEqual([
      {
        index: 2,
        ruleId: 5003,
        issues: [{ path: "$[2].actions[1].parameters[0].value", message: "expected a string or null" }],
      },
    ]);
  });

  it("gives a problem with no rule id when the rule id cannot be read", () => {
    const json = fixture();
    json[0]!.ruleId = "5001";
    const { rules, problems } = parseRules(json);
    expect(rules).toHaveLength(2);
    expect(problems).toEqual([
      { index: 0, ruleId: null, issues: [{ path: "$[0].ruleId", message: "expected a whole number" }] },
    ]);
  });

  it("gives one problem for each rule that it leaves out", () => {
    const json = fixture();
    json[0]!.enabled = "true";
    delete json[2]!.schemeId;
    const { rules, problems } = parseRules(json);
    expect(rules.map((rule) => rule.ruleId)).toEqual([5002]);
    expect(problems.map((problem) => problem.ruleId)).toEqual([5001, 5003]);
    expect(problems[1]!.issues).toEqual([{ path: "$[2].schemeId", message: "missing" }]);
  });

  it("keeps an unknown operator as text and marks it", () => {
    const json = fixture();
    list(json[0]!, "conditions")[1]!.operator = "Starts_With";
    const { rules, problems } = parseRules(json);
    expect(problems).toEqual([]);
    expect(rules[0]!.conditions[1]!.operator).toEqual({ known: false, text: "Starts_With" });
  });

  it("keeps a string of digits as an unknown operator", () => {
    const json = fixture();
    list(json[0]!, "conditions")[0]!.operator = "42";
    const { rules } = parseRules(json);
    expect(rules[0]!.conditions[0]!.operator).toEqual({ known: false, text: "42" });
  });

  it("gives a problem for an operator that is not text", () => {
    const json = fixture();
    list(json[0]!, "conditions")[0]!.operator = 3;
    const { rules, problems } = parseRules(json);
    expect(rules).toHaveLength(2);
    expect(problems[0]!.issues).toEqual([{ path: "$[0].conditions[0].operator", message: "expected a string" }]);
  });

  it("keeps a parameter with an empty value", () => {
    const json = fixture();
    list(list(json[0]!, "actions")[0]!, "parameters")[1]!.value = "";
    const { rules, problems } = parseRules(json);
    expect(problems).toEqual([]);
    expect(rules[0]!.actions[0]!.parameters[1]).toEqual({ parameterValueId: 9005, name: "Reason", value: "" });
  });

  it("keeps a null string, because each C# string in Core can be null", () => {
    const json = fixture();
    list(list(json[0]!, "conditions")[0]!, "parameters")[0]!.value = null;
    list(json[0]!, "conditions")[1]!.testValue = null;
    const { rules, problems } = parseRules(json);
    expect(problems).toEqual([]);
    expect(rules[0]!.conditions[0]!.parameters[0]!.value).toBeNull();
    expect(rules[0]!.conditions[1]!.testValue).toBeNull();
  });

  it("ignores a field that Core's list item does not have", () => {
    const json = fixture();
    json[0]!.extra = "x";
    const { rules, problems } = parseRules(json);
    expect(problems).toEqual([]);
    expect(rules[0]).not.toHaveProperty("extra");
  });

  it.each([
    ["null", null],
    ["an object", { ruleId: 1 }],
    ["a number", 7],
    ["a string", "rules"],
    ["undefined", undefined],
  ])("gives one problem and no rules for %s", (_label, json) => {
    const result = parseRules(json);
    expect(result.rules).toEqual([]);
    expect(result.problems).toEqual([{ index: null, ruleId: null, issues: [{ path: "$", message: "expected a list" }] }]);
  });

  it("gives a problem for each entry of a list of numbers", () => {
    const result = parseRules([1, 2, 3]);
    expect(result.rules).toEqual([]);
    expect(result.problems).toEqual([0, 1, 2].map((index) => ({
      index,
      ruleId: null,
      issues: [{ path: `$[${index}]`, message: "expected an object" }],
    })));
  });

  it("reads an empty list as no rules and no problems", () => {
    expect(parseRules([])).toEqual({ rules: [], problems: [] });
  });

  it("never throws on odd values", () => {
    const odd: unknown[] = [
      null,
      [null],
      [[]],
      [{ conditions: null, actions: 5 }],
      [{ ...fixture()[0], conditions: [null, 1, "x"] }],
      [{ ...fixture()[0], conditions: [{ parameters: [null] }] }],
      [Object.create(null)],
      true,
    ];
    for (const json of odd) expect(() => parseRules(json)).not.toThrow();
  });
});
