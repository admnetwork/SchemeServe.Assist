import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange, newColumn as buildColumn } from "./apply";
import { OPS, newColumnTypes, parseAddColumns, parseOneChange, type AddColumns, type NewTableColumn } from "./one-change";
import { ONE_CHANGE_SCHEMA, addColumnsVariant } from "./one-change-schema";

// The add of columns to a table that exists (slice 11 Task 28). Only a specification build uses it. All values are
// synthetic.

const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

function newColumn(formName: string, controlType = "Text", overrides: Partial<NewTableColumn> = {}): NewTableColumn {
  return { formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], ...FLAGS, ...overrides };
}

function addColumns(columns: NewTableColumn[], overrides: Partial<AddColumns> = {}): AddColumns {
  return { op: "add-columns", formName: "Sites", after: "Value", columns, ...overrides };
}

function base(controlType = "MultiPage"): QuestionSet {
  return setWithPages([question("Alpha"), question("Sites", controlType, [column("Name"), column("Value")])]);
}

function problemsOf(change: AddColumns, set = base()) {
  const result = applyChange(set, change);
  return result.ok ? [] : result.problems;
}

describe("applyChange: add-columns", () => {
  it("adds the columns after the named column, in Core's read form, and never changes the input", () => {
    const set = base();
    const copy = structuredClone(set);
    const result = applyChange(set, addColumns([newColumn("Site", "Address"), newColumn("Floors", "Number")], { after: "Name" }));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(set).toEqual(copy);
    const { columns } = result.set.questionPages[0]!.questions[1]!;
    expect(columns.map((item) => item.formName)).toEqual(["Name", "Site", "Floors", "Value"]);
    expect(columns[1]).toMatchObject({ controlType: "Address", excludeValueFromMatrixPageRow: true, cancellationCalculation: "ProRata", options: [], ...FLAGS });
    expect(columns[1]).not.toHaveProperty("key");
  });

  it("adds the columns after the last column", () => {
    const result = applyChange(base(), addColumns([newColumn("Site")], { after: "Value" }));
    expect(result.ok && result.set.questionPages[0]!.questions[1]!.columns.map((item) => item.formName)).toEqual(["Name", "Value", "Site"]);
  });

  it("leaves a column out of the matrix row when it shows on one quote type, and not when it shows on none", () => {
    const hidden = { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false };
    for (const flag of ["showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"]) {
      expect(buildColumn({ ...newColumn("Site"), ...hidden, [flag]: true })).toHaveProperty("excludeValueFromMatrixPageRow", true);
    }
    expect(buildColumn({ ...newColumn("Site"), ...hidden })).not.toHaveProperty("excludeValueFromMatrixPageRow");
  });

  it("keeps the lookup id of a column that has one", () => {
    expect(buildColumn({ ...newColumn("Trade", "FileLookup"), fileLookup: "77" })).toHaveProperty("fileLookup", "77");
    expect(buildColumn(newColumn("Site"))).not.toHaveProperty("fileLookup");
  });

  it("adds the columns at the start for null", () => {
    const result = applyChange(base(), addColumns([newColumn("Site")], { after: null }));
    expect(result.ok && result.set.questionPages[0]!.questions[1]!.columns.map((item) => item.formName)).toEqual(["Site", "Name", "Value"]);
  });

  it("refuses a question that does not exist, a question that is not a table, no column, and an unknown place", () => {
    const columns = [newColumn("Site")];
    expect(problemsOf(addColumns(columns, { formName: "Other" }))).toEqual([{ kind: "question-not-found", formName: "Other" }]);
    expect(problemsOf(addColumns(columns, { formName: "Alpha" }))).toEqual([{ kind: "not-a-table", formName: "Alpha" }]);
    expect(problemsOf(addColumns([]))).toEqual([{ kind: "no-new-columns", formName: "Sites" }]);
    expect(problemsOf(addColumns(columns, { after: "Gamma" }))).toEqual([{ kind: "column-not-found", formName: "Sites", column: "Gamma" }]);
  });

  it("uses the name rules of a new table", () => {
    expect(problemsOf(addColumns([newColumn("Name"), newColumn("VALUE"), newColumn("Year built"), newColumn("Site"), newColumn("Site")]))).toEqual([
      { kind: "name-refused", formName: "Sites_Name" },
      { kind: "name-case-only", formName: "Sites_VALUE", existing: "Sites_Value" },
      { kind: "name-has-whitespace", formName: "Sites_Year built" },
      { kind: "name-refused", formName: "Sites_Site" },
    ]);
    const set = setWithPages([question("Sites_Site_County"), question("Sites", "MultiPage", [column("Value")]), question("ADGlass", "MultiPage", [column("Name")])]);
    expect(problemsOf(addColumns([newColumn("Site", "Address")]), set)).toEqual([{ kind: "name-refused", formName: "Sites_Site_County" }]);
    expect(problemsOf(addColumns([newColumn("IfPresent")], { formName: "ADGlass", after: null }), set)).toEqual([{ kind: "name-reserved", formName: "ADGlass_IfPresent" }]);
  });

  it("uses the type and option rules of the table", () => {
    const radio = newColumn("Wall", "Radio", { options: [{ key: "1", value: "Brick" }] });
    expect(problemsOf(addColumns([radio]))).toEqual([]);
    expect(problemsOf(addColumns([radio]), base("TableControl"))).toEqual([{ kind: "new-column-type-not-allowed", formName: "Sites", column: "Wall", controlType: "Radio", parentType: "TableControl" }]);
    expect(problemsOf(addColumns([newColumn("Wall", "Radio")]))).toEqual([{ kind: "new-column-no-options", formName: "Sites", column: "Wall", controlType: "Radio" }]);
  });
});

describe("parseAddColumns", () => {
  it("reads the change", () => {
    const change = addColumns([newColumn("Site")]);
    expect(parseAddColumns(change)).toEqual({ ok: true, change });
  });

  it.each([
    ["no columns list", { columns: undefined }],
    ["a column with a lookup", { columns: [{ ...newColumn("Site"), fileLookup: "12" }] }],
    ["an empty form name", { formName: "" }],
    ["an extra field", { page: "Page1" }],
    ["another op", { op: "add-table" }],
  ])("refuses %s", (_name, overrides) => {
    expect(parseAddColumns({ ...addColumns([newColumn("Site")]), ...overrides }).ok).toBe(false);
  });
});

describe("the chat of slice 2", () => {
  it("does not offer add-columns to the model, and does not read it", () => {
    expect(OPS).not.toContain("add-columns");
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).not.toContain("add-columns");
    expect(parseOneChange(addColumns([newColumn("Site")])).ok).toBe(false);
  });
});

describe("addColumnsVariant", () => {
  it("has the column types of a MultiPage, which include those of a TableControl", () => {
    const variant = addColumnsVariant() as { properties: { columns: { items: { properties: { controlType: { enum: string[] } } } } } };
    const types = variant.properties.columns.items.properties.controlType.enum;
    expect(types).toEqual(newColumnTypes("MultiPage"));
    for (const type of newColumnTypes("TableControl")) expect(types).toContain(type);
  });
});
