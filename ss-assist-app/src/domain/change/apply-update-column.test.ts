import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet, TableColumn } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import { compareReadBack } from "./read-back";
import type { UpdateColumn } from "./one-change";

// The update-column op. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 3. All names and values are
// synthetic.

const YES_NO = [
  { key: "Yes", value: "Yes" },
  { key: "No", value: "No" },
];

function yesNoColumn(formName: string | null): TableColumn {
  return { ...column(formName, "Radio"), text: `${formName ?? "No name"} text`, options: YES_NO };
}

// Page 1: a MultiPage Premises with the columns Sprinklers (Radio Yes/No) and Address (Text).
// Page 2: a TableControl Stock with the columns Item (Text) and Insured (Radio Yes/No).
function set(): QuestionSet {
  return setWithPages(
    [question("Premises", "MultiPage", [yesNoColumn("Sprinklers"), column("Address", "Text")])],
    [question("Stock", "TableControl", [column("Item", "Text"), yesNoColumn("Insured")])],
  );
}

function columnOf(target: QuestionSet, page: number, name: string): TableColumn {
  const found = target.questionPages[page].questions[0].columns.find((item) => item.formName === name);
  if (found === undefined) throw new Error("The column is not in the set.");
  return found;
}

function applied(change: UpdateColumn, target = set()): QuestionSet {
  const result = applyChange(target, change);
  if (!result.ok) throw new Error(`The change does not apply: ${JSON.stringify(result.problems)}`);
  return result.set;
}

describe("applyChange: update-column", () => {
  it.each<[string, number, string, string]>([
    ["a MultiPage", 0, "Premises", "Sprinklers"],
    ["a TableControl", 1, "Stock", "Insured"],
  ])("changes a Radio Yes/No column of %s to Text and clears its options", (_kind, page, formName, name) => {
    const before = set();
    const after = applied({ op: "update-column", formName, column: name, field: "controlType", value: "text" }, before);
    expect(columnOf(after, page, name)).toEqual({ ...columnOf(before, page, name), controlType: "Text", options: [] });
    // The other column and the input set stay the same.
    expect(after.questionPages[page].questions[0].columns.filter((item) => item.formName !== name)).toEqual(
      before.questionPages[page].questions[0].columns.filter((item) => item.formName !== name),
    );
    expect(columnOf(before, page, name).options).toEqual(YES_NO);
  });

  it("keeps the options on a type change that is not to Text", () => {
    const after = applied({ op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "DropDown" });
    expect(columnOf(after, 0, "Sprinklers")).toMatchObject({ controlType: "DropDown", options: YES_NO });
  });

  it("removes the lookup of a column that changes to a type that is not a lookup type", () => {
    const lookupColumn = { ...column("Make", "FileLookup"), fileLookup: "41" };
    const target = setWithPages([question("Vehicles", "TableControl", [lookupColumn])]);
    const after = applied({ op: "update-column", formName: "Vehicles", column: "Make", field: "controlType", value: "Text" }, target);
    expect(columnOf(after, 0, "Make").controlType).toBe("Text");
    expect(columnOf(after, 0, "Make")).not.toHaveProperty("fileLookup");
  });

  it.each<[string, number, string, string]>([
    ["a MultiPage", 0, "Premises", "Address"],
    ["a TableControl", 1, "Stock", "Item"],
  ])("changes the text of a column of %s, and the form name stays the same", (_kind, page, formName, name) => {
    const after = applied({ op: "update-column", formName, column: name, field: "text", value: "New column text" });
    expect(columnOf(after, page, name)).toMatchObject({ formName: name, text: "New column text" });
  });

  it.each<[UpdateColumn["field"], unknown]>([
    ["helpText", "New help"],
    ["infoText", "New info"],
    ["required", true],
    ["showOnFirstPremiumQuote", false],
    ["showOnMtaQuote", false],
    ["showOnRenewalQuote", false],
  ])("sets the column field %s", (field, value) => {
    const before = set();
    const change = { op: "update-column", formName: "Stock", column: "Item", field, value } as UpdateColumn;
    const after = applied(change, before);
    expect(columnOf(after, 1, "Item")).toEqual({ ...columnOf(before, 1, "Item"), [field]: value });
  });

  it("gives a set that parses after a JSON round trip", () => {
    const after = applied({ op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text" });
    expect(parseQuestionSet(JSON.parse(JSON.stringify(after)))).toEqual({ ok: true, set: after });
  });

  // Task 4 adds a column level to the diff and the read-back. Until then, both must take a column change.
  // Slice 2a Task 4: the diff gives one entry for each changed field of the column.
  it("gives one diff entry for each changed field of the column, and a read-back of the same set passes", () => {
    const before = set();
    const after = applied({ op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text" }, before);
    expect(diffSets(before, after).map((entry) => [entry.kind, entry.path.level, entry.path.formName, entry.path.column, entry.path.field])).toEqual([
      ["changed", "column", "Premises", "Sprinklers", "controlType"],
      ["changed", "column", "Premises", "Sprinklers", "options"],
    ]);
    expect(compareReadBack(after, JSON.parse(JSON.stringify(after)))).toMatchObject({ matches: true, rows: [] });
  });

  it("returns the problems and no set for a column that does not exist", () => {
    expect(applyChange(set(), { op: "update-column", formName: "Premises", column: "Missing", field: "required", value: true })).toEqual({
      ok: false,
      problems: [{ kind: "column-not-found", formName: "Premises", column: "Missing" }],
    });
  });
});

// Nic, 2026-12-04, replacing review point O3: a change to a type that does not use options clears the options, for
// questions and columns. A change between option types keeps them.
describe("applyChange: the options on a control type change", () => {
  it.each(["Number", "Money", "TextArea", "DatePicker", "Hidden"])("clears the options of a question and a column that change to %s", (value) => {
    const target = setWithPages([
      { ...question("HasAlarm", "Radio"), options: YES_NO },
      question("Rows", "MultiPage", [yesNoColumn("Sprinklers")]),
    ]);
    const asked = applyChange(target, { op: "update-question", formName: "HasAlarm", field: "controlType", value });
    if (!asked.ok) throw new Error("The question change does not apply.");
    expect(asked.set.questionPages[0].questions[0].options).toEqual([]);
    const after = applied({ op: "update-column", formName: "Rows", column: "Sprinklers", field: "controlType", value }, target);
    expect(after.questionPages[0].questions[1].columns[0].options).toEqual([]);
  });

  it.each(["DropDown", "CheckBox", "YesNo", "YesNoDropDown"])("keeps the options of a question and a column that change from Radio to %s", (value) => {
    const target = setWithPages([
      { ...question("HasAlarm", "Radio"), options: YES_NO },
      question("Rows", "MultiPage", [yesNoColumn("Sprinklers")]),
    ]);
    const asked = applyChange(target, { op: "update-question", formName: "HasAlarm", field: "controlType", value });
    if (!asked.ok) throw new Error("The question change does not apply.");
    expect(asked.set.questionPages[0].questions[0].options).toEqual(YES_NO);
    const after = applied({ op: "update-column", formName: "Rows", column: "Sprinklers", field: "controlType", value }, target);
    expect(after.questionPages[0].questions[1].columns[0].options).toEqual(YES_NO);
  });

  it("keeps the options of a column that changes from DropDown to Radio", () => {
    const target = setWithPages([question("Rows", "MultiPage", [{ ...yesNoColumn("Choice"), controlType: "DropDown" }])]);
    const after = applied({ op: "update-column", formName: "Rows", column: "Choice", field: "controlType", value: "Radio" }, target);
    expect(after.questionPages[0].questions[0].columns[0]).toMatchObject({ controlType: "Radio", options: YES_NO });
  });
});

describe("applyChange: update-question to Text", () => {
  it("clears the options of a question that changes to Text", () => {
    const target = setWithPages([{ ...question("HasAlarm", "Radio"), options: YES_NO }]);
    const result = applyChange(target, { op: "update-question", formName: "HasAlarm", field: "controlType", value: "Text" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0]).toMatchObject({ controlType: "Text", options: [] });
  });
});
