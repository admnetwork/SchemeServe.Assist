import { describe, expect, it } from "vitest";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import type { Question } from "../question-set/types";
import { diffSets, type DiffEntry } from "./diff";

// diffSets works on any two sets, not only on a set that applyChange made. Task 5 diffs a read-back set with it.

function choice(options: { key: string; value: string }[]): Question {
  return { ...question("Choice", "DropDown"), options };
}

function displays(entries: DiffEntry[]): string[] {
  return entries.map((entry) => `${entry.kind} ${entry.path.display}`);
}

describe("diffSets", () => {
  it("gives no entries for two equal sets", () => {
    expect(diffSets(validSet(), validSet())).toEqual([]);
  });

  it("treats a key with the value undefined as a missing key, as JSON does", () => {
    const before = setWithPages([question("Alpha")]);
    const after = structuredClone(before);
    after.questionPages[0].questions[0].tag = undefined;
    expect(diffSets(before, after)).toEqual([]);
  });

  it("gives the entries in page order, then question order", () => {
    const before = setWithPages([question("Alpha"), question("Beta")], [question("Delta"), question("Epsilon")]);
    const after = setWithPages(
      [question("Alpha"), { ...question("Beta"), text: "Beta new" }, question("Gamma")],
      [{ ...question("Delta"), required: false }],
    );
    expect(displays(diffSets(before, after))).toEqual([
      "changed Page1 / Beta / text",
      "added Page1 / Gamma",
      "changed Page2 / Delta / required",
      "removed Page2 / Epsilon",
    ]);
  });

  it("puts a removed question just after the question before it in the before set", () => {
    const before = setWithPages([question("Alpha"), question("Beta"), question("Gamma")]);
    const after = setWithPages([question("Alpha"), question("New"), question("Gamma")]);
    expect(displays(diffSets(before, after))).toEqual(["removed Page1 / Beta", "added Page1 / New"]);
  });

  it("gives one order entry with the common form names when a question moves on its page", () => {
    const before = setWithPages([question("Alpha"), question("Beta"), question("Gamma")]);
    const after = setWithPages([question("Gamma"), question("Alpha"), question("Beta")]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "page", page: "Page1", formName: null, optionKey: null, field: "order", display: "Page1 / order" },
        before: ["Alpha", "Beta", "Gamma"],
        after: ["Gamma", "Alpha", "Beta"],
      },
    ]);
  });

  it("gives one order entry with different values when two pairs of questions change places", () => {
    // A per-item entry with the item just before it gives "C" before and after for D here.
    const before = setWithPages([question("A"), question("B"), question("C"), question("D")]);
    const after = setWithPages([question("C"), question("D"), question("A"), question("B")]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "page", page: "Page1", formName: null, optionKey: null, field: "order", display: "Page1 / order" },
        before: ["A", "B", "C", "D"],
        after: ["C", "D", "A", "B"],
      },
    ]);
  });

  it("gives no order entry for an insert alone", () => {
    const before = setWithPages([question("Alpha"), question("Beta")]);
    const after = setWithPages([question("New"), question("Alpha"), question("Beta")]);
    expect(displays(diffSets(before, after))).toEqual(["added Page1 / New"]);
  });

  it("gives no order entry for a remove alone", () => {
    const before = setWithPages([question("Alpha"), question("Beta"), question("Gamma")]);
    const after = setWithPages([question("Alpha"), question("Gamma")]);
    expect(displays(diffSets(before, after))).toEqual(["removed Page1 / Beta"]);
  });

  it("gives a set order entry with the page ids when two pages change places", () => {
    const before = setWithPages([question("Alpha")], [question("Beta")]);
    const after = structuredClone(before);
    after.questionPages.reverse();
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "set", page: null, formName: null, optionKey: null, field: "order", display: "order" },
        before: ["Page1", "Page2"],
        after: ["Page2", "Page1"],
      },
    ]);
  });

  it("gives a removed and an added entry for a question that moves to another page", () => {
    const beta = question("Beta");
    const before = setWithPages([question("Alpha"), beta], [question("Delta")]);
    const after = setWithPages([question("Alpha")], [question("Delta"), beta]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "removed",
        path: { level: "question", page: "Page1", formName: "Beta", optionKey: null, field: null, display: "Page1 / Beta" },
        before: beta,
        after: undefined,
      },
      {
        kind: "added",
        path: { level: "question", page: "Page2", formName: "Beta", optionKey: null, field: null, display: "Page2 / Beta" },
        before: undefined,
        after: beta,
      },
    ]);
  });

  it("gives a removed entry for a removed option and one order entry for a moved option", () => {
    const before = setWithPages([
      choice([
        { key: "A", value: "Apple" },
        { key: "B", value: "Banana" },
        { key: "C", value: "Cherry" },
      ]),
    ]);
    const after = setWithPages([
      choice([
        { key: "C", value: "Cherry" },
        { key: "A", value: "Apple" },
      ]),
    ]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Choice", optionKey: null, field: "order", display: "Page1 / Choice / order" },
        before: ["A", "C"],
        after: ["C", "A"],
      },
      {
        kind: "removed",
        path: { level: "option", page: "Page1", formName: "Choice", optionKey: "B", field: null, display: "Page1 / Choice / options[B]" },
        before: { key: "B", value: "Banana" },
        after: undefined,
      },
    ]);
  });

  it("gives one changed entry with the whole lists when one set has no options list", () => {
    const { options: _options, ...plain } = question("Alpha");
    const before = setWithPages([plain]);
    const after = setWithPages([{ ...plain, options: [] }]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Alpha", optionKey: null, field: "options", display: "Page1 / Alpha / options" },
        before: undefined,
        after: [],
      },
    ]);
  });

  it("gives one changed entry for a changed page field", () => {
    const before = setWithPages([question("Alpha")]);
    const after = structuredClone(before);
    after.questionPages[0].questionTriggers = [];
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "page", page: "Page1", formName: null, optionKey: null, field: "questionTriggers", display: "Page1 / questionTriggers" },
        before: before.questionPages[0].questionTriggers,
        after: [],
      },
    ]);
  });

  it("gives one entry with the whole page for an added or a removed page", () => {
    const before = setWithPages([question("Alpha")], [question("Beta")]);
    const after = structuredClone(before);
    const removed = before.questionPages[1];
    const added = { ...structuredClone(removed), questionPageId: "Page9" };
    after.questionPages = [after.questionPages[0], added];
    expect(diffSets(before, after)).toEqual([
      {
        kind: "removed",
        path: { level: "page", page: "Page2", formName: null, optionKey: null, field: null, display: "Page2" },
        before: removed,
        after: undefined,
      },
      {
        kind: "added",
        path: { level: "page", page: "Page9", formName: null, optionKey: null, field: null, display: "Page9" },
        before: undefined,
        after: added,
      },
    ]);
  });

  it("gives the risk group entries after the pages", () => {
    const before = setWithPages([question("Alpha")]);
    const after = structuredClone(before);
    after.riskGroups = [];
    after.questionPages[0].questions[0].text = "Alpha new";
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Alpha", optionKey: null, field: "text", display: "Page1 / Alpha / text" },
        before: before.questionPages[0].questions[0].text,
        after: "Alpha new",
      },
      ...before.riskGroups.map((group) => ({
        kind: "removed",
        path: { level: "risk-group", page: null, formName: null, optionKey: null, riskGroup: group.name, riskGroupOccurrence: 0, field: null, display: `riskGroups[${group.name}]` },
        before: group,
        after: undefined,
      })),
    ]);
  });

  it("matches questions with the same form name in their order on the page", () => {
    const before = setWithPages([question("Twin"), { ...question("Twin"), text: "Second" }]);
    const after = setWithPages([question("Twin"), { ...question("Twin"), text: "Second new" }]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Twin", optionKey: null, field: "text", display: "Page1 / Twin / text" },
        before: "Second",
        after: "Second new",
      },
    ]);
  });

  it("gives one order entry for a reorder with a repeated form name", () => {
    // The nth "X" matches the nth "X", so the first X keeps the text "First" and the second keeps "Second".
    const first = { ...question("X"), text: "First" };
    const second = { ...question("X"), text: "Second" };
    const before = setWithPages([first, question("Y"), second]);
    const after = setWithPages([question("Y"), first, second]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "page", page: "Page1", formName: null, optionKey: null, field: "order", display: "Page1 / order" },
        before: ["X", "Y", "X"],
        after: ["Y", "X", "X"],
      },
    ]);
  });

  it("diffs a page of 10,000 questions and a question of 10,000 options", () => {
    // Each list is reversed, and its first item is removed.
    const size = 10_000;
    const template = question("Template");
    const questions = Array.from({ length: size }, (_item, index) => ({ ...template, formName: `Q${index}` }));
    const options = Array.from({ length: size }, (_item, index) => ({ key: `K${index}`, value: `V${index}` }));
    const before = setWithPages(questions, [choice(options)]);
    const after = setWithPages([...questions].reverse().slice(1), [choice([...options].reverse().slice(1))]);
    expect(displays(diffSets(before, after))).toEqual([
      "changed Page1 / order",
      "removed Page1 / Q9999",
      "changed Page2 / Choice / order",
      "removed Page2 / Choice / options[K9999]",
    ]);
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 4. Each changed field of a column is its own entry.
describe("diffSets: columns", () => {
  function stockItems(set: ReturnType<typeof validSet>): Question {
    return set.questionPages[0].questions.find((item) => item.formName === "StockItems") as Question;
  }

  it("gives one entry for each changed field of a column, with the values of the two sets", () => {
    const before = validSet();
    stockItems(before).columns[0] = { ...stockItems(before).columns[0], controlType: "Radio", options: [{ key: "Yes", value: "Yes" }, { key: "No", value: "No" }] };
    const after = structuredClone(before);
    Object.assign(stockItems(after).columns[0], { controlType: "Text", options: [] });
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: {
          level: "column",
          page: "Page1",
          formName: "StockItems",
          optionKey: null,
          column: "Description",
          columnOccurrence: 0,
          field: "controlType",
          display: "Page1 / StockItems / columns[Description] / controlType",
        },
        before: "Radio",
        after: "Text",
      },
      {
        kind: "changed",
        path: {
          level: "column",
          page: "Page1",
          formName: "StockItems",
          optionKey: null,
          column: "Description",
          columnOccurrence: 0,
          field: "options",
          display: "Page1 / StockItems / columns[Description] / options",
        },
        before: [{ key: "Yes", value: "Yes" }, { key: "No", value: "No" }],
        after: [],
      },
    ]);
  });

  it("gives the column entries after the question fields and the options", () => {
    const before = validSet();
    const after = structuredClone(before);
    stockItems(after).text = "Stock";
    stockItems(after).columns[1].required = !stockItems(before).columns[1].required;
    expect(displays(diffSets(before, after))).toEqual(["changed Page1 / StockItems / text", "changed Page1 / StockItems / columns[Value] / required"]);
  });

  it("gives added and removed entries with the whole column", () => {
    const before = validSet();
    const [description, value] = stockItems(before).columns;
    const after = structuredClone(before);
    stockItems(after).columns = [value, { ...description, formName: "Notes" }];
    const entries = diffSets(before, after);
    expect(displays(entries)).toEqual(["removed Page1 / StockItems / columns[Description]", "added Page1 / StockItems / columns[Notes]"]);
    expect(entries[0].before).toEqual(description);
    expect(entries[1].after).toEqual({ ...description, formName: "Notes" });
  });

  it("gives one order entry with the column form names when two columns change places", () => {
    const before = validSet();
    const after = structuredClone(before);
    stockItems(after).columns.reverse();
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "StockItems", optionKey: null, field: "columnOrder", display: "Page1 / StockItems / columnOrder" },
        before: ["Description", "Value"],
        after: ["Value", "Description"],
      },
    ]);
  });
});
