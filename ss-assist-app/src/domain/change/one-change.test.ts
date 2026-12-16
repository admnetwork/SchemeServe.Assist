import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { NOT_SCHEME_EDIT_REASONS, checkOneChange, notSchemeEditAlone, parseChanges, parseOneChange, type OneChange } from "./one-change";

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
    ["update-question infoText", { op: "update-question", formName: "Alpha", field: "infoText", value: "Info" }],
    ["remove-question", { op: "remove-question", formName: "Alpha" }],
    ["update-option", { op: "update-option", formName: "Choice", key: "A", value: "New value" }],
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
      issues: [{ path: "$.op", message: "expected one of: add-question, update-question, remove-question, add-option, update-option, update-column, duplicate, add-page, risk-group.set-insurer, risk-group.clear-insurer, scheme.add-insurer, not-scheme-edit, change-system-id" }],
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
    ["infoText", 4],
  ])("gives an issue for a %s value of the wrong type", (field, value) => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field, value })).toEqual(["$.value"]);
  });

  it("gives an issue for an update of a field that the op does not allow", () => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field: "formName", value: "Beta" })).toEqual(["$.field"]);
  });

  it("gives an issue for a missing form name and a missing reason", () => {
    expect(issuePaths({ op: "duplicate" })).toEqual(["$.formName", "$.reason"]);
  });

  it("gives an issue for an extra field, a missing field, and a wrong type of remove-question", () => {
    expect(issuePaths({ op: "remove-question", formName: "Alpha", reason: "x" })).toEqual(["$"]);
    expect(issuePaths({ op: "remove-question" })).toEqual(["$.formName"]);
    expect(issuePaths({ op: "remove-question", formName: 5 })).toEqual(["$.formName"]);
    expect(issuePaths({ op: "remove-question", formName: "" })).toEqual(["$.formName"]);
  });

  it("gives an issue for an extra field, a missing field, and a wrong type of update-option", () => {
    expect(issuePaths({ op: "update-option", formName: "Choice", key: "A", value: "V", option: {} })).toEqual(["$"]);
    expect(issuePaths({ op: "update-option", formName: "Choice", value: "V" })).toEqual(["$.key"]);
    expect(issuePaths({ op: "update-option", formName: "Choice", key: "A" })).toEqual(["$.value"]);
    expect(issuePaths({ op: "update-option", key: "A", value: "V" })).toEqual(["$.formName"]);
    expect(issuePaths({ op: "update-option", formName: "Choice", key: 1, value: null })).toEqual(["$.key", "$.value"]);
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

// The act reply holds an ordered list of changes. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
describe("parseChanges", () => {
  const addPage = { op: "add-page", page: { questionPageId: "PageClaims", pageTitle: "Claims", stubTitle: "Claims" }, after: null };
  const onNewPage = { ...addQuestion, page: "PageClaims", after: null };

  it("reads the changes in order and keeps every field", () => {
    expect(parseChanges({ changes: [addPage, onNewPage] })).toEqual({ ok: true, changes: [addPage, onNewPage] });
  });

  it("reads a list of one change", () => {
    expect(parseChanges({ changes: [addQuestion] })).toEqual({ ok: true, changes: [addQuestion] });
  });

  it("refuses an empty list", () => {
    expect(parseChanges({ changes: [] })).toEqual({ ok: false, issues: [{ path: "$.changes", message: "expected a list with at least one change" }] });
  });

  it("reads each item strictly, and gives the place of the item in each issue path", () => {
    const result = parseChanges({ changes: [addPage, { ...onNewPage, riskGroup: "Main" }] });
    expect(result).toEqual({ ok: false, issues: [{ path: "$.changes[1]", message: "has a field that the op does not allow" }] });
  });

  it("refuses an item with an unknown op", () => {
    const result = parseChanges({ changes: [{ op: "rename-question", formName: "Alpha" }] });
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.issues.map((issue) => issue.path)).toEqual(["$.changes[0].op"]);
  });

  it.each<[string, unknown]>([
    ["one change with no list", addQuestion],
    ["null", null],
    ["a list", [addQuestion]],
    ["changes that is not a list", { changes: addQuestion }],
    ["an extra field", { changes: [addQuestion], reason: "x" }],
  ])("refuses %s", (_name, json) => {
    expect(parseChanges(json).ok).toBe(false);
  });

  it("gives fixed text only in each issue, with no value from the input", () => {
    const result = parseChanges({ changes: [{ op: "rename-question", formName: "SecretName" }], secret: "SecretValue" });
    expect(JSON.stringify(result)).not.toContain("Secret");
  });

  it("never throws, also for a getter that throws", () => {
    const json = Object.defineProperty({}, "changes", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    expect(parseChanges(json)).toEqual({ ok: false, issues: [{ path: "$", message: "could not be read" }] });
  });
});

// Task T3b: a typed request that is not a scheme edit, such as "Add a submission". The reply kind is one item of the
// list with the op "not-scheme-edit" and a reason from a closed list. It is the only item of its list.
describe("parseChanges, a request that is not a scheme edit", () => {
  it("has the closed list of reasons", () => {
    expect(NOT_SCHEME_EDIT_REASONS).toEqual(["submission", "quote", "case", "other"]);
  });

  it.each(["submission", "quote", "case", "other"])("reads the reason %s", (reason) => {
    const change = { op: "not-scheme-edit", reason };
    expect(parseChanges({ changes: [change] })).toEqual({ ok: true, changes: [change] });
  });

  it.each<[string, unknown]>([
    ["a reason outside the list", { op: "not-scheme-edit", reason: "claim" }],
    ["no reason", { op: "not-scheme-edit" }],
    ["a reason that is not text", { op: "not-scheme-edit", reason: 1 }],
    ["an extra field", { op: "not-scheme-edit", reason: "case", formName: "Alpha" }],
  ])("refuses %s", (_name, change) => {
    expect(parseChanges({ changes: [change] }).ok).toBe(false);
  });

  it("refuses the reply kind together with a change", () => {
    const result = parseChanges({ changes: [addQuestion, { op: "not-scheme-edit", reason: "submission" }] });
    expect(result).toEqual({ ok: false, issues: [{ path: "$.changes", message: "not-scheme-edit must be the only item of the list" }] });
  });

  it("has one predicate for the rule that the item is the only item of its list", () => {
    const item: OneChange = { op: "not-scheme-edit", reason: "quote" };
    const change: OneChange = { op: "remove-question", formName: "Alpha" };
    expect(notSchemeEditAlone([item])).toBe(true);
    expect(notSchemeEditAlone([change])).toBe(true);
    expect(notSchemeEditAlone([change, change])).toBe(true);
    expect(notSchemeEditAlone([change, item])).toBe(false);
    expect(notSchemeEditAlone([item, item])).toBe(false);
  });

  it("gives no problem in checkOneChange, because it changes nothing", () => {
    expect(problems({ op: "not-scheme-edit", reason: "case" })).toEqual([]);
  });
});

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

  it.each(["TableControl", "MultiPage", "TotalLoad", "TotalDiscount", "tablecontrol"])(
    "finds a new question with a multi-row, load, or discount type: %s",
    (controlType) => {
      expect(problems(add({ controlType }))).toEqual([{ kind: "control-type-not-allowed", formName: "Gamma", controlType }]);
    },
  );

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

  it("finds no problem in an update of the info text", () => {
    expect(problems({ op: "update-question", formName: "Alpha", field: "infoText", value: "Info" })).toEqual([]);
  });

  it.each(["TableControl", "MultiPage", "TotalLoad", "TotalDiscount"])("finds a control type change to a multi-row, load, or discount type: %s", (value) => {
    expect(problems({ op: "update-question", formName: "Alpha", field: "controlType", value })).toEqual([
      { kind: "control-type-change-not-allowed", formName: "Alpha", controlType: value },
    ]);
  });

  it.each([
    ["a multi-row type", "TableControl"],
    ["a multi-row type", "MultiPage"],
    ["a load type", "TotalLoad"],
    ["a discount type", "TotalDiscount"],
    ["a load type that is not in All", "TableLoad"],
  ])("finds a control type change from %s: %s", (_name, from) => {
    const target = setWithPages([question("Alpha"), question("Special", from)]);
    expect(problems({ op: "update-question", formName: "Special", field: "controlType", value: "Text" }, target)).toEqual([
      { kind: "control-type-change-not-allowed", formName: "Special", controlType: "Text" },
    ]);
  });

  it("finds no problem in a control type update to the same multi-row type, with a case-insensitive match", () => {
    expect(problems({ op: "update-question", formName: "Grid", field: "controlType", value: "tablecontrol" })).toEqual([]);
  });

  it("finds a change to a select type when the question has no options", () => {
    const target = setWithPages([{ ...question("Empty"), options: [] }, { ...question("FromFile", "Radio"), options: undefined }]);
    expect(problems({ op: "update-question", formName: "Empty", field: "controlType", value: "Radio" }, target)).toEqual([
      { kind: "no-options-for-type", formName: "Empty", controlType: "Radio" },
    ]);
    expect(problems({ op: "update-question", formName: "FromFile", field: "controlType", value: "DropDown" }, target)).toEqual([
      { kind: "no-options-for-type", formName: "FromFile", controlType: "DropDown" },
    ]);
  });

  it("finds no problem in a change to a select type when the question has options, or to YesNo, which the read fills", () => {
    expect(problems({ op: "update-question", formName: "Choice", field: "controlType", value: "Radio" })).toEqual([]);
    expect(problems({ op: "update-question", formName: "Alpha", field: "controlType", value: "YesNo" })).toEqual([]);
    expect(problems({ op: "update-question", formName: "Alpha", field: "controlType", value: "YesNoDropDown" })).toEqual([]);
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

  it("finds no problem in an option added to a select question with an empty options list", () => {
    const target = setWithPages([{ ...question("Empty", "Radio"), options: [] }]);
    expect(problems({ op: "add-option", formName: "Empty", option: { key: "Y", value: "Yes" } }, target)).toEqual([]);
  });

  it("finds no problem in a valid remove-question, and finds a missing one", () => {
    expect(problems({ op: "remove-question", formName: "Alpha" })).toEqual([]);
    expect(problems({ op: "remove-question", formName: "Grid" })).toEqual([]);
    expect(problems({ op: "remove-question", formName: "Missing" })).toEqual([{ kind: "question-not-found", formName: "Missing" }]);
    expect(problems({ op: "remove-question", formName: "Grid_Row" })).toEqual([{ kind: "question-not-found", formName: "Grid_Row" }]);
  });

  it("finds a remove of a question on the calculation page, with a case-sensitive page id", () => {
    const calculation = setWithPages([question("Alpha")], [question("IPT", "Money")]);
    calculation.questionPages[1] = { ...calculation.questionPages[1], questionPageId: "PageCalculation" };
    expect(problems({ op: "remove-question", formName: "IPT" }, calculation)).toEqual([{ kind: "calculation-page-question", formName: "IPT" }]);
    const other = setWithPages([question("Alpha")], [question("IPT", "Money")]);
    other.questionPages[1] = { ...other.questionPages[1], questionPageId: "pagecalculation" };
    expect(problems({ op: "remove-question", formName: "IPT" }, other)).toEqual([]);
  });

  it("finds no problem in a valid update-option", () => {
    expect(problems({ op: "update-option", formName: "Choice", key: "A", value: "New value" })).toEqual([]);
  });

  it("finds an update-option for a question that does not exist", () => {
    expect(problems({ op: "update-option", formName: "Missing", key: "A", value: "V" })).toEqual([{ kind: "question-not-found", formName: "Missing" }]);
  });

  it("finds an update-option with an unknown key, with a case-sensitive match", () => {
    expect(problems({ op: "update-option", formName: "Choice", key: "B", value: "V" })).toEqual([{ kind: "option-not-found", formName: "Choice", key: "B" }]);
    expect(problems({ op: "update-option", formName: "Choice", key: "a", value: "V" })).toEqual([{ kind: "option-not-found", formName: "Choice", key: "a" }]);
  });

  it("finds an update-option whose value another option of the question has, after trim and case fold", () => {
    const target = setWithPages([{ ...question("Choice", "DropDown"), options: [{ key: "A", value: "A" }, { key: "B", value: "Shop" }] }]);
    expect(problems({ op: "update-option", formName: "Choice", key: "A", value: " shop. " }, target)).toEqual([
      { kind: "option-value-exists", formName: "Choice" },
    ]);
  });

  it("finds no problem in an update-option that sets the option's own value, in any case", () => {
    const target = setWithPages([{ ...question("Choice", "DropDown"), options: [{ key: "A", value: "Shop" }, { key: "B", value: "Office" }] }]);
    expect(problems({ op: "update-option", formName: "Choice", key: "A", value: "Shop" }, target)).toEqual([]);
    expect(problems({ op: "update-option", formName: "Choice", key: "A", value: "SHOP" }, target)).toEqual([]);
  });

  it("finds an update-option on a question that has no options list", () => {
    expect(problems({ op: "update-option", formName: "NoList", key: "A", value: "V" })).toEqual([{ kind: "option-not-found", formName: "NoList", key: "A" }]);
  });

  it("finds no problem in a duplicate that names a question, and finds a missing one", () => {
    expect(problems({ op: "duplicate", formName: "Choice", reason: "It exists." })).toEqual([]);
    expect(problems({ op: "duplicate", formName: "Missing", reason: "It exists." })).toEqual([
      { kind: "question-not-found", formName: "Missing" },
    ]);
  });
});

// The update-column op. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 3.
describe("update-column", () => {
  const YES_NO = [
    { key: "Yes", value: "Yes" },
    { key: "No", value: "No" },
  ];

  // Page 1: a MultiPage Premises with the columns Sprinklers (Radio Yes/No), Address (Text), Blank (a form name of
  // white space only), Empty (a Radio with no options), and Loading (TableLoad). Page 2: a TableControl Stock with the
  // column Item (Text), and a Text question Alpha with a column that Core does not read.
  function columnSet(): QuestionSet {
    return setWithPages(
      [
        question("Premises", "MultiPage", [
          { ...column("Sprinklers", "Radio"), options: YES_NO },
          column("Address", "Text"),
          column(" ", "Text"),
          { ...column("Empty", "Radio"), options: [] },
          column("Loading", "TableLoad"),
        ]),
      ],
      [question("Stock", "TableControl", [column("Item", "Text")]), question("Alpha", "Text", [column("Hidden", "Text")])],
    );
  }

  function columnProblems(change: OneChange) {
    return problems(change, columnSet());
  }

  it.each<[string, unknown]>([
    ["text", { op: "update-column", formName: "Premises", column: "Address", field: "text", value: "New text" }],
    ["helpText", { op: "update-column", formName: "Premises", column: "Address", field: "helpText", value: "Help" }],
    ["infoText", { op: "update-column", formName: "Premises", column: "Address", field: "infoText", value: "Info" }],
    ["required", { op: "update-column", formName: "Premises", column: "Address", field: "required", value: true }],
    ["controlType", { op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text" }],
    ["a quote-type flag", { op: "update-column", formName: "Stock", column: "Item", field: "showOnMtaQuote", value: false }],
  ])("parses an update-column of %s and keeps every field", (_name, json) => {
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it("gives an issue for a missing column, an unknown field, an extra field, and a wrong type", () => {
    expect(issuePaths({ op: "update-column", formName: "Stock", field: "text", value: "V" })).toEqual(["$.column"]);
    expect(issuePaths({ op: "update-column", formName: "Stock", column: "", field: "text", value: "V" })).toEqual(["$.column"]);
    expect(issuePaths({ op: "update-column", formName: "Stock", column: "Item", field: "fileLookup", value: "41" })).toEqual(["$.field"]);
    expect(issuePaths({ op: "update-column", formName: "Stock", column: "Item", field: "options", value: [] })).toEqual(["$.field"]);
    expect(issuePaths({ op: "update-column", formName: "Stock", column: "Item", field: "controlType", value: "Text", fileLookup: "41" })).toEqual(["$"]);
    expect(issuePaths({ op: "update-column", formName: "Stock", column: "Item", field: "required", value: "yes" })).toEqual(["$.value"]);
  });

  it.each<[string, string]>([
    ["a MultiPage", "Premises"],
    ["a TableControl", "Stock"],
  ])("finds no problem in a valid update of a column of %s", (_kind, formName) => {
    const name = formName === "Premises" ? "Address" : "Item";
    expect(columnProblems({ op: "update-column", formName, column: name, field: "text", value: "New" })).toEqual([]);
    expect(columnProblems({ op: "update-column", formName, column: name, field: "required", value: true })).toEqual([]);
    expect(columnProblems({ op: "update-column", formName, column: name, field: "controlType", value: "TextArea" })).toEqual([]);
  });

  it("finds no problem in a change of a Radio Yes/No column to Text", () => {
    expect(columnProblems({ op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text" })).toEqual([]);
  });

  it("finds a question that does not exist, and names it", () => {
    expect(columnProblems({ op: "update-column", formName: "Missing", column: "Item", field: "required", value: true })).toEqual([
      { kind: "question-not-found", formName: "Missing" },
    ]);
  });

  it("finds a column that does not exist, and names the question and the column", () => {
    expect(columnProblems({ op: "update-column", formName: "Stock", column: "Missing", field: "required", value: true })).toEqual([
      { kind: "column-not-found", formName: "Stock", column: "Missing" },
    ]);
    // The match is exact, as for a form name.
    expect(columnProblems({ op: "update-column", formName: "Stock", column: "item", field: "required", value: true })).toEqual([
      { kind: "column-not-found", formName: "Stock", column: "item" },
    ]);
  });

  it("finds a column of a question that is not multi-row as a column that does not exist", () => {
    expect(columnProblems({ op: "update-column", formName: "Alpha", column: "Hidden", field: "required", value: true })).toEqual([
      { kind: "column-not-found", formName: "Alpha", column: "Hidden" },
    ]);
  });

  // TableLoad and TableDiscount are not in Core's list All, so a change to them is an unknown type.
  it.each(["TableControl", "MultiPage", "TotalLoad", "TotalDiscount"])(
    "finds a column type change to a multi-row, load, or discount type: %s",
    (value) => {
      expect(columnProblems({ op: "update-column", formName: "Stock", column: "Item", field: "controlType", value })).toEqual([
        { kind: "column-control-type-change-not-allowed", formName: "Stock", column: "Item", controlType: value },
      ]);
    },
  );

  it("finds a column type change from a load type", () => {
    expect(columnProblems({ op: "update-column", formName: "Premises", column: "Loading", field: "controlType", value: "Text" })).toEqual([
      { kind: "column-control-type-change-not-allowed", formName: "Premises", column: "Loading", controlType: "Text" },
    ]);
  });

  it("finds an unknown control type", () => {
    expect(columnProblems({ op: "update-column", formName: "Stock", column: "Item", field: "controlType", value: "Slider" })).toEqual([
      { kind: "unknown-control-type", controlType: "Slider" },
    ]);
  });

  it("finds a column type change to a select type when the column has no options", () => {
    // A TableControl does not permit Radio (review R1), so the test uses a MultiPage column.
    expect(columnProblems({ op: "update-column", formName: "Premises", column: "Address", field: "controlType", value: "Radio" })).toEqual([
      { kind: "column-no-options-for-type", formName: "Premises", column: "Address", controlType: "Radio" },
    ]);
  });

  it("finds a column type change to a lookup type, because update-column sets no lookup", () => {
    expect(columnProblems({ op: "update-column", formName: "Stock", column: "Item", field: "controlType", value: "FileLookup" })).toEqual([
      { kind: "column-lookup-type-not-allowed", formName: "Stock", column: "Item", controlType: "FileLookup" },
    ]);
  });

  // Review R1 of Task 3: Core's lists PermittedTableChildren and PermittedMultiPageChildren
  // (QSA/Models/SchemeServeObjects/QuestionControlTypes.cs:465-515).
  it.each<[string, string, string]>([
    ["CheckBox", "Stock", "Item"],
    ["Address", "Stock", "Item"],
    ["Spacer", "Stock", "Item"],
    ["Radio", "Stock", "Item"],
    ["FileUpload", "Premises", "Address"],
    ["Total", "Premises", "Address"],
  ])("finds a column type change to %s, which the parent type does not permit", (value, formName, name) => {
    const parentType = formName === "Stock" ? "TableControl" : "MultiPage";
    expect(columnProblems({ op: "update-column", formName, column: name, field: "controlType", value })).toEqual([
      { kind: "column-type-not-permitted", formName, column: name, controlType: value, parentType },
    ]);
  });

  it.each(["CheckBox", "Spacer", "TextCapitalized", "YesNo", "DropDown"])("finds no problem in a MultiPage column change to %s", (value) => {
    const target = setWithPages([question("Premises", "MultiPage", [{ ...column("Choice", "Radio"), options: YES_NO }])]);
    expect(problems({ op: "update-column", formName: "Premises", column: "Choice", field: "controlType", value }, target)).toEqual([]);
  });

  // Slice 2a Task 4: a composite type (Core adds a name for each part) or a type that needs a setting is refused.
  it.each<[string, string]>([
    ["DvlaLookup", "MultiPage"],
    ["EmployersReferenceNumber", "MultiPage"],
    ["Address", "MultiPage"],
    ["ePostcode_Address_Lookup", "MultiPage"],
    ["ApiCallback", "MultiPage"],
    ["PostcodePerilsData", "MultiPage"],
    ["DvlaLookup", "TableControl"],
    ["EmployersReferenceNumber", "TableControl"],
    ["ApiCallback", "TableControl"],
  ])("finds a column type change to %s in a %s, which needs more than a type change", (value, parentType) => {
    const target = setWithPages([question("Premises", parentType, [column("Notes", "Text")])]);
    expect(problems({ op: "update-column", formName: "Premises", column: "Notes", field: "controlType", value }, target)).toEqual([
      { kind: "column-type-needs-setup", formName: "Premises", column: "Notes", controlType: value },
    ]);
  });

  // Task 4 review: Core reserved the part names "<column>_<suffix>" of a composite column, and triggers or rules may use them.
  it.each<[string, string]>([
    ["DvlaLookup", "TableControl"],
    ["EmployersReferenceNumber", "TableControl"],
    ["Address", "MultiPage"],
  ])("finds a column type change from the composite type %s in a %s", (current, parentType) => {
    const target = setWithPages([question("Premises", parentType, [column("Where", current)])]);
    expect(problems({ op: "update-column", formName: "Premises", column: "Where", field: "controlType", value: "Text" }, target)).toEqual([
      { kind: "column-composite-type-change", formName: "Premises", column: "Where", controlType: current },
    ]);
  });

  it("allows a change of a column to its own current composite type", () => {
    const target = setWithPages([question("Premises", "MultiPage", [column("Where", "Address")])]);
    expect(problems({ op: "update-column", formName: "Premises", column: "Where", field: "controlType", value: "address" }, target)).toEqual([]);
  });

  it("allows a change of a TableControl column to its own current type, which the list does not hold", () => {
    // Core saves a YesNo column as Radio (QuestionSetSerializerService.cs:1155-1169), also in a TableControl.
    const target = setWithPages([question("Stock", "TableControl", [{ ...column("Insured", "Radio"), options: YES_NO }])]);
    expect(problems({ op: "update-column", formName: "Stock", column: "Insured", field: "controlType", value: "radio" }, target)).toEqual([]);
    expect(problems({ op: "update-column", formName: "Stock", column: "Insured", field: "controlType", value: "Text" }, target)).toEqual([]);
    expect(problems({ op: "update-column", formName: "Stock", column: "Insured", field: "controlType", value: "YesNoDropDown" }, target)).toEqual([]);
  });

  it("finds a text change to a column with no form name", () => {
    expect(columnProblems({ op: "update-column", formName: "Premises", column: " ", field: "text", value: "New" })).toEqual([
      { kind: "column-text-no-form-name", formName: "Premises", column: " " },
    ]);
    // Another field of the same column has no such problem.
    expect(columnProblems({ op: "update-column", formName: "Premises", column: " ", field: "helpText", value: "Help" })).toEqual([]);
  });
});
