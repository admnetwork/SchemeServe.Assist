import { describe, expect, it } from "vitest";
import { col, page, q, setOf, yesNo } from "../../test/property-owners-set";
import { FakeAi, choicesReply, clefChoiceReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { MAPPING_SCHEMA } from "../../src/domain/ingest/mapping-schema";
import { mappingContext } from "../../src/domain/ingest/mapping-context";
import { setBehaviour } from "../../src/domain/ingest/set-behaviour";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { Question, QuestionSet } from "../../src/domain/question-set/types";
import { CLEF, CLEF_FLASH } from "../../src/worker/decision";
import { mapSubmissionMessages } from "../../src/worker/prompts/map-submission";
import { E3_OUTPUT_NAME, e3InputHash, e3PromptHash } from "../prompt";
import { UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "../../src/domain/ingest/units";
import {
  CLEF_CONFIGURATION,
  CLEF_FLASH_CONFIGURATION,
  E3_DEFAULT_CONFIGURATIONS,
  EVAL_SETS,
  e3Plan,
  loadE3,
  parseRunArgs,
  readLines,
  readLookupsFile,
  runCommand,
  type CommandIo,
  type E3Summary,
} from "../runner";
import worker from "../worker";
import { clefItems, destinationKey, expectedMapping, type E3Cases } from "./score";

// E3 offline: the runner, the eval Worker, and the fake AI binding. No test calls a real model.
// The question set is synthetic. It holds each question that a misfit or a gate of cases.json names, with the expected
// options and one more option. One column takes its options from a data lookup. Every name and option is made up or
// comes from cases.json.

const MODEL = "@cf/zai-org/glm-5.3";
const BASE = "http://localhost:8790";
const TRADE_LOOKUP = 8001;
const SET_FILE = "/inputs/e3-set.json";
const LOOKUPS_FILE = "/inputs/e3-lookups.json";

const input = loadE3();
const cases: E3Cases = input.cases;
const items = clefItems(cases);

// The question of an item, by the name that the set gives it.
function nameOf(destination: { kind: string; name?: string; table?: string; column?: string }): string {
  return destination.kind === "cell" ? `${destination.table}_${destination.column}` : destination.name!;
}

// The options of each question that the items name: the expected options of every item, then "Synthetic other".
function optionsByName(): Map<string, string[]> {
  const options = new Map<string, string[]>();
  for (const item of items) {
    const name = nameOf(item.destination);
    const list = options.get(name) ?? [];
    for (const option of item.expected) if (!list.includes(option)) list.push(option);
    options.set(name, list);
  }
  for (const list of options.values()) list.push("Synthetic other");
  return options;
}

function syntheticSet(): QuestionSet {
  const options = optionsByName();
  const asOptions = (list: string[]) => list.map((value) => ({ key: value, value }));
  const questions: Question[] = [];
  const columns = [];
  const gates = new Set(items.filter((item) => item.kind === "gate").map((item) => nameOf(item.destination)));
  for (const [name, list] of options) {
    const yes = gates.has(name);
    if (name.startsWith("MP_")) {
      const column = name.slice(3);
      columns.push(
        column === "Trade"
          ? col(column, "FileLookup", { fileLookup: String(TRADE_LOOKUP) })
          : col(column, yes ? "Radio" : "DropDown", { options: yes ? yesNo() : asOptions(list) }),
      );
    } else {
      questions.push(q(name, yes ? "Radio" : "DropDown", { text: `Synthetic question ${name}`, options: yes ? yesNo() : asOptions(list) }));
    }
  }
  return setOf([page("Page1", questions), page("Page2", [q("MP", "MultiPage", { columns })])]);
}

// A saved reply of GET /datalookups/{id}: the rows of the lookup, with the option in the first column.
function lookupsFile(): string {
  const trade = optionsByName().get("MP_Trade") ?? [];
  return JSON.stringify([{ dataLookupId: TRADE_LOOKUP, rowCount: trade.length, rows: trade.map((value) => ({ items: [value, "x"] })) }]);
}

// The Clef reply with most weight on the expected option of the item.
function clefStep(itemId: string, wrong = false): FakeAiStep {
  const item = items.find((entry) => entry.id === itemId)!;
  const list = item.kind === "gate" ? ["Yes", "No"] : optionsByName().get(nameOf(item.destination))!;
  const target = wrong ? list.findIndex((option) => !item.expected.includes(option)) : list.indexOf(item.expected[0]!);
  const probabilities = Object.fromEntries(list.map((_option, index) => [`option_${index + 1}`, index === target ? 0.9 : 0.1 / (list.length - 1)]));
  return { reply: clefChoiceReply(probabilities, { inputTokens: 300 }) };
}

function glmStep(caseId: string): FakeAiStep {
  const c = cases.cases.find((entry) => entry.id === caseId)!;
  return { reply: withUsage(choicesReply(JSON.stringify(expectedMapping(c))), 5000, 800) };
}

function harness(steps: FakeAiStep[], files = new Map<string, string>([[SET_FILE, JSON.stringify(syntheticSet())], [LOOKUPS_FILE, lookupsFile()]])) {
  const ai = new FakeAi(steps);
  const env = { AI: ai, AI_MODEL: MODEL };
  let clock = 0;
  const progress: string[] = [];
  const io: CommandIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), env),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    progress: (text) => progress.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
  };
  return { ai, io, files, progress };
}

const ARGS = ["--set", "e3", "--question-set", SET_FILE, "--lookups", LOOKUPS_FILE];

describe("the synthetic E3 set", () => {
  it("parses, and names each misfit and gate question", () => {
    const parsed = parseQuestionSet(JSON.parse(JSON.stringify(syntheticSet())));
    expect(parsed.ok).toBe(true);
  });
});

describe("parseRunArgs --set e3", () => {
  it("adds E3 to the sets, with GLM 5.3 by response_format with strict on, Clef, and Clef-flash by default", () => {
    expect(EVAL_SETS).toContain("e3");
    const args = parseRunArgs(ARGS);
    expect(args.configurations).toEqual(E3_DEFAULT_CONFIGURATIONS);
    expect(E3_DEFAULT_CONFIGURATIONS.map((config) => config.key)).toEqual(["response_format:strict-on", "clef", "clef-flash"]);
    expect(CLEF_FLASH_CONFIGURATION).toEqual({ key: "clef-flash", method: "clef-flash" });
    expect(args).toMatchObject({ set: "e3", questionSet: SET_FILE, lookups: LOOKUPS_FILE });
  });

  it("takes clef-flash with --set e3 only, and clef with e3 or e6", () => {
    expect(parseRunArgs([...ARGS, "--methods", "clef-flash"]).configurations).toEqual([CLEF_FLASH_CONFIGURATION]);
    expect(parseRunArgs([...ARGS, "--methods", "clef"]).configurations).toEqual([CLEF_CONFIGURATION]);
    expect(() => parseRunArgs(["--set", "e6", "--methods", "clef-flash"])).toThrow(/e3/);
    expect(() => parseRunArgs(["--methods", "clef"])).toThrow(/e6/);
  });

  it("takes --question-set and --lookups with --set e3 only", () => {
    expect(() => parseRunArgs(["--question-set", SET_FILE])).toThrow(/e3/);
    expect(() => parseRunArgs(["--set", "e5", "--lookups", LOOKUPS_FILE])).toThrow(/e3/);
  });
});

describe("readLookupsFile", () => {
  it("reads saved replies of GET /datalookups/{id}, with the options from the first column", () => {
    const read = readLookupsFile(lookupsFile());
    expect([...read.keys()]).toEqual([String(TRADE_LOOKUP)]);
    expect(read.get(String(TRADE_LOOKUP))).toEqual(optionsByName().get("MP_Trade"));
  });

  it.each([["not JSON", "{"], ["not a list", "{}"], ["a row with no items", JSON.stringify([{ dataLookupId: 1, rows: [{}] }])], ["no id", JSON.stringify([{ rows: [] }])]])(
    "refuses a file that is %s, with fixed text",
    (_name, text) => {
      expect(() => readLookupsFile(text)).toThrow();
    },
  );
});

describe("e3Plan", () => {
  const set = syntheticSet();
  const lookups = readLookupsFile(lookupsFile());

  it("gives one GLM unit for each case when the context fits, with the whole submission and the curated context", () => {
    const plan = e3Plan(input, set, lookups);
    expect(plan.glm.map((item) => item.id)).toEqual(cases.cases.map((c) => c.id));
    for (const item of plan.glm) {
      const c = cases.cases.find((entry) => entry.id === item.caseId)!;
      expect(item.submission).toBe(input.submissions.get(c.submission));
      expect(item.context).toEqual(mappingContext(setBehaviour(set, c.quoteType), lookups));
    }
    expect(plan.lookupsNotRead).toEqual([]);
  });

  it("slices a case by pages when the context does not fit, and lists every page once", () => {
    const c = cases.cases[0]!;
    const context = mappingContext(setBehaviour(set, c.quoteType), lookups);
    const submission = input.submissions.get(c.submission)!;
    const whole = Math.ceil(new TextEncoder().encode(submission).length / 3) + Math.ceil(new TextEncoder().encode(JSON.stringify(context)).length / 3) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;
    const plan = e3Plan(input, set, lookups, whole - 1);
    const units = plan.glm.filter((item) => item.caseId === c.id);
    expect(units.map((item) => item.id)).toEqual([`${c.id}~unit-1`, `${c.id}~unit-2`]);
    expect(units.flatMap((item) => item.pageIds)).toEqual(["Page1", "Page2"]);
  });

  it("gives Clef one value and one option list, or one gate with its evidence, for each item", () => {
    const plan = e3Plan(input, set, lookups);
    expect(plan.clef.map((item) => item.id)).toEqual(items.map((item) => item.id));
    expect(plan.clefNotRun).toEqual([]);
    for (const run of plan.clef) {
      const item = items.find((entry) => entry.id === run.id)!;
      if (item.kind === "misfit") expect(run.input).toEqual({ kind: "misfit", question: expect.anything(), value: item.value, options: expect.any(Array) });
      else expect(run.input).toEqual({ kind: "gate", question: expect.anything(), evidence: item.evidence, options: ["Yes", "No"] });
      for (const option of item.expected) expect(run.input.options).toContain(option);
    }
  });

  it("does not run Clef on an item whose lookup was not read, and lists the lookup", () => {
    const plan = e3Plan(input, set, new Map());
    const trade = items.filter((item) => nameOf(item.destination) === "MP_Trade").map((item) => item.id);
    expect(trade.length).toBeGreaterThan(0);
    expect(plan.clefNotRun).toEqual(trade.map((id) => ({ id, reason: "lookup-not-read" })));
    expect(plan.clef.map((item) => item.id)).not.toContain(trade[0]);
    expect(plan.lookupsNotRead).toEqual([String(TRADE_LOOKUP)]);
  });
});

describe("the eval Worker, POST /e3", () => {
  const set = syntheticSet();
  const lookups = readLookupsFile(lookupsFile());
  const plan = e3Plan(input, set, lookups);
  const post = (body: unknown) => new Request(`${BASE}/e3`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("maps one unit with the messages and the strict schema of the act route", async () => {
    const unit = plan.glm[0]!;
    const ai = new FakeAi([glmStep(unit.caseId)]);
    const response = await worker.fetch(post({ caseId: unit.id, method: "response_format", strict: true, submission: unit.submission, context: unit.context }), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ caseId: unit.id, method: "response_format", strict: true, model: MODEL, promptHash: await e3PromptHash(), promptTokens: 5000, completionTokens: 800 });
    expect(body.value).toEqual(expectedMapping(cases.cases[0]!));
    expect(ai.calls[0]!.inputs).toEqual({
      messages: mapSubmissionMessages(unit.context, unit.submission),
      response_format: { type: "json_schema", json_schema: { name: E3_OUTPUT_NAME, schema: MAPPING_SCHEMA, strict: true } },
    });
  });

  it.each([
    [CLEF, "clef"],
    [CLEF_FLASH, "clef-flash"],
  ] as const)("asks %s for one option and gives the option and its score", async (model, method) => {
    const run = plan.clef[0]!;
    const ai = new FakeAi([clefStep(run.id)]);
    const response = await worker.fetch(post({ caseId: run.id, method, ...run.input }), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(200);
    const item = items.find((entry) => entry.id === run.id)!;
    expect(await response.json()).toMatchObject({ caseId: run.id, method, strict: null, model, value: { option: item.expected[0], score: 0.9 }, promptTokens: 300 });
    expect(ai.calls[0]!.model).toBe(model);
  });

  it("records a model error with its kind", async () => {
    const run = plan.clef[0]!;
    const response = await worker.fetch(post({ caseId: run.id, method: "clef", ...run.input }), { AI: new FakeAi([{ error: platformError(429) }]), AI_MODEL: MODEL });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ caseId: run.id, error: "rate-limited" });
  });

  it.each([
    ["an unknown case id", () => ({ caseId: "e3-s9", method: "response_format", strict: true, submission: "x", context: plan.glm[0]!.context })],
    ["a unit of an unknown case", () => ({ caseId: "e3-s9~unit-1", method: "json", submission: "x", context: plan.glm[0]!.context })],
    ["a context with an answer", () => ({ caseId: "e3-s1", method: "json", submission: "x", context: { ...plan.glm[0]!.context, answers: {} } })],
    ["no submission", () => ({ caseId: "e3-s1", method: "json", context: plan.glm[0]!.context })],
    ["a Clef item id with a GLM method", () => ({ caseId: plan.clef[0]!.id, method: "json", submission: "x", context: plan.glm[0]!.context })],
    ["an unknown Clef item id", () => ({ ...plan.clef[0]!.input, caseId: "e3-s1/misfit/X#0", method: "clef" })],
    ["a Clef body with one option", () => ({ ...plan.clef[0]!.input, options: ["Yes"], caseId: plan.clef[0]!.id, method: "clef" })],
    ["a Clef body with strict", () => ({ ...plan.clef[0]!.input, caseId: plan.clef[0]!.id, method: "clef", strict: true })],
  ])("gives 400 for %s, and calls no model", async (_name, build) => {
    const ai = new FakeAi([]);
    const response = await worker.fetch(post(build()), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });
});

describe("runCommand, the eval:e3 command offline", () => {
  const plan = e3Plan(input, syntheticSet(), readLookupsFile(lookupsFile()));
  const steps = (): FakeAiStep[] => [...plan.glm.map((item) => glmStep(item.caseId)), ...plan.clef.map((run) => clefStep(run.id)), ...plan.clef.map((run) => clefStep(run.id))];

  it("runs the mapping task and both Clef models on every item, and writes e3.jsonl and e3-summary.json with full scores", async () => {
    const { ai, io, files, progress } = harness(steps());
    const written = await runCommand(parseRunArgs(ARGS), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e3.jsonl", summaryFile: "/out/e3-summary.json" });
    const k = plan.glm.length;
    const n = plan.clef.length;
    expect(ai.calls).toHaveLength(k + 2 * n);
    expect(ai.calls.slice(0, k).every((call) => call.model === MODEL)).toBe(true);
    expect(ai.calls.slice(k, k + n).every((call) => call.model === CLEF)).toBe(true);
    expect(ai.calls.slice(k + n).every((call) => call.model === CLEF_FLASH)).toBe(true);

    // Each line holds the hash of the prompt and of the inputs of the run: each unit and each Clef input.
    const hash = await e3InputHash(plan);
    expect(hash).not.toBe(await e3PromptHash());
    const lines = readLines(files.get("/out/e3.jsonl") ?? "");
    expect(lines).toHaveLength(k + 2 * n);
    expect(lines.every((line) => line.promptHash === hash)).toBe(true);

    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    expect(summary).toMatchObject({ cases: cases.cases.length, units: k, clefItems: items.length, clefNotRun: [], lookupsNotRead: [] });
    const [glm, clef, flash] = summary.configurations as unknown as { configuration: string; complete: boolean; totals: Record<string, any> }[];
    expect(glm!.configuration).toBe("response_format:strict-on");
    expect(glm!.complete).toBe(true);
    const facts = cases.cases.reduce((sum, c) => sum + c.facts.length, 0);
    expect(glm!.totals.facts.value.overAll).toEqual({ count: facts, of: facts, rate: 1 });
    expect(glm!.totals.misfits.clarified.rate).toBe(1);
    expect(glm!.totals.gates.correct.rate).toBe(1);
    expect(glm!.totals.quotes.failed.count).toBe(0);
    for (const item of [clef!, flash!]) {
      expect(item.complete).toBe(true);
      expect(item.totals.accuracy).toEqual({ count: items.length, of: items.length, rate: 1 });
      expect(item.totals.thresholds.find((t: { threshold: number }) => t.threshold === 0.85).preselected.rate).toBe(1);
    }
    // Progress text holds counts only.
    for (const text of progress) for (const c of cases.cases) expect(text).not.toContain(input.submissions.get(c.submission)!.slice(0, 40));
  });

  it("scores a wrong Clef option as wrong, and an item that was not run as not correct", async () => {
    const wrongPlan = e3Plan(input, syntheticSet(), new Map());
    const { io, files } = harness([...wrongPlan.clef.map((run, index) => clefStep(run.id, index === 0))], new Map([[SET_FILE, JSON.stringify(syntheticSet())]]));
    await runCommand(parseRunArgs(["--set", "e3", "--question-set", SET_FILE, "--methods", "clef"]), "/out", io);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    expect(summary.clefNotRun.length).toBeGreaterThan(0);
    expect(summary.lookupsNotRead).toEqual([String(TRADE_LOOKUP)]);
    const clef = summary.configurations[0] as unknown as { totals: { accuracy: unknown } };
    const correct = wrongPlan.clef.length - 1;
    expect(clef.totals.accuracy).toEqual({ count: correct, of: items.length, rate: correct / items.length });
  });

  it("resumes from the lines that e3.jsonl holds", async () => {
    const first = harness(steps());
    await runCommand(parseRunArgs(ARGS), "/out", first.io);
    const kept = new Map(first.files);
    kept.set("/out/e3.jsonl", (first.files.get("/out/e3.jsonl") ?? "").split("\n").slice(0, 3).join("\n") + "\n");
    const second = harness([...plan.glm.slice(3).map((item) => glmStep(item.caseId)), ...plan.clef.map((run) => clefStep(run.id)), ...plan.clef.map((run) => clefStep(run.id))], kept);
    await runCommand(parseRunArgs(ARGS), "/out", second.io);
    expect(second.ai.calls).toHaveLength(plan.glm.length - 3 + 2 * plan.clef.length);
  });

  it.each([
    ["the lookups file", (files: Map<string, string>) => files.set(LOOKUPS_FILE, "[]")],
    ["the question set", (files: Map<string, string>) => files.set(SET_FILE, JSON.stringify(setOf([...syntheticSet().questionPages, page("Page3", [q("Extra", "Text")])])))],
  ])("does not resume over lines of other inputs when %s changes, and makes no call", async (_name, change) => {
    const first = harness(steps());
    await runCommand(parseRunArgs(ARGS), "/out", first.io);
    const kept = new Map(first.files);
    kept.set("/out/e3.jsonl", (first.files.get("/out/e3.jsonl") ?? "").split("\n").slice(0, 3).join("\n") + "\n");
    change(kept);
    const second = harness(steps(), kept);
    await expect(runCommand(parseRunArgs(ARGS), "/out", second.io)).rejects.toThrow(/another prompt hash/);
    expect(second.ai.calls).toEqual([]);
  });

  it("stops before any call when the question set file does not exist", async () => {
    const { ai, io } = harness([], new Map());
    await expect(runCommand(parseRunArgs(ARGS), "/out", io)).rejects.toThrow(/question set/);
    expect(ai.calls).toEqual([]);
  });

  it("uses the keys of the destinations that the scorer uses", () => {
    for (const run of plan.clef) {
      const item = items.find((entry) => entry.id === run.id)!;
      expect(run.id.endsWith(destinationKey(item.destination, cases.schemes[String(cases.cases[0]!.schemeId)]!))).toBe(true);
    }
  });
});
