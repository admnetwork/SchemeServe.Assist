// The runner of the chat probe (slice 13 Task 5). pnpm eval:chat-probe runs it through eval/run-chat-probe.mjs.
// It sends one call at a time to POST /chat-probe of the eval Worker, and plays the part of the browser: it reads the
// stream, answers each tool call with a made-up result, and sends the conversation back.
//
// Each call gives one line in chat-probe.jsonl as soon as it ends. A second run with the same folder continues: it takes
// the saved calls and makes the missing ones. A failed call stays failed. Only --retry-failed sends it again, and then
// the file holds both records.
// The raw lines of each call go to raw/<call id>.jsonl, so that no content in an unknown shape is lost.

import { REASONING_EFFORTS, type ReasoningEffort } from "../src/worker/model";
import { refuseOtherRuns } from "./active-runs";
import { chatProbeHash, scenarioOf, toolResult, type HistoryMessage, type ProbeLine, type ProbeToolCall, type ScenarioName } from "./chat-probe";
import { ChatRead, isObject, parseJson, type At, type ChatReadResult } from "./chat-probe-read";
import { DEFAULT_BASE_URL, DEFAULT_MAX_SETUP_ERRORS, readBase } from "./runner";

export const PROBE_LINES_FILE = "chat-probe.jsonl";
export const PROBE_SUMMARY_FILE = "chat-probe-summary.json";
export const PROBE_TEXT_FILE = "chat-probe-summary.md";

// The time at which a call with no stream stopped in the earlier runs (docs/model-results.md, "The 7 time-outs"). A call that
// streams has no such stop, and this probe proved it.
export const PLATFORM_LIMIT_MS = 235_000;
// The earlier stops came between 235.0 and 235.3 s. A stream that still gives parts after 240 s passed the limit.
const PAST_LIMIT_MS = 240_000;
const NEAR_LIMIT_MS = 230_000;

// A reply whose parts all arrive in less than this time came from a buffer, or it was complete before it was sent.
const LEAST_SPAN_MS = 50;

// The least time between the starts of two calls, and the default. All Workers of the account share a limit of 20 requests
// a minute, which is one call every 3,000 ms. 3,500 ms leaves room.
// https://developers.cloudflare.com/workers-ai/platform/limits/ (read on 2026-12-24)
export const PROBE_INTERVAL_MS = 3500;

// A part of GLM 5.3 holds about 6 tokens, and the parts come about 20 ms apart (run of 2026-12-24). A reply of 20 tokens
// or less in one or two parts with content ends before LEAST_SPAN_MS. So it shows nothing about the stream.
const SHORT_PARTS = 2;
const SHORT_TOKENS = 20;

// A conversation that still calls tools after this count of model calls stops. It protects the shared rate limit.
const MAX_CALLS = 8;

export type ProbeMode = "smoke" | "full" | "long";

export type ProbeArgs = { mode: ProbeMode; runs: number; baseUrl: string; intervalMs: number; limitMs: number; retryFailed: boolean; outDir?: string };

export type ProbeDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  progress: (text: string) => void;
  read: (path: string) => string | undefined;
  append: (path: string, text: string) => void;
  write: (path: string, text: string) => void;
  processes: () => string;
  ownPid: number;
};

// The times of one call in milliseconds, on one clock. spanMs is the time from the first part to the last part.
// textSpanMs is the time from the first part to the last part that holds text. A time is null when the event did not occur.
export type CallTimes = { openMs: number | null; firstPartMs: number | null; firstReasoningMs: number | null; firstTextMs: number | null; firstToolCallMs: number | null; lastPartMs: number | null; spanMs: number | null; textSpanMs: number | null; totalMs: number };

// error is an error kind of the adapter, or one of: cut (no finish reason), length or content_filter (the finish reason),
// error-part (the stream held an error), no-end (the Worker reply stopped), or http-<status>.
// marks holds what a person must look at in a call: unknown-shape (content that the reader did not take), unparsed-part
// (a part that is not JSON), and no-finish-reason (the stream ended with [DONE] and gave no finish reason).
export type CallRecord = Omit<ChatReadResult, "first" | "last" | "lastText"> & {
  id: string;
  scenario: ScenarioName;
  effort: ReasoningEffort;
  run: number;
  call: number;
  attempt: number;
  promptHash: string;
  model: string | null;
  status: "ok" | "failed" | "timed-out";
  marks: string[];
  error?: string;
  platformStatus?: number;
  platformCode?: number;
  duringStream?: boolean;
  streamed: boolean | null;
  tools: boolean;
  includeUsage: boolean;
  worker: CallTimes;
  client: CallTimes;
};

const USAGE = "Use: pnpm eval:chat-probe [--smoke | --long] [--runs <n>] [--limit-s <s>] [--interval-ms <ms>] [--retry-failed] [--base <url>] [--out <folder>].";

function whole(flag: string, value: string, least: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < least) throw new Error(`${flag} must be a whole number of ${least} or more.`);
  return number;
}

export function parseProbeArgs(argv: readonly string[]): ProbeArgs {
  if (argv.includes("--smoke") && argv.includes("--long")) throw new Error(`Use --smoke or --long, not both. ${USAGE}`);
  const mode: ProbeMode = argv.includes("--smoke") ? "smoke" : argv.includes("--long") ? "long" : "full";
  const args: ProbeArgs = {
    mode,
    runs: mode === "full" ? 5 : 1,
    baseUrl: DEFAULT_BASE_URL,
    intervalMs: PROBE_INTERVAL_MS,
    limitMs: mode === "long" ? 1_200_000 : 300_000,
    retryFailed: argv.includes("--retry-failed"),
  };
  const rest = argv.filter((item) => !["--smoke", "--long", "--retry-failed"].includes(item));
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index]!;
    const value = rest[index + 1];
    if (value === undefined) throw new Error(`${flag} needs a value. ${USAGE}`);
    if (flag === "--runs") args.runs = whole(flag, value, 1);
    else if (flag === "--limit-s") args.limitMs = whole(flag, value, 1) * 1000;
    else if (flag === "--interval-ms") args.intervalMs = whole(flag, value, PROBE_INTERVAL_MS);
    else if (flag === "--base") args.baseUrl = readBase(value);
    else if (flag === "--out") args.outDir = value;
    else throw new Error(`${flag} is not an option. ${USAGE}`);
  }
  return args;
}

type Conversation = { scenario: ScenarioName; effort: ReasoningEffort; run: number };

// The efforts take turns in each run, so that a slow period of the platform does not fall on one effort. Each run starts
// with the next effort, so that the first place, which has the coldest prompt cache, does not always go to max.
function conversations({ mode, runs }: ProbeArgs): Conversation[] {
  const list: Conversation[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const first = (run - 1) % REASONING_EFFORTS.length;
    const efforts = [...REASONING_EFFORTS.slice(first), ...REASONING_EFFORTS.slice(0, first)];
    if (mode === "long") list.push({ scenario: "long", effort: "max", run });
    else if (mode === "smoke") for (const effort of efforts) list.push({ scenario: "smoke", effort, run });
    else {
      for (const effort of efforts) list.push({ scenario: "answer", effort, run }, { scenario: "rounds", effort, run });
      if (run === 1) for (const effort of efforts) list.push({ scenario: "answer-no-usage", effort, run });
    }
  }
  return list;
}

function times(pick: (at: At) => number, read: ChatReadResult, open: At | null, total: At): CallTimes {
  const ms = (at: At | null) => (at === null ? null : pick(at));
  return {
    openMs: ms(open),
    firstPartMs: ms(read.first.part),
    firstReasoningMs: ms(read.first.reasoning),
    firstTextMs: ms(read.first.text),
    firstToolCallMs: ms(read.first.toolCall),
    lastPartMs: ms(read.last),
    spanMs: read.first.part === null || read.last === null ? null : pick(read.last) - pick(read.first.part),
    textSpanMs: read.first.text === null || read.lastText === null ? null : pick(read.lastText) - pick(read.first.text),
    totalMs: pick(total),
  };
}

type Sent = Conversation & { id: string; call: number; attempt: number; history: HistoryMessage[] };

const NO_WORKER = "The eval Worker does not answer. Start it with pnpm eval:worker, then start the run again. It continues from the saved calls.";

// Make one call and read its stream. raw holds each line of the Worker with the time on the clock of the runner.
async function makeCall(args: ProbeArgs, sent: Sent, promptHash: string, deps: ProbeDeps): Promise<{ record: CallRecord; raw: string }> {
  const { scenario, effort, history } = sent;
  const { tools, includeUsage } = scenarioOf(scenario);
  const chat = new ChatRead();
  const raw: string[] = [];
  const started = deps.now();
  const clientMs = () => Math.round(deps.now() - started);
  let model: string | null = null;
  let streamed: boolean | null = null;
  let open: At | null = null;
  let end: At | null = null;
  let last: At = { worker: 0, client: 0 };
  let failure: Pick<CallRecord, "error" | "platformStatus" | "platformCode" | "duringStream"> = {};
  let staleWorker = false;

  const take = (text: string) => {
    const line = parseJson(text) as ProbeLine | undefined;
    if (!isObject(line)) return;
    const client = clientMs();
    raw.push(JSON.stringify({ clientMs: client, ...line }));
    if (line.type === "start") {
      model = line.model;
      staleWorker = line.promptHash !== promptHash;
      return;
    }
    const at = { worker: line.atMs, client };
    last = at;
    if (line.type === "open") [open, streamed] = [at, line.stream];
    else if (line.type === "part") chat.push(line.text, at);
    else if (line.type === "reply") chat.value(line.value, at);
    else if (line.type === "end") {
      chat.end(at);
      end = at;
    } else if (line.type === "error") {
      chat.end(at);
      end = at;
      failure = {
        error: line.error,
        ...(line.status === undefined ? {} : { platformStatus: line.status }),
        ...(line.code === undefined ? {} : { platformCode: line.code }),
        duringStream: line.duringStream,
      };
    }
  };

  const controller = new AbortController();
  let late = false;
  let answered = false;
  const timer = setTimeout(() => {
    late = true;
    controller.abort();
  }, args.limitMs);
  try {
    const response = await deps.fetch(`${args.baseUrl}/chat-probe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenario, effort, ...(history.length === 0 ? {} : { history }) }),
      signal: controller.signal,
    });
    answered = true;
    if (!response.ok || response.body === null) failure = { error: `http-${response.status}` };
    else {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let rest = "";
      for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
        const pieces = (rest + decoder.decode(piece.value, { stream: true })).split("\n");
        rest = pieces.pop()!;
        pieces.forEach(take);
      }
    }
  } catch {
    // The Worker answers before it calls the model. With no answer, no model call is known, so there is no record.
    if (!answered && !late) throw new Error(NO_WORKER);
  } finally {
    clearTimeout(timer);
  }
  if (staleWorker) throw new Error("The eval Worker has another version of the probe. Restart pnpm eval:worker, then start the run again.");

  const { first, last: lastPart, lastText, ...read } = chat.result();
  if (failure.error === undefined && !late) {
    if (end === null) failure = { error: "no-end" };
    else if (read.errorParts > 0) failure = { error: "error-part" };
    else if (read.finishReason === null) failure = read.done ? {} : { error: "cut" };
    else if (read.finishReason !== "stop" && read.finishReason !== "tool_calls") failure = { error: read.finishReason };
  }
  const marks = [
    ...(read.unknown.length > 0 ? ["unknown-shape"] : []),
    ...(read.unparsed > 0 ? ["unparsed-part"] : []),
    ...(read.finishReason === null && read.done ? ["no-finish-reason"] : []),
  ];
  const total: At = end ?? { worker: last.worker, client: clientMs() };
  const all: ChatReadResult = { ...read, first, last: lastPart, lastText };
  const record: CallRecord = {
    id: sent.id,
    scenario,
    effort,
    run: sent.run,
    call: sent.call,
    attempt: sent.attempt,
    promptHash,
    model,
    status: late ? "timed-out" : failure.error === undefined ? "ok" : "failed",
    marks,
    ...(late ? {} : failure),
    streamed,
    tools,
    includeUsage,
    worker: times((at) => at.worker, all, open, total),
    client: times((at) => at.client, all, open, total),
    ...read,
  };
  return { record, raw: raw.map((line) => `${line}\n`).join("") };
}

// The messages that the browser adds after a reply with tool calls.
function nextMessages(record: CallRecord): HistoryMessage[] {
  const calls = record.toolCalls.map((call, index): ProbeToolCall => ({ id: call.id ?? `call-${record.call}-${index}`, type: "function", function: { name: call.name, arguments: call.arguments } }));
  return [
    { role: "assistant", content: record.text.trim() === "" ? null : record.text, tool_calls: calls },
    ...calls.map((call): HistoryMessage => ({ role: "tool", tool_call_id: call.id, content: toolResult(call.function.name, call.function.arguments) })),
  ];
}

function seconds(ms: number | null): string {
  return ms === null ? "-" : `${(ms / 1000).toFixed(1)} s`;
}

function progressText(record: CallRecord): string {
  const { worker } = record;
  const state = record.status === "failed" ? `failed (${record.error})` : record.status;
  const marks = record.marks.length === 0 ? "" : ` [${record.marks.join(", ")}]`;
  return `Call ${record.id}: ${state}${marks}, first text ${seconds(worker.firstTextMs)}, first tool call ${seconds(worker.firstToolCallMs)}, total ${seconds(worker.totalMs)}, ${record.toolCalls.length} tool calls, tokens out ${record.tokens?.completionTokens ?? "not given"}.`;
}

function savedRecords(text: string | undefined): CallRecord[] {
  // A run that stopped during a write can leave a last line that is not complete.
  return (text ?? "").split("\n").flatMap((line) => {
    const value = parseJson(line);
    return isObject(value) ? [value as CallRecord] : [];
  });
}

export async function runProbe(args: ProbeArgs, outDir: string, deps: ProbeDeps): Promise<ProbeSummary> {
  refuseOtherRuns(deps.processes(), deps.ownPid);
  const promptHash = await chatProbeHash();
  const path = `${outDir}/${PROBE_LINES_FILE}`;
  const saved = deps.read(path);
  const records = savedRecords(saved);
  if (records.some((record) => record.promptHash !== promptHash)) throw new Error("The folder holds results of another version of the probe. Give a new folder with --out.");
  if (saved !== undefined && saved !== "" && !saved.endsWith("\n")) deps.append(path, "\n");

  let lastStart: number | undefined;
  let failures = 0;
  for (const item of conversations(args)) {
    let history: HistoryMessage[] = [];
    for (let call = 1; call <= MAX_CALLS; call += 1) {
      const id = `${item.scenario}~${item.effort}~run-${item.run}~call-${call}`;
      const before = records.filter((record) => record.id === id);
      let record = before.at(-1);
      if (record === undefined || (record.status !== "ok" && args.retryFailed)) {
        if (lastStart !== undefined) await deps.sleep(Math.max(0, lastStart + args.intervalMs - deps.now()));
        lastStart = deps.now();
        const attempt = before.length + 1;
        const made = await makeCall(args, { ...item, id, call, attempt, history }, promptHash, deps);
        record = made.record;
        records.push(record);
        deps.append(path, `${JSON.stringify(record)}\n`);
        deps.write(`${outDir}/raw/${id}${attempt === 1 ? "" : `~attempt-${attempt}`}.jsonl`, made.raw);
        writeSummary(records, outDir, deps);
        deps.progress(progressText(record));
        failures = record.status === "ok" ? 0 : failures + 1;
        if (failures >= DEFAULT_MAX_SETUP_ERRORS) throw new Error(`${failures} calls in a row failed, so the run stopped. The results are saved. Use --retry-failed to send the failed calls again.`);
      }
      // The smoke run needs one call for each effort, so it does not answer its tool call.
      if (record.status !== "ok" || record.toolCalls.length === 0 || item.scenario !== "rounds") break;
      history = [...history, ...nextMessages(record)];
    }
  }
  return writeSummary(records, outDir, deps);
}

function writeSummary(records: readonly CallRecord[], outDir: string, deps: ProbeDeps): ProbeSummary {
  const summary = summarise(records);
  deps.write(`${outDir}/${PROBE_SUMMARY_FILE}`, `${JSON.stringify(summary, null, 2)}\n`);
  deps.write(`${outDir}/${PROBE_TEXT_FILE}`, summaryText(summary));
  return summary;
}

export type Spread = { count: number; median: number; min: number; max: number } | null;

const TIME_NAMES = ["openMs", "firstPartMs", "firstReasoningMs", "firstTextMs", "firstToolCallMs", "spanMs", "textSpanMs", "totalMs"] as const;
const TOKEN_NAMES = ["promptTokens", "cachedPromptTokens", "completionTokens", "reasoningTokens"] as const;

type TimeSpreads = Record<(typeof TIME_NAMES)[number], Spread>;

// scenario "rounds" is split by the number of the call, because the prompt grows with each round.
export type ProbeGroup = {
  effort: ReasoningEffort;
  scenario: string;
  calls: number;
  ok: number;
  errors: Record<string, number>;
  worker: TimeSpreads;
  client: TimeSpreads;
  tokens: Record<(typeof TOKEN_NAMES)[number], Spread>;
};

export type ProbeAnswer = { answer: "yes" | "no" | "sometimes" | "not proven" | "not measured"; evidence: string };

export type ProbeSummary = {
  model: string | null;
  promptHash: string | null;
  calls: number;
  questions: Record<"streamWithTools" | "textLive" | "textAndSeveralCalls" | "toolMessages" | "usageInLastPart" | "longStream", ProbeAnswer>;
  groups: ProbeGroup[];
  conversationTotalMs: Partial<Record<ReasoningEffort, Spread>>;
  finishReasons: Record<string, number>;
  marks: Record<string, number>;
  unknownShapes: Record<string, number>;
  reasoningFields: string[];
  usageWithoutOption: string;
  callsWithoutId: number;
  brokenCalls: number;
  shapes: { shape: string; count: number }[];
};

function spread(values: readonly (number | null | undefined)[]): Spread {
  const sorted = values.filter((value): value is number => typeof value === "number").sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
  return { count: sorted.length, median, min: sorted[0]!, max: sorted.at(-1)! };
}

function spreads<Name extends string>(names: readonly Name[], values: readonly Partial<Record<Name, number | null>>[]): Record<Name, Spread> {
  return Object.fromEntries(names.map((name) => [name, spread(values.map((value) => value[name]))])) as Record<Name, Spread>;
}

function tally(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

function share(good: number, all: number, evidence: string): ProbeAnswer {
  return { answer: all === 0 ? "not measured" : good === all ? "yes" : good === 0 ? "no" : "sometimes", evidence };
}

// The model can write a code with a typographic hyphen or a dash.
function plainHyphens(text: string): string {
  return text.replace(/[\u2010-\u2015\u2212]/g, "-");
}

// Three decimals, because a span near zero is the finding.
function spanText(values: readonly (number | null)[]): string {
  return exactText(spread(values));
}

function exactText(value: Spread): string {
  const exact = (ms: number) => `${(ms / 1000).toFixed(3)} s`;
  return value === null ? "not measured" : `${exact(value.median)} (${exact(value.min)} to ${exact(value.max)})`;
}

// The time of the text alone, because a stream of reasoning says nothing about the text. The answer scenario offers the
// tools and gives about 100 words.
function textLive(ok: readonly CallRecord[]): ProbeAnswer {
  const answers = ok.filter((record) => record.scenario === "answer");
  const live = answers.filter((record) => record.streamed === true && record.textParts > 1 && (record.worker.textSpanMs ?? 0) >= LEAST_SPAN_MS);
  const efforts = REASONING_EFFORTS.flatMap((effort) => {
    const list = answers.filter((record) => record.effort === effort);
    if (list.length === 0) return [];
    return [`${effort}: ${spanText(list.map((record) => record.worker.textSpanMs))} at the Worker, ${spanText(list.map((record) => record.client.textSpanMs))} at the client, ${spread(list.map((record) => record.textParts))!.median} parts with text.`];
  });
  return share(live.length, answers.length, [`${live.length} of ${answers.length} answers gave their text over ${LEAST_SPAN_MS} ms or more. Time from the first to the last part with text:`, ...efforts].join(" "));
}

function longStream(records: readonly CallRecord[]): ProbeAnswer {
  const atMax = records.filter((record) => record.effort === "max");
  // The model ended the stream itself, with a normal end or with a finish reason such as length.
  const ended = (record: CallRecord) => record.status === "ok" || (record.status === "failed" && record.error === record.finishReason);
  const passed = (record: CallRecord) => (record.worker.lastPartMs ?? 0) > (ended(record) ? PLATFORM_LIMIT_MS : PAST_LIMIT_MS);
  const stopped = (record: CallRecord) => record.status === "failed" && !ended(record) && record.worker.totalMs >= NEAR_LIMIT_MS && record.worker.totalMs <= PAST_LIMIT_MS;
  const past = atMax.filter(passed);
  const cut = atMax.filter(stopped);
  const measured = atMax.some((record) => record.scenario === "long") || past.length + cut.length > 0;
  const longest = Math.max(0, ...atMax.map((record) => record.worker.lastPartMs ?? 0));
  const answer = !measured ? "not measured" : past.length > 0 && cut.length > 0 ? "sometimes" : past.length > 0 ? "yes" : cut.length > 0 ? "no" : "not proven";
  return { answer, evidence: `${past.length} calls at max gave parts after 235 s. ${cut.length} failed near 235 s. The latest part came at ${seconds(longest)}.` };
}

function tooShort(record: CallRecord): boolean {
  const parts = record.textParts + record.toolCalls.reduce((sum, call) => sum + call.pieces, 0);
  const tokens = record.tokens?.completionTokens;
  return record.reasoningChars === 0 && parts <= SHORT_PARTS && tokens !== undefined && tokens <= SHORT_TOKENS;
}

export function summarise(records: readonly CallRecord[]): ProbeSummary {
  const ok = records.filter((record) => record.status === "ok");
  const withTools = ok.filter((record) => record.tools);
  const streamedCalls = withTools.filter((record) => record.toolCalls.length > 0);
  const measured = streamedCalls.filter((record) => !tooShort(record));
  const short = streamedCalls.length - measured.length;
  const inParts = measured.filter((record) => record.streamed === true && record.parts > 1 && (record.worker.spanMs ?? 0) >= LEAST_SPAN_MS);
  const several = ok.filter((record) => record.toolCalls.filter((call) => call.valid && call.name !== "").length > 1);
  const mixed = several.filter((record) => record.text.trim() !== "");

  // A conversation proves the tool messages when three calls after a tool message are ok and the last one gives the code.
  const talks = [...groupBy(records.filter((record) => record.scenario === "rounds"), (record) => `${record.effort}~${record.run}`).values()];
  const complete = talks.filter((talk) => {
    const good = talk.filter((record) => record.status === "ok");
    const final = good.at(-1);
    return good.filter((record) => record.call > 1).length >= 3 && final !== undefined && final.toolCalls.length === 0 && plainHyphens(final.text).includes(scenarioOf("rounds").expects!);
  });
  const finished = talks.filter((talk) => talk.some((record) => record.status === "ok" && record.toolCalls.length === 0));

  const asked = ok.filter((record) => record.includeUsage);
  const notAsked = ok.filter((record) => !record.includeUsage);
  // Each part of GLM 5.3 has the counts of that part, with 0 prompt tokens after the first. Only a total has prompt tokens.
  const lastUsage = (list: readonly CallRecord[]) => list.filter((record) => record.usageInLastPart && record.tokens?.completionTokens !== undefined && (record.tokens.promptTokens ?? 0) > 0).length;

  const groups = [...groupBy(records, (record) => `${record.effort} ${record.scenario}${record.scenario === "rounds" ? ` call ${record.call}` : ""}`)].map(([key, list]): ProbeGroup => {
    const good = list.filter((record) => record.status === "ok");
    return {
      effort: list[0]!.effort,
      scenario: key.slice(key.indexOf(" ") + 1),
      calls: list.length,
      ok: good.length,
      errors: tally(list.filter((record) => record.status !== "ok").map((record) => record.error ?? record.status)),
      worker: spreads(TIME_NAMES, good.map((record) => record.worker)),
      client: spreads(TIME_NAMES, good.map((record) => record.client)),
      tokens: spreads(TOKEN_NAMES, good.map((record) => record.tokens ?? {})),
    };
  });
  groups.sort((a, b) => a.scenario.localeCompare(b.scenario) || REASONING_EFFORTS.indexOf(a.effort) - REASONING_EFFORTS.indexOf(b.effort));

  const shapes = new Map<string, number>();
  for (const { shape, count } of records.flatMap((record) => record.shapes)) shapes.set(shape, (shapes.get(shape) ?? 0) + count);
  const calls = ok.flatMap((record) => record.toolCalls);

  return {
    model: records[0]?.model ?? null,
    promptHash: records[0]?.promptHash ?? null,
    calls: records.length,
    questions: {
      streamWithTools: share(
        inParts.length,
        measured.length,
        `${inParts.length} of ${measured.length} replies with a tool call came as a stream whose parts arrived over ${LEAST_SPAN_MS} ms or more. Time from the first part to the last part: ${spanText(measured.map((record) => record.worker.spanMs))} at the Worker, ${spanText(measured.map((record) => record.client.spanMs))} at the client.${short === 0 ? "" : ` ${short} more ${short === 1 ? "reply was" : "replies were"} too short to measure, with ${SHORT_TOKENS} tokens or less in ${SHORT_PARTS} parts or less.`}`,
      ),
      textLive: textLive(ok),
      textAndSeveralCalls: {
        answer: mixed.length > 0 ? "yes" : streamedCalls.length === 0 ? "not measured" : "not proven",
        evidence: `${mixed.length} replies held text and more than one tool call. ${several.length} held more than one tool call. ${streamedCalls.length} held a tool call.`,
      },
      toolMessages: share(
        complete.length,
        talks.length,
        `${complete.length} of ${talks.length} conversations passed three rounds of tool messages and gave the approval code. ${finished.length} reached an answer.`,
      ),
      usageInLastPart: share(lastUsage(asked), asked.length, `${lastUsage(asked)} of ${asked.length} streams with include_usage held the token counts in the last part.`),
      longStream: longStream(records),
    },
    groups,
    conversationTotalMs: Object.fromEntries(
      REASONING_EFFORTS.map((effort) => [
        effort,
        spread(finished.filter((talk) => talk[0]!.effort === effort).map((talk) => talk.reduce((sum, record) => sum + (record.status === "ok" ? record.worker.totalMs : 0), 0))),
      ]),
    ),
    marks: tally(records.flatMap((record) => record.marks)),
    unknownShapes: tally(records.flatMap((record) => record.unknown)),
    finishReasons: tally(records.map((record) => record.finishReason ?? "none")),
    reasoningFields: [...new Set(records.flatMap((record) => record.reasoningFields))],
    usageWithoutOption: `${lastUsage(notAsked)} of ${notAsked.length}`,
    callsWithoutId: calls.filter((call) => call.id === null).length,
    brokenCalls: calls.filter((call) => !call.valid).length,
    shapes: [...shapes].map(([shape, count]) => ({ shape, count })),
  };
}

const QUESTION_TEXT: Readonly<Record<keyof ProbeSummary["questions"], string>> = {
  streamWithTools: "Does stream work with tools?",
  textLive: "Does the text arrive live with tools on offer?",
  textAndSeveralCalls: "Can one reply hold text and several calls?",
  toolMessages: "Does a tool message work over three rounds?",
  usageInLastPart: "Does the last part of a stream hold the token counts?",
  longStream: "Does a stream at max pass 235 seconds?",
};

export function summaryText(summary: ProbeSummary): string {
  const time = (value: Spread) => (value === null ? "-" : `${seconds(value.median)} (${seconds(value.min)} to ${seconds(value.max)})`);
  const tokens = (value: Spread) => (value === null ? "-" : String(value.median));
  const rows = summary.groups.map(
    ({ effort, scenario, ok, calls, worker, client, tokens: counts }) =>
      `| ${effort} | ${scenario} | ${ok}/${calls} | ${time(worker.firstPartMs)} | ${time(worker.firstReasoningMs)} | ${time(worker.firstTextMs)} | ${time(client.firstTextMs)} | ${worker.textSpanMs === null ? "-" : exactText(worker.textSpanMs)} | ${time(worker.firstToolCallMs)} | ${time(worker.totalMs)} | ${tokens(counts.promptTokens)} | ${tokens(counts.cachedPromptTokens)} | ${tokens(counts.completionTokens)} | ${tokens(counts.reasoningTokens)} |`,
  );
  return [
    `Model ${summary.model ?? "not known"}, ${summary.calls} calls, prompt hash ${summary.promptHash ?? "none"}.`,
    "",
    ...Object.entries(summary.questions).map(([key, { answer, evidence }]) => `- ${QUESTION_TEXT[key as keyof ProbeSummary["questions"]]} ${answer}. ${evidence}`),
    `- Token counts in the last part with no include_usage: ${summary.usageWithoutOption} streams.`,
    `- Reasoning fields: ${summary.reasoningFields.join(", ") || "none"}. Finish reasons: ${JSON.stringify(summary.finishReasons)}.`,
    `- Marked calls: ${JSON.stringify(summary.marks)}. Content in an unknown shape: ${Object.entries(summary.unknownShapes).map(([shape, count]) => `\`${shape}\` in ${count} calls`).join(", ") || "none"}.`,
    `- Tool calls with no id: ${summary.callsWithoutId}. Tool calls with broken arguments: ${summary.brokenCalls}.`,
    "",
    "Each time is the median, with the least and the most. The Worker clock is the time inside the eval Worker. The client clock is the time at the runner.",
    "The order of the efforts changes in each run. Each run sends the same prompts, so the prompt cache can make a later call faster. The table gives the cached tokens.",
    "",
    "| Effort | Scenario | OK | First part, Worker | First reasoning, Worker | First text, Worker | First text, client | First to last text, Worker | First tool call, Worker | Total, Worker | Tokens in | Cached | Tokens out | Reasoning |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    ...REASONING_EFFORTS.map((effort) => `- Model time of a whole rounds conversation at ${effort}: ${time(summary.conversationTotalMs[effort] ?? null)}.`),
    "",
    "Stream shapes:",
    "",
    ...summary.shapes.map(({ shape, count }) => `- ${count} parts: \`${shape}\``),
    "",
  ].join("\n");
}
