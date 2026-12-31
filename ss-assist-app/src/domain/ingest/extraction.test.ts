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
    // The report names the place of the fact in the reply, and gives its quote and its value for the note (Task 9j).
    expect(result.dropped).toEqual([{ index: 1, reason: "quote-not-found", quote: "Claims: none in five years", value: "none" }]);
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
    expect(result.dropped).toEqual([{ index: 3, reason: "quote-not-found", quote: "Broker firm: Synthetic Broker Ltd", value: "Synthetic Broker Ltd" }]);
  });
});

// Task 9j (Nic, 2026-11-28): a label can stand between the lines of its value. The model then gives the quote in
// pieces: quote is the first piece, and quoteMore holds the next pieces. A synthetic address only.
describe("parseExtraction and factsFromExtraction: a quote in pieces", () => {
  const LAYOUT = "Trade      Synthetic Tea Room\n           12\n           Mill Lane\nPremises address\n           Northtown\n           NT1 2AB\n";

  it("reads the next pieces of a quote, and reads quoteMore of null or an empty list as absent", () => {
    const read = parseExtraction({
      facts: [
        { quote: "12 Mill Lane", quoteMore: ["Northtown NT1 2AB"], value: "12 Mill Lane, Northtown, NT1 2AB", label: "Premises address" },
        { quote: "Synthetic Tea Room", quoteMore: null, value: "Synthetic Tea Room", label: null },
        { quote: "Northtown", quoteMore: [], value: "Northtown" },
      ],
    });
    expect(read).toEqual({
      ok: true,
      facts: [
        { quote: "12 Mill Lane", quoteMore: ["Northtown NT1 2AB"], value: "12 Mill Lane, Northtown, NT1 2AB", label: "Premises address" },
        { quote: "Synthetic Tea Room", value: "Synthetic Tea Room" },
        { quote: "Northtown", value: "Northtown" },
      ],
    });
  });

  it.each([
    ["quoteMore as text", { quote: "x", quoteMore: "y", value: "x" }],
    ["quoteMore with an empty piece", { quote: "x", quoteMore: [" "], value: "x" }],
    ["quoteMore with a piece that is not text", { quote: "x", quoteMore: [3], value: "x" }],
  ])("refuses %s", (_name, item) => {
    expect(parseExtraction({ facts: [item] }).ok).toBe(false);
  });

  it("keeps a fact whose pieces are in the submission, and gives the pieces and their joined quote", () => {
    const result = factsFromExtraction(
      [
        { quote: "12\nMill Lane", quoteMore: ["Northtown\nNT1 2AB"], value: "12 Mill Lane, Northtown, NT1 2AB", label: "Premises address" },
        { quote: "12 Mill Lane", quoteMore: ["Southtown NT1 2AB"], value: "12 Mill Lane, Southtown, NT1 2AB", label: "Premises address" },
      ],
      LAYOUT,
    );
    expect(result.facts).toEqual([
      {
        id: "fact-1",
        topic: "submission",
        label: "Premises address",
        value: "12 Mill Lane, Northtown, NT1 2AB",
        source: "submission",
        quote: "12\nMill Lane … Northtown\nNT1 2AB",
        quoteParts: ["12\nMill Lane", "Northtown\nNT1 2AB"],
      },
    ]);
    expect(result.dropped).toEqual([
      {
        index: 1,
        reason: "quote-not-found",
        quote: "12 Mill Lane … Southtown NT1 2AB",
        quoteParts: ["12 Mill Lane", "Southtown NT1 2AB"],
        value: "12 Mill Lane, Southtown, NT1 2AB",
        label: "Premises address",
      },
    ]);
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

// A model reply of 2026-12-02 gave each "£" as "Â£" (UTF-8 read as Latin-1). The transcript was correct, so the quote
// check dropped each fact whose quote held "Â£". Code repairs a fact only when its quote fails and the repaired quote
// passes (review R2). All texts are synthetic.
describe("model text with broken encoding", () => {
  const TRANSCRIPT = "Buildings sum insured: £250,000\nCafé on the high street.";

  it("repairs the quote, the value, and the label of a fact, so that the fact passes the quote check, and lists it", () => {
    const read = parseExtraction({ facts: [{ quote: "Buildings sum insured: Â£250,000", value: "Â£250,000", label: "Sum insured in Â£" }, { quote: "Café on the high street", value: "Café" }] });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const result = factsFromExtraction(read.facts, TRANSCRIPT);
    expect(result.dropped).toEqual([]);
    expect(result.facts).toEqual([
      { id: "fact-1", topic: "submission", label: "Sum insured in £", value: "£250,000", source: "submission", quote: "Buildings sum insured: £250,000" },
      { id: "fact-2", topic: "submission", label: "Café", value: "Café", source: "submission", quote: "Café on the high street" },
    ]);
    expect(result.repaired.length).toBeGreaterThanOrEqual(1);
    expect(result.repaired).toEqual([{ index: 0, before: "Buildings sum insured: Â£250,000", after: "Buildings sum insured: £250,000", label: "Sum insured in £" }]);
  });

  it("repairs the quote pieces of a fact", () => {
    const result = factsFromExtraction([{ quote: "Â£250,000", quoteMore: ["CafÃ©"], value: "£250,000" }], TRANSCRIPT);
    expect(result.facts[0]?.quoteParts).toEqual(["£250,000", "Café"]);
    expect(result.repaired).toEqual([{ index: 0, before: "Â£250,000 … CafÃ©", after: "£250,000 … Café" }]);
  });

  // Review R2: a transcript that itself holds "Â£", quoted exactly, keeps the quote of the model.
  it("keeps a quote that is in the transcript as it is, and lists no repair", () => {
    const result = factsFromExtraction([{ quote: "Sum insured Â£250,000", value: "Â£250,000" }], "Sum insured Â£250,000 as typed.");
    expect(result.facts).toEqual([{ id: "fact-1", topic: "submission", label: "Â£250,000", value: "Â£250,000", source: "submission", quote: "Sum insured Â£250,000" }]);
    expect(result.repaired).toEqual([]);
  });

  // Review R1: real text in a quote stays as it is.
  it("keeps a fact with real accents and symbols as it is", () => {
    const text = "CAFÉ\u2019S BAR. 3×£500.";
    const result = factsFromExtraction([{ quote: text, value: "CAFÉ\u2019S BAR" }], text);
    expect(result.facts[0]?.quote).toBe(text);
    expect(result.repaired).toEqual([]);
  });

  it("drops a fact whose repaired quote also fails, with the quote of the model", () => {
    const result = factsFromExtraction([{ quote: "Contents Â£9,999", value: "Â£9,999" }], TRANSCRIPT);
    expect(result.facts).toEqual([]);
    expect(result.dropped).toEqual([{ index: 0, reason: "quote-not-found", quote: "Contents Â£9,999", value: "Â£9,999" }]);
    expect(result.repaired).toEqual([]);
  });

  it("repairs the texts of a unit reply and counts them", () => {
    const read = parseUnitReply({
      dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Bld_Sum" }, value: "250000", conversion: "Â£250,000 as a number." }],
    });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.repaired).toBe(1);
      const first = read.dispositions[0];
      expect(first?.state === "mapped" ? first.conversion : null).toBe("£250,000 as a number.");
    }
  });

  // Review R1: the narrow rule keeps real text of a unit reply as it is.
  it("keeps real accents and symbols in a unit reply", () => {
    const reason = "CAFÉ\u2019S BAR, CAFÉ\u00A0LTD, 3×£500, Café\u00A0£3.50.";
    const read = parseUnitReply({ dispositions: [{ factId: "fact-1", state: "not relevant", reason }] });
    expect(read.ok && read.repaired).toBe(0);
    if (read.ok) expect(read.dispositions[0]).toEqual({ factId: "fact-1", state: "not relevant", reason });
  });

  // Review N2: the browser reads the body of the route again with no repair.
  it("repairs nothing when repair is false", () => {
    const read = parseUnitReply({ dispositions: [{ factId: "fact-1", state: "not relevant", reason: "Â£5" }] }, { repair: false });
    expect(read.ok && read.repaired).toBe(0);
    if (read.ok) expect(read.dispositions[0]).toEqual({ factId: "fact-1", state: "not relevant", reason: "Â£5" });
  });

  it("counts 0 for a reply with no broken encoding", () => {
    const read = parseUnitReply({ dispositions: [{ factId: "fact-1", state: "not relevant", reason: "A greeting." }] });
    expect(read.ok && read.repaired).toBe(0);
  });
});

// The model gave a statement that wraps as one text, with the marks at its end (2026-12-31). Made-up statements only.
describe("factsFromExtraction: a statement that wraps, with its tick boxes on another line", () => {
  const pad = (left: string, middle: string, marks = "") => `${left.padEnd(30)}${middle.padEnd(60)}${marks}`.trimEnd();
  const FORM = [
    pad("Tick each one that", "", "Yes No"),
    pad("applies to any", "had a boat, a barge, or a raft that was not"),
    pad("owner:", "moored in a dock or that has any", "[ ]   [x]"),
    pad("Also tell us if", "repairs to do"),
    pad("they have, at", ""),
    pad("", "been the owner of a kite or been the owner of"),
    pad("any time", "", "[ ]   [x]"),
    pad("", "a glider or a balloon"),
    pad("", "had a lamp refused", "[x]   [ ]"),
  ].join("\n");
  const read = (quote: string, form = FORM) => factsFromExtraction([{ quote, value: "No", label: "Made up" }], form);

  it("puts the marks back on the last line of the quote", () => {
    const { facts, dropped } = read("had a boat, a barge, or a raft that was not moored in a dock or that has any      [ ]   [x]");
    expect(dropped).toEqual([]);
    expect(facts[0]).toMatchObject({ value: "No", quoteParts: ["had a boat, a barge, or a raft that was not", "moored in a dock or that has any", "[ ]   [x]"] });
  });

  it("puts the marks back on the line between two lines of the statement", () => {
    const { facts, dropped } = read("been the owner of a kite or been the owner of a glider or a balloon      [ ]   [x]");
    expect(dropped).toEqual([]);
    expect(facts[0]).toMatchObject({ quoteParts: ["been the owner of a kite or been the owner of", "[ ]   [x]", "a glider or a balloon"] });
  });

  it.each([
    ["other marks", "been the owner of a kite or been the owner of a glider or a balloon [x] [ ]"],
    ["other words", "been the owner of a kite or been the owner of a glider or a drone [ ] [x]"],
    ["a skipped line", "had a boat, a barge, or a raft that was not repairs to do [ ] [x]"],
    ["two statements", "a glider or a balloon had a lamp refused [ ] [x]"],
    ["a part of a line", "the owner of a kite or been the owner of a glider or a balloon [ ] [x]"],
    ["marks of the next statement", "been the owner of a kite or been the owner of [ ] [x]"],
  ])("still drops a quote with %s", (_name, quote) => {
    expect(read(quote).dropped).toHaveLength(1);
  });

  const QUOTE = "Refused a kite or had a lamp cancelled [ ] [x]";
  const marked = (text: string, marks = "") => `${text.padEnd(42)}${marks}`.trimEnd();
  it.each([
    ["an indented statement between its lines", [marked("Refused a kite or"), marked("    Owned a glider", "[ ]   [x]"), "had a lamp cancelled", marked("", "[x]   [ ]")]],
    ["a second column with the marks", [marked("Refused a kite or        Owned a glider", "[ ]   [x]"), "had a lamp cancelled"]],
    ["a repeat with other marks", ["Refused a kite or", marked("", "[x]   [ ]"), "had a lamp cancelled", "Director", "Refused a kite or", marked("", "[ ]   [x]"), "had a lamp cancelled"]],
  ])("never takes the marks of another statement: %s", (_name, form) => {
    expect(read(QUOTE, form.join("\n")).dropped).toHaveLength(1);
  });

  it("still drops a quote that has two places", () => {
    expect(read("been the owner of a kite or been the owner of a glider or a balloon [ ] [x]", `${FORM}\n\n${FORM}`).dropped).toHaveLength(1);
  });
});

describe("factsFromExtraction: a label that leaves out the not of the form", () => {
  const labelOf = (quote: string, value: string, label: string, quoteMore: string[] = []) =>
    factsFromExtraction([{ quote, quoteMore, value, label }], [quote, ...quoteMore].join("\n")).facts[0]!.label;

  it.each([
    ["The shop is not self contained [ ] [x]", "No", "Shop self contained", ["with its own door"], "The shop is not self contained"],
    ["The tenant is not the sole occupant", "No", "Sole occupant", ["[other than offices [ ] [x]", "or homes]"], "The tenant is not the sole occupant [other than offices"],
    ["Stock is not kept outside | Yes", "Yes", "Stock outside", [], "Stock is not kept outside"],
    ["Stock is not kept outside | **No**", "No", "Stock outside", [], "Stock is not kept outside"],
    ["Stock is not kept outside: No.", "No.", "Stock outside", [], "Stock is not kept outside"],
    ["Stock is not kept outside Yes [ ] No [x]", "No", "Stock outside", [], "Stock is not kept outside"],
    ["Stock is not kept outside ☐ ☒", "No", "Stock outside", [], "Stock is not kept outside"],
    ["Stock isn't kept outside [ ] [x]", "No", "Stock outside", [], "Stock isn't kept outside"],
  ])("takes the words of the form: %s", (quote, value, label, more, expected) => {
    expect(labelOf(quote, value, label, more)).toBe(expected);
  });

  it.each([
    ["the label has it", "The shop is not self contained [ ] [x]", "No", "Shop not self contained"],
    ["the form has no not", "The shop is self contained [x] [ ]", "Yes", "Self contained"],
    ["a word starts with not", "Notes on the shop | No", "No", "Notes"],
    ["the value is an amount", "Cover not to exceed | 4,000", "4,000", "Cover limit"],
    ["the not is the answer", "The property is not listed.", "No", "Listed building"],
    ["the not comes after the answer", "Is the building listed? | No, not listed", "No", "Listed building"],
    ["the not is in a second statement", "Smoker: No, Does not drink: Yes", "No", "Smoker"],
    ["the not is in a later cell", "Sprinklers | No | Not applicable", "No", "Sprinklers"],
    ["the not is in an instruction", "Is the alarm in use? (if not, give details) [ ] [x]", "No", "Alarm in use"],
  ])("keeps the label of the model when %s", (_case, quote, value, label) => {
    expect(labelOf(quote, value, label)).toBe(label);
  });
});

// Synthetic text. In a live run the model wrote "," for ")", code dropped the fact, and the default of the scheme stood.
describe("factsFromExtraction: a quote with one wrong punctuation mark", () => {
  const FORM = "Staff (casual, trainees, helpers) paid below the limit: No\nRebuild sum insured | 1200000 |\nAny heaters used: [x] No\nLimit of 1,500 for each item\nWood, felt roof\nWood; felt roof\nContact email: jo.smith@made.test today\nTrading name: Smith, Jones Ltd\nNet result last year -£5,000\nClaims | Fire cover | - | Shop\nShop A\nRoof of shop\n: flat felt\nShop B\nRoof of shop: flat felt";
  const read = (quote: string, quoteMore?: string[]) => factsFromExtraction([{ quote, ...(quoteMore ? { quoteMore } : {}), value: "No", label: "Made up" }], FORM);

  it("keeps the fact, with the words of the submission, and lists the repair", () => {
    const { facts, dropped, repaired } = read("trainees, helpers, paid below");
    expect(dropped).toEqual([]);
    expect(facts[0]).toMatchObject({ quote: "trainees, helpers) paid below", value: "No" });
    expect(repaired).toEqual([{ index: 0, before: "trainees, helpers, paid below", after: "trainees, helpers) paid below", label: "Made up" }]);
  });

  it("keeps the pieces that pass, and corrects the piece that fails", () => {
    expect(read("trainees, helpers, paid below", ["Any heaters used"]).facts[0]?.quoteParts).toEqual(["trainees, helpers) paid below", "Any heaters used"]);
  });

  it.each([
    ["a digit left out", "Rebuild sum insured | 120000 |"],
    ["a mark in a number", "Limit of 1.500 for each item"],
    ["a mark in the place of a tick", "Any heaters used: [.] No"],
    ["two wrong marks", "trainees; helpers, paid below"],
    ["another word", "trainees, helpers, paid above"],
    ["a part of a word", "rainees, helpers, paid below"],
    ["a mark left out", "trainees, helpers paid below"],
    ["two places that fit", "Wood. felt roof"],
    ["a mark inside an email address", "Contact email: jo-smith@made.test today"],
    ["a minus before an amount", "Net result last year .£5,000"],
    ["a mark that stands alone", "Claims | Fire cover | . | Shop"],
    ["two places, one of them a definition list", "Roof of shop; flat felt"],
    ["fewer than three words", "helpers, paid"],
  ])("drops the fact: %s", (_name, quote) => {
    const { facts, dropped, repaired } = read(quote);
    expect([facts, dropped.length, repaired]).toEqual([[], 1, []]);
  });

  it("drops the fact when its value holds the wrong mark", () => {
    const { facts, dropped } = factsFromExtraction([{ quote: "Trading name: Smith. Jones Ltd", value: "Smith. Jones Ltd", label: "Name" }], FORM);
    expect([facts, dropped.length]).toEqual([[], 1]);
  });

  it("stays fast for many failed quotes of a long submission", () => {
    const long = Array.from({ length: 4000 }, (_, row) => `Row ${row}: made up words, for the test (number ${row}) of speed`).join("\n");
    const bad = Array.from({ length: 200 }, (_, row) => ({ quote: `Row ${row}: made up words, for the test (number ${row}) of size`, value: "x" }));
    const start = performance.now();
    expect(factsFromExtraction(bad, long).dropped).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
