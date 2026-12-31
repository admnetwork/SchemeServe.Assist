import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { clefChoiceReply, choicesReply, FakeAi, platformError, withUsage, type FakeAiStep } from "../../../test/fake-ai";
import { docxData, FakeMarkdown, markdownError, markdownReply, NO_TEXT_DATA, syntheticDocx, syntheticPdf, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { deferred } from "../../../test/fake-fetch";
import { fakeUsageSink, type FakeUsageSink } from "../../../test/fake-usage-sink";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { propertyOwnersSet, OCCUPANCY_LOOKUP, RESIDENTIAL_LOOKUP } from "../../../test/property-owners-set";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import { mappingContext } from "../../domain/ingest/mapping-context";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { CONVERT_MIME, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { ACT_TASKS, checkUsageEvent, type ConversionEvent, type ModelCallEvent } from "../../domain/usage/event";
import { neuronsOf } from "../../domain/usage/rates";
import { workflowOfTask } from "../../domain/usage/workflow";
import { CLEF } from "../decision";
import worker, { type Env } from "../index";
import type { AiBinding } from "../model";
import { CASE_STATUS_ANSWER_IDS } from "../prompts/case-status";
import { VISION_MODEL } from "../prompts/read-page";
import type { UsageSink } from "./sink";

// Slice 14 Task 9: each model call and each conversion gives one usage event. Synthetic values only.
// The Worker gets a fake AI and a fake sink. usage-delivery.test.ts uses the real sink.

let sink: UsageSink;
vi.mock("./arden-sink", () => ({ ardenSink: () => ({ deliver: (event: never) => sink.deliver(event) }) }));

const MODEL = "@cf/zai-org/glm-5.3";
const HOST = "acme.dev.schemeserve.com";
const DEV = `https://${HOST}`;
const LOCAL = "http://127.0.0.1:8787";
const API = "/apps/assist/api";
const HEADER = "X-Assist-Usage-Event";

let pair: TestKeyPair;
let token: string;
let events: FakeUsageSink["events"];
let errors: MockInstance;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});
beforeEach(() => {
  const fake = fakeUsageSink();
  sink = fake;
  events = fake.events;
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function envOf(ai: AiBinding | undefined): Env {
  return {
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
}

async function send(path: "act" | "convert", ai: AiBinding | undefined, body: BodyInit, options: { site?: string; cookie?: string; type?: string; job?: string } = {}): Promise<Response> {
  const site = options.site ?? DEV;
  const headers = new Headers({ "Content-Type": options.type ?? "application/json", Origin: site, Cookie: `ss_access=${options.cookie ?? token}` });
  if (options.job !== undefined) headers.set("X-Assist-Job", options.job);
  const tasks: Promise<unknown>[] = [];
  const response = await worker.fetch(new Request(`${site}${API}/${path}`, { method: "POST", headers, body }), envOf(ai), {
    waitUntil: (task) => void tasks.push(task),
  });
  await Promise.all(tasks);
  return response;
}

const SUBMISSION = "Synthetic broker submission.\nCover starts on 1 June 2026. 😀";
const SUBMISSION_CHARS = [...SUBMISSION].length;
const CONTEXT = mappingContext(
  setBehaviour(propertyOwnersSet(), "FirstPremium"),
  new Map<string, readonly string[]>([
    [RESIDENTIAL_LOOKUP, ["Residential - House", "Commercial - Shop"]],
    [OCCUPANCY_LOOKUP, ["Private Rental", "Holiday Let"]],
  ]),
);
const FACTS = [{ id: "fact-1", label: "Start date", value: "1 June 2026", quote: "Cover starts on 1 June 2026" }];
const image = (type: string, bytes: number[]) => `data:image/${type};base64,${btoa(String.fromCharCode(...bytes))}`;
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5];
const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7];
const SECTIONS = [{ id: "section-1", title: "Property" }];

const glm = (value: unknown): FakeAiStep => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 200) });
const clef = (labels: string[]): FakeAiStep => ({
  reply: clefChoiceReply(Object.fromEntries(labels.map((label, index) => [label, index === 0 ? 0.9 : 0.1 / (labels.length - 1)])), { inputTokens: 50 }),
});

// The tasks of the act route. chat.test.ts covers the chat route.
const ROUTE_TASKS = ACT_TASKS;
type RouteTask = (typeof ROUTE_TASKS)[number];

type Case = { body: Record<string, unknown>; step: FakeAiStep; model?: string; fields?: Partial<ModelCallEvent> };

// One good request for each task that the Worker can call a model for.
const CASES: Record<RouteTask, () => Case> = {
  "scheme-edit": () => ({ body: { request: "Make ShopName optional.", context: curatedContext(validSet(), [], "Make ShopName optional.") }, step: glm({ changes: [] }) }),
  "rules-request": () => ({
    body: { request: "Compare them.", context: { schemeId: 101, insurers: [{ id: 501, name: "North Insurer" }], recordTypes: ["All"], statuses: ["Quotation"], formNames: ["SumInsured"] } },
    step: glm({}),
  }),
  "case-request": () => ({ body: { request: "Open case 912345.", context: { today: "2026-11-26", schemeId: 9901, caseId: 912345 } }, step: glm({}) }),
  "case-status": () => ({ body: { request: "Put it on cover." }, step: clef(Object.values(CASE_STATUS_ANSWER_IDS)), model: CLEF }),
  "extract-facts": () => ({ body: { submission: SUBMISSION }, step: glm({ facts: [] }), fields: { submissionChars: SUBMISSION_CHARS, effort: "high" } }),
  "map-submission": () => ({
    body: { submission: SUBMISSION, context: CONTEXT, facts: FACTS },
    step: glm({}),
    fields: { submissionChars: SUBMISSION_CHARS, unitPages: CONTEXT.pages.length, facts: 1, effort: "high" },
  }),
  "choose-option": () => ({
    body: { kind: "gate", question: "Loss of rent cover?", evidence: "Rent of 9,000 each year.", options: ["Yes", "No"] },
    step: clef(["option_1", "option_2"]),
    model: CLEF,
  }),
  "read-page": () => ({
    body: { image: image("png", PNG_BYTES), options: ["Bells"] },
    step: glm({ lines: ["[x] Bells"] }),
    model: VISION_MODEL,
    fields: { fileBytes: PNG_BYTES.length, fileKind: "png" },
  }),
  "build-plan": () => ({ body: { sections: SECTIONS, pageTitles: ["Proposer"] }, step: glm({}) }),
  "build-page": () => ({
    body: { pageTitle: "Property", pageId: null, section: { title: "Property", text: "Ask the year built." }, index: { pages: [], otherNames: [] } },
    step: glm({}),
  }),
  "build-correct": () => ({
    body: { pageTitle: "Property", pageId: null, section: { title: "Property", text: "Ask the year built." }, faults: [{ id: "missing:section-1/item:1", question: null, text: "No question asks it." }], questions: [], controls: [], index: { pages: [], otherNames: [] } },
    step: glm({}),
  }),
  "build-suggest": () => ({
    body: { sections: [{ title: "Property", above: [], text: "Decline a wooden roof." }], otherSections: ["Prices"], pages: [] },
    step: glm({}),
    fields: { effort: "high" },
  }),
  "build-rules": () => ({
    body: { units: [{ id: "unit-0000000a", sectionTitle: "Property", above: [], before: "", header: [], text: "Decline a wooden roof." }], pages: [], shownWhen: [] },
    step: glm({}),
  }),
  "build-ratings": () => ({
    body: { units: [{ id: "unit-0000000a", sectionTitle: "Fees", above: [], before: "", header: [], text: "The fee is £50." }], pages: [], shownWhen: [] },
    step: glm({}),
  }),
  "build-opposites": () => ({
    body: { rules: [{ id: "rule-1", action: "decline", sections: ["Property"], quotes: ["Decline a wooden roof."] }], sections: [{ id: "section-1", title: "Property", text: "Decline a wooden roof." }] },
    step: glm({}),
  }),
  "build-sections": () => ({ body: { text: "The owner gives a name." }, step: glm({}), fields: { effort: "high" } }),
  "build-checklist": () => ({ body: { section: { title: "Owner", text: "The owner gives a name." }, known: [] }, step: glm({}), fields: { effort: "high" } }),
  "write-submission": () => ({
    body: { style: "tidy", section: "Property", items: [{ id: "a1", label: "Roof", kind: "text", values: ["Slate"], row: null }], again: null },
    step: glm({}),
  }),
  "scheme-summary": () => ({ body: { items: [{ id: "F1", kind: "scheme", text: "Scheme: Synthetic shops" }] }, step: glm({}) }),
  "match-options": () => ({ body: { values: [{ id: "value-1", question: null, value: "tea shop" }], options: ["Tea Room"] }, step: glm({}) }),
  "find-personal": () => ({ body: { text: SUBMISSION }, step: glm({}), fields: { submissionChars: SUBMISSION_CHARS, effort: "high" } }),
};

const rawOf = (task: RouteTask, body: Record<string, unknown>): string => JSON.stringify({ task, ...body });
const SIZE_FIELDS = ["submissionChars", "fileBytes", "fileKind", "unitPages", "facts", "effort"] as const;

describe("the usage event of each act task", () => {
  it.each(ROUTE_TASKS)("%s gives one checked event with its task, workflow, and sizes", async (task) => {
    const { body, step, model = MODEL, fields = {} } = CASES[task]();
    const raw = rawOf(task, body);
    const response = await send("act", new FakeAi([step]), raw);
    expect(response.status).toBe(200);
    const text = await response.text();

    expect(events).toHaveLength(1);
    const event = events[0] as ModelCallEvent;
    expect(checkUsageEvent(event)).toEqual({ ok: true, event });
    expect(event).toMatchObject({
      kind: "model-call",
      route: "act",
      task,
      workflow: workflowOfTask(task),
      model,
      outcome: "ok",
      status: 200,
      environment: "dev",
      siteId: 7,
      userId: 42,
      host: HOST,
      requestBytes: new TextEncoder().encode(raw).length,
      responseBytes: new TextEncoder().encode(text).length,
    });
    expect(event.promptBytes).toBeGreaterThan(0);
    expect(event.neurons).toBe(neuronsOf(model, event));
    expect(event.neurons).toBeGreaterThan(0);
    expect(event).not.toHaveProperty("jobId");
    expect(Object.fromEntries(SIZE_FIELDS.filter((key) => key in event).map((key) => [key, event[key]]))).toEqual(fields);
    expect(response.headers.get(HEADER)).toBe(event.eventId);
    expect(errors).not.toHaveBeenCalled();
  });

  it("measures a JPEG page", async () => {
    await send("act", new FakeAi([glm({ lines: [] })]), rawOf("read-page", { image: image("jpeg", JPEG_BYTES), options: [] }));
    expect(events[0]).toMatchObject({ fileBytes: JPEG_BYTES.length, fileKind: "jpeg" });
  });

  it("counts a page of a specification as a part of the build", async () => {
    const page = { image: image("png", PNG_BYTES), options: [] };
    await send("act", new FakeAi([glm({ lines: [] })]), rawOf("read-page", { ...page, document: "specification" }));
    await send("act", new FakeAi([glm({ lines: [] })]), rawOf("read-page", page));
    expect(events.map(({ workflow }) => workflow)).toEqual(["build", "ingestion"]);
  });

  // Local dev mode makes no collector, so its calls are the calls with no observer.
  it.each(ROUTE_TASKS)("%s sends the same model input with and without the observer", async (task) => {
    const { body, step } = CASES[task]();
    const [observed, plain] = [new FakeAi([step]), new FakeAi([step])];
    await send("act", observed, rawOf(task, body));
    expect(events).toHaveLength(1);
    const local = await send("act", plain, rawOf(task, body), { site: LOCAL });
    expect(events).toHaveLength(1);
    expect(local.headers.has(HEADER)).toBe(false);
    expect(plain.calls).toHaveLength(1);
    expect(observed.calls).toEqual(plain.calls);
  });

  it("gives an event for a failed call, with the platform numbers and no token count", async () => {
    const response = await send("act", new FakeAi([{ error: platformError(429, "3040: Capacity temporarily exceeded") }]), rawOf("case-request", CASES["case-request"]().body));
    expect(response.status).toBe(429);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ outcome: "rate-limited", status: 429, platformStatus: 429, platformCode: 3040 });
    for (const key of ["promptTokens", "completionTokens", "neurons"]) expect(events[0]).not.toHaveProperty(key);
    expect(checkUsageEvent(events[0]).ok).toBe(true);
    expect(response.headers.get(HEADER)).toBe(events[0]!.eventId);
  });
});

describe("a route that throws after the model call", () => {
  it("still gives the event of the call, with status 500", async () => {
    // The route logs a model error after the call.
    vi.spyOn(console, "warn").mockImplementationOnce(() => { throw new Error("private text"); });
    await expect(send("act", new FakeAi([{ error: platformError(429) }]), rawOf("case-request", CASES["case-request"]().body))).rejects.toThrow();
    expect(events).toMatchObject([{ task: "case-request", outcome: "rate-limited", status: 500, responseBytes: 0 }]);
  });
});

describe("the usage event of a conversion", () => {
  const convert = (step: ConstructorParameters<typeof FakeMarkdown>[0][number], kind: "pdf" | "docx" = "docx", cookie?: string) =>
    send("convert", new FakeMarkdown([step]), kind === "pdf" ? syntheticPdf() : syntheticDocx(), { type: CONVERT_MIME[kind], ...(cookie === undefined ? {} : { cookie }) });
  const long = docxData("a".repeat(SUBMISSION_MAX_CHARACTERS + 1));

  it.each([
    ["ok", 200, { reply: markdownReply(docxData(SYNTHETIC_LINE)) }, [...docxData(SYNTHETIC_LINE)].length, 20],
    ["too-long", 422, { reply: markdownReply(long) }, long.length, 20],
    ["not-convertible", 422, { reply: markdownError() }, undefined, undefined],
    ["failed", 502, { error: new Error("private text") }, undefined, undefined],
  ] as const)("%s", async (outcome, status, step, textChars, tokens) => {
    const response = await convert(step);
    expect(response.status).toBe(status);
    expect(events).toHaveLength(1);
    const event = events[0] as ConversionEvent;
    expect(checkUsageEvent(event)).toEqual({ ok: true, event });
    const bytes = syntheticDocx().byteLength;
    expect(event).toMatchObject({
      kind: "conversion", route: "convert", task: "convert", workflow: "ingestion", model: "toMarkdown",
      outcome, status, requestBytes: bytes, fileBytes: bytes, fileKind: "docx", promptBytes: 0,
    });
    expect(event.textChars).toBe(textChars);
    expect(event.completionTokens).toBe(tokens);
    expect(event).not.toHaveProperty("neurons");
    expect(response.headers.get(HEADER)).toBe(event.eventId);
  });

  it("keeps the sizes of a file with no text", async () => {
    await convert({ reply: markdownReply(NO_TEXT_DATA.docx) });
    expect(events[0]).toMatchObject({ outcome: "not-convertible", status: 422, textChars: NO_TEXT_DATA.docx.length, completionTokens: 20 });
  });

  it("counts characters in the text and UTF-8 bytes in the reply", async () => {
    const data = docxData("Synthetic text 😀");
    const response = await convert({ reply: markdownReply(data) });
    const bytes = new TextEncoder().encode(await response.text()).length;
    expect(events[0]).toMatchObject({ textChars: data.length - 1, responseBytes: bytes });
  });

  it.each([1.5, null, -1])("leaves out a token count of %s", async (tokens) => {
    await convert({ reply: { ...markdownReply(docxData(SYNTHETIC_LINE)), tokens } });
    expect(checkUsageEvent(events[0]).ok).toBe(true);
    expect(events[0]).not.toHaveProperty("completionTokens");
  });

  it.each([
    [400, 400],
    [-400, 0],
  ])("measures the conversion when the clock moves by %s ms", async (step, durationMs) => {
    for (const fails of [false, true]) {
      let time = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => time);
      const ai: AiBinding = {
        run: async () => null,
        toMarkdown: async () => {
          time += step;
          if (fails) throw new Error("private text");
          return markdownReply(docxData(SYNTHETIC_LINE));
        },
      };
      await send("convert", ai, syntheticDocx(), { type: CONVERT_MIME.docx });
      expect(events.at(-1)).toMatchObject({ durationMs });
    }
  });

  it("gives no file kind for a PDF, because the schema has none", async () => {
    await convert({ reply: markdownReply(docxData(SYNTHETIC_LINE)) }, "pdf");
    expect(checkUsageEvent(events[0]).ok).toBe(true);
    expect(events[0]).not.toHaveProperty("fileKind");
  });

  it("gives the sink an event with site 0 for a user with no site, and names no event in the reply", async () => {
    const response = await convert({ reply: markdownReply(docxData(SYNTHETIC_LINE)) }, "docx", await signToken(pair, validClaims()));
    expect(response.status).toBe(200);
    expect(events).toMatchObject([{ siteId: 0 }]);
    expect(response.headers.has(HEADER)).toBe(false);
  });
});

// Slice 14 Task 10: the browser names the job and the input in one header.
describe("the job of an event", () => {
  const JOB = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
  const JOB_FIELDS = ["jobId", "browserInputKind", "browserInputBytes", "browserInputPages", "browserInputChars", "browserInputFiles"];
  const GOOD = `job=${JOB};kind=pdf;bytes=245000;pages=8;chars=18200;files=1`;
  const FIELDS = { jobId: JOB, browserInputKind: "pdf", browserInputBytes: 245000, browserInputPages: 8, browserInputChars: 18200, browserInputFiles: 1 };
  const jobOf = (event: object) => Object.fromEntries(Object.entries(event).filter(([key]) => JOB_FIELDS.includes(key)));

  it("a good header fills the job and the browser fields of a model call", async () => {
    const response = await send("act", new FakeAi([CASES["case-request"]().step]), rawOf("case-request", CASES["case-request"]().body), { job: GOOD });
    expect(response.status).toBe(200);
    expect(events).toHaveLength(1);
    expect(jobOf(events[0]!)).toEqual(FIELDS);
    expect(checkUsageEvent(events[0]).ok).toBe(true);
  });

  it("a good header fills the job and the browser fields of a conversion", async () => {
    const step = { reply: markdownReply(docxData(SYNTHETIC_LINE)) };
    await send("convert", new FakeMarkdown([step]), syntheticDocx(), { type: CONVERT_MIME.docx, job: `job=${JOB};kind=docx;bytes=9;files=1` });
    expect(events).toHaveLength(1);
    expect(jobOf(events[0]!)).toEqual({ jobId: JOB, browserInputKind: "docx", browserInputBytes: 9, browserInputFiles: 1 });
    expect(checkUsageEvent(events[0]).ok).toBe(true);
  });

  // job-context.test.ts holds each bad form of the grammar.
  it.each([
    ["an empty header", ""],
    ["a job that is not a GUID", "job=12345;bytes=9"],
    ["an unknown key", `job=${JOB};siteId=1`],
    ["a number over the limit", `job=${JOB};bytes=1000000001`],
    ["a header of 8 KB", `${GOOD};${"x".repeat(8192)}`],
  ])("%s gives an event with no job and no browser input, and the same reply status", async (_name, job) => {
    const act = await send("act", new FakeAi([CASES["case-request"]().step]), rawOf("case-request", CASES["case-request"]().body), { job });
    const step = { reply: markdownReply(docxData(SYNTHETIC_LINE)) };
    const converted = await send("convert", new FakeMarkdown([step]), syntheticDocx(), { type: CONVERT_MIME.docx, job });
    expect([act.status, converted.status]).toEqual([200, 200]);
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(jobOf(event)).toEqual({});
      expect(checkUsageEvent(event).ok).toBe(true);
    }
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("a request with no platform call", () => {
  it.each([
    ["a bad body", () => send("act", new FakeAi([]), "{}"), 400],
    ["an unknown task", () => send("act", new FakeAi([]), JSON.stringify({ task: "other" })), 400],
    ["no AI binding", () => send("act", undefined, rawOf("case-request", CASES["case-request"]().body)), 502],
    ["an empty file", () => send("convert", new FakeMarkdown([]), "", { type: CONVERT_MIME.docx }), 422],
    ["a file of another type", () => send("convert", new FakeMarkdown([]), "x", { type: "text/plain" }), 415],
  ])("%s gives no event", async (_name, run, status) => {
    const response = await run();
    expect(response.status).toBe(status);
    expect(events).toEqual([]);
    expect(response.headers.has(HEADER)).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("a broken sink", () => {
  it.each<[string, UsageSink]>([
    ["throws", { deliver: () => { throw new Error("private text"); } }],
    ["rejects", { deliver: () => Promise.reject(new Error("private text")) }],
  ])("changes no reply when it %s", async (_name, broken) => {
    const request = rawOf("extract-facts", CASES["extract-facts"]().body);
    const good = await send("act", new FakeAi([CASES["extract-facts"]().step]), request);
    sink = broken;
    const bad = await send("act", new FakeAi([CASES["extract-facts"]().step]), request);
    expect(bad.status).toBe(good.status);
    const stable = async (response: Response) => ({ ...((await response.json()) as object), durationMs: 0 });
    expect(await stable(bad)).toEqual(await stable(good));
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it("does not hold the reply for a slow sink", async () => {
    sink = { deliver: () => new Promise(() => {}) };
    const tasks: Promise<unknown>[] = [];
    const headers = new Headers({ "Content-Type": "application/json", Origin: DEV, Cookie: `ss_access=${token}` });
    const request = new Request(`${DEV}${API}/act`, { method: "POST", headers, body: rawOf("case-request", CASES["case-request"]().body) });
    const response = await worker.fetch(request, envOf(new FakeAi([CASES["case-request"]().step])), { waitUntil: (task) => void tasks.push(task) });
    expect(response.status).toBe(200);
    // The route, and the delivery.
    expect(tasks).toHaveLength(2);
  });
});

describe("a browser that leaves during the model call", () => {
  it("holds the request open from the start of the call until its event is with the sink", async () => {
    const { promise, resolve } = deferred<unknown>();
    const tasks: Promise<unknown>[] = [];
    const headers = new Headers({ "Content-Type": "application/json", Origin: DEV, Cookie: `ss_access=${token}` });
    const request = new Request(`${DEV}${API}/act`, { method: "POST", headers, body: rawOf("case-request", CASES["case-request"]().body) });
    const run = vi.fn(() => promise);
    void worker.fetch(request, envOf({ run }), { waitUntil: (task) => void tasks.push(task) });
    await vi.waitFor(() => expect(run).toHaveBeenCalled());
    expect(tasks).toHaveLength(1);
    expect(events).toEqual([]);
    resolve(choicesReply("Hello."));
    await tasks[0];
    expect(events).toHaveLength(1);
  });
});
