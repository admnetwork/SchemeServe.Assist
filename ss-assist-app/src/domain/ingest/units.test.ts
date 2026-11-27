import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { parseMapping, type Mapping } from "./facts";
import { mappingContext, type MappingContext } from "./mapping-context";
import { setBehaviour } from "./set-behaviour";
import { checkMapping } from "./check-mapping";
import type { PageBehaviour } from "./set-behaviour";
import {
  coverageOf,
  estimateTokens,
  joinUnits,
  mergeUnitMappings,
  rekeyMapping,
  runUnits,
  sliceForModel,
  UNIT_MAX_QUESTIONS,
  UNIT_OUTPUT_RESERVE_TOKENS,
  UNIT_PARALLEL_LIMIT,
  UNIT_RESERVED_TOKENS,
  type Unit,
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
  return estimateTokens(submission) + estimateTokens(JSON.stringify(c)) + OVERHEAD;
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
      expect(unit.tokens).toBe(estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify(unit.context)) + OVERHEAD);
      expect(unit.context.pages.map((p) => p.pageId)).toEqual(unit.pageIds);
    }
    // Each page is in exactly one unit, in set order.
    expect(slice.units.flatMap((unit) => unit.pageIds)).toEqual(c.pages.map((p) => p.pageId));
    expect(slice.coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    for (const entry of slice.coverage) expect(slice.units.find((unit) => unit.id === entry.unitId)?.pageIds).toContain(entry.pageId);
  });

  it("gives each unit only the lookups that its pages name", () => {
    const c = context();
    const largest = Math.max(...c.pages.map((p) => estimateTokens(JSON.stringify(mappingContextOf(c, [p.pageId])))));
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
    const sizes = c.pages.map((p) => estimateTokens(JSON.stringify(mappingContextOf(c, [p.pageId]))));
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
  const window = estimateTokens(SUBMISSION) + Math.max(...c.pages.map((p) => estimateTokens(JSON.stringify(mappingContextOf(c, [p.pageId]))))) + OVERHEAD;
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

const MODEL_MAPPING: Mapping = {
  facts: [
    { id: "scheme-71616", topic: "cover", label: "Start date", value: "1 June 2026", source: "submission", quote: "start date of 1 June 2026" },
    { id: "case.9", topic: "cover", label: "Old start", value: "1 May 2026", source: "submission", quote: "1 May 2026" },
  ],
  dispositions: [
    { factId: "scheme-71616", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
    { factId: "case.9", state: "replaced", reason: "A later date replaces it.", replacedBy: "scheme-71616" },
    { factId: "client-42", state: "not relevant", reason: "No such fact." },
  ],
};

describe("rekeyMapping", () => {
  it("gives each fact an id made by code, and keeps no id of the model", () => {
    const mapping = rekeyMapping(MODEL_MAPPING);
    expect(mapping.facts.map((fact) => fact.id)).toEqual(["fact-1", "fact-2"]);
    expect(mapping.dispositions.map((d) => d.factId)).toEqual(["fact-1", "fact-2", "unknown-1"]);
    expect(mapping.dispositions[1]).toMatchObject({ state: "replaced", replacedBy: "fact-1" });
    const text = JSON.stringify(mapping);
    for (const id of ["scheme-71616", "case.9", "client-42", "71616"]) expect(text).not.toContain(id);
    expect(parseMapping(mapping).ok).toBe(true);
  });

  it("gives the same code id to each place that names one unknown id", () => {
    const mapping = rekeyMapping({
      facts: [],
      dispositions: [
        { factId: "a", state: "not relevant", reason: "x" },
        { factId: "b", state: "replaced", reason: "y", replacedBy: "a" },
      ],
    });
    expect(mapping.dispositions).toEqual([
      { factId: "unknown-1", state: "not relevant", reason: "x" },
      { factId: "unknown-2", state: "replaced", reason: "y", replacedBy: "unknown-1" },
    ]);
  });
});

describe("mergeUnitMappings", () => {
  it("keeps the ids of one unit", () => {
    const mapping = rekeyMapping(MODEL_MAPPING);
    expect(mergeUnitMappings([{ unitId: "unit-1", mapping }])).toEqual(mapping);
  });

  it("joins the facts of more than one unit, with the unit id before each fact id, and keeps one copy of a fact that each unit gives", () => {
    const mapping = rekeyMapping(MODEL_MAPPING);
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping },
      { unitId: "unit-2", mapping },
    ]);
    expect(merged.facts.map((fact) => fact.id)).toEqual(["unit-1.fact-1", "unit-1.fact-2"]);
    // A disposition that names no fact stays for each unit, so that checkMapping reports each one.
    expect(merged.dispositions.map((d) => d.factId)).toEqual(["unit-1.fact-1", "unit-1.fact-2", "unit-1.unknown-1", "unit-2.unknown-1"]);
    expect(merged.dispositions[1]).toMatchObject({ replacedBy: "unit-1.fact-1" });
    expect(parseMapping(merged).ok).toBe(true);
  });

  // Nic, 2026-11-27: merged units can give one fact two dispositions. A fact is the same fact in two units when it has
  // the same quote and the same value, with no regard to case or white space.
  const fact = (id: string, quote = "Trade: cafe", value = "cafe"): Mapping["facts"][number] => ({ id, topic: "risk", label: "Trade", value, source: "submission", quote });
  const cell = { kind: "cell", table: "MP", column: "Trade", row: 0 } as const;

  it("gives a fact the mapped disposition of one unit over not relevant and not mapped of the others", () => {
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not relevant", reason: "No question here." }] } },
      { unitId: "unit-2", mapping: { facts: [fact("fact-1", "Trade:  CAFE")], dispositions: [{ factId: "fact-1", state: "mapped", destination: cell, value: "Cafe", conversion: "The option." }] } },
      { unitId: "unit-3", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not mapped", reason: "No question here." }] } },
    ]);
    expect(merged.facts).toEqual([fact("unit-1.fact-1")]);
    expect(merged.dispositions).toEqual([{ factId: "unit-1.fact-1", state: "mapped", destination: cell, value: "Cafe", conversion: "The option." }]);
  });

  it("gives not mapped over not relevant, and replaced over both, with the replacement named in the merged ids", () => {
    const later = fact("fact-2", "Trade now: garage", "garage");
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }] } },
      { unitId: "unit-2", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not mapped", reason: "y" }] } },
      { unitId: "unit-3", mapping: { facts: [later, fact("fact-1")], dispositions: [{ factId: "fact-2", state: "not relevant", reason: "z" }, { factId: "fact-1", state: "replaced", reason: "A later trade.", replacedBy: "fact-2" }] } },
    ]);
    expect(merged.facts.map((f) => f.id)).toEqual(["unit-1.fact-1", "unit-3.fact-2"]);
    expect(merged.dispositions).toContainEqual({ factId: "unit-1.fact-1", state: "replaced", reason: "A later trade.", replacedBy: "unit-3.fact-2" });
    expect(merged.dispositions.filter((d) => d.factId === "unit-1.fact-1")).toHaveLength(1);
    const notMapped = mergeUnitMappings([
      { unitId: "unit-1", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }] } },
      { unitId: "unit-2", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "not mapped", reason: "y" }] } },
    ]);
    expect(notMapped.dispositions).toEqual([{ factId: "unit-1.fact-1", state: "not mapped", reason: "y" }]);
  });

  it("keeps one copy of the same mapped answer, and a question destination over a cover destination with the same value", () => {
    const date = fact("fact-1", "Start: 1 June 2026", "1 June 2026");
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping: { facts: [date], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-06-01", conversion: "a" }] } },
      { unitId: "unit-2", mapping: { facts: [date], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "b" }] } },
      { unitId: "unit-3", mapping: { facts: [date], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "start_date" }, value: "2026-06-01", conversion: "c" }] } },
    ]);
    expect(merged.dispositions).toEqual([{ factId: "unit-1.fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "b" }]);
  });

  it("keeps both dispositions when two units map one fact to two answers, and checkMapping reports the conflict", () => {
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "cafe" }] } },
      { unitId: "unit-2", mapping: { facts: [fact("fact-1")], dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which trade?", destination: cell }] } },
    ]);
    expect(merged.dispositions.map((d) => d.state)).toEqual(["mapped", "needs clarification"]);
    const checked = checkMapping(merged, "Trade: cafe", propertyOwnersSet(), "FirstPremium");
    expect(checked.issues).toContainEqual(expect.objectContaining({ kind: "many-dispositions", factId: "unit-1.fact-1", blocking: true }));
  });

  it("keeps two facts of one unit with the same quote and value apart", () => {
    const one = { facts: [fact("fact-1"), fact("fact-2")], dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }, { factId: "fact-2", state: "not relevant", reason: "y" }] } satisfies Mapping;
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping: one },
      { unitId: "unit-2", mapping: one },
    ]);
    expect(merged.facts.map((f) => f.id)).toEqual(["unit-1.fact-1", "unit-1.fact-2"]);
    expect(merged.dispositions.map((d) => d.factId)).toEqual(["unit-1.fact-1", "unit-1.fact-2"]);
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

describe("sliceForModel, small units of whole pages", () => {
  // The first real E3 run of 2026-11-27 sent the whole context of 232 questions in one call, and each call timed out.
  it("holds at most 40 questions in a unit", () => {
    expect(UNIT_MAX_QUESTIONS).toBe(40);
  });

  it("gives units of at most 40 questions, of whole pages in set order, with every page once", () => {
    const c = contextOfCounts([10, 25, 5, 40, 3, 12, 30, 0]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW);
    if (!slice.ok) throw new Error("The slice failed.");
    expect(slice.units.map((unit) => unit.pageIds)).toEqual([["P1", "P2", "P3"], ["P4"], ["P5", "P6"], ["P7", "P8"]]);
    for (const unit of slice.units) {
      expect(unit.context.pages.reduce((sum, p) => sum + p.questions.length, 0)).toBeLessThanOrEqual(UNIT_MAX_QUESTIONS);
      expect(unit.context.pages.map((p) => p.pageId)).toEqual(unit.pageIds);
      expect(unit.tokens).toBe(estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify(unit.context)) + OVERHEAD);
    }
    expect(slice.coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
  });

  it("gives a page with more than 40 questions a unit of its own, and never splits it", () => {
    const c = contextOfCounts([5, 171, 5, 41]);
    const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW);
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

const unitMapping = (unitId: string): Mapping => ({
  facts: [{ id: "fact-1", topic: "risk", label: unitId, value: unitId, source: "submission", quote: unitId }],
  dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }],
});

describe("runUnits", () => {
  const c = contextOfCounts([40, 40, 40, 40, 40, 40, 40]);
  const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW);
  if (!slice.ok) throw new Error("The slice failed.");

  it("runs the units in parallel, at most 4 at a time", async () => {
    expect(UNIT_PARALLEL_LIMIT).toBe(4);
    const calls = new Map<string, ReturnType<typeof deferred<Mapping | null>>>();
    let inFlight = 0;
    let most = 0;
    const run = runUnits(slice.units, async (unit: Unit) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      const call = deferred<Mapping | null>();
      calls.set(unit.id, call);
      try {
        return await call.promise;
      } finally {
        inFlight -= 1;
      }
    });
    await settle();
    expect([...calls.keys()]).toEqual(["unit-1", "unit-2", "unit-3", "unit-4"]);
    calls.get("unit-2")!.resolve(unitMapping("unit-2"));
    await settle();
    expect([...calls.keys()]).toEqual(["unit-1", "unit-2", "unit-3", "unit-4", "unit-5"]);
    for (const unit of slice.units) {
      await settle();
      calls.get(unit.id)?.resolve(unitMapping(unit.id));
    }
    for (let index = 0; index < 5; index += 1) {
      await settle();
      for (const unit of slice.units) calls.get(unit.id)?.resolve(unitMapping(unit.id));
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
        return unitMapping(unit.id);
      },
      2,
    );
    expect(most).toBe(2);
  });

  it("gives a unit whose call throws or gives no mapping the outcome failed, and runs the others", async () => {
    const results = await runUnits(slice.units, async (unit) => {
      if (unit.id === "unit-2") throw new Error("unavailable");
      if (unit.id === "unit-5") return null;
      return unitMapping(unit.id);
    });
    expect(results.map((result) => result.outcome)).toEqual(["done", "failed", "done", "done", "failed", "done", "done"]);
  });
});

describe("joinUnits", () => {
  const c = contextOfCounts([30, 20, 30]);
  const slice = sliceForModel(c, SUBMISSION, LARGE_WINDOW);
  if (!slice.ok) throw new Error("The slice failed.");

  it("leaves only the pages of a failed unit not covered, and joins the mappings of the units that are done", () => {
    expect(slice.units).toHaveLength(3);
    const joined = joinUnits(slice, [
      { unitId: "unit-1", outcome: "done", mapping: unitMapping("unit-1") },
      { unitId: "unit-2", outcome: "failed" },
      { unitId: "unit-3", outcome: "done", mapping: unitMapping("unit-3") },
    ]);
    expect(joined.coverage).toEqual([
      { pageId: "P1", unitId: "unit-1", covered: true },
      { pageId: "P2", unitId: "unit-2", covered: false },
      { pageId: "P3", unitId: "unit-3", covered: true },
    ]);
    expect(joined.mapping.facts.map((f) => f.label)).toEqual(["unit-1", "unit-3"]);
  });
});
