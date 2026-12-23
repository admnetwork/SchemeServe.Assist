import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { OPS, newColumnTypes, parseAddTable, parseOneChange, type AddTable, type NewTableColumn } from "./one-change";
import { ONE_CHANGE_SCHEMA, addTableVariants } from "./one-change-schema";

// The add of a TableControl or a MultiPage question with its columns (slice 11 Task 26). Only a specification build
// uses it. All values are synthetic.

const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

function newColumn(formName: string, controlType = "Text", overrides: Partial<NewTableColumn> = {}): NewTableColumn {
  return { formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], ...FLAGS, ...overrides };
}

const COLUMNS = [newColumn("Site", "Address"), newColumn("Value", "Money", { required: true })];

function addTable(overrides: Partial<AddTable["question"]> = {}, place: Partial<AddTable> = {}): AddTable {
  const table = { formName: "Sites", controlType: "MultiPage", text: "Sites", required: false, ...FLAGS, keyColumn: "Site", linkText: "Add another site", rowLimit: 10, columns: COLUMNS };
  return { op: "add-table", page: "Page1", after: "Alpha", question: { ...table, ...overrides }, ...place };
}

function base(): QuestionSet {
  return setWithPages([question("Alpha"), question("Beta")]);
}

function problemsOf(change: AddTable, set = base()) {
  const result = applyChange(set, change);
  return result.ok ? [] : result.problems;
}

describe("applyChange: add-table", () => {
  it("adds the question after the named question, with its columns in Core's read form and one key question", () => {
    const set = base();
    const copy = structuredClone(set);
    const result = applyChange(set, addTable());
    if (!result.ok) throw new Error("The change does not apply.");
    expect(set).toEqual(copy);
    const { questions } = result.set.questionPages[0]!;
    expect(questions.map((item) => item.formName)).toEqual(["Alpha", "Sites", "Beta"]);
    expect(questions[1]).toMatchObject({ controlType: "MultiPage", text: "Sites", linkText: "Add another site", maxPageLimit: 10, group: "Standard", options: [], ...FLAGS });
    expect(questions[1]!.columns).toEqual([
      {
        key: true,
        formName: "Site",
        required: false,
        resetIfHidden: false,
        sum: false,
        excludeValueFromMatrixPageRow: true,
        controlType: "Address",
        defaultTime: "00:00:00",
        options: [],
        text: "Synthetic Site",
        ...FLAGS,
        cancellationCalculation: "ProRata",
        uploadTypes: "",
        reOrdered: false,
      },
      expect.objectContaining({ formName: "Value", controlType: "Money", required: true }),
    ]);
    expect(questions[1]!.columns[1]).not.toHaveProperty("key");
  });

  it("adds a TableControl, and keeps the options and the quote-type flags of a column", () => {
    const options = [{ key: "Fire", value: "Fire" }];
    const columns = [newColumn("Type", "DropDown", { options, showOnRenewalQuote: false })];
    const result = applyChange(base(), addTable({ controlType: "TableControl", keyColumn: "Type", columns }));
    if (!result.ok) throw new Error("The change does not apply.");
    const table = result.set.questionPages[0]!.questions[1]!;
    expect(table.controlType).toBe("TableControl");
    expect(table.columns[0]).toMatchObject({ key: true, options, showOnMtaQuote: true, showOnRenewalQuote: false });
  });

  it.each(["MultiPage", "TableControl", "TotalLoad"])("refuses a %s column in a MultiPage", (controlType) => {
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Inner", controlType)] }))).toEqual([
      { kind: "new-column-type-not-allowed", formName: "Sites", column: "Inner", controlType, parentType: "MultiPage" },
    ]);
  });

  it.each(["Radio", "Address", "CheckBox"])("refuses a %s column in a TableControl, which a MultiPage permits", (controlType) => {
    const options = controlType === "Radio" ? [{ key: "Yes", value: "Yes" }] : [];
    const columns = [newColumn("Name"), newColumn("Other", controlType, { options })];
    expect(problemsOf(addTable({ controlType: "TableControl", keyColumn: "Name", columns }))).toEqual([
      { kind: "new-column-type-not-allowed", formName: "Sites", column: "Other", controlType, parentType: "TableControl" },
    ]);
    expect(problemsOf(addTable({ keyColumn: "Name", columns }))).toEqual([]);
  });

  it.each(["DataLookupCascade", "ApiCallback", "ePostcode_Address_Lookup", "PostcodePerilsData"])("refuses a %s column, which needs a lookup or a setting", (controlType) => {
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Other", controlType)] }))).toMatchObject([{ kind: "new-column-type-not-allowed", column: "Other" }]);
  });

  it("refuses a column with an unknown type, and a question that is not a table", () => {
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Other", "Colour")] }))).toEqual([{ kind: "unknown-control-type", controlType: "Colour" }]);
    expect(problemsOf(addTable({ controlType: "Text" }))).toEqual([{ kind: "control-type-not-allowed", formName: "Sites", controlType: "Text" }]);
  });

  it("refuses two columns whose names differ only in case, and the same name twice", () => {
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("VALUE")] }))).toEqual([{ kind: "name-case-only", formName: "Sites_VALUE", existing: "Sites_Value" }]);
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Value")] }))).toEqual([{ kind: "name-refused", formName: "Sites_Value" }]);
  });

  it("refuses a column name that another question of the set has, or that SchemeServe makes for a part", () => {
    const set = setWithPages([question("Alpha"), question("sites_value"), question("Sites_Site_County")]);
    expect(problemsOf(addTable(), set)).toEqual([
      { kind: "name-refused", formName: "Sites_Site_County" },
      { kind: "name-case-only", formName: "Sites_Value", existing: "sites_value" },
    ]);
    const table = setWithPages([question("Alpha"), question("sites", "MultiPage", [column("Other")])]);
    expect(problemsOf(addTable(), table)).toEqual([{ kind: "name-case-only", formName: "Sites", existing: "sites" }]);
  });

  it("refuses a reserved name and white space, for the question and for the full name of a column", () => {
    expect(problemsOf(addTable({ formName: "BrokerName" }))).toEqual([{ kind: "name-reserved", formName: "BrokerName" }]);
    expect(problemsOf(addTable({ formName: "ADGlass", columns: [...COLUMNS, newColumn("IfPresent")] }))).toEqual([{ kind: "name-reserved", formName: "ADGlass_IfPresent" }]);
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Year built")] }))).toEqual([{ kind: "name-has-whitespace", formName: "Sites_Year built" }]);
  });

  it("refuses options that a column cannot have, and a select column with no options", () => {
    const options = [{ key: "1", value: "Yes" }];
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Other", "Text", { options })] }))).toEqual([{ kind: "field-not-allowed", formName: "Sites_Other", field: "options" }]);
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Other", "Radio")] }))).toEqual([{ kind: "new-column-no-options", formName: "Sites", column: "Other", controlType: "Radio" }]);
    expect(problemsOf(addTable({ columns: [...COLUMNS, newColumn("Other", "Radio", { options: [...options, { key: "1", value: "No" }] })] }))).toEqual([
      { kind: "option-key-repeated", formName: "Sites_Other", key: "1" },
    ]);
  });

  it("refuses a table with no column that takes an answer, and a key that is not one", () => {
    expect(problemsOf(addTable({ columns: [] }))).toEqual([{ kind: "table-no-columns", formName: "Sites" }]);
    expect(problemsOf(addTable({ keyColumn: "Heading", columns: [newColumn("Heading", "Title")] }))).toEqual([{ kind: "table-no-columns", formName: "Sites" }]);
    expect(problemsOf(addTable({ keyColumn: "site" }))).toEqual([{ kind: "key-column-not-found", formName: "Sites", column: "site" }]);
    expect(problemsOf(addTable({ keyColumn: "Heading", columns: [...COLUMNS, newColumn("Heading", "Title")] }))).toEqual([{ kind: "key-column-not-found", formName: "Sites", column: "Heading" }]);
  });

  it.each([
    ["MultiPage", 2_147_483_647],
    ["TableControl", 200],
  ])("allows a row limit of a %s from 1 to %i only", (controlType, max) => {
    const table = (rowLimit: number) => addTable({ controlType, keyColumn: "Name", columns: [newColumn("Name")], rowLimit });
    for (const rowLimit of [1, max]) expect(problemsOf(table(rowLimit))).toEqual([]);
    for (const rowLimit of [0, -1, 1.5, max + 1]) expect(problemsOf(table(rowLimit))).toEqual([{ kind: "row-limit-not-allowed", formName: "Sites", max }]);
  });

  it("refuses a name of the calculation page that Core adds when the set has none", () => {
    expect(problemsOf(addTable({ formName: "TotalPremiumNet" }))).toEqual([{ kind: "name-refused", formName: "TotalPremiumNet" }]);
    expect(problemsOf(addTable({ formName: "Totalpremiumnet" }))).toEqual([{ kind: "name-case-only", formName: "Totalpremiumnet", existing: "TotalPremiumNet" }]);
  });

  it("refuses a place that does not exist", () => {
    expect(problemsOf(addTable({}, { page: "Page9" }))).toEqual([{ kind: "page-not-found", page: "Page9" }]);
    expect(problemsOf(addTable({}, { after: "Gamma" }))).toEqual([{ kind: "after-not-on-page", page: "Page1", after: "Gamma" }]);
  });
});

describe("parseAddTable", () => {
  it("reads the change, with null for a key question, a link text, and a row limit that the source does not give", () => {
    const change = addTable();
    expect(parseAddTable(change)).toEqual({ ok: true, change });
    const open = { ...change, question: { ...change.question, keyColumn: null, linkText: null, rowLimit: null } };
    expect(parseAddTable(open)).toEqual({ ok: true, change: open });
  });

  it.each([
    ["no columns list", { columns: undefined }],
    ["a column that is not an object", { columns: ["Site"] }],
    ["a column with a lookup", { columns: [{ ...COLUMNS[0], fileLookup: "12" }] }],
    ["a column with columns of its own", { columns: [{ ...COLUMNS[0], columns: [] }] }],
    ["an empty key question", { keyColumn: "" }],
    ["a blank link text", { linkText: " " }],
    ["a row limit that is text", { rowLimit: "10" }],
    ["a missing row limit", { rowLimit: undefined }],
    ["options of its own", { options: [] }],
  ])("refuses %s", (_name, overrides) => {
    const change = addTable();
    expect(parseAddTable({ ...change, question: { ...change.question, ...overrides } }).ok).toBe(false);
  });
});

describe("the chat of slice 2", () => {
  it("still adds a question whose name differs only in case from a column", () => {
    const set = setWithPages([question("Alpha"), question("Sites", "MultiPage", [column("Name")])]);
    const change = { op: "add-question" as const, page: "Page1", after: null, question: { formName: "sites_name", controlType: "Text", text: "Name", required: false } };
    expect(applyChange(set, change).ok).toBe(true);
  });

  it("does not offer add-table to the model, and does not read it", () => {
    expect(OPS).not.toContain("add-table");
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).not.toContain("add-table");
    expect(parseOneChange(addTable()).ok).toBe(false);
  });
});

describe("addTableVariants", () => {
  type Node = { type?: string; anyOf?: Node[]; enum?: string[]; items?: Node; properties?: Record<string, Node>; required?: string[] };
  const variants = addTableVariants({ sectionId: { type: "string" } }) as Node[];

  it("has one variant for each table type, with the column types that a new column of it can have", () => {
    const types = variants.map((variant) => {
      const { controlType, columns } = variant.properties!.question!.properties!;
      return [controlType!.enum, columns!.items!.properties!.controlType!.enum];
    });
    expect(types).toEqual([[["MultiPage"], newColumnTypes("MultiPage")], [["TableControl"], newColumnTypes("TableControl")]]);
    expect(newColumnTypes("MultiPage")).toContain("Address");
    expect(newColumnTypes("TableControl")).not.toContain("Radio");
  });

  it("allows null for each setting that the source can leave open", () => {
    for (const variant of variants) {
      const { keyColumn, linkText, rowLimit } = variant.properties!.question!.properties!;
      const types = [keyColumn, linkText, rowLimit].map((node) => node!.anyOf?.map(({ type }) => type));
      expect(types).toEqual([["string", "null"], ["string", "null"], ["integer", "null"]]);
    }
  });

  it("puts the extra fields first in each column, and requires them", () => {
    for (const variant of variants) {
      const item = variant.properties!.question!.properties!.columns!.items!;
      expect(Object.keys(item.properties!)[0]).toBe("sectionId");
      expect(item.required).toEqual(Object.keys(item.properties!));
    }
  });
});
