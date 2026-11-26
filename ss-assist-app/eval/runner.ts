// The core of the E1, E5, and E6 runner. eval/run-e1.mjs gives it the real fetch, clock, sleep, and file. A test gives doubles.
// Spec: docs/specs/done/slice-1-domain-library.md, "The run". E5: docs/specs/doing/slice-3-rules-view-plan.md, Task 19.
// E6: docs/specs/doing/slice-4-case-status-plan.md, Task 15.
//
// For each configuration and each case, the runner posts { caseId, method, strict } to the eval Worker, at /e1, /e5, or
// /e6. The sets have the same GLM configurations, the same line format, and the same summary format. Only the scorer
// differs. E6 also has the Clef configuration, which runs on the status cases only and gives the status-only score.
// - It waits at least intervalMs between the starts of two calls, so it stays under 20 calls a minute.
// - On a 429 it waits with backoff and tries again, up to maxRetries times. The line records each 429.
// - It appends one JSON line for each result as the result arrives.
// - Only a value or a bad-reply is a model result. rate-limited, unavailable, failed, and no-binding are setup or
//   platform errors. The line records them, but the pair is not done, so a resume calls it again.
// - It stops after maxSetupErrors setup errors in a row, for example when the login has expired.
// - Before the first call it compares the prompt hash of eval/prompt.ts with the hash of the lines in the file.
// - It stops when the eval Worker refuses a request or does not answer. The file keeps the lines so far.
// Progress text holds counts only. It never holds request text or a reply.

import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { lookupIds, type DataLookup } from "../src/domain/change/lookups";
import type { LoadedLookups } from "../src/domain/change/one-change";
import { buildNameIndex, type NameIndex } from "../src/domain/question-set/names";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import type { ModelErrorKind } from "../src/worker/model";
import casesJson from "./e1/cases.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { scoreRun, type CaseScore, type E1Case, type E1Reply, type E1Totals } from "./e1/score";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import { scoreRun as scoreE5Run, viewRequestContext, type CaseScore as E5CaseScore, type E5Case, type E5Context, type E5Totals } from "./e5/score";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { e1PromptHash, e5PromptHash } from "./prompt";
import e6CasesJson from "./e6/cases.json";
import {
  scoreRun as scoreE6Run,
  scoreStatusRun,
  type CaseScore as E6CaseScore,
  type E6Case,
  type E6Totals,
  type Measure,
  type StatusScore,
} from "./e6/score";
import { e6PromptHash } from "./prompt";
import type { E1CallResult, EvalMethod } from "./worker";

export { e1PromptHash, e5PromptHash, e6PromptHash };

// The evaluation sets that the runner runs. Each one has its path on the eval Worker.
export const EVAL_SETS = ["e1", "e5", "e6"] as const;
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

// The configurations of a run with no --methods. tools with strict on hangs to the time limit of about 235 s
// (docs/model-results.md), so only its name in --methods runs it.
export const DEFAULT_CONFIGURATIONS: readonly Configuration[] = CONFIGURATIONS.filter((config) => config.key !== "tools:strict-on");

// The Clef decision call of E6: one of the 10 target statuses for each status case. Only E6 has it.
export const CLEF_CONFIGURATION: Configuration = { key: "clef", method: "clef" };

// The configurations of a run with no --methods, for each set. E6 runs GLM 5.3 and Clef.
function defaultConfigurations(evalSet: EvalSet): readonly Configuration[] {
  return evalSet === "e6" ? [...DEFAULT_CONFIGURATIONS, CLEF_CONFIGURATION] : DEFAULT_CONFIGURATIONS;
}

export const DEFAULT_BASE_URL = "http://localhost:8790";
export const MIN_INTERVAL_MS = 3000;
export const DEFAULT_MAX_SETUP_ERRORS = 3;

// One line of the results file: the record of the eval Worker, the configuration, the number of 429 answers
// before the result, the number of calls for the pair, and the duration that the eval Worker gave for each call.
// durationMs is the duration of the final call.
export type E1Line = Omit<E1CallResult, "promptHash" | "durationMs" | "model"> & {
  configuration: string;
  model: string | null;
  promptHash: string | null;
  durationMs: number | null;
  rateLimited: number;
  attempts: number;
  attemptDurationsMs: number[];
};

export type RunOptions = {
  baseUrl: string;
  configurations: readonly Configuration[];
  cases: readonly { id: string }[];
  // The lines that the results file holds when the run starts.
  existing: readonly E1Line[];
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  // Append one line of text, with its final newline, to the results file.
  append: (text: string) => void | Promise<void>;
  progress: (text: string) => void;
  // The prompt hash of eval/prompt.ts (e1PromptHash). Each line in the file and each answer must have it.
  promptHash: string;
  intervalMs?: number;
  // The number of setup errors in a row after which the run stops.
  maxSetupErrors?: number;
  maxRetries?: number;
  backoffMs?: number;
};

// A record keyed by ModelErrorKind, so the compiler reports a kind that is missing here.
const ERROR_KIND_SET = {
  "rate-limited": true,
  unavailable: true,
  "no-binding": true,
  "bad-reply": true,
  "bad-request": true,
  "too-large": true,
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

// A pair is done when it has a line with a model result.
function donePairs(lines: readonly E1Line[]): Set<string> {
  return new Set(lines.filter(isModelResult).map((line) => pairKey(line.configuration, line.caseId)));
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

export function runE1(options: RunOptions): Promise<E1Line[]> {
  return runSet("e1", options);
}

// The E5 run. The lines have the format of E1Line.
export function runE5(options: RunOptions): Promise<E1Line[]> {
  return runSet("e5", options);
}

// The E6 run. The lines have the format of E1Line. A Clef line also has confidence.
export function runE6(options: RunOptions): Promise<E1Line[]> {
  return runSet("e6", options);
}

async function runSet(evalSet: EvalSet, options: RunOptions): Promise<E1Line[]> {
  const intervalMs = Math.max(options.intervalMs ?? MIN_INTERVAL_MS, MIN_INTERVAL_MS);
  const maxRetries = options.maxRetries ?? 4;
  const backoffMs = options.backoffMs ?? 15_000;
  const maxSetupErrors = options.maxSetupErrors ?? DEFAULT_MAX_SETUP_ERRORS;
  const url = `${options.baseUrl.replace(/\/+$/, "")}/${evalSet}`;
  const lines = [...options.existing];
  const done = donePairs(lines);
  if (lines.some((line) => line.promptHash !== options.promptHash)) {
    throw new Error("The results file holds lines of another prompt hash. Use a new output folder.");
  }
  let lastStart: number | undefined;
  let setupErrors = 0;

  const pace = async () => {
    if (lastStart !== undefined) {
      const wait = lastStart + intervalMs - options.now();
      if (wait > 0) await options.sleep(wait);
    }
    lastStart = options.now();
  };

  const post = async (body: Record<string, unknown>): Promise<Response> => {
    try {
      return await options.fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      throw new Error(`The eval Worker did not answer at ${options.baseUrl}. Start it with pnpm eval:worker.`);
    }
  };

  for (const config of options.configurations) {
    const total = options.cases.length;
    let count = options.cases.filter((c) => done.has(pairKey(config.key, c.id))).length;
    options.progress(`${evalSet} ${config.key}: ${count}/${total}`);
    for (const c of options.cases) {
      if (done.has(pairKey(config.key, c.id))) continue;
      const body = { caseId: c.id, method: config.method, ...(config.strict === undefined ? {} : { strict: config.strict }) };
      let rateLimited = 0;
      let attempts = 0;
      const attemptDurationsMs: number[] = [];
      let result: E1CallResult;
      for (;;) {
        await pace();
        attempts += 1;
        const response = await post(body);
        const parsed: unknown = await response.json().catch(() => undefined);
        if (response.status !== 200 && response.status !== 429 && response.status !== 502) {
          throw new Error(`The eval Worker answered ${response.status}. The run stops.`);
        }
        result = readResult(parsed, c.id, config.method, response.status);
        if (result.promptHash !== options.promptHash) {
          throw new Error("The eval Worker gives another prompt hash than eval/prompt.ts. Restart pnpm eval:worker.");
        }
        attemptDurationsMs.push(result.durationMs);
        if (result.error !== "rate-limited") break;
        rateLimited += 1;
        if (rateLimited > maxRetries) break;
        const wait = backoffMs * 2 ** (rateLimited - 1);
        options.progress(`${evalSet} ${config.key}: 429, retry ${rateLimited} of ${maxRetries} in ${Math.round(wait / 1000)} s`);
        await options.sleep(wait);
      }
      const line: E1Line = { ...result, configuration: config.key, rateLimited, attempts, attemptDurationsMs };
      await options.append(`${JSON.stringify(line)}\n`);
      lines.push(line);
      if (isModelResult(line)) {
        setupErrors = 0;
        count += 1;
        options.progress(`${evalSet} ${config.key}: ${count}/${total}`);
        continue;
      }
      setupErrors += 1;
      options.progress(`${evalSet} ${config.key}: ${count}/${total}, ${result.error ?? "failed"} error`);
      if (setupErrors >= maxSetupErrors) {
        const errors = setupErrors === 1 ? "1 error" : `${setupErrors} errors`;
        throw new Error(
          `The run stops after ${errors} in a row of kind ${result.error ?? "failed"}. Check the eval Worker and the Cloudflare login, then run again to resume.`,
        );
      }
    }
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

export type E1Summary = { cases: number; configurations: ConfigurationSummary[] };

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
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The eval Worker runs on this machine. The runner sends no request to another host.
function readBase(value: string): string {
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
  const known = [...CONFIGURATIONS, CLEF_CONFIGURATION];
  const all = value.split(",").flatMap((name) => {
    const key = name.trim();
    const matches = known.filter((config) => config.key === key || config.method === key);
    if (matches.length === 0) throw new Error(`--methods takes these names: ${known.map((config) => config.key).join(", ")}, tools, response_format.`);
    return matches;
  });
  return [...new Set(all)];
}

// Read the command line: --set <e1, e5, or e6>, --base <url>, --methods <names>, --interval-ms <ms>,
// --max-setup-errors <n>, --out <folder>. With no --methods, the configurations are the defaults of the set.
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
      default:
        throw new Error("Use --set, --base, --methods, --interval-ms, --max-setup-errors, or --out.");
    }
  }
  if (methods?.includes(CLEF_CONFIGURATION) && args.set !== "e6") throw new Error("--methods clef needs --set e6.");
  args.configurations = methods ?? defaultConfigurations(args.set);
  return args;
}

// What the command needs from outside: the real fetch, clock, sleep, console, and files in run-e1.mjs, doubles in a test.
// read gives the text of a file, or undefined when the file does not exist.
export type CommandIo = Pick<RunOptions, "fetch" | "now" | "sleep" | "progress"> & {
  read: (path: string) => string | undefined;
  append: (path: string, text: string) => void;
  write: (path: string, text: string) => void;
};

// The files of one set in the output folder. E1 keeps the names of its first runs.
function filesOf(evalSet: EvalSet, outDir: string): { resultsFile: string; summaryFile: string } {
  const dir = outDir.replace(/\/+$/, "");
  return { resultsFile: `${dir}/${evalSet}.jsonl`, summaryFile: `${dir}/${evalSet === "e1" ? "summary.json" : `${evalSet}-summary.json`}` };
}

// The command of pnpm eval:e1, pnpm eval:e5, and pnpm eval:e6. It runs the set of args against the eval Worker, appends
// each line to the results file, and writes the summary. A second run with the same folder resumes.
// E6 runs the GLM configurations on all cases first, then Clef on the status cases. Both append to e6.jsonl.
export async function runCommand(args: RunArgs, outDir: string, io: CommandIo): Promise<{ resultsFile: string; summaryFile: string }> {
  const files = filesOf(args.set, outDir);
  const existing = readLines(io.read(files.resultsFile) ?? "");
  const run = (cases: readonly { id: string }[], promptHash: string, configurations = args.configurations, lines: readonly E1Line[] = existing) => {
    io.progress(`${args.set}: ${configurations.length} configurations, ${cases.length} cases, results in ${outDir}`);
    const options: RunOptions = {
      baseUrl: args.baseUrl,
      configurations,
      cases,
      existing: lines,
      fetch: io.fetch,
      now: io.now,
      sleep: io.sleep,
      append: (text) => io.append(files.resultsFile, text),
      progress: io.progress,
      promptHash,
      intervalMs: args.intervalMs,
      maxSetupErrors: args.maxSetupErrors,
    };
    return runSet(args.set, options);
  };
  let summary: E1Summary | E5Summary | E6Summary;
  if (args.set === "e6") {
    const { cases } = loadE6();
    const hash = await e6PromptHash();
    const glm = args.configurations.filter((config) => config.method !== "clef");
    const clef = args.configurations.filter((config) => config.method === "clef");
    let lines = glm.length === 0 ? existing : await run(cases, hash, glm);
    if (clef.length > 0) lines = await run(statusCasesOf(cases), hash, clef, lines);
    summary = summarizeE6(lines, args.configurations, cases);
  } else if (args.set === "e1") {
    const { cases, set, nameIndex, lookups, lookupIds: ids, insurers, accountInsurers } = loadE1();
    const lines = await run(cases, await e1PromptHash(set, lookups, insurers, accountInsurers));
    summary = summarize(lines, args.configurations, cases, set, nameIndex, ids, insurers, accountInsurers);
  } else {
    const { cases, context } = loadE5();
    const lines = await run(cases, await e5PromptHash(context.worker as RulesRequestContext));
    summary = summarizeE5(lines, args.configurations, cases, context);
  }
  io.write(files.summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
  io.progress(`${args.set}: wrote ${files.summaryFile}`);
  return files;
}
