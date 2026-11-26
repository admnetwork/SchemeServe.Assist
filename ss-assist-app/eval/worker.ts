// The local E1 eval Worker. Only `wrangler dev --config eval/wrangler.toml --remote` runs it. It is never deployed.
// eval/wrangler.toml gives it no route and no deploy environment, and scripts/copy-files.sh leaves eval/ out of the copy.
//
// POST /e1 takes { caseId, method, strict? }. The Worker builds the prompt of that case from the bundled E1 set and
// the shortlist of the bundled E1 lookups for the request. It calls the model through the same adapter as the act
// route, and returns the record of the call.
// It reads only the bundled JSON. It never calls SchemeServe. It holds no case or client data. It logs nothing.

import type { DataLookup } from "../src/domain/change/lookups";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { ONE_CHANGE_SCHEMA } from "../src/domain/change/one-change-schema";
import { ModelError, workersAiModel, type ModelEnv, type ModelErrorKind, type ModelOutput } from "../src/worker/model";
import casesJson from "./e1/cases.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import type { E1Case } from "./e1/score";
import { E1_OUTPUT_NAME, e1Messages, e1PromptHash } from "./prompt";

export type EvalEnv = ModelEnv;

export type E1Method = ModelOutput["method"];

export const E1_METHODS: readonly E1Method[] = ["tools", "response_format", "json"];

// The record of one call. strict is null when the request has none. model is null when the Worker has no model id.
// value is present only for a reply that the adapter reads. error is present only for a ModelError.
export type E1CallResult = {
  caseId: string;
  method: E1Method;
  strict: boolean | null;
  model: string | null;
  promptHash: string;
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
  value?: unknown;
  error?: ModelErrorKind;
};

const cases = casesJson as E1Case[];
const lookups = lookupsJson as DataLookup[];

function loadSet(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = loadSet();

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type CallRequest = { c: E1Case; method: E1Method; strict: boolean | null };

// Return the request, or a fixed text that says why the body is not valid.
function readBody(body: unknown): CallRequest | string {
  if (!isObject(body)) return "The body must be an object with caseId, method, and strict.";
  if (Object.keys(body).some((key) => !["caseId", "method", "strict"].includes(key))) return "The body can hold only caseId, method, and strict.";
  const c = cases.find((item) => item.id === body.caseId);
  if (c === undefined) return "caseId is not an E1 case id.";
  const method = E1_METHODS.find((item) => item === body.method);
  if (method === undefined) return "method must be tools, response_format, or json.";
  if (body.strict !== undefined && typeof body.strict !== "boolean") return "strict must be true or false.";
  if (method === "json" && body.strict !== undefined) return "The json method takes no strict.";
  return { c, method, strict: body.strict ?? null };
}

function outputOf(method: E1Method, strict: boolean | null): ModelOutput {
  if (method === "json") return { method };
  return { method, name: E1_OUTPUT_NAME, schema: ONE_CHANGE_SCHEMA, ...(strict === null ? {} : { strict }) };
}

async function callModel(env: EvalEnv, { c, method, strict }: CallRequest): Promise<Response> {
  const base = { caseId: c.id, method, strict, promptHash: await e1PromptHash(set, lookups) };
  const started = Date.now();
  try {
    const reply = await workersAiModel(env).run({ task: "e1", messages: e1Messages(set, lookups, c.request), output: outputOf(method, strict) });
    const result: E1CallResult = {
      ...base,
      model: reply.model,
      durationMs: reply.durationMs,
      ...(reply.promptTokens === undefined ? {} : { promptTokens: reply.promptTokens }),
      ...(reply.completionTokens === undefined ? {} : { completionTokens: reply.completionTokens }),
      value: reply.value,
    };
    return json(result, 200);
  } catch (caught) {
    const kind = caught instanceof ModelError ? caught.kind : "failed";
    const model = typeof env.AI_MODEL === "string" && env.AI_MODEL !== "" ? env.AI_MODEL : null;
    const result: E1CallResult = { ...base, model, durationMs: Math.max(0, Date.now() - started), error: kind };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

export default {
  async fetch(request: Request, env: EvalEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/e1") return json({ error: "not_found" }, 404);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    let body: unknown;
    try {
      body = JSON.parse(await request.text());
    } catch {
      return json({ error: "bad_request", message: "The body must be JSON." }, 400);
    }
    const read = readBody(body);
    if (typeof read === "string") return json({ error: "bad_request", message: read }, 400);
    return callModel(env, read);
  },
};
