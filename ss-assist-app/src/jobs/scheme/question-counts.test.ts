import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { parseQuestionSet } from "../../domain/question-set/parse";
import type { QuestionSet } from "../../domain/question-set/types";
import { setCounts } from "./question-counts";

function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

describe("setCounts", () => {
  it("leaves out the calculation and underwriting pages and their questions when Debug is off", () => {
    expect(setCounts(validSet(), false)).toBe("1 page, 4 questions");
  });

  it("counts every page when Debug is on", () => {
    expect(setCounts(validSet(), true)).toBe("3 pages, 5 questions");
  });
});
