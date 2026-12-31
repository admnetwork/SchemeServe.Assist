import { describe, expect, it } from "vitest";
import { col, page, q, rule, setOf, show } from "../../../test/property-owners-set";
import { allQuestions } from "../../domain/ingest/all-questions";
import { questionsInPlay } from "../../domain/ingest/in-play";
import { closedOf } from "../../domain/ingest/resolve";
import { closedValue } from "../../domain/ingest/review";
import type { AnswerSource } from "../../domain/quote/quote-answers";
import { answerText, changedAnswer, questionsWith, tableCausesOf } from "./question-list";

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

describe("the answers that show a table which the platform cannot check", () => {
  const tables = setOf([
    page("Risk", [
      q("A", "Text"),
      q("B", "Text"),
      q("Loss", "TableControl", { columns: [col("Kind", "Text"), col("Detail", "Text"), col("Site", "Address")] }),
      q("Away", "TableControl", { columns: [col("Place", "Text")] }),
    ], [
      show("Loss", rule("A", "EQUAL", "String", "Yes")),
      show("Loss", rule("B", "EQUAL", "String", "Yes")),
      show("Loss_Detail", rule("Loss_Kind", "NOT_EQUAL", "String", "Fire")),
    ]),
  ]);
  const causes = (answers: Record<string, string>, names: string[], source: AnswerSource = "request") => {
    const body = Object.entries(answers).map(([questionName, value]) => ({ questionName, value, source }));
    const pages = allQuestions(tables, body, new Map(), "FirstPremium");
    return tableCausesOf(names, pages, questionsInPlay(tables, answers, "FirstPremium", { reasons: true })).map(({ table, causes: rows }) => [table, rows.map(({ name }) => name)]);
  };

  it("names the answer that shows the table, for an answer of any source", () => {
    expect(causes({ A: "No", B: "Yes", "Loss_Kind_Row#0": "Theft" }, ["Loss_Kind", "Loss_Site_Postcode"])).toEqual([["Loss", ["B"]]]);
    expect(causes({ A: "Yes", B: "Yes", "Loss_Kind_Row#0": "Theft" }, ["Loss_Kind"], "person")).toEqual([["Loss", ["A", "B"]]]);
  });

  it("does not name a cell that shows only another column, and gives no line to a table that always shows", () => {
    expect(causes({ A: "Yes", "Loss_Kind_Row#0": "Theft", "Away_Place_Row#0": "Hall" }, ["Loss_Detail", "Away_Place"])).toEqual([["Loss", ["A"]]]);
  });
});
