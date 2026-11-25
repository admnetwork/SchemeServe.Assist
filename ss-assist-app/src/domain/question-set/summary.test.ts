import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "./parse";
import { summarizeQuestionSet } from "./summary";
import type { QuestionSet } from "./types";

function validSet(): QuestionSet {
  const result = parseQuestionSet(JSON.parse(validRaw));
  if (!result.ok) throw new Error("The fixture did not parse.");
  return result.set;
}

describe("summarizeQuestionSet", () => {
  it("counts the parts of the set", () => {
    expect(summarizeQuestionSet(validSet())).toEqual({
      pages: 3,
      questions: 5,
      columns: 2,
      questionTriggers: 1,
      pageTriggers: 1,
      validators: 1,
      riskGroups: 2,
    });
  });

  it("gives zero counts for an empty set", () => {
    const set: QuestionSet = { ...validSet(), questionPages: [], pageTriggers: [], riskGroups: [] };
    expect(Object.values(summarizeQuestionSet(set))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("holds counts only, never values", () => {
    const summary = summarizeQuestionSet(validSet());
    expect(Object.values(summary).every((count) => Number.isInteger(count))).toBe(true);
    expect(JSON.stringify(summary)).not.toContain("Shop");
  });
});
