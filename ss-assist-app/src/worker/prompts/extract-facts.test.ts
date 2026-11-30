import { describe, expect, it } from "vitest";
import { EXTRACTION_SCHEMA } from "../../domain/ingest/mapping-schema";
import { EXTRACT_FACTS_OUTPUT_NAME, extractFactsFixedPart, extractFactsMessages } from "./extract-facts";

// Nic's decision of 2026-11-27, extract once: the model gets the submission alone, with no question set. All values
// are synthetic.

const SUBMISSION = "Synthetic submission. Start date: 1 June 2026.";

describe("the extract-facts prompt", () => {
  it("has an output name that the response_format method accepts", () => {
    expect(EXTRACT_FACTS_OUTPUT_NAME).toMatch(/^[a-z_]+$/);
  });

  it("sends the fixed part with the schema as the system message, and the submission alone as the user message", () => {
    const messages = extractFactsMessages(SUBMISSION);
    expect(messages).toEqual([
      { role: "system", content: extractFactsFixedPart() },
      { role: "user", content: `The submission:\n${SUBMISSION}` },
    ]);
    expect(extractFactsFixedPart()).toContain(JSON.stringify(EXTRACTION_SCHEMA));
    expect(extractFactsFixedPart()).not.toContain(SUBMISSION);
  });

  it("states the rules that code checks: exact quotes, the value as written, no id, and no question", () => {
    const fixed = extractFactsFixedPart();
    for (const words of ["exact text of the submission", "as the submission gives it", "Do not give an id", "no question set"]) expect(fixed).toContain(words);
  });

  // Task 9j: in a PDF transcript a label can stand between the lines of its value. The quote then comes in pieces.
  it("states the rule for a value whose label stands between its lines", () => {
    const fixed = extractFactsFixedPart();
    for (const words of ["its label can stand between those lines", "quoteMore", "in the order of the submission"]) expect(fixed).toContain(words);
  });

  // Task 9n, sub-task 6 (moved from the layout to the prompt, 2026-11-29): the transcript puts the tick boxes of a
  // wrapped label on the upper line of the pair. The model quoted the boxes after the last line of the label, and the
  // quote check dropped the facts. Task 9p, sub-task 2 extends the rule to any value, with tick marks as one example.
  it("states the rule for tick marks in the middle of a label that wraps to the next line", () => {
    const fixed = extractFactsFixedPart();
    for (const words of ["such as an amount or tick marks", 'The transcript of a PDF writes each tick box as "[x]" or "[ ]"']) expect(fixed).toContain(words);
  });

  // Task 9p, sub-task 2: a wrapped label can hold any value on its first line, such as an amount. The model quoted the
  // label first and the value last, and the quote check dropped the fact.
  it("states the rule for any value in the middle of a label that wraps to the next line", () => {
    const fixed = extractFactsFixedPart();
    for (const words of [
      "A value, such as an amount or tick marks, can stand in the middle of a label that runs on to the next line",
      "Rule 11 is the one exception to rule 3: here a quoteMore piece holds the rest of the label",
      "Copy the value exactly where the transcript writes it",
      "When the label goes on after the value, give the text up to and including the value as quote, and the rest of the label as a piece in quoteMore",
      "Never move the value to the end of the label",
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Task 9m, sub-task 4: a short value such as "No" or "1" occurs at many places, so its quote opens the wrong row. The
  // quote then takes the label and the value as pieces.
  it("states the rule for a short value that also occurs at other places of the submission", () => {
    const fixed = extractFactsFixedPart();
    for (const words of [
      "When the value is a short word or number that also occurs at other places of the submission",
      "include its label in the quote",
      // E3 on the branch of Task 9m: pieces on one line with " | " between them fail the quote check (Task 9k rule).
      "When the label and the value stand on the same line, give one quote from the label to the value",
      "copy the text between them exactly",
      "Only when the label stands on another line than the value, give the label as quote and the value in quoteMore",
    ]) {
      expect(fixed).toContain(words);
    }
    expect(fixed).not.toContain("give the label and the value as quote pieces");
  });

  // Task 9t, sub-task 2a: the model gave a CCTV fact the value "[x] [ ]", so the yes-only options of Task 9q did not
  // apply, and Clef put No first. The value of a tick-box fact is the word that the marked box stands for.
  it("states the rule for the value of a tick-box fact", () => {
    const fixed = extractFactsFixedPart();
    for (const words of [
      "12. For a tick box, the value is the option word that the marked box stands for, such as Yes or No from the column header above the box, or the word beside the box",
      "Never give the tick marks as the value",
      "Keep the marks in the quote",
      "When you cannot tell which word the marked box stands for, give the marks as the value",
      "Rule 12 is the one exception to rule 4",
      // Review O3 of Task 9t.
      "Rule 12 also changes rules 10 and 11 for a tick box: the quote holds the label and the marks, and the value is the option word",
      "13. Reply with the JSON object only",
    ]) {
      expect(fixed).toContain(words);
    }
  });
});
