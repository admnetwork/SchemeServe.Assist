import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import type { Destination, Disposition, Fact } from "./facts";
import { factListText } from "./extraction";
import { contextText, mappingContext, type MappingContext } from "./mapping-context";
import { setBehaviour } from "./set-behaviour";
import type { PageBehaviour, QuestionBehaviour } from "./set-behaviour";
import {
  coverageOf,
  estimateTokens,
  joinUnits,
  UNKNOWN_QUESTION,
  runUnits,
  sliceForModel,
  UNIT_OUTPUT_RESERVE_TOKENS,
  UNIT_PARALLEL_LIMIT,
  UNIT_RESERVED_TOKENS,
  type Unit,
  type UnitResult,
} from "./units";

// The tokens of a unit that are not the context or the submission: the fixed part, and the room for the output.
const OVERHEAD = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;

// All names and values are synthetic.

const LOOKUPS = new Map<string, readonly string[]>([
  [RESIDENTIAL_LOOKUP, ["Residential - House", "Commercial - Shop"]],
  [OCCUPANCY_LOOKUP, ["Private Rental", "Holiday Let"]],
  [TRADE_LOOKUP, ["Cafe", "Garage"]],
]);

function context(): MappingContext {
  return mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), LOOKUPS);
}

const SUBMISSION = "Proposer: a synthetic broker submission with a start date of 1 June 2026.";

// The tokens of the whole context, with the submission and the reserve: the window at which one unit just fits.
function wholeTokens(c: MappingContext, submission = SUBMISSION): number {
  return estimateTokens(submission) + estimateTokens(contextText(c)) + OVERHEAD;
}

describe("estimateTokens", () => {
  it("counts UTF-8 bytes divided by 3, rounded up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abc")).toBe(1);
    expect(estimateTokens("abcd")).toBe(2);
    // "é" is 2 bytes, and "€" is 3 bytes.
    expect(estimateTokens("éé€")).toBe(3);
  });
});

describe("sliceForModel", () => {
  // GLM 5.3 has a window of 1,048,576 tokens for the input and the output together, with no output maximum
  // (docs/specs/doing/model-analysis.md, "Platform facts"). A unit keeps room for the output. It is not a cap.
  it("keeps the output reserve free in each unit, and the reserve is a quarter of the GLM 5.3 window", () => {
    expect(UNIT_OUTPUT_RESERVE_TOKENS).toBe(262_144);
    const c = context();
    const fits = estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify(c)) + UNIT_RESERVED_TOKENS;
    const slice = sliceForModel(c, SUBMISSION, fits + UNIT_OUTPUT_RESERVE_TOKENS - 1);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.length).toBeGreaterThan(1);
    expect(sliceForModel(c, SUBMISSION, fits).ok).toBe(false);
  });

  it("gives one unit with every page when the context and the submission fit the window", () => {
    const c = context();
    const slice = sliceForModel(c, SUBMISSION, wholeTokens(c));
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units).toHaveLength(1);
    expect(slice.units[0]!.context).toEqual(c);
    expect(slice.units[0]!.pageIds).toEqual(c.pages.map((p) => p.pageId));
    expect(slice.coverage).toEqual(c.pages.map((p) => ({ pageId: p.pageId, unitId: "unit-1" })));
  });

  it("slices by pages when the context does not fit, and each unit takes the whole submission within the window", () => {
    const c = context();
    const window = wholeTokens(c) - 1;
    const slice = sliceForModel(c, SUBMISSION, window);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.length).toBeGreaterThan(1);
    for (const unit of slice.units) {
      expect(unit.tokens).toBeLessThanOrEqual(window);
      expect(unit.tokens).toBe(estimateTokens(SUBMISSION) + estimateTokens(contextText(unit.context)) + OVERHEAD);
      expect(unit.context.pages.map((p) => p.pageId)).toEqual(unit.pageIds);
    }
    // Each page is in exactly one unit, in set order.
    expect(slice.units.flatMap((unit) => unit.pageIds)).toEqual(c.pages.map((p) => p.pageId));
    expect(slice.coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    for (const entry of slice.coverage) expect(slice.units.find((unit) => unit.id === entry.unitId)?.pageIds).toContain(entry.pageId);
  });

  it("gives each unit only the lookups that its pages name", () => {
    const c = context();
    const largest = Math.max(...c.pages.map((p) => estimateTokens(contextText(mappingContextOf(c, [p.pageId])))));
    const slice = sliceForModel(c, SUBMISSION, estimateTokens(SUBMISSION) + largest + OVERHEAD);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.length).toBeGreaterThan(1);
    for (const unit of slice.units) {
      const named = unit.context.pages.flatMap((p) => p.questions).flatMap((q) => (q.options.kind === "lookup" ? [q.options.lookupId] : []));
      expect(Object.keys(unit.context.lookups).sort()).toEqual([...new Set(named)].filter((id) => LOOKUPS.has(id)).sort());
    }
  });

  it("refuses, and cuts nothing, when the submission alone does not fit", () => {
    const c = context();
    expect(sliceForModel(c, SUBMISSION, estimateTokens(SUBMISSION) + OVERHEAD)).toEqual({ ok: false, reason: "submission-too-large", pageId: null });
  });

  it("refuses, and cuts nothing, when one page with the submission does not fit", () => {
    const c = context();
    const sizes = c.pages.map((p) => estimateTokens(contextText(mappingContextOf(c, [p.pageId]))));
    const largest = Math.max(...sizes);
    const slice = sliceForModel(c, SUBMISSION, estimateTokens(SUBMISSION) + largest - 1 + OVERHEAD);
    expect(slice).toEqual({ ok: false, reason: "page-too-large", pageId: c.pages[sizes.indexOf(largest)]!.pageId });
  });

  it("gives no unit for a set with no page", () => {
    const empty: MappingContext = { pages: [], lookups: {} };
    expect(sliceForModel(empty, SUBMISSION, 1_000_000)).toEqual({ ok: true, units: [], coverage: [] });
  });
});

// The context of a list of pages, as sliceForModel builds it for a unit.
function mappingContextOf(c: MappingContext, pageIds: string[]): MappingContext {
  const pages = c.pages.filter((p) => pageIds.includes(p.pageId));
  const ids = new Set(pages.flatMap((p) => p.questions).flatMap((q) => (q.options.kind === "lookup" ? [q.options.lookupId] : [])));
  return { pages, lookups: Object.fromEntries(Object.entries(c.lookups).filter(([id]) => ids.has(id))) };
}

describe("coverageOf", () => {
  const c = context();
  const window = estimateTokens(SUBMISSION) + Math.max(...c.pages.map((p) => estimateTokens(contextText(mappingContextOf(c, [p.pageId]))))) + OVERHEAD;
  const slice = sliceForModel(c, SUBMISSION, window);
  if (!slice.ok) throw new Error("The slice failed.");

  it("lists every page once, covered when its unit is done", () => {
    const outcomes = new Map(slice.units.map((unit) => [unit.id, "done" as const]));
    const coverage = coverageOf(slice.coverage, outcomes);
    expect(coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    expect(coverage.every((entry) => entry.covered)).toBe(true);
  });

  it("shows the pages of a failed unit, and of a unit with no outcome, as not covered", () => {
    const [first, second] = slice.units;
    const coverage = coverageOf(slice.coverage, new Map([[first!.id, "failed" as const]]));
    expect(coverage.filter((entry) => entry.covered)).toEqual([]);
    const mixed = coverageOf(slice.coverage, new Map([[first!.id, "failed" as const], [second!.id, "done" as const]]));
    expect(mixed.filter((entry) => entry.covered).map((entry) => entry.unitId)).toEqual(second!.pageIds.map(() => second!.id));
  });
});

// A page of count synthetic questions, as setBehaviour gives them.
function pageOf(pageId: string, count: number): PageBehaviour {
  return {
    pageId,
    title: null,
    triggers: [],
    questions: Array.from({ length: count }, (_value, index) => ({
      name: `${pageId}_Q${index + 1}`,
      pageId,
      parent: null,
      text: null,
      controlType: "Text",
      required: false,
      options: { kind: "none" as const },
      default: null,
      triggers: [],
    })),
  };
}

function contextOfCounts(counts: number[]): MappingContext {
  return { pages: counts.map((count, index) => pageOf(`P${index + 1}`, count)), lookups: {} };
}

const LARGE_WINDOW = 1_048_576;

describe("sliceForModel with the fact list", () => {
  // Review O4: the unit prompt holds the fact list, so the slicer counts it as the act route does.
  it("counts the fact list of the extract-facts task in each unit", () => {
    const c = contextOfCounts([10]);
    const facts = [{ id: "fact-1", label: "Start date", value: "1 June 2026", quote: "Start date: 1 June 2026" }];
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, undefined, facts);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units[0]!.tokens).toBe(estimateTokens(SUBMISSION) + estimateTokens(factListText(facts)) + estimateTokens(JSON.stringify(slice.units[0]!.context)) + OVERHEAD);
    // A window that the unit fits with no facts, and does not fit with them.
    const tight = slice.units[0]!.tokens - 1;
    expect(sliceForModel(c, SUBMISSION, tight).ok).toBe(true);
    expect(sliceForModel(c, SUBMISSION, tight, undefined, facts).ok).toBe(false);
  });
});

describe("sliceForModel, small units of whole pages", () => {
  // The E3 runs of 2026-12-25 give the number (docs/model-results.md).
  it("holds at most 120 questions in a unit by default", () => {
    const c = contextOfCounts([60, 60, 1, 119, 1]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW);
    if (!slice.ok) throw new Error("The slice failed.");
    const [a, b, d, e, f] = c.pages.map((p) => p.pageId);
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([[a, b], [d, e], [f]]);
  });

  it("takes no limit of questions, so that the window of the model sets the units", () => {
    const c = contextOfCounts([10, 25, 5, 40, 3, 12, 30, 0]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, Number.POSITIVE_INFINITY);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([c.pages.map((p) => p.pageId)]);
    const tight = sliceForModel(c, SUBMISSION, slice.units[0]!.tokens - 1, Number.POSITIVE_INFINITY);
    if (!tight.ok) throw new Error("The slice failed.");
    expect(tight.units.length).toBeGreaterThan(1);
    expect(tight.coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
  });

  it("gives units of at most the given number of questions, of whole pages in set order, with every page once", () => {
    const c = contextOfCounts([10, 25, 5, 40, 3, 12, 30, 0]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, 40);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["P1", "P2", "P3"], ["P4"], ["P5", "P6"], ["P7", "P8"]]);
    for (const unit of slice.units) {
      expect(unit.context.pages.reduce((sum, p) => sum + p.questions.length, 0)).toBeLessThanOrEqual(40);
      expect(unit.context.pages.map((p) => p.pageId)).toEqual(unit.pageIds);
      expect(unit.tokens).toBe(estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify(unit.context)) + OVERHEAD);
    }
    expect(slice.coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
  });

  it("gives a page with more questions a unit of its own, and never splits it", () => {
    const c = contextOfCounts([5, 171, 5, 41]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, 40);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["P1"], ["P2"], ["P3"], ["P4"]]);
    expect(slice.units[1]!.context.pages[0]!.questions).toHaveLength(171);
  });

  it("still keeps each unit in the window with both reserves", () => {
    const c = contextOfCounts([10, 10, 10]);
    const one = estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify({ pages: [c.pages[0]], lookups: {} })) + OVERHEAD;
    const slice = sliceForModel(c, SUBMISSION, one + 10);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["P1"], ["P2"], ["P3"]]);
  });
});

// A promise that the test settles.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

const unitDispositions = (unitId: string): Disposition[] => [{ factId: "fact-1", state: "not relevant", reason: unitId }];

describe("runUnits", () => {
  const c = contextOfCounts([40, 40, 40, 40, 40, 40, 40]);
  const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, 40);
  if (!slice.ok) throw new Error("The slice failed.");

  it("runs the units in parallel, at most 4 at a time", async () => {
    expect(UNIT_PARALLEL_LIMIT).toBe(4);
    const calls = new Map<string, ReturnType<typeof deferred<Disposition[] | null>>>();
    let inFlight = 0;
    let most = 0;
    const run = runUnits(slice.units, async (unit: Unit) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      const call = deferred<Disposition[] | null>();
      calls.set(unit.id, call);
      try {
        return await call.promise;
      } finally {
        inFlight -= 1;
      }
    });
    await settle();
    expect([...calls.keys()]).toEqual(["unit-1", "unit-2", "unit-3", "unit-4"]);
    calls.get("unit-2")!.resolve(unitDispositions("unit-2"));
    await settle();
    expect([...calls.keys()]).toEqual(["unit-1", "unit-2", "unit-3", "unit-4", "unit-5"]);
    for (const unit of slice.units) {
      await settle();
      calls.get(unit.id)?.resolve(unitDispositions(unit.id));
    }
    for (let index = 0; index < 5; index += 1) {
      await settle();
      for (const unit of slice.units) calls.get(unit.id)?.resolve(unitDispositions(unit.id));
    }
    const results = await run;
    expect(most).toBe(UNIT_PARALLEL_LIMIT);
    expect(results.map((result) => result.unitId)).toEqual(slice.units.map((unit) => unit.id));
    expect(results.every((result) => result.outcome === "done")).toBe(true);
  });

  it("takes another bound", async () => {
    let inFlight = 0;
    let most = 0;
    await runUnits(
      slice.units,
      async (unit) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await settle();
        inFlight -= 1;
        return unitDispositions(unit.id);
      },
      2,
    );
    expect(most).toBe(2);
  });

  it("gives a unit whose call throws or gives no dispositions the outcome failed, and runs the others", async () => {
    const results = await runUnits(slice.units, async (unit) => {
      if (unit.id === "unit-2") throw new Error("unavailable");
      if (unit.id === "unit-5") return null;
      return unitDispositions(unit.id);
    });
    expect(results.map((result) => result.outcome)).toEqual(["done", "failed", "done", "done", "failed", "done", "done"]);
  });
});

// A question of a page, as setBehaviour gives it.
function question(pageId: string, name: string, controlType = "Text", parent: string | null = null): QuestionBehaviour {
  return { name, pageId, parent, text: null, controlType, required: false, options: { kind: "none" }, default: null, triggers: [] };
}

function pageWith(pageId: string, questions: QuestionBehaviour[]): PageBehaviour {
  return { pageId, title: null, triggers: [], questions };
}

const fact = (n: number): Fact => ({ id: `fact-${n}`, topic: "submission", label: `Fact ${n}`, value: `value ${n}`, source: "submission", quote: `value ${n}` });
const FACTS = [fact(1), fact(2), fact(3), fact(4)];

// Nic's decision of 2026-11-27, extract once: each unit gives dispositions for the fact ids that code gave. The join
// merges them by fact id.
describe("joinUnits", () => {
  // Three pages, each a unit of its own: P1 with Q1, P2 with a multi-page MP and its column MP_Roof and a client
  // question, P3 with an inception date.
  const c: MappingContext = {
    pages: [
      pageWith("P1", [question("P1", "Q1"), ...Array.from({ length: 39 }, (_v, i) => question("P1", `P1_Fill${i}`))]),
      pageWith("P2", [question("P2", "MP", "MultiPage"), question("P2", "MP_Roof", "DropDown", "MP"), question("P2", "Insured_Name", "Client.CompanyName"), ...Array.from({ length: 38 }, (_v, i) => question("P2", `P2_Fill${i}`))]),
      pageWith("P3", [question("P3", "Start_Date", "InceptionDate")]),
    ],
    lookups: {},
  };
  const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, 40);
  if (!slice.ok) throw new Error("The slice failed.");
  const q1 = { kind: "question", name: "Q1" } as const;
  const roof = { kind: "cell", table: "MP", column: "Roof", row: 0 } as const;

  it("joins the dispositions by fact id, gives not mapped to a fact that no unit takes, and leaves the pages of a failed unit not covered", () => {
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["P1"], ["P2"], ["P3"]]);
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: q1, value: "value 1" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-2", state: "mapped", destination: roof, value: "value 2" }, { factId: "fact-4", state: "not relevant", reason: "A greeting." }] },
      { unitId: "unit-3", outcome: "failed" },
    ]);
    expect(joined.mapping.facts).toEqual(FACTS);
    expect(joined.mapping.dispositions).toEqual([
      { factId: "fact-1", state: "mapped", destination: q1, value: "value 1" },
      { factId: "fact-2", state: "mapped", destination: roof, value: "value 2" },
      { factId: "fact-3", state: "not mapped", reason: expect.any(String) },
      { factId: "fact-4", state: "not relevant", reason: "A greeting." },
    ]);
    expect(joined.coverage).toEqual([
      { pageId: "P1", unitId: "unit-1", covered: true, state: "covered" },
      { pageId: "P2", unitId: "unit-2", covered: true, state: "covered" },
      { pageId: "P3", unitId: "unit-3", covered: false, state: "not covered" },
    ]);
    expect(joined.reports).toEqual([]);
  });

  it("drops a disposition with an unknown fact id, a destination outside the pages of its unit, or an unknown replacement, and reports each", () => {
    const joined = joinUnits(FACTS, slice, [
      {
        unitId: "unit-1",
        outcome: "done",
        dispositions: [
          { factId: "fact-9", state: "not relevant", reason: "x" },
          { factId: "fact-1", state: "mapped", destination: roof, value: "value 1" },
          { factId: "fact-2", state: "needs clarification", question: "Which roof?", destination: roof },
          { factId: "fact-3", state: "replaced", reason: "y", replacedBy: "fact-8" },
          { factId: "fact-4", state: "mapped", destination: { kind: "client", type: "CompanyName" }, value: "value 4" },
        ],
      },
      { unitId: "unit-2", outcome: "done", dispositions: [] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ]);
    expect(joined.reports).toEqual([
      { kind: "unknown-fact", unitId: "unit-1", index: 0 },
      { kind: "outside-pages", unitId: "unit-1", index: 1, factId: "fact-1" },
      { kind: "outside-pages", unitId: "unit-1", index: 2, factId: "fact-2" },
      { kind: "unknown-replacement", unitId: "unit-1", index: 3, factId: "fact-3" },
      { kind: "outside-pages", unitId: "unit-1", index: 4, factId: "fact-4" },
    ]);
    expect(joined.mapping.dispositions.every((d) => d.state === "not mapped")).toBe(true);
    // The report holds ids and places only, never a value of the submission.
    expect(JSON.stringify(joined.reports)).not.toContain("value");
  });

  // The live runs of 2026-12-31: the model wrote "Indemnity_period" for "IndemnityPeriod" in 1 of 327 names. Code dropped
  // the answer, so the quote got the default of the question with no decision.
  describe("a question name that the model wrote in another way", () => {
    const named: MappingContext = {
      pages: [
        pageWith("P1", [question("P1", "77IndemnityPeriod"), question("P1", "Cover_A"), question("P1", "CoverA"), question("P1", "MP", "MultiPage"), question("P1", "MP_RoofType", "DropDown", "MP")]),
        pageWith("P2", [question("P2", "Stock_Limit"), ...Array.from({ length: 39 }, (_v, i) => question("P2", `P2_Fill${i}`))]),
      ],
      lookups: {},
    };
    const two = sliceForModel(named, SUBMISSION, LARGE_WINDOW, 40);
    if (!two.ok) throw new Error("The slice failed.");
    const joinOne = (disposition: Disposition, other: Disposition[] = []) =>
      joinUnits([fact(1)], two, [
        { unitId: "unit-1", outcome: "done", dispositions: [disposition] },
        { unitId: "unit-2", outcome: "done", dispositions: other },
      ]);
    const mapped = (destination: Destination): Disposition => ({ factId: "fact-1", state: "mapped", destination, value: "24 months", conversion: "x" });

    it("goes to the one question of the unit with the same name when case and underscores do not count", () => {
      for (const name of ["77Indemnity_period", "77INDEMNITYPERIOD", "77_Indemnity_Period"]) {
        const joined = joinOne(mapped({ kind: "question", name }));
        expect(joined.mapping.dispositions, name).toEqual([mapped({ kind: "question", name: name === "77INDEMNITYPERIOD" ? name : "77IndemnityPeriod" })]);
        expect(joined.reports, name).toEqual([]);
      }
      const cell = joinOne(mapped({ kind: "cell", table: "mp", column: "Roof_Type", row: 0 }));
      expect(cell.mapping.dispositions).toEqual([mapped({ kind: "cell", table: "MP", column: "RoofType", row: 0 })]);
      const part = joinOne(mapped({ kind: "part", name: "77Indemnity_Period", part: "Postcode" }));
      expect(part.mapping.dispositions).toEqual([mapped({ kind: "part", name: "77IndemnityPeriod", part: "Postcode" })]);
    });

    it("stays open for the person when two questions fit, or none", () => {
      for (const name of ["Cover__A", "77IndemnityMonths"]) {
        const joined = joinOne(mapped({ kind: "question", name }));
        expect(joined.mapping.dispositions, name).toEqual([{ factId: "fact-1", state: "needs clarification", question: UNKNOWN_QUESTION }]);
        expect(joined.reports, name).toEqual([{ kind: "outside-pages", unitId: "unit-1", index: 0, factId: "fact-1" }]);
      }
    });

    it("keeps the question of the model in a clarification with an unknown name", () => {
      const joined = joinOne({ factId: "fact-1", state: "needs clarification", question: "Which limit?", destination: { kind: "question", name: "Other" } });
      expect(joined.mapping.dispositions).toEqual([{ factId: "fact-1", state: "needs clarification", question: "Which limit?" }]);
    });

    it("does not change an answer of another unit, and does not take a question of another unit", () => {
      const good: Disposition = mapped({ kind: "question", name: "Stock_Limit" });
      expect(joinOne(mapped({ kind: "question", name: "77IndemnityMonths" }), [good]).mapping.dispositions).toEqual([good]);
      // The question is on a page of unit 2, which gives its own answer or none.
      for (const name of ["Stock_Limit", "StockLimit"]) {
        expect(joinOne(mapped({ kind: "question", name })).mapping.dispositions, name).toEqual([{ factId: "fact-1", state: "not mapped", reason: expect.any(String) }]);
      }
    });
  });

  it("keeps a client destination in the unit that holds the client question, and a cover date in the unit that holds the date question", () => {
    const cover = { kind: "cover", field: "inceptionDate" } as const;
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: cover, value: "2026-06-01" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-2", state: "mapped", destination: { kind: "client", type: "CompanyName" }, value: "value 2" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [{ factId: "fact-3", state: "mapped", destination: cover, value: "2026-06-01" }] },
    ]);
    expect(joined.reports).toEqual([{ kind: "outside-pages", unitId: "unit-1", index: 0, factId: "fact-1" }]);
    expect(joined.mapping.dispositions.filter((d) => d.state === "mapped").map((d) => d.factId)).toEqual(["fact-2", "fact-3"]);
  });

  it("keeps a cover date in the first unit when no page of the job asks the date", () => {
    const noDate: MappingContext = { pages: c.pages.slice(0, 2), lookups: {} };
    const two = sliceForModel(noDate, SUBMISSION, LARGE_WINDOW, 40);
    if (!two.ok) throw new Error("The slice failed.");
    const cover = { kind: "cover", field: "inceptionDate" } as const;
    const joined = joinUnits(FACTS, two, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: cover, value: "2026-06-01" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-2", state: "mapped", destination: cover, value: "2026-06-01" }] },
    ]);
    expect(joined.reports).toEqual([{ kind: "outside-pages", unitId: "unit-2", index: 0, factId: "fact-2" }]);
  });

  it("gives replaced from any unit over mapped (review O1)", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: q1, value: "value 1" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "A later value.", replacedBy: "fact-2" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1")).toEqual([{ factId: "fact-1", state: "replaced", reason: "A later value.", replacedBy: "fact-2" }]);
  });

  // The coordinator's decision of 2026-11-27 (review R1): a replaced fact is out of date, so a question about it has no
  // use. replaced wins over needs clarification too.
  it("gives replaced from any unit over needs clarification", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which roof?", destination: q1 }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "A later value.", replacedBy: "fact-2" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which date?" }] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1")).toEqual([{ factId: "fact-1", state: "replaced", reason: "A later value.", replacedBy: "fact-2" }]);
  });

  // Review O2: two units that name different later facts both stay, so that the check reports more than one
  // disposition and blocks Confirm. The same replacement is kept once.
  it("keeps two replaced claims that name different later facts, and one copy of the same replacement", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "a", replacedBy: "fact-2" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "b", replacedBy: "fact-3" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "c", replacedBy: "fact-2" }] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1").map((d) => (d.state === "replaced" ? d.replacedBy : d.state))).toEqual(["fact-2", "fact-3"]);
  });

  // Third review O2: the claims of a fact are in unit order, so the first claim that stands for "not relevant" or "not
  // mapped" does not depend on the order in which the results come.
  it("keeps the not relevant reason of the first unit in unit order, whatever the order of the results", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-3", outcome: "done", dispositions: [{ factId: "fact-1", state: "not relevant", reason: "third" }] },
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "not relevant", reason: "first" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "not relevant", reason: "second" }] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1")).toEqual([{ factId: "fact-1", state: "not relevant", reason: "first" }]);
  });

  it("gives replaced over not relevant", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "replaced", reason: "y", replacedBy: "fact-2" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1").map((d) => d.state)).toEqual(["replaced"]);
  });

  it("keeps two dispositions that name a destination, so that the check reports more than one disposition", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: q1, value: "value 1" }, { factId: "fact-1", state: "mapped", destination: q1, value: "VALUE  1" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which roof?", destination: roof }] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ]);
    // The same destination and value is kept once.
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1").map((d) => d.state)).toEqual(["mapped", "needs clarification"]);
  });

  it("keeps a mapping over a clarification with no destination from another unit, and reports the clarification (review O2)", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [{ factId: "fact-1", state: "mapped", destination: q1, value: "value 1" }] },
      { unitId: "unit-2", outcome: "done", dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which question?" }] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ]);
    expect(joined.mapping.dispositions.filter((d) => d.factId === "fact-1")).toEqual([{ factId: "fact-1", state: "mapped", destination: q1, value: "value 1" }]);
    expect(joined.reports).toEqual([{ kind: "clarification-set-aside", unitId: "unit-2", factId: "fact-1" }]);
  });

  it("lists a page that can never show as never shown, not as not covered", () => {
    const joined = joinUnits(FACTS, slice, [
      { unitId: "unit-1", outcome: "done", dispositions: [] },
      { unitId: "unit-2", outcome: "done", dispositions: [] },
      { unitId: "unit-3", outcome: "done", dispositions: [] },
    ], ["P9"]);
    expect(joined.coverage.at(-1)).toEqual({ pageId: "P9", unitId: null, covered: false, state: "never shown" });
  });
});

// Review R2 of 2026-11-27 and the second review (F1 to F3): rule 11 lets a unit give a fact a clarification for a gate.
// A fact with a mapping and a gate clarification, or with two gate clarifications, would have two dispositions, and the
// many-dispositions issue would block Confirm with no decision. A gate is a Yes or No question that a Show trigger tests.
// Its section is what that trigger shows. All names are synthetic.
describe("joinUnits: the clarification of a gate", () => {
  const showIf = (gate: string) => [{ action: "Show" as const, rules: [{ testQuestionName: gate, testType: "EQUAL" as const, testValueType: "String" as const, testValue: "Yes" }] }];
  const hideIf = (gate: string) => [{ action: "Hide" as const, rules: [{ testQuestionName: gate, testType: "EQUAL" as const, testValueType: "String" as const, testValue: "Yes" }] }];
  const listed = (pageId: string, name: string, controlType: string, values: string[], parent: string | null = null): QuestionBehaviour => ({
    ...question(pageId, name, controlType, parent),
    options: { kind: "list", values },
  });
  const c: MappingContext = {
    pages: [
      pageWith("G1", [
        { ...question("G1", "Sect_SI"), triggers: showIf("Gate_YN") },
        { ...question("G1", "Sect2_SI"), triggers: showIf("Gate2_YN") },
        { ...question("G1", "Shown_By_Drop"), triggers: showIf("Drop_Q") },
        { ...question("G1", "Hidden_By"), triggers: hideIf("Hide_YN") },
        question("G1", "Free_Q"),
      ]),
      pageWith("G2", [
        listed("G2", "Gate_YN", "Radio", ["Yes", "No"]),
        question("G2", "Gate2_YN", "YesNo"),
        question("G2", "Hide_YN", "YesNo"),
        listed("G2", "Lone_YN", "Radio", ["Yes", "No"]),
        listed("G2", "Drop_Q", "DropDown", ["Flat", "House"]),
      ]),
      pageWith("G3", [
        question("G3", "G_Tab", "MultiPage"),
        listed("G3", "G_Tab_GateYN", "Radio", [" yes ", "NO"], "G_Tab"),
        { ...question("G3", "G_Tab_Detail", "Text", "G_Tab"), triggers: showIf("G_Tab_GateYN") },
      ]),
      { ...pageWith("G4", [question("G4", "Page_Sect_Q")]), triggers: showIf("Gate_YN") },
    ],
    lookups: {},
  };
  const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW, 1);
  if (!slice.ok) throw new Error("The slice failed.");

  const mapTo = (factId: string, destination: Destination) => ({ factId, state: "mapped", destination, value: "1" }) as const;
  const ask = (factId: string, destination: Destination) => ({ factId, state: "needs clarification", question: "Which?", destination }) as const;
  const named = (name: string): Destination => ({ kind: "question", name });
  const of = (joined: ReturnType<typeof joinUnits>, factId: string) => joined.mapping.dispositions.filter((d) => d.factId === factId);
  const done = (unitId: string, dispositions: Disposition[]): UnitResult => ({ unitId, outcome: "done", dispositions });

  it("has one unit for each page", () => {
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["G1"], ["G2"], ["G3"], ["G4"]]);
  });

  it("drops the gate clarification of a fact that another unit maps in the section of the gate, and reports it", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-1", [mapTo("fact-1", named("Sect_SI"))]), done("unit-2", [ask("fact-1", named("Gate_YN"))]), done("unit-3", []), done("unit-4", [])]);
    expect(of(joined, "fact-1")).toEqual([mapTo("fact-1", named("Sect_SI"))]);
    expect(joined.reports).toEqual([{ kind: "clarification-set-aside", unitId: "unit-2", factId: "fact-1" }]);
  });

  it("drops the clarification of a cell gate when the same unit maps a cell of its section (F3)", () => {
    const gate: Destination = { kind: "cell", table: "G_Tab", column: "GateYN", row: 0 };
    const detail: Destination = { kind: "cell", table: "G_Tab", column: "Detail", row: 0 };
    const joined = joinUnits(FACTS, slice, [done("unit-3", [ask("fact-1", gate), mapTo("fact-1", detail)])]);
    expect(of(joined, "fact-1")).toEqual([mapTo("fact-1", detail)]);
    expect(joined.reports).toEqual([{ kind: "clarification-set-aside", unitId: "unit-3", factId: "fact-1" }]);
  });

  it("drops the gate clarification when the mapping is on a page that a page trigger of the gate shows", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-2", [ask("fact-1", named("Gate_YN"))]), done("unit-4", [mapTo("fact-1", named("Page_Sect_Q"))])]);
    expect(of(joined, "fact-1")).toEqual([mapTo("fact-1", named("Page_Sect_Q"))]);
    expect(joined.reports).toEqual([{ kind: "clarification-set-aside", unitId: "unit-2", factId: "fact-1" }]);
  });

  it("keeps the clarification beside a mapping outside the section of the gate", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-1", [mapTo("fact-1", named("Free_Q"))]), done("unit-2", [ask("fact-1", named("Gate_YN"))])]);
    expect(of(joined, "fact-1").map((d) => d.state)).toEqual(["mapped", "needs clarification"]);
    expect(joined.reports).toEqual([]);
  });

  it("keeps a misfit clarification on a dropdown that a Show trigger tests, and a clarification on a Yes or No question that only a Hide trigger tests", () => {
    const joined = joinUnits(FACTS, slice, [
      done("unit-1", [mapTo("fact-1", named("Shown_By_Drop")), mapTo("fact-2", named("Hidden_By"))]),
      done("unit-2", [ask("fact-1", named("Drop_Q")), ask("fact-2", named("Hide_YN"))]),
    ]);
    expect(of(joined, "fact-1").map((d) => d.state)).toEqual(["mapped", "needs clarification"]);
    expect(of(joined, "fact-2").map((d) => d.state)).toEqual(["mapped", "needs clarification"]);
    expect(joined.reports).toEqual([]);
  });

  it("keeps the gate clarification of a fact with no mapping", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-2", [ask("fact-1", named("Gate_YN"))])]);
    expect(of(joined, "fact-1")).toEqual([ask("fact-1", named("Gate_YN"))]);
    expect(joined.reports).toEqual([]);
  });

  it("keeps the first of two gate clarifications of one fact in unit order, and sets aside the other with a report (F2)", () => {
    const cell: Destination = { kind: "cell", table: "G_Tab", column: "GateYN", row: 0 };
    // The result of unit-3 comes first, but unit-2 is first in unit order. In unit-2, Gate2_YN comes after Gate_YN.
    const joined = joinUnits(FACTS, slice, [done("unit-3", [ask("fact-1", cell)]), done("unit-2", [ask("fact-1", named("Gate_YN")), ask("fact-1", named("Gate2_YN"))])]);
    expect(of(joined, "fact-1")).toEqual([ask("fact-1", named("Gate_YN"))]);
    // The reports come in unit order too.
    expect(joined.reports).toEqual([
      { kind: "clarification-set-aside", unitId: "unit-2", factId: "fact-1" },
      { kind: "clarification-set-aside", unitId: "unit-3", factId: "fact-1" },
    ]);
  });

  // Third review R1: a Yes or No question is a gate only when a rule of a Show trigger tests it.
  it("keeps clarifications on a Yes or No question that only a Hide trigger tests and on one that no trigger tests", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-2", [ask("fact-1", named("Hide_YN")), ask("fact-1", named("Lone_YN"))])]);
    expect(of(joined, "fact-1")).toEqual([ask("fact-1", named("Hide_YN")), ask("fact-1", named("Lone_YN"))]);
    expect(joined.reports).toEqual([]);
  });

  it("keeps two clarifications that are not of a gate, so that the check reports two dispositions", () => {
    const joined = joinUnits(FACTS, slice, [done("unit-1", [ask("fact-1", named("Free_Q"))]), done("unit-2", [ask("fact-1", named("Drop_Q"))])]);
    expect(of(joined, "fact-1").map((d) => d.state)).toEqual(["needs clarification", "needs clarification"]);
    expect(joined.reports).toEqual([]);
  });
});
