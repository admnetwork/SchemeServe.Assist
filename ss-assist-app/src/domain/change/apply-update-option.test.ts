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

describe("applyChange: update-option", () => {
  it("sets the value of the option with the key and gives one changed entry", () => {
    const set = setWithPages([choice(), question("Alpha")]);
    const result = applyChange(set, { op: "update-option", formName: "Choice", key: "B", value: "Blueberry" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].options).toEqual([
      { key: "A", value: "Apple" },
      { key: "B", value: "Blueberry" },
    ]);
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "changed",
        path: { level: "option", page: "Page1", formName: "Choice", optionKey: "B", field: "value", display: "Page1 / Choice / options[B] / value" },
        before: "Banana",
        after: "Blueberry",
      },
    ]);
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([choice()]);
    const result = applyChange(set, { op: "update-option", formName: "Choice", key: "A", value: "Apricot" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});
