import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, q, page, setOf, RESIDENTIAL_LOOKUP } from "../../../test/property-owners-set";
import { contextText, mappingContext, type MappingContext } from "../../domain/ingest/mapping-context";
import { unitSchema } from "../../domain/ingest/mapping-schema";
import type { Fact } from "../../domain/ingest/facts";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { coverageOf, estimateTokens, sliceForModel, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS, type UnitOutcome } from "../../domain/ingest/units";
import worker, { type Env } from "../index";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionMessages } from "../prompts/map-submission";
import { MAX_BODY_BYTES, MAX_SUBMISSION_CHARS, MODEL_WINDOW_TOKENS, type MapSubmissionReply } from "./act";

// The map-submission task of the act route (slice 5 Tasks 9 and 9b). GLM 5.3 gives the dispositions of one unit for the
// facts that the extract-facts task gave, by the fact ids that code gave (Nic, 2026-11-27).
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, A5, A6, and "worker". All names and values are synthetic.

const MODEL = "@cf/zai-org/glm-5.3";
const DEV = "https://acme.dev.schemeserve.com";
const LOCAL = "http://127.0.0.1:8787";
const VITE = "http://127.0.0.1:5173";
const ACT = "/apps/assist/api/act";

let pair: TestKeyPair;
let token: string;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair, validClaims({ MasterAccountId: "7" }));
});

function makeEnv(steps: FakeAiStep[], withAi = true): { env: Env; ai: FakeAi } {
  const ai = new FakeAi(steps);
  const env: Env = {
    ASSETS: { fetch: async () => new Response("asset") },
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    JWT_SIGNING_KEY_A_STORE: secret(bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  if (withAi) env.AI = ai;
  return { env, ai };
}

function post(site: string, raw: string, options: { origin?: string; cookie?: string | null } = {}): Request {
  const headers = new Headers({ "Content-Type": "application/json", Origin: options.origin ?? site });
  const cookie = options.cookie === undefined ? (site === LOCAL ? null : token) : options.cookie;
  if (cookie !== null) headers.set("Cookie", `ss_access=${cookie}`);
  return new Request(`${site}${ACT}`, { method: "POST", headers, body: new TextEncoder().encode(raw) });
}

const LOOKUPS = new Map<string, readonly string[]>([
  [RESIDENTIAL_LOOKUP, ["Residential - House", "Commercial - Shop"]],
  [OCCUPANCY_LOOKUP, ["Private Rental", "Holiday Let"]],
]);

function context(): MappingContext {
  return mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), LOOKUPS);
}

const SUBMISSION = "Synthetic broker submission.\nCover starts on 1 June 2026. The property is a detached house.";

// The facts that the extract-facts task gave, with the ids that code gave.
const FACTS: Fact[] = [
  { id: "fact-1", topic: "submission", label: "Start date", value: "1 June 2026", source: "submission", quote: "Cover starts on 1 June 2026" },
  { id: "fact-2", topic: "submission", label: "Property type", value: "detached house", source: "submission", quote: "a detached house" },
];
// The facts in the body: the id, the label, the value, and the quote.
const BODY_FACTS = FACTS.map(({ id, label, value, quote }) => ({ id, label, value, quote }));

function mapBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "map-submission", submission: SUBMISSION, context: context(), facts: BODY_FACTS, ...overrides });
}

const MAPPING = {
  dispositions: [
    { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
    { factId: "fact-2", state: "needs clarification", question: "Which property type fits?", destination: { kind: "cell", table: "Properties", column: "MP_PropertyType", row: 0 } },
  ],
};

function mappingReply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

describe("POST /apps/assist/api/act, task map-submission", () => {
  it("returns the parsed dispositions of the given facts, the pages of the unit, the model id, and the duration", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const reply = (await response.json()) as MapSubmissionReply;
    expect(reply.model).toBe(MODEL);
    expect(reply.durationMs).toEqual(expect.any(Number));
    expect(reply.issues).toEqual([]);
    expect(reply.pageIds).toEqual(context().pages.map((p) => p.pageId));
    expect(reply.dropped).toEqual([]);
    expect(reply.dispositions).toEqual([
      { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
      { factId: "fact-2", state: "needs clarification", question: "Which property type fits?", destination: { kind: "cell", table: "Properties", column: "MP_PropertyType", row: 0 } },
    ]);
    expect(ai.calls).toHaveLength(1);
  });

  it("sends response_format with strict on, the unit schema, effort high, and no token cap", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    await worker.fetch(post(DEV, mapBody()), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "reasoning_effort", "response_format"]);
    expect(call.inputs.reasoning_effort).toBe("high");
    // Task 9h: the schema of the call lists the fact ids of the body in an enum.
    expect(call.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: MAP_SUBMISSION_OUTPUT_NAME, schema: unitSchema(["fact-1", "fact-2"]), strict: true } });
    expect(call.inputs.messages).toEqual(mapSubmissionMessages(context(), FACTS, SUBMISSION));
  });

  // T9d (Nic, 2026-11-27): the route sets the effort high. A body cannot set the effort.
  it.each([
    ["effort", { effort: "low" }],
    ["reasoning_effort", { reasoning_effort: "low" }],
  ])("gives 400 for a body with %s, calls no model, and sends reasoning_effort high on a plain call", async (_name, overrides) => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    expect((await worker.fetch(post(DEV, mapBody(overrides)), env)).status).toBe(400);
    expect(ai.calls).toEqual([]);
    expect((await worker.fetch(post(DEV, mapBody()), env)).status).toBe(200);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.inputs.reasoning_effort).toBe("high");
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(LOCAL, mapBody(), { origin: VITE }), env);
    expect(response.status).toBe(200);
  });

  it.each([
    ["an extra field", { ...MAPPING, schemeId: 71616 }],
    ["a list of facts", { ...MAPPING, facts: [] }],
    ["an unknown state", { dispositions: [{ factId: "fact-1", state: "guessed", reason: "x" }] }],
    ["the state not mapped, which code gives", { dispositions: [{ factId: "fact-1", state: "not mapped", reason: "x" }] }],
    ["no dispositions", {}],
    // Task 9g: a reply cut at the part marker of a split.
    ["a conversion cut at the part marker", { dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Bld_Years" }, value: "3", conversion: "Part " }] }],
  ])("returns no dispositions and one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([mappingReply(value)]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(200);
    const reply = (await response.json()) as MapSubmissionReply;
    expect(reply.dispositions).toBeNull();
    expect(reply.issues).toEqual([{ id: "act:unreadable-mapping", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    expect(reply.pageIds).toEqual(context().pages.map((p) => p.pageId));
  });

  it.each([
    ["text that is not JSON", choicesReply("The facts are: start date 1 June 2026.")],
    ["a JSON list", choicesReply("[]")],
    ["a cut reply", { choices: [{ message: { content: "{" }, finish_reason: "length" }] }],
  ])("gives 502 bad-reply for %s", async (_name, reply) => {
    const { env } = makeEnv([{ reply }]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad-reply", message: expect.any(String) });
  });

  it.each([
    [platformError(429), 429, "rate-limited"],
    [platformError(504), 502, "unavailable"],
    [new Error("boom"), 502, "failed"],
  ] as const)("maps a model error to its status and kind", async (error, status, kind) => {
    const { env } = makeEnv([{ error }]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: kind, message: expect.any(String) });
  });

  // Task 9o (Nic, 2026-11-29): the body and the log keep the platform code as a number, and no platform text.
  it("gives the Workers AI code in the body and logs the kind, the status, and the code only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const { env } = makeEnv([{ error: platformError(500, "AiError: 5007: Synthetic platform text") }]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ error: "failed", message: expect.any(String), code: 5007 });
    expect(JSON.stringify(body)).not.toContain("Synthetic platform text");
    expect(warn.mock.calls.map((call) => JSON.parse(String(call[0])))).toEqual([{ event: "act.model_error", kind: "failed", status: 500, code: 5007 }]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Synthetic platform text");
  });

  it("gives no code field and logs the kind only when the error has no status and no code", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const { env } = makeEnv([{ error: new Error("Synthetic platform text") }]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(await response.json()).toEqual({ error: "failed", message: expect.any(String) });
    expect(warn.mock.calls.map((call) => JSON.parse(String(call[0])))).toEqual([{ event: "act.model_error", kind: "failed" }]);
  });

  it("gives 502 no-binding when env.AI is absent", async () => {
    const { env } = makeEnv([], false);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "no-binding" });
  });

  it("gives 401 with no ss_access cookie, and calls no model", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody(), { cookie: null }), env);
    expect(response.status).toBe(401);
    expect(ai.calls).toEqual([]);
  });

  it.each([
    ["an extra field", mapBody({ caseId: 913377 })],
    ["a request field", mapBody({ request: "Map this." })],
    ["no submission", JSON.stringify({ task: "map-submission", context: context() })],
    ["a blank submission", mapBody({ submission: " \n " })],
    ["a submission that is not text", mapBody({ submission: ["a"] })],
    ["no context", JSON.stringify({ task: "map-submission", submission: SUBMISSION })],
    ["a context with an answer", mapBody({ context: { ...context(), answers: { Start_Date: "2026-06-01" } } })],
    ["no facts", JSON.stringify({ task: "map-submission", submission: SUBMISSION, context: context() })],
    ["facts that are not a list", mapBody({ facts: {} })],
    ["a fact with an extra field", mapBody({ facts: [{ ...BODY_FACTS[0], caseId: "913377" }] })],
    ["a fact with no quote", mapBody({ facts: [{ id: "fact-1", label: "x", value: "x" }] })],
    ["a fact id that code does not give", mapBody({ facts: [{ ...BODY_FACTS[0], id: "scheme-71616" }] })],
    ["a repeated fact id", mapBody({ facts: [BODY_FACTS[0], BODY_FACTS[0]] })],
    // Task 9h: the schema of the call needs at least one fact id. The browser sends no unit call when there is no fact.
    ["an empty list of facts", mapBody({ facts: [] })],
  ])("gives 400 for %s, and calls no model", async (_name, raw) => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, raw), env);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "bad_request", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });
});

describe("the submission limit of the map-submission task", () => {
  // The browser refuses a submission above SUBMISSION_MAX_CHARACTERS (src/domain/ingest/submission.ts). The act route
  // must take each submission that the browser takes. Its own limit must stay under the model window: a character is
  // at most 4 bytes of UTF-8, and the estimate is 3 bytes for each token.
  it("takes at least each submission that the browser takes, and stays under the model window", () => {
    expect(MAX_SUBMISSION_CHARS).toBeGreaterThanOrEqual(SUBMISSION_MAX_CHARACTERS);
    expect(Math.ceil((MAX_SUBMISSION_CHARS * 4) / 3) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS).toBeLessThan(MODEL_WINDOW_TOKENS);
    expect(MAX_SUBMISSION_CHARS * 4).toBeLessThan(MAX_BODY_BYTES);
  });

  it("takes a submission of the browser's limit, counted as a person counts characters, above the message limit of 20,000", async () => {
    // Each "😀" is one character and two UTF-16 code units.
    const submission = "😀".repeat(SUBMISSION_MAX_CHARACTERS);
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody({ submission })), env);
    expect(response.status).toBe(200);
    expect(ai.calls).toHaveLength(1);
  });

  it("gives 400 for one character above its limit, and calls no model", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody({ submission: "a".repeat(MAX_SUBMISSION_CHARS + 1) })), env);
    expect(response.status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 and calls no model when the prompt leaves no room for the output reserve", async () => {
    // A question text of 2.4 million bytes is about 800,000 tokens: under the window, and over it with the reserve.
    const big = mappingContext(setBehaviour(setOf([page("Page1", [q("Huge", "Text", { text: "x".repeat(2_400_000) })])]), "FirstPremium"), new Map());
    expect(estimateTokens(JSON.stringify(big))).toBeLessThan(MODEL_WINDOW_TOKENS);
    expect(estimateTokens(JSON.stringify(big)) + UNIT_OUTPUT_RESERVE_TOKENS).toBeGreaterThan(MODEL_WINDOW_TOKENS);
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody({ context: big })), env);
    expect(response.status).toBe(413);
    expect(ai.calls).toEqual([]);
  });

  it("gives 413 and calls no model when the estimate of the prompt is above the model window, and cuts nothing", async () => {
    // One question text of 3.2 million bytes passes the body limit and not the window.
    const big = mappingContext(setBehaviour(setOf([page("Page1", [q("Huge", "Text", { text: "x".repeat(3_200_000) })])]), "FirstPremium"), new Map());
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody({ context: big })), env);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "too_large_for_model", message: expect.any(String) });
    expect(ai.calls).toEqual([]);
  });
});

describe("a sliced map-submission job", () => {
  // The browser slices the context by pages with sliceForModel and posts one unit at a time. Each unit gets the whole
  // submission. The coverage lists every page once.
  const c = context();
  const window = estimateTokens(SUBMISSION) + estimateTokens(contextText(c)) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS - 1;
  const slice = sliceForModel(c, SUBMISSION, window);
  if (!slice.ok) throw new Error("The slice failed.");

  async function runJob(steps: FakeAiStep[]): Promise<{ outcomes: Map<string, UnitOutcome>; ai: FakeAi; replies: (MapSubmissionReply | null)[] }> {
    const { env, ai } = makeEnv(steps);
    const outcomes = new Map<string, UnitOutcome>();
    const replies: (MapSubmissionReply | null)[] = [];
    for (const unit of slice.ok ? slice.units : []) {
      const response = await worker.fetch(post(DEV, mapBody({ context: unit.context })), env);
      const reply = response.status === 200 ? ((await response.json()) as MapSubmissionReply) : null;
      replies.push(reply);
      expect(reply === null || reply.pageIds.join() === unit.pageIds.join()).toBe(true);
      outcomes.set(unit.id, reply !== null && reply.dispositions !== null ? "done" : "failed");
    }
    return { outcomes, ai, replies };
  }

  it("posts each unit with the whole submission, and the coverage lists every page once as covered", async () => {
    expect(slice.units.length).toBeGreaterThan(1);
    const { outcomes, ai } = await runJob(slice.units.map(() => mappingReply(MAPPING)));
    expect(ai.calls).toHaveLength(slice.units.length);
    for (const call of ai.calls) {
      const messages = call.inputs.messages as { content: string }[];
      expect(messages[1]!.content).toContain(SUBMISSION);
    }
    const coverage = coverageOf(slice.coverage, outcomes);
    expect(coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    expect(coverage.every((entry) => entry.covered)).toBe(true);
  });

  // Task 9h: a unit reply with an id that code did not give is a failed unit, never a silent "not mapped".
  it("shows the pages of a unit whose reply names an unknown fact id as not covered", async () => {
    const unknown = { dispositions: [{ factId: "1", state: "not relevant", reason: "r" }] };
    const steps: FakeAiStep[] = slice.units.map((_unit, index) => (index === 1 ? mappingReply(unknown) : mappingReply(MAPPING)));
    const { outcomes } = await runJob(steps);
    const coverage = coverageOf(slice.coverage, outcomes);
    expect(coverage.filter((entry) => !entry.covered).map((entry) => entry.pageId)).toEqual(slice.units[1]!.pageIds);
  });

  it("shows the pages of a unit whose call fails as not covered", async () => {
    const steps: FakeAiStep[] = slice.units.map((_unit, index) => (index === 1 ? { error: platformError(504) } : mappingReply(MAPPING)));
    const { outcomes } = await runJob(steps);
    const coverage = coverageOf(slice.coverage, outcomes);
    expect(coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    expect(coverage.filter((entry) => !entry.covered).map((entry) => entry.pageId)).toEqual(slice.units[1]!.pageIds);
  });
});

describe("act privacy, task map-submission", () => {
  afterEach(() => vi.restoreAllMocks());

  // Task 9h (E3 run 5): a unit reply that names an id that code did not give is a failed unit. Its pages are not
  // covered, and no fact of the unit gets a silent "not mapped".
  it("fails the unit for a disposition that names a fact id or a replacement that code did not give, reports each place, and returns no id of the model", async () => {
    const ids = ["scheme-71616", "case-913377", "client-5501", "agent-77"];
    const value = {
      dispositions: [
        ...ids.map((id) => ({ factId: id, state: "not relevant", reason: "r" })),
        { factId: "fact-1", state: "replaced", reason: "r", replacedBy: "client-9999" },
        { factId: "fact-2", state: "not relevant", reason: "r" },
      ],
    };
    const { env } = makeEnv([mappingReply(value)]);
    const text = await (await worker.fetch(post(DEV, mapBody()), env)).text();
    const reply = JSON.parse(text) as MapSubmissionReply;
    expect(reply.dispositions).toBeNull();
    expect(reply.issues).toEqual([{ id: "act:unknown-fact-id", title: expect.any(String), reason: expect.any(String), blocking: true }]);
    expect(reply.pageIds).toEqual(context().pages.map((p) => p.pageId));
    expect(reply.dropped).toEqual([
      { index: 0, reason: "unknown-fact" },
      { index: 1, reason: "unknown-fact" },
      { index: 2, reason: "unknown-fact" },
      { index: 3, reason: "unknown-fact" },
      { index: 4, reason: "unknown-replacement" },
    ]);
    for (const id of [...ids, "client-9999", "71616", "913377", "5501", "9999"]) expect(text).not.toContain(id);
  });

  // 2026-12-02: the route repairs model text with broken encoding. Review N1: a unit that code does not use counts no
  // repaired text.
  it("repairs the text of a reply that code uses and counts it, and counts 0 for a unit that fails for an unknown id", async () => {
    const repairable = { factId: "fact-1", state: "not relevant", reason: "A fee of Â£5." };
    const used = makeEnv([mappingReply({ dispositions: [repairable] })]);
    const usedReply = (await (await worker.fetch(post(DEV, mapBody()), used.env)).json()) as MapSubmissionReply;
    expect(usedReply.dispositions).toEqual([{ ...repairable, reason: "A fee of £5." }]);
    expect(usedReply.repaired).toBe(1);
    const failed = makeEnv([mappingReply({ dispositions: [repairable, { factId: "fact-9", state: "not relevant", reason: "Â£5" }] })]);
    const failedReply = (await (await worker.fetch(post(DEV, mapBody()), failed.env)).json()) as MapSubmissionReply;
    expect(failedReply.dispositions).toBeNull();
    expect(failedReply.repaired).toBe(0);
  });

  it.each([
    ["a fact id as a bare number", { dispositions: [{ factId: "1", state: "not relevant", reason: "r" }, { factId: "fact-2", state: "not relevant", reason: "r" }] }],
    ["a replacement as a bare number", { dispositions: [{ factId: "fact-1", state: "replaced", reason: "r", replacedBy: "2" }] }],
  ])("fails the unit for %s, with no dispositions", async (_name, value) => {
    const { env } = makeEnv([mappingReply(value)]);
    const reply = (await (await worker.fetch(post(DEV, mapBody()), env)).json()) as MapSubmissionReply;
    expect(reply.dispositions).toBeNull();
    expect(reply.dropped).toHaveLength(1);
    expect(reply.issues.map((issue) => issue.id)).toEqual(["act:unknown-fact-id"]);
  });

  it("writes no field of the submission, the context, or a fact, and no model text, to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const markers = {
      submission: "Unique submission text Calloway 4101",
      question: "Unique question text 4102",
      option: "Unique option 4103",
      fact: "Unique fact value 4104",
      model: "Unique model text 4105",
    };
    const marked = mappingContext(
      setBehaviour(setOf([page("Page1", [q("MarkedQuestion", "DropDown", { text: markers.question, options: [{ key: markers.option, value: markers.option }] })])]), "FirstPremium"),
      new Map(),
    );
    const facts = [{ id: "fact-1", label: markers.fact, value: markers.fact, quote: markers.submission }];
    const raw = mapBody({ submission: markers.submission, context: marked, facts });
    const steps: FakeAiStep[] = [
      mappingReply({ dispositions: [{ factId: "fact-1", state: "not relevant", reason: markers.model }] }),
      mappingReply({ dispositions: [], extra: markers.model }),
      { reply: choicesReply(markers.model) },
      { error: platformError(502, markers.model) },
      { error: platformError(429, markers.model) },
      { error: new Error(markers.model) },
    ];
    const { env } = makeEnv(steps);
    for (let i = 0; i < steps.length; i += 1) await worker.fetch(post(DEV, raw), env);
    // Bodies that the boundary refuses.
    await worker.fetch(post(DEV, mapBody({ submission: markers.submission, context: { ...marked, note: markers.model } })), env);
    await worker.fetch(post(DEV, mapBody({ submission: markers.submission, extra: markers.fact })), env);

    expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg) ?? String(arg))).join(" ");
        for (const value of [...Object.values(markers), "Calloway", "MarkedQuestion"]) expect(text).not.toContain(value);
      }
    }
  });
});
