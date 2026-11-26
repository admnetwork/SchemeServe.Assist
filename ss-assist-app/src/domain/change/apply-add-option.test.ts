import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import type { Question } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";

function choice(): Question {
  return {
    ...question("Choice", "DropDown"),
    options: [
      { key: "A", value: "Apple" },
      { key: "B", value: "Banana" },
    ],
  };
}

describe("applyChange: add-option", () => {
  it("appends the option and gives one added entry", () => {
    const set = setWithPages([question("Alpha"), choice()]);
    const result = applyChange(set, { op: "add-option", formName: "Choice", option: { key: "C", value: "Cherry" } });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[1].options).toEqual([
      { key: "A", value: "Apple" },
      { key: "B", value: "Banana" },
      { key: "C", value: "Cherry" },
    ]);
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "added",
        path: { level: "option", page: "Page1", formName: "Choice", optionKey: "C", field: null, display: "Page1 / Choice / options[C]" },
        before: undefined,
        after: { key: "C", value: "Cherry" },
      },
    ]);
  });

  it("appends the option to an empty list", () => {
    const set = setWithPages([{ ...question("Choice", "Radio"), options: [] }]);
    const result = applyChange(set, { op: "add-option", formName: "Choice", option: { key: "Y", value: "Yes" } });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].options).toEqual([{ key: "Y", value: "Yes" }]);
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([choice()]);
    const result = applyChange(set, { op: "add-option", formName: "Choice", option: { key: "C", value: "Cherry" } });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});
