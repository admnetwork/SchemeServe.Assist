import { describe, expect, it } from "vitest";
import { col, page, q, setOf, yesNo } from "../../test/property-owners-set";
import { FakeAi, choicesReply, clefChoiceReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { EXTRACTION_SCHEMA, unitSchema } from "../../src/domain/ingest/mapping-schema";
import { factsFromExtraction } from "../../src/domain/ingest/extraction";
import { contextOfPages, contextText, mappingContext } from "../../src/domain/ingest/mapping-context";
import { setBehaviour } from "../../src/domain/ingest/set-behaviour";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { Question, QuestionSet } from "../../src/domain/question-set/types";
import { CLEF, CLEF_FLASH } from "../../src/worker/decision";
import { mapSubmissionMessages } from "../../src/worker/prompts/map-submission";
import { extractFactsMessages } from "../../src/worker/prompts/extract-facts";
import { E3_EXTRACT_OUTPUT_NAME, E3_OUTPUT_NAME, e3InputHash, e3PromptHash } from "../prompt";
import { estimateTokens, sliceForModel, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_PARALLEL_LIMIT, UNIT_RESERVED_TOKENS } from "../../src/domain/ingest/units";
import {
  CLEF_CONFIGURATION,
  CLEF_FLASH_CONFIGURATION,
  E3_DEFAULT_CONFIGURATIONS,
  E3_DEFAULT_QUESTION_SET,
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
import { clefItems, destinationKey, expectedExtraction, expectedUnitReply, type E3Cases } from "./score";

// The most questions of a unit in these runs, so that a case has more than one unit.
const UNIT_QUESTIONS = 40;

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
  // Each other question, table, and column that an expected fact names, as text, so that each unit can take its facts.
  const named = new Set([...questions.map((question) => question.formName), ...columns.map((column) => `MP_${column.formName}`)]);
  const tables = new Map<string, ReturnType<typeof col>[]>([["MP", columns]]);
  for (const c of cases.cases) {
    for (const destination of c.facts.flatMap((fact) => [fact.destination, ...(fact.accept ?? []).map((item) => item.destination)])) {
      const name = destination.kind === "cell" ? `${destination.table}_${destination.column}` : destination.kind === "question" || destination.kind === "part" ? destination.name : null;
      if (name === null || named.has(name)) continue;
      named.add(name);
      if (destination.kind === "cell") {
        const list = tables.get(destination.table) ?? [];
        list.push(col(destination.column, "Text"));
        tables.set(destination.table, list);
      } else questions.push(q(name, "Text", { text: `Synthetic question ${name}` }));
    }
  }
  const multiRow = [...tables].map(([table, list]) => q(table, "MultiPage", { columns: list }));
  // Two pages of text questions before the questions of the cases, so that each case has several units of at most
  // UNIT_QUESTIONS questions.
  const filler = (pageId: string) => page(pageId, Array.from({ length: UNIT_QUESTIONS }, (_value, index) => q(`${pageId}_Q${index + 1}`, "Text", { text: `Synthetic text ${index + 1}` })));
  return setOf([filler("Filler1"), filler("Filler2"), page("Page1", questions), page("Page2", multiRow)]);
}

// The values of the expected facts of MP_Trade, which a lookup must hold for code to match them.
function tradeFactValues(): string[] {
  return cases.cases.flatMap((c) => c.facts.filter((fact) => fact.destination.kind === "cell" && fact.destination.column === "Trade").map((fact) => String(fact.value)));
}

// A saved lookups file whose trade lookup is a long list: the options of the items, the trade fact values, and
// synthetic options up to 300.
function longLookupsFile(): string {
  const trade = [...new Set([...(optionsByName().get("MP_Trade") ?? []), ...tradeFactValues()])];
  for (let index = trade.length; index < 300; index += 1) trade.push(`Synthetic trade ${index + 1}`);
  return JSON.stringify([{ dataLookupId: TRADE_LOOKUP, rowCount: trade.length, rows: trade.map((value) => ({ items: [value, "x"] })) }]);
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

// The GLM reply of one call: the expected facts for the extract call "<case id>~extract", and the expected dispositions
// of every fact for a unit. Code drops the dispositions whose destination is not on the pages of the unit.
function glmStep(itemId: string): FakeAiStep {
  const [caseId, part] = itemId.split("~");
  const c = cases.cases.find((entry) => entry.id === caseId)!;
  const value = part === "extract" ? expectedExtraction(c) : expectedUnitReply(c);
  return { reply: withUsage(choicesReply(JSON.stringify(value)), 5000, 800) };
}

// The reply of a GLM unit when MP_Trade is a long list: the model gives each trade value as the submission writes it,
// in other case and with more white space, and maps the misfit of the trade as written too. Code matches the values.
function glmLongStep(itemId: string): FakeAiStep {
  const [caseId, part] = itemId.split("~");
  if (part === "extract") return glmStep(itemId);
  const c = cases.cases.find((entry) => entry.id === caseId)!;
  const facts = expectedExtraction(c).facts;
  const dispositions = (expectedUnitReply(c).dispositions as Record<string, any>[]).map((d) => {
    if (d.destination?.kind !== "cell" || d.destination.column !== "Trade") return d;
    if (d.state === "mapped") return { ...d, value: ` ${String(d.value).toLowerCase().replace(/ /g, "  ")} ` };
    const fact = facts[Number(String(d.factId).slice("fact-".length)) - 1]!;
    return { factId: d.factId, state: "mapped", destination: d.destination, value: fact.value };
  });
  return { reply: withUsage(choicesReply(JSON.stringify({ dispositions })), 5000, 800) };
}

// The step of one request to the eval Worker, by its caseId and method. The runner sends up to UNIT_PARALLEL_LIMIT
// requests at one time, and the order in which they reach the AI binding can change. So each request gets a fake AI
// binding of its own, with the step of its own item. calls holds every call of every binding, in call order.
type StepOf = (caseId: string, method: string) => FakeAiStep | undefined;

// The step of each item of a run with the expected answers.
const expectedStep: StepOf = (caseId, method) => (method === "clef" || method === "clef-flash" ? clefStep(caseId) : glmStep(caseId));

function harness(stepOf: StepOf, files = new Map<string, string>([[SET_FILE, JSON.stringify(syntheticSet())], [LOOKUPS_FILE, lookupsFile()]])) {
  const ai = { calls: [] as FakeAi["calls"] };
  const envOf = (init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { caseId: string; method: string };
    const step = stepOf(body.caseId, body.method);
    const fake = new FakeAi(step === undefined ? [] : [step]);
    const binding = {
      run: (model: string, inputs: Record<string, unknown>) => {
        const result = fake.run(model, inputs);
        ai.calls.push(...fake.calls.splice(0));
        return result;
      },
    };
    return { AI: binding, AI_MODEL: MODEL };
  };
  let clock = 0;
  const progress: string[] = [];
  const flight = { now: 0, most: 0 };
  const io: CommandIo = {
    fetch: async (url, init) => {
      flight.now += 1;
      flight.most = Math.max(flight.most, flight.now);
      try {
        return await worker.fetch(new Request(url, init), envOf(init));
      } finally {
        flight.now -= 1;
      }
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    progress: (text) => progress.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  return { ai, io, files, progress, flight };
}

const ARGS = ["--set", "e3", "--question-set", SET_FILE, "--lookups", LOOKUPS_FILE, "--unit-questions", String(UNIT_QUESTIONS)];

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

  // The UI export of a question set does not parse: parseQuestionSet needs the shape of the API reply.
  it("reads the API reply of the dev question set of scheme 71616 by default", () => {
    expect(E3_DEFAULT_QUESTION_SET).toBe("questionset-175267-dev-api.json");
  });

  it("takes clef-flash with --set e3 only, and clef with e3 or e6", () => {
    expect(parseRunArgs([...ARGS, "--methods", "clef-flash"]).configurations).toEqual([CLEF_FLASH_CONFIGURATION]);
    expect(parseRunArgs([...ARGS, "--methods", "clef"]).configurations).toEqual([CLEF_CONFIGURATION]);
    expect(() => parseRunArgs(["--set", "e6", "--methods", "clef-flash"])).toThrow(/e3/);
    expect(() => parseRunArgs(["--methods", "clef"])).toThrow(/e6/);
  });

  // T9c (Nic, 2026-11-27): --effort sets the reasoning effort of the GLM calls of E3 only.
  it("takes --effort max, high, or low with --set e3 only, and has no effort by default", () => {
    expect(parseRunArgs(ARGS).effort).toBeUndefined();
    expect(parseRunArgs([...ARGS, "--effort", "high"]).effort).toBe("high");
    expect(parseRunArgs([...ARGS, "--effort", "low"]).effort).toBe("low");
    expect(parseRunArgs([...ARGS, "--effort", "max"]).effort).toBe("max");
    expect(() => parseRunArgs([...ARGS, "--effort", "medium"])).toThrow(/--effort/);
    expect(() => parseRunArgs(["--effort", "low"])).toThrow(/e3/);
    expect(() => parseRunArgs(["--set", "e6", "--effort", "low"])).toThrow(/e3/);
  });

  it("takes --unit-questions as a number or none with --set e3 only, and uses the size of the product by default", () => {
    expect(parseRunArgs(["--set", "e3"]).unitQuestions).toBeUndefined();
    expect(parseRunArgs(["--set", "e3", "--unit-questions", "120"]).unitQuestions).toBe(120);
    expect(parseRunArgs(["--set", "e3", "--unit-questions", "none"]).unitQuestions).toBe(Number.POSITIVE_INFINITY);
    for (const value of ["0", "1.5", "all", "-3"]) expect(() => parseRunArgs(["--set", "e3", "--unit-questions", value])).toThrow(/--unit-questions/);
    expect(() => parseRunArgs(["--unit-questions", "40"])).toThrow(/e3/);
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

  it("gives each case several GLM units of whole pages with at most 40 questions, each with the whole submission", () => {
    const plan = e3Plan(input, set, lookups, undefined, UNIT_QUESTIONS);
    for (const c of cases.cases) {
      const units = plan.glm.filter((item) => item.caseId === c.id);
      expect(units.length).toBeGreaterThanOrEqual(3);
      expect(units.map((item) => item.id)).toEqual(units.map((_item, index) => `${c.id}~unit-${index + 1}`));
      expect(units.flatMap((item) => item.pageIds)).toEqual(["Filler1", "Filler2", "Page1", "Page2"]);
      expect(units.slice(0, 2).map((item) => item.pageIds)).toEqual([["Filler1"], ["Filler2"]]);
      // One extract call for the case, with the whole submission.
      expect(plan.extract.filter((item) => item.caseId === c.id)).toEqual([{ id: `${c.id}~extract`, caseId: c.id, submission: input.submissions.get(c.submission) }]);
      const context = mappingContext(setBehaviour(set, c.quoteType), lookups);
      for (const unit of units) {
        expect(unit.submission).toBe(input.submissions.get(c.submission));
        expect(unit.context).toEqual(contextOfPages(context.pages.filter((p) => unit.pageIds.includes(p.pageId)), lookups));
        const count = unit.context.pages.reduce((sum, p) => sum + p.questions.length, 0);
        expect(count <= UNIT_QUESTIONS || unit.pageIds.length === 1).toBe(true);
      }
    }
    expect(plan.lookupsNotRead).toEqual([]);
  });

  it("also slices a case by the window, and lists every page once", () => {
    const c = cases.cases[0]!;
    const context = mappingContext(setBehaviour(set, c.quoteType), lookups);
    const submission = input.submissions.get(c.submission)!;
    // The window that the largest page and the longest submission just fit.
    const largest = Math.max(...context.pages.map((p) => estimateTokens(contextText(contextOfPages([p], lookups)))));
    const longest = Math.max(...cases.cases.map((entry) => estimateTokens(input.submissions.get(entry.submission)!)));
    const window = longest + largest + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;
    const plan = e3Plan(input, set, lookups, window, UNIT_QUESTIONS);
    const units = plan.glm.filter((item) => item.caseId === c.id);
    const expected = sliceForModel(context, submission, window, UNIT_QUESTIONS);
    if (!expected.ok) throw new Error("The slice failed.");
    expect(units.map((item) => item.pageIds)).toEqual(expected.units.map((unit) => unit.pageIds));
    expect(units.flatMap((item) => item.pageIds)).toEqual(["Filler1", "Filler2", "Page1", "Page2"]);
  });

  it("sends a trade lookup of more than 255 options as a long list, and gives Clef no call on its items", () => {
    const plan = e3Plan(input, set, readLookupsFile(longLookupsFile()), undefined, UNIT_QUESTIONS);
    const trade = plan.glm.flatMap((item) => item.context.pages).flatMap((p) => p.questions).find((question) => question.name === "MP_Trade");
    expect(trade?.options).toEqual({ kind: "long-list" });
    for (const item of plan.glm) expect(JSON.stringify(item.context)).not.toContain("Synthetic trade");
    const items = clefItems(cases).filter((item) => nameOf(item.destination) === "MP_Trade").map((item) => item.id);
    expect(items.length).toBeGreaterThan(0);
    expect(plan.clefNotRun).toEqual(items.map((id) => ({ id, reason: "too-many-options" })));
    expect(plan.lookupsNotRead).toEqual([]);
  });

  it("gives Clef one value with the quote of its fact and one option list, or one gate with its evidence, for each item", () => {
    const plan = e3Plan(input, set, lookups, undefined, UNIT_QUESTIONS);
    expect(plan.clef.map((item) => item.id)).toEqual(items.map((item) => item.id));
    expect(plan.clefNotRun).toEqual([]);
    for (const run of plan.clef) {
      const item = items.find((entry) => entry.id === run.id)!;
      if (item.kind === "misfit") expect(run.input).toEqual({ kind: "misfit", question: expect.anything(), value: item.value, evidence: item.evidence, options: expect.any(Array) });
      else expect(run.input).toEqual({ kind: "gate", question: expect.anything(), evidence: item.evidence, options: ["Yes", "No"] });
      for (const option of item.expected) expect(run.input.options).toContain(option);
    }
  });

  it("does not run Clef on an item whose lookup was not read, and lists the lookup", () => {
    const plan = e3Plan(input, set, new Map(), undefined, UNIT_QUESTIONS);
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
  const plan = e3Plan(input, set, lookups, undefined, UNIT_QUESTIONS);
  const post = (body: unknown) => new Request(`${BASE}/e3`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("extracts the facts of one case with the messages and the strict schema of the act route", async () => {
    const extract = plan.extract[0]!;
    const ai = new FakeAi([glmStep(extract.id)]);
    const response = await worker.fetch(post({ caseId: extract.id, method: "response_format", strict: true, submission: extract.submission }), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ caseId: extract.id, method: "response_format", strict: true, model: MODEL, promptHash: await e3PromptHash() });
    expect(body.value).toEqual(expectedExtraction(cases.cases[0]!));
    expect(ai.calls[0]!.inputs).toEqual({
      messages: extractFactsMessages(extract.submission),
      response_format: { type: "json_schema", json_schema: { name: E3_EXTRACT_OUTPUT_NAME, schema: EXTRACTION_SCHEMA, strict: true } },
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it("maps one unit with the facts, the messages, and the strict schema of the act route", async () => {
    const unit = plan.glm[0]!;
    const facts = factsFromExtraction(expectedExtraction(cases.cases[0]!).facts, unit.submission).facts;
    const bodyFacts = facts.map(({ id, label, value, quote }) => ({ id, label, value, quote }));
    const ai = new FakeAi([glmStep(unit.id)]);
    const response = await worker.fetch(post({ caseId: unit.id, method: "response_format", strict: true, submission: unit.submission, context: unit.context, facts: bodyFacts }), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ caseId: unit.id, method: "response_format", strict: true, model: MODEL, promptHash: await e3PromptHash(), promptTokens: 5000, completionTokens: 800 });
    expect(body.value).toEqual(expectedUnitReply(cases.cases[0]!));
    expect(ai.calls[0]!.inputs).toEqual({
      messages: mapSubmissionMessages(unit.context, facts, unit.submission),
      // Task 9h: the schema of the call lists the fact ids of the body in an enum, as the act route does.
      response_format: { type: "json_schema", json_schema: { name: E3_OUTPUT_NAME, schema: unitSchema(facts.map((fact) => fact.id)), strict: true } },
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it("gives 400 for a unit with no fact, and calls no model", async () => {
    const unit = plan.glm[0]!;
    const ai = new FakeAi([glmStep(unit.id)]);
    const response = await worker.fetch(post({ caseId: unit.id, method: "response_format", strict: true, submission: unit.submission, context: unit.context, facts: [] }), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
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

  // T9c (Nic, 2026-11-27): the body of a GLM call can set the reasoning effort. Each result records it.
  it.each(["high", "low", "max"] as const)("passes the effort %s of an extract call and of a unit to the binding, and records it", async (effort) => {
    const extract = plan.extract[0]!;
    const unit = plan.glm[0]!;
    const facts = factsFromExtraction(expectedExtraction(cases.cases[0]!).facts, unit.submission).facts;
    const bodyFacts = facts.map(({ id, label, value, quote }) => ({ id, label, value, quote }));
    const ai = new FakeAi([glmStep(extract.id), glmStep(unit.id)]);
    const first = await worker.fetch(post({ caseId: extract.id, method: "response_format", strict: true, submission: extract.submission, effort }), { AI: ai, AI_MODEL: MODEL });
    const second = await worker.fetch(post({ caseId: unit.id, method: "response_format", strict: true, submission: unit.submission, context: unit.context, facts: bodyFacts, effort }), { AI: ai, AI_MODEL: MODEL });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await first.json()).toMatchObject({ caseId: extract.id, effort });
    expect(await second.json()).toMatchObject({ caseId: unit.id, effort });
    expect(ai.calls.map((call) => call.inputs.reasoning_effort)).toEqual([effort, effort]);
  });

  it("sends no reasoning_effort for a GLM call with no effort, and records the effort as null", async () => {
    const extract = plan.extract[0]!;
    const ai = new FakeAi([glmStep(extract.id)]);
    const response = await worker.fetch(post({ caseId: extract.id, method: "response_format", strict: true, submission: extract.submission }), { AI: ai, AI_MODEL: MODEL });
    expect(await response.json()).toMatchObject({ caseId: extract.id, effort: null });
    expect(ai.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });

  it("records the effort of a Clef call as null, and sends Clef no reasoning_effort", async () => {
    const run = plan.clef[0]!;
    const ai = new FakeAi([clefStep(run.id)]);
    const response = await worker.fetch(post({ caseId: run.id, method: "clef", ...run.input }), { AI: ai, AI_MODEL: MODEL });
    expect(await response.json()).toMatchObject({ caseId: run.id, effort: null });
    expect(ai.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });

  it("records a model error with its kind", async () => {
    const run = plan.clef[0]!;
    const response = await worker.fetch(post({ caseId: run.id, method: "clef", ...run.input }), { AI: new FakeAi([{ error: platformError(429) }]), AI_MODEL: MODEL });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ caseId: run.id, error: "rate-limited" });
  });

  it.each([
    ["a case id with no part", () => ({ caseId: "e3-s1", method: "response_format", strict: true, submission: "x", context: plan.glm[0]!.context, facts: [] })],
    ["a unit of an unknown case", () => ({ caseId: "e3-s99~unit-1", method: "json", submission: "x", context: plan.glm[0]!.context, facts: [] })],
    ["an extract call of an unknown case", () => ({ caseId: "e3-s99~extract", method: "json", submission: "x" })],
    ["an extract call with a context", () => ({ caseId: "e3-s1~extract", method: "json", submission: "x", context: plan.glm[0]!.context })],
    ["a unit with no facts", () => ({ caseId: "e3-s1~unit-1", method: "json", submission: "x", context: plan.glm[0]!.context })],
    ["a context with an answer", () => ({ caseId: "e3-s1~unit-1", method: "json", submission: "x", context: { ...plan.glm[0]!.context, answers: {} }, facts: [] })],
    ["no submission", () => ({ caseId: "e3-s1~unit-1", method: "json", context: plan.glm[0]!.context, facts: [] })],
    ["a Clef item id with a GLM method", () => ({ caseId: plan.clef[0]!.id, method: "json", submission: "x", context: plan.glm[0]!.context, facts: [] })],
    ["an unknown Clef item id", () => ({ ...plan.clef[0]!.input, caseId: "e3-s1/misfit/X#0", method: "clef" })],
    ["a Clef body with one option", () => ({ ...plan.clef[0]!.input, options: ["Yes"], caseId: plan.clef[0]!.id, method: "clef" })],
    ["a Clef body with strict", () => ({ ...plan.clef[0]!.input, caseId: plan.clef[0]!.id, method: "clef", strict: true })],
    ["a Clef body with an effort", () => ({ ...plan.clef[0]!.input, caseId: plan.clef[0]!.id, method: "clef", effort: "low" })],
    ["a Clef-flash body with an effort", () => ({ ...plan.clef[0]!.input, caseId: plan.clef[0]!.id, method: "clef-flash", effort: "high" })],
    ["the effort medium, which GLM 5.3 maps to max", () => ({ caseId: "e3-s1~extract", method: "json", submission: "x", effort: "medium" })],
    ["the effort none", () => ({ caseId: "e3-s1~extract", method: "json", submission: "x", effort: "none" })],
    ["an effort that is not text", () => ({ caseId: "e3-s1~extract", method: "json", submission: "x", effort: 1 })],
    ["an effort of null", () => ({ caseId: "e3-s1~extract", method: "json", submission: "x", effort: null })],
    ["a unit with an unknown effort", () => ({ caseId: "e3-s1~unit-1", method: "json", submission: "x", context: plan.glm[0]!.context, facts: [], effort: "xhigh" })],
  ])("gives 400 for %s, and calls no model", async (_name, build) => {
    const ai = new FakeAi([]);
    const response = await worker.fetch(post(build()), { AI: ai, AI_MODEL: MODEL });
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });
});

describe("runCommand, the eval:e3 command offline", () => {
  const plan = e3Plan(input, syntheticSet(), readLookupsFile(lookupsFile()), undefined, UNIT_QUESTIONS);
  it("runs the mapping task and both Clef models on every item, and writes e3.jsonl and e3-summary.json with full scores", async () => {
    const { ai, io, files, progress, flight } = harness(expectedStep);
    const written = await runCommand(parseRunArgs(ARGS), "/out", io);
    expect(written).toEqual({ resultsFile: "/out/e3.jsonl", summaryFile: "/out/e3-summary.json" });
    // One extract call for each case, then the units.
    const k = plan.extract.length + plan.glm.length;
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
    expect(summary).toMatchObject({ cases: cases.cases.length, units: plan.glm.length, clefItems: items.length, clefNotRun: [], lookupsNotRead: [] });
    const [glm, clef, flash] = summary.configurations as unknown as { configuration: string; complete: boolean; totals: Record<string, any> }[];
    expect(glm!.configuration).toBe("response_format:strict-on");
    expect(glm!.complete).toBe(true);
    const facts = cases.cases.reduce((sum, c) => sum + c.facts.length, 0);
    expect(glm!.totals.facts.value.overAll).toEqual({ count: facts, of: facts, rate: 1 });
    expect(glm!.totals.misfits.clarified.rate).toBe(1);
    expect(glm!.totals.gates.correct.rate).toBe(1);
    expect(glm!.totals.quotes.failed.count).toBe(0);
    expect(glm!.totals.notCovered).toEqual({ facts: 0, misfits: 0, gates: 0, derived: 0, open: 0 });
    expect(glm!.totals.failedUnits).toBe(0);
    // Review O1: the totals count the reports of the join by kind. Each fake unit gives every disposition, so the join
    // drops each one outside the pages of its unit.
    expect(glm!.totals.joinReports).toEqual({ unknownFact: 0, outsidePages: expect.any(Number), unknownReplacement: 0, clarificationSetAside: 0 });
    expect(glm!.totals.joinReports.outsidePages).toBeGreaterThan(0);
    for (const item of [clef!, flash!]) {
      expect(item.complete).toBe(true);
      expect(item.totals.accuracy).toEqual({ count: items.length, of: items.length, rate: 1 });
      expect(item.totals.thresholds.find((t: { threshold: number }) => t.threshold === 0.85).preselected.rate).toBe(1);
    }
    // Progress text holds counts only.
    for (const text of progress) for (const c of cases.cases) expect(text).not.toContain(input.submissions.get(c.submission)!.slice(0, 40));
    // Each case has several units. The calls overlap, up to the bound.
    expect(plan.extract).toHaveLength(cases.cases.length);
    expect(plan.glm.length).toBeGreaterThanOrEqual(3 * cases.cases.length);
    expect(flight.most).toBeGreaterThan(1);
    expect(flight.most).toBeLessThanOrEqual(UNIT_PARALLEL_LIMIT);
  });

  it("matches the values of a long list by code: a match maps to the option, and no match is a misfit", async () => {
    const longPlan = e3Plan(input, syntheticSet(), readLookupsFile(longLookupsFile()), undefined, UNIT_QUESTIONS);
    const { io, files } = harness((caseId) => glmLongStep(caseId), new Map([[SET_FILE, JSON.stringify(syntheticSet())], [LOOKUPS_FILE, longLookupsFile()]]));
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/out", io);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    const glm = summary.configurations[0] as unknown as { complete: boolean; totals: Record<string, any> };
    expect(glm.complete).toBe(true);
    const facts = cases.cases.reduce((sum, c) => sum + c.facts.length, 0);
    expect(glm.totals.facts.value.overAll).toEqual({ count: facts, of: facts, rate: 1 });
    expect(glm.totals.misfits.clarified.rate).toBe(1);
  });

  it("scores a wrong Clef option as wrong, and an item that was not run as not correct", async () => {
    const wrongPlan = e3Plan(input, syntheticSet(), new Map(), undefined, UNIT_QUESTIONS);
    const { io, files, progress } = harness((caseId) => clefStep(caseId, caseId === wrongPlan.clef[0]!.id), new Map([[SET_FILE, JSON.stringify(syntheticSet())]]));
    await runCommand(parseRunArgs(["--set", "e3", "--question-set", SET_FILE, "--methods", "clef"]), "/out", io);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    expect(summary.clefNotRun.length).toBeGreaterThan(0);
    expect(summary.lookupsNotRead).toEqual([String(TRADE_LOOKUP)]);
    // The progress names the id of each lookup not read, so that a person can save it.
    expect(progress.join("\n")).toContain(`1 lookups not read: ${TRADE_LOOKUP}`);
    const clef = summary.configurations[0] as unknown as { totals: { accuracy: unknown } };
    const correct = wrongPlan.clef.length - 1;
    expect(clef.totals.accuracy).toEqual({ count: correct, of: items.length, rate: correct / items.length });
  });

  // Review R2: a unit whose reply does not parse fails alone. The scorer joins the units that are done, lists the failed
  // unit with its pages and its error kind, and counts the expected items on its pages as not covered, not as wrong.
  // Task 9g (E3 run 4): a reply cut at the part marker of a split was valid JSON, and its later facts got a silent "not
  // mapped". A conversion that is a bare "Part" fails the unit in the same way.
  const cutAtPart = { dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Q1" }, value: "3", conversion: "Part " }] };
  it.each([
    ["does not parse", { dispositions: "x" }],
    ["stops at the part marker of a split", cutAtPart],
  ])("scores the units that are done, and counts the items on the pages of a failed unit as not covered: a reply that %s", async (_name, failedReply) => {
    const c = cases.cases[0]!;
    const units = plan.glm.filter((item) => item.caseId === c.id);
    const failed = units.find((item) => item.pageIds.includes("Page2"))!;
    const { io, files } = harness((caseId, method) => (caseId === failed.id ? { reply: choicesReply(JSON.stringify(failedReply)) } : expectedStep(caseId, method)));
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/out", io);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    const glm = summary.configurations[0] as unknown as { complete: boolean; totals: Record<string, any>; scores: Record<string, any>[] };
    expect(glm.complete).toBe(true);
    const score = glm.scores.find((item) => item.id === c.id)!;
    expect(score.parsed).toBe(true);
    expect(score.failedUnits).toEqual([{ unitId: "unit-" + failed.id.split("~unit-")[1], pageIds: failed.pageIds, error: "unparsed" }]);
    const onPage2 = c.facts.filter((fact) => fact.destination.kind === "cell").length;
    expect(onPage2).toBeGreaterThan(0);
    expect(score.facts.filter((fact: { notCovered: boolean }) => fact.notCovered)).toHaveLength(onPage2);
    expect(glm.totals.notCovered.facts).toBe(onPage2);
    expect(glm.totals.failedUnits).toBe(1);
    // The facts on the pages that are covered still score, and a fact that is not covered is not in the measure.
    const facts = cases.cases.reduce((sum, item) => sum + item.facts.length, 0);
    expect(glm.totals.facts.value.overAll).toEqual({ count: facts - onPage2, of: facts - onPage2, rate: 1 });
  });

  // Task 9h (E3 run 5): GLM 5.3 wrote fact ids as "1" and "11". The join dropped each such disposition, and the run
  // reported it only as a join report. A unit reply that names an id that code did not give is a failed unit.
  it.each([
    ["a fact id", { dispositions: [{ factId: "1", state: "not relevant", reason: "x" }, { factId: "11", state: "not relevant", reason: "x" }] }, { unknownFact: 2, unknownReplacement: 0 }],
    ["a replacement", { dispositions: [{ factId: "fact-1", state: "replaced", reason: "x", replacedBy: "2" }] }, { unknownFact: 0, unknownReplacement: 1 }],
  ])("fails a unit whose reply names %s that code did not give, and counts the items on its pages as not covered", async (_name, failedReply, counts) => {
    const c = cases.cases[0]!;
    const units = plan.glm.filter((item) => item.caseId === c.id);
    const failed = units.find((item) => item.pageIds.includes("Page2"))!;
    const { io, files } = harness((caseId, method) => (caseId === failed.id ? { reply: choicesReply(JSON.stringify(failedReply)) } : expectedStep(caseId, method)));
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/out", io);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    const glm = summary.configurations[0] as unknown as { complete: boolean; totals: Record<string, any>; scores: Record<string, any>[] };
    const score = glm.scores.find((item) => item.id === c.id)!;
    expect(score.failedUnits).toEqual([{ unitId: "unit-" + failed.id.split("~unit-")[1], pageIds: failed.pageIds, error: "unknown-fact-id" }]);
    const onPage2 = c.facts.filter((fact) => fact.destination.kind === "cell").length;
    expect(score.facts.filter((fact: { notCovered: boolean }) => fact.notCovered)).toHaveLength(onPage2);
    expect(glm.totals.failedUnits).toBe(1);
    // The totals still count each disposition with an unknown id.
    expect(glm.totals.joinReports).toMatchObject(counts);
  });

  // Task 9h: the schema of a unit call needs at least one fact id. A case whose extract call gives no fact sends no unit
  // call, and its units are done with no disposition.
  it("sends no unit call for a case whose extract call gives no fact", async () => {
    const c = cases.cases[0]!;
    const units = plan.glm.filter((item) => item.caseId === c.id);
    const { ai, io, files } = harness((caseId, method) => (caseId === `${c.id}~extract` ? { reply: choicesReply(JSON.stringify({ facts: [] })) } : expectedStep(caseId, method)));
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/out", io);
    expect(ai.calls).toHaveLength(plan.extract.length + plan.glm.length - units.length);
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    const glm = summary.configurations[0] as unknown as { complete: boolean; scores: Record<string, any>[] };
    expect(glm.complete).toBe(true);
    const score = glm.scores.find((item) => item.id === c.id)!;
    expect(score.parsed).toBe(true);
    expect(score.failedUnits).toEqual([]);
  });

  it("resumes from the lines that e3.jsonl holds", async () => {
    const first = harness(expectedStep);
    await runCommand(parseRunArgs(ARGS), "/out", first.io);
    const kept = new Map(first.files);
    kept.set("/out/e3.jsonl", (first.files.get("/out/e3.jsonl") ?? "").split("\n").slice(0, 3).join("\n") + "\n");
    const second = harness(expectedStep, kept);
    await runCommand(parseRunArgs(ARGS), "/out", second.io);
    expect(second.ai.calls).toHaveLength(plan.extract.length + plan.glm.length - 3 + 2 * plan.clef.length);
  });

  it.each([
    ["the lookups file", (files: Map<string, string>) => files.set(LOOKUPS_FILE, "[]")],
    ["the question set", (files: Map<string, string>) => files.set(SET_FILE, JSON.stringify(setOf([...syntheticSet().questionPages, page("Page3", [q("Extra", "Text")])])))],
  ])("does not resume over lines of other inputs when %s changes, and makes no call", async (_name, change) => {
    const first = harness(expectedStep);
    await runCommand(parseRunArgs(ARGS), "/out", first.io);
    const kept = new Map(first.files);
    kept.set("/out/e3.jsonl", (first.files.get("/out/e3.jsonl") ?? "").split("\n").slice(0, 3).join("\n") + "\n");
    change(kept);
    const second = harness(expectedStep, kept);
    await expect(runCommand(parseRunArgs(ARGS), "/out", second.io)).rejects.toThrow(/another prompt hash/);
    expect(second.ai.calls).toEqual([]);
  });

  // T9c (Nic, 2026-11-27): a run at another effort sends it on each GLM call, never on a Clef call, records it on each
  // line, and has another input hash, so it needs a new output folder.
  it("sends the --effort on each extract call and unit, never on a Clef call, and records it on each line", async () => {
    const { ai, io, files } = harness(expectedStep);
    await runCommand(parseRunArgs([...ARGS, "--effort", "low"]), "/out", io);
    const k = plan.extract.length + plan.glm.length;
    const n = plan.clef.length;
    expect(ai.calls).toHaveLength(k + 2 * n);
    expect(ai.calls.slice(0, k).every((call) => call.inputs.reasoning_effort === "low")).toBe(true);
    expect(ai.calls.slice(k).every((call) => !Object.hasOwn(call.inputs, "reasoning_effort"))).toBe(true);
    const lines = readLines(files.get("/out/e3.jsonl") ?? "");
    expect(lines.filter((line) => line.method !== "clef" && line.method !== "clef-flash").every((line) => line.effort === "low")).toBe(true);
    expect(lines.filter((line) => line.method === "clef" || line.method === "clef-flash").every((line) => line.effort === null)).toBe(true);
    const hash = await e3InputHash(plan, "low");
    expect(hash).not.toBe(await e3InputHash(plan));
    expect(hash).not.toBe(await e3InputHash(plan, "high"));
    expect(lines.every((line) => line.promptHash === hash)).toBe(true);
  });

  it("records the effort as null on each line of a run with no --effort, and keeps the input hash of the plan", async () => {
    const { ai, io, files } = harness(expectedStep);
    await runCommand(parseRunArgs(ARGS), "/out", io);
    expect(ai.calls.every((call) => !Object.hasOwn(call.inputs, "reasoning_effort"))).toBe(true);
    const lines = readLines(files.get("/out/e3.jsonl") ?? "");
    expect(lines.every((line) => line.effort === null)).toBe(true);
    expect(await e3InputHash(plan, undefined)).toBe(await e3InputHash(plan));
  });

  it("runs each case in one unit with --unit-questions none, and scores it only at the same size", async () => {
    const GLM_ONLY = ["--methods", "response_format:strict-on"];
    const { ai, io, files } = harness(() => undefined);
    const own = [...ARGS.slice(0, -1), "none", ...GLM_ONLY];
    const one = e3Plan(input, syntheticSet(), readLookupsFile(lookupsFile()), undefined, Number.POSITIVE_INFINITY);
    expect(one.glm.map(({ unitId }) => unitId)).toEqual(cases.cases.map(() => "unit-1"));
    expect(one.glm[0]!.pageIds).toEqual(["Filler1", "Filler2", "Page1", "Page2"]);
    files.set("/one/e3.jsonl", `${JSON.stringify({ caseId: one.extract[0]!.id, configuration: "response_format:strict-on", promptHash: await e3InputHash(one), attemptDurationsMs: [1], error: "failed" })}\n`);
    await runCommand(parseRunArgs([...own, "--score", "/one"]), "/again", io);
    expect((JSON.parse(files.get("/again/e3-summary.json")!) as E3Summary).units).toBe(1);
    await expect(runCommand(parseRunArgs([...ARGS, ...GLM_ONLY, "--score", "/one"]), "/again", io)).rejects.toThrow(/other inputs/);
    expect(ai.calls).toEqual([]);
  });

  it("does not resume a folder of another effort, and makes no call", async () => {
    const first = harness(expectedStep);
    await runCommand(parseRunArgs(ARGS), "/out", first.io);
    const kept = new Map(first.files);
    kept.set("/out/e3.jsonl", (first.files.get("/out/e3.jsonl") ?? "").split("\n").slice(0, 3).join("\n") + "\n");
    const second = harness(expectedStep, kept);
    await expect(runCommand(parseRunArgs([...ARGS, "--effort", "high"]), "/out", second.io)).rejects.toThrow(/another prompt hash/);
    expect(second.ai.calls).toEqual([]);
  });

  // Slice 13 Task 44: the mapping of a clean copy, with the same answer key.
  it("sends the clean copy of each submission with --clean, and counts the answers that stay open", async () => {
    const GLM_ONLY = [...ARGS, "--methods", "response_format:strict-on"];
    const { ai, io, files } = harness((caseId) => (caseId.endsWith("~extract") ? { reply: choicesReply(JSON.stringify({ facts: [] })) } : undefined));
    await runCommand(parseRunArgs([...GLM_ONLY, "--clean", "yes"]), "/out", io);
    expect(ai.calls).toHaveLength(plan.extract.length);
    const sent = JSON.stringify(ai.calls);
    expect(sent).not.toContain("Brackenbury");
    expect(sent).toContain("Property Letting");
    const summary = JSON.parse(files.get("/out/e3-summary.json") ?? "{}") as E3Summary;
    expect(Object.keys(summary.notRestored ?? {})).toHaveLength(cases.cases.length);
    expect(() => parseRunArgs([...ARGS, "--clean", "yes"])).toThrow(/--methods/);
    expect(() => parseRunArgs([...GLM_ONLY, "--clean", "no"])).toThrow(/--clean/);
    expect(() => parseRunArgs(["--clean", "yes"])).toThrow(/e3/);
  });

  it("scores the saved replies of a run again with --score, with no call, and keeps the files of that run", async () => {
    const CLEAN = [...ARGS, "--methods", "response_format:strict-on", "--clean", "yes"];
    const noFacts = (caseId: string) => (caseId.endsWith("~extract") ? { reply: choicesReply(JSON.stringify({ facts: [] })) } : undefined);
    const first = harness(noFacts);
    await runCommand(parseRunArgs(CLEAN), "/run", first.io);
    const kept = new Map(first.files);
    const second = harness(noFacts, kept);
    await runCommand(parseRunArgs([...CLEAN, "--score", "/run"]), "/again", second.io);
    expect(second.ai.calls).toEqual([]);
    expect(second.files.get("/again/e3-summary.json")).toBe(first.files.get("/run/e3-summary.json"));
    expect(second.files.has("/again/e3.jsonl")).toBe(false);
    // The replies of another effort, or of the original text, are not the replies of these inputs.
    await expect(runCommand(parseRunArgs([...CLEAN, "--effort", "high", "--score", "/run"]), "/again", second.io)).rejects.toThrow(/other inputs/);
    await expect(runCommand(parseRunArgs([...CLEAN, "--score", "/none"]), "/again", second.io)).rejects.toThrow(/no saved reply/);
    await expect(runCommand(parseRunArgs([...CLEAN, "--score", "/run/"]), "/run", second.io)).rejects.toThrow(/another folder/);
    expect(second.ai.calls).toEqual([]);
    expect(() => parseRunArgs(["--score", "/run"])).toThrow(/e3/);
  });

  it("gives the tokens, the cost, and the waiting time of each case, and the same figures with --score", async () => {
    const GLM_ONLY = [...ARGS, "--methods", "response_format:strict-on"];
    const { io, files } = harness(expectedStep);
    await runCommand(parseRunArgs(GLM_ONLY), "/run", io);
    // Known figures: each call takes 1 s, and unit 1 of the first case failed one time before.
    const first = cases.cases[0]!.id;
    const lines = readLines(files.get("/run/e3.jsonl")!).map((line) => ({ ...line, model: "@cf/zai-org/glm-5.3", durationMs: 1000, attemptDurationsMs: [1000], promptTokens: 1000, completionTokens: 100 }));
    const { value: _value, promptTokens: _in, completionTokens: _out, ...failed } = lines.find(({ caseId }) => caseId === `${first}~unit-1`)!;
    files.set("/run/e3.jsonl", [{ ...failed, error: "unavailable" }, ...lines].map((line) => JSON.stringify(line)).join("\n"));
    await runCommand(parseRunArgs(GLM_ONLY), "/run", io);
    const text = files.get("/run/e3-summary.json")!;
    const { measures } = JSON.parse(text) as E3Summary;
    expect(measures.map(({ configuration }) => configuration)).toEqual(["response_format:strict-on"]);
    const units = plan.glm.filter(({ caseId }) => caseId === first).length;
    const own = measures[0]!.cases[0]!;
    expect(own).toMatchObject({ id: first, calls: units + 2, callsWithNoTokens: 1, tokensIn: 1000 * (units + 1), tokensOut: 100 * (units + 1), usd: null, estimatedWaitSeconds: 1 + 1 + 5 + 1 });
    expect(measures[0]!.cases).toHaveLength(cases.cases.length);
    expect(measures[0]!.total).toMatchObject({ calls: lines.length + 1, tokensIn: 1000 * lines.length, longestEstimatedWaitSeconds: 8 });
    await runCommand(parseRunArgs([...GLM_ONLY, "--score", "/run"]), "/again", io);
    expect(files.get("/again/e3-summary.json")).toBe(text);
  });

  it("saves the cached tokens of each call beside the reply, so that the summary gives the real cost", async () => {
    const usage = { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 600 } };
    const { io, files } = harness((...given) => {
      const step = expectedStep(...given);
      return step !== undefined && "reply" in step ? { reply: { ...(step.reply as object), usage } } : step;
    });
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/run", io);
    const lines = readLines(files.get("/run/e3.jsonl")!);
    expect(lines.filter(({ cachedPromptTokens }) => cachedPromptTokens !== 600)).toEqual([]);
    const { total } = (JSON.parse(files.get("/run/e3-summary.json")!) as E3Summary).measures[0]!;
    expect(total).toMatchObject({ calls: lines.length, cachedTokensIn: 600 * lines.length, callsWithNoCacheCount: 0, callsWithOneCount: 0, repliesAtLimit: 0 });
    expect(total.usd!).toBeLessThan(total.usdFullRate!);
  });

  it("counts each reply that reached the output limit", async () => {
    const { io, files } = harness((...given) => {
      const step = expectedStep(...given);
      return given[0].endsWith("~unit-1") ? { reply: { choices: [{ message: { content: '{"dispositions":[' }, finish_reason: "length" }] } } : step;
    });
    await runCommand(parseRunArgs([...ARGS, "--methods", "response_format:strict-on"]), "/run", io);
    const { total } = (JSON.parse(files.get("/run/e3-summary.json")!) as E3Summary).measures[0]!;
    expect(total.repliesAtLimit).toBe(plan.glm.filter(({ id }) => id.endsWith("~unit-1")).length);
  });

  it("scores the cases with the same inputs, from more than one folder, and names the other cases", async () => {
    const CLEAN = [...ARGS, "--methods", "response_format:strict-on", "--clean", "yes"];
    const noFacts = (caseId: string) => (caseId.endsWith("~extract") ? { reply: choicesReply(JSON.stringify({ facts: [] })) } : undefined);
    const { ai, io, files } = harness(noFacts);
    await runCommand(parseRunArgs(CLEAN), "/run", io);
    await runCommand(parseRunArgs([...CLEAN, "--cases", "e3-s3"]), "/one", io);
    expect(readLines(files.get("/one/e3.jsonl")!).map(({ caseId }) => caseId)).toEqual(["e3-s3~extract"]);
    const calls = ai.calls.length;
    // A run of a time when the copy of e3-s3 was another one.
    const old = readLines(files.get("/run/e3.jsonl")!).map((line) => ({ ...line, promptHash: "old", ...(line.caseId.startsWith("e3-s3") ? { caseHash: "old" } : {}) }));
    files.set("/old/e3.jsonl", old.map((line) => JSON.stringify(line)).join("\n"));
    const score = async (folders: string) => {
      await runCommand(parseRunArgs([...CLEAN, "--score", folders]), "/again", io);
      return JSON.parse(files.get("/again/e3-summary.json")!) as E3Summary;
    };
    const eight = await score("/old");
    expect([eight.cases, eight.notScored, eight.notRestored?.["e3-s3"]]).toEqual([8, ["e3-s3"], undefined]);
    const both = await score("/old,/one");
    const whole = JSON.parse(files.get("/run/e3-summary.json")!) as E3Summary;
    expect([both.cases, both.notScored, both.notRestored]).toEqual([9, undefined, whole.notRestored]);
    expect(both.configurations[0]!.totals).toEqual(whole.configurations[0]!.totals);
    await expect(score("/run,/one")).rejects.toThrow(/Two folders .* e3-s3/);
    expect(ai.calls).toHaveLength(calls);
    expect(() => parseRunArgs([...ARGS, "--cases", "e3-s99"])).toThrow(/does not have/);
    expect(() => parseRunArgs(["--cases", "e3-s3"])).toThrow(/--set e3/);
  });

  it("stops before any call when the question set file does not exist", async () => {
    const { ai, io } = harness(() => undefined, new Map());
    await expect(runCommand(parseRunArgs(ARGS), "/out", io)).rejects.toThrow(/question set/);
    expect(ai.calls).toEqual([]);
  });

  // The wait of a submission is a reason for the size of a unit, and another run changes it.
  it("refuses to start while another evaluation is active, before any call and any file", async () => {
    const { ai, files, io } = harness(() => undefined);
    const before = files.size;
    await expect(runCommand(parseRunArgs(ARGS), "/out", { ...io, processes: () => "  77 node eval/run-personal.mjs --runs 3\n" })).rejects.toThrow("Another test run is active: another evaluation (process 77).");
    expect(ai.calls).toEqual([]);
    expect(files.size).toBe(before);
  });

  it("uses the keys of the destinations that the scorer uses", () => {
    for (const run of plan.clef) {
      const item = items.find((entry) => entry.id === run.id)!;
      expect(run.id.endsWith(destinationKey(item.destination, cases.schemes[String(cases.cases[0]!.schemeId)]!))).toBe(true);
    }
  });
});
