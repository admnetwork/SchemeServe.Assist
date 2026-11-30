import { describe, expect, it } from "vitest";
import { foldWhiteSpace, isDestination, parseMapping, type Destination } from "../../src/domain/ingest/facts";
import casesRaw from "./cases.json?raw";
import readme from "./README.md?raw";
import { destinationKey, expectedMapping, type E3Cases } from "./score";

const cases = JSON.parse(casesRaw) as E3Cases;

const submissions = import.meta.glob("./submissions/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function submissionOf(file: string): string {
  const text = submissions[`./submissions/${file}`];
  if (text === undefined) throw new Error(`No submission ${file}.`);
  return foldWhiteSpace(text);
}

// The question name as README.md writes it: the question, or the table and column of a cell.
function readmeName(destination: Destination): string {
  switch (destination.kind) {
    case "question":
    case "part":
      return destination.name;
    case "cell":
      return `${destination.table}_${destination.column}`;
    default:
      throw new Error("A misfit or a gate must name a question or a cell.");
  }
}

// The part of README.md for one submission: from its heading to the next heading of the same level.
function readmeSection(file: string): string {
  const prefix = file.split("-")[0];
  const start = readme.indexOf(`## ${prefix}: `);
  if (start < 0) throw new Error(`README.md has no section for ${prefix}.`);
  const end = readme.indexOf("\n## ", start + 1);
  return readme.slice(start, end < 0 ? undefined : end);
}

describe("the E3 cases", () => {
  it("has one case for each of the nine submissions, each with a note", () => {
    expect(cases.cases.map((c) => c.id)).toEqual(["e3-s1", "e3-s2", "e3-s3", "e3-s4", "e3-s5", "e3-s6", "e3-s7", "e3-s8", "e3-s9"]);
    expect(cases.cases.map((c) => `./submissions/${c.submission}`).sort()).toEqual(Object.keys(submissions).sort());
    for (const c of cases.cases) {
      expect(c.note.trim(), c.id).not.toBe("");
      expect(cases.schemes[String(c.schemeId)], c.id).toBeDefined();
      expect(c.quoteType, c.id).toBe("FirstPremium");
    }
  });

  it("finds each quote and each gate's evidence in the submission, with white space folded", () => {
    for (const c of cases.cases) {
      const text = submissionOf(c.submission);
      for (const item of [...c.facts, ...c.misfits, ...(c.derived ?? []), ...(c.open ?? [])]) expect(text.includes(foldWhiteSpace(item.quote)), `${c.id} ${item.label}`).toBe(true);
      for (const gate of c.gates) expect(text.includes(foldWhiteSpace(gate.evidence)), `${c.id} ${readmeName(gate.destination)}`).toBe(true);
    }
  });

  it("gives each destination in the strict shape of the evidence contract", () => {
    for (const c of cases.cases) {
      const destinations = [
        ...c.facts.flatMap((fact) => [fact.destination, ...(fact.accept ?? []).map((item) => item.destination)]),
        ...c.misfits.map((misfit) => misfit.destination),
        ...c.gates.map((gate) => gate.destination),
      ];
      for (const destination of destinations) expect(isDestination(destination), `${c.id} ${JSON.stringify(destination)}`).toBe(true);
    }
  });

  // Nic's decision of 2026-11-27, after E3 run 3: a detail that proves a section applies is an explicit Yes to its gate.
  // So four gates became expected facts with the value Yes.
  // Nic's decision of 2026-11-29 (Task 9m, "Sum insured means Yes"): a sum insured for a cover is an explicit Yes to its
  // gate. So three more gates became expected facts with the value Yes.
  const GATES: Record<string, number> = { "e3-s1": 2, "e3-s2": 0, "e3-s3": 1, "e3-s4": 1, "e3-s5": 0, "e3-s6": 1, "e3-s7": 0, "e3-s8": 0, "e3-s9": 0 };
  // s7, the PDF transcript (T18b), measures the ticks only. It has no misfit.
  const MISFITS: Record<string, number> = { "e3-s7": 0, "e3-s8": 0, "e3-s9": 0 };

  it("lists the misfits and the implicit gates of README.md for each submission", () => {
    for (const c of cases.cases) {
      expect(c.misfits, c.id).toHaveLength(MISFITS[c.id] ?? 3);
      expect(c.gates, c.id).toHaveLength(GATES[c.id]!);
      const section = readmeSection(c.submission);
      for (const item of [...c.misfits, ...c.gates]) expect(section, c.id).toContain(`\`${readmeName(item.destination)}\``);
    }
  });

  it("gives each misfit at least one Clef option, and each gate Yes or No", () => {
    for (const c of cases.cases) {
      for (const misfit of c.misfits) expect(misfit.clef.length, `${c.id} ${misfit.label}`).toBeGreaterThan(0);
      for (const gate of c.gates) {
        expect(gate.clef.length, c.id).toBeGreaterThan(0);
        for (const answer of gate.clef) expect(["Yes", "No"], c.id).toContain(answer);
      }
    }
  });

  it("names each destination once in a case, unless two facts give it the same answer, and never a misfit or a gate as an expected fact", () => {
    for (const c of cases.cases) {
      const aliases = cases.schemes[String(c.schemeId)];
      // Task 9q, map rule 23: a destination repeats only for facts with the same answer.
      const values = new Map<string, Set<string>>();
      for (const fact of c.facts) {
        const key = JSON.stringify(fact.destination);
        values.set(key, (values.get(key) ?? new Set()).add(JSON.stringify(fact.value)));
      }
      for (const [key, set] of values) expect(set.size, `${c.id} ${key}`).toBe(1);
      const factKeys = new Set(c.facts.map((fact) => destinationKey(fact.destination, aliases)));
      for (const item of [...c.misfits, ...c.gates]) expect(factKeys.has(destinationKey(item.destination, aliases)), `${c.id} ${readmeName(item.destination)}`).toBe(false);
    }
  });

  it("expects Yes for each gate that a detail of its section proves (Nic, 2026-11-27)", () => {
    const yes: [string, string][] = [
      ["e3-s2", "MP_FlatRoof"],
      ["e3-s4", "MP_CCTV"],
      ["e3-s5", "Any_Claims"],
      ["e3-s6", "MP_AlarmYN"],
    ];
    for (const [id, name] of yes) {
      const c = cases.cases.find((entry) => entry.id === id)!;
      const found = c.facts.filter((fact) => readmeName(fact.destination) === name);
      expect(found.map((fact) => fact.value), `${id} ${name}`).toEqual(["Yes"]);
      expect(c.gates.some((gate) => readmeName(gate.destination) === name), `${id} ${name}`).toBe(false);
    }
  });

  it("expects Yes for each gate whose cover has a sum insured in the submission (Nic, 2026-11-29)", () => {
    const yes: [string, string, string][] = [
      ["e3-s2", "Terrorism", "Terrorism sum insured, buildings | £1,140,000"],
      ["e3-s3", "MP_LoRYesNo", "Loss of rent sum insured, each year | £52,300"],
      ["e3-s5", "Terrorism", "Terrorism sum insured for the buildings\n: £214,000"],
    ];
    for (const [id, name, quote] of yes) {
      const c = cases.cases.find((entry) => entry.id === id)!;
      const found = c.facts.filter((fact) => readmeName(fact.destination) === name);
      expect(found.map((fact) => [fact.value, fact.quote]), `${id} ${name}`).toEqual([["Yes", quote]]);
      expect(c.gates.some((gate) => readmeName(gate.destination) === name), `${id} ${name}`).toBe(false);
    }
  });

  // Task 9n, sub-task 7 (Nic, 2026-11-29): s8 measures map rule 22. A fact that states the thing that a condition
  // question asks about answers it. A fact that only makes an answer likely leaves the question open.
  it("expects the condition answers of s8, and leaves its open questions with no expected value", () => {
    const c = cases.cases.find((entry) => entry.id === "e3-s8")!;
    const answers = (name: string) => c.facts.filter((fact) => readmeName(fact.destination) === name).map((fact) => [fact.value, fact.quote]);
    // One roof fact gives a direct answer and one condition answer beside it (Task 9n, sub-task C).
    expect(answers("MP_ConstructionRoof")).toEqual([["Slate", "Roof | Natural slate, 100% pitched"]]);
    expect(answers("MP_FlatRoof")).toEqual([["No", "Roof | Natural slate, 100% pitched"]]);
    expect(answers("MP_SubsidenceTrees")).toEqual([["No", "Nearest tree | 20 metres from the building"]]);
    expect(answers("MP_MoreThanOneBusiness")[0]).toEqual(["No", "Tenancy | Let to one commercial tenant, a florist, on a single lease"]);
    expect((c.open ?? []).map((item) => readmeName(item.destination))).toEqual(["MP_Flooding", "MP_AdjoiningPremises", "MP_StateOfRepair"]);
    // Review O7: the negative year of s8 is not the year of the rule 22 example, so E3 does not reward a copy of it.
    expect(c.open?.find((item) => readmeName(item.destination) === "MP_StateOfRepair")?.quote).toBe("Year built | 2019");
    const aliases = cases.schemes[String(c.schemeId)];
    const named = new Set([...c.facts, ...c.misfits, ...c.gates].map((item) => destinationKey(item.destination, aliases)));
    const section = readmeSection(c.submission);
    for (const item of c.open ?? []) {
      expect(named.has(destinationKey(item.destination, aliases)), readmeName(item.destination)).toBe(false);
      expect(section).toContain(`\`${readmeName(item.destination)}\``);
    }
  });

  // Task 9q, sub-task 4 (2026-11-30): two facts of s8 give one question the same answer, a direct one and a condition
  // one. Map rule 23 maps both. The README names each question in the s8 section.
  it("expects two facts with the same answer on each of two questions of s8", () => {
    const c = cases.cases.find((entry) => entry.id === "e3-s8")!;
    const answers = (name: string) => c.facts.filter((fact) => readmeName(fact.destination) === name).map((fact) => [fact.value, fact.quote]);
    expect(answers("MP_YearOfConstruction")).toEqual([
      ["2019", "Year built | 2019"],
      ["2019", "Date of construction | 2019"],
    ]);
    expect(answers("MP_MoreThanOneBusiness")).toEqual([
      ["No", "Tenancy | Let to one commercial tenant, a florist, on a single lease"],
      ["No", "Commercial tenants | 1"],
    ]);
    const section = readmeSection(c.submission);
    for (const name of ["MP_YearOfConstruction", "MP_MoreThanOneBusiness"]) expect(section).toContain(`\`${name}\``);
    expect(section).toContain("Same answer from two facts");
  });

  // Task 9r, sub-task 5 (2026-11-30): s9 measures the "of which" part in a second fact (rule 21), a trade fact beside an
  // activity fact when no option of the trade question is the trade with activities (rule 22), and a sum insured that
  // gives its gate Yes and its amount question in one unit (rule 11).
  it("expects the whole less the part, the trade from the trade fact only, and both answers of the sum insured in s9", () => {
    const c = cases.cases.find((entry) => entry.id === "e3-s9")!;
    const answers = (name: string) => c.facts.filter((fact) => readmeName(fact.destination) === name).map((fact) => [fact.value, fact.quote]);
    expect(answers("WagerollPropertyMaintenance")).toEqual([["22000", "Wageroll, property maintenance staff | £30,000"]]);
    expect(answers("WagerollCaretaker")).toEqual([["8000", "Of which caretaker | £8,000"]]);
    expect(answers("MP_Trade")).toEqual([["Public Houses", "Tenant's trade | Public Houses"]]);
    // Review O1: the whole of an "of which" part also has a gate, so E3 measures the gate Yes beside the whole less the
    // part (review C1).
    expect(answers("MP_LoRYesNo")).toEqual([["Yes", "Loss of rent sum insured, each year | £40,000"]]);
    expect(answers("MP_LORQ")).toEqual([["36000", "Loss of rent sum insured, each year | £40,000"]]);
    expect(answers("MP_OutstandingDebtBalances")).toEqual([["4000", "Of which outstanding debit balances | £4,000"]]);
    expect(answers("MP_InsuredAddress")).toEqual([["QX9 7RD", "Premises | The Lantern, 3 Wharf Lane, Ferncombe, QX9 7RD"]]);
    const section = readmeSection(c.submission);
    for (const name of ["WagerollPropertyMaintenance", "WagerollCaretaker", "MP_Trade", "MP_LoRYesNo", "MP_LORQ", "MP_OutstandingDebtBalances"]) expect(section).toContain(`\`${name}\``);
  });

  // T9e (Nic, 2026-11-27): a fact that answers two questions splits into one expected fact for each question. Each
  // part is in the fact value, and the fact value is in the quote.
  it("gives each part of a split fact a part of the fact value, and the fact value in the quote", () => {
    const split = cases.cases.flatMap((c) => c.facts.filter((fact) => fact.split !== undefined).map((fact) => ({ c, fact })));
    expect(split.map(({ c, fact }) => `${c.id} ${readmeName(fact.destination)}`)).toEqual(["e3-s5 MP_BuildingsDayOneUplift", "e3-s5 MP_ContentsDayOneUplift"]);
    for (const { c, fact } of split) {
      expect(foldWhiteSpace(fact.quote), `${c.id} ${fact.label}`).toContain(foldWhiteSpace(fact.split!.value));
      expect(foldWhiteSpace(fact.split!.value), `${c.id} ${fact.label}`).toContain(foldWhiteSpace(fact.split!.part));
      expect(readmeSection(c.submission), c.id).toContain(`\`${readmeName(fact.destination)}\``);
    }
  });

  it("gives an expected mapping that parseMapping reads", () => {
    for (const c of cases.cases) expect(parseMapping(expectedMapping(c)).ok, c.id).toBe(true);
  });
});

// T9f (Nic, 2026-11-27): scheme 71616 asks the years owned as a number. s4 gives the year of purchase, so code works out
// the years from it.
describe("the E3 cases: a derived value", () => {
  it("gives s4 one derived value with a calculation of the closed set, its value in the quote, and no expected fact at its destination", () => {
    const all = cases.cases.flatMap((c) => (c.derived ?? []).map((item) => ({ c, item })));
    expect(all.map(({ c }) => c.id)).toEqual(["e3-s4"]);
    for (const { c, item } of all) {
      expect(["age at inception", "years since"]).toContain(item.derivation);
      expect(foldWhiteSpace(item.quote)).toContain(item.value);
      const aliases = cases.schemes[String(c.schemeId)]!;
      const keys = new Set([...c.facts, ...c.misfits, ...c.gates].map((other) => destinationKey(other.destination, aliases)));
      expect(keys.has(destinationKey(item.destination, aliases))).toBe(false);
    }
  });
});
