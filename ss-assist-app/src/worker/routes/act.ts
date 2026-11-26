// POST /apps/assist/api/act. The Act stage of the loop. The body names the task:
// - No task: the echo task. The route calls the model once and returns a Proposal that passes validateProposal.
// - task "scheme-edit": the route calls the model once for an ordered list of changes to a question set, and returns
//   the parsed changes. It does not apply them. The browser applies each change, runs the checks, and builds one
//   proposal for each change, in order (docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23).
//   Spec: docs/specs/doing/slice-2-scheme-edit.md, "worker" and "Contracts".
// - task "rules-request": the route calls the model once for one view action on the rules view, and returns the parsed
//   ViewRequest. The body holds the request text and the curated context only: no rule body, case, or answer.
//   Spec: docs/specs/doing/slice-3-rules-view.md, "Requests in words" and "worker".
// It logs no request body, no field of the context, no model text, and no token. It stores nothing.

import { isEnvironmentName } from "../../domain/environments";
import type { EnvironmentName } from "../../domain/environments";
import { readCuratedContext } from "../../domain/change/context";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import { parseChanges, type OneChange } from "../../domain/change/one-change";
import type { Issue, Proposal, Source } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import { isLocalDev, type AccessAllowed, type AccessEnv } from "../access";
import { ModelError, type ChatMessage, type Model, type ModelReply, type ModelRequest } from "../model";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeMessages } from "../prompts/one-change";
import { RULES_REQUEST_OUTPUT_NAME, rulesRequestMessages } from "../prompts/rules-request";
import { readRulesRequestContext } from "../../domain/rules/request-context";
import { parseViewRequest, type ViewRequest } from "../../domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";

export type ActResult = { status: number; body: unknown };

// The reply of the scheme-edit task. changes holds one or more changes, in the order that they must apply. It is empty
// when the model reply is not a list of changes that parseChanges reads, and issues then holds one blocking issue.
// model and durationMs come from the model call.
export type SchemeEditReply = { changes: OneChange[]; model: string; durationMs: number; issues: Issue[] };

// The reply of the rules-request task. request is null when the model reply is not one ViewRequest, and issues then
// holds one blocking issue. The Worker parses the reply. It does not run checkViewRequest, because the rule ids and the
// other scheme ids are not in its context. The browser parses the reply again and checks it before it runs it.
export type RulesRequestReply = { request: ViewRequest | null; model: string; durationMs: number; issues: Issue[] };

// One body limit for every task. Slice 0 sized 256 KiB for the echo body, which holds no scheme data.
// The curated context of a large question set can be larger. Nic chose one limit of 10 MiB for all tasks on
// 2026-11-25. A larger body gets 413, and nothing is cut.
export const MAX_BODY_BYTES = 10 * 1024 * 1024;

// The context window of GLM 5.3, in tokens (docs/specs/doing/model-analysis.md, "Facts"). The route estimates the
// tokens of the full prompt as its UTF-8 bytes divided by 3. A token of English text or JSON is often longer than
// 3 bytes, so the estimate is usually high. A prompt above the window by the estimate gets 413, so that the platform never cuts a prompt.
export const MODEL_WINDOW_TOKENS = 1_048_576;
const BYTES_PER_TOKEN = 3;
const MAX_MESSAGE_CHARS = 20_000;
const MAX_SOURCES = 50;
const MAX_FIELDS = 1000;
const MAX_SIZE_KEYS = 50;
const MAX_TITLE_CHARS = 80;
const MAX_NAME_CHARS = 80;

// A source summary holds only these keys. Any other key gives 400, so that no record values arrive.
// The browser builds each summary from fixed names and paths and from the field names and counts of a read.
// It never builds a summary from record values.
const SOURCE_KEYS: ReadonlySet<string> = new Set(["name", "environment", "path", "readAt", "size", "fields"]);
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/;
const API_PATH = /^\/[A-Za-z0-9_./-]{0,299}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

const SYSTEM_PROMPT =
  "You are SchemeServe Assist. This is an echo test of the model connection. " +
  "Restate the person's message in one short sentence. Do not add facts.";

const UNREADABLE_CHANGE: Issue = {
  id: "act:unreadable-change",
  title: "The model did not give a change that Assist can read",
  reason: "The reply of the model is not a list of changes in the expected form. Nothing changes. Send the request again, or say it in other words.",
  blocking: true,
};

const UNREADABLE_REQUEST: Issue = {
  id: "act:unreadable-request",
  title: "The model did not give a view action that Assist can read",
  reason: "The reply of the model is not one view action in the expected form. Nothing changes. Send the request again, or say it in other words.",
  blocking: true,
};

const LOCAL_ACCOUNT_NOTE: Issue = {
  id: "local:account",
  title: "No verified account in local dev",
  reason: "Local dev mode has no ss_access token, so the Worker has no account id. The proposal shows account 0. The UI holds the account of the own login.",
  blocking: false,
};

function error(status: number, code: string, message: string): ActResult {
  return { status, body: { error: code, message } };
}

const bad = (message: string): ActResult => error(400, "bad_request", message);
const tooLarge = (): ActResult => error(413, "too_large", "The request is too large.");

// The media type must be application/json. Parameters such as charset are ignored. Case is ignored.
// Another type gives 415. A cross-origin page cannot send this type without a CORS preflight,
// and the Worker answers no preflight, so another page or local tool cannot send a simple POST.
function isJson(request: Request): boolean {
  const type = request.headers.get("Content-Type");
  return type !== null && type.split(";")[0]!.trim().toLowerCase() === "application/json";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Origin rule. A browser sends Origin on each fetch POST. A request with no Origin gives 403.
// - Not local: Origin must equal the origin of the request URL. Another trusted SchemeServe origin is refused.
// - Local dev mode: the page is on the Vite server and Vite sends the call on to wrangler, so the two ports differ.
//   Origin must then be an HTTP loopback origin on dev (isLocalDev), on any port.
function originAllowed(request: Request, url: URL, env: AccessEnv, local: boolean): boolean {
  const origin = request.headers.get("Origin");
  if (origin === null) return false;
  if (!local) return origin === url.origin;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && isLocalDev(parsed, env);
  } catch {
    return false;
  }
}

// Return the sources, or a text that says why the input is not a valid list of source summaries.
function readSources(value: unknown): Source[] | string {
  if (!Array.isArray(value)) return "sources must be a list.";
  if (value.length > MAX_SOURCES) return `sources can hold no more than ${MAX_SOURCES} items.`;
  const sources: Source[] = [];
  for (const [index, item] of value.entries()) {
    const at = `Source ${index + 1}`;
    if (!isObject(item)) return `${at} must be an object.`;
    for (const key of Object.keys(item)) {
      if (!SOURCE_KEYS.has(key)) return `${at} has a key that is not part of a source summary.`;
    }
    const { name, environment, path, readAt, size, fields } = item;
    if (typeof name !== "string" || !name.trim() || name.length > MAX_NAME_CHARS || CONTROL.test(name))
      return `${at} needs a name of no more than ${MAX_NAME_CHARS} characters.`;
    if (!isEnvironmentName(environment)) return `${at} has an unknown environment.`;
    if (typeof path !== "string" || !API_PATH.test(path) || path.includes("//") || path.includes(".."))
      return `${at} needs an API path with no query.`;
    if (typeof readAt !== "string" || !ISO_TIME.test(readAt) || !Number.isFinite(Date.parse(readAt)))
      return `${at} needs readAt as an ISO 8601 time.`;
    if (!isObject(size)) return `${at} needs size as an object of counts.`;
    const sizeEntries = Object.entries(size);
    if (sizeEntries.length > MAX_SIZE_KEYS) return `${at} has too many counts.`;
    for (const [key, count] of sizeEntries) {
      if (!FIELD_NAME.test(key) || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
        return `${at} has a size entry that is not a count.`;
    }
    const source: Source = {
      id: `source-${index + 1}`,
      name,
      environment,
      path,
      readAt,
      size: Object.fromEntries(sizeEntries) as Record<string, number>,
    };
    if (fields !== undefined) {
      if (!Array.isArray(fields) || fields.length > MAX_FIELDS) return `${at} needs fields as a list of field names.`;
      if (!fields.every((field) => typeof field === "string" && FIELD_NAME.test(field)))
        return `${at} has an item in fields that is not a field name.`;
      source.fields = [...fields] as string[];
    }
    sources.push(source);
  }
  return sources;
}

// The first line of the message that has text, cut to the title length.
function titleOf(message: string): string {
  const line = message.split(/\r?\n/).find((part) => part.trim() !== "")?.trim() ?? "";
  return line.length <= MAX_TITLE_CHARS ? line : `${line.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

export async function act(
  request: Request,
  env: AccessEnv,
  access: AccessAllowed | "local",
  model: Model,
): Promise<ActResult> {
  if (request.method !== "POST") return error(405, "method_not_allowed", "Use POST.");

  const url = new URL(request.url);
  const local = access === "local";
  if (!originAllowed(request, url, env, local)) {
    return error(403, "forbidden_origin", "The request must come from the Assist page.");
  }

  if (!isJson(request)) return error(415, "unsupported_media_type", "The request must be application/json.");

  // Local dev mode takes the environment from the body, after the body is read. It is dev when the body has none.
  let environment: EnvironmentName = "dev";
  let accountId: string;
  if (access === "local") {
    accountId = "0";
  } else {
    if (!isEnvironmentName(access.environment)) return error(500, "unknown_environment", "The Worker environment is not known.");
    if (access.accountId === null) return error(403, "no_account", "Your SchemeServe session has no account id.");
    environment = access.environment;
    accountId = String(access.accountId);
  }

  // Refuse a large body before the read when Content-Length states its size.
  // A chunked body has no Content-Length, so the read counts the bytes and stops when the count passes the limit.
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return tooLarge();
  const raw = await readLimited(request);
  if (raw === null) return tooLarge();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("The request body must be JSON.");
  }
  if (!isObject(body)) return bad("The request body must be an object with message and sources.");
  if (body.task !== undefined) {
    if (body.task === "scheme-edit") return schemeEdit(body, model);
    if (body.task === "rules-request") return rulesRequest(body, model);
    return bad("task must be scheme-edit or rules-request, or absent for the echo task.");
  }
  if (Object.keys(body).some((key) => key !== "message" && key !== "sources" && key !== "environment"))
    return bad("The request body can hold only message, sources, and environment.");
  // Only local dev mode uses the environment of the body. It has no ss_access token that names one.
  // A deployed Worker ignores it and keeps the environment of DEPLOYMENT_ENV.
  if (local && body.environment !== undefined) {
    if (!isEnvironmentName(body.environment)) return bad("environment must be dev, labs, beta, or live.");
    environment = body.environment;
  }
  const { message } = body;
  if (typeof message !== "string" || !message.trim()) return bad("message must be text that is not empty.");
  if (message.length > MAX_MESSAGE_CHARS) return bad(`message can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  const sources = readSources(body.sources);
  if (typeof sources === "string") return bad(sources);

  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: message },
  ];
  const reply = await runModel(model, { task: "echo", messages });
  if ("status" in reply) return reply;

  const proposal: Proposal = {
    id: crypto.randomUUID(),
    title: titleOf(message),
    environment,
    accountId,
    context: { sources, notRead: [] },
    action: {
      method: { kind: "model", model: reply.model, task: "echo", durationMs: reply.durationMs },
      coverage: [],
      evidence: [{ kind: "model-reply", quote: reply.text }],
      questions: [],
      issues: local ? [LOCAL_ACCOUNT_NOTE] : [],
    },
    change: { steps: [] },
    result: null,
  };

  // Never return a proposal that fails its checks.
  if (validateProposal(proposal).length > 0) {
    return error(500, "invalid_proposal", "Assist made a proposal that failed its checks. Nothing is shown.");
  }
  return { status: 200, body: proposal };
}

// Read the body as text. Return null as soon as the byte count passes MAX_BODY_BYTES, so that a large body is never
// held in full. The decoder replaces bytes that are not UTF-8, as Request.text() does.
async function readLimited(request: Request): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join("");
}

// A high estimate of the tokens of the full prompt: the UTF-8 bytes of each message, divided by 3.
function estimatedTokens(messages: readonly ChatMessage[]): number {
  const encoder = new TextEncoder();
  const bytes = messages.reduce((total, message) => total + encoder.encode(message.content).length, 0);
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

// Call the model once. A model error gives 429 for a rate limit and 502 for any other kind.
async function runModel(model: Model, request: ModelRequest): Promise<ModelReply | ActResult> {
  try {
    return await model.run(request);
  } catch (caught) {
    const failure = caught instanceof ModelError ? caught : new ModelError("failed");
    // Log the kind only. The error holds no model text, but log no more than the kind.
    console.warn(JSON.stringify({ event: "act.model_error", kind: failure.kind }));
    return error(failure.kind === "rate-limited" ? 429 : 502, failure.kind, failure.message);
  }
}

// The scheme-edit task. The body holds exactly task, request, and context.
async function schemeEdit(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "request" && key !== "context"))
    return bad("The scheme-edit body can hold only task, request, and context.");
  const { request } = body;
  if (typeof request !== "string" || !request.trim()) return bad("request must be text that is not empty.");
  if (request.length > MAX_MESSAGE_CHARS) return bad(`request can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  const read = readCuratedContext(body.context);
  if (!read.ok) return bad(read.message);
  const { context } = read;

  const messages = oneChangeMessages(context.pages, context.lookups.shortlist, request);
  if (estimatedTokens(messages) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The question set is too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "scheme-edit",
    messages,
    // The method of the accepted E1 run (docs/model-results.md, "Choices"). No token cap and no reasoning setting.
    output: { method: "response_format", name: ONE_CHANGE_OUTPUT_NAME, schema: CHANGES_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;

  // An empty list or one change that does not parse gives the blocking issue, and no change goes back.
  const parsed = parseChanges(reply.value);
  const result: SchemeEditReply = parsed.ok
    ? { changes: parsed.changes, model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { changes: [], model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_CHANGE] };
  return { status: 200, body: result };
}

// The rules-request task. The body holds exactly task, request, and context. The context holds only the fields of
// RulesRequestContext, so a rule body, a case, or an answer gives 400.
async function rulesRequest(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "request" && key !== "context"))
    return bad("The rules-request body can hold only task, request, and context.");
  const { request } = body;
  if (typeof request !== "string" || !request.trim()) return bad("request must be text that is not empty.");
  if (request.length > MAX_MESSAGE_CHARS) return bad(`request can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  const read = readRulesRequestContext(body.context);
  if (!read.ok) return bad(read.message);

  const messages = rulesRequestMessages(read.context, request);
  if (estimatedTokens(messages) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The context of the scheme is too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "rules-request",
    messages,
    // The method of the accepted E1 run (docs/model-results.md, "Choices"), until E5 gives its own choice.
    // No token cap and no reasoning setting.
    output: { method: "response_format", name: RULES_REQUEST_OUTPUT_NAME, schema: VIEW_REQUEST_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;

  const parsed = parseViewRequest(reply.value);
  const result: RulesRequestReply = parsed.ok
    ? { request: parsed.request, model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { request: null, model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_REQUEST] };
  return { status: 200, body: result };
}
