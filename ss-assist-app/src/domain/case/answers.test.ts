import { describe, expect, it } from "vitest";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import { validSet } from "../../../test/question-set-builder";
import { parseAnswers } from "../rule-test/case";
import { answerNames, answerRows, searchAnswers } from "./answers";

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
    expect(byName("ShopName")).toEqual({ name: "ShopName", text: "Shop name", value: "Synthetic Corner Shop" });
  });

  it("keeps the <Parent>_<Child>_Row#<n> name of a table cell, and gives the parent text, the row, and the column text", () => {
    expect(byName("StockItems_Description_Row#0")).toEqual({
      name: "StockItems_Description_Row#0",
      text: "Stock items, row 0, Description",
      value: "Synthetic shelving",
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
