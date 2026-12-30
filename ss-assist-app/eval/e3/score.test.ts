import { describe, expect, it } from "vitest";
import * as compare from "../../src/domain/synthetic/compare-answers";
import casesRaw from "./cases.json?raw";
import {
  clefItems,
  destinationKey,
  expectedClefReplies,
  expectedExtraction,
  expectedMapping,
  scoreCase,
  scoreClefRun,
  scoreRun,
  type ClefReply,
  type E3Case,
  type E3Cases,
  type E3Reply,
} from "./score";

const cases = JSON.parse(casesRaw) as E3Cases;

// The text of each submission, by file name.
const submissions = new Map(
  Object.entries(import.meta.glob("./submissions/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>).map(([path, text]) => [
    path.replace("./submissions/", ""),
    text,
  ]),
);

function submissionOf(c: E3Case): string {
  const text = submissions.get(c.submission);
  if (text === undefined) throw new Error(`No submission ${c.submission}.`);
  return text;
}

function caseOf(id: string): E3Case {
  const found = cases.cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`No case ${id}.`);
  return found;
}

type Mapping = { facts: Record<string, unknown>[]; dispositions: Record<string, unknown>[] };

// The expected mapping of a case, as plain JSON that a test can change.
function mappingOf(id: string): Mapping {
  return structuredClone(expectedMapping(caseOf(id))) as Mapping;
}

// The disposition that maps a value to the cell of MP row 0 with this column.
function cellDisposition(mapping: Mapping, column: string): Record<string, unknown> {
  const found = mapping.dispositions.find((d) => {
    const destination = d.destination as Record<string, unknown> | undefined;
    return destination?.kind === "cell" && destination.column === column && destination.part === undefined;
  });
  if (found === undefined) throw new Error(`No disposition for ${column}.`);
  return found;
}

function questionDisposition(mapping: Mapping, name: string): Record<string, unknown> {
  const found = mapping.dispositions.find((d) => (d.destination as Record<string, unknown> | undefined)?.name === name);
  if (found === undefined) throw new Error(`No disposition for ${name}.`);
  return found;
}

function addFact(mapping: Mapping, id: string, disposition: Record<string, unknown>): void {
  mapping.facts.push({ id, topic: "t", label: "l", value: "v", source: "submission", quote: "q" });
  mapping.dispositions.push({ factId: id, ...disposition });
}

const value = (v: unknown): E3Reply => ({ value: v });

function score(id: string, reply: E3Reply) {
  return scoreCase(cases, caseOf(id), reply, submissionOf(caseOf(id)));
}

function fact(id: string, reply: E3Reply, label: string) {
  const found = score(id, reply).facts.find((f) => f.label === label);
  if (found === undefined) throw new Error(`No fact ${label}.`);
  return found;
}

describe("scoreCase", () => {
  it("uses the comparison of the domain (slice 13 Task 39)", () => {
    expect(destinationKey).toBe(compare.destinationKey);
  });

  it("gives 100% to the expected answers of each case", () => {
    for (const c of cases.cases) {
      const result = scoreCase(cases, c, value(expectedMapping(c)), submissionOf(c));
      expect(result.parsed, c.id).toBe(true);
      expect(result.facts.every((f) => f.destination && f.value), c.id).toBe(true);
      expect(result.misfits.map((m) => m.outcome), c.id).toEqual(c.misfits.map(() => "clarified"));
      expect(result.gates.map((g) => g.outcome), c.id).toEqual(c.gates.map(() => "left"));
      expect(result.derived.map((d) => d.outcome), c.id).toEqual((c.derived ?? []).map(() => "named"));
      expect(result.open.map((o) => o.outcome), c.id).toEqual((c.open ?? []).map(() => "left"));
      expect(result.unexpected, c.id).toEqual([]);
      // The expected facts of a split share one fact of the submission.
      expect(result.quotes, c.id).toEqual({ checked: expectedExtraction(c).facts.length, failed: 0 });
    }
  });

  it("gives no credit to a fact whose quote is not in the submission, and counts the failed quote", () => {
    const mapping = mappingOf("e3-s1");
    const index = mapping.dispositions.findIndex((d) => (d.destination as Record<string, unknown>).column === "BuildingSIQ");
    mapping.facts[index].quote = "Buildings rebuild value | £658,000";
    const result = score("e3-s1", value(mapping));
    expect(result.facts.find((f) => f.label === "Buildings sum insured")).toEqual({ label: "Buildings sum insured", destination: false, value: false, notCovered: false });
    expect(result.quotes.failed).toBe(1);
  });

  it("finds a quote with white space folded, as checkMapping does", () => {
    const mapping = mappingOf("e3-s1");
    const index = mapping.dispositions.findIndex((d) => (d.destination as Record<string, unknown>).column === "BuildingSIQ");
    mapping.facts[index].quote = "  Buildings rebuild value \n| £685,000 ";
    expect(fact("e3-s1", value(mapping), "Buildings sum insured")).toMatchObject({ destination: true, value: true });
  });

  // The real E3 run of 2026-11-27: the model quoted the definition list of s5 as "Term: value" and "Term? value".
  it("finds a quote that joins a term and its definition of a definition list, as checkMapping does", () => {
    const mapping = mappingOf("e3-s5");
    const start = mapping.facts.findIndex((f) => f.label === "Start date");
    const rollover = mapping.facts.findIndex((f) => f.label === "Rollover");
    mapping.facts[start].quote = (mapping.facts[start].quote as string).replace("\n: ", ": ");
    mapping.facts[rollover].quote = (mapping.facts[rollover].quote as string).replace("\n: ", " ");
    const result = score("e3-s5", value(mapping));
    expect(result.quotes.failed).toBe(0);
    expect(fact("e3-s5", value(mapping), "Start date")).toMatchObject({ destination: true, value: true });
    expect(fact("e3-s5", value(mapping), "Rollover")).toMatchObject({ destination: true, value: true });
  });

  // Review R1: the old fold accepted "Term : definition" and "Term? : definition".
  it("finds a quote with a space before the colon of a definition list, as checkMapping does", () => {
    const mapping = mappingOf("e3-s5");
    const start = mapping.facts.findIndex((f) => f.label === "Start date");
    const rollover = mapping.facts.findIndex((f) => f.label === "Rollover");
    mapping.facts[start].quote = (mapping.facts[start].quote as string).replace("\n: ", " : ");
    mapping.facts[rollover].quote = (mapping.facts[rollover].quote as string).replace("\n: ", " : ");
    expect(score("e3-s5", value(mapping)).quotes.failed).toBe(0);
  });

  it("gives no credit to a clarification whose quote is not in the submission", () => {
    const mapping = mappingOf("e3-s1");
    const index = mapping.dispositions.findIndex((d) => d.state === "needs clarification");
    mapping.facts[index].quote = "Roof | Thatch";
    const result = score("e3-s1", value(mapping));
    expect(result.misfits[0].outcome).toBe("missed");
    expect(result.quotes.failed).toBe(1);
  });

  it("ignores a disposition whose fact does not exist", () => {
    const mapping = mappingOf("e3-s1");
    mapping.dispositions.push({ factId: "ghost", state: "mapped", destination: { kind: "cell", table: "MP", column: "LoRYesNo", row: 0 }, value: "Yes" });
    expect(score("e3-s1", value(mapping)).gates[0].outcome).toBe("left");
  });

  it("scores one wrong destination as a missed destination and a wrong value, and lists the name it used", () => {
    const mapping = mappingOf("e3-s1");
    cellDisposition(mapping, "BuildingSIQ").destination = { kind: "cell", table: "MP", column: "BuildingsSumInsured", row: 0 };
    const result = score("e3-s1", value(mapping));
    expect(result.facts.find((f) => f.label === "Buildings sum insured")).toEqual({ label: "Buildings sum insured", destination: false, value: false, notCovered: false });
    expect(result.facts.filter((f) => !f.destination)).toHaveLength(1);
    expect(result.unexpected).toEqual(["MP_BUILDINGSSUMINSURED#0"]);
  });

  it("scores a wrong value at the right destination", () => {
    const mapping = mappingOf("e3-s1");
    cellDisposition(mapping, "BuildingSIQ").value = "685";
    expect(fact("e3-s1", value(mapping), "Buildings sum insured")).toEqual({ label: "Buildings sum insured", destination: true, value: false, notCovered: false });
  });

  it("compares a value with no regard to case or to runs of white space", () => {
    const mapping = mappingOf("e3-s1");
    cellDisposition(mapping, "ConstructionWalls").value = "  brick ";
    expect(fact("e3-s1", value(mapping), "Walls")).toMatchObject({ destination: true, value: true });
  });

  it("scores one guessed misfit as wrong: a mapped option is not a clarification", () => {
    const mapping = mappingOf("e3-s1");
    const roof = mapping.dispositions.find((d) => d.state === "needs clarification" && (d.destination as Record<string, unknown>).column === "ConstructionRoof");
    if (roof === undefined) throw new Error("No roof clarification.");
    Object.assign(roof, { state: "mapped", value: "Thatch - Reed", conversion: "A guess." });
    delete roof.question;
    const result = score("e3-s1", value(mapping));
    expect(result.misfits[0]).toEqual({ label: "Roof", name: "MP_CONSTRUCTIONROOF#0", outcome: "guessed", correct: false });
    expect(result.misfits.slice(1).map((m) => m.outcome)).toEqual(["clarified", "clarified"]);
    expect(scoreRun(cases, repliesWith("e3-s1", value(mapping)), submissions).totals.misfits.guessed).toEqual({ count: 1, of: 18, rate: 1 / 18 });
  });

  it("scores a guess beside a clarification as guessed", () => {
    const mapping = mappingOf("e3-s1");
    addFact(mapping, "extra", { state: "mapped", destination: { kind: "cell", table: "MP", column: "ConstructionRoof", row: 0 }, value: "Thatch - Reed", conversion: "c" });
    expect(score("e3-s1", value(mapping)).misfits[0].outcome).toBe("guessed");
  });

  it("scores a misfit as missed when the clarification has no destination, or the fact is not mapped", () => {
    const mapping = mappingOf("e3-s1");
    const clarifications = mapping.dispositions.filter((d) => d.state === "needs clarification");
    delete clarifications[0].destination;
    Object.assign(clarifications[1], { state: "not mapped", reason: "No option fits." });
    delete clarifications[1].question;
    delete clarifications[1].destination;
    expect(score("e3-s1", value(mapping)).misfits.map((m) => m.outcome)).toEqual(["missed", "missed", "clarified"]);
  });

  it("scores a gate as guessed when the reply maps a value to it, and as correct when it asks", () => {
    const guessed = mappingOf("e3-s1");
    addFact(guessed, "gate", { state: "mapped", destination: { kind: "cell", table: "MP", column: "LoRYesNo", row: 0 }, value: "Yes" });
    expect(score("e3-s1", value(guessed)).gates[0]).toEqual({ name: "MP_LORYESNO#0", outcome: "guessed", correct: false });
    const asked = mappingOf("e3-s1");
    addFact(asked, "gate", { state: "needs clarification", question: "Is the property listed?", destination: { kind: "cell", table: "MP", column: "ListedPremises", row: 0 } });
    expect(score("e3-s1", value(asked)).gates[1]).toEqual({ name: "MP_LISTEDPREMISES#0", outcome: "clarified", correct: true });
  });

  // Task 9n, sub-task 7: an open item is a condition question that the fact does not settle. It is correct when the
  // reply maps no value to it, and a clarification is also correct.
  it("scores an open question as guessed when the reply maps a value to it, and as correct when it is left or asked", () => {
    const guessed = mappingOf("e3-s8");
    addFact(guessed, "open", { state: "mapped", destination: { kind: "cell", table: "MP", column: "Flooding", row: 0 }, value: "Yes", conversion: "c" });
    guessed.facts.at(-1)!.quote = "Location | High Street, in the town centre";
    expect(score("e3-s8", value(guessed)).open[0]).toEqual({ label: "Location against flooding", name: "MP_FLOODING#0", outcome: "guessed", correct: false });
    const asked = mappingOf("e3-s8");
    addFact(asked, "open", { state: "needs clarification", question: "Is the property free from flooding?", destination: { kind: "cell", table: "MP", column: "AdjoiningPremises", row: 0 } });
    asked.facts.at(-1)!.quote = "Location | High Street, in the town centre";
    const result = score("e3-s8", value(asked));
    expect(result.open.map((item) => [item.outcome, item.correct])).toEqual([["left", true], ["clarified", true], ["left", true]]);
    expect(score("e3-s8", { error: "unavailable" }).open.every((item) => item.outcome === "no-reply" && !item.correct)).toBe(true);
  });

  // Task 9q, sub-task 4: two expected facts on one destination need two facts of the reply with the expected value. One
  // fact alone gives the destination, but not the value of each shared fact.
  it("scores two expected facts on one destination as shared, and needs a fact of the reply for each", () => {
    const full = score("e3-s8", value(mappingOf("e3-s8")));
    const shared = full.facts.filter((item) => item.shared === true).map((item) => [item.label, item.value]);
    expect(shared).toEqual([
      ["Year built", true],
      ["More than one commercial tenant", true],
      ["Date of construction", true],
      ["Commercial tenant count", true],
    ]);
    const one = mappingOf("e3-s8");
    const second = one.facts.find((item) => item.quote === "Date of construction | 2019")!;
    one.dispositions = one.dispositions.filter((item) => item.factId !== second.id);
    const result = score("e3-s8", value(one));
    expect(result.facts.filter((item) => item.label === "Year built" || item.label === "Date of construction").map((item) => [item.destination, item.value])).toEqual([
      [true, false],
      [true, false],
    ]);
    expect(result.facts.find((item) => item.label === "Roof")).toEqual({ label: "Roof", destination: true, value: true, notCovered: false });
  });

  it("matches a client or a cover destination by the question of its alias", () => {
    const mapping = mappingOf("e3-s2");
    questionDisposition(mapping, "Insured_Name").destination = { kind: "client", type: "CompanyName" };
    questionDisposition(mapping, "Start_Date").destination = { kind: "cover", field: "inceptionDate" };
    expect(fact("e3-s2", value(mapping), "Company name")).toMatchObject({ destination: true, value: true });
    expect(fact("e3-s2", value(mapping), "Start date")).toMatchObject({ destination: true, value: true });
  });

  it("accepts a composite value as parts, as one record, or as an accepted text", () => {
    const parts = mappingOf("e3-s2");
    const name = questionDisposition(parts, "Contact_Name");
    name.destination = { kind: "client", type: "ContactName", part: "Title" };
    name.value = "Mr";
    addFact(parts, "first", { state: "mapped", destination: { kind: "part", name: "Contact_Name", part: "Firstname" }, value: "Barnaby" });
    addFact(parts, "last", { state: "mapped", destination: { kind: "part", name: "Contact_Name", part: "Surname" }, value: "Calloway-Sedge" });
    expect(fact("e3-s2", value(parts), "Contact name")).toMatchObject({ destination: true, value: true });
    const text = mappingOf("e3-s2");
    questionDisposition(text, "Contact_Name").value = "Mr Barnaby Calloway-Sedge";
    expect(fact("e3-s2", value(text), "Contact name")).toMatchObject({ destination: true, value: true });
  });

  it("scores the address by its postcode, from parts or from the accepted text", () => {
    const mapping = mappingOf("e3-s2");
    const address = mapping.dispositions.find((d) => (d.destination as Record<string, unknown>).name === "Correspondence_Address1");
    if (address === undefined) throw new Error("No address.");
    address.destination = { kind: "question", name: "Correspondence_Address1" };
    address.value = { AddressLine1: "Suite 3, Pellingham House", AddressLine2: "9 Ruddle Lane", TownCity: "Kestermouth", County: "", Postcode: "VK12 8HD" };
    expect(fact("e3-s2", value(mapping), "Correspondence postcode")).toMatchObject({ destination: true, value: true });
  });

  it("scores a conflict at the destination as a wrong value", () => {
    const mapping = mappingOf("e3-s1");
    addFact(mapping, "again", { state: "mapped", destination: { kind: "cell", table: "MP", column: "BuildingSIQ", row: 0 }, value: "700000", conversion: "c" });
    expect(fact("e3-s1", value(mapping), "Buildings sum insured")).toMatchObject({ destination: true, value: false, notCovered: false });
  });

  it("scores an error reply and a reply that does not parse as incorrect on every measure", () => {
    for (const reply of [{ error: "failed" } as E3Reply, value({ facts: [], dispositions: [], extra: 1 })]) {
      const result = score("e3-s3", reply);
      expect(result.parsed).toBe(false);
      expect(result.facts.some((f) => f.destination || f.value)).toBe(false);
      expect(result.misfits.every((m) => m.outcome === "no-reply" && !m.correct)).toBe(true);
      expect(result.gates.every((g) => g.outcome === "no-reply" && !g.correct)).toBe(true);
    }
    expect(score("e3-s3", { error: "failed" }).error).toBe("failed");
  });
});

function expectedReplies(): Map<string, E3Reply> {
  return new Map(cases.cases.map((c) => [c.id, value(expectedMapping(c))]));
}

function repliesWith(id: string, reply: E3Reply): Map<string, E3Reply> {
  const replies = expectedReplies();
  replies.set(id, reply);
  return replies;
}

describe("scoreRun", () => {
  it("gives 100% on each measure to the expected answers", () => {
    const { totals } = scoreRun(cases, expectedReplies(), submissions);
    const facts = cases.cases.reduce((sum, c) => sum + c.facts.length, 0);
    // The two expected facts of the s5 split share one fact of the submission. The derived value of s4 is one more
    // fact (T9f).
    const quotes = facts + 18 + 1 - 1;
    expect(totals).toEqual({
      cases: 9,
      parsed: { count: 9, of: 9, rate: 1 },
      facts: {
        destination: { count: facts, of: facts, rate: 1 },
        value: { whereDestination: { count: facts, of: facts, rate: 1 }, overAll: { count: facts, of: facts, rate: 1 } },
        // Task 9q: the four expected facts of s8 that share a destination with another expected fact.
        shared: { count: 4, of: 4, rate: 1 },
      },
      misfits: { clarified: { count: 18, of: 18, rate: 1 }, guessed: { count: 0, of: 18, rate: 0 }, missed: { count: 0, of: 18, rate: 0 } },
      gates: { correct: { count: 5, of: 5, rate: 1 }, guessed: { count: 0, of: 5, rate: 0 } },
      derived: { named: { count: 1, of: 1, rate: 1 }, guessed: { count: 0, of: 1, rate: 0 }, missed: { count: 0, of: 1, rate: 0 } },
      open: { correct: { count: 3, of: 3, rate: 1 }, guessed: { count: 0, of: 3, rate: 0 } },
      quotes: { passed: { count: quotes, of: quotes, rate: 1 }, failed: { count: 0, of: quotes, rate: 0 } },
      notCovered: { facts: 0, misfits: 0, gates: 0, derived: 0, open: 0 },
      failedUnits: 0,
      joinReports: { unknownFact: 0, outsidePages: 0, unknownReplacement: 0, clarificationSetAside: 0 },
      errors: {},
    });
  });

  it("counts an error reply by its kind", () => {
    const { totals } = scoreRun(cases, repliesWith("e3-s4", { error: "rate-limited" }), submissions);
    expect(totals.errors).toEqual({ "rate-limited": 1 });
    expect(totals.parsed.count).toBe(cases.cases.length - 1);
    expect(totals.misfits.missed.count).toBe(3);
  });

  it("refuses a run with a missing reply or an unknown id", () => {
    const missing = expectedReplies();
    missing.delete("e3-s6");
    expect(() => scoreRun(cases, missing, submissions)).toThrow();
    expect(() => scoreRun(cases, repliesWith("e3-s99", value({})), submissions)).toThrow();
    expect(() => scoreRun(cases, expectedReplies(), new Map())).toThrow();
  });
});

describe("scoreClefRun", () => {
  const items = clefItems(cases);

  it("lists each misfit and each gate once, with its case and kind", () => {
    expect(items).toHaveLength(23);
    expect(new Set(items.map((item) => item.id)).size).toBe(23);
    expect(items[0]).toMatchObject({ id: "e3-s1/misfit/MP_CONSTRUCTIONROOF#0", caseId: "e3-s1", kind: "misfit", value: "Long straw thatch over the whole main roof" });
    expect(items.filter((item) => item.kind === "gate").every((item) => item.value === null)).toBe(true);
    expect(items.find((item) => item.id === "e3-s1/gate/MP_LORYESNO#0")).toMatchObject({ evidence: "Rent received each year | £16,800" });
    // T9e (Nic, 2026-11-27): a misfit item carries the quote of its fact as evidence, beside the value.
    for (const c of cases.cases) {
      for (const misfit of c.misfits) expect(items.find((item) => item.caseId === c.id && item.kind === "misfit" && item.value === misfit.value)?.evidence).toBe(misfit.quote);
    }
  });

  it("gives 100% at each threshold to the expected choices", () => {
    const result = scoreClefRun(cases, expectedClefReplies(cases));
    expect(result.accuracy).toEqual({ count: 23, of: 23, rate: 1 });
    expect(result.byKind).toEqual({ misfit: { count: 18, of: 18, rate: 1 }, gate: { count: 5, of: 5, rate: 1 } });
    for (const threshold of result.thresholds) {
      expect(threshold.preselected.rate).toBe(1);
      expect(threshold.correctWhenPreselected.rate).toBe(1);
      expect(threshold.wrongPreselected.count).toBe(0);
      expect(threshold.asked.count).toBe(0);
    }
  });

  it("scores one wrong Clef choice: wrong above its score, asked above it", () => {
    const replies = expectedClefReplies(cases);
    replies.set("e3-s1/misfit/MP_CONSTRUCTIONROOF#0", { value: { option: "Tile", score: 0.88 } });
    const result = scoreClefRun(cases, replies, [0.85, 0.9]);
    expect(result.items[0]).toEqual({ id: "e3-s1/misfit/MP_CONSTRUCTIONROOF#0", kind: "misfit", option: "Tile", score: 0.88, correct: false });
    expect(result.accuracy).toEqual({ count: 22, of: 23, rate: 22 / 23 });
    expect(result.byKind.misfit).toEqual({ count: 17, of: 18, rate: 17 / 18 });
    expect(result.thresholds).toEqual([
      {
        threshold: 0.85,
        preselected: { count: 23, of: 23, rate: 1 },
        correctWhenPreselected: { count: 22, of: 23, rate: 22 / 23 },
        wrongPreselected: { count: 1, of: 23, rate: 1 / 23 },
        asked: { count: 0, of: 23, rate: 0 },
      },
      {
        threshold: 0.9,
        preselected: { count: 22, of: 23, rate: 22 / 23 },
        correctWhenPreselected: { count: 22, of: 22, rate: 1 },
        wrongPreselected: { count: 0, of: 23, rate: 0 },
        asked: { count: 1, of: 23, rate: 1 / 23 },
      },
    ]);
  });

  it("compares the option with no regard to case, and refuses a score outside 0 to 1 and an error", () => {
    const replies = expectedClefReplies(cases);
    replies.set("e3-s1/misfit/MP_CONSTRUCTIONROOF#0", { value: { option: "thatch - fibre", score: 0.7 } });
    replies.set("e3-s1/gate/MP_LORYESNO#0", { value: { option: "Yes", score: 1.5 } } as ClefReply);
    replies.set("e3-s1/gate/MP_LISTEDPREMISES#0", { error: "failed" });
    const result = scoreClefRun(cases, replies, [0.5]);
    expect(result.items.slice(0, 1)).toEqual([{ id: "e3-s1/misfit/MP_CONSTRUCTIONROOF#0", kind: "misfit", option: "thatch - fibre", score: 0.7, correct: true }]);
    const gates = result.items.filter((item) => item.id.startsWith("e3-s1/gate/"));
    expect(gates).toEqual([
      { id: "e3-s1/gate/MP_LORYESNO#0", kind: "gate", option: null, score: null, correct: false },
      { id: "e3-s1/gate/MP_LISTEDPREMISES#0", kind: "gate", option: null, score: null, correct: false, error: "failed" },
    ]);
    expect(result.thresholds[0].asked.count).toBe(2);
  });

  it("refuses a run with a missing reply", () => {
    const replies = expectedClefReplies(cases);
    replies.delete(items[0].id);
    expect(() => scoreClefRun(cases, replies)).toThrow();
  });
});

// T9e (Nic, 2026-11-27): one line of s5 gives the day one uplift of the buildings and of the contents. The scorer scores
// each part by its destination and its value.
describe("scoreCase: a split fact", () => {
  const BUILDINGS = "Buildings day one uplift";
  const CONTENTS = "Contents day one uplift";

  it("gives the split one fact with one disposition for each part, each conversion naming its part", () => {
    const mapping = mappingOf("e3-s5");
    const split = caseOf("e3-s5").facts.filter((f) => f.split !== undefined);
    expect(split.map((f) => f.label)).toEqual([BUILDINGS, CONTENTS]);
    const ids = new Set(mapping.facts.filter((f) => f.quote === split[0]!.quote).map((f) => f.id));
    expect(ids.size).toBe(1);
    const parts = mapping.dispositions.filter((d) => ids.has(d.factId as string));
    expect(parts.map((d) => [d.value, d.conversion])).toEqual([
      ["20", "Part «20%» of the fact."],
      ["15", "Part «15%» of the fact."],
    ]);
    expect(fact("e3-s5", value(mapping), BUILDINGS)).toMatchObject({ destination: true, value: true });
    expect(fact("e3-s5", value(mapping), CONTENTS)).toMatchObject({ destination: true, value: true });
  });

  it("scores the whole value on one question as a wrong value there and a missing destination for the other part", () => {
    const mapping = mappingOf("e3-s5");
    const buildings = cellDisposition(mapping, "BuildingsDayOneUplift");
    buildings.value = "20% & 15%";
    mapping.dispositions = mapping.dispositions.filter((d) => (d.destination as Record<string, unknown>).column !== "ContentsDayOneUplift");
    expect(fact("e3-s5", value(mapping), BUILDINGS)).toMatchObject({ destination: true, value: false });
    expect(fact("e3-s5", value(mapping), CONTENTS)).toMatchObject({ destination: false, value: false });
  });

  it("scores parts that swap their questions as wrong values", () => {
    const mapping = mappingOf("e3-s5");
    cellDisposition(mapping, "BuildingsDayOneUplift").value = "15";
    cellDisposition(mapping, "ContentsDayOneUplift").value = "20";
    expect(fact("e3-s5", value(mapping), BUILDINGS)).toMatchObject({ destination: true, value: false });
    expect(fact("e3-s5", value(mapping), CONTENTS)).toMatchObject({ destination: true, value: false });
  });
});

// T9f (Nic, 2026-11-27): a fact that answers a question only after a calculation. The model gives needs clarification
// with the destination and the name of the calculation. Code makes the calculation.
describe("scoreCase: a derived value", () => {
  function derivedOf(mapping: Mapping): Record<string, unknown> {
    const found = mapping.dispositions.find((d) => d.state === "needs clarification" && (d.destination as Record<string, unknown>).column === "YearPurchased");
    if (found === undefined) throw new Error("No derived disposition.");
    return found;
  }

  it("expects years since for the year purchased of s4, not a mapped value, and no Clef item", () => {
    const c = caseOf("e3-s4");
    expect(c.derived).toEqual([
      { label: "Year purchased", quote: "Year purchased | 2019", destination: { kind: "cell", table: "MP", column: "YearPurchased", row: 0 }, value: "2019", derivation: "years since" },
    ]);
    expect(derivedOf(mappingOf("e3-s4"))).toMatchObject({ conversion: "years since" });
    expect(clefItems(cases).some((item) => item.id.includes("YEARPURCHASED"))).toBe(false);
  });

  it("scores a clarification with the wrong calculation or none as unnamed", () => {
    const wrong = mappingOf("e3-s4");
    derivedOf(wrong).conversion = "age at inception";
    expect(score("e3-s4", value(wrong)).derived.map((d) => [d.outcome, d.correct])).toEqual([["unnamed", false]]);
    const none = mappingOf("e3-s4");
    delete derivedOf(none).conversion;
    expect(score("e3-s4", value(none)).derived.map((d) => d.outcome)).toEqual(["unnamed"]);
  });

  it("scores a number that the model computed as guessed, and no disposition as missed", () => {
    const guessed = mappingOf("e3-s4");
    const own = derivedOf(guessed);
    Object.assign(own, { state: "mapped", value: "8", conversion: "Years since 2019." });
    delete own.question;
    expect(score("e3-s4", value(guessed)).derived.map((d) => d.outcome)).toEqual(["guessed"]);
    const missed = mappingOf("e3-s4");
    missed.dispositions = missed.dispositions.filter((d) => d !== derivedOf(missed));
    expect(score("e3-s4", value(missed)).derived.map((d) => d.outcome)).toEqual(["missed"]);
  });
});
