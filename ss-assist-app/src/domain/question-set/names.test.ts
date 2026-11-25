import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import { buildNameIndex, formNames, type NameEntry } from "./names";

function brief(entry: NameEntry): [string, string, number, number, number | null] {
  return [entry.name, entry.kind, entry.pageIndex, entry.questionIndex, entry.columnIndex];
}

describe("buildNameIndex", () => {
  it("lists each question name and each <question>_<column> name with its page and position", () => {
    const index = buildNameIndex(validSet());
    expect(index.entries).toEqual([
      { name: "ShopName", kind: "question", pageId: "Page1", pageIndex: 0, questionIndex: 0, columnIndex: null, owner: null, suffix: null, multiRow: false },
      { name: "ShopType", kind: "question", pageId: "Page1", pageIndex: 0, questionIndex: 1, columnIndex: null, owner: null, suffix: null, multiRow: false },
      { name: "StockItems", kind: "question", pageId: "Page1", pageIndex: 0, questionIndex: 2, columnIndex: null, owner: null, suffix: null, multiRow: true },
      { name: "StockItems_Description", kind: "column", pageId: "Page1", pageIndex: 0, questionIndex: 2, columnIndex: 0, owner: null, suffix: null, multiRow: true },
      { name: "StockItems_Value", kind: "column", pageId: "Page1", pageIndex: 0, questionIndex: 2, columnIndex: 1, owner: null, suffix: null, multiRow: true },
      { name: "CoverTerm", kind: "question", pageId: "Page1", pageIndex: 0, questionIndex: 3, columnIndex: null, owner: null, suffix: null, multiRow: false },
      { name: "BasicPremiumTotal", kind: "question", pageId: "PageCalculation", pageIndex: 1, questionIndex: 0, columnIndex: null, owner: null, suffix: null, multiRow: false },
    ]);
  });

  it("lists the generated names of a composite question after the question, in Core's order", () => {
    const index = buildNameIndex(setWithPages([question("Intro"), question("Contact", "client.email")]));
    expect(index.entries.map(brief)).toEqual([
      ["Intro", "question", 0, 0, null],
      ["Contact", "question", 0, 1, null],
      ["Contact_Email", "composite", 0, 1, null],
      ["Contact_ConfirmEmail", "composite", 0, 1, null],
    ]);
    expect(index.entries[2]).toMatchObject({ owner: "Contact", suffix: "Email" });
  });

  it("lists the generated names of a composite column of a multi-row question", () => {
    const fleet = question("Fleet", "TableControl", [column("Reg"), column("Office", "EmployersReferenceNumber")]);
    const index = buildNameIndex(setWithPages([], [fleet]));
    expect(index.entries.map(brief)).toEqual([
      ["Fleet", "question", 1, 0, null],
      ["Fleet_Reg", "column", 1, 0, 0],
      ["Fleet_Office", "column", 1, 0, 1],
      ["Fleet_Office_taxOfficeNumber", "composite", 1, 0, 1],
      ["Fleet_Office_employersReferenceNumber", "composite", 1, 0, 1],
    ]);
    expect(index.entries[3]).toMatchObject({ owner: "Fleet_Office", suffix: "taxOfficeNumber", pageId: "Page2", multiRow: true });
  });

  it("lists the columns of a question that is not multi-row, without generated names", () => {
    const old = question("OldTable", "Table", [column("Office", "EmployersReferenceNumber")]);
    const index = buildNameIndex(setWithPages([old]));
    expect(index.entries.map(brief)).toEqual([
      ["OldTable", "question", 0, 0, null],
      ["OldTable_Office", "column", 0, 0, 0],
    ]);
    expect(index.entries[1].multiRow).toBe(false);
  });

  it("skips a question or a column that has no form name", () => {
    const index = buildNameIndex(setWithPages([question(null, "TableControl", [column("A")]), question("Grid", "MultiPage", [column(null), column("B")])]));
    expect(index.entries.map((entry) => entry.name)).toEqual(["Grid", "Grid_B"]);
  });

  it("groups the entries by name, and the match is case-sensitive", () => {
    const index = buildNameIndex(setWithPages([question("Same"), question("same")], [question("Same")]));
    expect(index.byName.get("Same")?.map(brief)).toEqual([
      ["Same", "question", 0, 0, null],
      ["Same", "question", 1, 0, null],
    ]);
    expect(index.byName.get("same")?.map(brief)).toEqual([["same", "question", 0, 1, null]]);
    expect(index.byName.get("SAME")).toBeUndefined();
  });
});

describe("buildNameIndex, addedByCore", () => {
  it("lists the nine calculation-page names after the last page when no page has the id PageCalculation", () => {
    const index = buildNameIndex(setWithPages([question("Alpha")], [question("Beta")]));
    expect(index.addedByCore.map(brief)).toEqual([
      ["BasicPremiumTotal", "question", 2, 0, null],
      ["PackageDiscount", "question", 2, 1, null],
      ["TotalPremiumNet", "question", 2, 2, null],
      ["IPT", "question", 2, 3, null],
      ["PolicyFee", "question", 2, 4, null],
      ["TotalPremium", "question", 2, 5, null],
      ["CommissionFromInsurer", "question", 2, 6, null],
      ["Commission", "question", 2, 7, null],
      ["DueFromBroker", "question", 2, 8, null],
    ]);
    expect(index.addedByCore.every((entry) => entry.pageId === "PageCalculation" && !entry.multiRow)).toBe(true);
  });

  it("lists no added name when a page has the id PageCalculation, and keeps the added names out of entries and byName", () => {
    expect(buildNameIndex(validSet()).addedByCore).toEqual([]);
    const index = buildNameIndex(setWithPages([question("Alpha")]));
    expect(index.entries.map((entry) => entry.name)).toEqual(["Alpha"]);
    expect(index.byName.get("IPT")).toBeUndefined();
  });
});

describe("formNames", () => {
  it("gives each question name and each <question>_<column> name, without generated names", () => {
    const set = setWithPages([question("Contact", "Client.Email"), question("OldTable", "Table", [column("Office")]), question("Grid", "TableControl", [column("Row")])]);
    expect([...formNames(set)].sort()).toEqual(["Contact", "Grid", "Grid_Row", "OldTable", "OldTable_Office"]);
  });

  it("gives the names of the valid fixture", () => {
    expect([...formNames(validSet())].sort()).toEqual(
      ["BasicPremiumTotal", "CoverTerm", "ShopName", "ShopType", "StockItems", "StockItems_Description", "StockItems_Value"].sort(),
    );
  });
});
