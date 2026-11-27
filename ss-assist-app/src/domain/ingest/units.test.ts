import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { parseMapping, type Mapping } from "./facts";
import { mappingContext, type MappingContext } from "./mapping-context";
import { setBehaviour } from "./set-behaviour";
import { coverageOf, estimateTokens, mergeUnitMappings, rekeyMapping, sliceForModel, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "./units";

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

  it("joins the facts and dispositions of more than one unit, with the unit id before each fact id", () => {
    const mapping = rekeyMapping(MODEL_MAPPING);
    const merged = mergeUnitMappings([
      { unitId: "unit-1", mapping },
      { unitId: "unit-2", mapping },
    ]);
    expect(merged.facts.map((fact) => fact.id)).toEqual(["unit-1.fact-1", "unit-1.fact-2", "unit-2.fact-1", "unit-2.fact-2"]);
    expect(merged.dispositions.map((d) => d.factId)).toEqual(["unit-1.fact-1", "unit-1.fact-2", "unit-1.unknown-1", "unit-2.fact-1", "unit-2.fact-2", "unit-2.unknown-1"]);
    expect(merged.dispositions[4]).toMatchObject({ replacedBy: "unit-2.fact-1" });
    expect(parseMapping(merged).ok).toBe(true);
  });
});
