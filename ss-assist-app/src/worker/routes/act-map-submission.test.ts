import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, type FakeAiStep } from "../../../test/fake-ai";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../../test/jwt";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, q, page, setOf, RESIDENTIAL_LOOKUP } from "../../../test/property-owners-set";
import { mappingContext, type MappingContext } from "../../domain/ingest/mapping-context";
import { MAPPING_SCHEMA } from "../../domain/ingest/mapping-schema";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { coverageOf, estimateTokens, sliceForModel, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS, type UnitOutcome } from "../../domain/ingest/units";
import worker, { type Env } from "../index";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionMessages } from "../prompts/map-submission";
import { MAX_BODY_BYTES, MAX_SUBMISSION_CHARS, MODEL_WINDOW_TOKENS, type MapSubmissionReply } from "./act";

// The map-submission task of the act route (slice 5 Task 9). GLM 5.3 gives the facts and the dispositions of one unit.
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

function mapBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ task: "map-submission", submission: SUBMISSION, context: context(), ...overrides });
}

const MAPPING = {
  facts: [
    { id: "f-start", topic: "cover", label: "Start date", value: "1 June 2026", source: "submission", quote: "Cover starts on 1 June 2026" },
    { id: "f-type", topic: "property", label: "Property type", value: "detached house", source: "submission", quote: "a detached house" },
  ],
  dispositions: [
    { factId: "f-start", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
    { factId: "f-type", state: "needs clarification", question: "Which property type fits?", destination: { kind: "cell", table: "Properties", column: "MP_PropertyType", row: 0 } },
  ],
};

function mappingReply(value: unknown): FakeAiStep {
  return { reply: choicesReply(JSON.stringify(value)) };
}

describe("POST /apps/assist/api/act, task map-submission", () => {
  it("returns the parsed mapping with ids made by code, the pages of the unit, the model id, and the duration", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const reply = (await response.json()) as MapSubmissionReply;
    expect(reply.model).toBe(MODEL);
    expect(reply.durationMs).toEqual(expect.any(Number));
    expect(reply.issues).toEqual([]);
    expect(reply.pageIds).toEqual(context().pages.map((p) => p.pageId));
    expect(reply.mapping?.facts.map((fact) => fact.id)).toEqual(["fact-1", "fact-2"]);
    expect(reply.mapping?.facts[0]).toMatchObject({ label: "Start date", value: "1 June 2026", quote: "Cover starts on 1 June 2026" });
    expect(reply.mapping?.dispositions).toEqual([
      { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
      { factId: "fact-2", state: "needs clarification", question: "Which property type fits?", destination: { kind: "cell", table: "Properties", column: "MP_PropertyType", row: 0 } },
    ]);
    expect(ai.calls).toHaveLength(1);
  });

  it("sends response_format with strict on and the mapping schema, with no token cap and no reasoning setting", async () => {
    const { env, ai } = makeEnv([mappingReply(MAPPING)]);
    await worker.fetch(post(DEV, mapBody()), env);
    const call = ai.calls[0]!;
    expect(call.model).toBe(MODEL);
    expect(Object.keys(call.inputs).sort()).toEqual(["messages", "response_format"]);
    expect(call.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: MAP_SUBMISSION_OUTPUT_NAME, schema: MAPPING_SCHEMA, strict: true } });
    expect(call.inputs.messages).toEqual(mapSubmissionMessages(context(), SUBMISSION));
  });

  it("works in local dev mode", async () => {
    const { env } = makeEnv([mappingReply(MAPPING)]);
    const response = await worker.fetch(post(LOCAL, mapBody(), { origin: VITE }), env);
    expect(response.status).toBe(200);
  });

  it.each([
    ["an extra field", { ...MAPPING, schemeId: 71616 }],
    ["a fact with an extra field", { ...MAPPING, facts: [{ ...MAPPING.facts[0], caseId: "913377" }] }],
    ["an unknown state", { ...MAPPING, dispositions: [{ factId: "f-start", state: "guessed", reason: "x" }] }],
    ["no dispositions", { facts: MAPPING.facts }],
  ])("returns no mapping and one blocking issue for a reply with %s, which does not parse", async (_name, value) => {
    const { env } = makeEnv([mappingReply(value)]);
    const response = await worker.fetch(post(DEV, mapBody()), env);
    expect(response.status).toBe(200);
    const reply = (await response.json()) as MapSubmissionReply;
    expect(reply.mapping).toBeNull();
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
  const window = estimateTokens(SUBMISSION) + estimateTokens(JSON.stringify(c)) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS - 1;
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
      outcomes.set(unit.id, reply !== null && reply.mapping !== null ? "done" : "failed");
    }
    return { outcomes, ai, replies };
  }

  it("posts each unit with the whole submission, and the coverage lists every page once as covered", async () => {
    expect(slice.units.length).toBeGreaterThan(1);
    const { outcomes, ai } = await runJob(slice.units.map(() => mappingReply(MAPPING)));
    expect(ai.calls).toHaveLength(slice.units.length);
    for (const call of ai.calls) {
      const messages = call.inputs.messages as { content: string }[];
      expect(messages[1]!.content.endsWith(SUBMISSION)).toBe(true);
    }
    const coverage = coverageOf(slice.coverage, outcomes);
    expect(coverage.map((entry) => entry.pageId)).toEqual(c.pages.map((p) => p.pageId));
    expect(coverage.every((entry) => entry.covered)).toBe(true);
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

  it("returns no id that the model gave", async () => {
    const ids = ["scheme-71616", "case-913377", "client-5501", "agent-77"];
    const value = {
      facts: ids.map((id, index) => ({ id, topic: "t", label: `Fact ${index}`, value: "v", source: "submission", quote: "q" })),
      dispositions: [
        ...ids.map((id) => ({ factId: id, state: "replaced", reason: "r", replacedBy: ids[0] })),
        { factId: "client-9999", state: "not relevant", reason: "r" },
      ],
    };
    const { env } = makeEnv([mappingReply(value)]);
    const text = await (await worker.fetch(post(DEV, mapBody()), env)).text();
    expect(JSON.parse(text).mapping).not.toBeNull();
    for (const id of [...ids, "client-9999", "71616", "913377", "5501", "9999"]) expect(text).not.toContain(id);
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
    const raw = mapBody({ submission: markers.submission, context: marked });
    const fact = { id: "f1", topic: "t", label: markers.fact, value: markers.fact, source: "submission", quote: markers.submission };
    const steps: FakeAiStep[] = [
      mappingReply({ facts: [fact], dispositions: [{ factId: "f1", state: "not relevant", reason: markers.model }] }),
      mappingReply({ facts: [fact], dispositions: [], extra: markers.model }),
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
