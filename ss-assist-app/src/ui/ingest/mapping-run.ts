import type { FetchLike } from "../../client/auth";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { parseUnitReply } from "../../domain/ingest/extraction";
import { quoteMatcher, quotePieces, readFactQuote, type Disposition, type Fact, type Mapping } from "../../domain/ingest/facts";
import { curatedContext } from "../../domain/ingest/mapping-context";
import { resolveDecisions, wantsClef, type ClefProposal, type ClefRefusal, type Decision } from "../../domain/ingest/resolve";
import { isPlaceholder, setBehaviour, type QuoteType } from "../../domain/ingest/set-behaviour";
import { joinUnits, sliceForModel, UNIT_MAX_QUESTIONS, UNIT_PARALLEL_LIMIT, unknownIdDrops, type CoverageEntry, type PageCoverage, type Unit, type UnitResult } from "../../domain/ingest/units";
import type { QuestionSet } from "../../domain/question-set/types";
import { ACT_ROUTE } from "../useLoop";

// The model mapping of a submission (slice 5 Task 11). Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, the
// decisions of 2026-11-27.
// 1. extract-facts: the act route gets the submission alone and gives the facts with the ids that code gives.
// 2. Code builds the curated context of the set, with no never-show page or question, and slices it into units.
// 3. map-submission: one call for each unit, at most UNIT_PARALLEL_LIMIT at one time. joinUnits joins the units. A unit
//    that failed leaves its pages not covered.
// 4. choose-option: one Clef call for each misfit and gate that wants Clef. A long list gets no call.
// The submission, the facts, and the lookup rows stay in memory. Each act body goes to the Worker for one request.
// Nothing here logs or stores a value.

// The window of GLM 5.3 in tokens. MODEL_WINDOW_TOKENS of src/worker/routes/act.ts has the same value, and a test ties
// the two. The UI does not import the Worker code.
export const MODEL_WINDOW_TOKENS = 1_048_576;

export const MAPPING_TEXT = {
  extractFailed:
    "The model did not read the facts of the submission, so the review did not open. Remove the submission and drop it again, or answer the required questions by hand.",
  tooLarge: "The submission and the question set are too large for the model, so the review did not open. Answer the required questions by hand.",
  noFacts:
    "The model found no facts in the submission, so the review did not open. Remove the submission and drop it again, or answer the required questions by hand.",
  clefFailed: "The Clef call failed, so this decision has no proposal.",
} as const;

// Why code refused the option of Clef, in fixed text (resolve.ts, checkClef).
export const CLEF_REFUSED_TEXT: Readonly<Record<ClefRefusal, string>> = {
  "not-in-list": "Clef gave an option that is not in the list, so Assist shows no proposal.",
  placeholder: "Clef chose the select prompt, which is not an answer, so Assist shows no proposal.",
  "bad-score": "Clef gave a score that Assist cannot read, so Assist shows no proposal.",
  "no-option-list": "The question has no option list, so Assist shows no proposal of Clef.",
};

// Why a unit call failed. The kind comes from the HTTP status and the error code of the act route only, never from the
// platform text or the model text.
// - unavailable: the model timed out, or the platform was not available.
// - rate-limited: 429.
// - bad-reply: the model reply did not parse.
// - too-large: 413. The unit is too large for one model call.
// - session-ended: 401.
// - forbidden: 403.
// - failed: any other kind, and a call that gave no response.
export type UnitFailureKind = "unavailable" | "rate-limited" | "bad-reply" | "too-large" | "session-ended" | "forbidden" | "failed";

// durationMs is the duration of the model call when the route gave one, else the time that the browser measured.
export type UnitFailure = { kind: UnitFailureKind; durationMs: number };

// A fact that code dropped because its quote is not in the submission: its quote, joined from its pieces, its value,
// and its label when the model gave one. The note of dropped facts shows it as information only (Task 9j). It stays in
// memory only.
export type DroppedFact = { quote: string; value: string; label?: string };

// One model call of the job, for the method badges. label is fixed text with names of the set only. dropped is the
// count of dropped facts. droppedFacts lists each dropped fact that has a quote and a value.
export type MappingCall =
  | { kind: "extract"; model: string; task: "extract-facts"; durationMs: number; facts: number; dropped: number; droppedFacts: DroppedFact[] }
  | { kind: "unit"; unitId: string; number: number; pageIds: string[]; model: string | null; task: "map-submission"; durationMs: number | null; failure: UnitFailure | null }
  | { kind: "clef"; key: string; name: string; model: string; task: "choose-option"; durationMs: number };

export type MappingResult = {
  mapping: Mapping;
  coverage: PageCoverage[];
  clef: Map<string, ClefProposal>;
  // The decision keys whose Clef call failed.
  clefFailed: Set<string>;
  calls: MappingCall[];
  // The titles of the pages, by page id, for the coverage.
  titles: Map<string, string>;
  // What a retry of one unit needs. It stays in memory only.
  units?: UnitRun;
};

// The units of a job and the result of each, so that a retry of one unit can join the units again.
export type UnitRun = {
  job: UnitJob;
  facts: Fact[];
  slice: { units: Unit[]; coverage: CoverageEntry[] };
  results: UnitResult[];
  neverShownPages: string[];
};

export type MappingOutcome = { ok: true; result: MappingResult } | { ok: false; text: string };

export type MappingProgress = { step: "extract" } | { step: "units"; done: number; total: number } | { step: "clef"; done: number; total: number };

export type MappingInput = {
  send: FetchLike;
  submission: string;
  set: QuestionSet;
  quoteType: QuoteType;
  // The defaults of the body, as quoteAnswers gives them with no answer of the person.
  defaults: Readonly<Record<string, string>>;
  // The options of each data lookup that the browser read, by lookup id.
  lookups: ReadonlyMap<string, readonly string[]>;
  onProgress: (progress: MappingProgress) => void;
  // False after the person removed the submission, or the session changed. The job then sends no more calls.
  current: () => boolean;
  // Aborted when the person removes the submission, opens another scheme, or drops a new one. It stops the calls in
  // flight.
  signal: AbortSignal;
  // A unit call gave 401. The caller ends the session, as for the convert route.
  onSessionEnded?: () => void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isModel(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

// One act call. The body goes out once, with no token. The reply holds the status, and the JSON body or undefined.
// Null when the call gave no response.
export type ActReply = { status: number; body: unknown };

export async function sendAct(send: FetchLike, body: Record<string, unknown>, signal: AbortSignal): Promise<ActReply | null> {
  if (signal.aborted) return null;
  try {
    const response = await send(ACT_ROUTE, {
      signal,
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.text()) as unknown;
    } catch {
      parsed = undefined;
    }
    return { status: response.status, body: parsed };
  } catch {
    return null;
  }
}

// One act call. Any status but 200, or a body that is not JSON, gives null.
async function postAct(send: FetchLike, body: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const reply = await sendAct(send, body, signal);
  return reply === null || reply.status !== 200 ? null : reply.body;
}

// The failure kind of an act reply that is not a readable mapping. Only the status and the error code count.
function failureKind(reply: ActReply | null): UnitFailureKind {
  if (reply === null) return "failed";
  if (reply.status === 200) return "bad-reply";
  if (reply.status === 401) return "session-ended";
  if (reply.status === 403) return "forbidden";
  if (reply.status === 413) return "too-large";
  if (reply.status === 429) return "rate-limited";
  const code = isObject(reply.body) ? reply.body.error : undefined;
  if (code === "unavailable" || code === "rate-limited" || code === "bad-reply") return code;
  return "failed";
}

const FACT_ID = /^fact-[1-9]\d*$/;

// A drop of the route as a line of the note: only a drop with a quote and a value. A label that is not text is left out.
function droppedFactOf(item: unknown): DroppedFact | null {
  if (!isObject(item) || typeof item.quote !== "string" || typeof item.value !== "string") return null;
  return typeof item.label === "string" ? { quote: item.quote, value: item.value, label: item.label } : { quote: item.quote, value: item.value };
}

// The reply of extract-facts, read strictly. Code checks each quote again, also each quote piece, and drops a fact whose
// quote is not in the submission. dropped counts each drop of the route and of the browser. droppedFacts lists each one
// with a quote and a value. Null when the reply is not one list of facts.
export function readExtract(body: unknown, submission: string): { facts: Fact[]; dropped: number; droppedFacts: DroppedFact[]; model: string; durationMs: number } | null {
  if (!isObject(body) || !Array.isArray(body.facts) || !Array.isArray(body.dropped) || !isModel(body.model) || !isDuration(body.durationMs)) return null;
  const found = quoteMatcher(submission);
  const ids = new Set<string>();
  const facts: Fact[] = [];
  let dropped = body.dropped.length;
  const droppedFacts = body.dropped.flatMap((item: unknown) => {
    const fact = droppedFactOf(item);
    return fact === null ? [] : [fact];
  });
  for (const item of body.facts) {
    if (!isObject(item)) return null;
    const { id, label, value, quote } = item;
    if (typeof id !== "string" || !FACT_ID.test(id) || ids.has(id)) return null;
    if (typeof label !== "string" || typeof value !== "string" || typeof quote !== "string") return null;
    // Review R1: with pieces, the quote must be the pieces joined, and there are two or more pieces.
    const read = readFactQuote(quote, item.quoteParts);
    if (read === null) return null;
    ids.add(id);
    const fact: Fact = { id, topic: "submission", label, value, source: "submission", ...read };
    if (!found(quotePieces(fact))) {
      dropped += 1;
      // Review N1: with no label from the model, code gave the value or "Fact <n>" as the label (factsFromExtraction).
      // The note shows only a label of the model, so the value does not show twice.
      const codeLabel = label === value || /^Fact [1-9]\d*$/u.test(label);
      droppedFacts.push(codeLabel ? { quote, value } : { quote, value, label });
      continue;
    }
    facts.push(fact);
  }
  return { facts, dropped, droppedFacts, model: body.model, durationMs: body.durationMs };
}

// The reply of map-submission. dispositions is null when the route says that the model reply did not parse, when the
// browser cannot read them again, or when the reply names an id that code did not give (Task 9h): the route reports a
// drop, or a disposition names a fact id or a replacement that is not in factIds. Such a unit fails, so its pages are
// not covered, and no fact of the unit gets a silent "not mapped".
function readUnit(body: unknown, factIds: ReadonlySet<string>): { dispositions: Disposition[] | null; model: string; durationMs: number } | null {
  if (!isObject(body) || !isModel(body.model) || !isDuration(body.durationMs)) return null;
  if (body.dispositions === null) return { dispositions: null, model: body.model, durationMs: body.durationMs };
  const parsed = parseUnitReply({ dispositions: body.dispositions });
  const dropped = Array.isArray(body.dropped) && body.dropped.length > 0;
  if (!parsed.ok || dropped || unknownIdDrops(parsed.dispositions, factIds).length > 0) return { dispositions: null, model: body.model, durationMs: body.durationMs };
  return { dispositions: parsed.dispositions, model: body.model, durationMs: body.durationMs };
}

// The reply of choose-option. resolveDecisions checks that the option is in the list.
function readClef(body: unknown): { proposal: ClefProposal; model: string; durationMs: number } | null {
  if (!isObject(body) || typeof body.option !== "string" || typeof body.score !== "number" || !isModel(body.model) || !isDuration(body.durationMs)) return null;
  return { proposal: { option: body.option, score: body.score }, model: body.model, durationMs: body.durationMs };
}

// The context of the unit calls of a job. A retry of one unit sends the same body.
export type UnitJob = { submission: string; facts: { id: string; label: string; value: string; quote: string }[] };

// One map-submission call for one unit. number is the unit's place in the job, from 1.
export async function mapUnit(send: FetchLike, signal: AbortSignal, job: UnitJob, unit: Unit, number: number): Promise<{ result: UnitResult; call: MappingCall }> {
  const started = performance.now();
  const reply = await sendAct(send, { task: "map-submission", submission: job.submission, context: unit.context, facts: job.facts }, signal);
  const measured = Math.max(0, Math.round(performance.now() - started));
  const read = reply !== null && reply.status === 200 ? readUnit(reply.body, new Set(job.facts.map((fact) => fact.id))) : null;
  const base = { kind: "unit" as const, unitId: unit.id, number, pageIds: unit.pageIds, task: "map-submission" as const };
  if (read === null) {
    return { result: { unitId: unit.id, outcome: "failed" }, call: { ...base, model: null, durationMs: null, failure: { kind: failureKind(reply), durationMs: measured } } };
  }
  const { dispositions, model, durationMs } = read;
  if (dispositions === null) {
    return { result: { unitId: unit.id, outcome: "failed" }, call: { ...base, model, durationMs, failure: { kind: "bad-reply", durationMs } } };
  }
  return { result: { unitId: unit.id, outcome: "done", dispositions }, call: { ...base, model, durationMs, failure: null } };
}

// The run with a new result of one unit: joinUnits joins every unit again, so the mapping and the coverage follow. The
// call of the unit replaces its earlier call. The other units and the Clef calls stay as they are.
export function withUnit(run: MappingResult, result: UnitResult, call: MappingCall): MappingResult {
  const units = run.units;
  if (units === undefined) return run;
  const results = units.results.map((item) => (item.unitId === result.unitId ? result : item));
  const joined = joinUnits(units.facts, units.slice, results, units.neverShownPages);
  const calls = run.calls.map((item) => (item.kind === "unit" && item.unitId === result.unitId ? call : item));
  return { ...run, mapping: joined.mapping, coverage: joined.coverage, calls, units: { ...units, results } };
}

// One more map-submission call for one unit of the run, with the body of the first call. Null when the run has no such
// unit.
export async function retryUnit(input: { send: FetchLike; signal: AbortSignal; run: MappingResult; unitId: string }): Promise<{ result: UnitResult; call: MappingCall } | null> {
  const units = input.run.units;
  if (units === undefined) return null;
  const index = units.slice.units.findIndex((unit) => unit.id === input.unitId);
  if (index < 0) return null;
  return mapUnit(input.send, input.signal, units.job, units.slice.units[index]!, index + 1);
}

// Run fn on each item, at most limit at one time.
export async function inPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next]!;
      next += 1;
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

// The Clef input of a decision, or null when one Clef call cannot take it. A placeholder is never an option. The
// evidence of a misfit or a gate is the quotes of its facts, which checkMapping found in the submission. A misfit also
// sends its value (T9e, Nic, 2026-11-27).
export function clefBody(decision: Decision, facts: ReadonlyMap<string, Fact>): Record<string, unknown> | null {
  if (!wantsClef(decision) || decision.control.kind !== "options") return null;
  const options = decision.control.options.filter((option) => !isPlaceholder(option));
  if (options.length < 2) return null;
  const evidence = decision.factIds.flatMap((id) => {
    const fact = facts.get(id);
    return fact === undefined ? [] : [fact.quote];
  });
  if (evidence.length === 0) return null;
  if (decision.kind === "misfit") return { task: "choose-option", kind: "misfit", question: decision.text, value: decision.value, evidence: evidence.join("\n"), options };
  return { task: "choose-option", kind: "gate", question: decision.text, evidence: evidence.join("\n"), options };
}

// One Clef call to make: the decision and the act body that clefBody gave.
export type ClefAsk = { decision: Decision; body: Record<string, unknown> };

export type ClefRun = { clef: Map<string, ClefProposal>; failed: Set<string>; calls: MappingCall[] };

// The Clef calls of a list of decisions, at most UNIT_PARALLEL_LIMIT at one time. runMapping uses it for the decisions
// of the first review, and useIngest for a misfit or a gate that appears later. calls come in the order of asks.
export async function runClef(input: {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  asks: readonly ClefAsk[];
  onDone?: (done: number) => void;
}): Promise<ClefRun> {
  const { send, signal, current, asks } = input;
  const clef = new Map<string, ClefProposal>();
  const failed = new Set<string>();
  const made = new Map<string, MappingCall>();
  let done = 0;
  await inPool(asks, UNIT_PARALLEL_LIMIT, async ({ decision, body }) => {
    if (!current()) return;
    const reply = readClef(await postAct(send, body, signal));
    if (reply === null) failed.add(decision.key);
    else {
      clef.set(decision.key, reply.proposal);
      made.set(decision.key, { kind: "clef", key: decision.key, name: decision.name, model: reply.model, task: "choose-option", durationMs: reply.durationMs });
    }
    done += 1;
    if (current()) input.onDone?.(done);
  });
  const calls = asks.flatMap(({ decision }) => {
    const call = made.get(decision.key);
    return call === undefined ? [] : [call];
  });
  return { clef, failed, calls };
}

export async function runMapping(input: MappingInput): Promise<MappingOutcome | null> {
  const { send, submission, set, quoteType, lookups, onProgress, current } = input;
  const calls: MappingCall[] = [];

  onProgress({ step: "extract" });
  const extractBody = await postAct(send, { task: "extract-facts", submission }, input.signal);
  if (!current()) return null;
  const extract = readExtract(extractBody, submission);
  if (extract === null) return { ok: false, text: MAPPING_TEXT.extractFailed };
  const { facts } = extract;
  // No fact gives no mapping. No unit call goes out.
  if (facts.length === 0) return { ok: false, text: MAPPING_TEXT.noFacts };
  calls.push({ kind: "extract", model: extract.model, task: "extract-facts", durationMs: extract.durationMs, facts: facts.length, dropped: extract.dropped, droppedFacts: extract.droppedFacts });

  const behaviour = setBehaviour(set, quoteType);
  const titles = new Map(behaviour.pages.map((page) => [page.pageId, page.title?.trim() || page.pageId]));
  const curated = curatedContext(behaviour, lookups);
  const slice = sliceForModel(curated.context, submission, MODEL_WINDOW_TOKENS, UNIT_MAX_QUESTIONS, facts);
  if (!slice.ok) return { ok: false, text: MAPPING_TEXT.tooLarge };

  const job: UnitJob = { submission, facts: facts.map(({ id, label, value, quote }) => ({ id, label, value, quote })) };
  const results = new Map<string, UnitResult>();
  const unitCalls = new Map<string, MappingCall>();
  let unitsDone = 0;
  onProgress({ step: "units", done: 0, total: slice.units.length });
  await inPool(slice.units, UNIT_PARALLEL_LIMIT, async (unit: Unit) => {
    if (!current()) return;
    const number = slice.units.indexOf(unit) + 1;
    const { result, call } = await mapUnit(send, input.signal, job, unit, number);
    if (call.kind === "unit" && call.failure?.kind === "session-ended" && current()) input.onSessionEnded?.();
    results.set(unit.id, result);
    unitCalls.set(unit.id, call);
    unitsDone += 1;
    if (current()) onProgress({ step: "units", done: unitsDone, total: slice.units.length });
  });
  if (!current()) return null;
  for (const unit of slice.units) calls.push(unitCalls.get(unit.id)!);
  const unitResults = slice.units.map((unit) => results.get(unit.id)!);
  const joined = joinUnits(facts, slice, unitResults, curated.neverShown.pages);
  const units: UnitRun = { job, facts, slice: { units: slice.units, coverage: slice.coverage }, results: unitResults, neverShownPages: [...curated.neverShown.pages] };

  // The decisions as the review first shows them: the defaults, and no answer of the person.
  const checked = checkMapping(joined.mapping, submission, set, quoteType, { defaults: input.defaults, answers: {}, lookups });
  const decisions = resolveDecisions(checked, set, quoteType, {});
  const byId = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const asks = decisions.flatMap((decision) => {
    const body = clefBody(decision, byId);
    return body === null ? [] : [{ decision, body }];
  });
  if (asks.length > 0) onProgress({ step: "clef", done: 0, total: asks.length });
  const clefRun = await runClef({
    send,
    signal: input.signal,
    current,
    asks,
    onDone: (done) => onProgress({ step: "clef", done, total: asks.length }),
  });
  if (!current()) return null;
  calls.push(...clefRun.calls);
  const { clef, failed: clefFailed } = clefRun;
  return { ok: true, result: { mapping: joined.mapping, coverage: joined.coverage, clef, clefFailed, calls, titles, units } };
}
