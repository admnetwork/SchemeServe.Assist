import type { FetchLike } from "../../client/auth";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { parseUnitReply } from "../../domain/ingest/extraction";
import { mergeSameFacts, quoteMatcher, quotePieces, readFactQuote, type Disposition, type Fact, type Mapping } from "../../domain/ingest/facts";
import { curatedContext } from "../../domain/ingest/mapping-context";
import { resolveDecisions, wantsClef, type ClefProposal, type ClefRefusal, type Decision } from "../../domain/ingest/resolve";
import { isPlaceholder, setBehaviour, type QuoteType } from "../../domain/ingest/set-behaviour";
import { joinUnits, sliceForModel, UNIT_MAX_QUESTIONS, UNIT_PARALLEL_LIMIT, unknownIdDrops, type CoverageEntry, type PageCoverage, type Unit, type UnitResult } from "../../domain/ingest/units";
import type { QuestionSet } from "../../domain/question-set/types";
import { ACT_ROUTE } from "../../domain/act-stream";

// The model mapping of a submission (slice 5 Task 11). Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, the
// decisions of 2026-11-27.
// 1. extract-facts: the act route gets the submission alone and gives the facts with the ids that code gives.
// 2. Code builds the curated context of the set, with no never-show page or question, and slices it into units.
// 3. map-submission: one call for each unit, at most UNIT_PARALLEL_LIMIT at one time. joinUnits joins the units. A unit
//    that failed leaves its pages not covered. A unit call that failed with a kind of UNIT_RETRY_KINDS gets one more call
//    after a wait (Task 9o, Nic, 2026-11-29). The model adapter does not retry. The extract-facts call gets no retry.
// 4. choose-option: one Clef call for each misfit and gate that wants Clef. A long list gets no call here.
//    With "Use real data", its values go to the model with the full list (list-run.ts, slice 13 Task 49).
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
  // Task 18d: a new drop of a PDF whose form field values Assist read gives the same text.
  noFactsFromFields: (count: number) =>
    `The model found no facts in the submission, so the review did not open. Assist read ${count} form field ${count === 1 ? "value" : "values"} of the PDF, so a new drop of the same file gives the same text. Answer the required questions by hand.`,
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
// - unavailable: the model timed out, or the platform was not available. Also a 502, 503, or 504 with no error code of
//   the route.
// - rate-limited: 429.
// - bad-reply: the model reply did not parse.
// - too-large: 413. The unit is too large for one model call.
// - session-ended: 401.
// - forbidden: 403.
// - failed: any other kind, and a call that gave no response.
export type UnitFailureKind = "unavailable" | "rate-limited" | "bad-reply" | "too-large" | "session-ended" | "forbidden" | "failed";

// durationMs is the duration of the model call when the route gave one, else the time that the browser measured.
// code is the Workers AI error code that the act route gave, as a number only (Task 9o).
export type UnitFailure = { kind: UnitFailureKind; durationMs: number; code?: number };

// The kinds that a second call with the same body may fix. A too-large unit, 403, and 401 fail again.
export const UNIT_RETRY_KINDS: ReadonlySet<UnitFailureKind> = new Set(["unavailable", "rate-limited", "bad-reply", "failed"]);

// The waits before the automatic retry of a unit (Task 9o). The first retry of a job waits firstDelayMs. Each later retry
// of the same job waits stepMs more, so that the units of a batch that failed together do not call again at the same
// moment. The steps stop at maxSteps, so no unit waits more than 15 s.
export type RetryWaits = { firstDelayMs: number; stepMs: number; maxSteps?: number };

export const UNIT_RETRY: Readonly<Required<RetryWaits>> = Object.freeze({ firstDelayMs: 5_000, stepMs: 2_000, maxSteps: 5 });

// The wait before the retry of a job that already made `retries` retries.
export function retryWait(waits: RetryWaits, retries: number): number {
  return waits.firstDelayMs + waits.stepMs * Math.min(retries, waits.maxSteps ?? UNIT_RETRY.maxSteps);
}

// A fact that code dropped because its quote is not in the submission: its quote, joined from its pieces, its value,
// and its label when the model gave one. The note of dropped facts shows it as information only (Task 9j). It stays in
// memory only.
export type DroppedFact = { quote: string; value: string; label?: string };

// A fact whose wrong characters code corrected (2026-12-02): the quote of the model, the repaired quote, and the repaired
// label when the model gave one. The review shows it as information only. It stays in memory only.
export type RepairedFact = { before: string; after: string; label?: string };

// The reason that code dropped a quote of the model (Task 35): the quote check of the Worker, or the quote check of the
// browser. Both drop a fact whose quote is not in the submission.
export type DropReason = "worker-check" | "browser-check";
export type DropCount = { reason: DropReason; count: number };

// One model call of the job, for the method badges. label is fixed text with names of the set only. dropped is the
// count of dropped facts. droppedFacts lists each dropped fact that has a quote and a value. merged is the count of the
// copies of a fact that code removed (Task 9ad). drops gives the count of dropped facts by reason (Task 35). repairedFacts lists each fact whose wrong characters code corrected, and
// repaired is the count of the texts of a unit reply that code repaired. Each is absent when code repaired nothing.
export type MappingCall =
  | { kind: "extract"; model: string; task: "extract-facts"; durationMs: number; facts: number; dropped: number; merged: number; drops: DropCount[]; droppedFacts: DroppedFact[]; repairedFacts?: RepairedFact[] }
  | {
      kind: "unit";
      unitId: string;
      number: number;
      pageIds: string[];
      model: string | null;
      task: "map-submission";
      durationMs: number | null;
      failure: UnitFailure | null;
      // The failure of the first call, when the job called the unit a second time (Task 9o). The other fields are of the
      // second call.
      firstFailure?: UnitFailure;
      repaired?: number;
    }
  | { kind: "clef"; key: string; name: string; model: string; task: "choose-option"; durationMs: number }
  // One call with a full list (list-run.ts). values and options are counts.
  | { kind: "list"; number: number; model: string; task: "match-options"; durationMs: number; values: number; options: number };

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

// retrying lists the numbers of the units that wait for a retry or whose retry runs. It is absent when no unit does.
export type MappingProgress =
  | { step: "extract" }
  | { step: "units"; done: number; total: number; retrying?: number[]; units: UnitProgress[] }
  // units keeps the last state of each unit, so that a failed one stays in view.
  | { step: "clef"; done: number; total: number; units: UnitProgress[] };

// The state of one unit (N2 of slice 19). "retrying" is the wait before the second call, and that call. pages holds the titles of its pages.
export type UnitState = "waiting" | "running" | "retrying" | "done" | "failed";
export type UnitProgress = { number: number; pages: string[]; state: UnitState };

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
  // The waits before the retry of a unit. UNIT_RETRY when absent. A test can give shorter waits.
  retryWaits?: RetryWaits;
  // The facts whose decisions get no Clef call (slice 13 Task 44): their values are made up, so an option would come from them.
  noClefFor?: (mapping: Mapping) => ReadonlySet<string>;
  // The count of the form field values that Assist read from a PDF (Task 18d), for the message when no fact is found.
  formFieldValues?: number;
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

// The Workers AI code of an act reply: a whole number of 4 digits in the code field, else undefined.
function platformCode(reply: ActReply | null): number | undefined {
  const code = reply !== null && isObject(reply.body) ? reply.body.code : undefined;
  return typeof code === "number" && Number.isInteger(code) && code >= 1000 && code <= 9999 ? code : undefined;
}

// The failure of an act reply that is not a readable mapping, with the Workers AI code when the route gave one.
export function failureOf(reply: ActReply | null, durationMs: number): UnitFailure {
  const code = platformCode(reply);
  return code === undefined ? { kind: failureKind(reply), durationMs } : { kind: failureKind(reply), durationMs, code };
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
  // A gateway status with no error code of the route: wrangler, the platform, or a proxy answered, not the act route.
  // Nic's labs run (2026-11-29) got 503 this way.
  if (code === undefined && (reply.status === 502 || reply.status === 503 || reply.status === 504)) return "unavailable";
  return "failed";
}

const FACT_ID = /^fact-[1-9]\d*$/;

// A drop of the route as a line of the note: only a drop with a quote and a value. A label that is not text is left out.
function droppedFactOf(item: unknown): DroppedFact | null {
  if (!isObject(item) || typeof item.quote !== "string" || typeof item.value !== "string") return null;
  return typeof item.label === "string" ? { quote: item.quote, value: item.value, label: item.label } : { quote: item.quote, value: item.value };
}

// A count of repaired texts from the route: a whole number from 0, else 0.
function repairedOf(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

// The repaired facts of the route. An item that is not a repair with text before and after is left out.
function repairedFactsOf(value: unknown): RepairedFact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!isObject(item) || typeof item.before !== "string" || typeof item.after !== "string") return [];
    return [typeof item.label === "string" ? { before: item.before, after: item.after, label: item.label } : { before: item.before, after: item.after }];
  });
}

// The repaired facts of the extract call. Empty when code repaired none.
export function repairedFacts(calls: readonly MappingCall[]): RepairedFact[] {
  return calls.flatMap((call) => (call.kind === "extract" ? (call.repairedFacts ?? []) : []));
}

// The count of the texts of the model replies whose wrong characters code corrected (2026-12-02): each repaired fact, and
// each repaired text of a unit reply that code used.
export function repairedTexts(calls: readonly MappingCall[]): number {
  return repairedFacts(calls).length + calls.reduce((sum, call) => sum + (call.kind === "unit" ? (call.repaired ?? 0) : 0), 0);
}

// The line of the review for repaired texts. Null when code repaired no text.
export function repairedText(calls: readonly MappingCall[]): string | null {
  const count = repairedTexts(calls);
  if (count === 0) return null;
  return `Assist corrected wrong characters in ${count} ${count === 1 ? "text" : "texts"} in the model replies.`;
}

// The reply of extract-facts, read strictly. Code checks each quote again, also each quote piece, and drops a fact whose
// quote is not in the submission. dropped counts each drop of the route and of the browser, and drops counts them by
// reason. droppedFacts lists each one with a quote and a value. Code keeps one fact of each set of copies
// (mergeSameFacts). Null when the reply is not one list of facts. repairedFacts lists each fact whose wrong characters the route
// repaired.
export function readExtract(
  body: unknown,
  submission: string,
): { facts: Fact[]; dropped: number; merged: number; drops: DropCount[]; droppedFacts: DroppedFact[]; repairedFacts: RepairedFact[]; model: string; durationMs: number } | null {
  if (!isObject(body) || !Array.isArray(body.facts) || !Array.isArray(body.dropped) || !isModel(body.model) || !isDuration(body.durationMs)) return null;
  const found = quoteMatcher(submission);
  const ids = new Set<string>();
  const facts: Fact[] = [];
  const workerDrops = body.dropped.length;
  let browserDrops = 0;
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
      browserDrops += 1;
      // Review N1: with no label from the model, code gave the value or "Fact <n>" as the label (factsFromExtraction).
      // The note shows only a label of the model, so the value does not show twice.
      const codeLabel = label === value || /^Fact [1-9]\d*$/u.test(label);
      droppedFacts.push(codeLabel ? { quote, value } : { quote, value, label });
      continue;
    }
    facts.push(fact);
  }
  // Task 9ad: a copy of a fact goes before the units map the facts, so no disposition names it. A copy is no drop.
  const kept = mergeSameFacts(facts, submission);
  const drops: DropCount[] = [
    { reason: "worker-check", count: workerDrops },
    { reason: "browser-check", count: browserDrops },
  ];
  return { facts: kept, dropped: workerDrops + browserDrops, merged: facts.length - kept.length, drops, droppedFacts, repairedFacts: repairedFactsOf(body.repaired), model: body.model, durationMs: body.durationMs };
}

// The reply of map-submission. dispositions is null when the route says that the model reply did not parse, when the
// browser cannot read them again, or when the reply names an id that code did not give (Task 9h): the route reports a
// drop, or a disposition names a fact id or a replacement that is not in factIds. Such a unit fails, so its pages are
// not covered, and no fact of the unit gets a silent "not mapped".
function readUnit(body: unknown, factIds: ReadonlySet<string>): { dispositions: Disposition[] | null; repaired: number; model: string; durationMs: number } | null {
  if (!isObject(body) || !isModel(body.model) || !isDuration(body.durationMs)) return null;
  if (body.dispositions === null) return { dispositions: null, repaired: 0, model: body.model, durationMs: body.durationMs };
  // Review N2: the route repaired the text already, so this read repairs nothing.
  const parsed = parseUnitReply({ dispositions: body.dispositions }, { repair: false });
  const dropped = Array.isArray(body.dropped) && body.dropped.length > 0;
  if (!parsed.ok || dropped || unknownIdDrops(parsed.dispositions, factIds).length > 0) return { dispositions: null, repaired: 0, model: body.model, durationMs: body.durationMs };
  // Review N1: only a reply that code uses counts its repaired texts.
  return { dispositions: parsed.dispositions, repaired: repairedOf(body.repaired), model: body.model, durationMs: body.durationMs };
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
    return { result: { unitId: unit.id, outcome: "failed" }, call: { ...base, model: null, durationMs: null, failure: failureOf(reply, measured) } };
  }
  const { dispositions, model, durationMs } = read;
  const repaired = read.repaired > 0 ? { repaired: read.repaired } : {};
  if (dispositions === null) {
    return { result: { unitId: unit.id, outcome: "failed" }, call: { ...base, model, durationMs, failure: { kind: "bad-reply", durationMs } } };
  }
  return { result: { unitId: unit.id, outcome: "done", dispositions }, call: { ...base, model, durationMs, failure: null, ...repaired } };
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

// Wait ms, or less when the signal aborts. Never rejects.
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

export type UnitsInput = {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  job: UnitJob;
  units: readonly Unit[];
  // The titles of the pages, by page id, for the progress. A page with no title shows its id.
  titles?: ReadonlyMap<string, string>;
  onProgress: (progress: MappingProgress) => void;
  onSessionEnded?: () => void;
  // UNIT_RETRY when absent.
  retryWaits?: RetryWaits;
};

// One call for each unit, at most UNIT_PARALLEL_LIMIT at one time, and at most one more call for a unit. again says whether
// the first result needs that call: "wait" first waits, so that units that failed together do not call again at one moment,
// and "now" does not wait. The second call keeps the place of the unit in the pool, so it counts in the limit. An abort ends
// the wait at once, and no second call goes out. A unit that the run did not call, because it stopped, has no result.
export async function callUnits<U, R>(input: {
  units: readonly U[];
  signal: AbortSignal;
  current: () => boolean;
  // UNIT_RETRY when absent.
  retryWaits?: RetryWaits;
  // first is the result of the first call, in the second call only.
  call: (unit: U, index: number, first: R | null) => Promise<R>;
  again: (result: R) => "wait" | "now" | null;
  onAgain?: (index: number, first: R) => void;
  onDone?: (index: number, result: R) => void;
}): Promise<(R | undefined)[]> {
  const { units, signal, current } = input;
  const results: (R | undefined)[] = units.map(() => undefined);
  let retries = 0;
  await inPool([...units.keys()], UNIT_PARALLEL_LIMIT, async (index) => {
    if (!current()) return;
    const unit = units[index]!;
    let result = await input.call(unit, index, null);
    const next = input.again(result);
    if (next !== null && current() && !signal.aborted) {
      const delay = retryWait(input.retryWaits ?? UNIT_RETRY, retries);
      if (next === "wait") retries += 1;
      input.onAgain?.(index, result);
      if (next === "wait") await wait(delay, signal);
      if (current() && !signal.aborted) result = await input.call(unit, index, result);
    }
    results[index] = result;
    input.onDone?.(index, result);
  });
  return results;
}

// The map-submission calls of a job. A call that failed with a kind of UNIT_RETRY_KINDS gets one more call after a wait
// (Task 9o). results and calls come in the order of units. A unit that the job did not call has no entry.
export async function mapUnits(input: UnitsInput): Promise<{ results: UnitResult[]; calls: MappingCall[] }> {
  const { send, signal, current, job, units, retryWaits } = input;
  const states: UnitState[] = units.map(() => "waiting");
  const report = () => {
    const rows = units.map(({ pageIds }, index): UnitProgress => ({ number: index + 1, pages: pageIds.map((id) => input.titles?.get(id) ?? id), state: states[index]! }));
    const retrying = rows.filter(({ state }) => state === "retrying").map(({ number }) => number);
    const done = states.filter((state) => state === "done" || state === "failed").length;
    input.onProgress({ step: "units", done, total: units.length, ...(retrying.length === 0 ? {} : { retrying }), units: rows });
  };
  const move = (index: number, state: UnitState) => {
    states[index] = state;
    if (current()) report();
  };
  const failureIn = ({ call }: { call: MappingCall }) => (call.kind === "unit" ? call.failure : null);
  report();
  const outcomes = await callUnits<Unit, { result: UnitResult; call: MappingCall }>({
    units,
    signal,
    current,
    retryWaits,
    call: async (unit, index, first) => {
      if (first === null) move(index, "running");
      const outcome = await mapUnit(send, signal, job, unit, index + 1);
      const firstFailure = first === null ? null : failureIn(first);
      return firstFailure !== null && outcome.call.kind === "unit" ? { result: outcome.result, call: { ...outcome.call, firstFailure } } : outcome;
    },
    again: (outcome) => {
      const failure = failureIn(outcome);
      return failure !== null && UNIT_RETRY_KINDS.has(failure.kind) ? "wait" : null;
    },
    onAgain: (index) => move(index, "retrying"),
    onDone: (index, outcome) => {
      if (failureIn(outcome)?.kind === "session-ended" && current()) input.onSessionEnded?.();
      move(index, failureIn(outcome) === null ? "done" : "failed");
    },
  });
  const made = outcomes.filter((outcome) => outcome !== undefined);
  return { results: made.map(({ result }) => result), calls: made.map(({ call }) => call) };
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
  if (facts.length === 0) {
    const fields = input.formFieldValues ?? 0;
    return { ok: false, text: fields > 0 ? MAPPING_TEXT.noFactsFromFields(fields) : MAPPING_TEXT.noFacts };
  }
  calls.push({ kind: "extract", model: extract.model, task: "extract-facts", durationMs: extract.durationMs, facts: facts.length, dropped: extract.dropped, merged: extract.merged, drops: extract.drops, droppedFacts: extract.droppedFacts, ...(extract.repairedFacts.length > 0 ? { repairedFacts: extract.repairedFacts } : {}) });

  const behaviour = setBehaviour(set, quoteType);
  const titles = new Map(behaviour.pages.map((page) => [page.pageId, page.title?.trim() || page.pageId]));
  const curated = curatedContext(behaviour, lookups);
  const slice = sliceForModel(curated.context, submission, MODEL_WINDOW_TOKENS, UNIT_MAX_QUESTIONS, facts);
  if (!slice.ok) return { ok: false, text: MAPPING_TEXT.tooLarge };

  const job: UnitJob = { submission, facts: facts.map(({ id, label, value, quote }) => ({ id, label, value, quote })) };
  let shown: UnitProgress[] = [];
  const onUnits = (progress: MappingProgress) => {
    if (progress.step === "units") shown = progress.units;
    onProgress(progress);
  };
  const mapped = await mapUnits({ send, signal: input.signal, current, job, units: slice.units, titles, onProgress: onUnits, onSessionEnded: input.onSessionEnded, retryWaits: input.retryWaits });
  if (!current()) return null;
  calls.push(...mapped.calls);
  const unitResults = mapped.results;
  const joined = joinUnits(facts, slice, unitResults, curated.neverShown.pages);
  const units: UnitRun = { job, facts, slice: { units: slice.units, coverage: slice.coverage }, results: unitResults, neverShownPages: [...curated.neverShown.pages] };

  // The decisions as the review first shows them: the defaults, and no answer of the person.
  const checked = checkMapping(joined.mapping, submission, set, quoteType, { defaults: input.defaults, answers: {}, lookups });
  const decisions = resolveDecisions(checked, set, quoteType, {});
  const byId = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const noClef = input.noClefFor?.(joined.mapping);
  const asks = decisions.flatMap((decision) => {
    if (noClef !== undefined && decision.factIds.some((id) => noClef.has(id))) return [];
    const body = clefBody(decision, byId);
    return body === null ? [] : [{ decision, body }];
  });
  if (asks.length > 0) onProgress({ step: "clef", done: 0, total: asks.length, units: shown });
  const clefRun = await runClef({
    send,
    signal: input.signal,
    current,
    asks,
    onDone: (done) => onProgress({ step: "clef", done, total: asks.length, units: shown }),
  });
  if (!current()) return null;
  calls.push(...clefRun.calls);
  const { clef, failed: clefFailed } = clefRun;
  return { ok: true, result: { mapping: joined.mapping, coverage: joined.coverage, clef, clefFailed, calls, titles, units } };
}
