import type { Disposition, Mapping } from "./facts";
import { contextOfPages, type MappingContext } from "./mapping-context";

// The units of a map-submission job (slice 5 Task 9, spec A6). When the curated context and the submission fit the
// model window, one unit takes every page. When they do not, code slices the context by pages. Each unit gets the
// whole submission and its own pages. The coverage lists every page once, with its unit. Nothing is cut silently: a
// submission or a page that does not fit gives a refusal, never a shorter text.

// The estimate of the act route: the UTF-8 bytes divided by 3, rounded up. A token of English text or JSON is often
// longer than 3 bytes, so the estimate is usually high.
const BYTES_PER_TOKEN = 3;

export function estimateTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / BYTES_PER_TOKEN);
}

// The tokens that a unit keeps free for the text of the prompt that is not the context or the submission: the fixed
// part with the schema, and the labels of the user message. A test of the prompt checks that they fit.
export const UNIT_RESERVED_TOKENS = 16_384;

// The tokens that a unit keeps free for the output of the model. GLM 5.3 has a window of 1,048,576 tokens for the input
// and the output together, states no output maximum, and reasons at "max" by default (docs/specs/doing/model-analysis.md,
// "Platform facts"). The reasoning counts as output. A quarter of the window is an assumption, not a measured value. E3
// records the tokens out of each call. The reserve is room in the window only. It is not a cap: no token limit goes to
// the model.
export const UNIT_OUTPUT_RESERVE_TOKENS = 262_144;

export type Unit = {
  id: string;
  pageIds: string[];
  context: MappingContext;
  // The estimate of the whole prompt of the unit, with the reserve for the fixed part and the reserve for the output.
  tokens: number;
};

// One entry for each page of the context, in page order.
export type CoverageEntry = { pageId: string; unitId: string };

export type SliceRefusal = "submission-too-large" | "page-too-large";

export type Slice = { ok: true; units: Unit[]; coverage: CoverageEntry[] } | { ok: false; reason: SliceRefusal; pageId: string | null };

function unitTokens(context: MappingContext, submissionTokens: number): number {
  return submissionTokens + estimateTokens(JSON.stringify(context)) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;
}

// Slice the context into units that each fit the window with both reserves free. A unit takes a run of pages in set
// order. It takes as many pages as fit, so the number of units is small. windowTokens is the model window in tokens.
export function sliceForModel(context: MappingContext, submission: string, windowTokens: number): Slice {
  const submissionTokens = estimateTokens(submission);
  if (unitTokens(contextOfPages([], {}), submissionTokens) > windowTokens) {
    return { ok: false, reason: "submission-too-large", pageId: null };
  }
  const units: Unit[] = [];
  let index = 0;
  while (index < context.pages.length) {
    let end = index + 1;
    let best = contextOfPages(context.pages.slice(index, end), context.lookups);
    let bestTokens = unitTokens(best, submissionTokens);
    if (bestTokens > windowTokens) return { ok: false, reason: "page-too-large", pageId: context.pages[index]!.pageId };
    while (end < context.pages.length) {
      const next = contextOfPages(context.pages.slice(index, end + 1), context.lookups);
      const nextTokens = unitTokens(next, submissionTokens);
      if (nextTokens > windowTokens) break;
      end += 1;
      best = next;
      bestTokens = nextTokens;
    }
    units.push({ id: `unit-${units.length + 1}`, pageIds: best.pages.map((page) => page.pageId), context: best, tokens: bestTokens });
    index = end;
  }
  const coverage = units.flatMap((unit) => unit.pageIds.map((pageId) => ({ pageId, unitId: unit.id })));
  return { ok: true, units, coverage };
}

export type UnitOutcome = "done" | "failed";

export type PageCoverage = CoverageEntry & { covered: boolean };

// The coverage of a job: every page once, covered only when its unit is done. A unit that failed or has no outcome
// leaves its pages not covered, and the review shows them as not mapped.
export function coverageOf(coverage: readonly CoverageEntry[], outcomes: ReadonlyMap<string, UnitOutcome>): PageCoverage[] {
  return coverage.map((entry) => ({ ...entry, covered: outcomes.get(entry.unitId) === "done" }));
}

// Give each fact an id made by code: "fact-<n>" in fact order. A disposition or a replacement that names an id with
// no fact gets "unknown-<n>", the same for each place that names that id, so that checkMapping still reports it. No id
// of the model stays in the result (spec A12).
export function rekeyMapping(mapping: Mapping): Mapping {
  const ids = new Map<string, string>();
  mapping.facts.forEach((fact, index) => {
    if (!ids.has(fact.id)) ids.set(fact.id, `fact-${index + 1}`);
  });
  let unknown = 0;
  const idOf = (id: string): string => {
    let code = ids.get(id);
    if (code === undefined) {
      unknown += 1;
      code = `unknown-${unknown}`;
      ids.set(id, code);
    }
    return code;
  };
  const facts = mapping.facts.map((fact) => ({ ...fact, id: idOf(fact.id) }));
  const dispositions = mapping.dispositions.map((disposition): Disposition => {
    const factId = idOf(disposition.factId);
    return disposition.state === "replaced" ? { ...disposition, factId, replacedBy: idOf(disposition.replacedBy) } : { ...disposition, factId };
  });
  return { facts, dispositions };
}

// Join the mappings of the units of one job. With more than one unit, each id gets its unit id before it, so that the
// ids of two units never meet. A replacement names a fact of its own unit.
export function mergeUnitMappings(results: readonly { unitId: string; mapping: Mapping }[]): Mapping {
  if (results.length === 1) return results[0]!.mapping;
  const facts: Mapping["facts"] = [];
  const dispositions: Disposition[] = [];
  for (const { unitId, mapping } of results) {
    const prefixed = (id: string) => `${unitId}.${id}`;
    for (const fact of mapping.facts) facts.push({ ...fact, id: prefixed(fact.id) });
    for (const disposition of mapping.dispositions) {
      const factId = prefixed(disposition.factId);
      dispositions.push(disposition.state === "replaced" ? { ...disposition, factId, replacedBy: prefixed(disposition.replacedBy) } : { ...disposition, factId });
    }
  }
  return { facts, dispositions };
}
