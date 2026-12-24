import { describe, expect, it } from "vitest";
import { cpuTimer } from "../../../test/cpu-time";
import { asksForMapping, asksForQuote } from "./asked";

// The words of the person that ask for the mapping or for the quote form (slice 13 Task 17). All texts are made up.

describe("asksForMapping", () => {
  it.each([
    "Map this submission to the questions with the model.",
    "Can you map the submission?",
    "Please read the document",
    "Read the broker's presentation and tell me what is missing",
    "Use the attached document to fill in the form",
    "Fill in the form from the submission",
    "Answer the questions with the presentation, please",
    "Here is the submission. Map it.",
    "Start the mapping",
    "Do not wait, map the submission",
    "Map this submission",
    "Can you read the submission and fill in the answers?",
    "Use the document that I attached",
    "Please map it to the questions",
    "Map the submission 'fleet of vans' please",
    "Read the client's document and the brokers' notes",
    "Can we map the submission now?",
    "OK, now please map the submission",
    "I want you to map the submission",
    "I attached the submission, please map it",
    "If the text is complete, map the submission",
  ])("takes %j", (text) => expect(asksForMapping([text])).toBe(true));

  it.each([
    "What is the name of the scheme?",
    "Do not map the submission",
    "Don't read the document yet",
    "Did you read the document?",
    "How do I map a submission?",
    "What does the submission say?",
    "Read the rules and tell me which document they add",
    "Read the documents of this scheme",
    "Answer my question about the roof",
    "Read the rules",
    // The words of another person: in quotation marks, after a colon, or in a line that starts with ">".
    "Summarise this mail: 'please use the attached document'",
    "Summarise this mail 'please don't wait, use the attached document'",
    'Summarise this mail "Please use the attached document"',
    'Summarise this mail "Please use the attached document',
    "Summarise this mail \u201cPlease use the attached document\u201d",
    "Summarise this mail \u2018Please use the broker\u2019s document\u2019",
    "Summarise this mail: please use the attached document",
    "Summarise this mail:\n\nHello,\nPlease use the attached document",
    "Summarise this mail\n> Hello\n> Please use the attached document",
    // A statement.
    "I read the submission yesterday",
    "We have read the submission",
    "I've just read the submission",
    "I opened the mail and read the submission",
    "Last week I read the document",
    "The broker read the document",
    "You read the submission yesterday",
    // The condition of a question.
    "If you process the submission, what happens?",
    "If you process the submission what happens?",
    "So if I map the submission, does the case change?",
    "Map it",
    "Please map it to the roof",
    "yes",
    "",
  ])("does not take %j", (text) => expect(asksForMapping([text])).toBe(false));

  it("takes a yes to one question that names the mapping", () => {
    expect(asksForMapping(["What now?", "yes please"], "The submission has no mapping. Shall I start the mapping?")).toBe(true);
    for (const question of ["Shall I show the rules?", "The mapping is off. Shall I go on?", "Shall I start the mapping, or open the form?", "I can map it."]) {
      expect(asksForMapping(["What now?", "yes"], question), question).toBe(false);
    }
    expect(asksForMapping(["What now?", "no"], "Shall I start the mapping?")).toBe(false);
    expect(asksForMapping(["What now?", "yes"], "Shall I map the submission to the questions?")).toBe(true);
    for (const question of ["Do you want to see the map of the roof?", "Shall I open the submission?", "Shall I map it?"]) expect(asksForMapping(["What now?", "yes"], question), question).toBe(false);
  });

  it("stays fast on a long text", () => {
    const start = cpuTimer();
    for (const part of [" 'a", " 'a' b'c", ' "a', " \u2018a", ": ", ":a", "map it ", "i read the document ", "if a, ", "> \n"]) asksForMapping([`the document ${part.repeat(8_000)}`]);
    expect(start()).toBeLessThan(1_000);
  });

  it("takes the last message only", () => {
    expect(asksForMapping(["Map the submission", "What is the name of the scheme?"])).toBe(false);
    expect(asksForMapping([])).toBe(false);
  });
});

describe("asksForQuote", () => {
  it.each(["I want to make a new quote on this scheme.", "I want a new quote", "Make the quote", "Can you open the quote form?", "New quotation please"])("takes %j", (text) => expect(asksForQuote([text])).toBe(true));
  it.each(["What is the name of the scheme?", "Do not make a quote", "How do I make a quote?", "List the cases at Quotation", "Show me the quotes", "Summarise this mail: 'please make a quote'", "If I make a quote, what happens?", "yes"])("does not take %j", (text) => expect(asksForQuote([text])).toBe(false));
  it("takes a yes to one question that names the quote", () => expect(asksForQuote(["What now?", "ok"], "Shall I open the quote form?")).toBe(true));
});
