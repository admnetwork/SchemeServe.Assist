import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { checkOneChange, parseOneChange, type OneChange } from "./one-change";

const addQuestion = {
  op: "add-question",
  page: "Page1",
  after: "Alpha",
  question: { formName: "Gamma", controlType: "Text", text: "Gamma text", required: true },
};

function issuePaths(json: unknown): string[] {
  const result = parseOneChange(json);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe("parseOneChange", () => {
  it.each<[string, unknown]>([
    ["add-question", addQuestion],
    ["add-question with options", { ...addQuestion, question: { ...addQuestion.question, controlType: "Radio", options: [{ key: "Y", value: "Yes" }] } }],
    ["add-question at the start", { ...addQuestion, after: null }],
    ["update-question text", { op: "update-question", formName: "Alpha", field: "text", value: "New text" }],
    ["update-question helpText", { op: "update-question", formName: "Alpha", field: "helpText", value: "Help" }],
    ["update-question required", { op: "update-question", formName: "Alpha", field: "required", value: false }],
    ["update-question controlType", { op: "update-question", formName: "Alpha", field: "controlType", value: "TextArea" }],
    ["add-option", { op: "add-option", formName: "Alpha", option: { key: "K", value: "V" } }],
    ["duplicate", { op: "duplicate", formName: "Alpha", reason: "It exists." }],
  ])("parses %s and keeps every field", (_name, json) => {
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a list", []],
    ["a string", "add-question"],
  ])("gives an issue for %s", (_name, json) => {
    expect(issuePaths(json)).toEqual(["$"]);
  });

  it("gives an issue for an unknown op", () => {
    expect(parseOneChange({ op: "delete-question", formName: "Alpha" })).toEqual({
      ok: false,
      issues: [{ path: "$.op", message: "expected one of: add-question, update-question, add-option, duplicate" }],
    });
  });

  it("gives an issue for a missing field", () => {
    const { after: _after, ...json } = addQuestion;
    expect(issuePaths(json)).toEqual(["$.after"]);
  });

  it("gives an issue for a missing field of the new question", () => {
    const { required: _required, ...newQuestion } = addQuestion.question;
    expect(issuePaths({ ...addQuestion, question: newQuestion })).toEqual(["$.question.required"]);
  });

  it("gives an issue for an extra field, and the issue does not hold the field name", () => {
    const result = parseOneChange({ op: "duplicate", formName: "Alpha", reason: "It exists.", secretField: 1 });
    expect(result).toEqual({ ok: false, issues: [{ path: "$", message: "has a field that the op does not allow" }] });
    expect(JSON.stringify(result)).not.toContain("secretField");
  });

  it("gives an issue for an extra field of the new question and of an option", () => {
    expect(issuePaths({ ...addQuestion, question: { ...addQuestion.question, helpText: "x" } })).toEqual(["$.question"]);
    expect(issuePaths({ op: "add-option", formName: "Alpha", option: { key: "K", value: "V", extra: true } })).toEqual(["$.option"]);
  });

  it("gives issues for wrong types, and the messages hold no input value", () => {
    const json = {
      op: "add-question",
      page: 7,
      after: false,
      question: { formName: "", controlType: null, text: 5, required: "yes", options: [{ key: 1, value: "secretValue" }, "x"] },
    };
    const result = parseOneChange(json);
    expect(issuePaths(json)).toEqual([
      "$.page",
      "$.after",
      "$.question.formName",
      "$.question.controlType",
      "$.question.text",
      "$.question.required",
      "$.question.options[0].key",
      "$.question.options[1]",
    ]);
    expect(JSON.stringify(result)).not.toContain("secretValue");
    expect(JSON.stringify(result)).not.toContain("yes");
  });

  it.each<[string, unknown]>([
    ["text", true],
    ["helpText", 3],
    ["required", "true"],
    ["controlType", false],
  ])("gives an issue for a %s value of the wrong type", (field, value) => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field, value })).toEqual(["$.value"]);
  });

  it("gives an issue for an update of a field that the op does not allow", () => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field: "formName", value: "Beta" })).toEqual(["$.field"]);
  });

  it("gives an issue for a missing form name and a missing reason", () => {
    expect(issuePaths({ op: "duplicate" })).toEqual(["$.formName", "$.reason"]);
  });

  it("never throws", () => {
    const odd: unknown[] = [undefined, 0, Symbol("x"), { op: {} }, { op: "add-question", question: [] }, Object.create(null)];
    for (const json of odd) expect(() => parseOneChange(json)).not.toThrow();
  });
});

function set(): QuestionSet {
  const options = [{ key: "A", value: "A" }];
  return setWithPages(
    [question("Alpha"), { ...question("Choice", "DropDown"), options }, { ...question("NoList", "Radio"), options: undefined }],
    [question("Grid", "TableControl", [column("Row")]), question("Home", "Address")],
  );
}

function problems(change: OneChange, target = set()) {
  return checkOneChange(change, target, buildNameIndex(target));
}

function add(overrides: Partial<Extract<OneChange, { op: "add-question" }>["question"]>, page = "Page1", after: string | null = "Alpha"): OneChange {
  return { op: "add-question", page, after, question: { formName: "Gamma", controlType: "Text", text: "Gamma text", required: true, ...overrides } };
}

describe("checkOneChange", () => {
  it("finds no problem in a valid add-question", () => {
    expect(problems(add({}))).toEqual([]);
    expect(problems(add({}, "Page2", null))).toEqual([]);
    expect(problems(add({ controlType: "radio", options: [{ key: "Y", value: "Yes" }] }))).toEqual([]);
  });

  it("finds a page that does not exist", () => {
    expect(problems(add({}, "PageMissing", null))).toEqual([{ kind: "page-not-found", page: "PageMissing" }]);
  });

  it("finds an after name that is not a question on the page", () => {
    expect(problems(add({}, "Page2", "Alpha"))).toEqual([{ kind: "after-not-on-page", page: "Page2", after: "Alpha" }]);
    expect(problems(add({}, "Page2", "Grid_Row"))).toEqual([{ kind: "after-not-on-page", page: "Page2", after: "Grid_Row" }]);
  });

  it.each([
    ["a question name", "Alpha"],
    ["a column name of a multi-row question", "Grid_Row"],
    ["a name that Core generates for an Address", "Home_Postcode"],
  ])("finds a new form name that Core refuses: %s", (_name, formName) => {
    expect(problems(add({ formName }))).toEqual([{ kind: "name-refused", formName }]);
  });

  it.each([
    ["a space", "Gamma Name"],
    ["a tab", "Gamma\tName"],
    ["a no-break space", "Gamma\u00A0Name"],
  ])("finds a new form name with whitespace: %s", (_name, formName) => {
    expect(problems(add({ formName }))).toEqual([{ kind: "name-has-whitespace", formName }]);
  });

  it("finds a new form name that Core reserves, with a case-sensitive match", () => {
    expect(problems(add({ formName: "PolicyReference" }))).toEqual([{ kind: "name-reserved", formName: "PolicyReference" }]);
    expect(problems(add({ formName: "policyreference" }))).toEqual([]);
  });

  it("finds a new form name that equals a name of the calculation page that Core adds", () => {
    expect(problems(add({ formName: "IPT" }))).toEqual([{ kind: "name-refused", formName: "IPT" }]);
  });

  it("finds a new composite question whose generated name exists", () => {
    const target = setWithPages([question("Alpha"), question("Site_Postcode")]);
    expect(problems(add({ formName: "Site", controlType: "Address" }), target)).toEqual([{ kind: "name-refused", formName: "Site" }]);
  });

  it("finds a control type that is not in All", () => {
    expect(problems(add({ controlType: "Currency" }))).toEqual([{ kind: "unknown-control-type", controlType: "Currency" }]);
  });

  it("finds options on a new question that is not a select type", () => {
    expect(problems(add({ options: [{ key: "Y", value: "Yes" }] }))).toEqual([{ kind: "field-not-allowed", formName: "Gamma", field: "options" }]);
  });

  it("allows an empty options list on any type, and a list with options on a select type only", () => {
    expect(problems(add({ options: [] }))).toEqual([]);
    expect(problems(add({ controlType: "DropDown", options: [] }))).toEqual([]);
    expect(problems(add({ controlType: "YesNo" }))).toEqual([]);
    expect(problems(add({ controlType: "YesNo", options: [{ key: "Y", value: "Yes" }] }))).toEqual([
      { kind: "field-not-allowed", formName: "Gamma", field: "options" },
    ]);
  });

  it("finds a new question whose options repeat a key", () => {
    const options = [
      { key: "A", value: "First" },
      { key: "B", value: "Second" },
      { key: "A", value: "Third" },
    ];
    expect(problems(add({ controlType: "Radio", options }))).toEqual([{ kind: "option-key-repeated", formName: "Gamma", key: "A" }]);
  });

  it("finds a new question whose options repeat a value after normalisation", () => {
    const options = [
      { key: "A", value: "Yes" },
      { key: "B", value: "  yes. " },
      { key: "C", value: "Not  sure" },
      { key: "D", value: "not sure" },
    ];
    expect(problems(add({ controlType: "Radio", options }))).toEqual([
      { kind: "option-value-repeated", formName: "Gamma" },
      { kind: "option-value-repeated", formName: "Gamma" },
    ]);
  });

  it("finds no problem in a valid update-question", () => {
    expect(problems({ op: "update-question", formName: "Alpha", field: "text", value: "New" })).toEqual([]);
    expect(problems({ op: "update-question", formName: "Grid", field: "required", value: true })).toEqual([]);
    expect(problems({ op: "update-question", formName: "Alpha", field: "controlType", value: "TextArea" })).toEqual([]);
  });

  it("finds a question that does not exist, and a column is not a question", () => {
    expect(problems({ op: "update-question", formName: "Missing", field: "helpText", value: "Help" })).toEqual([
      { kind: "question-not-found", formName: "Missing" },
    ]);
    expect(problems({ op: "update-question", formName: "Grid_Row", field: "text", value: "Row" })).toEqual([
      { kind: "question-not-found", formName: "Grid_Row" },
    ]);
  });

  it("finds an update to a control type that is not in All", () => {
    expect(problems({ op: "update-question", formName: "Alpha", field: "controlType", value: "Currency" })).toEqual([
      { kind: "unknown-control-type", controlType: "Currency" },
    ]);
  });

  it("finds no problem in a valid add-option", () => {
    expect(problems({ op: "add-option", formName: "Choice", option: { key: "B", value: "B" } })).toEqual([]);
  });

  it("finds an added option whose key exists on the question, with a case-sensitive match", () => {
    expect(problems({ op: "add-option", formName: "Choice", option: { key: "A", value: "Other" } })).toEqual([
      { kind: "option-key-exists", formName: "Choice", key: "A" },
    ]);
    expect(problems({ op: "add-option", formName: "Choice", option: { key: "a", value: "Other" } })).toEqual([]);
  });

  it("finds an added option whose value exists on the question, after trim and case fold", () => {
    expect(problems({ op: "add-option", formName: "Choice", option: { key: "B", value: " a " } })).toEqual([
      { kind: "option-value-exists", formName: "Choice" },
    ]);
  });

  it("finds an option added to a question that is not a select type", () => {
    expect(problems({ op: "add-option", formName: "Alpha", option: { key: "B", value: "B" } })).toEqual([
      { kind: "not-a-select-question", formName: "Alpha" },
    ]);
  });

  it("finds an option added to a question that has no options list", () => {
    expect(problems({ op: "add-option", formName: "NoList", option: { key: "B", value: "B" } })).toEqual([
      { kind: "no-options-list", formName: "NoList" },
    ]);
  });

  it("finds an option added to a question that does not exist", () => {
    expect(problems({ op: "add-option", formName: "Missing", option: { key: "B", value: "B" } })).toEqual([
      { kind: "question-not-found", formName: "Missing" },
    ]);
  });

  it("finds no problem in a duplicate that names a question, and finds a missing one", () => {
    expect(problems({ op: "duplicate", formName: "Choice", reason: "It exists." })).toEqual([]);
    expect(problems({ op: "duplicate", formName: "Missing", reason: "It exists." })).toEqual([
      { kind: "question-not-found", formName: "Missing" },
    ]);
  });
});
