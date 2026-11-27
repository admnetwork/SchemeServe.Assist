import { describe, expect, it } from "vitest";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import { validSet } from "../../../test/question-set-builder";
import { parseAnswers } from "../rule-test/case";
import { answerNames, answerRows, searchAnswers, tableCellCount, type AnswerNames } from "./answers";

// Slice 4 Task 3: the answers of a case with the question text of the Published set. Synthetic data only.

const answersFixture = JSON.parse(answersRaw) as { questionName: string }[];

const plain = (html: string) => html;

function rows(withSet = true) {
  const parsed = parseAnswers(answersFixture);
  if (!parsed) throw new Error("The fixture does not parse.");
  return answerRows(parsed.answers, withSet ? answerNames(validSet(), plain) : null);
}

function byName(name: string) {
  const row = rows().find((item) => item.name === name);
  if (!row) throw new Error(`No row ${name}.`);
  return row;
}

describe("answerRows", () => {
  it("gives the question text of a question form name", () => {
    expect(byName("ShopName")).toEqual({ name: "ShopName", text: "Shop name", value: "Synthetic Corner Shop", deleted: false });
  });

  it("keeps the <Parent>_<Child>_Row#<n> name of a table cell, and gives the parent text, the row, and the column text", () => {
    expect(byName("StockItems_Description_Row#0")).toEqual({
      name: "StockItems_Description_Row#0",
      text: "Stock items, row 0, Description",
      value: "Synthetic shelving",
      deleted: false,
    });
  });

  it("gives no text when no question matches the form name", () => {
    expect(byName("SyntheticOrphan").text).toBeNull();
  });

  it("gives no text for a cell of a column that the set does not have", () => {
    const named = answerRows([{ questionName: "StockItems_Colour_Row#2", value: "Red" }], answerNames(validSet(), plain));
    expect(named[0].text).toBeNull();
  });

  it("keeps a null value", () => {
    expect(byName("CoverTerm").value).toBeNull();
  });

  it("gives no text for any answer when Assist has no question set", () => {
    expect(rows(false).every((row) => row.text === null)).toBe(true);
  });

  it("keeps the order of the answers", () => {
    expect(rows().map((row) => row.name)).toEqual(answersFixture.map((item) => item.questionName));
  });
});

// A table with row 0 kept and row 1 deleted. Core flags a deleted row with "<Parent>_DeletedTableRow_Row#<n>".
const DELETED_ROW_ANSWERS = [
  { questionName: "StockItems_Description_Row#0", value: "Synthetic shelving" },
  { questionName: "StockItems_DeletedTableRow_Row#0", value: "false" },
  { questionName: "StockItems_Description_Row#1", value: "Synthetic old till" },
  { questionName: "StockItems_Value_Row#1", value: "900" },
  { questionName: "StockItems_DeletedTableRow_Row#1", value: "True" },
  { questionName: "OtherItems_Description_Row#1", value: "Synthetic other" },
  { questionName: "ShopName", value: "Synthetic Corner Shop" },
];

describe("answerRows for a deleted table row", () => {
  function deletedNames(names: AnswerNames | null) {
    return answerRows(DELETED_ROW_ANSWERS, names)
      .filter((row) => row.deleted)
      .map((row) => row.name);
  }

  it("marks the deleted-row flag and each cell of a row that Core flags as deleted", () => {
    expect(deletedNames(answerNames(validSet(), plain))).toEqual([
      "StockItems_Description_Row#1",
      "StockItems_Value_Row#1",
      "StockItems_DeletedTableRow_Row#1",
    ]);
  });

  it("marks the deleted row when Assist has no question set", () => {
    expect(deletedNames(null)).toEqual(["StockItems_Description_Row#1", "StockItems_Value_Row#1", "StockItems_DeletedTableRow_Row#1"]);
  });

  it("matches the flag name and its value without case, as Core does", () => {
    const rows = answerRows(
      [
        { questionName: "stockitems_deletedtablerow_row#2", value: " TRUE " },
        { questionName: "StockItems_Value_Row#2", value: "10" },
      ],
      null,
    );
    expect(rows.map((row) => row.deleted)).toEqual([true, true]);
  });

  it("finds the parent of a cell from the question set, so a deleted row of Vehicle does not mark a row of Vehicle_Drivers", () => {
    const names: AnswerNames = {
      texts: new Map(),
      parents: new Map([
        ["Vehicle_Make", "Vehicle"],
        ["Vehicle_Drivers_Name", "Vehicle_Drivers"],
      ]),
    };
    const rows = answerRows(
      [
        { questionName: "Vehicle_DeletedTableRow_Row#1", value: "true" },
        { questionName: "Vehicle_Make_Row#1", value: "Synthetic make" },
        { questionName: "Vehicle_Drivers_Name_Row#1", value: "Synthetic driver" },
      ],
      names,
    );
    expect(rows.map((row) => [row.name, row.deleted])).toEqual([
      ["Vehicle_DeletedTableRow_Row#1", true],
      ["Vehicle_Make_Row#1", true],
      ["Vehicle_Drivers_Name_Row#1", false],
    ]);
  });

  it("marks a cell of a column that the question set does not have, in a deleted row", () => {
    const names: AnswerNames = { texts: new Map(), parents: new Map([["Vehicle_Make", "Vehicle"]]) };
    const rows = answerRows(
      [
        { questionName: "Vehicle_DeletedTableRow_Row#1", value: "true" },
        { questionName: "Vehicle_OldColour_Row#1", value: "Synthetic red" },
        { questionName: "Vehicle_OldColour_Row#0", value: "Synthetic blue" },
      ],
      names,
    );
    expect(rows.map((row) => [row.name, row.deleted])).toEqual([
      ["Vehicle_DeletedTableRow_Row#1", true],
      ["Vehicle_OldColour_Row#1", true],
      ["Vehicle_OldColour_Row#0", false],
    ]);
  });

  it("keeps every row, its order, and the row 0 numbering", () => {
    const rows = answerRows(DELETED_ROW_ANSWERS, answerNames(validSet(), plain));
    expect(rows.map((row) => row.name)).toEqual(DELETED_ROW_ANSWERS.map((item) => item.questionName));
    expect(rows.find((row) => row.name === "StockItems_Description_Row#1")?.text).toBe("Stock items, row 1, Description");
  });

  it("finds a deleted cell with the search", () => {
    const rows = answerRows(DELETED_ROW_ANSWERS, null);
    expect(searchAnswers(rows, "old till").map((row) => row.name)).toEqual(["StockItems_Description_Row#1"]);
  });
});

describe("searchAnswers", () => {
  it("finds an answer by its question text, ignoring case", () => {
    expect(searchAnswers(rows(), "shop NAME").map((row) => row.name)).toEqual(["ShopName"]);
  });

  it("finds an answer by its form name", () => {
    expect(searchAnswers(rows(), "stockitems_value").map((row) => row.name)).toEqual(["StockItems_Value_Row#0"]);
  });

  it("finds an answer by its value", () => {
    expect(searchAnswers(rows(), "4200").map((row) => row.name)).toEqual(["StockItems_Value_Row#0"]);
  });

  it("gives every answer for an empty or blank search text", () => {
    expect(searchAnswers(rows(), "  ")).toHaveLength(answersFixture.length);
  });

  it("trims the search text", () => {
    expect(searchAnswers(rows(), "  orphan value ").map((row) => row.name)).toEqual(["SyntheticOrphan"]);
  });

  it("gives no answer when nothing matches", () => {
    expect(searchAnswers(rows(), "no such text")).toEqual([]);
  });
});

describe("tableCellCount", () => {
  it("counts the answers whose names end with _Row#<n>, the flag of a deleted row too", () => {
    const answers = [
      { questionName: "ShopName", value: "Synthetic" },
      { questionName: "Stock_Value_Row#0", value: "1" },
      { questionName: "Stock_Value_row#12", value: "2" },
      { questionName: "Stock_DeletedTableRow_Row#1", value: "true" },
      { questionName: "Row#3", value: "3" },
      { questionName: "Stock_Value_Row#", value: "4" },
    ];
    expect(tableCellCount(answers)).toBe(3);
    expect(tableCellCount([])).toBe(0);
  });
});
