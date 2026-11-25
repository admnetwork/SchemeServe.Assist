import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { newNameCollisions } from "./name-collisions";

function refused(set: QuestionSet, name: string, controlType: string) {
  return newNameCollisions(buildNameIndex(set), name, controlType).map(({ name: collided, pass, existing }) => ({
    name: collided,
    pass,
    existing: existing.name,
    kind: existing.kind,
  }));
}

describe("newNameCollisions", () => {
  it("accepts an Address question A_B beside a Table A with the column B_AddressLine1, as Core does", () => {
    // Core accepts this set. The save check skips the column of a Table, and the serializer skips generated names.
    const set = setWithPages([question("A", "Table", [column("B_AddressLine1")])]);
    expect(buildNameIndex(set).byName.has("A_B_AddressLine1")).toBe(true);
    expect(refused(set, "A_B", "Address")).toEqual([]);
  });

  it("accepts a Table A with the column B_AddressLine1 beside an Address question A_B in the index", () => {
    const set = setWithPages([question("A_B", "Address"), question("A", "Table", [column("B_AddressLine1")])]);
    expect(buildNameIndex(set).byName.get("A_B_AddressLine1")).toHaveLength(2);
    expect(refused(set, "C", "Text")).toEqual([]);
  });

  it("refuses a name that equals a question name", () => {
    const set = setWithPages([question("Alpha")]);
    expect(refused(set, "Alpha", "Text")).toEqual([
      { name: "Alpha", pass: "save-check", existing: "Alpha", kind: "question" },
      { name: "Alpha", pass: "serializer", existing: "Alpha", kind: "question" },
    ]);
  });

  it("accepts a name that differs only in case, because Core's match is case-sensitive", () => {
    expect(refused(setWithPages([question("Alpha")]), "alpha", "Text")).toEqual([]);
  });

  it("refuses a name that equals a name that Core generates", () => {
    const set = setWithPages([question("A_B", "Address")]);
    expect(refused(set, "A_B_AddressLine1", "Text")).toEqual([
      { name: "A_B_AddressLine1", pass: "save-check", existing: "A_B_AddressLine1", kind: "composite" },
    ]);
  });

  it("refuses a composite question whose generated name equals a question name", () => {
    const set = setWithPages([question("Site_Postcode")]);
    expect(refused(set, "Site", "Address")).toEqual([
      { name: "Site_Postcode", pass: "save-check", existing: "Site_Postcode", kind: "question" },
    ]);
  });

  it("refuses a name that equals a column name of a Table only in the serializer pass", () => {
    const set = setWithPages([question("A", "Table", [column("C")])]);
    expect(refused(set, "A_C", "Text")).toEqual([{ name: "A_C", pass: "serializer", existing: "A_C", kind: "column" }]);
  });

  it("refuses a name that equals a column name of a multi-row question in both passes", () => {
    const set = setWithPages([question("Grid", "TableControl", [column("Row")])]);
    expect(refused(set, "Grid_Row", "Text")).toEqual([
      { name: "Grid_Row", pass: "save-check", existing: "Grid_Row", kind: "column" },
      { name: "Grid_Row", pass: "serializer", existing: "Grid_Row", kind: "column" },
    ]);
  });

  it("checks a new TableControl name like any other question name, because it has no generated names", () => {
    const set = setWithPages([question("Alpha"), question("Grid", "TableControl", [column("Row")])]);
    expect(refused(set, "Rows", "TableControl")).toEqual([]);
    expect(refused(set, "Alpha", "TableControl")).toEqual([
      { name: "Alpha", pass: "save-check", existing: "Alpha", kind: "question" },
      { name: "Alpha", pass: "serializer", existing: "Alpha", kind: "question" },
    ]);
  });

  it("refuses a name of the calculation page that the serializer adds when the set has no calculation page", () => {
    const set = setWithPages([question("Alpha")]);
    expect(refused(set, "TotalPremium", "Money")).toEqual([
      { name: "TotalPremium", pass: "serializer", existing: "TotalPremium", kind: "question" },
    ]);
  });

  it("accepts a name of the calculation page when the set has a calculation page without that name", () => {
    const set = setWithPages([question("Alpha")]);
    const withPage = { ...set, questionPages: [...set.questionPages, { ...set.questionPages[0], questionPageId: "PageCalculation", questions: [] }] };
    expect(refused(withPage, "TotalPremium", "Money")).toEqual([]);
  });
});
