// The core of the E1, E3, E4, E5, and E6 runner. eval/run-e1.mjs gives it the real fetch, clock, sleep, and file. A test gives doubles.
// Spec: docs/specs/done/slice-1-domain-library.md, "The run". E5: docs/specs/done/slice-3-rules-view-plan.md, Task 19.
// E6: docs/specs/done/slice-4-case-status-plan.md, Task 15. E3: docs/specs/doing/slice-5-ingestion-and-quotes-plan.md,
// Task 9.
//
// For each configuration and each case, the runner posts { caseId, method, strict } to the eval Worker, at /e1, /e5, or
// /e6. The sets have the same GLM configurations, the same line format, and the same summary format. Only the scorer
// differs. E6 also has the Clef configuration, which runs on the status cases only and gives the status-only score.
// E3 posts to /e3 with the context and the submission of each unit in the body, because its question set is in
// inputs/. It runs the mapping task on each unit, then Clef and Clef-flash on each misfit and gate. With --effort, E3
// sends that reasoning effort on each extract call and each unit, never on a Clef call (T9c, Nic, 2026-11-27).
// - It waits at least intervalMs between the starts of two calls, so it stays under 20 calls a minute. Calls in flight
//   may overlap, up to concurrency calls. E3 runs UNIT_PARALLEL_LIMIT calls at one time. The other sets run one.
// - On a 429 it waits with backoff and tries again, up to maxRetries times. The line records each 429.
// - E4 makes a call one more time when the adapter stopped it because the model gave no sign, as the browser does
//   (src/jobs/build/again-if-silent.ts). Each line has the times of the chunks: firstChunkMs and longestGapMs.
// - Each set makes a call one more time when the eval Worker gives no byte (noAnswerTries). A call has one second try in total.
// - It appends one JSON line for each result as the result arrives.
// - Only a value or a bad-reply is a model result. rate-limited, unavailable, failed, and no-binding are setup or
//   platform errors. The line records them, but the pair is not done, so a resume calls it again.
// - It stops after maxSetupErrors setup errors in a row, for example when the login has expired.
// - Before the first call it compares the prompt hash of eval/prompt.ts with the hash of the lines in the file.
// - It stops when the eval Worker refuses a request or does not answer. The file keeps the lines so far.
// E4 builds one question set (docs/specs/doing/slice-11-build-from-specification-plan.md, Task 18). It posts the plan
// call to /e4, then one call for each section of each page (Task 28), with the scheduler of the product (Task 39). Each section
// gets the names of the sections that it needs, so its body comes from their lines (e4/build.ts). E4 starts only when no other test run is active.
// Progress text holds counts only. It never holds request text or a reply.

import { ACT_ACCEPT, ActNoAnswer, type ModelPhase } from "../src/domain/act-stream";
import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { lookupIds, type DataLookup } from "../src/domain/change/lookups";
import { parseOneChange, type LoadedLookups, type OneChange } from "../src/domain/change/one-change";
import { previousProposal, type PreviousProposal } from "../src/domain/change/context";
import { buildNameIndex, type NameIndex } from "../src/domain/question-set/names";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { isReasoningEffort, REASONING_EFFORTS, type ChunkTimes, type ModelErrorKind, type ReasoningEffort } from "../src/worker/model";
import casesJson from "./e1/cases.json";
import partsJson from "./e1/parts.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { chatPathBody, chatPathHash, chatPathLine, chatPathSummary, type ChatPathLine, type ChatPathSummary } from "./e1/chat";
import { scoreRun, type CaseScore, type E1Case, type E1Reply, type E1Totals } from "./e1/score";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import { scoreRun as scoreE5Run, viewRequestContext, type CaseScore as E5CaseScore, type E5Case, type E5Context, type E5Totals } from "./e5/score";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { e1PromptHash, e3InputHash, e3PromptHash, e4ListWorkerHash, e4InputHash, e4BuildWorkerHash, e4SectionsPromptHash, e5PromptHash, e6PromptHash, PRODUCT_EFFORTS, type E4Efforts } from "./prompt";
import e6CasesJson from "./e6/cases.json";
import { chatCaseLine, chatCaseSummary, type ChatCaseLine, type ChatCaseSummary } from "./e6/chat";
import {
  scoreRun as scoreE6Run,
  scoreStatusRun,
  type CaseScore as E6CaseScore,
  type E6Case,
  type E6Totals,
  type Measure,
  type StatusScore,
} from "./e6/score";
import type { E1CallResult, EvalMethod } from "./worker";
import type { Fact, Mapping } from "../src/domain/ingest/facts";
import { cleanRun } from "./e3/clean";
import { costsOf, measuredAct, seconds, unitsWaitMs, usageOf, type CallUsage, type Costs } from "./measures";
import { curatedContext, namedLookupIds, type MappingContext } from "../src/domain/ingest/mapping-context";
import { longListsOf, matchLongLists } from "../src/domain/ingest/long-lists";
import { lookupOptions, setBehaviour, type QuestionBehaviour, type QuoteType, type SetBehaviour } from "../src/domain/ingest/set-behaviour";
import { joinUnits, sliceForModel, UNIT_MAX_QUESTIONS, UNIT_PARALLEL_LIMIT, unknownIdDrops, type UnitResult } from "../src/domain/ingest/units";
import { factsFromExtraction, parseExtraction, parseUnitReply } from "../src/domain/ingest/extraction";
import type { NeverShown } from "../src/domain/ingest/never-show";
import { upper } from "../src/domain/ingest/rule-match";
import { CHOOSE_OPTION_MAX_OPTIONS, CHOOSE_OPTION_MIN_OPTIONS, type ChooseOptionInput } from "../src/worker/prompts/choose-option";
import { MODEL_WINDOW_TOKENS } from "../src/worker/routes/act";
import e3CasesJson from "./e3/cases.json";
import {
  clefItems,
  scoreClefRun,
  scoreRun as scoreE3Run,
  type CaseScore as E3CaseScore,
  type ClefReply,
  type ClefRunScore,
  type ClefScore,
  type E3Cases,
  type E3Reply,
  type FailedUnit,
  noJoinReports,
  type E3Totals,
} from "./e3/score";
import { refuseOtherRuns } from "./active-runs";
import { MAX_FAILED_CALLS } from "../src/domain/build/spec-correct-loop";
import { specChecklist } from "../src/domain/build/spec-checklist";
import { earlySections } from "../src/domain/build/spec-early-reads";
import { CALLS_IN_FLIGHT, runPool } from "../src/domain/build/spec-schedule";
import { E4_PLAN_ID, E4_SPECS, dividedInput, isFailedFix, listBody, loadE4, nextCorrection, planBody, planOf, runSections, sectionsCalls, summarizeE4, type E4SpecName, type E4Summary, type TimedLine } from "./e4/build";
import { listId, listedSection } from "./e4/list-id";
import { runSuggestions, suggestFileOf, type SuggestRun } from "./e4/suggest";

export { e1PromptHash, e3PromptHash, e5PromptHash, e6PromptHash };

// The evaluation sets that the runner runs. Each one has its path on the eval Worker.
export const EVAL_SETS = ["e1", "e5", "e6", "e3", "e4"] as const;
export type EvalSet = (typeof EVAL_SETS)[number];

export type Configuration = { key: string; method: EvalMethod; strict?: boolean };

// The five configurations. A strict setting of false is sent, so that each line states the setting.
export const CONFIGURATIONS: readonly Configuration[] = [
  { key: "tools:strict-off", method: "tools", strict: false },
  { key: "tools:strict-on", method: "tools", strict: true },
  { key: "response_format:strict-off", method: "response_format", strict: false },
  { key: "response_format:strict-on", method: "response_format", strict: true },
  { key: "json", method: "json" },
];

// The configurations of a run with no --methods. tools with strict on did not finish when a call did not stream
// (docs/model-results.md), so only its name in --methods runs it.
export const DEFAULT_CONFIGURATIONS: readonly Configuration[] = CONFIGURATIONS.filter((config) => config.key !== "tools:strict-on");

// The Clef decision call of E6: one of the 10 target statuses for each status case. Only E6 has it.
export const CLEF_CONFIGURATION: Configuration = { key: "clef", method: "clef" };

// The Clef-flash decision call of E3, on the same items as Clef (docs/specs/doing/model-analysis.md, success
// criterion 4). Only E3 has it.
export const CLEF_FLASH_CONFIGURATION: Configuration = { key: "clef-flash", method: "clef-flash" };

// The E3 default: the method of the act route (response_format with strict on, spec A5), Clef, and Clef-flash.
export const E3_DEFAULT_CONFIGURATIONS: readonly Configuration[] = [
  ...CONFIGURATIONS.filter((config) => config.key === "response_format:strict-on"),
  CLEF_CONFIGURATION,
  CLEF_FLASH_CONFIGURATION,
];

// E4 measures the build of the act route, which has one method for the plan call and the section call.
export const E4_CONFIGURATIONS: readonly Configuration[] = CONFIGURATIONS.filter((config) => config.key === "response_format:strict-on");

function isClef(config: Configuration): boolean {
  return config.method === "clef" || config.method === "clef-flash";
}

// The configurations of a run with no --methods, for each set. E6 runs GLM 5.3 and Clef.
function defaultConfigurations(evalSet: EvalSet): readonly Configuration[] {
  if (evalSet === "e3") return E3_DEFAULT_CONFIGURATIONS;
  if (evalSet === "e4") return E4_CONFIGURATIONS;
  return evalSet === "e6" ? [...DEFAULT_CONFIGURATIONS, CLEF_CONFIGURATION] : DEFAULT_CONFIGURATIONS;
}

export const DEFAULT_BASE_URL = "http://localhost:8790";
export const MIN_INTERVAL_MS = 3000;
export const DEFAULT_MAX_SETUP_ERRORS = 3;

// One line of the results file: the record of the eval Worker, the configuration, the number of 429 answers
// before the result, the number of calls for the pair, and the duration that the eval Worker gave for each call.
// durationMs is the duration of the final call.
export type E1Line = Omit<E1CallResult, "promptHash" | "durationMs" | "model"> & Pick<CallUsage, "cachedPromptTokens" | "reasoningTokens" | "atLimit"> & {
  configuration: string;
  model: string | null;
  promptHash: string | null;
  durationMs: number | null;
  rateLimited: number;
  attempts: number;
  attemptDurationsMs: number[];
  // E4 only: the times of the chunks of each try that the adapter stopped, because the model gave no sign, and that has another try after it.
  silentTries?: Partial<ChunkTimes>[];
  // The times of each try that the adapter stopped because the model repeated itself.
  repeatedTries?: Partial<ChunkTimes>[];
  // The time in milliseconds of each try that got no byte from the eval Worker, not even its working line. It is another cause than a silent
  // model: the connection or wrangler hung. With two of them, or with the last try here, the call failed.
  noAnswerTries?: number[];
  // E3 only: the hash of the inputs of the case of this line (e3CaseHash). --score compares it.
  caseHash?: string;
  // The fixed text of a 400 of the eval Worker (recordRefusals). The Worker made no model call.
  refusal?: string;
};

export type RunOptions = {
  // The effort in the address of each call (E1, E5, and E6).
  effort?: ReasoningEffort;
  baseUrl: string;
  configurations: readonly Configuration[];
  cases: readonly { id: string }[];
  // The lines that the results file holds when the run starts.
  existing: readonly E1Line[];
  // E3 only: the hash of the inputs of the case of a call.
  caseHashOf?: (id: string) => string | undefined;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  // Append one line of text, with its final newline, to the results file.
  append: (text: string) => void | Promise<void>;
  progress: (text: string) => void;
  // The prompt hash of eval/prompt.ts (e1PromptHash). Each line in the file and each answer must have it.
  promptHash: string;
  // E3 only: the hash that the eval Worker gives, which covers the fixed prompt only. Each answer must have it. Each
  // line then holds promptHash, which also covers the inputs of the run (e3InputHash).
  workerHash?: string;
  intervalMs?: number;
  // The number of setup errors in a row after which the run stops.
  maxSetupErrors?: number;
  maxRetries?: number;
  backoffMs?: number;
  // The other fields of the body of a case, such as the context and the submission of an E3 unit. The runner calls it just
  // before the call of the case, with each line so far.
  extraBody?: (caseId: string, lines: readonly E1Line[]) => Record<string, unknown>;
  // E4 sections only: a 400 of the eval Worker gives a line with its text, and the run continues. The model wrote a part of
  // the body, so the 400 is a result of the build. In another set, a 400 is a fault of the runner and stops the run.
  recordRefusals?: boolean;
  // The most calls in flight at one time. Default 1. intervalMs still spaces the starts.
  concurrency?: number;
};

// A record keyed by ModelErrorKind, so the compiler reports a kind that is missing here.
const ERROR_KIND_SET = {
  "rate-limited": true,
  unavailable: true,
  "no-binding": true,
  "bad-reply": true,
  "bad-request": true,
  "too-large": true,
  repeated: true,
  failed: true,
} as const satisfies Record<ModelErrorKind, true>;
const ERROR_KINDS = Object.keys(ERROR_KIND_SET) as readonly ModelErrorKind[];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pairKey(configuration: string, caseId: string): string {
  return `${configuration}\u0000${caseId}`;
}

// A model result is a value or a bad-reply. Any other error is a setup or platform error, not a result of the model.
export function isModelResult(line: { error?: ModelErrorKind }): boolean {
  return line.error === undefined || line.error === "bad-reply";
}

// A pair is done when it has a line with a model result, or a line of a refusal. The same body gets the same refusal.
export function isDone(line: Pick<E1Line, "error" | "refusal">): boolean {
  return isModelResult(line) || line.refusal !== undefined;
}

function donePairs(lines: readonly E1Line[]): Set<string> {
  return new Set(lines.filter(isDone).map((line) => pairKey(line.configuration, line.caseId)));
}

// Read the body of an eval Worker answer for the pair, or throw with fixed text.
function readResult(body: unknown, caseId: string, method: EvalMethod, status: number): E1CallResult {
  const kind = isObject(body) ? ERROR_KINDS.find((item) => item === body.error) : undefined;
  const ok = status === 200 ? isObject(body) && body.error === undefined : kind !== undefined;
  if (!ok || !isObject(body) || body.caseId !== caseId || body.method !== method || typeof body.promptHash !== "string") {
    throw new Error(`The eval Worker answered ${status} with a body that the runner cannot read.`);
  }
  return body as E1CallResult;
}

// The record of the previous proposal of an E1 follow-up case, built as the browser builds it: previousProposal with the
// set, the previous request, and the previous changes of the case (slice 2a Task 9). Undefined for another case.
export function e1Previous(c: E1Case, set: QuestionSet): PreviousProposal | undefined {
  if (c.previous === undefined) return undefined;
  const changes = c.previous.changes.map((item): OneChange => {
    const parsed = parseOneChange(item);
    if (!parsed.ok) throw new Error(`A previous change of ${c.id} does not parse.`);
    return parsed.change;
  });
  return previousProposal(set, c.previous.request, changes);
}

// The other fields of the body of each E1 case: previous for a follow-up case, and nothing for another case.
export function e1ExtraBody(input: Pick<E1Input, "cases" | "set">): (caseId: string) => Record<string, unknown> {
  const records = new Map<string, PreviousProposal>();
  for (const c of input.cases) {
    const previous = e1Previous(c, input.set);
    if (previous !== undefined) records.set(c.id, previous);
  }
  return (caseId) => {
    const previous = records.get(caseId);
    return previous === undefined ? {} : { previous };
  };
}

// The E1 run. A follow-up case sends the record of its previous proposal, unless the options give their own extraBody.
export function runE1(options: RunOptions): Promise<E1Line[]> {
  return runSet("e1", { ...options, extraBody: options.extraBody ?? e1ExtraBody(loadE1()) });
}

// The E5 run. The lines have the format of E1Line.
export function runE5(options: RunOptions): Promise<E1Line[]> {
  return runSet("e5", options);
}

// The E6 run. The lines have the format of E1Line. A Clef line also has confidence.
export function runE6(options: RunOptions): Promise<E1Line[]> {
  return runSet("e6", options);
}

// The reason of a failed fetch. Node puts the real one in cause, such as UND_ERR_BODY_TIMEOUT.
function causeOf(error: unknown): string {
  const { message, cause } = error as { message?: string; cause?: { code?: string; message?: string } };
  return [message, cause?.code ?? cause?.message].filter((part) => part !== undefined).join(", ");
}

// One or more calls of a specification build. The lines have the format of E1Line. The round trip uses it (eval/round-trip/run.ts).
export function runE4Calls(options: RunOptions): Promise<E1Line[]> {
  return runSet("e4", options);
}

async function runSet(evalSet: EvalSet, options: RunOptions): Promise<E1Line[]> {
  const intervalMs = Math.max(options.intervalMs ?? MIN_INTERVAL_MS, MIN_INTERVAL_MS);
  const maxRetries = options.maxRetries ?? 4;
  const backoffMs = options.backoffMs ?? 15_000;
  const maxSetupErrors = options.maxSetupErrors ?? DEFAULT_MAX_SETUP_ERRORS;
  const url = `${options.baseUrl.replace(/\/+$/, "")}/${evalSet}${options.effort === undefined ? "" : `?effort=${options.effort}`}`;
  const lines = [...options.existing];
  const done = donePairs(lines);
  if (lines.some((line) => line.promptHash !== options.promptHash)) {
    throw new Error("The results file holds lines of another prompt hash. Use a new output folder.");
  }
  // E3 has its effort in the hash. E4 has it too, and each kind of its calls has its own. A line of a run before 2026-12-26 has no effort, and its call sent none.
  if (evalSet !== "e3" && evalSet !== "e4" && lines.some((line) => (line.effort ?? undefined) !== options.effort)) {
    throw new Error("The results file holds lines of another effort. Use a new output folder.");
  }
  // The start time of the next call. Each call takes its start before it waits, so calls in flight keep the interval.
  let nextStart: number | undefined;
  let setupErrors = 0;
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));

  const pace = async () => {
    const now = options.now();
    const start = nextStart === undefined ? now : Math.max(now, nextStart);
    nextStart = start + intervalMs;
    if (start > now) await options.sleep(start - now);
  };

  // Null when the eval Worker took the request and gave no byte (ACT_SILENCE_LIMIT_MS).
  const post = async (body: Record<string, unknown>) => {
    const sentAt = Date.now();
    let working = 0;
    let last: ModelPhase | undefined;
    try {
      return await measuredAct(options.fetch, url, { method: "POST", headers: { "Content-Type": "application/json", Accept: ACT_ACCEPT }, body: JSON.stringify(body) }, (phase) => void ((working += 1), (last = phase ?? last)));
    } catch (error) {
      if (error instanceof ActNoAnswer) return null;
      throw new Error(`The eval Worker did not answer at ${options.baseUrl}. Start it with pnpm eval:worker. The cause: ${causeOf(error)}, after ${Math.round((Date.now() - sentAt) / 1000)} s and ${working} working lines${last === undefined ? "" : `, the last phase was ${last}`}.`);
    }
  };

  // One case of one configuration: the call, the retries on 429, and the line. It throws to stop the run.
  const runPair = async (config: Configuration, c: { id: string }, counts: { count: number; total: number }) => {
    const body = { caseId: c.id, method: config.method, ...(config.strict === undefined ? {} : { strict: config.strict }), ...options.extraBody?.(c.id, lines) };
    let rateLimited = 0;
    let attempts = 0;
    const attemptDurationsMs: number[] = [];
    const silentTries: Partial<ChunkTimes>[] = [];
    const repeatedTries: Partial<ChunkTimes>[] = [];
    const noAnswerTries: number[] = [];
    // One second try for the call, whatever the cause of the first silence is.
    const canTryAgain = () => silentTries.length + noAnswerTries.length + repeatedTries.length === 0;
    let result: E1CallResult;
    let usage: CallUsage;
    for (;;) {
      await pace();
      attempts += 1;
      const sentAt = Date.now();
      const reply = await post(body);
      if (reply === null) {
        const durationMs = Date.now() - sentAt;
        const isLast = !canTryAgain();
        noAnswerTries.push(durationMs);
        attemptDurationsMs.push(durationMs);
        options.progress(`${evalSet} ${config.key}: the eval Worker gave no answer${isLast ? "" : ", second and last try"}`);
        if (!isLast) continue;
        result = { caseId: c.id, method: config.method, strict: config.strict ?? null, model: null, promptHash: options.promptHash, durationMs, error: "unavailable", ...(options.effort === undefined ? {} : { effort: options.effort }) };
        usage = usageOf(null);
        break;
      }
      const { response } = reply;
      usage = reply.usage;
      const parsed: unknown = await response.json().catch(() => undefined);
      if (options.recordRefusals === true && response.status === 400 && isObject(parsed) && typeof parsed.message === "string") {
        const refused = { caseId: c.id, method: config.method, strict: config.strict ?? null, model: null, promptHash: options.promptHash };
        const line: E1Line = { ...refused, durationMs: null, error: "bad-request", refusal: parsed.message, configuration: config.key, rateLimited, attempts, attemptDurationsMs };
        await options.append(`${JSON.stringify(line)}\n`);
        lines.push(line);
        setupErrors = 0;
        counts.count += 1;
        options.progress(`${evalSet} ${config.key}: ${counts.count}/${counts.total}, the eval Worker refused the input`);
        return;
      }
      if (response.status !== 200 && response.status !== 429 && response.status !== 502) {
        throw new Error(`The eval Worker answered ${response.status}. The run stops.`);
      }
      result = readResult(parsed, c.id, config.method, response.status);
      if (result.promptHash !== (options.workerHash ?? options.promptHash)) {
        throw new Error("The eval Worker gives another prompt hash than eval/prompt.ts. Restart pnpm eval:worker.");
      }
      result = { ...result, promptHash: options.promptHash };
      attemptDurationsMs.push(result.durationMs);
      if (evalSet === "e4" && result.error === "repeated" && canTryAgain()) {
        const { firstChunkMs, longestGapMs } = result;
        repeatedTries.push({ firstChunkMs, longestGapMs });
        options.progress(`${evalSet} ${config.key}: the model repeated itself, second and last try`);
        continue;
      }
      if (evalSet === "e4" && result.silent && canTryAgain()) {
        const { firstChunkMs, longestGapMs } = result;
        silentTries.push({ firstChunkMs, longestGapMs });
        options.progress(`${evalSet} ${config.key}: the model gave no sign, second and last try`);
        continue;
      }
      if (result.error !== "rate-limited") break;
      rateLimited += 1;
      if (rateLimited > maxRetries) break;
      const wait = backoffMs * 2 ** (rateLimited - 1);
      options.progress(`${evalSet} ${config.key}: 429, retry ${rateLimited} of ${maxRetries} in ${Math.round(wait / 1000)} s`);
      await options.sleep(wait);
    }
    const caseHash = options.caseHashOf?.(c.id);
    const { model: _model, ...tokens } = usage;
    const line: E1Line = { ...result, ...tokens, configuration: config.key, rateLimited, attempts, attemptDurationsMs, ...(silentTries.length === 0 ? {} : { silentTries }), ...(repeatedTries.length === 0 ? {} : { repeatedTries }), ...(noAnswerTries.length === 0 ? {} : { noAnswerTries }), ...(caseHash === undefined ? {} : { caseHash }) };
    await options.append(`${JSON.stringify(line)}\n`);
    lines.push(line);
    if (isModelResult(line)) {
      setupErrors = 0;
      counts.count += 1;
      options.progress(`${evalSet} ${config.key}: ${counts.count}/${counts.total}`);
      return;
    }
    setupErrors += 1;
    options.progress(`${evalSet} ${config.key}: ${counts.count}/${counts.total}, ${result.error ?? "failed"} error`);
    if (setupErrors >= maxSetupErrors) {
      const errors = setupErrors === 1 ? "1 error" : `${setupErrors} errors`;
      throw new Error(
        `The run stops after ${errors} in a row of kind ${result.error ?? "failed"}. Check the eval Worker and the Cloudflare login, then run again to resume.`,
      );
    }
  };

  for (const config of options.configurations) {
    const total = options.cases.length;
    const counts = { count: options.cases.filter((c) => done.has(pairKey(config.key, c.id))).length, total };
    options.progress(`${evalSet} ${config.key}: ${counts.count}/${total}`);
    const pending = options.cases.filter((c) => !done.has(pairKey(config.key, c.id)));
    // A pool of workers takes the cases in order. After the first error no worker starts another case. The run throws
    // that error when the calls in flight end, so that their lines are in the file.
    let next = 0;
    let stop: { error: unknown } | undefined;
    const worker = async () => {
      while (stop === undefined && next < pending.length) {
        const c = pending[next]!;
        next += 1;
        try {
          await runPair(config, c, counts);
        } catch (error) {
          stop ??= { error };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, pending.length)) }, worker));
    if (stop !== undefined) throw stop.error;
  }
  return lines;
}

// Read the results file. An empty line is ignored. A line that is not a JSON object throws, with its number only.
export function readLines(text: string): E1Line[] {
  const lines: E1Line[] = [];
  text.split("\n").forEach((raw, index) => {
    if (raw.trim() === "") return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = undefined;
    }
    if (!isObject(value)) throw new Error(`The results file has a line that is not a JSON object: line ${index + 1}.`);
    lines.push(value as E1Line);
  });
  return lines;
}

export type DurationSummary = { mean: number | null; p95: number | null; count: number };

export type ConfigurationSummary<Totals = E1Totals, Score = CaseScore> = {
  configuration: string;
  method: EvalMethod;
  strict: boolean | null;
  models: string[];
  promptHashes: string[];
  // The number of cases with a model result, and the number with none. complete is true when no case is missing.
  results: number;
  missing: number;
  complete: boolean;
  // The scores of scoreRun. They are null until each case has a model result.
  totals: Totals | null;
  scores: Score[] | null;
  durationMs: DurationSummary;
  tokens: { prompt: number; completion: number; callsWithUsage: number };
  // Each 429 answer of each line, the superseded lines included.
  rateLimited429: number;
  // The error kinds of the last line of each case. A setup error here means that the case is missing.
  errors: Partial<Record<ModelErrorKind, number>>;
};

export type E1Summary = { cases: number; configurations: ConfigurationSummary[]; chat?: ChatPathSummary };

// The nearest-rank percentile of sorted values.
function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? null;
}

function durations(lines: readonly E1Line[]): DurationSummary {
  const values = lines.map((line) => line.durationMs).filter((value): value is number => typeof value === "number").sort((a, b) => a - b);
  const mean = values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
  return { mean, p95: percentile(values, 0.95), count: values.length };
}

function distinct(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))];
}

function replyOf(line: E1Line): E1Reply {
  return line.error === undefined ? { value: line.value } : { error: line.error };
}

// The scorer of one set: the scores and the totals of a complete run, from one reply for each case id.
type Scorer<Totals, Score> = (replies: ReadonlyMap<string, E1Reply>) => { totals: Totals; cases: Score[] };

function summarizeConfiguration<Totals, Score>(
  all: readonly E1Line[],
  config: Configuration,
  cases: readonly { id: string }[],
  score: Scorer<Totals, Score>,
): ConfigurationSummary<Totals, Score> {
  const ids = new Set(cases.map((c) => c.id));
  const own = all.filter((line) => line.configuration === config.key && ids.has(line.caseId));
  // The last line of each case is its final line. Only a final line with a model result is scored.
  const lastLines = new Map<string, E1Line>();
  for (const line of own) lastLines.set(line.caseId, line);
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of lastLines.values()) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  const finals = new Map([...lastLines].filter(([, line]) => isModelResult(line)));
  const lines = [...finals.values()];
  const complete = finals.size === cases.length;
  const run = complete ? score(new Map(lines.map((line) => [line.caseId, replyOf(line)]))) : null;
  const usage = lines.filter((line) => line.promptTokens !== undefined || line.completionTokens !== undefined);
  return {
    configuration: config.key,
    method: config.method,
    strict: config.strict ?? null,
    models: distinct(lines.map((line) => line.model)),
    promptHashes: distinct(lines.map((line) => line.promptHash)),
    results: finals.size,
    missing: cases.length - finals.size,
    complete,
    totals: run?.totals ?? null,
    scores: run?.cases ?? null,
    durationMs: durations(lines),
    tokens: {
      prompt: lines.reduce((sum, line) => sum + (line.promptTokens ?? 0), 0),
      completion: lines.reduce((sum, line) => sum + (line.completionTokens ?? 0), 0),
      callsWithUsage: usage.length,
    },
    rateLimited429: own.reduce((sum, line) => sum + line.rateLimited, 0),
    errors,
  };
}

// Score each configuration with scoreRun. The summary holds identifiers, counts, and fixed text only.
// lookups holds the ids of the E1 lookups, insurers the E1 insurer list of the scheme, and accountInsurers the E1 insurer
// list of the account, which checkOneChange takes.
export function summarize(
  lines: readonly E1Line[],
  configurations: readonly Configuration[],
  cases: readonly E1Case[],
  set: QuestionSet,
  nameIndex: NameIndex,
  lookups: LoadedLookups,
  insurers: InsurerList,
  accountInsurers: InsurerList,
): E1Summary {
  const score: Scorer<E1Totals, CaseScore> = (replies) => scoreRun(cases, replies, set, nameIndex, lookups, insurers, accountInsurers);
  return { cases: cases.length, configurations: configurations.map((config) => summarizeConfiguration(lines, config, cases, score)) };
}

export type E5Summary = { cases: number; configurations: ConfigurationSummary<E5Totals, E5CaseScore>[] };

// Score each configuration of an E5 run with the E5 scorer, on the fixture context. The same format as E1Summary.
export function summarizeE5(lines: readonly E1Line[], configurations: readonly Configuration[], cases: readonly E5Case[], context: E5Context): E5Summary {
  const checkContext = viewRequestContext(context);
  const score: Scorer<E5Totals, E5CaseScore> = (replies) => scoreE5Run(cases, replies, checkContext);
  return { cases: cases.length, configurations: configurations.map((config) => summarizeConfiguration(lines, config, cases, score)) };
}

// The totals of a GLM configuration of E6: the checked score, the model score before the check, the refused count, and
// the status-only score of the same replies.
export type E6GlmTotals = E6Totals & { status: Measure };

// The totals of the Clef configuration of E6: the status-only score.
export type E6ClefTotals = { status: Measure };

export type E6Summary = {
  cases: number;
  // The status cases: the cases of the Clef configuration and the denominator of each status-only score.
  statusCases: number;
  configurations: (ConfigurationSummary<E6GlmTotals, E6CaseScore> | ConfigurationSummary<E6ClefTotals, StatusScore>)[];
};

// The status cases of E6: the cases with the expected kind propose-status.
export function statusCasesOf(cases: readonly E6Case[]): E6Case[] {
  return cases.filter((c) => c.expected.kind === "propose-status");
}

// Score each configuration of an E6 run. A GLM configuration takes all cases and the E6 scorer. The Clef configuration
// takes the status cases and the status-only scorer.
export function summarizeE6(lines: readonly E1Line[], configurations: readonly Configuration[], cases: readonly E6Case[]): E6Summary {
  const statusCases = statusCasesOf(cases);
  const glm: Scorer<E6GlmTotals, E6CaseScore> = (replies) => {
    const run = scoreE6Run(cases, replies);
    return { totals: { ...run.totals, status: run.status.totals }, cases: run.cases };
  };
  const clef: Scorer<E6ClefTotals, StatusScore> = (replies) => {
    const run = scoreStatusRun(statusCases, replies);
    return { totals: { status: run.totals }, cases: run.cases };
  };
  return {
    cases: cases.length,
    statusCases: statusCases.length,
    configurations: configurations.map((config) =>
      config.method === "clef" ? summarizeConfiguration(lines, config, statusCases, clef) : summarizeConfiguration(lines, config, cases, glm),
    ),
  };
}

export type E1Input = {
  cases: E1Case[];
  set: QuestionSet;
  nameIndex: NameIndex;
  lookups: DataLookup[];
  lookupIds: ReadonlySet<string>;
  insurers: InsurerList;
  accountInsurers: InsurerList;
};

// The small set beside E1: requests with a part that Assist cannot build (slice 13 Task 16).
export const E1_PARTS = partsJson as E1Case[];

// The bundled E1 cases, set, lookups, and insurers, for run-e1.mjs. lookups goes to the prompt, and lookupIds to the
// scorer. insurers and accountInsurers go to both.
export function loadE1(): E1Input {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  const lookups = lookupsJson as DataLookup[];
  const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
  const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };
  return { cases: casesJson as E1Case[], set: parsed.set, nameIndex: buildNameIndex(parsed.set), lookups, lookupIds: lookupIds(lookups), insurers, accountInsurers };
}

export type E5Input = { cases: E5Case[]; context: E5Context };

// The bundled E5 cases and the fixture context, for run-e1.mjs.
export function loadE5(): E5Input {
  return { cases: e5CasesJson as E5Case[], context: e5ContextJson as E5Context };
}

export type E6Input = { cases: E6Case[] };

// The bundled E6 cases, for run-e1.mjs.
export function loadE6(): E6Input {
  return { cases: e6CasesJson as E6Case[] };
}

export type RunArgs = {
  set: EvalSet;
  baseUrl: string;
  configurations: readonly Configuration[];
  intervalMs: number;
  maxSetupErrors: number;
  outDir: string | undefined;
  // E3 only: the question set file, and the file of saved lookups. run-e1.mjs gives the defaults in inputs/.
  questionSet?: string;
  lookups?: string;
  // E1, E3, E5, and E6: the reasoning effort of the GLM calls. Absent means no reasoning_effort, so the model default max applies.
  effort?: ReasoningEffort;
  // E3 only: the most questions of a unit. Absent means the size of the product (UNIT_MAX_QUESTIONS).
  unitQuestions?: number;
  // E3 only: the model gets a clean copy of each submission, and the scorer gets the real values (slice 13 Task 44).
  clean?: boolean;
  // E3 only: the folders whose saved replies get a new score. No call goes out.
  score?: string[];
  // E3 only: the cases of the run. Absent means all.
  caseIds?: string[];
  // E1: "chat" gives each request to the chat first, and its words to the E1 call (eval/e1/chat.ts). E6: the chat gives the reply of
  // each case, with no call of the case request task (eval/e6/chat.ts).
  path?: "chat";
  // E4 only: the specification. Absent means the default one.
  spec?: E4SpecName;
  // E4 only: the reasoning effort of each kind of call that an option sets. Each other kind has the effort of the product (PRODUCT_EFFORTS).
  efforts?: E4Efforts;
  // E1 only: "parts" runs the small set of eval/e1/parts.json in place of the 83 cases.
  cases?: "parts";
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The eval Worker runs on this machine. The runner sends no request to another host.
export function readBase(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("--base must be a URL, such as http://localhost:8790.");
  }
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) throw new Error("--base must be an http URL on localhost.");
  return value.replace(/\/+$/, "");
}

// The configurations of the names, in the order of the names. A repeated configuration is kept once.
function readConfigurations(value: string): Configuration[] {
  const known = [...CONFIGURATIONS, CLEF_CONFIGURATION, CLEF_FLASH_CONFIGURATION];
  const all = value.split(",").flatMap((name) => {
    const key = name.trim();
    const matches = known.filter((config) => config.key === key || config.method === key);
    if (matches.length === 0) throw new Error(`--methods takes these names: ${known.map((config) => config.key).join(", ")}, tools, response_format.`);
    return matches;
  });
  return [...new Set(all)];
}

// Read the command line: --set <e1, e3, e4, e5, or e6>, --base <url>, --methods <names>, --interval-ms <ms>,
// --max-setup-errors <n>, --out <folder>, --effort, for E3 --question-set and --lookups, and for E4 --spec and an option for the effort of each kind of call, such as --plan-effort. With no --methods, the configurations are the defaults of the set.
// The name clef is valid with --set e6 only.
export function parseRunArgs(argv: readonly string[]): RunArgs {
  let methods: Configuration[] | undefined;
  const args: RunArgs = {
    set: "e1",
    baseUrl: DEFAULT_BASE_URL,
    configurations: DEFAULT_CONFIGURATIONS,
    intervalMs: MIN_INTERVAL_MS,
    maxSetupErrors: DEFAULT_MAX_SETUP_ERRORS,
    outDir: undefined,
  };
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${flag ?? "An option"} needs a value.`);
    switch (flag) {
      case "--set": {
        const evalSet = EVAL_SETS.find((item) => item === value);
        if (evalSet === undefined) throw new Error(`--set takes ${EVAL_SETS.join(" or ")}.`);
        args.set = evalSet;
        break;
      }
      case "--base":
        args.baseUrl = readBase(value);
        break;
      case "--methods":
        methods = readConfigurations(value);
        break;
      case "--interval-ms": {
        const ms = Number(value);
        if (!Number.isInteger(ms) || ms < MIN_INTERVAL_MS) throw new Error(`--interval-ms must be a whole number of ${MIN_INTERVAL_MS} or more.`);
        args.intervalMs = ms;
        break;
      }
      case "--max-setup-errors": {
        const count = Number(value);
        if (!Number.isInteger(count) || count < 1) throw new Error("--max-setup-errors must be a whole number of 1 or more.");
        args.maxSetupErrors = count;
        break;
      }
      case "--out":
        args.outDir = value;
        break;
      case "--path":
        if (value !== "chat") throw new Error("--path takes chat.");
        args.path = value;
        break;
      case "--cases":
        // The set can come after this option, so the check of the names is below.
        if (value === "parts") args.cases = value;
        else args.caseIds = value.split(",");
        break;
      case "--spec":
        args.spec = readSpec(value);
        break;
      case "--sections-effort":
      case "--list-effort":
      case "--suggest-effort":
      case "--plan-effort":
      case "--page-effort":
      case "--correct-effort":
        if (!isReasoningEffort(value)) throw new Error(`${flag} takes ${REASONING_EFFORTS.join(", ")}.`);
        args.efforts = { ...args.efforts, [flag.slice(2, -"-effort".length)]: value };
        break;
      case "--question-set":
        args.questionSet = value;
        break;
      case "--lookups":
        args.lookups = value;
        break;
      case "--clean":
        if (value !== "yes") throw new Error("--clean takes yes.");
        args.clean = true;
        break;
      case "--unit-questions":
        if (value !== "none" && !/^[1-9]\d*$/.test(value)) throw new Error("--unit-questions takes a whole number of 1 or more, or none.");
        args.unitQuestions = value === "none" ? Number.POSITIVE_INFINITY : Number(value);
        break;
      case "--score":
        args.score = value.split(",");
        break;
      case "--effort":
        if (!isReasoningEffort(value)) throw new Error(`--effort takes ${REASONING_EFFORTS.join(", ")}.`);
        args.effort = value;
        break;
      default:
        throw new Error("Use --set, --path, --cases, --base, --methods, --interval-ms, --max-setup-errors, --out, --question-set, --lookups, --effort, --unit-questions, --clean, --spec, --sections-effort, --list-effort, --suggest-effort, --plan-effort, --page-effort, --correct-effort, or --score.");
    }
  }
  if (methods?.includes(CLEF_CONFIGURATION) && args.set !== "e6" && args.set !== "e3") throw new Error("--methods clef needs --set e6 or --set e3.");
  if (methods?.includes(CLEF_FLASH_CONFIGURATION) && args.set !== "e3") throw new Error("--methods clef-flash needs --set e3.");
  if ((args.questionSet !== undefined || args.lookups !== undefined) && args.set !== "e3") throw new Error("--question-set and --lookups need --set e3.");
  if (args.unitQuestions !== undefined && args.set !== "e3") throw new Error("--unit-questions needs --set e3.");
  if (args.clean && args.set !== "e3") throw new Error("--clean needs --set e3.");
  if (args.caseIds !== undefined) {
    if (args.set !== "e3") throw new Error("--cases takes parts, or case ids with --set e3.");
    const known = new Set((e3CasesJson as E3Cases).cases.map(({ id }) => id));
    if (args.caseIds.some((id) => !known.has(id))) throw new Error("--cases has a case that E3 does not have.");
  }
  if (args.score !== undefined && args.set !== "e3") throw new Error("--score needs --set e3.");
  if (args.effort !== undefined && (args.set === "e4" || args.path !== undefined)) throw new Error("--effort needs --set e1, e3, e5, or e6, with no --path.");
  if (args.efforts !== undefined && args.set !== "e4") throw new Error("--sections-effort, --list-effort, --suggest-effort, --plan-effort, --page-effort, and --correct-effort need --set e4.");
  // A specification with headings makes no call that finds sections.
  if (args.efforts?.sections !== undefined && (args.spec ?? "tables") === "tables") throw new Error("--sections-effort needs --spec plain, --spec plain-pdf, or --spec motor-trade-pdf.");
  if (args.spec !== undefined && args.set !== "e4") throw new Error("--spec needs --set e4.");
  if (args.set === "e4" && methods?.some((config) => !E4_CONFIGURATIONS.includes(config))) throw new Error("--set e4 takes response_format:strict-on only.");
  if (args.path !== undefined && args.set !== "e1" && args.set !== "e6") throw new Error("--path chat needs --set e1 or --set e6.");
  if (args.path !== undefined && args.set === "e6" && methods !== undefined) throw new Error("--path chat with --set e6 takes no --methods.");
  if (args.cases !== undefined && args.set !== "e1") throw new Error("--cases parts needs --set e1.");
  // The chat path uses the method of the act route.
  args.configurations = methods ?? (args.path === "chat" ? E4_CONFIGURATIONS : defaultConfigurations(args.set));
  if (args.effort !== undefined && args.set === "e6" && args.configurations.includes(CLEF_CONFIGURATION)) throw new Error("--effort with --set e6 needs --methods with no clef.");
  if (args.clean && args.configurations.some(isClef)) throw new Error("--clean needs --methods response_format:strict-on, because the Clef items hold the original values.");
  return args;
}

export function readSpec(value: string): E4SpecName {
  if (!Object.hasOwn(E4_SPECS, value)) throw new Error("--spec takes tables, plain, plain-pdf, or motor-trade-pdf.");
  return value as E4SpecName;
}

// What the command needs from outside: the real fetch, clock, sleep, console, and files in run-e1.mjs, doubles in a test.
// read gives the text of a file, or undefined when the file does not exist.
export type CommandIo = Pick<RunOptions, "fetch" | "now" | "sleep" | "progress"> & {
  read: (path: string) => string | undefined;
  append: (path: string, text: string) => void;
  write: (path: string, text: string) => void;
  // The process list, as ps -eo pid=,args= gives it.
  processes: () => string;
  // The process id of the runner.
  ownPid: number;
};

// The files of one set in the output folder. E1 keeps the names of its first runs.
function filesOf(evalSet: EvalSet | "e1-chat" | "e6-chat" | "e1-parts" | "e1-parts-chat" | `e4-${E4SpecName}`, outDir: string): { resultsFile: string; summaryFile: string } {
  const dir = outDir.replace(/\/+$/, "");
  return { resultsFile: `${dir}/${evalSet}.jsonl`, summaryFile: `${dir}/${evalSet === "e1" ? "summary.json" : `${evalSet}-summary.json`}` };
}

const fileNameOf = ({ set, path, cases, spec }: RunArgs) => (spec !== undefined && spec !== "tables" ? (`e4-${spec}` as const) : cases === "parts" ? (path === "chat" ? "e1-parts-chat" : "e1-parts") : path === "chat" ? (set === "e6" ? "e6-chat" : "e1-chat") : set);

// A set of cases through the chat, one case at a time. A second run with the same file keeps each line with no error.
type RouteLine = { caseId: string; chatHash: string; modelCalls: number; error?: string };
async function chatPath<Case extends { id: string }, Line extends RouteLine>(
  args: RunArgs,
  file: string,
  io: CommandIo,
  cases: readonly Case[],
  lineOf: (c: Case, chatHash: string) => Promise<Line>,
  about: (line: Line) => string,
): Promise<Map<string, Line>> {
  const chatHash = await chatPathHash();
  const text = io.read(file) ?? "";
  const lines = text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as Line);
  if (lines.some((line) => line.chatHash !== chatHash)) throw new Error("The file of the chat holds lines of another chat prompt. Use a new output folder.");
  const routes = new Map(lines.map((line) => [line.caseId, line]));
  let failures = 0;
  for (const c of cases) {
    if (routes.has(c.id) && routes.get(c.id)?.error === undefined) continue;
    const started = io.now();
    const line = await lineOf(c, chatHash);
    io.append(file, `${JSON.stringify(line)}\n`);
    routes.set(c.id, line);
    io.progress(`${args.set} chat: ${c.id}, ${line.error ?? about(line)}`);
    failures = line.error === undefined ? 0 : failures + 1;
    if (failures >= args.maxSetupErrors) throw new Error(`The run stops after ${failures} chat errors in a row. Check the eval Worker, then run again to resume.`);
    // The chat can make some model calls for one case. This keeps the run below the limit of 20 requests a minute.
    await io.sleep(Math.max(0, args.intervalMs * line.modelCalls - (io.now() - started)));
  }
  return routes;
}

// The command of pnpm eval:e1, pnpm eval:e3, pnpm eval:e4, pnpm eval:e5, and pnpm eval:e6. It runs the set of args against the eval Worker, appends
// each line to the results file, and writes the summary. A second run with the same folder resumes.
// E6 runs the GLM configurations on all cases first, then Clef on the status cases. Both append to e6.jsonl.
export async function runCommand(args: RunArgs, outDir: string, io: CommandIo): Promise<{ resultsFile: string; summaryFile: string }> {
  // Another run changes the time of each call and shares the rate limit, so an evaluation runs alone. The check comes before
  // any call and any file. A new score of saved replies makes no call.
  if (args.score === undefined) refuseOtherRuns(io.processes(), io.ownPid);
  const files = filesOf(fileNameOf(args), outDir);
  const existing = readLines(io.read(files.resultsFile) ?? "");
  const run = (
    cases: readonly { id: string }[],
    promptHash: string,
    configurations = args.configurations,
    lines: readonly E1Line[] = existing,
    extraBody?: RunOptions["extraBody"],
    workerHash?: string,
    concurrency?: number,
    recordRefusals?: boolean,
    caseHashOf?: RunOptions["caseHashOf"],
    append = (text: string): void | Promise<void> => io.append(files.resultsFile, text),
    maxSetupErrors = args.maxSetupErrors,
  ) => {
    io.progress(`${args.set}: ${configurations.length} configurations, ${cases.length} cases, results in ${outDir}`);
    const options: RunOptions = {
      baseUrl: args.baseUrl,
      configurations,
      cases,
      existing: lines,
      fetch: io.fetch,
      now: io.now,
      sleep: io.sleep,
      append,
      progress: io.progress,
      promptHash,
      intervalMs: args.intervalMs,
      maxSetupErrors,
      extraBody,
      workerHash,
      concurrency,
      recordRefusals,
      caseHashOf,
      // E3 sends its effort in the body.
      ...(args.effort === undefined || args.set === "e3" ? {} : { effort: args.effort }),
    };
    return runSet(args.set, options);
  };
  let summary: E1Summary | E3Summary | E4Summary | E5Summary | E6Summary | ChatCaseSummary;
  if (args.set === "e3") {
    const all = loadE3();
    const input = args.caseIds === undefined ? all : { ...all, cases: { ...all.cases, cases: all.cases.cases.filter(({ id }) => args.caseIds!.includes(id)) } };
    const clean = args.clean ? cleanRun(input.cases, input.submissions) : undefined;
    const set = readQuestionSetFile(io, args.questionSet);
    const lookups = readLookups(io, args.lookups);
    const planOf = (one: E3Input) => e3Plan(clean === undefined ? one : { ...one, submissions: clean.texts }, set, lookups, undefined, args.unitQuestions);
    const plan = { ...planOf(input), restore: clean?.restore };
    // The ids of the lookups not read, so that a person can save the replies of GET /datalookups/{id}.
    if (plan.lookupsNotRead.length > 0) {
      io.progress(`e3: ${plan.lookupsNotRead.length} lookups not read: ${plan.lookupsNotRead.join(", ")}. ${plan.clefNotRun.length} Clef items not run.`);
    }
    // Each line holds the hash of the inputs. The eval Worker gives the hash of the fixed prompt only.
    const hash = await e3InputHash(plan, args.effort);
    const caseHashes = new Map(await Promise.all(input.cases.cases.map(async ({ id }) => [id, await e3CaseHash(plan, id, args.effort)] as const)));
    if (args.score !== undefined) {
      const saved = args.score.map((folder) => filesOf("e3", folder).resultsFile);
      if (saved.includes(files.resultsFile)) throw new Error("--score needs another folder in --out, so that the summary of the run stays.");
      const lines = savedReplies(saved.map((file) => readLines(io.read(file) ?? "")), caseHashes, hash);
      const has = new Set(lines.map(caseOf));
      const scored = input.cases.cases.filter(({ id }) => has.has(id));
      const left = input.cases.cases.filter(({ id }) => !has.has(id)).map(({ id }) => id);
      const own = { ...input, cases: { ...input.cases, cases: scored } };
      const again = summarizeE3(lines, args.configurations, own, { ...planOf(own), restore: clean?.restore });
      const opened = clean === undefined ? {} : { notRestored: Object.fromEntries([...clean.open].filter(([id]) => has.has(id))), notOffered: Object.fromEntries([...clean.notOffered].filter(([id]) => has.has(id))) };
      io.write(files.summaryFile, `${JSON.stringify({ ...again, ...opened, ...(left.length > 0 ? { notScored: left } : {}) }, null, 2)}\n`);
      io.progress(`e3: scored ${lines.length} saved replies of ${scored.length} cases, and wrote ${files.summaryFile}${left.length > 0 ? `. Not scored, because no reply has these inputs: ${left.join(", ")}` : ""}`);
      return files;
    }
    const caseHashOf = (id: string) => caseHashes.get(caseOf({ caseId: id }));
    const workerHash = await e3PromptHash();
    const glm = args.configurations.filter((config) => !isClef(config));
    const clef = args.configurations.filter(isClef);
    // The effort goes on the GLM bodies only. A Clef body never holds it.
    const effortField = args.effort === undefined ? {} : { effort: args.effort };
    const extractBodies = new Map(plan.extract.map((item) => [item.id, { submission: item.submission, ...effortField }]));
    const clefBodies = new Map(plan.clef.map((item) => [item.id, { ...item.input }]));
    // For each GLM configuration: the extract call of each case first, then the units of each case whose facts parse,
    // with those facts (Nic, 2026-11-27, extract once). The calls run in parallel up to the bound of the browser.
    let lines = existing;
    for (const config of glm) {
      lines = await run(plan.extract, hash, [config], lines, (id) => extractBodies.get(id) ?? {}, workerHash, UNIT_PARALLEL_LIMIT, undefined, caseHashOf);
      const facts = extractedFacts(lines, config, plan);
      // A case with no fact runs no unit, because the schema of a unit call needs a fact id (Task 9h).
      const units = plan.glm.filter((item) => (facts.get(item.caseId)?.facts?.length ?? 0) > 0);
      const unitBody = (id: string) => {
        const item = plan.glm.find((entry) => entry.id === id);
        const own = item === undefined ? undefined : facts.get(item.caseId)?.facts;
        if (item === undefined || own === undefined) return {};
        return { submission: item.submission, context: item.context, facts: own.map(({ id: factId, label, value, quote }) => ({ id: factId, label, value, quote })), ...effortField };
      };
      lines = await run(units, hash, [config], lines, unitBody, workerHash, UNIT_PARALLEL_LIMIT, undefined, caseHashOf);
    }
    if (clef.length > 0) lines = await run(plan.clef, hash, clef, lines, (id) => clefBodies.get(id) ?? {}, workerHash, UNIT_PARALLEL_LIMIT, undefined, caseHashOf);
    summary = summarizeE3(lines, args.configurations, input, plan);
    if (clean !== undefined) summary = { ...summary, notRestored: Object.fromEntries(clean.open), notOffered: Object.fromEntries(clean.notOffered) };
  } else if (args.set === "e4") {
    const loaded = loadE4(args.spec);
    let input = dividedInput(loaded, existing);
    const efforts: E4Efforts = { ...PRODUCT_EFFORTS, ...args.efforts };
    const withEffort = (kind: keyof E4Efforts, body: Record<string, unknown>) => (efforts[kind] === undefined ? body : { ...body, effort: efforts[kind] });
    const hash = await e4InputHash(loaded, efforts);
    const workerHash = await e4BuildWorkerHash();
    const checklistHash = await e4ListWorkerHash();
    let lines = existing;
    // One call that can run at the same time as others. The line also has the time of its start and its end. The caller counts the
    // errors in a row, so the limit of the runner does not apply.
    const timed = async (file: string, id: string, body: Record<string, unknown>, lineHash: string, promptHash: string, runAt: number): Promise<TimedLine> => {
      const startMs = io.now() - runAt;
      let line: TimedLine | undefined;
      const append = async (text: string) => {
        line = { ...(JSON.parse(text) as TimedLine), runAt, startMs, endMs: io.now() - runAt };
        await io.append(file, `${JSON.stringify(line)}\n`);
      };
      await run([{ id }], lineHash, args.configurations, [], () => body, promptHash, 1, true, undefined, append, Number.POSITIVE_INFINITY);
      return line!;
    };
    try {
      // A specification with no heading first gets its sections (slice 11 Task 35). A resume keeps the sections that a plan call used.
      // A resume keeps the sections that a plan call or a list call used, because other sections have other ids.
      const calls = sectionsCalls(loaded);
      const endedIds = () => new Set(lines.filter(isDone).map(({ caseId }) => caseId));
      if (calls.length > 0 && !lines.some(({ caseId }) => caseId === E4_PLAN_ID || listedSection(caseId) !== null)) {
        const [sectionsHash, sectionsAt, ended] = [await e4SectionsPromptHash(), io.now(), endedIds()];
        await runPool(calls.filter(({ id }) => !ended.has(id)), async ({ id, body }) => {
          const line = await timed(files.resultsFile, id, withEffort("sections", body), hash, sectionsHash, sectionsAt);
          lines = [...lines, line];
          return "next";
        });
        input = dividedInput(loaded, lines);
      }
      const makeCall = (id: string, body: Record<string, unknown>, runAt: number) => {
        const isList = listedSection(id) !== null;
        return timed(files.resultsFile, id, withEffort(isList ? "list" : id === E4_PLAN_ID ? "plan" : "page", body), hash, isList ? checklistHash : workerHash, runAt);
      };
      // The calls that list the questions run before the plan call, which gets them, as in the product.
      if (calls.length > 0 && !endedIds().has(E4_PLAN_ID)) {
        const [checklist, ended, listsAt] = [specChecklist(input.sections), endedIds(), io.now()];
        await runPool(
          earlySections(checklist, input.sections, input.changes).filter((id) => !ended.has(listId(id))),
          async (id) => {
            const line = await makeCall(listId(id), listBody(checklist, input, id), listsAt);
            lines = [...lines, line];
            return isDone(line) ? "next" : "failed";
          },
          { maxFailed: args.maxSetupErrors },
        );
        // The product goes on with no list. A run of the test stops, so that a resume can make the calls.
        const left = earlySections(checklist, input.sections, input.changes).filter((id) => !endedIds().has(listId(id)));
        if (left.length > 0) throw new Error(`The run stops, because ${left.length} of the calls that list questions failed. Check the eval Worker, then run again to resume.`);
        lines = [...lines, await makeCall(E4_PLAN_ID, planBody(input, lines), io.now())];
      } else {
        lines = await run([{ id: E4_PLAN_ID }], hash, args.configurations, lines, () => withEffort("plan", planBody(input, lines)), workerHash);
      }
      const read = planOf(lines, input);
      if (read.ok) {
        lines = await runSections(read.plan, lines, input, isDone, io.now, args.maxSetupErrors, makeCall);
        // The correction of the faults. Each call has its own id, and its line moves the correction on.
        let failed = 0;
        for (let fix = nextCorrection(read.plan, lines, input, isDone); fix !== null; fix = nextCorrection(read.plan, lines, input, isDone)) {
          if (failed >= MAX_FAILED_CALLS) throw new Error(`The run stops after ${failed} failed correction calls in a row. Check the eval Worker, then run again to resume.`);
          const { id, body } = fix;
          lines = await run([{ id }], hash, args.configurations, lines, () => withEffort("correct", body), workerHash, 1, true);
          failed = isFailedFix(lines.at(-1)!) ? failed + 1 : 0;
        }
      } else {
        io.progress(`e4: no usable plan (${read.error}), so no section call.`);
      }
    } catch (error) {
      // A run that stops also gives its report, because section time-outs can stop each resume. The lines are in the file.
      // The lines of other inputs give no report of this build, so the report in the folder stays.
      const kept = readLines(io.read(files.resultsFile) ?? "");
      if (kept.every((line) => line.promptHash === hash)) {
        const reason = error instanceof Error ? error.message : "The run failed.";
        io.write(files.summaryFile, `${JSON.stringify(summarizeE4(kept, dividedInput(loaded, kept), isDone, reason), null, 2)}\n`);
        io.progress(`e4: wrote an incomplete ${files.summaryFile}`);
      }
      throw error;
    }
    const built = summarizeE4(lines, input, isDone, null);
    // One failed call does not stop the others.
    const suggestFile = suggestFileOf(files.resultsFile);
    const suggest: SuggestRun = (id, body, suggestHash, promptHash, runAt) => timed(suggestFile, id, body, suggestHash, promptHash, runAt);
    const suggestions = await runSuggestions(built.complete, lines, input, io.read(suggestFile), io.now, suggest, efforts.suggest);
    io.progress(`e4: the state of the suggestions is ${suggestions.state}`);
    summary = { ...built, suggestions };
  } else if (args.set === "e6" && args.path === "chat") {
    const { cases } = loadE6();
    const lines = await chatPath<E6Case, ChatCaseLine>(args, files.resultsFile, io, cases, (c, hash) => chatCaseLine(c, args.baseUrl, hash, io.fetch), ({ value }) => value.kind);
    summary = chatCaseSummary([...lines.values()], cases);
  } else if (args.set === "e6") {
    const { cases } = loadE6();
    const hash = await e6PromptHash();
    const glm = args.configurations.filter((config) => config.method !== "clef");
    const clef = args.configurations.filter((config) => config.method === "clef");
    let lines = glm.length === 0 ? existing : await run(cases, hash, glm);
    if (clef.length > 0) lines = await run(statusCasesOf(cases), hash, clef, lines);
    summary = summarizeE6(lines, args.configurations, cases);
  } else if (args.set === "e1") {
    const { cases: all, set, nameIndex, lookups, lookupIds: ids, insurers, accountInsurers } = loadE1();
    const cases = args.cases === "parts" ? E1_PARTS : all;
    const hash = await e1PromptHash(set, lookups, insurers, accountInsurers);
    const bodyOf = e1ExtraBody({ cases, set });
    if (args.path === "chat") {
      const file = `${outDir.replace(/\/+$/, "")}/${fileNameOf(args)}-words.jsonl`;
      const about = ({ words, sameWords }: ChatPathLine) => (words === null ? "no call" : sameWords ? "the words of the case" : "other words");
      const routes = await chatPath<E1Case, ChatPathLine>(args, file, io, cases, (c, chatHash) => chatPathLine(c, args.baseUrl, chatHash, io.fetch), about);
      const sent = cases.filter(({ id }) => routes.get(id)?.words);
      const lines = await run(sent, hash, args.configurations, existing, (id) => chatPathBody(routes.get(id), bodyOf(id)));
      // The score covers the cases that reached the scheme edit. chat names the other cases.
      summary = { ...summarize(lines, args.configurations, sent, set, nameIndex, ids, insurers, accountInsurers), chat: chatPathSummary([...routes.values()], cases) };
    } else {
      const lines = await run(cases, hash, args.configurations, existing, bodyOf);
      summary = summarize(lines, args.configurations, cases, set, nameIndex, ids, insurers, accountInsurers);
    }
  } else {
    const { cases, context } = loadE5();
    const lines = await run(cases, await e5PromptHash(context.worker as RulesRequestContext));
    summary = summarizeE5(lines, args.configurations, cases, context);
  }
  io.write(files.summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
  io.progress(`${args.set}: wrote ${files.summaryFile}`);
  return files;
}

// --- E3 ---

// The case of a line. The id of a call is the case id with the step after a "~", or with the Clef item after a "/".
const caseOf = ({ caseId }: { caseId: string }) => caseId.split(/[~/]/)[0]!;

// The hash of the inputs of one case: the prompts, the effort, the text, and the context of each unit.
export async function e3CaseHash(plan: Pick<E3Plan, "glm" | "clef">, caseId: string, effort?: ReasoningEffort): Promise<string> {
  return e3InputHash({ glm: plan.glm.filter((item) => item.caseId === caseId), clef: plan.clef.filter(({ id }) => caseOf({ caseId: id }) === caseId) }, effort);
}

// The case hashes of the clean runs of 85d0c86a, by the hash of the run. Their lines have no caseHash. The copy of e3-s3 was wrong
// ("Yes" became a name), so its hash is not the hash of now.
const CASE_HASHES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "9f3a76c1515c98696adf2a4a2aa3060a89ce5e774e831f170c1608368d7827f9": {
    "e3-s1": "f5cad766775e46e4dad0b7459476beaf7502bea1f97c6356cffe49c487309860",
    "e3-s2": "061d04ff2ea2ba68d682853d49b2e057dd716947c031b51215e3e06115b7ed75",
    "e3-s3": "7f6edc66420398715084f8d1e1dcab9ac45a5a47b0d4c66f3c28132a884dee8c",
    "e3-s4": "7f27d0fec0f6be8eba8140e45210285ef664e15cce7aeab0c9c1d5d1899f077f",
    "e3-s5": "3b38d594283f26882b9c4540894b34613ecd89f3b4d8f6b503621136a8088286",
    "e3-s6": "03c97004bfe27a40833af8d01e519a8cd948428bce3adc061dfd36ee386b0c06",
    "e3-s7": "96e13acee744c9ec482f8a852bafd179cfbb2acb0855c7b2933c3fa5ca6b47d3",
    "e3-s8": "506238da5f356b758238e95823e97c6dcb232209fd88c04b9a216e29c7483bf9",
    "e3-s9": "9423176c0534ee9022fb4124659e824eaa050a79b6b75952ccbd14c2faec0c8f",
  },
};

// The saved lines whose case has the inputs of now. runHash is the hash of a run with the inputs of now.
export function savedReplies(files: readonly (readonly E1Line[])[], caseHashes: ReadonlyMap<string, string>, runHash: string): E1Line[] {
  if (files.some((lines) => lines.length === 0)) throw new Error("A folder of --score has no saved reply.");
  const from = new Map<string, number>();
  const lines = files.flatMap((all, index) =>
    all.filter((line) => {
      const id = caseOf(line);
      const now = caseHashes.get(id);
      const isSame = now !== undefined && (line.promptHash === runHash || (line.caseHash ?? CASE_HASHES[line.promptHash ?? ""]?.[id]) === now);
      if (isSame && (from.get(id) ?? index) !== index) throw new Error(`Two folders of --score have replies of ${id}. Give one of them.`);
      if (isSame) from.set(id, index);
      return isSame;
    }),
  );
  if (lines.length === 0) throw new Error("The saved replies are of other inputs. Give the same --clean, --effort, --unit-questions, --question-set, and --lookups as the run.");
  return lines;
}

export type E3Input = { cases: E3Cases; submissions: Map<string, string> };

const e3Submissions = import.meta.glob("./e3/submissions/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// The bundled E3 cases and the text of each submission, by file name.
export function loadE3(): E3Input {
  const submissions = new Map(Object.entries(e3Submissions).map(([path, text]) => [path.slice(path.lastIndexOf("/") + 1), text]));
  return { cases: e3CasesJson as E3Cases, submissions };
}

// The question set file of E3: the reply of GET /questionsets/{id} that Nic saves in inputs/. parseQuestionSet reads the
// shape of the API reply. The UI export of a question set has no schemeId and no masterAccountId, and does not parse.
// The default is the dev question set 175267 of scheme 71616. run-e1.mjs gives the folder.
export const E3_DEFAULT_QUESTION_SET = "questionset-175267-dev-api.json";

// The lookups file of E3: a JSON list of the saved replies of GET /datalookups/{id}, one for each lookup.
export const E3_DEFAULT_LOOKUPS = "e3-lookups.json";

function readQuestionSetFile(io: Pick<CommandIo, "read">, path: string | undefined): QuestionSet {
  if (path === undefined) throw new Error("E3 needs --question-set <file>.");
  const text = io.read(path);
  if (text === undefined) throw new Error("The E3 question set file does not exist. Save the reply of GET /questionsets/{id} in inputs/ or give --question-set.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("The E3 question set file is not JSON.");
  }
  const parsed = parseQuestionSet(json);
  if (!parsed.ok) throw new Error("The E3 question set does not parse.");
  return parsed.set;
}

// The options of each lookup in the file, by lookup id. The options come from the first column of the rows, as the
// browser reads them (lookupOptions). A missing file gives no lookups, and the summary lists each lookup not read.
function readLookups(io: Pick<CommandIo, "read">, path: string | undefined): Map<string, string[]> {
  const text = path === undefined ? undefined : io.read(path);
  return text === undefined ? new Map() : readLookupsFile(text);
}

// Read a lookups file: a JSON list of { dataLookupId, rows: [{ items: [...] }] }, the shape of Core's
// GET /datalookups/{id} reply (src/client/data-lookups.ts). It throws fixed text for any other shape.
export function readLookupsFile(text: string): Map<string, string[]> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("The E3 lookups file is not JSON.");
  }
  if (!Array.isArray(json)) throw new Error("The E3 lookups file must be a list of saved lookup replies.");
  const lookups = new Map<string, string[]>();
  json.forEach((item: unknown, index) => {
    const at = `The E3 lookups file, item ${index + 1},`;
    if (!isObject(item) || typeof item.dataLookupId !== "number" || !Number.isSafeInteger(item.dataLookupId) || !Array.isArray(item.rows))
      throw new Error(`${at} needs dataLookupId and rows.`);
    const rows = item.rows.map((row: unknown) => {
      if (!isObject(row) || !Array.isArray(row.items) || !row.items.every((cell: unknown) => cell === null || typeof cell === "string"))
        throw new Error(`${at} has a row that is not a list of items.`);
      return row.items as (string | null)[];
    });
    lookups.set(String(item.dataLookupId), lookupOptions(rows));
  });
  return lookups;
}

// One GLM call of E3: one unit of one case. id is "<case id>~<unit id>".
export type E3GlmItem = { id: string; caseId: string; unitId: string; pageIds: string[]; submission: string; context: MappingContext };

// The extract call of one case: id is "<case id>~extract". It gets the submission alone.
export type E3ExtractItem = { id: string; caseId: string; submission: string };

// One Clef call of E3: the input of the choose-option act task for one Clef item.
export type E3ClefRun = { id: string; input: ChooseOptionInput };

// Why code gives Clef no call for an item: the set has no such question, the question has no option list, its lookup
// was not read, or it has more options than one Clef call takes.
export type E3ClefNotRunReason = "no-question" | "no-options" | "lookup-not-read" | "too-many-options";

// longLists holds the full options of each long list of each quote type, by question name in upper case. Code matches
// the values of the model against them before the scorer reads a reply, as checkMapping does in the browser.
// neverShown holds the pages and questions that code left out of the context of each quote type (never-show.ts).
export type E3Plan = {
  // Puts the real values back in the mapping of a clean copy, before the scorer reads it (eval/e3/clean.ts).
  restore?: (caseId: string, mapping: Mapping) => Mapping;
  extract: E3ExtractItem[];
  glm: E3GlmItem[];
  neverShown: Map<QuoteType, NeverShown>;
  clef: E3ClefRun[];
  clefNotRun: { id: string; reason: E3ClefNotRunReason }[];
  lookupsNotRead: string[];
  longLists: Map<QuoteType, Map<string, string[]>>;
};

// The question name of a destination in the set behaviour, or null for a client or a cover destination.
function behaviourName(destination: E3Cases["cases"][number]["misfits"][number]["destination"]): string | null {
  switch (destination.kind) {
    case "question":
    case "part":
      return destination.name;
    case "cell":
      return `${destination.table}_${destination.column}`;
    default:
      return null;
  }
}

// The calls of an E3 run on one question set. Each case gets the curated context of its quote type. Code slices it into
// units of whole pages with at most unitQuestions questions that fit the window, and each unit gets the whole
// submission. A submission or a page that does not fit stops the run before any call. windowTokens is for a test. The
// run uses the GLM 5.3 window.
export function e3Plan(input: E3Input, set: QuestionSet, lookups: ReadonlyMap<string, readonly string[]>, windowTokens = MODEL_WINDOW_TOKENS, unitQuestions = UNIT_MAX_QUESTIONS): E3Plan {
  const contexts = new Map<QuoteType, MappingContext>();
  const neverShown = new Map<QuoteType, NeverShown>();
  const longLists = new Map<QuoteType, Map<string, string[]>>();
  const behaviours = new Map<QuoteType, SetBehaviour>();
  const behaviourOf = (quoteType: QuoteType): SetBehaviour => {
    let behaviour = behaviours.get(quoteType);
    if (behaviour === undefined) {
      behaviour = setBehaviour(set, quoteType);
      behaviours.set(quoteType, behaviour);
      longLists.set(quoteType, longListsOf(behaviour, lookups));
    }
    return behaviour;
  };
  const contextOf = (quoteType: QuoteType): MappingContext => {
    let context = contexts.get(quoteType);
    if (context === undefined) {
      const curated = curatedContext(behaviourOf(quoteType), lookups);
      context = curated.context;
      contexts.set(quoteType, context);
      neverShown.set(quoteType, curated.neverShown);
    }
    return context;
  };
  const glm: E3GlmItem[] = [];
  const extract: E3ExtractItem[] = [];
  for (const c of input.cases.cases) {
    const submission = input.submissions.get(c.submission);
    if (submission === undefined) throw new Error("An E3 case has no submission file.");
    const slice = sliceForModel(contextOf(c.quoteType), submission, windowTokens, unitQuestions);
    if (!slice.ok) throw new Error(`The submission of an E3 case does not fit the model window: ${slice.reason}.`);
    extract.push({ id: `${c.id}~extract`, caseId: c.id, submission });
    for (const unit of slice.units) glm.push({ id: `${c.id}~${unit.id}`, caseId: c.id, unitId: unit.id, pageIds: unit.pageIds, submission, context: unit.context });
  }

  const clef: E3ClefRun[] = [];
  const clefNotRun: E3Plan["clefNotRun"] = [];
  const quoteTypes = new Map(input.cases.cases.map((c) => [c.id, c.quoteType]));
  for (const item of clefItems(input.cases)) {
    const quoteType = quoteTypes.get(item.caseId) ?? "FirstPremium";
    contextOf(quoteType);
    const name = behaviourName(item.destination);
    // The full options come from the set behaviour, because the context gives a long list no options.
    const question: QuestionBehaviour | undefined =
      name === null ? undefined : behaviourOf(quoteType).pages.flatMap((page) => page.questions).find((entry) => upper(entry.name) === upper(name));
    let options: readonly string[] | undefined;
    let reason: E3ClefNotRunReason | null = null;
    if (question === undefined) reason = "no-question";
    else if (question.options.kind === "list") options = question.options.values;
    else if (question.options.kind === "lookup") options = lookups.get(question.options.lookupId) ?? (reason = "lookup-not-read", undefined);
    else reason = "no-options";
    if (reason === null && options !== undefined && options.length < CHOOSE_OPTION_MIN_OPTIONS) reason = "no-options";
    if (reason === null && options !== undefined && options.length > CHOOSE_OPTION_MAX_OPTIONS) reason = "too-many-options";
    if (reason !== null || options === undefined || question === undefined) {
      clefNotRun.push({ id: item.id, reason: reason ?? "no-options" });
      continue;
    }
    const list = [...options];
    clef.push({
      id: item.id,
      input:
        item.kind === "misfit"
          ? { kind: "misfit", question: question.text, value: item.value ?? "", evidence: item.evidence, options: list }
          : { kind: "gate", question: question.text, evidence: item.evidence, options: list },
    });
  }
  const named = [...new Set([...contexts.values()].flatMap((context) => namedLookupIds(context.pages)))];
  return { extract, glm, neverShown, clef, clefNotRun, lookupsNotRead: named.filter((id) => !lookups.has(id)), longLists };
}

// The facts of the extract call of a case, for one GLM configuration. facts is undefined while the call has no model
// result, and when its reply does not parse. quoteDrops counts the facts whose quote is not in the submission.
type CaseFacts = { facts?: Fact[]; quoteDrops: number; error?: ModelErrorKind | "unparsed" };

// The facts of the final extract line of each case, with a model result, for one configuration.
function extractedFacts(lines: readonly E1Line[], config: Configuration, plan: E3Plan): Map<string, CaseFacts> {
  const last = new Map<string, E1Line>();
  for (const line of lines) if (line.configuration === config.key) last.set(line.caseId, line);
  const result = new Map<string, CaseFacts>();
  for (const item of plan.extract) {
    const line = last.get(item.id);
    if (line === undefined || !isModelResult(line)) continue;
    result.set(item.caseId, factsOfReply(replyOf(line), item.submission));
  }
  return result;
}

function factsOfReply(reply: E1Reply, submission: string): CaseFacts {
  if ("error" in reply) return { quoteDrops: 0, error: reply.error };
  const parsed = parseExtraction(reply.value);
  if (!parsed.ok) return { quoteDrops: 0, error: "unparsed" };
  const { facts, dropped } = factsFromExtraction(parsed.facts, submission);
  return { facts, quoteDrops: dropped.length };
}

// The reply of each case: the extract call gives the facts, and joinUnits joins the units that are done (review R2). A
// failed unit, with an error, a reply that does not parse, or a reply that names an id that code did not give (Task
// 9h), is listed with its pages and its error kind. The question names of its pages are not covered. The join reports
// still count each disposition with an unknown id. A case with no fact sent no unit, and each of its units is done
// with no disposition. Code then matches the values of each long list, as checkMapping does in the
// browser. A case whose extract call failed gives the error of that call.
function caseReplies(plan: E3Plan, replies: ReadonlyMap<string, E1Reply>, quoteTypes: ReadonlyMap<string, QuoteType>): Map<string, E3Reply> {
  const result = new Map<string, E3Reply>();
  for (const item of plan.extract) {
    const extractReply = replies.get(item.id);
    if (extractReply === undefined) continue;
    const caseFacts = factsOfReply(extractReply, item.submission);
    if (caseFacts.facts === undefined) {
      result.set(item.caseId, "error" in extractReply ? { error: extractReply.error } : { value: null });
      continue;
    }
    const units = plan.glm.filter((unit) => unit.caseId === item.caseId);
    const noFact = caseFacts.facts.length === 0;
    if (!noFact && units.some((unit) => !replies.has(unit.id))) continue;
    const ids = new Set(caseFacts.facts.map((fact) => fact.id));
    const unknownIds = { unknownFact: 0, unknownReplacement: 0 };
    const failedUnits: FailedUnit[] = [];
    const results: UnitResult[] = units.map((unit) => {
      if (noFact) return { unitId: unit.unitId, outcome: "done", dispositions: [] };
      const reply = replies.get(unit.id)!;
      if ("error" in reply) {
        failedUnits.push({ unitId: unit.unitId, pageIds: unit.pageIds, error: reply.error });
        return { unitId: unit.unitId, outcome: "failed", error: reply.error };
      }
      const parsed = parseUnitReply(reply.value);
      if (!parsed.ok) {
        failedUnits.push({ unitId: unit.unitId, pageIds: unit.pageIds, error: "unparsed" });
        return { unitId: unit.unitId, outcome: "failed", error: "unparsed" };
      }
      const drops = unknownIdDrops(parsed.dispositions, ids);
      if (drops.length > 0) {
        for (const drop of drops) unknownIds[drop.reason === "unknown-fact" ? "unknownFact" : "unknownReplacement"] += 1;
        failedUnits.push({ unitId: unit.unitId, pageIds: unit.pageIds, error: "unknown-fact-id" });
        return { unitId: unit.unitId, outcome: "failed", error: "unknown-fact-id" };
      }
      return { unitId: unit.unitId, outcome: "done", dispositions: parsed.dispositions };
    });
    const slice = {
      units: units.map((unit) => ({ id: unit.unitId, pageIds: unit.pageIds, context: unit.context, tokens: 0 })),
      coverage: units.flatMap((unit) => unit.pageIds.map((pageId) => ({ pageId, unitId: unit.unitId }))),
    };
    const quoteType = quoteTypes.get(item.caseId) ?? "FirstPremium";
    const joined = joinUnits(caseFacts.facts, slice, results, plan.neverShown.get(quoteType)?.pages ?? []);
    const joinReports = { ...noJoinReports(), ...unknownIds };
    for (const report of joined.reports) {
      if (report.kind === "unknown-fact") joinReports.unknownFact += 1;
      else if (report.kind === "outside-pages") joinReports.outsidePages += 1;
      else if (report.kind === "unknown-replacement") joinReports.unknownReplacement += 1;
      else joinReports.clarificationSetAside += 1;
    }
    const failedIds = new Set(failedUnits.map((unit) => unit.unitId));
    const notCovered = units.filter((unit) => failedIds.has(unit.unitId)).flatMap((unit) => unit.context.pages.flatMap((page) => page.questions.map((question) => upper(question.name))));
    const lists = plan.longLists.get(quoteType) ?? new Map<string, string[]>();
    result.set(item.caseId, { value: matchLongLists(plan.restore?.(item.caseId, joined.mapping) ?? joined.mapping, lists), notCovered, failedUnits, quoteDrops: caseFacts.quoteDrops, joinReports });
  }
  return result;
}

// The totals of a Clef configuration of E3: the Clef score without the list of items.
export type E3ClefTotals = Omit<ClefRunScore, "items">;

export type E3Summary = {
  cases: number;
  // The GLM calls of each configuration: one extract call for each case, and one for each unit.
  extractions: number;
  units: number;
  // The pages and the questions that code left out of the context of each quote type, because they never show.
  neverShown: Partial<Record<QuoteType, NeverShown>>;
  clefItems: number;
  clefNotRun: E3Plan["clefNotRun"];
  // With --clean: the answers of each case that code could not put back.
  notRestored?: Record<string, number>;
  // With --clean: the answers of each case with a number that the quote does not hold (eval/e3/clean.ts).
  notOffered?: Record<string, number>;
  // With --score: the cases with no saved reply of the inputs of now.
  notScored?: string[];
  lookupsNotRead: string[];
  // The cost and the waiting time of each GLM configuration.
  measures: E3Measures[];
  configurations: (ConfigurationSummary<E3Totals, E3CaseScore> | ConfigurationSummary<E3ClefTotals, ClefScore>)[];
};

// The GLM items of a configuration: the extract call of each case, and the units of each case whose extract call has
// no model result yet or has facts. A case whose extract reply is an error, does not parse, or gives no fact runs no
// unit.
function glmItems(lines: readonly E1Line[], config: Configuration, plan: E3Plan): { id: string }[] {
  const facts = extractedFacts(lines, config, plan);
  return [...plan.extract, ...plan.glm.filter((unit) => facts.get(unit.caseId) === undefined || (facts.get(unit.caseId)?.facts?.length ?? 0) > 0)];
}

// The cost of each submission, and the time that a person waits for it alone: the extract call, and then its units with the
// parallel calls of the browser. A failed call that ran again counts in both. The Clef calls do not count.
// The time is an estimate from the duration of each call, so a run and a later --score give the same figures. It is null when a
// call has no line. The browser sends a unit again after a bad reply, and this runner does not, so the lines have no such call.
export type E3Measures = {
  configuration: string;
  total: Costs & { meanEstimatedWaitSeconds: number | null; longestEstimatedWaitSeconds: number | null };
  cases: (Costs & { id: string; estimatedWaitSeconds: number | null })[];
};

function e3Measures(lines: readonly E1Line[], config: Configuration, plan: E3Plan): E3Measures {
  const items = glmItems(lines, config, plan);
  const linesOf = new Map(items.map(({ id }) => [id, lines.filter((line) => line.configuration === config.key && line.caseId === id)]));
  const costOf = (own: readonly E1Line[]) =>
    costsOf(
      own.flatMap((line): CallUsage[] => {
        const { model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit } = line;
        // A line has the tokens of its last call. The calls before it got a 429.
        return [...line.attemptDurationsMs.slice(1).map(() => ({ model })), { model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit }];
      }),
    );
  const cases = plan.extract.map(({ id: extractId, caseId }) => {
    const ids = items.map(({ id }) => id).filter((id) => caseOf({ caseId: id }) === caseId);
    const callsOf = (id: string) => linesOf.get(id)!.flatMap((line) => line.attemptDurationsMs);
    const isWhole = ids.every((id) => callsOf(id).length > 0);
    const waitMs = callsOf(extractId).reduce((total, ms) => total + ms, 0) + unitsWaitMs(ids.filter((id) => id !== extractId).map(callsOf));
    return { id: caseId, ...costOf(ids.flatMap((id) => linesOf.get(id)!)), estimatedWaitSeconds: isWhole ? seconds(waitMs) : null };
  });
  const waits = cases.flatMap(({ estimatedWaitSeconds }) => estimatedWaitSeconds ?? []);
  return {
    configuration: config.key,
    total: {
      ...costOf([...linesOf.values()].flat()),
      meanEstimatedWaitSeconds: waits.length === 0 ? null : seconds((waits.reduce((total, wait) => total + wait, 0) / waits.length) * 1000),
      longestEstimatedWaitSeconds: waits.length === 0 ? null : Math.max(...waits),
    },
    cases,
  };
}

// Score each configuration of an E3 run. A GLM configuration takes the units and scores each case with its units'
// replies joined. A Clef configuration takes the Clef items that ran. An item that did not run has no option, so it is
// not correct.
export function summarizeE3(lines: readonly E1Line[], configurations: readonly Configuration[], input: E3Input, plan: E3Plan): E3Summary {
  const glm: Scorer<E3Totals, E3CaseScore> = (replies) => {
    const quoteTypes = new Map(input.cases.cases.map((c) => [c.id, c.quoteType] as const));
    const run = scoreE3Run(input.cases, caseReplies(plan, replies, quoteTypes), input.submissions);
    return { totals: run.totals, cases: run.cases };
  };
  const clef: Scorer<E3ClefTotals, ClefScore> = (replies) => {
    const all = new Map<string, ClefReply>(plan.clefNotRun.map((item) => [item.id, { value: { option: "", score: Number.NaN } }]));
    for (const [id, reply] of replies) all.set(id, reply as ClefReply);
    const { items, ...totals } = scoreClefRun(input.cases, all);
    return { totals, cases: items };
  };
  return {
    cases: input.cases.cases.length,
    extractions: plan.extract.length,
    units: plan.glm.length,
    neverShown: Object.fromEntries(plan.neverShown),
    clefItems: plan.clef.length + plan.clefNotRun.length,
    clefNotRun: plan.clefNotRun,
    lookupsNotRead: plan.lookupsNotRead,
    measures: configurations.filter((config) => !isClef(config)).map((config) => e3Measures(lines, config, plan)),
    configurations: configurations.map((config) => (isClef(config) ? summarizeConfiguration(lines, config, plan.clef, clef) : summarizeConfiguration(lines, config, glmItems(lines, config, plan), glm))),
  };
}
