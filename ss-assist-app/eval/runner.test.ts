import { describe, expect, it } from "vitest";
import { previousProposal } from "../src/domain/change/context";
import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { parseOneChange, type OneChange } from "../src/domain/change/one-change";
import { lookupIds, type DataLookup } from "../src/domain/change/lookups";
import { buildNameIndex } from "../src/domain/question-set/names";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { FakeAi, choicesReply, clefChoiceReply, platformError, toolCallsReply, withUsage, type FakeAiStep } from "../test/fake-ai";
import { done, reply as chatReply, say } from "../test/chat-page";
import casesJson from "./e1/cases.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { expectedReply, type E1Case } from "./e1/score";
import { E1_OUTPUT_NAME, e1PromptHash } from "./prompt";
import {
  CLEF_CONFIGURATION,
  CONFIGURATIONS,
  DEFAULT_CONFIGURATIONS,
  E1_PARTS,
  loadE1,
  parseRunArgs,
  loadE5,
  readLines,
  runCommand,
  runE1,
  runE5,
  runE6,
  loadE6,
  summarize,
  summarizeE5,
  summarizeE6,
  type CommandIo,
  type Configuration,
  type E1Line,
  type E1Summary,
  type E5Summary,
  type E6Summary,
  type RunOptions,
} from "./runner";
import e6CasesJson from "./e6/cases.json";
import type { E6Case } from "./e6/score";
import { E6_OUTPUT_NAME, e6PromptHash } from "./prompt";
import { TARGET_STATUSES, type TargetStatus } from "../src/domain/case/statuses";
import { CLEF } from "../src/worker/decision";
import { CASE_STATUS_ANSWER_IDS } from "../src/worker/prompts/case-status";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import type { E5Case, E5Context } from "./e5/score";
import { E5_OUTPUT_NAME, e5PromptHash } from "./prompt";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import worker from "./worker";
import { ACT_ACCEPT, ACT_STREAM_TYPE, ACT_WORKING_LINE, actPhaseLine } from "../src/domain/act-stream";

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
const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };
const promptHash = await e1PromptHash(set, lookups, insurers, accountInsurers);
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
  const accepts: (string | null)[] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    callTimes.push(clock);
    accepts.push(new Headers(init.headers).get("Accept"));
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
  return { ai, state, callTimes, accepts, sleeps, progress, options };
}

describe("runE1 against the eval Worker with the fake AI binding", () => {
  it("writes one JSON line for each case and configuration, with the record of each call", async () => {
    const run = harness(correctSteps(CONFIGURATIONS, cases));
    await runE1(run.options());

    expect(run.ai.calls).toHaveLength(n * 5);
    // Each call asks for the streamed form, because the fetch of Node stops after 300 s with no headers.
    expect(new Set(run.accepts)).toEqual(new Set([ACT_ACCEPT]));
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

  // Slice 2a Task 9: the runner sends the record of the previous proposal for a follow-up case, as the browser does.
  it("sends the record of the previous proposal for a follow-up case, built from the case, and none for another case", async () => {
    const followUp = cases.find((c) => c.previous !== undefined) as E1Case;
    const other = cases[0] as E1Case;
    const json = configuration("json");
    const run = harness(correctSteps([json], [followUp, other]));
    const options = run.options({ configurations: [json], cases: [followUp, other] });
    const bodies: unknown[] = [];
    await runE1({ ...options, fetch: (url, init) => (bodies.push(JSON.parse(String(init.body))), options.fetch(url, init)) });
    const changes = followUp.previous!.changes.map((item): OneChange => {
      const parsed = parseOneChange(item);
      if (!parsed.ok) throw new Error("A previous change does not parse.");
      return parsed.change;
    });
    expect(bodies).toEqual([
      { caseId: followUp.id, method: "json", previous: previousProposal(set, followUp.previous!.request, changes) },
      { caseId: other.id, method: "json" },
    ]);
    expect(run.ai.calls).toHaveLength(2);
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

  // Slice 5 Task 9b: the calls of a run may overlap up to a bound. The interval still spaces their starts.
  it("lets calls in flight overlap up to the bound, and still spaces the starts by the interval", async () => {
    const list = cases.slice(0, 6);
    const json = configuration("json");
    const measure = async (concurrency: number | undefined) => {
      const run = harness([]);
      // Each request gets a fake binding of its own, with the reply of its own case, so that each line proves that it
      // holds the reply of its case.
      const own = async (url: string, init: RequestInit): Promise<Response> => {
        const caseId = (JSON.parse(String(init.body)) as { caseId: string }).caseId;
        const c = list.find((item) => item.id === caseId)!;
        return worker.fetch(new Request(url, init), { AI: new FakeAi([correctReply(c, json)]), AI_MODEL: MODEL });
      };
      const flight = { now: 0, most: 0 };
      // A clock of its own: a sleep ends at its own time, after the sleeps that end before it.
      let clock = 0;
      const starts: number[] = [];
      await runE1(
        run.options({
          cases: list,
          configurations: [json],
          ...(concurrency === undefined ? {} : { concurrency }),
          now: () => clock,
          sleep: async (ms: number) => {
            const end = clock + ms;
            await new Promise((done) => setTimeout(done, 0));
            clock = Math.max(clock, end);
          },
          fetch: async (url, init) => {
            starts.push(clock);
            flight.now += 1;
            flight.most = Math.max(flight.most, flight.now);
            try {
              const response = await own(url, init);
              await new Promise((done) => setTimeout(done, 5));
              return response;
            } finally {
              flight.now -= 1;
            }
          },
        }),
      );
      expect(starts).toHaveLength(list.length);
      for (let index = 1; index < starts.length; index += 1) {
        expect((starts[index] ?? 0) - (starts[index - 1] ?? 0)).toBeGreaterThanOrEqual(3000);
      }
      const lines = readLines(run.state.file);
      expect(lines).toHaveLength(list.length);
      expect(new Set(lines.map((line) => line.caseId))).toEqual(new Set(list.map((c) => c.id)));
      for (const line of lines) expect(line.value).toEqual(expectedReply(list.find((c) => c.id === line.caseId) as E1Case));
      return flight.most;
    };
    expect(await measure(undefined)).toBe(1);
    expect(await measure(3)).toBe(3);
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

    const summary = summarize(lines, [json], list, set, nameIndex, ids, insurers, accountInsurers);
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
    const summary = summarize(readLines(resumed.state.file), [json], list, set, nameIndex, ids, insurers, accountInsurers);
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
    const partial = summarize(lines, [json], list, set, nameIndex, ids, insurers, accountInsurers);
    expect(partial.configurations[0]).toMatchObject({ complete: false, missing: 4, totals: null });

    const resumed = harness(correctSteps([json], list), run.state.file);
    await runE1(resumed.options({ cases: list, configurations: [json] }));
    expect(resumed.ai.calls).toHaveLength(4);
    const summary = summarize(readLines(resumed.state.file), [json], list, set, nameIndex, ids, insurers, accountInsurers);
    expect(summary.configurations[0]).toMatchObject({ complete: true, missing: 0, errors: {} });
    expect(summary.configurations[0]?.totals?.valid.rate).toBe(1);
  });

  it("does not mark unavailable or no-binding as a model result", async () => {
    const list = cases.slice(0, 2);
    const json = configuration("json");
    const run = harness([{ error: platformError(503) }, ...correctSteps([json], list.slice(1))]);
    await runE1(run.options({ cases: list, configurations: [json] }));
    expect(readLines(run.state.file)[0]).toMatchObject({ error: "unavailable" });
    const summary = summarize(readLines(run.state.file), [json], list, set, nameIndex, ids, insurers, accountInsurers);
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
    await expect(runE1(options)).rejects.toThrow(/did not answer.*fetch failed, after 0 s and 0 working lines/);
    const broken = run.options({ fetch: async () => new Response(actPhaseLine("writing") + ACT_WORKING_LINE, { headers: { "Content-Type": ACT_STREAM_TYPE } }) });
    await expect(runE1(broken)).rejects.toThrow(/after 0 s and 2 working lines, the last phase was writing/);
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
    const summary = summarize(readLines(run.state.file), CONFIGURATIONS, cases, set, nameIndex, ids, insurers, accountInsurers);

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
      // Slice 2a Task 9 adds the groups e1-followup and e1-not-followup. Slice 15 Task 5 adds e1-system-id and e1-mixed.
      expect(Object.keys(totals?.groups ?? {})).toHaveLength(21);
      // Slice 2a Task 5: the summary also holds the coverage of the one case whose request names a kind.
      expect(totals?.coverage).toEqual({ cases: 1, matches: { count: 11, of: 11, rate: 1 } });
    }
    expect(summary.configurations.find((item) => item.configuration === "tools:strict-on")).toMatchObject({ method: "tools", strict: true });
    expect(summary.configurations.find((item) => item.configuration === "json")).toMatchObject({ method: "json", strict: null });
  });

  it("gives the mean and the nearest-rank p95 of the durations", () => {
    const list = cases.slice(0, 20);
    const lines: E1Line[] = list.map((c, index) => ({ caseId: c.id, configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: (index + 1) * 100, rateLimited: 0, attempts: 1, attemptDurationsMs: [(index + 1) * 100], value: expectedReply(c) }));
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids, insurers, accountInsurers);
    expect(summary.configurations[0]?.durationMs).toEqual({ mean: 1050, p95: 1900, count: 20 });
  });

  it("does not score a configuration with missing cases, and counts the missing cases", () => {
    const list = cases.slice(0, 3);
    const lines: E1Line[] = [{ caseId: list[0]?.id ?? "", configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: 5, rateLimited: 1, attempts: 2, attemptDurationsMs: [5, 5], value: expectedReply(list[0] as E1Case) }];
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids, insurers, accountInsurers);
    expect(summary.configurations[0]).toMatchObject({ complete: false, missing: 2, results: 1, totals: null, rateLimited429: 1 });
  });

  it("counts the error kinds of the final lines", () => {
    const list = cases.slice(0, 2);
    const lines: E1Line[] = list.map((c) => ({ caseId: c.id, configuration: "json", method: "json", strict: null, model: MODEL, promptHash: "a".repeat(64), durationMs: 5, rateLimited: 0, attempts: 1, attemptDurationsMs: [5], error: "bad-reply" }));
    const summary = summarize(lines, [configuration("json")], list, set, nameIndex, ids, insurers, accountInsurers);
    expect(summary.configurations[0]?.errors).toEqual({ "bad-reply": 2 });
    expect(summary.configurations[0]?.totals?.valid).toEqual({ count: 0, of: 2, rate: 0 });
  });
});

describe("loadE1", () => {
  it("gives the cases, the set, the loaded lookups, the ids that checkOneChange takes, and the insurers", () => {
    const loaded = loadE1();
    expect(loaded.cases).toHaveLength(n);
    expect(loaded.lookups).toEqual(lookups);
    expect(loaded.lookupIds).toEqual(ids);
    expect(loaded.insurers).toEqual(insurers);
    expect(loaded.accountInsurers).toEqual(accountInsurers);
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
    expect(parseRunArgs([])).toEqual({ set: "e1", baseUrl: "http://localhost:8790", configurations: defaults, intervalMs: 3000, maxSetupErrors: 3, outDir: undefined });
    // tools with strict on hangs to the time limit (docs/model-results.md), so only its name runs it.
    expect(DEFAULT_CONFIGURATIONS).toEqual(defaults);
    expect(parseRunArgs(["--methods", "tools:strict-on"]).configurations).toEqual([configuration("tools:strict-on")]);
    expect(CONFIGURATIONS.map((item) => item.key)).toEqual(["tools:strict-off", "tools:strict-on", "response_format:strict-off", "response_format:strict-on", "json"]);
  });

  it("reads the base, the configurations, the interval, and the output folder", () => {
    const args = parseRunArgs(["--base", "http://127.0.0.1:9000", "--methods", "json,tools:strict-on", "--interval-ms", "4500", "--max-setup-errors", "5", "--out", "runs/x"]);
    expect(args).toEqual({ set: "e1", baseUrl: "http://127.0.0.1:9000", configurations: [configuration("json"), configuration("tools:strict-on")], intervalMs: 4500, maxSetupErrors: 5, outDir: "runs/x" });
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

// E5: the rules-request cases through the same runner and the same eval Worker, with the fake AI binding.
const e5Cases = e5CasesJson as E5Case[];
const e5Context = e5ContextJson as E5Context;
const e5Hash = await e5PromptHash(e5Context.worker as RulesRequestContext);
const m = e5Cases.length;

function correctE5Steps(configs: readonly Configuration[], list: readonly E5Case[]): FakeAiStep[] {
  return configs.flatMap((config) =>
    list.map((c) => {
      const text = JSON.stringify(c.expected);
      const reply = config.method === "tools" ? toolCallsReply([{ name: E5_OUTPUT_NAME, arguments: text }]) : choicesReply(text);
      return { reply: withUsage(reply, 700, 15) };
    }),
  );
}

describe("runE5 against the eval Worker with the fake AI binding", () => {
  it("writes one JSON line for each case and configuration, in the line format of E1", async () => {
    const run = harness(correctE5Steps(CONFIGURATIONS, e5Cases));
    await runE5(run.options({ cases: e5Cases, promptHash: e5Hash }));
    expect(run.ai.calls).toHaveLength(m * 5);
    const lines = readLines(run.state.file);
    expect(lines).toHaveLength(m * 5);
    for (const line of lines) {
      expect(line).toMatchObject({ model: MODEL, promptHash: e5Hash, promptTokens: 700, completionTokens: 15, rateLimited: 0, attempts: 1 });
      expect(Object.keys(line).sort()).toEqual(
        ["atLimit", "attemptDurationsMs", "attempts", "caseId", "completionTokens", "configuration", "durationMs", "effort", "firstChunkMs", "longestGapMs", "method", "model", "promptHash", "promptTokens", "rateLimited", "strict", "value"],
      );
      expect(line.value).toEqual(e5Cases.find((c) => c.id === line.caseId)?.expected);
    }
    expect(run.progress.every((text) => text.startsWith("e5 "))).toBe(true);
  });

  it("stops when the eval Worker gives the E1 prompt hash", async () => {
    const run = harness(correctE5Steps([configuration("json")], e5Cases.slice(0, 1)));
    await expect(runE5(run.options({ cases: e5Cases.slice(0, 1), configurations: [configuration("json")], promptHash }))).rejects.toThrow(/prompt hash/);
  });
});

describe("summarizeE5", () => {
  it("scores each configuration with the E5 scorer: 100% for the fixed correct replies", async () => {
    const run = harness(correctE5Steps(DEFAULT_CONFIGURATIONS, e5Cases));
    await runE5(run.options({ cases: e5Cases, configurations: DEFAULT_CONFIGURATIONS, promptHash: e5Hash }));
    const summary = summarizeE5(readLines(run.state.file), DEFAULT_CONFIGURATIONS, e5Cases, e5Context);
    expect(summary.cases).toBe(m);
    const all = { count: m, of: m, rate: 1 };
    const kindOnly = e5Cases.filter((c) => c.kindOnly !== undefined).length;
    for (const item of summary.configurations) {
      expect(item).toMatchObject({ models: [MODEL], promptHashes: [e5Hash], complete: true, missing: 0, results: m, rateLimited429: 0, errors: {} });
      expect(item.tokens).toEqual({ prompt: m * 700, completion: m * 15, callsWithUsage: m });
      expect(item.totals?.parsed).toEqual(all);
      expect(item.totals?.valid).toEqual(all);
      expect(item.totals?.kind).toEqual(all);
      expect(item.totals?.fields.overAll).toEqual({ count: m - kindOnly, of: m - kindOnly, rate: 1 });
      expect(item.totals?.wrongAction).toEqual({ count: 0, of: m - kindOnly, rate: 0 });
      expect(Object.keys(item.totals?.groups ?? {})).toHaveLength(9);
      expect(item.scores).toHaveLength(m);
    }
  });

  it("scores a wrong action and a reply that does not parse", () => {
    const list = e5Cases.filter((c) => c.id === "e5-compare-insurers-01" || c.id === "e5-search-01");
    const line = (c: E5Case, value: unknown): E1Line => ({ caseId: c.id, configuration: "json", method: "json", strict: null, model: MODEL, promptHash: e5Hash, durationMs: 5, rateLimited: 0, attempts: 1, attemptDurationsMs: [5], value });
    const lines = [line(list[0]!, { kind: "search", text: "something else" }), line(list[1]!, { kind: "compare-insurers", left: 27001 })];
    const summary = summarizeE5(lines, [configuration("json")], list, e5Context);
    expect(summary.configurations[0]?.totals?.parsed).toEqual({ count: 1, of: 2, rate: 0.5 });
    expect(summary.configurations[0]?.totals?.wrongAction).toEqual({ count: 1, of: 2, rate: 0.5 });
  });
});

describe("loadE5", () => {
  it("gives the cases and the fixture context", () => {
    const loaded = loadE5();
    expect(loaded.cases).toEqual(e5Cases);
    expect(loaded.context).toEqual(e5Context);
  });
});

describe("parseRunArgs --set", () => {
  it("runs E1 by default, and E5 with --set e5", () => {
    expect(parseRunArgs([]).set).toBe("e1");
    expect(parseRunArgs(["--set", "e5", "--methods", "json"])).toMatchObject({ set: "e5", configurations: [configuration("json")] });
  });

  it.each([[["--set", "e2"]], [["--set"]]])("refuses %j", (argv) => {
    expect(() => parseRunArgs(argv)).toThrow();
  });
});

// The command of pnpm eval:e1 and pnpm eval:e5 (eval/run-e1.mjs), with the fake AI binding, a fake clock,
// and files in memory. It is the code that the script runs, with no real fetch, sleep, or file.
function commandHarness(steps: FakeAiStep[], files: Map<string, string> = new Map()) {
  const run = harness(steps);
  const io: CommandIo = {
    fetch: run.options().fetch,
    now: run.options().now,
    sleep: run.options().sleep,
    progress: run.options().progress,
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  return { run, io, files };
}

describe("runCommand, the eval:e5 command offline", () => {
  it("runs every E5 case through the eval Worker and writes e5.jsonl and e5-summary.json", async () => {
    const { run, io, files } = commandHarness(correctE5Steps(DEFAULT_CONFIGURATIONS, e5Cases));
    const written = await runCommand(parseRunArgs(["--set", "e5"]), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e5.jsonl", summaryFile: "/out/e5-summary.json" });
    expect(run.ai.calls).toHaveLength(m * DEFAULT_CONFIGURATIONS.length);
    expect(readLines(files.get("/out/e5.jsonl") ?? "")).toHaveLength(m * DEFAULT_CONFIGURATIONS.length);
    const summary = JSON.parse(files.get("/out/e5-summary.json") ?? "{}") as E5Summary;
    expect(summary.cases).toBe(m);
    expect(summary.configurations.map((item) => item.configuration)).toEqual(DEFAULT_CONFIGURATIONS.map((item) => item.key));
    for (const item of summary.configurations) expect(item.totals?.kind).toEqual({ count: m, of: m, rate: 1 });
  });

  it("resumes from the lines that e5.jsonl holds", async () => {
    const json = [configuration("json")];
    const first = commandHarness(correctE5Steps(json, e5Cases));
    await runCommand(parseRunArgs(["--set", "e5", "--methods", "json"]), "/out", first.io);
    const kept = new Map([["/out/e5.jsonl", (first.files.get("/out/e5.jsonl") ?? "").split("\n").slice(0, 10).join("\n") + "\n"]]);
    const second = commandHarness(correctE5Steps(json, e5Cases.slice(10)), kept);
    await runCommand(parseRunArgs(["--set", "e5", "--methods", "json"]), "/out", second.io);
    expect(second.run.ai.calls).toHaveLength(m - 10);
  });

  it("keeps the E1 files: e1.jsonl and summary.json", async () => {
    const json = [configuration("json")];
    const { io, files } = commandHarness(correctSteps(json, cases));
    const written = await runCommand(parseRunArgs(["--methods", "json"]), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e1.jsonl", summaryFile: "/out/summary.json" });
    expect(readLines(files.get("/out/e1.jsonl") ?? "")).toHaveLength(n);
    expect((JSON.parse(files.get("/out/summary.json") ?? "{}") as E1Summary).configurations[0]?.totals?.valid).toEqual({ count: n, of: n, rate: 1 });
  });
});

// E6: GLM 5.3 on the whole request, and Clef on the status alone, through the same runner and eval Worker.
const e6Cases = e6CasesJson as E6Case[];
const e6StatusCases = e6Cases.filter((c) => c.expected.kind === "propose-status");
const e6Hash = await e6PromptHash();
const k = e6Cases.length;
const s = e6StatusCases.length;

// The fixed correct GLM reply of one case. For a refusal case, the reply is the request that the words mean, so the
// check refuses it and the refused count is the number of refusal cases.
function correctE6Steps(configs: readonly Configuration[], list: readonly E6Case[]): FakeAiStep[] {
  return configs.flatMap((config) =>
    list.map((c) => {
      const text = JSON.stringify(c.refused ?? c.expected);
      const reply = config.method === "tools" ? toolCallsReply([{ name: E6_OUTPUT_NAME, arguments: text }]) : choicesReply(text);
      return { reply: withUsage(reply, 600, 20) };
    }),
  );
}

// The Clef reply of one status case, with most weight on the label of the expected status, or on another label.
function clefStep(c: E6Case, label?: TargetStatus): FakeAiStep {
  if (c.expected.kind !== "propose-status") throw new Error("Not a status case.");
  const top = label ?? c.expected.status;
  const rest = 0.2 / (TARGET_STATUSES.length - 1);
  return { reply: clefChoiceReply(Object.fromEntries(TARGET_STATUSES.map((item) => [CASE_STATUS_ANSWER_IDS[item], item === top ? 0.8 : rest])), { inputTokens: 250 }) };
}

type E6GlmItem = { configuration: string; totals: { kind: unknown; fields: { overAll: unknown }; model: { kind: unknown; fields: { overAll: unknown } }; refused: unknown; wrongAction: unknown; status: unknown } };
type E6ClefItem = { configuration: string; models: string[]; totals: { status: unknown } };

describe("--effort of the requests in words", () => {
  const effortArgs = (...more: string[]) => parseRunArgs(["--set", "e5", "--methods", "json", ...more]);

  it("sends the effort on each call, and each line records it", async () => {
    const { run, io, files } = commandHarness(correctE5Steps([configuration("json")], e5Cases));
    await runCommand(effortArgs("--effort", "high"), "/out", io);
    expect(run.ai.calls.map(({ inputs }) => inputs.reasoning_effort)).toEqual(e5Cases.map(() => "high"));
    expect(readLines(files.get("/out/e5.jsonl") ?? "").every((line) => line.effort === "high")).toBe(true);
  });

  it("does not put two efforts in one folder", async () => {
    const { run, io } = commandHarness(correctE5Steps([configuration("json")], e5Cases));
    await runCommand(effortArgs(), "/out", io);
    expect(run.ai.calls[0]?.inputs).not.toHaveProperty("reasoning_effort");
    await expect(runCommand(effortArgs("--effort", "high"), "/out", io)).rejects.toThrow("another effort");
  });

  it("refuses the effort where no call takes it", () => {
    expect(parseRunArgs(["--set", "e6", "--methods", "json", "--effort", "high"]).effort).toBe("high");
    for (const argv of [["--set", "e4"], ["--set", "e6"], ["--path", "chat"]]) expect(() => parseRunArgs([...argv, "--effort", "high"])).toThrow("--effort");
  });
});

describe("parseRunArgs --set e6", () => {
  it("runs the four default GLM configurations and Clef by default", () => {
    expect(parseRunArgs(["--set", "e6"]).configurations).toEqual([...DEFAULT_CONFIGURATIONS, CLEF_CONFIGURATION]);
    expect(CLEF_CONFIGURATION).toEqual({ key: "clef", method: "clef" });
  });

  it("takes clef in --methods for E6 only", () => {
    expect(parseRunArgs(["--set", "e6", "--methods", "clef"]).configurations).toEqual([CLEF_CONFIGURATION]);
    expect(parseRunArgs(["--methods", "json,clef", "--set", "e6"]).configurations).toEqual([configuration("json"), CLEF_CONFIGURATION]);
    expect(() => parseRunArgs(["--methods", "clef"])).toThrow(/e6/);
    expect(() => parseRunArgs(["--set", "e5", "--methods", "clef"])).toThrow(/e6/);
  });

  it("keeps the E1 and E5 defaults with no Clef", () => {
    expect(parseRunArgs(["--set", "e5"]).configurations).toEqual(DEFAULT_CONFIGURATIONS);
  });
});

describe("runCommand, the eval:e6 command offline", () => {
  it("runs GLM 5.3 on every E6 case and Clef on every status case, and writes e6.jsonl and e6-summary.json", async () => {
    const steps = [...correctE6Steps(DEFAULT_CONFIGURATIONS, e6Cases), ...e6StatusCases.map((c) => clefStep(c))];
    const { run, io, files } = commandHarness(steps);
    const written = await runCommand(parseRunArgs(["--set", "e6"]), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e6.jsonl", summaryFile: "/out/e6-summary.json" });
    expect(run.ai.calls).toHaveLength(k * DEFAULT_CONFIGURATIONS.length + s);
    expect(run.ai.calls.slice(-s).every((item) => item.model === CLEF)).toBe(true);

    const lines = readLines(files.get("/out/e6.jsonl") ?? "");
    expect(lines).toHaveLength(k * DEFAULT_CONFIGURATIONS.length + s);
    expect(lines.every((line) => line.promptHash === e6Hash)).toBe(true);
    const clefLines = lines.filter((line) => line.configuration === "clef");
    expect(clefLines.map((line) => line.caseId)).toEqual(e6StatusCases.map((c) => c.id));
    for (const line of clefLines) expect(line).toMatchObject({ method: "clef", model: CLEF, promptTokens: 250, confidence: 0.8 });

    const summary = JSON.parse(files.get("/out/e6-summary.json") ?? "{}") as E6Summary;
    expect(summary.cases).toBe(k);
    expect(summary.statusCases).toBe(s);
    expect(summary.configurations.map((item) => item.configuration)).toEqual([...DEFAULT_CONFIGURATIONS.map((item) => item.key), "clef"]);
    const all = { count: k, of: k, rate: 1 };
    const refusals = e6Cases.filter((c) => c.refused !== undefined).length;
    for (const item of summary.configurations.slice(0, -1) as unknown as E6GlmItem[]) {
      // The checked score, the model score before the check, the refused count, and the status-only score.
      expect(item.totals.kind, item.configuration).toEqual(all);
      expect(item.totals.fields.overAll, item.configuration).toEqual(all);
      expect(item.totals.model.kind, item.configuration).toEqual(all);
      expect(item.totals.model.fields.overAll, item.configuration).toEqual(all);
      expect(item.totals.refused, item.configuration).toEqual({ count: refusals, of: k, rate: refusals / k });
      expect(item.totals.wrongAction, item.configuration).toEqual({ count: 0, of: k, rate: 0 });
      expect(item.totals.status, item.configuration).toEqual({ count: s, of: s, rate: 1 });
    }
    const clef = summary.configurations.at(-1) as unknown as E6ClefItem;
    expect(clef.models).toEqual([CLEF]);
    expect(clef.totals).toEqual({ status: { count: s, of: s, rate: 1 } });
  });

  it("scores a wrong Clef label as wrong", async () => {
    const [one, two] = e6StatusCases;
    const steps = [clefStep(one!), clefStep(two!, one!.expected.kind === "propose-status" && one!.expected.status === "Draft" ? "NTU" : "Draft")];
    const lines: E1Line[] = [];
    const run = harness(steps);
    lines.push(...(await runE6(run.options({ cases: [one!, two!], configurations: [CLEF_CONFIGURATION], promptHash: e6Hash }))));
    const summary = summarizeE6(lines, [CLEF_CONFIGURATION], [one!, two!]);
    expect((summary.configurations[0] as unknown as E6ClefItem).totals).toEqual({ status: { count: 1, of: 2, rate: 0.5 } });
  });

  it("does not score Clef until each status case has a model result", () => {
    const summary = summarizeE6([], [CLEF_CONFIGURATION], e6Cases);
    expect(summary.configurations[0]).toMatchObject({ complete: false, missing: s, totals: null });
  });

  it("resumes from the lines that e6.jsonl holds, for GLM and for Clef", async () => {
    const methods = ["--set", "e6", "--methods", "json,clef"];
    const first = commandHarness([...correctE6Steps([configuration("json")], e6Cases), ...e6StatusCases.map((c) => clefStep(c))]);
    await runCommand(parseRunArgs(methods), "/out", first.io);
    const kept = new Map([["/out/e6.jsonl", (first.files.get("/out/e6.jsonl") ?? "").split("\n").slice(0, 10).join("\n") + "\n"]]);
    const second = commandHarness([...correctE6Steps([configuration("json")], e6Cases.slice(10)), ...e6StatusCases.map((c) => clefStep(c))], kept);
    await runCommand(parseRunArgs(methods), "/out", second.io);
    expect(second.run.ai.calls).toHaveLength(k - 10 + s);
  });

  it("loads the E6 cases", () => {
    expect(loadE6().cases).toEqual(e6Cases);
  });
});

// Slice 13 Task 16.
describe("the chat path of E1", () => {
  it("is an option of E1 only, with the method of the act route", () => {
    expect(parseRunArgs(["--path", "chat"])).toMatchObject({ set: "e1", path: "chat", configurations: [configuration("response_format:strict-on")] });
    expect(() => parseRunArgs(["--path", "chat", "--set", "e5"])).toThrow("--path chat needs --set e1 or --set e6.");
    expect(parseRunArgs(["--path", "chat", "--set", "e6"])).toMatchObject({ set: "e6", path: "chat" });
    expect(() => parseRunArgs(["--path", "browser"])).toThrow("--path takes chat.");
  });

  it("stops when the chat does not answer, and keeps the lines", async () => {
    const { io, files } = commandHarness([]);
    const refuse = async () => new Response("{}", { status: 500 });
    await expect(runCommand(parseRunArgs(["--path", "chat"]), "/out", { ...io, fetch: refuse })).rejects.toThrow("chat errors in a row");
    expect((files.get("/out/e1-chat-words.jsonl") ?? "").trim().split("\n")).toHaveLength(3);
  });

  it("runs E6 with the chat only, and writes its own files", async () => {
    const { io, files } = commandHarness([]);
    const urls: string[] = [];
    const answer = async (url: string) => {
      urls.push(url);
      return chatReply(say("Which case?"), done());
    };
    await runCommand(parseRunArgs(["--path", "chat", "--set", "e6"]), "/out", { ...io, fetch: answer });
    expect(new Set(urls)).toEqual(new Set([`${BASE}/chat`]));
    expect((files.get("/out/e6-chat.jsonl") ?? "").trim().split("\n")).toHaveLength(e6Cases.length);
    expect(JSON.parse(files.get("/out/e6-chat-summary.json") ?? "")).toMatchObject({ cases: e6Cases.length, errors: [], totals: { groups: { none: { kind: { count: 6, of: 6 } } } } });
    // A second run with the same folder sends nothing.
    urls.length = 0;
    await runCommand(parseRunArgs(["--path", "chat", "--set", "e6"]), "/out", { ...io, fetch: answer });
    expect(urls).toEqual([]);
  });

  it("gives the edit the set after the save of the first proposal of a follow-up case", async () => {
    const c = cases.find(({ id }) => id === "e1-not-followup-01")!;
    const { run } = commandHarness(correctSteps([configuration("response_format:strict-on")], [c]));
    const post = (body: object) => run.options().fetch(`${BASE}/e1`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caseId: c.id, method: "response_format", strict: true, ...body }) });
    expect((await post({ saved: true })).status).toBe(400);
    expect((await post({ request: c.request, saved: true })).status).toBe(200);
    const sent = JSON.stringify(run.ai.calls);
    expect(sent).toContain("Rivers and the sea only.");
    expect(sent).not.toContain("The previous proposal on this scheme, as names only");
  });

  it("gives the eval Worker the words in place of the request of the case", async () => {
    const step = correctSteps([configuration("response_format:strict-on")], [cases[0]!]);
    const { run } = commandHarness(step);
    const body = { caseId: cases[0]!.id, method: "response_format", strict: true, request: "Words of the chat" };
    const response = await run.options().fetch(`${BASE}/e1`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    expect(JSON.stringify(run.ai.calls)).toContain("Words of the chat");
  });
});

describe("the parts set beside E1", () => {

  const strict = [configuration("response_format:strict-on")];

  it("scores each expected reply as correct, and writes its own files", async () => {
    const { run, io, files } = commandHarness(correctSteps(strict, E1_PARTS));
    const written = await runCommand(parseRunArgs(["--cases", "parts", "--methods", "response_format:strict-on"]), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e1-parts.jsonl", summaryFile: "/out/e1-parts-summary.json" });
    expect(run.ai.calls).toHaveLength(E1_PARTS.length);
    expect(run.ai.calls.filter((call) => JSON.stringify(call).includes("The question of Assist that the person answered"))).toHaveLength(3);
    const totals = (JSON.parse(files.get(written.summaryFile) ?? "{}") as E1Summary).configurations[0]?.totals;
    expect([totals?.valid, totals?.target.overAll, totals?.afterValue.overAll].map((measure) => measure?.count)).toEqual(Array(3).fill(E1_PARTS.length));
  });

  it("starts the request in two messages with its first message, and keeps the ids out of E1", () => {
    for (const { before, request } of E1_PARTS) if (before !== undefined) expect(request.startsWith(`${before}\n`)).toBe(true);
    expect(E1_PARTS.filter(({ id }) => cases.some((c) => c.id === id))).toEqual([]);
    expect(() => parseRunArgs(["--cases", "parts", "--set", "e5"])).toThrow("--cases parts needs --set e1.");
  });
});
