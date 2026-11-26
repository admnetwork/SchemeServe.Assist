import { describe, expect, it } from "vitest";
import { lookupIds, type DataLookup } from "../src/domain/change/lookups";
import { buildNameIndex } from "../src/domain/question-set/names";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { FakeAi, choicesReply, platformError, toolCallsReply, withUsage, type FakeAiStep } from "../test/fake-ai";
import casesJson from "./e1/cases.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { expectedReply, type E1Case } from "./e1/score";
import { E1_OUTPUT_NAME, e1PromptHash } from "./prompt";
import {
  CONFIGURATIONS,
  DEFAULT_CONFIGURATIONS,
  loadE1,
  parseRunArgs,
  readLines,
  runE1,
  summarize,
  type Configuration,
  type E1Line,
  type RunOptions,
} from "./runner";
import worker from "./worker";

const MODEL = "@cf/zai-org/glm-5.3";
const BASE = "http://localhost:8790";
const cases = casesJson as E1Case[];

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = e1Set();
const nameIndex = buildNameIndex(set);
const lookups = lookupsJson as DataLookup[];
const ids = lookupIds(lookups);
const promptHash = await e1PromptHash(set, lookups);
const n = cases.length;

function configuration(key: string): Configuration {
  const found = CONFIGURATIONS.find((item) => item.key === key);
  if (found === undefined) throw new Error(`No configuration ${key}.`);
  return found;
}

// The fixed correct reply of the fake AI binding for one case: the expected changes, in the shape of the method.
function correctReply(c: E1Case, config: Configuration): FakeAiStep {
  const text = JSON.stringify(expectedReply(c));
  const reply = config.method === "tools" ? toolCallsReply([{ name: E1_OUTPUT_NAME, arguments: text }]) : choicesReply(text);
  return { reply: withUsage(reply, 1000, 50) };
}

function correctSteps(configs: readonly Configuration[], list: readonly E1Case[]): FakeAiStep[] {
  return configs.flatMap((config) => list.map((c) => correctReply(c, config)));
}

// A run against the eval Worker's fetch handler with the fake AI binding, a fake clock, and no real sleep.
function harness(steps: FakeAiStep[], file = "") {
  const ai = new FakeAi(steps);
  const env = { AI: ai, AI_MODEL: MODEL };
  let clock = 0;
  const callTimes: number[] = [];
  const sleeps: number[] = [];
  const progress: string[] = [];
  const state = { file };
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    callTimes.push(clock);
    return worker.fetch(new Request(url, init), env);
  };
  const options = (overrides: Partial<RunOptions> = {}): RunOptions => ({
    baseUrl: BASE,
    configurations: CONFIGURATIONS,
    cases,
    existing: readLines(state.file),
    fetch: fetcher,
    now: () => clock,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      clock += ms;
    },
    append: (text: string) => {
      state.file += text;
    },
    progress: (text: string) => progress.push(text),
    promptHash,
    ...overrides,
  });
  return { ai, state, callTimes, sleeps, progress, options };
}

describe("runE1 against the eval Worker with the fake AI binding", () => {
  it("writes one JSON line for each case and configuration, with the record of each call", async () => {
    const run = harness(correctSteps(CONFIGURATIONS, cases));
    await runE1(run.options());

    expect(run.ai.calls).toHaveLength(n * 5);
    expect(run.state.file.endsWith("\n")).toBe(true);
    const lines = readLines(run.state.file);
    expect(lines).toHaveLength(n * 5);
    const keys = new Set(lines.map((line) => `${line.configuration}|${line.caseId}`));
    expect(keys.size).toBe(n * 5);
    for (const line of lines) {
      expect(line).toMatchObject({ model: MODEL, promptTokens: 1000, completionTokens: 50, rateLimited: 0, attempts: 1 });
      expect(line.promptHash).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof line.durationMs).toBe("number");
      expect(line.error).toBeUndefined();
      expect(line.value).toEqual(expectedReply(cases.find((c) => c.id === line.caseId) as E1Case));
    }
    const strictOn = lines.find((line) => line.configuration === "tools:strict-on");
    expect(strictOn).toMatchObject({ method: "tools", strict: true });
    expect(lines.find((line) => line.configuration === "response_format:strict-off")).toMatchObject({ method: "response_format", strict: false });
    expect(lines.find((line) => line.configuration === "json")).toMatchObject({ method: "json", strict: null });
  });

  it("sends the strict setting of each configuration to the model", async () => {
    const run = harness(correctSteps(CONFIGURATIONS, cases.slice(0, 1)));
    await runE1(run.options({ cases: cases.slice(0, 1) }));
    const tools = run.ai.calls.map((call) => (call.inputs.tools as { function: { strict?: boolean } }[] | undefined)?.[0]?.function.strict);
    const format = run.ai.calls.map((call) => (call.inputs.response_format as { json_schema: { strict?: boolean } } | undefined)?.json_schema.strict);
    expect(tools).toEqual([false, true, undefined, undefined, undefined]);
    expect(format).toEqual([undefined, undefined, false, true, undefined]);
  });

  it("paces the calls at least 3 s apart, with no real sleep", async () => {
    const run = harness(correctSteps(CONFIGURATIONS, cases.slice(0, 4)));
    await runE1(run.options({ cases: cases.slice(0, 4) }));
    expect(run.callTimes).toHaveLength(20);
    for (let index = 1; index < run.callTimes.length; index += 1) {
      expect((run.callTimes[index] ?? 0) - (run.callTimes[index - 1] ?? 0)).toBeGreaterThanOrEqual(3000);
    }
  });

  it("takes a longer interval when it is set", async () => {
    const run = harness(correctSteps([configuration("json")], cases.slice(0, 3)));
    await runE1(run.options({ cases: cases.slice(0, 3), configurations: [configuration("json")], intervalMs: 4000 }));
    expect(run.callTimes).toEqual([0, 4000, 8000]);
  });

  it("writes progress counts only, with no request text and no reply", async () => {
    const list = cases.slice(0, 2);
    const run = harness(correctSteps([configuration("json")], list));
    await runE1(run.options({ cases: list, configurations: [configuration("json")] }));
    expect(run.progress.length).toBeGreaterThan(0);
    const text = run.progress.join("\n");
    for (const c of list) {
      expect(text).not.toContain(c.request);
      expect(text).not.toContain(JSON.stringify(c.expected));
    }
    expect(text).toContain("2/2");
  });

  it("resumes: it skips each case and configuration pair that the file already holds", async () => {
    const list = cases.slice(0, 3);
    const configs = [configuration("tools:strict-off"), configuration("json")];
    const firstRun = harness(correctSteps(configs, list));
    await runE1(firstRun.options({ cases: list, configurations: configs }));
    // Keep the lines of the first configuration and of one case of the second, as a run that stopped.
    const kept = firstRun.state.file.split("\n").slice(0, 4).join("\n") + "\n";

    const resumed = harness(correctSteps([configuration("json")], list.slice(1)), kept);
    await runE1(resumed.options({ cases: list, configurations: configs }));
    expect(resumed.ai.calls).toHaveLength(2);
    const lines = readLines(resumed.state.file);
    expect(lines).toHaveLength(6);
    expect(resumed.state.file.startsWith(kept)).toBe(true);
  });

  it("retries a 429 with backoff, and records each 429 in the line", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const steps = [{ error: platformError(429) }, { error: platformError(429) }, ...correctSteps([json], list)];
    const run = harness(steps);
    await runE1(run.options({ cases: list, configurations: [json], backoffMs: 10_000 }));
    const lines = readLines(run.state.file);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ caseId: list[0]?.id, rateLimited: 2, attempts: 3 });
    expect(lines[0]?.error).toBeUndefined();
    expect(lines[0]?.attemptDurationsMs).toHaveLength(3);
    expect(lines[0]?.attemptDurationsMs?.every((ms) => typeof ms === "number")).toBe(true);
    expect(lines[1]).toMatchObject({ rateLimited: 0, attempts: 1 });
    expect(lines[1]?.attemptDurationsMs).toEqual([lines[1]?.durationMs]);
    expect(run.sleeps).toEqual(expect.arrayContaining([10_000, 20_000]));
    expect(run.progress.join("\n")).toMatch(/429/);
  });

  it("records rate-limited after the last retry, and a resume tries that pair again", async () => {
    const list = cases.slice(0, 1);
    const json = configuration("json");
    const run = harness([{ error: platformError(429) }, { error: platformError(429) }]);
    await runE1(run.options({ cases: list, configurations: [json], maxRetries: 1 }));
    expect(readLines(run.state.file)).toEqual([expect.objectContaining({ error: "rate-limited", rateLimited: 2, attempts: 2 })]);

    const resumed = harness(correctSteps([json], list), run.state.file);
    await runE1(resumed.options({ cases: list, configurations: [json], maxRetries: 1 }));
    const lines = readLines(resumed.state.file);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ rateLimited: 0, attempts: 1 });

    const summary = summarize(lines, [json], list, set, nameIndex, ids);
    expect(summary.configurations[0]).toMatchObject({ rateLimited429: 2, complete: true, errors: {} });
    expect(summary.configurations[0]?.totals?.valid.rate).toBe(1);
  });

  it("records another model error as a result and goes on", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const run = harness([{ reply: choicesReply("not json") }, ...correctSteps([json], list.slice(1))]);
    await runE1(run.options({ cases: list, configurations: [json] }));
    const lines = readLines(run.state.file);
    expect(lines[0]).toMatchObject({ error: "bad-reply", model: MODEL });
    expect(lines[0]).not.toHaveProperty("value");
    expect(lines[1]?.error).toBeUndefined();
  });

  it("counts a bad-reply as a model result: a resume does not call that pair again", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const run = harness([{ reply: choicesReply("not json") }, ...correctSteps([json], list.slice(1))]);
    await runE1(run.options({ cases: list, configurations: [json] }));
    const resumed = harness([], run.state.file);
    await runE1(resumed.options({ cases: list, configurations: [json] }));
    expect(resumed.ai.calls).toHaveLength(0);
    const summary = summarize(readLines(resumed.state.file), [json], list, set, nameIndex, ids);
    expect(summary.configurations[0]).toMatchObject({ complete: true, missing: 0, errors: { "bad-reply": 1 } });
  });

  it("stops after 3 setup errors in a row, such as an expired login, and a resume calls those pairs again", async () => {
    const list = cases.slice(0, 4);
    const json = configuration("json");
    const failed = { error: platformError(500) };
    const run = harness([failed, failed, failed]);
    await expect(runE1(run.options({ cases: list, configurations: [json] }))).rejects.toThrow(/3 errors in a row.*failed/);
    expect(run.ai.calls).toHaveLength(3);
    const lines = readLines(run.state.file);
    expect(lines).toEqual([0, 1, 2].map(() => expect.objectContaining({ error: "failed" })));
    const partial = summarize(lines, [json], list, set, nameIndex, ids);
    expect(partial.configurations[0]).toMatchObject({ complete: false, missing: 4, totals: null });

    const resumed = harness(correctSteps([json], list), run.state.file);
    await runE1(resumed.options({ cases: list, configurations: [json] }));
    expect(resumed.ai.calls).toHaveLength(4);
    const summary = summarize(readLines(resumed.state.file), [json], list, set, nameIndex, ids);
    expect(summary.configurations[0]).toMatchObject({ complete: true, missing: 0, errors: {} });
    expect(summary.configurations[0]?.totals?.valid.rate).toBe(1);
  });

  it("does not mark unavailable or no-binding as a model result", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const run = harness([{ error: platformError(503) }, ...correctSteps([json], list.slice(1))]);
    await runE1(run.options({ cases: list, configurations: [json] }));
    expect(readLines(run.state.file)[0]).toMatchObject({ error: "unavailable" });
    const summary = summarize(readLines(run.state.file), [json], list, set, nameIndex, ids);
    expect(summary.configurations[0]).toMatchObject({ complete: false, missing: 1, totals: null });
    const resumed = harness(correctSteps([json], list.slice(0, 1)), run.state.file);
    await runE1(resumed.options({ cases: list, configurations: [json] }));
    expect(resumed.ai.calls).toHaveLength(1);
  });

  it("takes another limit of setup errors in a row, and a model result resets the count", async () => {
    const list = cases.slice(0, 5);
    const json = configuration("json");
    const failed = { error: platformError(500) };
    const steps = [failed, correctReply(list[1] as E1Case, json), failed, correctReply(list[3] as E1Case, json), failed];
    const run = harness(steps);
    await runE1(run.options({ cases: list, configurations: [json], maxSetupErrors: 2 }));
    expect(readLines(run.state.file)).toHaveLength(5);

    const once = harness([failed]);
    await expect(runE1(once.options({ cases: list, configurations: [json], maxSetupErrors: 1 }))).rejects.toThrow(/1 error in a row.*failed/);
    expect(once.ai.calls).toHaveLength(1);
  });

  it("stops when the eval Worker refuses a request, and writes no line for it", async () => {
    const run = harness([]);
    const bad: E1Case = { ...(cases[0] as E1Case), id: "e1-not-in-the-worker" };
    await expect(runE1(run.options({ cases: [bad], configurations: [configuration("json")] }))).rejects.toThrow(/400/);
    expect(run.state.file).toBe("");
  });

  it("stops when the eval Worker does not answer", async () => {
    const run = harness([]);
    const options = run.options({ fetch: async () => Promise.reject(new TypeError("fetch failed")) });
    await expect(runE1(options)).rejects.toThrow(/did not answer/);
  });

  it("stops when the eval Worker gives another prompt hash than eval/prompt.ts", async () => {
    const list = cases.slice(0, 1);
    const run = harness(correctSteps([configuration("json")], list));
    await expect(runE1(run.options({ cases: list, configurations: [configuration("json")], promptHash: "1".repeat(64) }))).rejects.toThrow(/prompt hash/);
    expect(run.state.file).toBe("");
  });

  it("stops when the file holds lines of another prompt hash", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const old: E1Line = { caseId: list[0]?.id ?? "", configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "0".repeat(64), durationMs: 1, rateLimited: 0, attempts: 1, attemptDurationsMs: [1], value: expectedReply(list[0] as E1Case) };
    const run = harness(correctSteps([json], list.slice(1)), `${JSON.stringify(old)}\n`);
    await expect(runE1(run.options({ cases: list, configurations: [json] }))).rejects.toThrow(/prompt hash/);
    expect(readLines(run.state.file)).toHaveLength(1);
    // The runner compares the hash before the first call, so no paid call is made.
    expect(run.ai.calls).toHaveLength(0);
  });
});

describe("summarize", () => {
  it("scores each configuration with scoreRun: 100% for the fixed correct replies", async () => {
    const run = harness(correctSteps(CONFIGURATIONS, cases));
    await runE1(run.options());
    const summary = summarize(readLines(run.state.file), CONFIGURATIONS, cases, set, nameIndex, ids);

    const all = { count: n, of: n, rate: 1 };
    expect(summary.cases).toBe(n);
    expect(summary.configurations.map((item) => item.configuration)).toEqual(CONFIGURATIONS.map((item) => item.key));
    for (const item of summary.configurations) {
      expect(item).toMatchObject({ models: [MODEL], complete: true, missing: 0, results: n, rateLimited429: 0, errors: {} });
      expect(item.promptHashes).toHaveLength(1);
      expect(item.tokens).toEqual({ prompt: n * 1000, completion: n * 50, callsWithUsage: n });
      expect(typeof item.durationMs.mean).toBe("number");
      expect(typeof item.durationMs.p95).toBe("number");
      const totals = item.totals;
      expect(totals?.valid).toEqual(all);
      expect(totals?.target).toEqual({ whereOpMatches: all, overAll: all });
      expect(totals?.afterValue).toEqual({ whereOpMatches: all, overAll: all });
      expect(totals?.duplicateCheck.all).toEqual({ whereParsed: all, overAll: all });
      expect(totals?.duplicateCheck.duplicateCases.overAll).toEqual({ count: 4, of: 4, rate: 1 });
      // The summary that run-e1.mjs writes holds the totals of each case group.
      expect(totals?.groups["e1-lookup"]?.valid).toEqual({ count: 4, of: 4, rate: 1 });
      expect(Object.keys(totals?.groups ?? {})).toHaveLength(11);
    }
    expect(summary.configurations.find((item) => item.configuration === "tools:strict-on")).toMatchObject({ method: "tools", strict: true });
    expect(summary.configurations.find((item) => item.configuration === "json")).toMatchObject({ method: "json", strict: null });
  });

  it("gives the mean and the nearest-rank p95 of the durations", () => {
    const list = cases.slice(0, 20);
    const lines: E1Line[] = list.map((c, index) => ({ caseId: c.id, configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: (index + 1) * 100, rateLimited: 0, attempts: 1, attemptDurationsMs: [(index + 1) * 100], value: expectedReply(c) }));
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids);
    expect(summary.configurations[0]?.durationMs).toEqual({ mean: 1050, p95: 1900, count: 20 });
  });

  it("does not score a configuration with missing cases, and counts the missing cases", () => {
    const list = cases.slice(0, 3);
    const lines: E1Line[] = [{ caseId: list[0]?.id ?? "", configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: 5, rateLimited: 1, attempts: 2, attemptDurationsMs: [5, 5], value: expectedReply(list[0] as E1Case) }];
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids);
    expect(summary.configurations[0]).toMatchObject({ complete: false, missing: 2, results: 1, totals: null, rateLimited429: 1 });
  });

  it("counts the error kinds of the final lines", () => {
    const list = cases.slice(0, 2);
    const lines: E1Line[] = list.map((c) => ({ caseId: c.id, configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: 5, rateLimited: 0, attempts: 1, attemptDurationsMs: [5], error: "bad-reply" }));
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids);
    expect(summary.configurations[0]?.errors).toEqual({ "bad-reply": 2 });
    expect(summary.configurations[0]?.totals?.valid).toEqual({ count: 0, of: 2, rate: 0 });
  });
});

describe("loadE1", () => {
  it("gives the cases, the set, the loaded lookups, and the ids that checkOneChange takes", () => {
    const loaded = loadE1();
    expect(loaded.cases).toHaveLength(n);
    expect(loaded.lookups).toEqual(lookups);
    expect(loaded.lookupIds).toEqual(ids);
  });
});

describe("readLines", () => {
  it("reads JSON lines and ignores empty lines", () => {
    expect(readLines("")).toEqual([]);
    expect(readLines('{"caseId":"a"}\n\n{"caseId":"b"}\n')).toEqual([{ caseId: "a" }, { caseId: "b" }]);
  });

  it("refuses a line that is not JSON, and names the line number only", () => {
    expect(() => readLines('{"caseId":"a"}\n{"caseId":"secret\n')).toThrow(/line 2/);
    expect(() => readLines('{"caseId":"a"}\n{"caseId":"secret\n')).not.toThrow(/secret/);
  });
});

describe("parseRunArgs", () => {
  it("gives the defaults: the local base, four configurations with no tools:strict-on, 3 s, and no output folder", () => {
    const defaults = CONFIGURATIONS.filter((item) => item.key !== "tools:strict-on");
    expect(parseRunArgs([])).toEqual({ baseUrl: "http://localhost:8790", configurations: defaults, intervalMs: 3000, maxSetupErrors: 3, outDir: undefined });
    // tools with strict on hangs to the time limit (docs/model-results.md), so only its name runs it.
    expect(DEFAULT_CONFIGURATIONS).toEqual(defaults);
    expect(parseRunArgs(["--methods", "tools:strict-on"]).configurations).toEqual([configuration("tools:strict-on")]);
    expect(CONFIGURATIONS.map((item) => item.key)).toEqual(["tools:strict-off", "tools:strict-on", "response_format:strict-off", "response_format:strict-on", "json"]);
  });

  it("reads the base, the configurations, the interval, and the output folder", () => {
    const args = parseRunArgs(["--base", "http://127.0.0.1:9000", "--methods", "json,tools:strict-on", "--interval-ms", "4500", "--max-setup-errors", "5", "--out", "runs/x"]);
    expect(args).toEqual({ baseUrl: "http://127.0.0.1:9000", configurations: [configuration("json"), configuration("tools:strict-on")], intervalMs: 4500, maxSetupErrors: 5, outDir: "runs/x" });
  });

  it("removes a repeated configuration and keeps the first order", () => {
    expect(parseRunArgs(["--methods", "json,json"]).configurations).toEqual([configuration("json")]);
    expect(parseRunArgs(["--methods", "tools:strict-on,tools,json"]).configurations).toEqual([configuration("tools:strict-on"), configuration("tools:strict-off"), configuration("json")]);
  });

  it("takes a bare method name as each configuration of that method", () => {
    expect(parseRunArgs(["--methods", "response_format"]).configurations).toEqual([configuration("response_format:strict-off"), configuration("response_format:strict-on")]);
  });

  it.each([
    [["--methods", "xml"]],
    [["--interval-ms", "2999"]],
    [["--interval-ms", "abc"]],
    [["--max-setup-errors", "0"]],
    [["--max-setup-errors", "1.5"]],
    [["--base", "https://ss-assist-app.example.workers.dev"]],
    [["--base", "not a url"]],
    [["--unknown"]],
    [["--out"]],
  ])("refuses %j", (argv) => {
    expect(() => parseRunArgs(argv)).toThrow();
  });
});
