import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { Question, TableColumn } from "../question-set/types";
import { COVERAGE_REASON, findMatches, kindLabel, planCoverage, requestKinds, requestTarget } from "./coverage";
import type { OneChange } from "./one-change";

// Coverage of a request kind. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 1.
// All names and values are synthetic.

const YES_NO_OPTIONS = [
  { key: "Yes", value: "Yes" },
  { key: "No", value: "No" },
];

function yesNoQuestion(formName: string): Question {
  return { ...question(formName, "Radio"), options: YES_NO_OPTIONS };
}

function yesNoColumn(formName: string | null): TableColumn {
  return { ...column(formName, "Radio"), options: YES_NO_OPTIONS };
}

// Page 1: a Yes/No question, a Text question, a YesNo question, a Radio with other options, and a DropDown.
// Page 2: a MultiPage with a Yes/No column and a Text column, and a TableControl with a YesNo column.
function set() {
  return setWithPages(
    [
      yesNoQuestion("HasAlarm"),
      question("ShopName", "Text"),
      question("HasSafe", "YesNo"),
      { ...question("Colour", "Radio"), options: [{ key: "R", value: "Red" }, { key: "B", value: "Blue" }] },
      { ...question("ShopType", "DropDown"), options: [{ key: "A", value: "Retail" }] },
    ],
    [
      question("Premises", "MultiPage", [yesNoColumn("Sprinklers"), column("Address", "Text")]),
      question("Stock", "TableControl", [column("Item", "Text"), column("Insured", "YesNo")]),
    ],
  );
}

function update(formName: string): OneChange {
  return { op: "update-question", formName, field: "controlType", value: "Text" };
}

describe("requestKinds", () => {
  it.each([
    "Change all Yes/No to Text",
    "change all yes/no questions to text",
    "Make every Yes/No question optional",
    "Each YesNo question needs help text",
    "all yes no fields to Text",
    "Change all of the Yes/No questions to Text",
  ])("reads Yes/No from %s", (request) => {
    expect(requestKinds(request)).toEqual([{ kind: "yes-no" }]);
  });

  it.each<[string, string]>([
    ["Change all Dropdown questions to Radio", "DropDown"],
    ["Make every Text question required", "Text"],
    ["each TextArea field gets help text", "TextArea"],
    ["Change all DatePicker columns to Text", "DatePicker"],
    ["Make all questions of type Money optional", "Money"],
  ])("reads the control type from %s", (request, controlType) => {
    expect(requestKinds(request)).toEqual([{ kind: "control-type", controlType }]);
  });

  it("reads two kinds once each, in the order of the request", () => {
    expect(requestKinds("Change all Yes/No questions and all Dropdown questions, and every yes/no column")).toEqual([
      { kind: "yes-no" },
      { kind: "control-type", controlType: "DropDown" },
    ]);
  });

  it.each([
    "Make the shop name optional.",
    "Change all text of ShopName to bold",
    "Add a question to all pages",
    "Change all Foo questions",
    "",
  ])("reads no kind from %s", (request) => {
    expect(requestKinds(request)).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["Change all Yes/No to Text", { kind: "control-type", controlType: "Text" }],
    ["change all yes/no questions to text", { kind: "control-type", controlType: "Text" }],
    ["Change all Dropdown questions to a Radio", { kind: "control-type", controlType: "Radio" }],
    ["Change every Radio question to Yes/No", { kind: "yes-no" }],
    ["Make every Yes/No question optional", undefined],
    ["Add help text to all Yes/No questions", undefined],
    ["Set the help text of all Yes/No questions to Fire cover", undefined],
    ["Change all Yes/No to Text, and all DropDown questions to Radio", undefined],
    // Review O1 of Task 3: two words join first, and a type word in lower case needs a noun or the end after it.
    ["Change all Yes/No to Text Area", { kind: "control-type", controlType: "TextArea" }],
    ["Change all Yes/No questions to Text Capitalized questions", { kind: "control-type", controlType: "TextCapitalized" }],
    ["Change all Yes/No questions to text questions", { kind: "control-type", controlType: "Text" }],
    ["Set the help text of all Yes/No questions to number only", undefined],
    ["Set the help text of all yes/no questions to text that says Fire", undefined],
  ])("reads the target type of %s", (request, target) => {
    expect(requestTarget(request)).toEqual(target);
  });

  it("names each kind in plain words", () => {
    expect(kindLabel({ kind: "yes-no" })).toBe("Yes/No");
    expect(kindLabel({ kind: "control-type", controlType: "DropDown" })).toBe("DropDown");
  });
});

describe("findMatches", () => {
  it("finds Yes/No questions and Yes/No columns of a MultiPage and a TableControl, in the order of the set", () => {
    expect(findMatches(set(), [{ kind: "yes-no" }]).map((match) => [match.level, match.name, match.pageId])).toEqual([
      ["question", "HasAlarm", "Page1"],
      ["question", "HasSafe", "Page1"],
      ["column", "Premises_Sprinklers", "Page2"],
      ["column", "Stock_Insured", "Page2"],
    ]);
  });

  it("gives each column its question and column form names", () => {
    const sprinklers = findMatches(set(), [{ kind: "yes-no" }])[2];
    expect(sprinklers).toEqual({
      level: "column",
      name: "Premises_Sprinklers",
      question: "Premises",
      column: "Sprinklers",
      pageId: "Page2",
      pageIndex: 1,
      questionIndex: 0,
      columnIndex: 0,
    });
  });

  it("finds a control type by name, the case ignored, in questions and columns", () => {
    expect(findMatches(set(), [{ kind: "control-type", controlType: "Text" }]).map((match) => match.name)).toEqual(["ShopName", "Premises_Address", "Stock_Item"]);
  });

  it("does not count a Radio with other options as Yes/No", () => {
    expect(findMatches(set(), [{ kind: "yes-no" }]).map((match) => match.name)).not.toContain("Colour");
  });

  it("matches the Yes and No values in any case and order", () => {
    const flipped = { ...question("Flipped", "radio"), options: [{ key: "n", value: "no" }, { key: "y", value: " YES " }] };
    expect(findMatches(setWithPages([flipped]), [{ kind: "yes-no" }]).map((match) => match.name)).toEqual(["Flipped"]);
  });

  // Nic, 2026-12-04. Core stores YesNoDropDown as a DropDown with Yes and No (QSA/BLL/QuestionSetSerializerService.cs:597-603,
  // :752-758), so Yes/No also matches YesNoDropDown and a DropDown with exactly the options Yes and No.
  it("matches YesNoDropDown and a DropDown with Yes and No as Yes/No, in questions and columns", () => {
    const dropDown = { ...question("DropYesNo", "DropDown"), options: [{ key: "no", value: "No" }, { key: "yes", value: "yes" }] };
    const otherDropDown = { ...question("DropOther", "DropDown"), options: [{ key: "Y", value: "Yes" }, { key: "M", value: "Maybe" }] };
    const table = question("Rows", "MultiPage", [
      { ...column("ColDrop", "DropDown"), options: YES_NO_OPTIONS },
      column("ColYesNoDrop", "YesNoDropDown"),
      { ...column("ColOther", "DropDown"), options: [{ key: "A", value: "A" }] },
    ]);
    const matches = findMatches(setWithPages([question("YesNoDrop", "YesNoDropDown"), dropDown, otherDropDown, table]), [{ kind: "yes-no" }]);
    expect(matches.map((match) => match.name)).toEqual(["YesNoDrop", "DropYesNo", "Rows_ColDrop", "Rows_ColYesNoDrop"]);
  });

  it("does not list the columns of a question that is not multi-row", () => {
    const odd = question("Odd", "Text", [yesNoColumn("Hidden")]);
    expect(findMatches(setWithPages([odd]), [{ kind: "yes-no" }])).toEqual([]);
  });

  it("lists a question and a column with no form name, with no name", () => {
    const table = question(null, "MultiPage", [yesNoColumn(null), yesNoColumn("Named")]);
    const matches = findMatches(setWithPages([yesNoQuestion("Alpha"), { ...yesNoQuestion("x"), formName: null }], [table]), [{ kind: "yes-no" }]);
    expect(matches.map((match) => [match.level, match.name, match.question, match.column, match.questionIndex, match.columnIndex])).toEqual([
      ["question", "Alpha", "Alpha", null, 0, null],
      ["question", null, null, null, 1, null],
      ["column", null, null, null, 0, 0],
      ["column", null, null, "Named", 0, 1],
    ]);
  });

  it("lists a match once when two kinds match it", () => {
    const matches = findMatches(set(), [{ kind: "yes-no" }, { kind: "control-type", controlType: "Radio" }]);
    expect(matches.map((match) => match.name)).toEqual(["HasAlarm", "HasSafe", "Colour", "Premises_Sprinklers", "Stock_Insured"]);
  });
});

describe("planCoverage", () => {
  it("gives no coverage for a request with no kind", () => {
    expect(planCoverage(set(), "Make the shop name optional.", [update("ShopName")])).toBeUndefined();
  });

  it("covers every question match that the plan changes, and lists each column as not covered with the reason", () => {
    const statement = planCoverage(set(), "Change all Yes/No to Text", [update("HasAlarm"), update("HasSafe")]);
    expect(statement?.kinds).toEqual([{ kind: "yes-no" }]);
    expect(statement?.entries.map((entry) => [entry.name, entry.covered, entry.reason])).toEqual([
      ["HasAlarm", true, undefined],
      ["HasSafe", true, undefined],
      ["Premises_Sprinklers", false, COVERAGE_REASON.column],
      ["Stock_Insured", false, COVERAGE_REASON.column],
    ]);
    // Task 3: Assist can change a column, so the reason no longer says that it cannot.
    expect(COVERAGE_REASON.column).toBe("The planned changes do not change this column.");
  });

  // Plan Task 3: update-column names a column as "<question>_<column>".
  it("covers a column that an update-column of the plan changes", () => {
    const columnToText = (formName: string, column: string): OneChange => ({ op: "update-column", formName, column, field: "controlType", value: "Text" });
    const statement = planCoverage(set(), "Change all Yes/No to Text", [
      update("HasAlarm"),
      update("HasSafe"),
      columnToText("Premises", "Sprinklers"),
      columnToText("Stock", "Insured"),
    ]);
    expect(statement?.entries.map((entry) => [entry.name, entry.covered])).toEqual([
      ["HasAlarm", true],
      ["HasSafe", true],
      ["Premises_Sprinklers", true],
      ["Stock_Insured", true],
    ]);
  });

  // Review finding O1 of Task 1: a change that names a match but does not change its type must not hide a miss.
  it("covers a match only when a change sets its control type to the type that the request names", () => {
    const statement = planCoverage(set(), "Change all Yes/No to Text", [
      update("HasAlarm"),
      { op: "update-question", formName: "HasSafe", field: "helpText", value: "Help" },
      { op: "update-column", formName: "Premises", column: "Sprinklers", field: "required", value: true },
      { op: "update-column", formName: "Stock", column: "Insured", field: "controlType", value: "TextArea" },
    ]);
    expect(statement?.target).toEqual({ kind: "control-type", controlType: "Text" });
    expect(statement?.entries.map((entry) => [entry.name, entry.covered, entry.reason])).toEqual([
      ["HasAlarm", true, undefined],
      ["HasSafe", false, COVERAGE_REASON.typeNotChanged],
      ["Premises_Sprinklers", false, COVERAGE_REASON.typeNotChanged],
      ["Stock_Insured", false, COVERAGE_REASON.typeNotChanged],
    ]);
    expect(COVERAGE_REASON.typeNotChanged).toBe("A planned change names it, but does not change its control type as the request asks.");
  });

  it("covers a match that any change names when the request names no target type", () => {
    const statement = planCoverage(set(), "Make every Yes/No question optional", [
      { op: "update-question", formName: "HasAlarm", field: "required", value: false },
      { op: "update-column", formName: "Premises", column: "Sprinklers", field: "required", value: false },
    ]);
    expect(statement?.target).toBeUndefined();
    expect(statement?.entries.map((entry) => [entry.name, entry.covered])).toEqual([
      ["HasAlarm", true],
      ["HasSafe", false],
      ["Premises_Sprinklers", true],
      ["Stock_Insured", false],
    ]);
  });

  // Nit of the Task 1 review: the reason of a column names its question.
  it("gives a column of a question with no form name its own reason", () => {
    const table = question(null, "MultiPage", [yesNoColumn("Named")]);
    const statement = planCoverage(setWithPages([table]), "all Yes/No", []);
    expect(statement?.entries.map((entry) => [entry.covered, entry.reason])).toEqual([[false, COVERAGE_REASON.columnQuestionNoFormName]]);
    expect(COVERAGE_REASON.columnQuestionNoFormName).toBe("Its question has no form name.");
  });

  it("covers all when the request matches questions only and the plan changes each", () => {
    const statement = planCoverage(set(), "Make every DropDown question required", [
      { op: "update-question", formName: "ShopType", field: "required", value: true },
    ]);
    expect(statement?.entries).toEqual([
      { level: "question", name: "ShopType", question: "ShopType", column: null, pageId: "Page1", pageIndex: 0, questionIndex: 4, columnIndex: null, covered: true },
    ]);
  });

  it("lists a question that the plan does not change as not covered, with the reason", () => {
    const statement = planCoverage(set(), "Change all Yes/No to Text", [update("HasAlarm")]);
    const safe = statement?.entries.find((entry) => entry.name === "HasSafe");
    expect(safe).toMatchObject({ covered: false, reason: COVERAGE_REASON.question });
  });

  it("counts option and remove changes as changes to the question, and a duplicate as no change", () => {
    const statement = planCoverage(set(), "every Yes/No question", [
      { op: "add-option", formName: "HasAlarm", option: { key: "M", value: "Maybe" } },
      { op: "duplicate", formName: "HasSafe", reason: "It exists." },
    ]);
    expect(statement?.entries.slice(0, 2).map((entry) => entry.covered)).toEqual([true, false]);
  });

  it("lists every match when the plan has no change, so a model claim of none hides nothing", () => {
    const statement = planCoverage(set(), "Change all Yes/No to Text", []);
    expect(statement?.entries.map((entry) => entry.name)).toEqual(["HasAlarm", "HasSafe", "Premises_Sprinklers", "Stock_Insured"]);
    expect(statement?.entries.every((entry) => !entry.covered)).toBe(true);
  });

  it("lists a match with no form name as not covered, with its own reason", () => {
    const table = question("Premises", "MultiPage", [yesNoColumn(null)]);
    const statement = planCoverage(setWithPages([{ ...yesNoQuestion("x"), formName: null }], [table]), "all Yes/No", []);
    expect(statement?.entries.map((entry) => [entry.covered, entry.reason])).toEqual([
      [false, COVERAGE_REASON.questionNoFormName],
      [false, COVERAGE_REASON.columnNoFormName],
    ]);
    expect(COVERAGE_REASON.questionNoFormName).toBe("This question has no form name.");
    expect(COVERAGE_REASON.columnNoFormName).toBe("This column has no form name.");
  });

  it("gives a statement with no entries when nothing in the set matches", () => {
    expect(planCoverage(set(), "Change all Money questions to Number", [])).toEqual({
      kinds: [{ kind: "control-type", controlType: "Money" }],
      target: { kind: "control-type", controlType: "Number" },
      entries: [],
    });
  });
});
