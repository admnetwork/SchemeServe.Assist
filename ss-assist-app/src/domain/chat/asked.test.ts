import { describe, expect, it } from "vitest";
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
    "yes",
    "",
  ])("does not take %j", (text) => expect(asksForMapping([text])).toBe(false));

  it("takes a yes to one question that names the mapping", () => {
    expect(asksForMapping(["What now?", "yes please"], "The submission has no mapping. Shall I start the mapping?")).toBe(true);
    for (const question of ["Shall I show the rules?", "The mapping is off. Shall I go on?", "Shall I start the mapping, or open the form?", "I can map it."]) {
      expect(asksForMapping(["What now?", "yes"], question), question).toBe(false);
    }
    expect(asksForMapping(["What now?", "no"], "Shall I start the mapping?")).toBe(false);
  });

  it("takes the last message only", () => {
    expect(asksForMapping(["Map the submission", "What is the name of the scheme?"])).toBe(false);
    expect(asksForMapping([])).toBe(false);
  });
});

describe("asksForQuote", () => {
  it.each(["I want to make a new quote on this scheme.", "I want a new quote", "Make the quote", "Can you open the quote form?", "New quotation please"])("takes %j", (text) => expect(asksForQuote([text])).toBe(true));
  it.each(["What is the name of the scheme?", "Do not make a quote", "How do I make a quote?", "List the cases at Quotation", "Show me the quotes", "yes"])("does not take %j", (text) => expect(asksForQuote([text])).toBe(false));
  it("takes a yes to one question that names the quote", () => expect(asksForQuote(["What now?", "ok"], "Shall I open the quote form?")).toBe(true));
});
