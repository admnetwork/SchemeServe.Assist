import { describe, expect, it } from "vitest";
import { MODEL_WINDOW_TOKENS as WORKER_WINDOW } from "../../worker/routes/act";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Fact, Mapping } from "../../domain/ingest/facts";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { clefBody, MAPPING_TEXT, MODEL_WINDOW_TOKENS, readExtract, runMapping } from "./mapping-run";

describe("the model window of the browser slicer", () => {
  it("is the window that the act route checks", () => {
    expect(MODEL_WINDOW_TOKENS).toBe(WORKER_WINDOW);
  });
});

// T9e (Nic, 2026-11-27): Clef gets the quote of a misfit's fact as evidence, beside the value. Code takes the quote from
// the fact, never from model text. All names and values are synthetic.
describe("clefBody", () => {
  const SUBMISSION = "Synthetic submission.\nDay one uplift on buildings and contents | 30% & 15%\nRent received each year | £9,000";
  const UPLIFT = "Day one uplift on buildings and contents | 30% & 15%";
  const RENT = "Rent received each year | £9,000";
  const set = () =>
    setOf([
      page("Page1", [
        q("Bld_Uplift", "DropDown", { text: "Buildings day one uplift", options: ["15", "20", "35"].map((value) => ({ key: value, value })) }),
        q("Cnt_Uplift", "DropDown", { text: "Contents day one uplift", options: ["15", "20", "35"].map((value) => ({ key: value, value })) }),
        q("Rent_YN", "Radio", { text: "Loss of rent cover?", options: yesNo() }),
        q("Rent_SI", "Money", { text: "Rent" }),
      ], [show("Rent_SI", rule("Rent_YN", "EQUAL", "String", "Yes"))]),
    ]);
  const MODEL_TEXT = "Unique model text 7301";
  const facts: Fact[] = [
    { id: "f1", topic: "submission", label: MODEL_TEXT, value: "30% & 15%", source: "submission", quote: UPLIFT },
    { id: "f2", topic: "submission", label: MODEL_TEXT, value: "£9,000", source: "submission", quote: RENT },
  ];
  const mapping: Mapping = {
    facts,
    dispositions: [
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Bld_Uplift" }, value: `30% ${MODEL_TEXT}`, conversion: `Part "30%" of the fact. ${MODEL_TEXT}` },
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cnt_Uplift" }, value: "15", conversion: `Part "15%" of the fact. ${MODEL_TEXT}` },
      { factId: "f2", state: "mapped", destination: { kind: "question", name: "Rent_SI" }, value: "9000", conversion: MODEL_TEXT },
    ],
  };
  const bodies = () => {
    const checked = checkMapping(mapping, SUBMISSION, set(), "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", {});
    const byId = new Map(checked.facts.map((fact) => [fact.id, fact]));
    return decisions.flatMap((decision) => {
      const body = clefBody(decision, byId);
      return body === null ? [] : [body];
    });
  };

  it("gives a misfit the value, the quote of its fact as evidence, the question text, and the options", () => {
    expect(bodies().filter((body) => body.kind === "misfit")).toEqual([
      { task: "choose-option", kind: "misfit", question: "Buildings day one uplift", value: "30%", evidence: UPLIFT, options: ["15", "20", "35"] },
    ]);
  });

  it("gives a gate the quotes of its facts as evidence, as before", () => {
    expect(bodies().filter((body) => body.kind === "gate")).toEqual([
      { task: "choose-option", kind: "gate", question: "Loss of rent cover?", evidence: RENT, options: ["Yes", "No"] },
    ]);
  });

  it("puts no model text in any body", () => {
    const all = bodies();
    expect(all).toHaveLength(2);
    expect(JSON.stringify(all)).not.toContain(MODEL_TEXT);
  });

  it("gives no body for a misfit whose facts are not in the map, so no evidence goes from another source", () => {
    const checked = checkMapping(mapping, SUBMISSION, set(), "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
    const misfit = resolveDecisions(checked, set(), "FirstPremium", {}).find((decision) => decision.kind === "misfit")!;
    expect(clefBody(misfit, new Map())).toBeNull();
  });
});

// Task 9j (Nic, 2026-11-28): the browser checks each quote again, also a quote in pieces. A fact that the route or the
// browser dropped goes to the note with its quote and its value. The count stays. A synthetic address only.
describe("readExtract", () => {
  const SUBMISSION = "Trade      Synthetic Tea Room\n           12\n           Mill Lane\nPremises address\n           Northtown\n           NT1 2AB\n";
  const kept = { id: "fact-1", label: "Premises address", value: "12 Mill Lane, Northtown, NT1 2AB", quote: "12 Mill Lane … Northtown NT1 2AB", quoteParts: ["12 Mill Lane", "Northtown NT1 2AB"] };
  const reversed = { id: "fact-2", label: "Premises address", value: "Northtown", quote: "Northtown … 12 Mill Lane", quoteParts: ["Northtown", "12 Mill Lane"] };
  const routeDrop = { index: 1, reason: "quote-not-found", quote: "Trade: tea room", value: "tea room", label: "Trade" };

  it("keeps a fact whose pieces are in the submission, and lists each dropped fact with its quote and value", () => {
    const read = readExtract({ facts: [kept, reversed], dropped: [routeDrop, { index: 4, reason: "quote-not-found" }], model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION);
    expect(read?.facts).toEqual([{ ...kept, topic: "submission", source: "submission" }]);
    // Two drops of the route and one drop of the browser. A route drop with no quote counts, but has no line in the list.
    expect(read?.dropped).toBe(3);
    expect(read?.droppedFacts).toEqual([
      { quote: "Trade: tea room", value: "tea room", label: "Trade" },
      { quote: "Northtown … 12 Mill Lane", value: "Northtown", label: "Premises address" },
    ]);
    // Task 35: the count of dropped quotes by reason. The route found two quotes not in the submission, the browser one.
    expect(read?.drops).toEqual([
      { reason: "worker-check", count: 2 },
      { reason: "browser-check", count: 1 },
    ]);
  });

  it("refuses quote pieces that are not a list of text", () => {
    expect(readExtract({ facts: [{ ...kept, quoteParts: "12 Mill Lane" }], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION)).toBeNull();
  });

  // Review R1: the quote goes to the review, to Clef, and to a calculation, so it must be the pieces joined.
  it("refuses one piece, or a quote that is not the pieces joined", () => {
    const body = (fact: Record<string, unknown>) => ({ facts: [fact], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 1000 });
    expect(readExtract(body({ ...kept, quote: "Date of birth 01/01/1950", quoteParts: ["Mill Lane"] }), SUBMISSION)).toBeNull();
    expect(readExtract(body({ ...kept, quote: "Date of birth 01/01/1950" }), SUBMISSION)).toBeNull();
  });

  // Review N1: with no label from the model, code gives the value as the label. The note then shows no label, so the
  // value does not show twice.
  it("lists a fact that the browser dropped with the label of the model only", () => {
    const noLabel = { id: "fact-3", label: "Southtown", value: "Southtown", quote: "Southtown" };
    const read = readExtract({ facts: [noLabel], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION);
    expect(read?.droppedFacts).toEqual([{ quote: "Southtown", value: "Southtown" }]);
  });
});

// 2026-12-02: the route repairs model text with broken encoding and counts the repaired texts. The browser keeps the
// count for the review.
describe("readExtract with repaired texts", () => {
  const SUBMISSION = "Buildings sum insured: £250,000\n";
  const fact = { id: "fact-1", label: "Sum insured", value: "£250,000", quote: "Buildings sum insured: £250,000" };

  it("reads the repaired facts, and leaves out an item that is not a repair", () => {
    const repaired = [{ index: 0, before: "Buildings sum insured: Â£250,000", after: "Buildings sum insured: £250,000", label: "Sum insured" }, { index: 1 }];
    expect(readExtract({ facts: [fact], dropped: [], repaired, model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION)?.repairedFacts).toEqual([
      { before: "Buildings sum insured: Â£250,000", after: "Buildings sum insured: £250,000", label: "Sum insured" },
    ]);
  });

  it("reads no repaired facts as an empty list", () => {
    expect(readExtract({ facts: [fact], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION)?.repairedFacts).toEqual([]);
  });
});

// Task 9ad: the model gave one fact twice in one extract reply. The browser keeps one copy before the units map the facts.
describe("readExtract with a fact given twice", () => {
  const SUBMISSION = "Disclosure\nhad an insurance cancelled        [ ]   [x]\nhad special terms imposed         [ ]   [x]\n";
  const first = { id: "fact-1", label: "Insurance cancelled", value: "No", quote: "had an insurance cancelled        [ ]   [x]" };
  const other = { id: "fact-2", label: "Special terms imposed", value: "No", quote: "had special terms imposed         [ ]   [x]" };

  it("keeps the first copy only, and counts no drop", () => {
    const read = readExtract({ facts: [first, other, { ...first, id: "fact-3" }], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 1000 }, SUBMISSION);
    expect(read?.facts.map((fact) => fact.id)).toEqual(["fact-1", "fact-2"]);
    expect(read?.dropped).toBe(0);
    expect(read?.merged).toBe(1);
  });
});

// Task 18d: a PDF form whose field values Assist read. When the model still finds no facts, a new drop of the same file
// gives the same text, so the message does not ask for one. All values are synthetic.
describe("runMapping with no facts", () => {
  const set = () => setOf([page("Page1", [q("Trade", "Text", { text: "Trade" })])]);
  const run = (formFieldValues?: number) =>
    runMapping({
      send: async () => new Response(JSON.stringify({ facts: [], dropped: [], model: "@cf/zai-org/glm-5.3", durationMs: 4000, issues: [] }), { status: 200, headers: { "content-type": "application/json" } }),
      submission: "Page 1\nName of firm Synthetic Studio",
      set: set(),
      quoteType: "FirstPremium",
      defaults: {},
      lookups: new Map(),
      onProgress: () => undefined,
      current: () => true,
      signal: new AbortController().signal,
      ...(formFieldValues === undefined ? {} : { formFieldValues }),
    });

  it("asks for a new drop when the file has no form field values", async () => {
    expect(await run()).toEqual({ ok: false, text: MAPPING_TEXT.noFacts });
    expect(await run(0)).toEqual({ ok: false, text: MAPPING_TEXT.noFacts });
  });

  it("says that Assist read the form field values, and does not ask for a new drop", async () => {
    const outcome = await run(97);
    expect(outcome).toEqual({ ok: false, text: MAPPING_TEXT.noFactsFromFields(97) });
    expect(MAPPING_TEXT.noFactsFromFields(97)).toBe(
      "The model found no facts in the submission, so the review did not open. Assist read 97 form field values of the PDF, so a new drop of the same file gives the same text. Answer the required questions by hand.",
    );
    expect(MAPPING_TEXT.noFactsFromFields(1)).toContain("Assist read 1 form field value of the PDF,");
  });
});
