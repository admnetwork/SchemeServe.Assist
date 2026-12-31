// The local eval Worker of E1, E3, E4, E5, and E6. Only `wrangler dev --config eval/wrangler.toml --remote` runs it. It is never deployed.
// eval/wrangler.toml gives it no route and no deploy environment, and tools/copy-files.sh leaves eval/ out of the copy.
//
// POST /e1 takes { caseId, method, strict? }. The Worker builds the prompt of that case from the bundled E1 set and
// the shortlist of the bundled E1 lookups for the request. It calls the model through the same adapter as the act
// route, and returns the record of the call. For a follow-up case (a case with previous in cases.json), the body must
// also hold previous: the record of the previous proposal, which the Worker reads with readPreviousProposal, as the act
// route does (slice 2a Task 9). The body of another case must not hold it.
// POST /e5 takes the same body for an E5 case. The Worker builds the prompt of that case from the worker part of the
// bundled E5 context, with the messages of the rules-request act task. The browser part never goes to the model.
// POST /e6 takes the same body for an E6 case. For a GLM method, the Worker builds the messages of the case-request act
// task from the model part of the case context. For the method "clef", it calls Clef with the decision of the
// case-status act task, and returns the label of Clef's choice as the value: one of the 10 TARGET_STATUSES.
// POST /e3 takes { caseId, method, strict?, submission } for the extract call of an E3 case, with caseId
// "<case id>~extract", and builds the messages of the extract-facts act task. It takes { caseId, method, strict?,
// submission, context, facts } for one unit, with caseId "<case id>~unit-<n>". The Worker reads the context and the
// facts strictly, builds the messages of the map-submission act task, and calls GLM 5.3. For the method "clef" or "clef-flash" it takes { caseId, method,
// kind, question, value or evidence, options } for one Clef item of E3, and calls that model with the decision of the
// choose-option act task. The value is { option, score }.
// A GLM body of /e3 can also hold effort: max, high, or low. The Worker passes it to the adapter as the reasoning effort
// (T9c, Nic, 2026-11-27). With no effort, the adapter sends none and the model default max applies. A Clef body
// takes no effort. Each /e3 result records the effort, or null when the call sent none. A body of /e4 can also hold effort.
// /e1, /e5, /e6, and the tasks of the act route take the effort in the address, as in /e1?effort=high, and so does /chat. With
// no effort there, the request is the request of the product. Another path refuses it.
// POST /e4 takes { caseId: "plan", method, strict, sections, pageTitles } for the plan call of a specification build, and
// { caseId: "page-<n>~section-<m>", method, strict, pageTitle, pageId, section, index, others } for the call of one section
// (slice 11 Tasks 18 and 28). The Worker reads the body with the checks of the build-plan and build-page act tasks, and
// sends the same request. The method is response_format with strict true, as in the act route. With no effort,
// the model default applies. For a specification with no heading, { caseId: "sections", method, strict, text } gives its sections
// (slice 11 Task 35).
// POST /read-page takes { caseId, image, options } for one PDF page that the layout could not read, with caseId
// "<name>~page-<n>" (slice 5 Task 18c, review R2 of 2026-11-28). The Worker reads the body with the checks of the
// read-page act task, and sends the same request: the messages, the schema, the vision model, and max_tokens
// (readPageRequest). The value is the parsed reply. The vision runner (eval/vision-runner.ts) checks the lines.
// POST /submission is the write-submission task of the act route, with no access check (slice 13 Task 38). It takes no other
// task. The runner (eval/submission/run.ts) makes the answers up and proves the text.
// POST /personal is the find-personal task of the act route, in the same way (slice 13 Task 42). The runner
// (eval/personal/run.ts) sends made-up documents, and scores the list against the key.
// POST /options is the match-options task of the act route, in the same way (slice 13 Task 49). The runner (eval/options/run.ts)
// sends made-up lists and values, and scores the matches against the key.
// POST /rules is the build-rules task of the act route, in the same way (slice 18 Task 6). The runner is
// eval/e4/rules-run.ts. A GET gives the hash of the prompt, so that the runner refuses a Worker with old code before the first call.
// POST /ratings is the build-ratings task of the act route, in the same way (slice 12 Part B Task 19). The runner is
// eval/e4/ratings-run.ts. A GET gives the hash of the prompt, so that the runner refuses a Worker with old code before the first call.
// POST /opposites is the build-opposites task of the act route, in the same way (slice 18). The runner is eval/e4/opposites/run.ts. A GET gives the
// hash of the prompt, so that the runner refuses a Worker with old code before the first call.
// POST /summary is the scheme-summary task of the act route, in the same way (slice 13 Task 33). The runner (eval/summary/run.ts)
// sends made-up schemes, and counts the sentences that code refused.
// POST /chat-probe streams one chat call with made-up scheme text (slice 13 Task 5). See eval/chat-probe.ts.
// POST /transcribe-probe sends one made-up recording to Whisper (slice 13 Task 24). See eval/transcribe-probe.ts.
// The runner sends the E3 context and submission, because the question set of E3 is in inputs/, which git ignores.
// It reads only the bundled JSON. It never calls SchemeServe. It holds no case or client data. It logs nothing.

import type { InsurerList, SchemeInsurer } from "../src/domain/change/insurers";
import { applyChange } from "../src/domain/change/apply";
import { lookupIds, type DataLookup } from "../src/domain/change/lookups";
import { parseOneChange } from "../src/domain/change/one-change";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import { CHANGES_SCHEMA } from "../src/domain/change/one-change-schema";
import {
  isReasoningEffort,
  ModelError,
  REASONING_EFFORTS,
  workersAiDecider,
  workersAiModel,
  type ChatMessage,
  type ModelEnv,
  type ChunkTimes,
  type Model,
  type ModelErrorKind,
  type ModelOutput,
  type ModelRequest,
  type ReasoningEffort,
  type ModelCallReport,
  type ModelObserver,
} from "../src/worker/model";
import { ChatStreamReader } from "../src/worker/chat-stream";
import { CASE_REQUEST_SCHEMA } from "../src/domain/case/case-request-schema";
import type { DecisionRequest } from "../src/worker/decision";
import { statusOfAnswerId } from "../src/worker/prompts/case-status";
import { optionOfAnswerId as optionOf } from "../src/worker/prompts/choose-option";
import e6CasesJson from "./e6/cases.json";
import type { E6Case } from "./e6/score";
import casesJson from "./e1/cases.json";
import partsJson from "./e1/parts.json";
import accountInsurersJson from "./e1/account-insurers.json";
import insurersJson from "./e1/insurers.json";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import type { E1Case } from "./e1/score";
import {
  E1_OUTPUT_NAME,
  e1Messages,
  e1PromptHash,
  E3_EXTRACT_OUTPUT_NAME,
  E3_OUTPUT_NAME,
  e3ClefDecision,
  e3ExtractMessages,
  e3Messages,
  e3PromptHash,
  e4BuildWorkerHash,
  e4ListWorkerHash,
  e4RulesPromptHash,
  e4OppositesPromptHash,
  e4RatingsPromptHash,
  e4SectionsPromptHash,
  e4SuggestWorkerHash,
  E5_OUTPUT_NAME,
  e5Messages,
  e5PromptHash,
  E6_OUTPUT_NAME,
  e6Messages,
  e6PromptHash,
  e6StatusDecision,
} from "./prompt";
import { readPreviousProposal, type PreviousProposal } from "../src/domain/change/context";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { VIEW_REQUEST_SCHEMA } from "../src/domain/rules/view-request-schema";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import type { E5Case } from "./e5/score";
import { readMappingContext } from "../src/domain/ingest/mapping-context";
import { EXTRACTION_SCHEMA, unitSchema } from "../src/domain/ingest/mapping-schema";
import { CLEF, CLEF_FLASH, type ClefModel } from "../src/worker/decision";
import { readChooseOptionInput } from "../src/worker/prompts/choose-option";
import e3CasesJson from "./e3/cases.json";
import { clefItems, type E3Cases } from "./e3/score";
import type { Fact } from "../src/domain/ingest/facts";
import { buildCorrectRequest, readBuildCorrectInput } from "../src/worker/prompts/build-correct";
import { buildChecklistRequest, readBuildChecklistInput } from "../src/worker/prompts/build-checklist";
import { buildSectionsRequest, readBuildSectionsInput } from "../src/worker/prompts/build-sections";
import { listedSection } from "./e4/list-id";
import { isSectionsId } from "./e4/sections-id";
import { buildSuggestRequest, readBuildSuggestInput } from "../src/worker/prompts/build-suggest";
import { buildPageRequest, readBuildPageInput } from "../src/worker/prompts/build-page";
import { buildPlanRequest, readBuildPlanInput } from "../src/worker/prompts/build-plan";
import { ACT_STREAM_TYPE, wantsActStream, type ModelPhase } from "../src/domain/act-stream";
import { act } from "../src/worker/routes/act";
import { heldStream } from "../src/worker/routes/act-stream";
import { isSuggestId } from "./e4/suggest-id";
import { chat } from "../src/worker/routes/chat";
import { chatProbeResponse } from "./chat-probe";
import { transcribeProbeResponse } from "./transcribe-probe";
import { READ_PAGE_SCHEMA, readPageInput, readPageRequest, VISION_MODEL } from "../src/worker/prompts/read-page";

export type EvalEnv = ModelEnv;

// The paths that take one task of the act route.
const ACT_PATHS: Readonly<Record<string, string>> = { "/submission": "write-submission", "/personal": "find-personal", "/options": "match-options", "/rules": "build-rules", "/ratings": "build-ratings", "/opposites": "build-opposites", "/summary": "scheme-summary" };

// The paths that take the effort in the address, beside /chat. The effort goes on the request at the binding, so that the code
// of the product stays as it is.
const EFFORT_PATHS: readonly string[] = ["/e1", "/e5", "/e6", ...Object.keys(ACT_PATHS)];

function withEffort(env: EvalEnv, effort: ReasoningEffort | undefined): EvalEnv {
  const ai = env.AI;
  if (ai === undefined || effort === undefined) return env;
  return { ...env, AI: { run: (model, inputs) => ai.run(model, { ...inputs, reasoning_effort: effort }) } };
}

export type E1Method = ModelOutput["method"];

export const E1_METHODS: readonly E1Method[] = ["tools", "response_format", "json"];

// A method of the eval Worker: an output method of GLM 5.3, "clef" for the Clef decision call of E6 and E3, or
// "clef-flash" for the Clef-flash decision call of E3.
export type EvalMethod = E1Method | "clef" | "clef-flash";

// The record of one call, for E1, E5, and E6. strict is null when the request has none. model is null when the Worker has
// no model id. value is present only for a reply that the adapter reads. error is present only for a ModelError.
// For the method "clef" of E6: value is the label of Clef's choice, confidence is Clef's confidence, and promptTokens is the
// input token count of Clef. Clef gives no completion tokens.
// effort is present for /e1, /e3, /e5, and /e6: the reasoning effort that the call sent, or null when it sent none.
export type E1CallResult = {
  caseId: string;
  method: EvalMethod;
  strict: boolean | null;
  model: string | null;
  promptHash: string;
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
  value?: unknown;
  confidence?: number;
  effort?: ReasoningEffort | null;
  error?: ModelErrorKind;
  // The adapter stopped the call, because the model gave no sign.
  silent?: true;
} & Partial<ChunkTimes>;

// The adapter, and the times of the chunks of its last call. They are absent when no call went out. A failed call has them too.
function timedModel(env: EvalEnv, observer: ModelObserver): { model: Model; times: () => Partial<ChunkTimes> } {
  let last: Partial<ChunkTimes> = {};
  const model = workersAiModel(env, Date.now, (report, times) => {
    last = times ?? {};
    observer(report, times);
  });
  return { model, times: () => last };
}

const errorOf = (caught: unknown): Pick<E1CallResult, "error" | "silent"> => ({ error: caught instanceof ModelError ? caught.kind : "failed", ...(caught instanceof ModelError && caught.silent ? { silent: true } : {}) });

// parts.json is a small set beside the E1 set (--cases parts). It does not go in the score of E1.
const cases = [...casesJson, ...partsJson] as E1Case[];
const e5Cases = e5CasesJson as E5Case[];
const e5Context = e5ContextJson.worker as RulesRequestContext;
const e6Cases = e6CasesJson as E6Case[];
const lookups = lookupsJson as DataLookup[];
const insurers: InsurerList = { status: "loaded", list: insurersJson as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurersJson as SchemeInsurer[] };

function loadSet(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = loadSet();

const e3Cases = e3CasesJson as E3Cases;
const e3CaseIds: ReadonlySet<string> = new Set(e3Cases.cases.map((c) => c.id));
const e3ClefIds: ReadonlySet<string> = new Set(clefItems(e3Cases).map((item) => item.id));
const E3_UNIT = /^(.+)~unit-[1-9]\d*$/;
const E3_EXTRACT = /^(.+)~extract$/;
const FACT_ID = /^fact-[1-9]\d*$/;

// The facts of an E3 unit body: a list of { id, label, value, quote }, each id once and in the form that code gives.
// The list holds at least one fact, as in the act route, because the schema of the call needs a fact id (unitSchema).
function readE3Facts(value: unknown): Pick<Fact, "id" | "label" | "value" | "quote">[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const ids = new Set<string>();
  const facts: Pick<Fact, "id" | "label" | "value" | "quote">[] = [];
  for (const item of value) {
    if (!isObject(item) || Object.keys(item).length !== 4) return null;
    const { id, label, value: text, quote } = item;
    if (typeof id !== "string" || !FACT_ID.test(id) || ids.has(id) || typeof label !== "string" || typeof text !== "string" || typeof quote !== "string") return null;
    ids.add(id);
    facts.push({ id, label, value: text, quote });
  }
  return facts;
}
const CLEF_MODELS: Readonly<Record<string, ClefModel>> = { clef: CLEF, "clef-flash": CLEF_FLASH };

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type EvalCase = { id: string; request: string; previous?: unknown; answered?: string; saved?: true };

// The sets of SETS have no Clef-flash method. Only /e3 takes it. previous is the record of the previous proposal of an
// E1 follow-up case.
type CallRequest = { c: EvalCase; method: E1Method | "clef"; strict: boolean | null; previous?: PreviousProposal };

// What one set gives the call: its cases, its output name and schema, its messages, its prompt hash, and the Clef
// decision of a case when the set has the method "clef".
type EvalSet = {
  name: string;
  cases: readonly EvalCase[];
  outputName: string;
  schema: Record<string, unknown>;
  messages: (c: EvalCase, previous?: PreviousProposal) => ChatMessage[];
  promptHash: () => Promise<string>;
  // True when a follow-up case of the set takes the record of the previous proposal. Only E1 has follow-up cases.
  takesPrevious?: boolean;
  decision?: (c: EvalCase) => DecisionRequest;
};

// The E6 case of an id. readBody finds each case in the list of its set, so the case is always there.
function e6Case(c: EvalCase): E6Case {
  const found = e6Cases.find((item) => item.id === c.id);
  if (found === undefined) throw new Error("The case is not an E6 case.");
  return found;
}

// The E1 set after the save of the previous changes of a follow-up case.
function savedSet({ previous }: EvalCase): QuestionSet {
  const { changes } = previous as NonNullable<E1Case["previous"]>;
  return changes.reduce<QuestionSet>((now, item) => {
    const parsed = parseOneChange(item);
    const applied = parsed.ok ? applyChange(now, parsed.change, lookupIds(lookups), insurers, accountInsurers) : undefined;
    if (!applied?.ok) throw new Error("A previous change of a case does not apply.");
    return applied.set;
  }, set);
}

const SETS: Readonly<Record<string, EvalSet>> = {
  "/e1": {
    name: "E1",
    cases,
    outputName: E1_OUTPUT_NAME,
    schema: CHANGES_SCHEMA,
    messages: (c, previous) => e1Messages(c.saved ? savedSet(c) : set, lookups, c.request, insurers, accountInsurers, previous, c.answered),
    promptHash: () => e1PromptHash(set, lookups, insurers, accountInsurers),
    takesPrevious: true,
  },
  "/e5": {
    name: "E5",
    cases: e5Cases,
    outputName: E5_OUTPUT_NAME,
    schema: VIEW_REQUEST_SCHEMA,
    messages: (c) => e5Messages(e5Context, c.request),
    promptHash: () => e5PromptHash(e5Context),
  },
  "/e6": {
    name: "E6",
    cases: e6Cases,
    outputName: E6_OUTPUT_NAME,
    schema: CASE_REQUEST_SCHEMA,
    messages: (c) => e6Messages(e6Case(c)),
    promptHash: () => e6PromptHash(),
    decision: (c) => e6StatusDecision(e6Case(c)),
  },
};

// Return the request, or a fixed text that says why the body is not valid.
function readBody(body: unknown, evalSet: EvalSet): CallRequest | string {
  if (!isObject(body)) return "The body must be an object with caseId, method, and strict.";
  const keys = evalSet.takesPrevious === true ? ["caseId", "method", "strict", "previous", "request", "answered", "saved"] : ["caseId", "method", "strict"];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The body can hold only ${keys.join(", ")}.`;
  const found = evalSet.cases.find((item) => item.id === body.caseId);
  // The words that the chat sent in place of the request of the case (eval/e1/chat.ts).
  const own = Object.hasOwn(body, "request");
  if (own && (typeof body.request !== "string" || body.request.trim() === "")) return "request must be text that is not empty.";
  const answers = Object.hasOwn(body, "answered");
  if (answers && (typeof body.answered !== "string" || body.answered.trim() === "")) return "answered must be text that is not empty.";
  // With the words of the chat, the question is the one that the chat sent, or none.
  const c = found && own ? { ...found, request: body.request as string, answered: answers ? (body.answered as string) : undefined, ...(body.saved === true ? { saved: true as const } : {}) } : found;
  if (Object.hasOwn(body, "saved") && (body.saved !== true || !own || found?.previous === undefined)) return "saved must be true, with the words of the chat for a follow-up case.";
  if (c === undefined) return `caseId is not an ${evalSet.name} case id.`;
  // A follow-up case needs the record of the previous proposal. Another case must not have one.
  let previous: PreviousProposal | undefined;
  if (c.previous !== undefined && !(own && !Object.hasOwn(body, "previous"))) {
    if (!Object.hasOwn(body, "previous")) return "A follow-up case needs previous.";
    const read = readPreviousProposal(body.previous);
    if (!read.ok) return read.message;
    previous = read.previous;
  } else if (Object.hasOwn(body, "previous")) {
    return "Only a follow-up case takes previous.";
  }
  if (body.method === "clef") {
    if (evalSet.decision === undefined) return `The clef method is not part of ${evalSet.name}.`;
    if (body.strict !== undefined) return "The clef method takes no strict.";
    return { c, method: "clef", strict: null, ...(previous === undefined ? {} : { previous }) };
  }
  const method = E1_METHODS.find((item) => item === body.method);
  if (method === undefined) return evalSet.decision === undefined ? "method must be tools, response_format, or json." : "method must be tools, response_format, json, or clef.";
  if (body.strict !== undefined && typeof body.strict !== "boolean") return "strict must be true or false.";
  if (method === "json" && body.strict !== undefined) return "The json method takes no strict.";
  return { c, method, strict: body.strict ?? null, ...(previous === undefined ? {} : { previous }) };
}

function outputOf(evalSet: EvalSet, method: E1Method, strict: boolean | null): ModelOutput {
  if (method === "json") return { method };
  return { method, name: evalSet.outputName, schema: evalSet.schema, ...(strict === null ? {} : { strict }) };
}

// The Clef call of one case. The value is the label of the answer id of Clef's choice.
async function callClef(env: EvalEnv, decision: DecisionRequest, base: Pick<E1CallResult, "caseId" | "method" | "strict" | "promptHash">): Promise<Response> {
  const started = Date.now();
  try {
    const reply = await workersAiDecider(env).decide(decision);
    const value = statusOfAnswerId(reply.choice);
    if (value === undefined) throw new ModelError("bad-reply");
    const result: E1CallResult = { ...base, model: reply.model, durationMs: reply.durationMs, promptTokens: reply.inputTokens, value, confidence: reply.confidence };
    return json(result, 200);
  } catch (caught) {
    const kind = caught instanceof ModelError ? caught.kind : "failed";
    const result: E1CallResult = { ...base, model: decision.model, durationMs: Math.max(0, Date.now() - started), error: kind };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

// The E3 call of one body. A GLM method maps one unit. A Clef method decides one item.
async function callE3(env: EvalEnv, body: unknown, observer: ModelObserver): Promise<Response> {
  const refuse = (message: string) => json({ error: "bad_request", message }, 400);
  if (!isObject(body) || typeof body.caseId !== "string") return refuse("The body must be an object with caseId and method.");
  const caseId = body.caseId;
  const base = { caseId, promptHash: await e3PromptHash(), effort: null };
  const clefModel = typeof body.method === "string" && Object.hasOwn(CLEF_MODELS, body.method) ? CLEF_MODELS[body.method] : undefined;
  if (clefModel !== undefined) {
    if (!e3ClefIds.has(caseId)) return refuse("caseId is not an E3 Clef item id.");
    const input = readChooseOptionInput(body, ["caseId", "method"]);
    if (typeof input === "string") return refuse(input);
    const method = body.method as EvalMethod;
    const started = Date.now();
    try {
      const reply = await workersAiDecider(env).decide(e3ClefDecision(input, clefModel));
      const option = optionOf(input.options, reply.choice);
      if (option === undefined) throw new ModelError("bad-reply");
      const score = reply.probabilities[reply.choice] ?? 0;
      const result: E1CallResult = { ...base, method, strict: null, model: reply.model, durationMs: reply.durationMs, promptTokens: reply.inputTokens, value: { option, score }, confidence: reply.confidence };
      return json(result, 200);
    } catch (caught) {
      const kind = caught instanceof ModelError ? caught.kind : "failed";
      const result: E1CallResult = { ...base, method, strict: null, model: clefModel, durationMs: Math.max(0, Date.now() - started), error: kind };
      return json(result, kind === "rate-limited" ? 429 : 502);
    }
  }
  const extract = E3_EXTRACT.exec(caseId)?.[1];
  const unitCase = E3_UNIT.exec(caseId)?.[1];
  const allowed = extract !== undefined ? ["caseId", "method", "strict", "submission", "effort"] : ["caseId", "method", "strict", "submission", "context", "facts", "effort"];
  if (Object.keys(body).some((key) => !allowed.includes(key))) return refuse(`The body can hold only ${allowed.join(", ")}.`);
  if (!e3CaseIds.has(extract ?? unitCase ?? "")) return refuse("caseId is not an E3 extract id or unit id.");
  const method = E1_METHODS.find((item) => item === body.method);
  if (method === undefined) return refuse("method must be tools, response_format, json, clef, or clef-flash.");
  if (body.strict !== undefined && typeof body.strict !== "boolean") return refuse("strict must be true or false.");
  if (method === "json" && body.strict !== undefined) return refuse("The json method takes no strict.");
  if (typeof body.submission !== "string" || body.submission.trim() === "") return refuse("submission must be text that is not empty.");
  if (body.effort !== undefined && !isReasoningEffort(body.effort)) return refuse(`effort must be ${REASONING_EFFORTS.join(", ")}.`);
  const effort = body.effort as ReasoningEffort | undefined;
  const strict = (body.strict as boolean | undefined) ?? null;
  const glmBase = { ...base, effort: effort ?? null };
  let messages: ChatMessage[];
  let output: ModelOutput;
  if (extract !== undefined) {
    messages = e3ExtractMessages(body.submission);
    output = method === "json" ? { method } : { method, name: E3_EXTRACT_OUTPUT_NAME, schema: EXTRACTION_SCHEMA, ...(strict === null ? {} : { strict }) };
  } else {
    const read = readMappingContext(body.context);
    if (!read.ok) return refuse(read.message);
    const facts = readE3Facts(body.facts);
    if (facts === null) return refuse("facts must be a list of at least one { id, label, value, quote }, each id once.");
    messages = e3Messages(read.context, facts, body.submission);
    // Task 9h: the schema of the act route, with the fact ids of the body in an enum.
    output = method === "json" ? { method } : { method, name: E3_OUTPUT_NAME, schema: unitSchema(facts.map((fact) => fact.id)), ...(strict === null ? {} : { strict }) };
  }
  const started = Date.now();
  const { model: adapter, times } = timedModel(env, observer);
  try {
    const reply = await adapter.run({ task: "e3", messages, output, ...(effort === undefined ? {} : { effort }) });
    const result: E1CallResult = {
      ...glmBase,
      method,
      strict,
      model: reply.model,
      durationMs: reply.durationMs,
      ...(reply.promptTokens === undefined ? {} : { promptTokens: reply.promptTokens }),
      ...(reply.completionTokens === undefined ? {} : { completionTokens: reply.completionTokens }),
      value: reply.value,
      ...times(),
    };
    return json(result, 200);
  } catch (caught) {
    const { error: kind } = errorOf(caught);
    const model = typeof env.AI_MODEL === "string" && env.AI_MODEL !== "" ? env.AI_MODEL : null;
    const result: E1CallResult = { ...glmBase, method, strict, model, durationMs: Math.max(0, Date.now() - started), ...errorOf(caught), ...times() };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

// The id of one page of a vision run: a name of letters, digits, dots, hyphens, and underscores, then "~page-<n>".
const PAGE_CASE = /^[A-Za-z0-9._-]{1,80}~page-[1-9]\d*$/;

// The hash of the fixed part of the read-page prompt: the system message and the schema.
async function readPagePromptHash(): Promise<string> {
  const [system] = readPageRequest("data:image/png;base64,", []).messages;
  const bytes = new TextEncoder().encode(`${typeof system?.content === "string" ? system.content : ""}\n${JSON.stringify(READ_PAGE_SCHEMA)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The read-page call of one page, with the request of the act route.
async function callReadPage(env: EvalEnv, body: unknown, observer: ModelObserver): Promise<Response> {
  const refuse = (message: string) => json({ error: "bad_request", message }, 400);
  if (!isObject(body) || typeof body.caseId !== "string" || !PAGE_CASE.test(body.caseId)) return refuse('caseId must be "<name>~page-<n>".');
  const input = readPageInput(body, ["caseId"]);
  if (typeof input === "string") return refuse(input);
  const base = { caseId: body.caseId, method: "json_schema" as const, strict: null, promptHash: await readPagePromptHash() };
  // The guard of the act route: a request with no room for the output gets 413.
  const request = readPageRequest(input.image, input.options);
  if (request.maxTokens <= 0) return json({ error: "too_large_for_model", message: "The option words of the page are too large for one model call." }, 413);
  const started = Date.now();
  const { model: adapter, times } = timedModel(env, observer);
  try {
    const reply = await adapter.run(request);
    const result: E1CallResult = {
      ...base,
      model: reply.model,
      durationMs: reply.durationMs,
      ...(reply.promptTokens === undefined ? {} : { promptTokens: reply.promptTokens }),
      ...(reply.completionTokens === undefined ? {} : { completionTokens: reply.completionTokens }),
      value: reply.value,
      ...times(),
    };
    return json(result, 200);
  } catch (caught) {
    const { error: kind } = errorOf(caught);
    const result: E1CallResult = { ...base, model: VISION_MODEL, durationMs: Math.max(0, Date.now() - started), ...errorOf(caught), ...times() };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

// effort is the one of the run for the kind of call (E4Efforts).
const E4_KEYS = ["caseId", "method", "strict", "effort"];
const requestAtEffort = (request: ModelRequest, effort: unknown): ModelRequest | string => {
  if (effort === undefined) return request;
  return isReasoningEffort(effort) ? { ...request, effort } : `effort must be ${REASONING_EFFORTS.join(", ")}.`;
};
const E4_SECTION = /^page-[1-9]\d*~section-[1-9]\d*(~again)?$/;
const E4_FIX = /^fix-[1-9]\d*~round-[1-9]\d*~section-[1-9]\d*$/;

// The request of one E4 call, or the text of a 400.
function readE4Request(body: Record<string, unknown>): ModelRequest | string {
  if (body.caseId === "plan") {
    const input = readBuildPlanInput(body, E4_KEYS);
    return typeof input === "string" ? input : requestAtEffort(buildPlanRequest(input), body.effort);
  }
  if (isSectionsId(body.caseId)) {
    const input = readBuildSectionsInput(body, E4_KEYS);
    return typeof input === "string" ? input : requestAtEffort(buildSectionsRequest(input), body.effort);
  }
  if (listedSection(body.caseId) !== null) {
    const input = readBuildChecklistInput(body, E4_KEYS);
    return typeof input === "string" ? input : requestAtEffort(buildChecklistRequest(input), body.effort);
  }
  if (isSuggestId(body.caseId)) {
    const input = readBuildSuggestInput(body, E4_KEYS);
    return typeof input === "string" ? input : requestAtEffort(buildSuggestRequest(input), body.effort);
  }
  if (typeof body.caseId === "string" && E4_FIX.test(body.caseId)) {
    const input = readBuildCorrectInput(body, E4_KEYS);
    return typeof input === "string" ? input : requestAtEffort(buildCorrectRequest(input), body.effort);
  }
  if (typeof body.caseId !== "string" || !E4_SECTION.test(body.caseId)) return 'caseId must be "sections", "sections~<n>", "plan", "list~section-<m>", "suggest~<section>~<section>", "page-<n>~section-<m>", or "fix-<n>~round-<r>~section-<m>".';
  const input = readBuildPageInput(body, E4_KEYS);
  return typeof input === "string" ? input : requestAtEffort(buildPageRequest(input), body.effort);
}

// The plan call, a section call, the call that lists the questions in a text, a correction call, or the suggestion call of E4, with the request of the act route.
async function callE4(env: EvalEnv, body: unknown, observer: ModelObserver): Promise<Response> {
  const refuse = (message: string) => json({ error: "bad_request", message }, 400);
  if (!isObject(body)) return refuse("The body must be an object with caseId, method, and strict.");
  if (body.method !== "response_format" || body.strict !== true) return refuse("method must be response_format, and strict must be true.");
  const request = readE4Request(body);
  if (typeof request === "string") return refuse(request);
  const base = { caseId: body.caseId as string, method: "response_format" as const, strict: true, promptHash: await (isSectionsId(body.caseId) ? e4SectionsPromptHash() : listedSection(body.caseId) !== null ? e4ListWorkerHash() : isSuggestId(body.caseId) ? e4SuggestWorkerHash() : e4BuildWorkerHash()), ...(request.effort === undefined ? {} : { effort: request.effort }) };
  const started = Date.now();
  const { model: adapter, times } = timedModel(env, observer);
  try {
    const reply = await adapter.run(request);
    const result: E1CallResult = {
      ...base,
      model: reply.model,
      durationMs: reply.durationMs,
      ...(reply.promptTokens === undefined ? {} : { promptTokens: reply.promptTokens }),
      ...(reply.completionTokens === undefined ? {} : { completionTokens: reply.completionTokens }),
      value: reply.value,
      ...times(),
    };
    return json(result, 200);
  } catch (caught) {
    const { error: kind } = errorOf(caught);
    const model = typeof env.AI_MODEL === "string" && env.AI_MODEL !== "" ? env.AI_MODEL : null;
    const result: E1CallResult = { ...base, model, durationMs: Math.max(0, Date.now() - started), ...errorOf(caught), ...times() };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

async function callModel(env: EvalEnv, evalSet: EvalSet, { c, method, strict, previous }: CallRequest, observer: ModelObserver, effort: ReasoningEffort | undefined): Promise<Response> {
  const base = { caseId: c.id, method, strict, promptHash: await evalSet.promptHash(), effort: effort ?? null };
  if (method === "clef") {
    if (effort !== undefined) return json({ error: "bad_request", message: "The clef method takes no effort." }, 400);
    if (evalSet.decision === undefined) return json({ error: "bad_request", message: `The clef method is not part of ${evalSet.name}.` }, 400);
    return callClef(env, evalSet.decision(c), base);
  }
  const started = Date.now();
  const { model: adapter, times } = timedModel(env, observer);
  try {
    const task = evalSet.name.toLowerCase();
    const reply = await adapter.run({ task, messages: evalSet.messages(c, previous), output: outputOf(evalSet, method, strict) });
    const result: E1CallResult = {
      ...base,
      model: reply.model,
      durationMs: reply.durationMs,
      ...(reply.promptTokens === undefined ? {} : { promptTokens: reply.promptTokens }),
      ...(reply.completionTokens === undefined ? {} : { completionTokens: reply.completionTokens }),
      value: reply.value,
      ...times(),
    };
    return json(result, 200);
  } catch (caught) {
    const { error: kind } = errorOf(caught);
    const model = typeof env.AI_MODEL === "string" && env.AI_MODEL !== "" ? env.AI_MODEL : null;
    const result: E1CallResult = { ...base, model, durationMs: Math.max(0, Date.now() - started), ...errorOf(caught), ...times() };
    return json(result, kind === "rate-limited" ? 429 : 502);
  }
}

const routes = {
  async fetch(request: Request, plainEnv: EvalEnv, observer: ModelObserver): Promise<Response> {
    const url = new URL(request.url);
    const effort = url.searchParams.get("effort") ?? undefined;
    if (effort !== undefined && !isReasoningEffort(effort)) return json({ error: "bad_request", message: `effort must be ${REASONING_EFFORTS.join(", ")}.` }, 400);
    const takesEffort = EFFORT_PATHS.includes(url.pathname);
    if (effort !== undefined && !takesEffort && url.pathname !== "/chat") return json({ error: "bad_request", message: "This path takes no effort in the address." }, 400);
    const env = takesEffort ? withEffort(plainEnv, effort) : plainEnv;
    if (url.pathname === "/read-page") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let pageBody: unknown;
      try {
        pageBody = JSON.parse(await request.text());
      } catch {
        return json({ error: "bad_request", message: "The body must be JSON." }, 400);
      }
      return callReadPage(env, pageBody, observer);
    }
    // E7: the chat route of the product, with no access check. The request must have the origin of this local Worker.
    if (url.pathname === "/chat") {
      // The effort of an E7 run in place of the effort of the mode (slice 13 Task 19).
      const model = workersAiModel(env);
      const reply = await chat(request, { ...env, DEPLOYMENT_ENV: "dev" }, "local", effort === undefined ? model : { ...model, chat: (call, listener) => model.chat({ ...call, effort }, listener) });
      return "stream" in reply ? new Response(reply.stream, { headers: { "content-type": "text/event-stream" } }) : json(reply.body, reply.status);
    }
    if (url.pathname === "/rules" && request.method === "GET") return json({ promptHash: await e4RulesPromptHash() }, 200);
    if (url.pathname === "/opposites" && request.method === "GET") return json({ promptHash: await e4OppositesPromptHash() }, 200);
    if (url.pathname === "/ratings" && request.method === "GET") return json({ promptHash: await e4RatingsPromptHash() }, 200);
    const actTask = Object.hasOwn(ACT_PATHS, url.pathname) ? ACT_PATHS[url.pathname] : undefined;
    if (actTask !== undefined) {
      const raw = await request.text();
      let body: unknown = null;
      try {
        body = JSON.parse(raw);
      } catch {
        // The check below refuses it.
      }
      if ((body as { task?: unknown } | null)?.task !== actTask) return json({ error: "bad_request", message: `The task must be ${actTask}.` }, 400);
      // A new request with the same text: Workers locks the body of a request after a clone.
      const whole = new Request(request.url, { method: request.method, headers: request.headers, ...(request.method === "POST" ? { body: raw } : {}) });
      const reply = await act(whole, { ...env, DEPLOYMENT_ENV: "dev" }, "local", workersAiModel(env, Date.now, observer), workersAiDecider(env));
      return json(reply.body, reply.status);
    }
    if (url.pathname === "/chat-probe") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let probeBody: unknown;
      try {
        probeBody = JSON.parse(await request.text());
      } catch {
        return json({ error: "bad_request", message: "The body must be JSON." }, 400);
      }
      return chatProbeResponse(env, probeBody);
    }
    if (url.pathname === "/e3") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let e3Body: unknown;
      try {
        e3Body = JSON.parse(await request.text());
      } catch {
        return json({ error: "bad_request", message: "The body must be JSON." }, 400);
      }
      return callE3(env, e3Body, observer);
    }
    if (url.pathname === "/transcribe-probe") {
      return request.method === "POST" ? transcribeProbeResponse(env, request) : json({ error: "method_not_allowed" }, 405);
    }
    if (url.pathname === "/e4") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let e4Body: unknown;
      try {
        e4Body = JSON.parse(await request.text());
      } catch {
        return json({ error: "bad_request", message: "The body must be JSON." }, 400);
      }
      return callE4(env, e4Body, observer);
    }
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
    return callModel(env, evalSet, read, observer, effort);
  },
};

// The tokens of the model call of a request, as the adapter gives them to the usage events of the product.
type Usage = Pick<ModelCallReport, "model" | "promptTokens" | "cachedPromptTokens" | "completionTokens" | "reasoningTokens"> & { atLimit?: boolean };

// The binding with a second reader on each stream. It says when the platform stopped a reply at the output limit, because the
// adapter gives that reply as a bad reply. The adapter gets the same bytes.
function watched(env: EvalEnv, onReader: (reader: ChatStreamReader) => void, onPhase: (phase: ModelPhase) => void): EvalEnv {
  const ai = env.AI;
  if (ai === undefined) return env;
  const run: typeof ai.run = async (model, inputs) => {
    const reply = await ai.run(model, inputs);
    if (!(reply instanceof ReadableStream)) return reply;
    const reader = new ChatStreamReader();
    onReader(reader);
    return (reply as ReadableStream<unknown>).pipeThrough(
      new TransformStream<unknown, unknown>({
        transform(chunk, controller) {
          const step = reader.push(chunk);
          if (step.ok && step.text !== "") onPhase("writing");
          else if (reader.thinking) onPhase("thinking");
          controller.enqueue(chunk);
        },
      }),
    );
  };
  return { ...env, AI: { run } };
}

// A runner that accepts the streamed form gets a reply that starts at once, because the fetch of Node stops after 300 s with no
// headers. The envelope has the status and the body of the call (src/domain/act-stream.ts). Here only, it also has the usage of
// the model call, beside the body. A request makes at most one model call. The Clef calls have their tokens in the body.
function held(reply: Promise<Response>, usage: () => Usage | undefined, follow: (tell: (phase: ModelPhase) => void) => void): Response {
  const result = reply.then(async (response) => ({ status: response.status, body: (await response.json()) as unknown }));
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  // heldStream gives one whole line in each chunk.
  const withUsage = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const line = JSON.parse(decoder.decode(chunk)) as { type: string };
      controller.enqueue(line.type === "result" ? encoder.encode(`${JSON.stringify({ ...line, usage: usage() })}\n`) : chunk);
    },
  });
  return new Response(heldStream(result, undefined, follow).pipeThrough(withUsage), { headers: { "Content-Type": ACT_STREAM_TYPE } });
}

export default {
  async fetch(request: Request, env: EvalEnv): Promise<Response> {
    const streamed = wantsActStream(request.headers.get("Accept"));
    let usage: Usage | undefined;
    let reader: ChatStreamReader | undefined;
    // The working lines tell what the model does, so a runner can tell a slow model from one that stopped.
    let tell: (phase: ModelPhase) => void = () => undefined;
    const reply = routes.fetch(request, streamed ? watched(env, (own) => (reader = own), (phase) => tell(phase)) : env, ({ model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens }) => {
      usage = { model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens };
    });
    return streamed ? held(reply, () => usage && { ...usage, atLimit: reader?.atLimit }, (given) => (tell = given)) : reply;
  },
};
