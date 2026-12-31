import { describe, expect, it } from "vitest";
import { col, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import type { AnswerSource, DraftAnswer, SourcedAnswer } from "../quote/quote-answers";
import { allQuestions, withoutPersonAnswers, withPersonAnswers } from "./all-questions";

// The list of every question in play with its answer. Synthetic sets only.

const body = (answers: Record<string, [string, AnswerSource]>): SourcedAnswer[] => Object.entries(answers).map(([questionName, [value, source]]) => ({ questionName, value, source }));
const draft = (answers: Record<string, [string, AnswerSource]>) => new Map(Object.entries(answers).map(([name, [value, source]]): [string, DraftAnswer] => [name, { value, source }]));

const set = setOf([
  page(
    "Risk",
    [
      q("Heading", "Title", { text: "The risk" }),
      q("Any_Loss", "Radio", { required: true, text: "Any loss?", options: yesNo() }),
      q("Loss_Notes", "Text", { required: true, text: "Notes of the loss" }),
      q("Loss_Table", "TableControl", { columns: [col("Date", "DatePicker", { required: true }), col("Paid", "Money")] }),
      q("Premium_Total", "Total"),
      q("Contact", "Client.ContactName", { required: true }),
    ],
    [show("Loss_Notes", rule("Any_Loss", "EQUAL", "String", "Yes")), show("Loss_Table", rule("Any_Loss", "EQUAL", "String", "Yes"))],
    { pageTitle: "The risk" },
  ),
  page("Empty", [q("Space", "Spacer")]),
]);
const names = (answers: Record<string, [string, AnswerSource]>) => allQuestions(set, body(answers), new Map(), "FirstPremium").flatMap(({ rows }) => rows.map((row) => row.name));

describe("allQuestions", () => {
  it("lists each question in play that a person can answer, and leaves out headings, tables, and figures", () => {
    expect(names({ Any_Loss: ["No", "fact"] })).toEqual(["Any_Loss", "Contact"]);
    expect(names({ Any_Loss: ["Yes", "fact"] })).toEqual(["Any_Loss", "Loss_Notes", "Loss_Table_Date_Row#0", "Loss_Table_Paid_Row#0", "Contact"]);
  });

  it("gives each row of a table its own questions", () => {
    const rows = names({ Any_Loss: ["Yes", "fact"], "Loss_Table_Date_Row#0": ["2026-01-02", "fact"], "Loss_Table_Date_Row#1": ["2026-01-03", "person"] });
    expect(rows.filter((name) => name.startsWith("Loss_Table_Date"))).toEqual(["Loss_Table_Date_Row#0", "Loss_Table_Date_Row#1"]);
  });

  it("gives the value and the source, and the person's source for a composite that the person changed", () => {
    const answers = { Any_Loss: ["No", "default"], Contact_Title: ["Ms", "fact"], Contact_Surname: ["Pell", "person"] } as Record<string, [string, AnswerSource]>;
    const [{ title, rows }] = allQuestions(set, body(answers), draft({ contact_surname: ["Pell", "person"] }), "FirstPremium") as [ReturnType<typeof allQuestions>[number]];
    expect(title).toBe("The risk");
    expect(rows[0]).toMatchObject({ source: "default", byPerson: false, values: { Any_Loss: "No" } });
    expect(rows[1]).toMatchObject({ source: "person", byPerson: true, values: { Contact_Title: "Ms", Contact_Firstname: "", Contact_Surname: "Pell" } });
  });
});

describe("the answers of the person in the draft", () => {
  it("replaces a name in any case, and keeps an empty answer", () => {
    expect([...withPersonAnswers(draft({ any_loss: ["Yes", "clef"], Other: ["1", "clef"] }), { Any_Loss: "" })]).toEqual([
      ["Other", { value: "1", source: "clef" }],
      ["Any_Loss", { value: "", source: "person" }],
    ]);
  });

  it("treats _Row1 of a quote request and _Row#1 as one cell, for a change and for a take back", () => {
    const own = withPersonAnswers(draft({ T_C_Row1: ["old", "request"] }), { "T_C_Row#1": "new" });
    expect([...own]).toEqual([["T_C_Row#1", { value: "new", source: "person" }]]);
    expect([...withoutPersonAnswers(own, ["T_C_Row#1"], [{ questionName: "T_C_Row1", value: "old" }])]).toEqual([["T_C_Row1", { value: "old", source: "request" }]]);
  });

  it("takes back only the answers of the person, and brings back the answer of a quote request", () => {
    const own = draft({ Any_Loss: ["No", "person"], Other: ["1", "clef"] });
    expect([...withoutPersonAnswers(own, ["any_loss", "Other"]).keys()]).toEqual(["Other"]);
    expect(withoutPersonAnswers(own, ["Any_Loss"], [{ questionName: "Any_Loss", value: "Yes" }]).get("Any_Loss")).toEqual({ value: "Yes", source: "request" });
  });
});
