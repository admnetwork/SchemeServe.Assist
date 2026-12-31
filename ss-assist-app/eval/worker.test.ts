import { describe, expect, it } from "vitest";
import { contextLookups, previousProposal, type PreviousProposal } from "../src/domain/change/context";
import { parseOneChange, type OneChange } from "../src/domain/change/one-change";
import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { shortlistLookups, type DataLookup } from "../src/domain/change/lookups";
import { CHANGES_SCHEMA } from "../src/domain/change/one-change-schema";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { FakeAi, choicesReply, clefChoiceReply, fakeStream, firstPart, platformError, sse, SSE_DONE, textPart, toolCallsReply, totalParts, withUsage, type FakeAiStep } from "../test/fake-ai";
import casesJson from "./e1/cases.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import type { E1Case } from "./e1/score";
import { E1_OUTPUT_NAME, e1Messages, e4RulesPromptHash, e4OppositesPromptHash, e4RatingsPromptHash } from "./prompt";
import worker, { type EvalEnv } from "./worker";
import { ACT_ACCEPT, ACT_STREAM_TYPE, ACT_WORKING_LINE, wholeActReply } from "../src/domain/act-stream";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import type { E5Case } from "./e5/score";
import { E5_OUTPUT_NAME, e5PromptHash } from "./prompt";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { VIEW_REQUEST_SCHEMA } from "../src/domain/rules/view-request-schema";
import { rulesRequestMessages } from "../src/worker/prompts/rules-request";
import { CASE_REQUEST_SCHEMA } from "../src/domain/case/case-request-schema";
import { TARGET_STATUSES, type TargetStatus } from "../src/domain/case/statuses";
import { CLEF, decisionInputs, type DecisionRequest } from "../src/worker/decision";
import { CASE_STATUS_ANSWER_IDS } from "../src/worker/prompts/case-status";
import e6CasesJson from "./e6/cases.json";
import type { E6Case } from "./e6/score";
import { E6_OUTPUT_NAME, e6Messages, e6PromptHash, e6StatusDecision } from "./prompt";

function decisionInputsOf(request: DecisionRequest): Record<string, unknown> {
  const built = decisionInputs(request);
  if (!("inputs" in built)) throw new Error("The decision is refused.");
  return built.inputs;
}

const MODEL = "@cf/zai-org/glm-5.3";
const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };

function parsedSet(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const BASE = "http://localhost:8790";
const cases = casesJson as E1Case[];
const first = cases[0] as E1Case;

function makeEnv(steps: FakeAiStep[]): { env: EvalEnv; ai: FakeAi } {
  const ai = new FakeAi(steps);
  return { env: { AI: ai, AI_MODEL: MODEL }, ai };
}

function post(body: unknown, path = "/e1"): Request {
  return new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function call(env: EvalEnv, request: Request): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await worker.fetch(request, env);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("eval worker, POST /e1", () => {
  it("calls the model with the tools method and returns the structured value, the model, the hash, the duration, and the tokens", async () => {
    const reply = withUsage(toolCallsReply([{ name: E1_OUTPUT_NAME, arguments: JSON.stringify(first.expected) }]), 1200, 80);
    const { env, ai } = makeEnv([{ reply }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "tools", strict: true }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: first.id, method: "tools", strict: true, model: MODEL, promptTokens: 1200, completionTokens: 80, value: first.expected });
    expect(body.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof body.durationMs).toBe("number");
    expect(body.error).toBeUndefined();

    const inputs = ai.calls[0]?.inputs ?? {};
    expect(ai.calls[0]?.model).toBe(MODEL);
    expect(inputs.tools).toEqual([{ type: "function", function: { name: E1_OUTPUT_NAME, parameters: CHANGES_SCHEMA, strict: true } }]);
    expect(inputs.tool_choice).toBe("required");
    const messages = inputs.messages as { role: string; content: string }[];
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.content.endsWith(first.request)).toBe(true);
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
  });

  it("sends the shortlist of the E1 lookups for the request of a lookup case, as the act route will", async () => {
    const c = cases.find((item) => item.id === "e1-lookup-03") as E1Case;
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(c.expected)) }]);
    const { status } = await call(env, post({ caseId: c.id, method: "json" }));
    expect(status).toBe(200);
    const messages = ai.calls[0]?.inputs.messages as { role: string; content: string }[];
    const lookups = lookupsJson as DataLookup[];
    const shortlist = shortlistLookups(lookups, c.request).lookups;
    expect(messages[1]?.content).toContain(JSON.stringify(contextLookups(shortlist)));
    expect(messages).toEqual(e1Messages(parsedSet(), lookups, c.request, insurers, accountInsurers));
  });

  it("sends response_format with the schema, and no strict when the body has none", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(first.expected)) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "response_format" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ method: "response_format", strict: null, value: first.expected });
    expect(body).not.toHaveProperty("promptTokens");
    expect(ai.calls[0]?.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: E1_OUTPUT_NAME, schema: CHANGES_SCHEMA } });
  });

  it("sends only the messages for the json method", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(first.expected)) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ method: "json", strict: null, value: first.expected });
    expect(Object.keys(ai.calls[0]?.inputs ?? {})).toEqual(["messages", "stream", "stream_options"]);
  });

  it("answers 429 with the error kind for a rate-limited call", async () => {
    const { env } = makeEnv([{ error: platformError(429) }]);
    const { status, body } = await call(env, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(429);
    expect(body).toMatchObject({ caseId: first.id, method: "json", strict: null, model: MODEL, error: "rate-limited" });
    expect(body).not.toHaveProperty("value");
  });

  it("answers 502 with the error kind for a reply that it cannot read, and holds no model text", async () => {
    const { env } = makeEnv([{ reply: choicesReply("not json, secret words") }]);
    const response = await worker.fetch(post({ caseId: first.id, method: "json" }), env);
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(JSON.parse(text)).toMatchObject({ error: "bad-reply" });
    expect(text).not.toContain("secret words");
  });

  it("answers 502 with no-binding when the AI binding is missing", async () => {
    const { status, body } = await call({ AI_MODEL: MODEL }, post({ caseId: first.id, method: "json" }));
    expect(status).toBe(502);
    expect(body).toMatchObject({ error: "no-binding" });
  });

  it.each([
    ["an unknown case", { caseId: "e1-none", method: "json" }],
    ["an unknown method", { caseId: "e1-add-01", method: "xml" }],
    ["strict with json", { caseId: "e1-add-01", method: "json", strict: true }],
    ["strict that is not a boolean", { caseId: "e1-add-01", method: "tools", strict: "yes" }],
    ["an extra key", { caseId: "e1-add-01", method: "json", context: {} }],
    ["words of the chat that are blank", { caseId: "e1-add-01", method: "json", request: " " }],
    ["a question that is not text", { caseId: "e1-add-01", method: "json", request: "Add it", answered: 1 }],
    ["a body that is not an object", ["e1-add-01"]],
  ])("answers 400 for %s and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    const result = await call(env, post(body));
    expect(result.status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("answers 405 for a method other than POST, and 404 for another path", async () => {
    const { env, ai } = makeEnv([]);
    expect((await worker.fetch(new Request(`${BASE}/e1`), env)).status).toBe(405);
    expect((await worker.fetch(post({ caseId: first.id, method: "json" }, "/act"), env)).status).toBe(404);
    expect(ai.calls).toHaveLength(0);
  });
});

// Slice 2a Task 9: a follow-up case needs the record of the previous proposal in the body, read as the act route reads
// it. Another case must not have one.
describe("eval worker, POST /e1 with a follow-up case", () => {
  const followUp = cases.find((c) => c.previous !== undefined) as E1Case;
  function previous(): PreviousProposal {
    const changes = followUp.previous!.changes.map((item): OneChange => {
      const parsed = parseOneChange(item);
      if (!parsed.ok) throw new Error("A previous change does not parse.");
      return parsed.change;
    });
    return previousProposal(parsedSet(), followUp.previous!.request, changes);
  }

  it("sends the record of the previous proposal before the request, with the messages of the act route", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify({ changes: followUp.expected })) }]);
    const { status } = await call(env, post({ caseId: followUp.id, method: "json", previous: previous() }));
    expect(status).toBe(200);
    const messages = ai.calls[0]?.inputs.messages as { role: string; content: string }[];
    expect(messages).toEqual(e1Messages(parsedSet(), lookupsJson as DataLookup[], followUp.request, insurers, accountInsurers, previous()));
    expect(messages[1]?.content).toContain(JSON.stringify(previous()));
  });

  it.each<[string, () => Record<string, unknown>]>([
    ["a follow-up case with no previous proposal", () => ({ caseId: followUp.id, method: "json" })],
    ["a previous proposal on a case that is not a follow-up", () => ({ caseId: first.id, method: "json", previous: previous() })],
    ["a previous proposal with an extra key", () => ({ caseId: followUp.id, method: "json", previous: { ...previous(), answers: {} } })],
    ["a previous proposal that is not an object", () => ({ caseId: followUp.id, method: "json", previous: "FireAlarm" })],
  ])("answers 400 for %s and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    const result = await call(env, post(body()));
    expect(result.status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("refuses a previous proposal on /e5", async () => {
    const { env, ai } = makeEnv([]);
    const e5 = (e5CasesJson as E5Case[])[0]!;
    const result = await call(env, post({ caseId: e5.id, method: "json", previous: previous() }, "/e5"));
    expect(result.status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });
});

describe("eval worker, POST /e5", () => {
  const e5Cases = e5CasesJson as E5Case[];
  const e5First = e5Cases[0] as E5Case;
  const workerContext = e5ContextJson.worker as RulesRequestContext;

  it("calls the model with the rules-request prompt and returns the record of the call", async () => {
    const reply = withUsage(choicesReply(JSON.stringify(e5First.expected)), 900, 20);
    const { env, ai } = makeEnv([{ reply }]);
    const { status, body } = await call(env, post({ caseId: e5First.id, method: "response_format", strict: true }, "/e5"));
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: e5First.id, method: "response_format", strict: true, model: MODEL, promptTokens: 900, completionTokens: 20, value: e5First.expected });
    expect(body.promptHash).toBe(await e5PromptHash(workerContext));
    expect(typeof body.durationMs).toBe("number");

    const inputs = ai.calls[0]?.inputs ?? {};
    expect(inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: E5_OUTPUT_NAME, schema: VIEW_REQUEST_SCHEMA, strict: true } });
    // The same messages as the act route, from the worker part of the fixture alone.
    expect(inputs.messages).toEqual(rulesRequestMessages(workerContext, e5First.request));
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
  });

  it("sends the tools method with the view request schema", async () => {
    const { env, ai } = makeEnv([{ reply: toolCallsReply([{ name: E5_OUTPUT_NAME, arguments: JSON.stringify(e5First.expected) }]) }]);
    const { status, body } = await call(env, post({ caseId: e5First.id, method: "tools", strict: false }, "/e5"));
    expect(status).toBe(200);
    expect(body.value).toEqual(e5First.expected);
    expect(ai.calls[0]?.inputs.tools).toEqual([{ type: "function", function: { name: E5_OUTPUT_NAME, parameters: VIEW_REQUEST_SCHEMA, strict: false } }]);
  });

  it("answers 502 with the error kind for a model error", async () => {
    const { env } = makeEnv([{ error: platformError(503) }]);
    const { status, body } = await call(env, post({ caseId: e5First.id, method: "json" }, "/e5"));
    expect(status).toBe(502);
    expect(body).toMatchObject({ caseId: e5First.id, error: "unavailable" });
  });

  it.each([
    ["an E1 case id", { caseId: "e1-add-01", method: "json" }],
    ["an extra key", { caseId: "e5-search-01", method: "json", context: {} }],
  ])("answers 400 for %s and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    expect((await call(env, post(body, "/e5"))).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("refuses an E5 case id on /e1", async () => {
    const { env, ai } = makeEnv([]);
    expect((await call(env, post({ caseId: e5First.id, method: "json" }))).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });
});

describe("eval worker, POST /e6", () => {
  const e6Cases = e6CasesJson as E6Case[];
  const statusCase = e6Cases.find((c) => c.expected.kind === "propose-status")!;
  const listCase = e6Cases.find((c) => c.expected.kind === "list-scheme-cases")!;

  function statusReply(top: TargetStatus): FakeAiStep {
    const rest = 0.1 / (TARGET_STATUSES.length - 1);
    const probabilities = Object.fromEntries(TARGET_STATUSES.map((label) => [CASE_STATUS_ANSWER_IDS[label], label === top ? 0.9 : rest]));
    return { reply: clefChoiceReply(probabilities, { inputTokens: 300 }) };
  }

  it("calls GLM 5.3 with the case-request prompt of the case context and returns the record of the call", async () => {
    const reply = withUsage(choicesReply(JSON.stringify(listCase.expected)), 800, 30);
    const { env, ai } = makeEnv([{ reply }]);
    const { status, body } = await call(env, post({ caseId: listCase.id, method: "response_format", strict: true }, "/e6"));
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: listCase.id, method: "response_format", strict: true, model: MODEL, promptTokens: 800, completionTokens: 30, value: listCase.expected });
    expect(body.promptHash).toBe(await e6PromptHash());

    const inputs = ai.calls[0]?.inputs ?? {};
    expect(ai.calls[0]?.model).toBe(MODEL);
    expect(inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: E6_OUTPUT_NAME, schema: CASE_REQUEST_SCHEMA, strict: true } });
    expect(inputs.messages).toEqual(e6Messages(listCase));
    for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
  });

  it("sends the tools method with the CaseRequest schema", async () => {
    const { env, ai } = makeEnv([{ reply: toolCallsReply([{ name: E6_OUTPUT_NAME, arguments: JSON.stringify(listCase.expected) }]) }]);
    const { status, body } = await call(env, post({ caseId: listCase.id, method: "tools", strict: false }, "/e6"));
    expect(status).toBe(200);
    expect(body.value).toEqual(listCase.expected);
    expect(ai.calls[0]?.inputs.tools).toEqual([{ type: "function", function: { name: E6_OUTPUT_NAME, parameters: CASE_REQUEST_SCHEMA, strict: false } }]);
  });

  it("calls Clef for the clef method and returns the label of its choice, not the answer id", async () => {
    const { env, ai } = makeEnv([statusReply("On Cover")]);
    const { status, body } = await call(env, post({ caseId: statusCase.id, method: "clef" }, "/e6"));
    expect(status).toBe(200);
    expect(body).toMatchObject({ caseId: statusCase.id, method: "clef", strict: null, model: CLEF, promptTokens: 300, value: "On Cover", confidence: 0.9 });
    expect(body.promptHash).toBe(await e6PromptHash());
    expect(ai.calls[0]?.model).toBe(CLEF);
    expect(ai.calls[0]?.inputs).toEqual(decisionInputsOf(e6StatusDecision(statusCase)));
  });

  it("answers 502 with the error kind for a Clef reply that it cannot read, and holds no model text", async () => {
    const { env } = makeEnv([{ reply: { model: "clef", answers: { answer: { choice: "Secret text" } } } }]);
    const { status, body } = await call(env, post({ caseId: statusCase.id, method: "clef" }, "/e6"));
    expect(status).toBe(502);
    expect(body).toMatchObject({ caseId: statusCase.id, method: "clef", model: CLEF, error: "bad-reply" });
    expect(JSON.stringify(body)).not.toContain("Secret text");
  });

  it("answers 429 for a rate-limited Clef call", async () => {
    const { env } = makeEnv([{ error: platformError(429) }]);
    const { status, body } = await call(env, post({ caseId: statusCase.id, method: "clef" }, "/e6"));
    expect(status).toBe(429);
    expect(body).toMatchObject({ error: "rate-limited" });
  });

  it.each([
    ["an E5 case id", { caseId: "e5-search-01", method: "json" }],
    ["clef with strict", { caseId: "e6-status-01", method: "clef", strict: true }],
    ["an extra key", { caseId: "e6-status-01", method: "json", context: {} }],
  ])("answers 400 for %s and calls no model", async (_name, body) => {
    const { env, ai } = makeEnv([]);
    expect((await call(env, post(body, "/e6"))).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("refuses the clef method on /e1 and /e5", async () => {
    const { env, ai } = makeEnv([]);
    expect((await call(env, post({ caseId: first.id, method: "clef" }))).status).toBe(400);
    expect((await call(env, post({ caseId: "e5-search-01", method: "clef" }, "/e5"))).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });
});

describe("eval worker, the tasks of the act route", () => {
  const postAct = (body: unknown, path: string) => new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(body) });

  it("runs find-personal on /personal, and refuses another task on each path", async () => {
    const items = [{ kind: "Person", quote: "Jane Testley" }];
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify({ items })) }]);
    expect(await call(env, postAct({ task: "find-personal", text: "Jane Testley" }, "/personal"))).toMatchObject({ status: 200, body: { items } });
    expect((await call(env, postAct({ task: "write-submission" }, "/personal"))).status).toBe(400);
    expect((await call(env, postAct({ task: "find-personal", text: "Jane Testley" }, "/submission"))).status).toBe(400);
    expect(ai.calls).toHaveLength(1);
  });

  it("runs match-options on /options, and refuses another task there", async () => {
    const matches = [{ id: "value-1", option: "Tea Room", reason: "Same trade." }];
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify({ matches })) }]);
    const body = { task: "match-options", values: [{ id: "value-1", question: null, value: "tea shop" }], options: ["Tea Room"] };
    expect(await call(env, postAct(body, "/options"))).toMatchObject({ status: 200, body: { matches } });
    expect((await call(env, postAct({ task: "find-personal", text: "Jane Testley" }, "/options"))).status).toBe(400);
    expect(ai.calls).toHaveLength(1);
  });

  // The comparison of the efforts of the match call (slice 18 Task 6). The body of the product cannot hold an effort.
  it("runs build-rules on /rules, with the effort of the address", async () => {
    const units = [{ id: "unit-0000000a", sectionTitle: "Tea", above: [], before: "", header: [], text: "Decline a tea shop." }];
    const reply = { units: [{ unitId: "unit-0000000a", results: [] }] };
    const body = { task: "build-rules", units, pages: [], shownWhen: [] };
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(reply)) }, { reply: choicesReply(JSON.stringify(reply)) }]);
    expect(await call(env, postAct(body, "/rules"))).toMatchObject({ status: 200, body: { reply } });
    expect((await call(env, postAct(body, "/rules?effort=high"))).status).toBe(200);
    expect(ai.calls.map(({ inputs }) => inputs.reasoning_effort)).toEqual([undefined, "high"]);
    expect((await call(env, postAct(body, "/rules?effort=most"))).status).toBe(400);
    expect((await call(env, postAct({ ...body, effort: "high" }, "/rules"))).status).toBe(400);
    expect(ai.calls).toHaveLength(2);
  });

  // The runner of the rules compares it before the first call (eval/e4/rules-run.ts).
  it("gives the hash of the build-rules prompt for a GET of /rules, with no model call", async () => {
    const { env, ai } = makeEnv([]);
    expect(await call(env, new Request("http://localhost:8790/rules"))).toMatchObject({ status: 200, body: { promptHash: await e4RulesPromptHash() } });
    expect(ai.calls).toHaveLength(0);
  });

  // The comparison of the efforts of the call that reads the rate tables (slice 12 Task 19).
  it("runs build-ratings on /ratings with the effort of the address, and gives the hash of its prompt with no model call", async () => {
    const units = [{ id: "unit-0000000a", sectionTitle: "Tea", above: [], before: "", header: [], text: "The fee is £5." }];
    const reply = { covers: [], items: [], noRate: [{ unitId: "unit-0000000a", reason: "summary" }] };
    const body = { task: "build-ratings", units, pages: [], shownWhen: [] };
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(reply)) }]);
    expect(await call(env, postAct(body, "/ratings?effort=high"))).toMatchObject({ status: 200, body: { reply } });
    expect(ai.calls.map(({ inputs }) => inputs.reasoning_effort)).toEqual(["high"]);
    expect((await call(env, postAct({ ...body, task: "build-rules" }, "/ratings"))).status).toBe(400);
    expect(await call(env, new Request("http://localhost:8790/ratings"))).toMatchObject({ status: 200, body: { promptHash: await e4RatingsPromptHash() } });
    expect(ai.calls).toHaveLength(1);
  });

  // The comparison of the efforts of the call that finds the texts that disagree with a rule (slice 18).
  it("runs build-opposites on /opposites with the effort of the address, and gives the hash of its prompt with no model call", async () => {
    const reply = { rules: [{ id: "rule-1", against: [] }] };
    const body = { task: "build-opposites", rules: [{ id: "rule-1", action: "decline", sections: ["Tea"], quotes: ["Decline a tea shop."] }], sections: [{ id: "section-1", title: "Tea", text: "Decline a tea shop." }] };
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify(reply)) }]);
    expect(await call(env, postAct(body, "/opposites?effort=high"))).toMatchObject({ status: 200, body: { reply } });
    expect(ai.calls.map(({ inputs }) => inputs.reasoning_effort)).toEqual(["high"]);
    expect((await call(env, postAct({ ...body, task: "build-rules" }, "/opposites"))).status).toBe(400);
    expect(await call(env, new Request("http://localhost:8790/opposites"))).toMatchObject({ status: 200, body: { promptHash: await e4OppositesPromptHash() } });
    expect(ai.calls).toHaveLength(1);
  });

  it("runs scheme-summary on /summary, and refuses another task there", async () => {
    const sentences = [{ part: "covers", text: "The product covers shops.", ids: ["F1"] }];
    const { env, ai } = makeEnv([{ reply: choicesReply(JSON.stringify({ sentences, groups: [] })) }]);
    expect(await call(env, postAct({ task: "scheme-summary", items: [{ id: "F1", kind: "scheme", text: "Scheme: Synthetic shops" }] }, "/summary"))).toMatchObject({ status: 200, body: { summary: { sentences, groups: [] } } });
    expect((await call(env, postAct({ task: "find-personal", text: "Jane Testley" }, "/summary"))).status).toBe(400);
    expect(ai.calls).toHaveLength(1);
  });

  // Workers locks the body of a request after a clone, so the route got no body, and each call failed (2026-12-25).
  it("reads the body one time, with no clone of the request", async () => {
    const { env } = makeEnv([{ reply: choicesReply(JSON.stringify({ items: [] })) }]);
    const request = postAct({ task: "find-personal", text: "Jane Testley" }, "/personal");
    request.clone = () => {
      throw new Error("The request was cloned.");
    };
    expect(await call(env, request)).toMatchObject({ status: 200, body: { items: [] } });
  });
});

describe("eval worker, the effort of a run", () => {
  const act = (path: string, task: Record<string, unknown>) => new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(task) });

  it.each(["/e1", "/e5", "/e6"])("%s sends the effort of the address, and records it", async (path) => {
    const caseId = { "/e1": first.id, "/e5": (e5CasesJson as E5Case[])[0]!.id, "/e6": (e6CasesJson as E6Case[])[0]!.id }[path];
    const { env, ai } = makeEnv([{ reply: choicesReply("{}") }]);
    expect((await call(env, post({ caseId, method: "json" }, `${path}?effort=high`))).body).toMatchObject({ effort: "high" });
    expect(ai.calls[0]?.inputs.reasoning_effort).toBe("high");
  });

  it("sends and records no effort when the address has none", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply("{}") }]);
    expect((await call(env, post({ caseId: first.id, method: "json" }))).body).toMatchObject({ effort: null });
    expect(ai.calls[0]?.inputs).not.toHaveProperty("reasoning_effort");
  });

  it("sends the effort of the address on a task of the act route", async () => {
    const { env, ai } = makeEnv([{ reply: choicesReply('{"items":[]}') }]);
    expect((await call(env, act("/personal?effort=high", { task: "find-personal", text: "Jane Testley" }))).status).toBe(200);
    expect(ai.calls[0]?.inputs.reasoning_effort).toBe("high");
  });

  it("refuses an unknown effort, and an effort for Clef or for a path that takes none", async () => {
    const { env, ai } = makeEnv([]);
    const status = e6CasesJson.find((item) => "expectedStatus" in item) ?? e6CasesJson[0]!;
    expect((await call(env, post({ caseId: first.id, method: "json" }, "/e1?effort=none"))).status).toBe(400);
    expect((await call(env, post({ caseId: status.id, method: "clef" }, "/e6?effort=high"))).status).toBe(400);
    expect((await call(env, post({}, "/e4?effort=high"))).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });
});

describe("eval worker, POST /chat", () => {
  const body = { messages: [{ role: "user", content: "Hello" }], mode: "fast", tools: [] };
  const postChat = (path: string) => new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(body) });
  const effortOf = async (path: string) => {
    const { env, ai } = makeEnv([{ reply: choicesReply("Hello.") }]);
    await (await worker.fetch(postChat(path), env)).text();
    return ai.calls[0]?.inputs.reasoning_effort;
  };

  it("uses the effort of the mode, or the effort of an E7 run", async () => {
    expect(await effortOf("/chat")).toBe("high");
    expect(await effortOf("/chat?effort=low")).toBe("low");
    const { env, ai } = makeEnv([]);
    expect((await worker.fetch(postChat("/chat?effort=none"), env)).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });
});

// Slice 11 Task 36: the fetch of Node stops after 300 s with no headers, so a runner asks for a reply that starts at once.
describe("eval worker, the streamed form", () => {
  it.each<[string, FakeAiStep, number]>([
    ["a good reply", { reply: choicesReply(JSON.stringify(first.expected)) }, 200],
    ["a busy platform", { error: platformError(429) }, 429],
  ])("gives the status and the body of the call in the envelope, for %s", async (_name, step, status) => {
    const body = { caseId: first.id, method: "json" };
    const request = post(body);
    request.headers.set("Accept", ACT_ACCEPT);
    const response = await worker.fetch(request, makeEnv([step]).env);
    expect(response.headers.get("Content-Type")).toBe(ACT_STREAM_TYPE);
    const copy = await response.clone().text();
    expect(copy.startsWith(ACT_WORKING_LINE)).toBe(true);
    // The phase tells that the model works, and not that only the Worker does.
    expect(copy.includes('"phase":"writing"')).toBe(status === 200);
    const reply = await wholeActReply(response);
    const old = await call(makeEnv([step]).env, post(body));
    expect([reply.status, old.status]).toEqual([status, status]);
    // Each time is a real one, so it can differ by a millisecond.
    const noTimes = { durationMs: 0, firstChunkMs: 0, longestGapMs: 0 };
    expect({ ...(await reply.json() as object), ...noTimes }).toEqual({ ...old.body, ...noTimes });
  });

  const envelopeOf = async (path: string, body: unknown, step: FakeAiStep) => {
    const request = post(body, path);
    request.headers.set("Accept", ACT_ACCEPT);
    request.headers.set("Origin", BASE);
    const lines = (await (await worker.fetch(request, makeEnv([step]).env)).text()).trim().split("\n");
    return JSON.parse(lines.at(-1)!) as { type: string; status: number; body: Record<string, unknown>; usage?: unknown };
  };
  const personal = { task: "find-personal", text: "Made-up Person lives here." };
  const total = [firstPart(900), textPart('{"items":[]}', "stop"), ...totalParts(900, 40, 640)];

  it("has the usage of the model call beside the body, with the cached tokens", async () => {
    const { usage, ...reply } = await envelopeOf("/personal", personal, { reply: fakeStream([...total.map(sse), SSE_DONE]).stream });
    expect(reply).toMatchObject({ type: "result", status: 200, body: { items: [] } });
    expect(usage).toEqual({ model: MODEL, promptTokens: 900, cachedPromptTokens: 640, completionTokens: 40, atLimit: false });
    expect(JSON.stringify(reply)).not.toContain("cachedPromptTokens");
  });

  it("has the tokens that came before a stream broke, and no cached tokens", async () => {
    const { status, body, usage } = await envelopeOf("/personal", personal, { reply: fakeStream([firstPart(900), textPart('{"items":[]}')].map(sse)).stream });
    expect([status, body.error]).toEqual([502, "unavailable"]);
    expect(usage).toEqual({ model: MODEL, promptTokens: 900, completionTokens: 2, atLimit: false });
  });

  it("says that a reply reached the output limit", async () => {
    const { status, body, usage } = await envelopeOf("/personal", personal, { reply: fakeStream([firstPart(900), textPart('{"items":[', "length"), ...totalParts(900, 40, 640)].map(sse).concat(SSE_DONE)).stream });
    expect([status, body.error]).toEqual([502, "bad-reply"]);
    expect(usage).toMatchObject({ completionTokens: 40, atLimit: true });
  });

  it("has no usage when it made no model call", async () => {
    expect(await envelopeOf("/personal", { task: "other" }, { reply: null })).not.toHaveProperty("usage");
  });
});
