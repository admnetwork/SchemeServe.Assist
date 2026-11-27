import { foldWhiteSpace, type Destination, type Disposition, type Mapping } from "./facts";
import { contextOfPages, type MappingContext } from "./mapping-context";
import { upper } from "./rule-match";

// The units of a map-submission job (slice 5 Tasks 9 and 9b, spec A6). Code slices the curated context into small
// units of whole pages. Each unit gets the whole submission and its own pages, and maps only to the questions of its
// pages. A unit holds at most UNIT_MAX_QUESTIONS questions, and it fits the model window with both reserves free. The
// coverage lists every page once, with its unit. Nothing is cut silently: a submission or a page that does not fit
// gives a refusal, never a shorter text. A page is never split and never dropped.

// The most questions in one unit. Nic decided on 2026-11-27, after the first real E3 run: each map-submission call
// sent the whole context of dev scheme 71616 (13 pages, 232 questions, and a lookup of 2511 options), and each call
// failed after about 235 seconds with a Workers AI time-out (src/worker/model.ts:245-246). The job fit the window, but
// one call took too long. Model analysis, "Rules for GLM 5.3 calls", rule 1: slice the unit smaller, and do not lower
// the effort. 40 is a first value, not a measured one. A question is one entry of a page of the context:
// a column of a multi-row question counts as one question. A page with more questions is a unit of its own.
export const UNIT_MAX_QUESTIONS = 40;

// The most unit calls in flight at one time, in the browser and in the E3 runner. A small value, so that a job of
// many units stays at low load on the platform.
export const UNIT_PARALLEL_LIMIT = 4;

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

function questionCount(pages: MappingContext["pages"]): number {
  return pages.reduce((sum, page) => sum + page.questions.length, 0);
}

// Slice the context into units of whole pages in set order. A unit takes the next page while it holds at most
// maxQuestions questions and fits the window with both reserves free. A page with more questions than maxQuestions is
// a unit of its own. windowTokens is the model window in tokens.
export function sliceForModel(context: MappingContext, submission: string, windowTokens: number, maxQuestions = UNIT_MAX_QUESTIONS): Slice {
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
    while (end < context.pages.length && questionCount(context.pages.slice(index, end + 1)) <= maxQuestions) {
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

// The result of one unit call: the mapping of a unit that is done, or failed.
export type UnitResult = { unitId: string; outcome: "done"; mapping: Mapping } | { unitId: string; outcome: "failed" };

// Run the unit calls, at most limit at one time, and give the results in unit order. A call that throws or gives no
// mapping is failed. The other units still run. Task 11 calls the act route for each unit through it.
export async function runUnits(units: readonly Unit[], call: (unit: Unit) => Promise<Mapping | null>, limit = UNIT_PARALLEL_LIMIT): Promise<UnitResult[]> {
  const results: UnitResult[] = new Array(units.length);
  let next = 0;
  const worker = async () => {
    while (next < units.length) {
      const index = next;
      next += 1;
      const unit = units[index]!;
      let mapping: Mapping | null = null;
      try {
        mapping = await call(unit);
      } catch {
        mapping = null;
      }
      results[index] = mapping === null ? { unitId: unit.id, outcome: "failed" } : { unitId: unit.id, outcome: "done", mapping };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, units.length)) }, worker));
  return results;
}

// The mapping and the coverage of a job. The mapping joins the units that are done. The pages of a failed unit show
// as not covered.
export function joinUnits(slice: { coverage: readonly CoverageEntry[] }, results: readonly UnitResult[]): { mapping: Mapping; coverage: PageCoverage[] } {
  const done = results.flatMap((result) => (result.outcome === "done" ? [{ unitId: result.unitId, mapping: result.mapping }] : []));
  const outcomes = new Map(results.map((result) => [result.unitId, result.outcome] as const));
  return { mapping: done.length === 0 ? { facts: [], dispositions: [] } : mergeUnitMappings(done), coverage: coverageOf(slice.coverage, outcomes) };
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
// ids of two units never meet. Each unit sees the whole submission, so units often give the same fact. A fact is the
// same fact in two units when it has the same quote and the same value, with no regard to case or white space. The
// n-th such fact of one unit matches the n-th of another, so two facts of one unit stay apart. The fact keeps the id
// of its first unit.
//
// Merged units can give one fact more than one disposition. Nic asked on 2026-11-27 for a rule. The spec gives one
// for the states (The evidence contract): "not mapped" says that no question of the context takes the fact, and a
// unit sees only its own pages. So the rule is an order of the states:
// 1. "mapped" and "needs clarification" name a destination. They win over the other states.
// 2. "replaced" wins over "not mapped" and "not relevant": a later fact replaces the fact in every unit.
// 3. "not mapped" wins over "not relevant": a unit says that the fact belongs to the quote.
// In the first group, the same destination and value is kept once. A question, part, or cell destination wins over a
// cover or client destination with the same value, because a unit gives a cover or client destination when its own
// pages do not ask the question. Two other dispositions of the first group are both kept: checkMapping reports more
// than one disposition for the fact, and the issue blocks Confirm. In the other groups the first disposition is kept.
export function mergeUnitMappings(results: readonly { unitId: string; mapping: Mapping }[]): Mapping {
  if (results.length === 1) return results[0]!.mapping;
  const facts: Mapping["facts"] = [];
  // The merged id of each fact key, and the dispositions of each merged id in unit order.
  const mergedIds = new Map<string, string>();
  const byFact = new Map<string, Disposition[]>();
  const orphans: Disposition[] = [];
  const order: string[] = [];
  for (const { unitId, mapping } of results) {
    const prefixed = (id: string) => `${unitId}.${id}`;
    const local = new Map<string, string>();
    const seen = new Map<string, number>();
    for (const fact of mapping.facts) {
      const base = `${foldOptionText(fact.quote)}\u0000${foldOptionText(fact.value)}`;
      const nth = seen.get(base) ?? 0;
      seen.set(base, nth + 1);
      const key = `${base}\u0000${nth}`;
      let id = mergedIds.get(key);
      if (id === undefined) {
        id = prefixed(fact.id);
        mergedIds.set(key, id);
        facts.push({ ...fact, id });
        order.push(id);
        byFact.set(id, []);
      }
      if (!local.has(fact.id)) local.set(fact.id, id);
    }
    const idOf = (id: string) => local.get(id) ?? prefixed(id);
    for (const disposition of mapping.dispositions) {
      const factId = idOf(disposition.factId);
      const merged: Disposition = disposition.state === "replaced" ? { ...disposition, factId, replacedBy: idOf(disposition.replacedBy) } : { ...disposition, factId };
      const list = byFact.get(factId);
      if (list === undefined) orphans.push(merged);
      else list.push(merged);
    }
  }
  const dispositions: Disposition[] = [];
  for (const id of order) dispositions.push(...chooseDispositions(byFact.get(id) ?? []));
  return { facts, dispositions: [...dispositions, ...orphans] };
}

function foldOptionText(text: string): string {
  return upper(foldWhiteSpace(text));
}

const RANK: Record<Disposition["state"], number> = { mapped: 0, "needs clarification": 0, replaced: 1, "not mapped": 2, "not relevant": 3 };

function isFallback(destination: Destination): boolean {
  return destination.kind === "cover" || destination.kind === "client";
}

// The key of a destination, with no regard to case.
function destinationKey(destination: Destination): string {
  return upper(JSON.stringify(Object.keys(destination).sort().map((key) => [key, (destination as Record<string, unknown>)[key]])));
}

function valueKey(value: Extract<Disposition, { state: "mapped" }>["value"]): string {
  if (typeof value === "string") return foldOptionText(value);
  return JSON.stringify(Object.keys(value).map((key) => [upper(key), foldOptionText(value[key]!)]).sort());
}

// The dispositions of one merged fact, by the order of the states in mergeUnitMappings.
function chooseDispositions(all: readonly Disposition[]): Disposition[] {
  if (all.length <= 1) return [...all];
  const best = Math.min(...all.map((disposition) => RANK[disposition.state]));
  const top = all.filter((disposition) => RANK[disposition.state] === best);
  if (best !== 0) return [top[0]!];
  const kept: Disposition[] = [];
  const same = (a: Disposition, b: Disposition) => {
    if (a.state === "mapped" && b.state === "mapped") return destinationKey(a.destination) === destinationKey(b.destination) && valueKey(a.value) === valueKey(b.value);
    if (a.state === "needs clarification" && b.state === "needs clarification") {
      return a.destination !== undefined && b.destination !== undefined && destinationKey(a.destination) === destinationKey(b.destination);
    }
    return false;
  };
  for (const disposition of top) if (!kept.some((other) => same(other, disposition))) kept.push(disposition);
  // A cover or client destination gives way to a question, part, or cell destination with the same value.
  return kept.filter(
    (disposition) =>
      !(
        disposition.state === "mapped" &&
        isFallback(disposition.destination) &&
        kept.some((other) => other !== disposition && other.state === "mapped" && !isFallback(other.destination) && valueKey(other.value) === valueKey(disposition.value))
      ),
  );
}
