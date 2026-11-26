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

  it("gives one position entry for a question that moves on its page", () => {
    // Before: Alpha, Beta, Gamma. After: Gamma, Alpha, Beta. Alpha and Beta keep their order, so only Gamma moves.
    const before = setWithPages([question("Alpha"), question("Beta"), question("Gamma")]);
    const after = setWithPages([question("Gamma"), question("Alpha"), question("Beta")]);
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Gamma", optionKey: null, field: "position", display: "Page1 / Gamma / position" },
        before: "Beta",
        after: null,
      },
    ]);
  });

  it("gives no position entry for a question that only shifts because of an insert or a remove", () => {
    const before = setWithPages([question("Alpha"), question("Beta"), question("Gamma")]);
    const after = setWithPages([question("New"), question("Alpha"), question("Gamma")]);
    expect(displays(diffSets(before, after))).toEqual(["added Page1 / New", "removed Page1 / Beta"]);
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

  it("gives a removed entry for a removed option and a position entry for a moved option", () => {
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
        path: { level: "option", page: "Page1", formName: "Choice", optionKey: "C", field: "position", display: "Page1 / Choice / options[C] / position" },
        before: "B",
        after: null,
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

  it("gives the set fields after the pages", () => {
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
      {
        kind: "changed",
        path: { level: "set", page: null, formName: null, optionKey: null, field: "riskGroups", display: "riskGroups" },
        before: before.riskGroups,
        after: [],
      },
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
});
