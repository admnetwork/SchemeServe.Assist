// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { largeSearchSet } from "../../../test/question-set-builder";
import type { QuestionSet } from "../../domain/question-set/types";
import { buildQuestionSearchIndex, matchSummary, searchQuestionSet, type PageMatch } from "./question-search";

// The synthetic fixture, parsed. Each test gets its own copy.
// Page1 "Shop details": ShopName (Text), ShopType (DropDown), StockItems (TableControl with Description, Value),
// CoverTerm (TermChoice). PageCalculation "Cover Details": BasicPremiumTotal. PageUnderwriting "Endorsements".
function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

function search(set: QuestionSet, query: string) {
  return searchQuestionSet(buildQuestionSearchIndex(set), query);
}

// The matching question indexes of a page, with "all" or the matching column indexes of each.
function shape(match: PageMatch | undefined) {
  if (!match) return undefined;
  return {
    whole: match.whole,
    questions: Array.from(match.questions, ([index, columns]) => [index, columns === "all" ? "all" : Array.from(columns)]),
  };
}

describe("searchQuestionSet", () => {
  it("gives null for an empty or blank search, so the tree shows as before", () => {
    const set = validSet();
    expect(search(set, "")).toBeNull();
    expect(search(set, "   ")).toBeNull();
  });

  it("matches a form name in part and with no regard to case", () => {
    const result = search(validSet(), "shopn");
    expect(Array.from(result?.keys() ?? [])).toEqual([0]);
    expect(shape(result?.get(0))).toEqual({ whole: false, questions: [[0, "all"]] });
  });

  it("matches the plain question text, not the HTML", () => {
    const set = validSet();
    set.questionPages[0].questions[3] = { ...set.questionPages[0].questions[3], text: "<b>Policy</b> &amp; length" };
    expect(shape(search(set, "policy & len")?.get(0))).toEqual({ whole: false, questions: [[3, "all"]] });
    expect(search(set, "<b>")).toEqual(new Map());
  });

  it("matches the Core control type and the label that the tree shows", () => {
    const set = validSet();
    expect(shape(search(set, "dropdown")?.get(0))).toEqual({ whole: false, questions: [[1, "all"]] });
    expect(shape(search(set, "LIST")?.get(0))).toEqual({ whole: false, questions: [[1, "all"]] });
    expect(shape(search(set, "termchoice")?.get(0))).toEqual({ whole: false, questions: [[3, "all"]] });
  });

  it("matches a full <question>_<column> name and keeps only the matching columns of the question", () => {
    const set = validSet();
    expect(shape(search(set, "stockitems_val")?.get(0))).toEqual({ whole: false, questions: [[2, [1]]] });
    // "money" is the type of the Value column only.
    expect(shape(search(set, "money")?.get(0))).toEqual({ whole: false, questions: [[2, [1]]] });
    // "descr" matches the form name and the text of the Description column only.
    expect(shape(search(set, "descr")?.get(0))).toEqual({ whole: false, questions: [[2, [0]]] });
  });

  it("shows every column of a question that matches", () => {
    expect(shape(search(validSet(), "stock items")?.get(0))).toEqual({ whole: false, questions: [[2, "all"]] });
  });

  it("shows the whole page when the page title matches", () => {
    const result = search(validSet(), "shop det");
    expect(result?.get(0)?.whole).toBe(true);
  });

  it("leaves out a page with no match, and gives an empty map when nothing matches", () => {
    const set = validSet();
    expect(Array.from(search(set, "basicpremium")?.keys() ?? [])).toEqual([1]);
    expect(search(set, "no such thing")).toEqual(new Map());
  });

  it("trims the search text", () => {
    expect(shape(search(validSet(), "  shopname  ")?.get(0))).toEqual({ whole: false, questions: [[0, "all"]] });
  });

  it("does not match one field across the end of another", () => {
    // The form name ShopName ends in "name" and the text "Shop name" starts with "shop".
    expect(search(validSet(), "nameshop")).toEqual(new Map());
  });

  it("counts the rows that show: each row of a page whose title matches, else each matching question and column", () => {
    const set = validSet();
    // The title "Shop details" matches, so the whole page shows: 4 questions and 2 columns.
    expect(search(set, "shop")?.get(0)?.count).toBe(6);
    // The Value column only. Its question shows for context and does not count.
    expect(search(set, "money")?.get(0)?.count).toBe(1);
    // The question StockItems matches, so it and its 2 columns show.
    expect(search(set, "stock items")?.get(0)?.count).toBe(3);
  });

  it("matches the No type label of a column with a null type, as the tree shows it", () => {
    const set = validSet();
    const table = set.questionPages[0].questions[2];
    set.questionPages[0].questions[2] = { ...table, columns: [{ ...table.columns[0], controlType: null }, table.columns[1]] };
    expect(shape(search(set, "no type")?.get(0))).toEqual({ whole: false, questions: [[2, [0]]] });
  });

  it("does not change the set", () => {
    const set = validSet();
    const before = JSON.stringify(set);
    search(set, "Shop");
    expect(JSON.stringify(set)).toBe(before);
  });
});

describe("matchSummary", () => {
  it("says the match count and the page count in plain words", () => {
    expect(matchSummary(0, 0)).toBe("No question matches");
    expect(matchSummary(1, 1)).toBe("1 match on 1 page");
    expect(matchSummary(5, 2)).toBe("5 matches on 2 pages");
    // A page whose title matches, with no questions.
    expect(matchSummary(0, 1)).toBe("0 matches on 1 page");
  });
});

describe("search speed on a large set", () => {
  it("runs each search well inside a small time budget once the index is built", () => {
    const set = largeSearchSet();
    const index = buildQuestionSearchIndex(set);
    const queries = ["s", "sy", "syn", "synthetic", "p59q79", "p30q3_col2", "table", "money", "zzz", "Synthetic page 4"];
    let slowest = 0;
    for (let round = 0; round < 3; round += 1) {
      for (const query of queries) {
        const start = performance.now();
        searchQuestionSet(index, query);
        slowest = Math.max(slowest, performance.now() - start);
      }
    }
    // A search reads the index only. The budget is generous so that a slow CI machine passes.
    expect(slowest).toBeLessThan(100);
    // The index finds a match on the last page.
    expect(shape(searchQuestionSet(index, "p59q79")?.get(59))).toEqual({ whole: false, questions: [[79, "all"]] });
    expect(shape(searchQuestionSet(index, "P30Q3_Col2")?.get(30))).toEqual({ whole: false, questions: [[3, [2]]] });
  });
});
