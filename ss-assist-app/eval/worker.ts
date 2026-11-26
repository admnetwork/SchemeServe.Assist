// The local eval Worker of E1 and E5. Only `wrangler dev --config eval/wrangler.toml --remote` runs it. It is never deployed.
// eval/wrangler.toml gives it no route and no deploy environment, and scripts/copy-files.sh leaves eval/ out of the copy.
//
// POST /e1 takes { caseId, method, strict? }. The Worker builds the prompt of that case from the bundled E1 set and
// the shortlist of the bundled E1 lookups for the request. It calls the model through the same adapter as the act
// route, and returns the record of the call.
// POST /e5 takes the same body for an E5 case. The Worker builds the prompt of that case from the worker part of the
// bundled E5 context, with the messages of the rules-request act task. The browser part never goes to the model.
// It reads only the bundled JSON. It never calls SchemeServe. It holds no case or client data. It logs nothing.

import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import type { DataLookup } from "../src/domain/change/lookups";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { CHANGES_SCHEMA } from "../src/domain/change/one-change-schema";
import { ModelError, workersAiModel, type ModelEnv, type ModelErrorKind, type ModelOutput } from "../src/worker/model";
import casesJson from "./e1/cases.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import type { E1Case } from "./e1/score";
import { E1_OUTPUT_NAME, E5_OUTPUT_NAME, e1Messages, e1PromptHash, e5Messages, e5PromptHash } from "./prompt";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { VIEW_REQUEST_SCHEMA } from "../src/domain/rules/view-request-schema";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import type { E5Case } from "./e5/score";

export type EvalEnv = ModelEnv;

export type E1Method = ModelOutput["method"];

export const E1_METHODS: readonly E1Method[] = ["tools", "response_format", "json"];

// The record of one call, for E1 and for E5. strict is null when the request has none. model is null when the Worker has no model id.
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
const e5Cases = e5CasesJson as E5Case[];
const e5Context = e5ContextJson.worker as RulesRequestContext;
const lookups = lookupsJson as DataLookup[];
const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };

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

type EvalCase = { id: string; request: string };

type CallRequest = { c: EvalCase; method: E1Method; strict: boolean | null };

// What one set gives the call: its cases, its output name and schema, its messages, and its prompt hash.
type EvalSet = {
  name: string;
  cases: readonly EvalCase[];
  outputName: string;
  schema: Record<string, unknown>;
  messages: (request: string) => ReturnType<typeof e1Messages>;
  promptHash: () => Promise<string>;
};

const SETS: Readonly<Record<string, EvalSet>> = {
  "/e1": {
    name: "E1",
    cases,
    outputName: E1_OUTPUT_NAME,
    schema: CHANGES_SCHEMA,
    messages: (request) => e1Messages(set, lookups, request, insurers, accountInsurers),
    promptHash: () => e1PromptHash(set, lookups, insurers, accountInsurers),
  },
  "/e5": {
    name: "E5",
    cases: e5Cases,
    outputName: E5_OUTPUT_NAME,
    schema: VIEW_REQUEST_SCHEMA,
    messages: (request) => e5Messages(e5Context, request),
    promptHash: () => e5PromptHash(e5Context),
  },
};

// Return the request, or a fixed text that says why the body is not valid.
function readBody(body: unknown, evalSet: EvalSet): CallRequest | string {
  if (!isObject(body)) return "The body must be an object with caseId, method, and strict.";
  if (Object.keys(body).some((key) => !["caseId", "method", "strict"].includes(key))) return "The body can hold only caseId, method, and strict.";
  const c = evalSet.cases.find((item) => item.id === body.caseId);
  if (c === undefined) return `caseId is not an ${evalSet.name} case id.`;
  const method = E1_METHODS.find((item) => item === body.method);
  if (method === undefined) return "method must be tools, response_format, or json.";
  if (body.strict !== undefined && typeof body.strict !== "boolean") return "strict must be true or false.";
  if (method === "json" && body.strict !== undefined) return "The json method takes no strict.";
  return { c, method, strict: body.strict ?? null };
}

function outputOf(evalSet: EvalSet, method: E1Method, strict: boolean | null): ModelOutput {
  if (method === "json") return { method };
  return { method, name: evalSet.outputName, schema: evalSet.schema, ...(strict === null ? {} : { strict }) };
}

async function callModel(env: EvalEnv, evalSet: EvalSet, { c, method, strict }: CallRequest): Promise<Response> {
  const base = { caseId: c.id, method, strict, promptHash: await evalSet.promptHash() };
  const started = Date.now();
  try {
    const task = evalSet.name.toLowerCase();
    const reply = await workersAiModel(env).run({ task, messages: evalSet.messages(c.request), output: outputOf(evalSet, method, strict) });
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
    const evalSet = Object.hasOwn(SETS, url.pathname) ? SETS[url.pathname] : undefined;
    if (evalSet === undefined) return json({ error: "not_found" }, 404);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    let body: unknown;
    try {
      body = JSON.parse(await request.text());
    } catch {
      return json({ error: "bad_request", message: "The body must be JSON." }, 400);
    }
    const read = readBody(body, evalSet);
    if (typeof read === "string") return json({ error: "bad_request", message: read }, 400);
    return callModel(env, evalSet, read);
  },
};
