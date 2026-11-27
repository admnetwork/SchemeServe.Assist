import { describe, expect, it } from "vitest";
import { factsFromExtraction, parseExtraction, parseUnitReply } from "./extraction";

// Nic's decision of 2026-11-27, extract once: one call gives the facts of the submission, and code gives each fact its
// id. Each unit then gives dispositions for the given ids only. All values are synthetic.

const SUBMISSION = "Proposer: Synthetic Holdings Ltd.\nStart date:   1 June 2026.\nRoof: thatch.";

describe("parseExtraction", () => {
  it("reads a list of facts with a quote, a value, and an optional label", () => {
    const read = parseExtraction({
      facts: [
        { quote: "Start date: 1 June 2026", value: "1 June 2026", label: "Start date" },
        { quote: "Roof: thatch", value: "thatch", label: null },
        { quote: "Proposer: Synthetic Holdings Ltd", value: "Synthetic Holdings Ltd" },
      ],
    });
    expect(read).toEqual({
      ok: true,
      facts: [
        { quote: "Start date: 1 June 2026", value: "1 June 2026", label: "Start date" },
        { quote: "Roof: thatch", value: "thatch" },
        { quote: "Proposer: Synthetic Holdings Ltd", value: "Synthetic Holdings Ltd" },
      ],
    });
  });

  it.each([
    ["no facts field", {}],
    ["an extra field", { facts: [], dispositions: [] }],
    ["a fact with an id from the model", { facts: [{ id: "fact-1", quote: "x", value: "x" }] }],
    ["a fact with an empty quote", { facts: [{ quote: " ", value: "x" }] }],
    ["a fact with no value", { facts: [{ quote: "x" }] }],
    ["a fact with a label that is not text", { facts: [{ quote: "x", value: "x", label: 3 }] }],
  ])("refuses %s", (_name, value) => {
    expect(parseExtraction(value).ok).toBe(false);
  });
});

describe("factsFromExtraction", () => {
  it("gives each fact an id made by code, and drops a fact whose quote is not in the submission, with a report", () => {
    const result = factsFromExtraction(
      [
        { quote: "Start date: 1 June 2026", value: "1 June 2026", label: "Start date" },
        { quote: "Claims: none in five years", value: "none" },
        { quote: "Roof:   thatch", value: "thatch" },
      ],
      SUBMISSION,
    );
    expect(result.facts).toEqual([
      { id: "fact-1", topic: "submission", label: "Start date", value: "1 June 2026", source: "submission", quote: "Start date: 1 June 2026" },
      // With no label, the label is the value.
      { id: "fact-2", topic: "submission", label: "thatch", value: "thatch", source: "submission", quote: "Roof:   thatch" },
    ]);
    // The report names the place of the fact in the reply. It holds no text of the fact.
    expect(result.dropped).toEqual([{ index: 1, reason: "quote-not-found" }]);
  });
});

describe("factsFromExtraction: a definition list", () => {
  // The form of a markdown definition list. Synthetic values only.
  const LIST = "Broker firm\n: Synthetic Brokers Ltd\n\nHolding broker?\n: Yes\n";

  it("keeps a quote that joins a term and its definition as a reader sees them", () => {
    const result = factsFromExtraction(
      [
        { quote: "Broker firm: Synthetic Brokers Ltd", value: "Synthetic Brokers Ltd" },
        { quote: "Holding broker? Yes", value: "Yes" },
        { quote: "Broker firm\n: Synthetic Brokers Ltd", value: "Synthetic Brokers Ltd" },
        { quote: "Broker firm: Synthetic Broker Ltd", value: "Synthetic Broker Ltd" },
        // Review R1: the old fold accepted these two forms.
        { quote: "Broker firm : Synthetic Brokers Ltd", value: "Synthetic Brokers Ltd" },
        { quote: "Holding broker? : Yes", value: "Yes" },
      ],
      LIST,
    );
    expect(result.facts.map((fact) => fact.id)).toEqual(["fact-1", "fact-2", "fact-3", "fact-4", "fact-5"]);
    expect(result.dropped).toEqual([{ index: 3, reason: "quote-not-found" }]);
  });
});

describe("parseUnitReply", () => {
  it("reads the dispositions of a unit for the given fact ids", () => {
    const read = parseUnitReply({
      dispositions: [
        { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
        { factId: "fact-2", state: "needs clarification", question: "Which roof?", destination: null },
        { factId: "fact-3", state: "replaced", reason: "A later date.", replacedBy: "fact-1" },
        { factId: "fact-4", state: "not relevant", reason: "A greeting." },
      ],
    });
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.dispositions.map((d) => d.state)).toEqual(["mapped", "needs clarification", "replaced", "not relevant"]);
  });

  it.each([
    ["a list of facts", { facts: [], dispositions: [] }],
    ["no dispositions", {}],
    ["the state not mapped, which code gives", { dispositions: [{ factId: "fact-1", state: "not mapped", reason: "x" }] }],
    ["an unknown state", { dispositions: [{ factId: "fact-1", state: "guessed", reason: "x" }] }],
  ])("refuses %s", (_name, value) => {
    expect(parseUnitReply(value).ok).toBe(false);
  });

  // Task 9g (E3 run 4, 2026-11-27): a raw double quote after "Part " ended the JSON string, and the reply stopped there.
  // The reply was valid JSON, so each later fact of the unit got a silent "not mapped". A conversion that is a bare
  // "Part" shows a reply cut at the part marker, so the unit fails and its pages show as not covered.
  const cut = (conversion: string) => ({
    dispositions: [
      { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
      { factId: "fact-2", state: "mapped", destination: { kind: "question", name: "Bld_Years" }, value: "3", conversion },
    ],
  });

  it.each([["Part "], ["Part"], ["  Part\n"], ["part"]])("refuses a reply whose conversion is a bare part marker, %j", (conversion) => {
    const read = parseUnitReply(cut(conversion));
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.errors).toEqual(["dispositions[1] is not a valid disposition."]);
  });

  it("reads a conversion that names its part in guillemets", () => {
    expect(parseUnitReply(cut("Part «3» of the fact, for buildings.")).ok).toBe(true);
  });
});
