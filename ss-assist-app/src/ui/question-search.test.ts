// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { Question, QuestionSet, TableColumn } from "../domain/question-set/types";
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

  it("counts each matching page title, question, and column", () => {
    const set = validSet();
    // The title "Shop details" and the questions ShopName and ShopType.
    expect(search(set, "shop")?.get(0)?.count).toBe(3);
    // The Value column only.
    expect(search(set, "money")?.get(0)?.count).toBe(1);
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
  });
});

// A large synthetic set: 60 pages of 80 questions. Each fourth question is a table with 4 columns.
function largeSet(): QuestionSet {
  const base = validSet();
  const template = base.questionPages[0];
  const textQuestion = template.questions[0];
  const table = template.questions[2];
  const column: TableColumn = table.columns[0];
  const pages = Array.from({ length: 60 }, (_, p) => ({
    ...template,
    pageTitle: `Synthetic page ${p}`,
    questionPageId: `Page${p}`,
    questions: Array.from({ length: 80 }, (_, q): Question => {
      const name = `P${p}Q${q}`;
      if (q % 4 !== 3) return { ...textQuestion, formName: name, text: `Synthetic question ${p} ${q}` };
      return {
        ...table,
        formName: name,
        text: `Synthetic table ${p} ${q}`,
        columns: Array.from({ length: 4 }, (_, c) => ({ ...column, formName: `Col${c}`, text: `Synthetic column ${c}` })),
      };
    }),
  }));
  return { ...base, questionPages: pages };
}

describe("search speed on a large set", () => {
  it("runs each search well inside a small time budget once the index is built", () => {
    const set = largeSet();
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
