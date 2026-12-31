import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { allQuestions } from "../../domain/ingest/all-questions";
import { closedOf } from "../../domain/ingest/resolve";
import { closedValue } from "../../domain/ingest/review";
import type { AnswerSource } from "../../domain/quote/quote-answers";
import { answerText, changedAnswer, questionsWith } from "./question-list";

// The words and the search of the list "All questions". Synthetic sets only.

const set = setOf([page("Risk", [q("Alarm", "CheckBox", { text: "Alarm" }), q("Limit", "DropDown", { text: "Limit", options: [{ key: "Ten million", value: "10000000" }] })])]);
const labels = new Map([["LIMIT", new Map([["10000000", "Ten million"]])]]);
const pagesOf = (alarm: AnswerSource, limit = "10000000") => {
  const answers = { Alarm: { value: "", source: alarm }, Limit: { value: limit, source: "person" as const } };
  return allQuestions(set, Object.entries(answers).map(([questionName, answer]) => ({ questionName, ...answer })), new Map(Object.entries(answers)), "FirstPremium");
};
const row = (pages: ReturnType<typeof pagesOf>, name: string) => pages.flatMap((item) => item.rows).find((item) => item.name === name)!;

describe("the list of all questions", () => {
  it("says that a box is not ticked, and gives no answer for the empty default only", () => {
    expect(answerText(row(pagesOf("person"), "Alarm"), labels)).toBe("Not ticked (you)");
    expect(changedAnswer(row(pagesOf("person"), "Alarm"), labels)).toBe("Not ticked");
    expect(answerText(row(pagesOf("fact"), "Alarm"), labels)).toBe("Not ticked (from the submission)");
    expect(answerText(row(pagesOf("default"), "Alarm"), labels)).toBe("No answer");
  });

  it("finds a question by the label of its option", () => {
    expect(questionsWith(pagesOf("default"), "ten mill", labels).flatMap((item) => item.rows.map(({ name }) => name))).toEqual(["Limit"]);
  });

  it("an empty answer of the person closes a decision on an optional question, and not on a required one", () => {
    const { parts } = row(pagesOf("default"), "Limit");
    const draft = new Map([["Limit", { value: "", source: "person" as const }]]);
    expect(closedOf(draft, parts)).toEqual({ source: "person", answers: [{ name: "Limit", value: "", emptied: true }] });
    expect(closedValue(closedOf(draft, parts)!, undefined)).toBe("no answer");
    expect(closedValue(closedOf(new Map([["Alarm", draft.get("Limit")!]]), row(pagesOf("default"), "Alarm").parts)!, undefined)).toBe("Not ticked");
    expect(closedOf(draft, parts.map((part) => ({ ...part, required: true })))).toBeNull();
  });
});
