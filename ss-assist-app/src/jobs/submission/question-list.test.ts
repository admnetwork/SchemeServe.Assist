import { describe, expect, it } from "vitest";
import { col, page, q, rule, setOf, show } from "../../../test/property-owners-set";
import { allQuestions } from "../../domain/ingest/all-questions";
import { questionsInPlay } from "../../domain/ingest/in-play";
import { closedOf, type Decision } from "../../domain/ingest/resolve";
import { closedValue } from "../../domain/ingest/review";
import type { AnswerSource } from "../../domain/quote/quote-answers";
import { answerText, askedNames, changedAnswer, defaultsKept, isChecked, keptAnswers, questionsWith, tableCausesOf } from "./question-list";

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

describe("the questions that kept the scheme default", () => {
  const some = setOf([
    page("Risk", [
      q("Fire", "Radio", { text: "Is there a fire?" }),
      q("Kite", "Radio", { text: "Is there a kite?" }),
      q("Limit", "DropDown", { text: "Limit", options: [{ key: "Ten million", value: "10000000" }] }),
      q("Trade", "DropDown", { text: "Trade", options: [{ key: "Baker", value: "Baker" }] }),
      q("Notes", "Text", { text: "Notes" }),
    ]),
  ]);
  const read = (values: Record<string, [string, AnswerSource]>, open: string[] = []) => {
    const answers = Object.entries(values).map(([questionName, [value, source]]) => ({ questionName, value, source }));
    return defaultsKept(allQuestions(some, answers, new Map(), "FirstPremium"), open, labels);
  };
  const names = (pages: ReturnType<typeof read>) => pages.flatMap((item) => item.items.map(({ row: own }) => own.name));
  const all: Record<string, [string, AnswerSource]> = { Fire: ["No", "default"], Kite: ["No", "fact"], Limit: ["10000000", "default"], Trade: ["-select-", "default"], Notes: ["", "default"] };

  it("lists only an answer that comes from the default, with the label of its option", () => {
    const pages = read(all);
    expect(pages.flatMap((item) => item.items.map(({ title, value }) => [title, value]))).toEqual([["Is there a fire?", "No"], ["Limit", "Ten million"]]);
    expect(keptAnswers(pages)).toEqual({ Fire: "No", Limit: "10000000" });
  });

  it("counts as checked only while each value is the one that the person checked", () => {
    const seen = keptAnswers(read(all));
    expect(isChecked(read(all), seen)).toBe(true);
    expect(isChecked(read({ ...all, Fire: ["Yes", "default"] }), seen)).toBe(false);
    expect(isChecked(read({ ...all, Kite: ["No", "default"] }), seen)).toBe(false);
  });

  // The review of 2026-12-31: a fact that offers an answer to each of two questions is one decision, named by its fact.
  it("leaves out the questions that an open answers decision offers", () => {
    const pick = (name: string) => ({ name, parts: [], answers: [{ name, value: "Yes" }] });
    const decision = { kind: "answers", name: "Fire and limit", parts: [], picks: [pick("Fire"), pick("Limit")] } as unknown as Decision;
    expect(read(all, askedNames([decision]))).toEqual([]);
  });

  it("leaves out a question with an open decision, with no regard to case", () => {
    expect(names(read(all, ["FIRE"]))).toEqual(["Limit"]);
    expect(read({ Fire: ["Yes", "person"] })).toEqual([]);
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
