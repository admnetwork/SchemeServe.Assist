import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import { applyChange } from "./apply";
import { diffSets } from "./diff";

describe("applyChange: remove-question", () => {
  it("removes the question from its page and gives one removed entry with the whole before value", () => {
    const beta = question("Beta");
    const set = setWithPages([question("Alpha")], [beta, question("Gamma")]);
    const result = applyChange(set, { op: "remove-question", formName: "Beta" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[1].questions.map((item) => item.formName)).toEqual(["Gamma"]);
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "removed",
        path: { level: "question", page: "Page2", formName: "Beta", optionKey: null, field: null, display: "Page2 / Beta" },
        before: beta,
        after: undefined,
      },
    ]);
  });

  it("keeps the triggers and validators that name the question", () => {
    const set = setWithPages([question("ShopName"), question("ShopType"), question("StockItems")]);
    const page = set.questionPages[0];
    expect(page.validators.length + page.questionTriggers.length).toBeGreaterThan(0);
    const result = applyChange(set, { op: "remove-question", formName: "StockItems" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].validators).toEqual(page.validators);
    expect(result.set.questionPages[0].questionTriggers).toEqual(page.questionTriggers);
    expect(result.set.pageTriggers).toEqual(set.pageTriggers);
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([question("Alpha"), question("Beta")]);
    const result = applyChange(set, { op: "remove-question", formName: "Alpha" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});
