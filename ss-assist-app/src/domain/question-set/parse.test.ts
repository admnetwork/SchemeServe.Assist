import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { findUnknownFields, parseQuestionSet } from "./parse";

type Key = string | number;
type Node = Record<Key, unknown>;

// A new copy of the synthetic fixture, read as plain JSON.
function fixture(): unknown {
  return JSON.parse(validRaw);
}

// A copy of the fixture with one change at the path.
function edit(path: Key[], change: (parent: Node, key: Key) => void): unknown {
  const root = fixture();
  let node = root as Node;
  for (const key of path.slice(0, -1)) node = node[key] as Node;
  change(node, path[path.length - 1]!);
  return root;
}

const withValue = (path: Key[], value: unknown) =>
  edit(path, (parent, key) => {
    parent[key] = value;
  });

const without = (path: Key[]) =>
  edit(path, (parent, key) => {
    delete parent[key];
  });

function issuePaths(json: unknown): string[] {
  const result = parseQuestionSet(json);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe("parseQuestionSet", () => {
  it("parses the synthetic set and keeps every field", () => {
    const result = parseQuestionSet(fixture());
    expect(result).toEqual({ ok: true, set: fixture() });
  });

  it("keeps the order of pages, questions, and columns", () => {
    const result = parseQuestionSet(fixture());
    if (!result.ok) throw new Error("The fixture did not parse.");
    expect(result.set.questionPages.map((page) => page.questionPageId)).toEqual([
      "Page1",
      "PageCalculation",
      "PageUnderwriting",
    ]);
    expect(result.set.questionPages[0]!.questions.map((q) => q.formName)).toEqual([
      "ShopName",
      "ShopType",
      "StockItems",
      "CoverTerm",
    ]);
    expect(result.set.questionPages[0]!.questions[2]!.columns.map((c) => c.formName)).toEqual(["Description", "Value"]);
  });

  it.each([
    [["questionPages"]],
    [["pageTriggers"]],
    [["riskGroups"]],
    [["questionPages", 0, "questions"]],
    [["questionPages", 0, "validators"]],
    [["questionPages", 0, "questionTriggers"]],
    [["questionPages", 0, "questions", 2, "terms"]],
    [["questionPages", 0, "questions", 2, "charges"]],
    [["questionPages", 0, "questions", 2, "modifiers"]],
    [["questionPages", 0, "questions", 2, "columns"]],
    [["questionPages", 0, "questions", 2, "columns", 0, "options"]],
    [["questionPages", 0, "validators", 0, "rules"]],
    [["questionPages", 0, "questionTriggers", 0, "rules"]],
    [["pageTriggers", 0, "rules"]],
    [["riskGroups", 0, "modifiers"]],
  ])("gives a parse issue for the missing list %j", (path) => {
    const result = parseQuestionSet(without(path));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.path)).toContain(toPath(path));
  });

  it.each([
    [["questionPages"], "Page1"],
    [["questionPages", 0, "questions"], {}],
    [["questionPages", 0, "showOnMtaQuote"], "true"],
    [["questionPages", 0, "isCalculationPage"], 0],
    [["questionPages", 0, "questions", 0, "controlType"], 5],
    [["questionPages", 0, "questions", 0, "required"], "yes"],
    [["questionPages", 0, "questions", 0, "maxWordLength"], 1.5],
    [["questionPages", 0, "questions", 0, "helpText"], 7],
    [["questionPages", 0, "questions", 0, "cancellationCalculation"], "Monthly"],
    [["questionPages", 0, "questions", 3, "terms", 0], "1 Year"],
    [["questionPages", 0, "questions", 2, "charges", 0, "defaultValue"], "1.5"],
    [["questionPages", 0, "questions", 2, "columns", 1, "sum"], null],
    [["questionPages", 0, "questions", 1, "options", 0, "key"], 1],
    [["questionPages", 0, "questionTriggers", 0, "action"], "Toggle"],
    [["questionPages", 0, "validators", 0, "rules", 0, "testType"], "Equal"],
    [["questionPages", 0, "validators", 0, "rules", 0, "testParameterColumnIndex"], "1"],
    [["pageTriggers", 0, "pageName"], ["PageUnderwriting"]],
    [["riskGroups", 0, "position"], null],
    [["riskGroups", 0, "modifiers", 0, "type"], "Fee"],
    [["schemeId"], "101"],
  ])("gives a parse issue for the wrong type at %j", (path, value) => {
    expect(issuePaths(withValue(path, value))).toEqual([toPath(path)]);
  });

  it.each([
    [["questionPages", 0, "pageTitle"]],
    [["questionPages", 0, "questions", 0, "formName"]],
    [["questionPages", 0, "questions", 0, "text"]],
    [["questionPages", 0, "questions", 0, "helpText"]],
    [["questionPages", 0, "questions", 1, "options", 0, "value"]],
    [["questionPages", 0, "questions", 2, "columns", 0, "formName"]],
    [["questionPages", 0, "questions", 2, "modifiers", 0, "riskGroup"]],
    [["questionPages", 0, "validators", 0, "rules", 0, "testValue"]],
    [["questionPages", 0, "questionTriggers", 0, "targetQuestion"]],
    [["pageTriggers", 0, "pageName"]],
    [["riskGroups", 1, "colour"]],
    [["riskGroups", 0, "modifiers", 0, "insurerValues"]],
    [["questionPages", 0, "questions", 2, "columns", 0, "controlType"]],
  ])("keeps null at %j, because Core's type allows it", (path) => {
    const result = parseQuestionSet(withValue(path, null));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    let node: unknown = result.set;
    for (const key of path) node = (node as Node)[key];
    expect(node).toBeNull();
  });

  it.each([
    [["questionPages", 0, "questions", 1, "defaultValue"]],
    [["questionPages", 0, "questions", 0, "options"]],
    [["questionPages", 0, "pageType"]],
    [["questionSetId"]],
    [["riskGroups", 0, "id"]],
    [["questionPages", 0, "questions", 2, "columns", 1, "group"]],
  ])("accepts the absent optional field %j", (path) => {
    expect(parseQuestionSet(without(path)).ok).toBe(true);
  });

  it.each([
    [["questionPages", 0, "questions", 0, "group"], "4"],
    [["questionPages", 0, "questions", 2, "columns", 1, "group"], "4"],
    [["questionPages", 0, "questions", 0, "cancellationCalculation"], "5"],
    [["questionPages", 0, "questions", 2, "columns", 0, "cancellationCalculation"], "5"],
    [["riskGroups", 0, "modifiers", 0, "cancellationCalculation"], "5"],
  ])("accepts the digit string that Core writes for an enum value with no member at %j", (path, value) => {
    expect(parseQuestionSet(withValue(path, value))).toEqual({ ok: true, set: withValue(path, value) });
  });

  it.each([
    [["questionPages", 0, "questions", 0, "cancellationCalculation"], "5a"],
    [["questionPages", 0, "questions", 0, "cancellationCalculation"], ""],
    [["questionPages", 0, "questions", 0, "controlType"], null],
  ])("gives a parse issue for %j with the value %j", (path, value) => {
    expect(issuePaths(withValue(path, value))).toEqual([toPath(path)]);
  });

  // The fixture has no insurer values, because modifier-insurer-values fails on them. These tests add them.
  const INSURER_VALUES = ["riskGroups", 0, "modifiers", 0, "insurerValues"];

  it("keeps the insurer values of a modifier", () => {
    const json = withValue(INSURER_VALUES, [{ insurerId: 5, value: 10.5 }]);
    expect(parseQuestionSet(json)).toEqual({ ok: true, set: withValue(INSURER_VALUES, [{ insurerId: 5, value: 10.5 }]) });
  });

  it("gives a parse issue for an insurer value of the wrong type", () => {
    expect(issuePaths(withValue(INSURER_VALUES, [{ insurerId: 5, value: "10.5" }]))).toEqual([toPath([...INSURER_VALUES, 0, "value"])]);
  });

  it("ignores an unknown field", () => {
    const json = withValue(["questionPages", 0, "questions", 0, "futureField"], { a: 1 });
    (json as Node).anotherField = "x";
    const result = parseQuestionSet(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.set).not.toHaveProperty("anotherField");
    expect(result.set.questionPages[0]!.questions[0]).not.toHaveProperty("futureField");
  });

  it("puts no value from the input in an issue", () => {
    const result = parseQuestionSet(withValue(["questionPages", 0, "questions", 0, "required"], "SYNTHETIC-SECRET"));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC-SECRET");
  });

  it("gives every issue in one result", () => {
    const json = withValue(["questionPages", 0, "questions", 0, "required"], "yes");
    delete (json as Node).riskGroups;
    expect(issuePaths(json)).toEqual(["$.questionPages[0].questions[0].required", "$.riskGroups"]);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "question set"],
    ["a number", 42],
    ["a boolean", true],
    ["an array", [1, 2]],
    ["an empty object", {}],
    ["pages of odd values", { questionPages: [null, 1, "a", [], { questions: {} }], pageTriggers: {}, riskGroups: [[]] }],
    ["questions of odd values", { questionPages: [{ questions: [null, [], { columns: [null, { options: [7] }] }] }] }],
    ["a deep wrong type", withValue(["questionPages", 0, "questions", 2, "columns"], [{ options: "none" }])],
  ])("never throws and gives issues for %s", (_name, json) => {
    let result: ReturnType<typeof parseQuestionSet> | undefined;
    expect(() => {
      result = parseQuestionSet(json);
    }).not.toThrow();
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.issues.length).toBeGreaterThan(0);
  });

  it("gives one root issue for input that is not an object", () => {
    expect(parseQuestionSet("x")).toEqual({ ok: false, issues: [{ path: "$", message: "expected an object" }] });
  });
});

describe("findUnknownFields", () => {
  it("finds no unknown field in the synthetic set", () => {
    expect(findUnknownFields(fixture())).toEqual([]);
  });

  it.each<[string, Key[]]>([
    ["the set", ["futureField"]],
    ["a page", ["questionPages", 0, "futureField"]],
    ["a question", ["questionPages", 0, "questions", 0, "futureField"]],
    ["a column", ["questionPages", 0, "questions", 2, "columns", 0, "futureField"]],
    ["an option", ["questionPages", 0, "questions", 1, "options", 0, "futureField"]],
    ["a risk group", ["riskGroups", 0, "futureField"]],
    ["a modifier of a risk group", ["riskGroups", 0, "modifiers", 0, "futureField"]],
  ])("names an unknown field on %s with its path", (_name, path) => {
    expect(findUnknownFields(withValue(path, 1))).toEqual([toPath(path)]);
  });

  it("names each unknown field, also two on one object", () => {
    const json = withValue(["questionPages", 0, "questions", 0, "a"], 1) as Node;
    ((json.questionPages as Node[])[0].questions as Node[])[0].b = 2;
    expect(findUnknownFields(json)).toEqual(["$.questionPages[0].questions[0].a", "$.questionPages[0].questions[0].b"]);
  });

  it("still parses a set with an unknown field, and leaves the field out", () => {
    const result = parseQuestionSet(withValue(["futureField"], 1));
    expect(result).toEqual({ ok: true, set: fixture() });
  });
});

// The issue path for a list of keys, for example $.questionPages[0].questions.
function toPath(path: Key[]): string {
  return path.reduce<string>((out, key) => (typeof key === "number" ? `${out}[${key}]` : `${out}.${key}`), "$");
}
