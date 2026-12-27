// The one model adapter. All model calls go through a Model, a Decider, or a Transcriber.
// workersAiModel makes the generative calls, and workersAiDecider makes the Clef decision calls (decision.ts).
// workersAiTranscriber sends a recording to Whisper. All three call Workers AI through env.AI. A second provider can implement Model later.
//
// Every model call of a chat model streams (Nic, 2026-12-24). A call with no stream got no byte until its end, and Workers AI stopped
// it after about 235 s. The same request with a stream ended normally after 321 s (docs/model-results.md, "Streaming removes the time
// limit"). A second provider must stream behind the same interface. Clef and Whisper are not chat models, and they do not stream.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"):
// - Send no max_tokens and no max_completion_tokens. The model defaults apply.
//   The exception is a model whose default output limit is below its window. The vision model of the read-page task,
//   @cf/meta/llama-4-scout-17b-16e-instruct, has a default max_tokens of 256 and a window of 131,000 tokens. The
//   request then sets maxTokens to the room that is left in the window, so that only the platform limit applies
//   (slice 5 Task 18c). Source, read on 2026-11-28:
//   https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/ (max_tokens, default 256).
// - Send no reasoning_effort unless the request sets an effort. With no effort, the model default max applies.
//   The eval Worker's /e3 route sets an effort (T9c, Nic, 2026-11-27). The act route sets high on the extract-facts,
//   map-submission, and find-personal tasks only (Nic, 2026-12-26).
//   GLM 5.3 accepts max, high, and low, with the default max. It maps the aliases none, minimal, medium, and xhigh
//   to max, so the adapter does not accept them. Source, read on 2026-11-27:
//   https://developers.cloudflare.com/workers-ai/models/glm-5.3/ (reasoning_effort), and the
//   Base_Ai_Cf_Zai_Org_Glm_5_3 type in @cloudflare/workers-types.
// - Read each reply strictly. A reply with no text is a bad-reply error, never a default.
// - A part of a reply is never a reply. For run, a stream with no finish reason gives unavailable, and a stream that ends with
//   length gives bad-reply, also when its text is good JSON.
// - A ModelError message is a fixed sentence. It never holds platform text or model text.
//
// Output methods (rule 3). Sources, read on 2026-11-25:
// - https://developers.cloudflare.com/workers-ai/models/glm-5.3/ (the input and output schema of GLM 5.3)
// - https://developers.cloudflare.com/workers-ai/features/function-calling/traditional/
// - https://developers.cloudflare.com/workers-ai/features/json-mode/
// - The Base_Ai_Cf_Zai_Org_Glm_5_3 types in @cloudflare/workers-types 5.20261110.1 agree with the model page.
// The GLM 5.3 schema is OpenAI-compatible:
// - Input: tools[] of { type: "function", function: { name, description?, parameters?, strict? } },
//   tool_choice "none" | "auto" | "required" | { type: "function", function: { name } },
//   response_format { type: "json_schema", json_schema: { name, description?, schema?, strict? } }.
// - Output: choices[0].message.content (string or null), choices[0].message.tool_calls[] of
//   { id, type: "function", function: { name, arguments } } with arguments as a JSON string,
//   and usage { prompt_tokens, completion_tokens, total_tokens }.
// The main source is the sync-output.json schema of the model page. In it,
// choices[].message.tool_calls[].function.arguments is a JSON string, and the value of
// response_format is choices[].message.content. The reader expects these shapes first.
// Two other pages give other shapes. The reader accepts them only as a fallback:
// - The traditional function calling page shows tool_calls at the top level with arguments as an object.
// - The JSON Mode page shows { response: <object> }. It does not list GLM 5.3.
// The JSON Mode page also gives response_format.json_schema as the bare schema. The adapter sends
// { name, schema, strict? } instead, because the GLM 5.3 input schema gives json_schema that form.
// The JSON Mode page says that the platform error "JSON Mode couldn't be met" can occur. It maps to bad-reply.
// strict is sent only when the caller sets it. The GLM 5.3 input schema (sync-input.json of the model page) gives
// tools[].function.strict the default false. It gives no default for response_format.json_schema.strict.

import type { ModelPhase } from "../domain/act-stream";
import type { ToolDefinition } from "../domain/chat/registry";
import type { ToolCall } from "../domain/chat/tool";
import { wordsInOverlap } from "../domain/voice/spoken-text";
import { ChatStreamReader, type ChatStreamEnd } from "./chat-stream";
import { repeatWatch } from "./repeat-watch";
import { decisionInputs, readDecisionReply, type DecisionReply, type DecisionRequest } from "./decision";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

// A part of a user message of a vision call: text, or an image as a data URI. The input schema of Llama 4 Scout in
// @cloudflare/workers-types 5.20261110.1 gives content as a list of { type, text?, image_url?: { url } }, with the url
// "image uri with data (e.g. data:image/jpeg;base64,/9j/...). HTTP URL will not be accepted".
export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export type ImageMessage = { role: "user"; content: ContentPart[] };

export type JsonSchema = Record<string, unknown>;

// How the model gives a structured value:
// - tools: one function tool with tool_choice "required". The value is the arguments of its one call.
// - response_format: a json_schema response format. The value is the reply content.
// - json: no platform feature. The prompt asks for JSON, and code parses the reply text strictly.
// - json_schema: a json_schema response format with the bare schema, the form of the JSON Mode page
//   (https://developers.cloudflare.com/workers-ai/features/json-mode/, read on 2026-11-28). The Llama 4 Scout input
//   schema gives json_schema no form ("unknown"), so the read-page task uses the form of that page. The value is the
//   reply content, read as for response_format.
// Each method gives a JSON object. Any other JSON value is a bad-reply error.
export type ModelOutput =
  | { method: "tools"; name: string; schema: JsonSchema; strict?: boolean }
  | { method: "response_format"; name: string; schema: JsonSchema; strict?: boolean }
  | { method: "json_schema"; schema: JsonSchema }
  | { method: "json" };

// The reasoning efforts that GLM 5.3 accepts. max is the model default.
export const REASONING_EFFORTS = ["max", "high", "low"] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return REASONING_EFFORTS.some((effort) => effort === value);
}

// effort is high for the extract-facts, map-submission, and find-personal act tasks, and absent for every other act task. The chat and the
// evaluations can set it. With no effort, the adapter sends no reasoning_effort, and the model default max applies.
// model names a model in place of env.AI_MODEL. Only the read-page task sets it, for the vision model.
// maxTokens is the room left in the window of a model whose default output limit is below its window. Only the
// read-page task sets it. It is never a cap below what the model supports.
export type ModelRequest = {
  task: string;
  messages: (ChatMessage | ImageMessage)[];
  output?: ModelOutput;
  effort?: ReasoningEffort;
  model?: string;
  maxTokens?: number;
};

// text is the reply text. For the tools method, it is the tool call arguments as JSON text.
// value is the parsed structured value. It is present only when the request has an output.
// promptTokens and completionTokens are present only when the platform gives them.
export type ModelReply = {
  text: string;
  value?: unknown;
  model: string;
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
};

// One message of a chat (slice 13). calls are the tool calls of an earlier reply. A tool message holds the result of the
// call with the id callId. The adapter changes each one to the form of the platform.
export type ConversationMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; calls?: readonly ToolCall[] }
  | { role: "tool"; callId: string; content: string };

export type ChatRequest = {
  task: string;
  messages: readonly ConversationMessage[];
  tools: readonly ToolDefinition[];
  effort?: ReasoningEffort;
};

// What the caller gives to follow a chat call.
// - onOpen: the platform accepted the call, and its stream starts. A failure before this point can still set a status.
// - onThinking: a chunk came with reasoning of the model and with no text. It can come many times.
// - onText: the next text of the reply. The adapter waits for its promise before it reads more.
// - signal: an abort stops the read.
// The adapter never gives the reasoning text.
export type ChatListener = {
  onOpen?(): void;
  onThinking?(): void;
  onText(text: string): void | Promise<void>;
  signal?: AbortSignal;
};

// How a chat stream ended.
// - complete: the whole reply came. calls has each tool call, with arguments that are a JSON object. The registry
//   still checks the name and the arguments of each call.
// - cut: the reply is not complete. The stream ended with no finish reason, or with the reason length. A part of the
//   text or a tool call can be missing.
// - stopped: the caller aborted.
export type ChatEnd = ChatStreamEnd | { end: "stopped" };

// text is the text so far. Each token count is present only when the platform gave it.
export type ChatReply = ChatEnd & { text: string; model: string; durationMs: number; promptTokens?: number; completionTokens?: number };

// The report of one platform call (slice 14, The usage event). The adapter gives one report for each call of
// env.AI.run: on a reply, on a platform error, and on a bad reply. A request that code refuses before the call gives
// no report. A report holds only names, counts, and durations. It never holds prompt text, reply text, or platform text.
// - task: the task of a ModelRequest. A Clef call has no task here, because a DecisionRequest names none.
// - effort: the effort that the request set. It is absent when the request set none.
// - outcome: "ok", or the kind of the ModelError that the call gives. A chat stream can also be "cut" or "stopped"
//   (ChatEnd), and a transcription can be "stopped". A stream with an incomplete end has only the sum of the tokens of the parts that came.
// - promptBytes: the UTF-8 bytes of the JSON of the messages. For a Clef call, of the state and the questions.
// - Each token count is present only when the platform gives it as a whole number.
// - audioMs: the length of a recording that Whisper read. The platform bills this length and gives zero tokens, so the
//   report of a transcription has no token count.
// - platformStatus and platformCode: the numbers of a platform error, as the ModelError keeps them.
export type ModelCallReport = {
  model: string;
  task?: string;
  effort?: ReasoningEffort;
  outcome: "ok" | ModelErrorKind | "cut" | "stopped";
  durationMs: number;
  promptBytes: number;
  promptTokens?: number;
  cachedPromptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  audioMs?: number;
  platformStatus?: number;
  platformCode?: number;
};

// The times of the chunks of one run call, in milliseconds, for the evaluations. They are not in ModelCallReport, because the usage
// event has a fixed list of fields.
// - firstChunkMs: from the start of the call to the first chunk of the model, or null when none came.
// - longestGapMs: the longest wait after the first chunk: between two chunks, or from the last chunk to the end of the call.
export type ChunkTimes = { firstChunkMs: number | null; longestGapMs: number | null };

// The adapter calls the observer once for each platform call. The adapter reports and never delivers. Only a run call gives times.
export type ModelObserver = (report: ModelCallReport, times?: ChunkTimes) => void;

export interface Model {
  // One call that gives its whole reply. It gives a ModelError for a failure, and ModelStopped when signal aborts. A model that gives no
  // sign for MODEL_SILENCE_LIMIT_MS is a failure with silent. The adapter makes no second call.
  // onPhase gets the kind of each part that comes, and never its text.
  run(request: ModelRequest, signal?: AbortSignal, onPhase?: (phase: ModelPhase) => void): Promise<ModelReply>;
  // One streamed chat call. It gives a ModelError for a platform failure and for a reply that Assist cannot read, also
  // after onText had some text. A reply that repeats itself gives the kind "repeated". An error of a listener function stops the call and comes back unchanged.
  chat(request: ChatRequest, listener: ChatListener): Promise<ChatReply>;
}

// A decision call that reads a probability for each answer of a fixed list. See decision.ts.
export interface Decider {
  decide(request: DecisionRequest): Promise<DecisionReply>;
}

// Whisper, with the source and the measures in docs/model-results.md (the probe of slice 13 Task 24).
export const WHISPER = "@cf/openai/whisper-large-v3-turbo";

// audio is a complete recording in base64. prompt gives words for the spelling.
export type TranscribeRequest = { audio: string; language: string; prompt: string };

// text is empty when the recording has no speech. audioMs is the length of the recording, and speechMs is the length that
// the voice filter kept. Each one is present only when the platform gives it. unsure: see isUnsure. overlapWords: see wordsInOverlap. stopped means that the caller aborted.
export type TranscribeReply = { end: "complete"; text: string; audioMs?: number; speechMs?: number; unsure: boolean; overlapWords: number | null; model: string; durationMs: number } | { end: "stopped" };

export interface Transcriber {
  transcribe(request: TranscribeRequest, signal?: AbortSignal): Promise<TranscribeReply>;
}

export type ModelErrorKind = "rate-limited" | "unavailable" | "no-binding" | "bad-reply" | "bad-request" | "too-large" | "repeated" | "failed";

const ERROR_TEXT: Readonly<Record<ModelErrorKind, string>> = {
  "rate-limited": "The model has too many requests now. Try again in a minute.",
  unavailable: "The model is not available now. Try again later.",
  "no-binding": "The model is not available here. Local dev needs a Cloudflare token in the keychain.",
  "bad-reply": "The model sent a reply that Assist cannot read.",
  "bad-request": "Assist built a model request that the model does not accept.",
  "too-large": "The context is too large for the model.",
  repeated: "The model repeated itself, so Assist stopped the call.",
  failed: "The model call failed.",
};

// The numbers of a platform error that the adapter keeps (Task 9o, Nic, 2026-11-29). status is the HTTP status. code is
// the Workers AI error code, such as 3040 or 5007. Each is a number only. The adapter never keeps the platform text.
// timedOut is true when a call reached a time limit of the platform. Only chat and transcribe set it.
// silent is true when the adapter stopped a run call, because the model gave no sign for MODEL_SILENCE_LIMIT_MS.
export type PlatformDetail = { status?: number; code?: number; timedOut?: true; silent?: true };

// The longest wait of a run call for the next chunk of the model, and for the first one. It is not a limit of the total time: a call that
// sends chunks never stops, and a chunk of reasoning counts (Nic: no cap on total time, output, or reasoning).
//
// The value has a large margin. In the 36 calls of three builds (par7 to par9, 2026-12-25), the first chunk took at most 0.7 s, and the
// longest gap was 0.31 s. The eval runner records both times of each call (ChunkTimes). Change the value only here.
export const MODEL_SILENCE_LIMIT_MS = 120_000;

const SILENT_TEXT = `The model gave no sign for ${MODEL_SILENCE_LIMIT_MS / 60_000} minutes, so Assist stopped the call.`;

export class ModelError extends Error {
  readonly kind: ModelErrorKind;
  readonly status?: number;
  readonly code?: number;
  // declare, so that an error with no time limit has no such key.
  declare readonly timedOut?: true;
  declare readonly silent?: true;

  constructor(kind: ModelErrorKind, detail: PlatformDetail = {}) {
    super(detail.silent ? SILENT_TEXT : ERROR_TEXT[kind]);
    this.name = "ModelError";
    this.kind = kind;
    if (detail.status !== undefined) this.status = detail.status;
    if (detail.code !== undefined) this.code = detail.code;
    if (detail.timedOut) this.timedOut = true;
    if (detail.silent) this.silent = true;
  }
}

// The caller of run aborted the call. It is not a failure of the model, so it has no kind.
export class ModelStopped extends Error {
  constructor() {
    super("The caller stopped the model call.");
    this.name = "ModelStopped";
  }
}

// The methods of the Workers AI binding that the Worker uses. The adapter uses run. The convert route
// (routes/convert.ts) uses toMarkdown, which is a file conversion and not a model call. toMarkdown is optional, so that
// a test double of run alone still fits. Its shape is the one-file overload of Ai.toMarkdown in
// @cloudflare/workers-types 5.20261110.1.
export type MarkdownDocument = { name: string; blob: Blob };

export type AiBinding = {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
  toMarkdown?(document: MarkdownDocument, options?: { conversionOptions?: Record<string, unknown> }): Promise<unknown>;
};

export type ModelEnv = { AI?: AiBinding; AI_MODEL?: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The message of the first choice in the OpenAI-compatible shape, or undefined.
function firstMessage(reply: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!Array.isArray(reply.choices)) return undefined;
  const first: unknown = reply.choices[0];
  const message = isObject(first) ? first.message : undefined;
  return isObject(message) ? message : undefined;
}

// Workers AI chat models return { response } or the OpenAI-compatible { choices: [{ message: { content } }] }.
// Return the text, or null for any other shape or for empty text.
function replyText(reply: unknown): string | null {
  if (!isObject(reply)) return null;
  let text: unknown = reply.response;
  if (text == null) text = firstMessage(reply)?.content;
  return typeof text === "string" && text.trim() !== "" ? text : null;
}

// Parse JSON text strictly. No code fence and no other text is removed.
// Return undefined when the text is not JSON.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type Structured = { text: string; value: unknown };

// A reply with choices[0].finish_reason other than "stop" or "tool_calls" is cut or filtered.
// A missing finish_reason is allowed, because the fallback shapes have none.
function finishedNormally(reply: unknown): boolean {
  if (!isObject(reply) || !Array.isArray(reply.choices)) return true;
  const first: unknown = reply.choices[0];
  if (!isObject(first) || first.finish_reason === undefined) return true;
  return first.finish_reason === "stop" || first.finish_reason === "tool_calls";
}

// The tools method. The reply must hold exactly one call, to the named function tool,
// with arguments that are a JSON object. The arguments can be a JSON string or an object.
function readToolCall(reply: unknown, name: string): Structured | null {
  if (!isObject(reply)) return null;
  const calls: unknown = firstMessage(reply)?.tool_calls ?? reply.tool_calls;
  if (!Array.isArray(calls) || calls.length !== 1) return null;
  const call: unknown = calls[0];
  if (!isObject(call)) return null;
  // The OpenAI-compatible call is { type: "function", function: { name, arguments } }.
  // The traditional call is { name, arguments }.
  let target: unknown = call;
  if (call.type !== undefined || call.function !== undefined) {
    if (call.type !== "function") return null;
    target = call.function;
  }
  if (!isObject(target) || target.name !== name) return null;
  const args = target.arguments;
  if (typeof args === "string") {
    const value = parseJson(args);
    return isObject(value) ? { text: args, value } : null;
  }
  return isObject(args) ? { text: JSON.stringify(args), value: args } : null;
}

// The response_format method. The value is response as an object, or a strict parse of the reply text
// that gives a JSON object.
function readResponseFormat(reply: unknown): Structured | null {
  if (isObject(reply) && isObject(reply.response)) {
    return { text: JSON.stringify(reply.response), value: reply.response };
  }
  return readJsonText(reply);
}

// The json method. The value is a strict parse of the reply text, and it must be a JSON object.
function readJsonText(reply: unknown): Structured | null {
  const text = replyText(reply);
  if (text === null) return null;
  const value = parseJson(text);
  return isObject(value) ? { text, value } : null;
}

function strictField(strict: boolean | undefined): { strict?: boolean } {
  return strict === undefined ? {} : { strict };
}

// The inputs for env.AI. With no output, the inputs are only the messages.
function requestInputs(messages: (ChatMessage | ImageMessage)[], output: ModelOutput | undefined): Record<string, unknown> {
  switch (output?.method) {
    case "tools":
      // parallel_tool_calls defaults to true. false asks for one call, which is what the reader requires.
      return {
        messages,
        tools: [{ type: "function", function: { name: output.name, parameters: output.schema, ...strictField(output.strict) } }],
        tool_choice: "required",
        parallel_tool_calls: false,
      };
    case "response_format":
      return {
        messages,
        response_format: { type: "json_schema", json_schema: { name: output.name, schema: output.schema, ...strictField(output.strict) } },
      };
    case "json_schema":
      return { messages, response_format: { type: "json_schema", json_schema: output.schema } };
    default:
      return { messages };
  }
}

function readReply(reply: unknown, output: ModelOutput | undefined): { text: string; value?: unknown } | null {
  if (!finishedNormally(reply)) return null;
  switch (output?.method) {
    case "tools":
      return readToolCall(reply, output.name);
    case "response_format":
    case "json_schema":
      return readResponseFormat(reply);
    case "json":
      return readJsonText(reply);
    default: {
      const text = replyText(reply);
      return text === null ? null : { text };
    }
  }
}

// The token counts of a reply for a report. GLM 5.3 gives usage { prompt_tokens, completion_tokens,
// prompt_tokens_details?: { cached_tokens }, completion_tokens_details?: { reasoning_tokens } } (CompletionUsage in
// @cloudflare/workers-types 5.20261110.1). Clef gives usage { input_tokens, output_tokens } (decision.ts).
type ReportTokens = Pick<ModelCallReport, "promptTokens" | "cachedPromptTokens" | "completionTokens" | "reasoningTokens">;

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function reportTokens(prompt: unknown, cached: unknown, completion: unknown, reasoning: unknown): ReportTokens {
  return {
    ...(isCount(prompt) ? { promptTokens: prompt } : {}),
    ...(isCount(cached) ? { cachedPromptTokens: cached } : {}),
    ...(isCount(completion) ? { completionTokens: completion } : {}),
    ...(isCount(reasoning) ? { reasoningTokens: reasoning } : {}),
  };
}

function chatTokens(reply: unknown): ReportTokens {
  const usage = isObject(reply) ? reply.usage : undefined;
  if (!isObject(usage)) return {};
  const promptDetails = isObject(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  const completionDetails = isObject(usage.completion_tokens_details) ? usage.completion_tokens_details : {};
  return reportTokens(usage.prompt_tokens, promptDetails.cached_tokens, usage.completion_tokens, completionDetails.reasoning_tokens);
}

// The token usage of the reply of a generative call: the prompt and completion counts of chatTokens.
function readUsage(reply: unknown): { promptTokens?: number; completionTokens?: number } {
  const { promptTokens, completionTokens } = chatTokens(reply);
  return { ...(promptTokens === undefined ? {} : { promptTokens }), ...(completionTokens === undefined ? {} : { completionTokens }) };
}

function clefTokens(reply: unknown): ReportTokens {
  const usage = isObject(reply) ? reply.usage : undefined;
  if (!isObject(usage)) return {};
  return reportTokens(usage.input_tokens, undefined, usage.output_tokens, undefined);
}

// The UTF-8 bytes of the JSON text of a value, or 0 when the value has no JSON form. A measure never fails a call.
function utf8Bytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return 0;
  }
}

// Call the observer. An observer that throws, or that gives a promise that fails, changes no model result.
function notify(observer: ModelObserver | undefined, report: ModelCallReport, times?: ChunkTimes): void {
  if (observer === undefined) return;
  try {
    const result: unknown = observer(report, times);
    if (result instanceof Promise) result.catch(() => undefined);
  } catch {
    // The report is lost. The model result stays the same.
  }
}

// The duration of a platform call in whole milliseconds, from the start time on the same clock.
function elapsed(clock: () => number, started: number): number {
  return Math.max(0, Math.round(clock() - started));
}

function errorReport(base: Omit<ModelCallReport, "outcome" | "durationMs">, durationMs: number, error: ModelError): ModelCallReport {
  return {
    ...base,
    outcome: error.kind,
    durationMs,
    ...(error.status !== undefined ? { platformStatus: error.status } : {}),
    ...(error.code !== undefined ? { platformCode: error.code } : {}),
  };
}

// Map a thrown platform error to a kind. Read only the status and the error text. Keep neither.
// Workers AI error 3040 is "Capacity temporarily exceeded", which the platform answers with 429.
function errorKind(error: unknown): ModelErrorKind {
  if (!isObject(error) && !(error instanceof Error)) return "failed";
  const record = error as Record<string, unknown>;
  const status = typeof record.status === "number" ? record.status : undefined;
  const name = typeof record.name === "string" ? record.name : "";
  const message = typeof record.message === "string" ? record.message : "";
  if (/JSON Mode couldn'?t be met/i.test(message)) return "bad-reply";
  if (status === 429 || /\b(?:429|3040)\b|too many requests|rate limit|capacity/i.test(message)) return "rate-limited";
  if (status === 502 || status === 503 || status === 504) return "unavailable";
  if (name === "TimeoutError" || name === "AbortError" || /\b(?:502|503|504)\b|timed? ?out|unavailable/i.test(message)) return "unavailable";
  return "failed";
}

// A Workers AI error code has 4 digits. The message gives it at the start, after at most one error name, as in
// "AiError: 5007: ..." or "3040: ...". Digits at another place in the message can be model or request text, so the
// adapter does not read them. "Error: Invalid: 2024: ..." gives no code.
const LEADING_CODE = /^\s*(?:[A-Za-z]\w*:\s*)?([1-9]\d{3})\s*:/;

function codeOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1000 && value <= 9999) return value;
  if (typeof value === "string" && /^[1-9]\d{3}$/.test(value)) return Number(value);
  return undefined;
}

// The HTTP status and the Workers AI code of a thrown platform error, as numbers only. Keep no text.
function platformDetail(error: unknown): PlatformDetail {
  if (!isObject(error) && !(error instanceof Error)) return {};
  const record = error as Record<string, unknown>;
  const detail: PlatformDetail = {};
  if (typeof record.status === "number" && Number.isInteger(record.status) && record.status >= 100 && record.status <= 599) detail.status = record.status;
  const message = typeof record.message === "string" ? record.message : "";
  const code = codeOf(record.code) ?? codeOf(LEADING_CODE.exec(message)?.[1]);
  if (code !== undefined) detail.code = code;
  return detail;
}

export function platformError(error: unknown): ModelError {
  return new ModelError(errorKind(error), platformDetail(error));
}

// The code field of an error can hold a Workers AI code or an HTTP status. This is the kind of each one for a chat call.
// The Workers AI codes are 3036 (account limited, 429), 3040 (out of capacity, 429), and 3007 (timeout, 408).
// Source, read on 2026-12-24: https://developers.cloudflare.com/workers-ai/platform/errors/
const CHAT_CODE_KINDS: Readonly<Record<number, ModelErrorKind>> = {
  3036: "rate-limited",
  3040: "rate-limited",
  429: "rate-limited",
  3007: "unavailable",
  408: "unavailable",
  502: "unavailable",
  503: "unavailable",
  504: "unavailable",
};

const TIME_LIMIT_CODES: readonly (number | undefined)[] = [3007, 408, 504];

// Map a failure of a chat call: a thrown error, or the error value of a stream part. It reads the code field too, and it
// marks a time limit. platformError stays as it is for decide.
function chatError(thrown: unknown): ModelError {
  const error = isObject(thrown) || thrown instanceof Error ? (thrown as Record<string, unknown>) : { message: thrown };
  const base = platformError(error);
  const { code } = base;
  const inCode = Number(error.code);
  const status = base.status ?? (Number.isInteger(inCode) && inCode >= 100 && inCode <= 599 ? inCode : undefined);
  const kind = base.kind === "failed" ? (CHAT_CODE_KINDS[code ?? 0] ?? CHAT_CODE_KINDS[status ?? 0] ?? "failed") : base.kind;
  const says = error.name === "TimeoutError" || (typeof error.message === "string" && /\b504\b|timed? ?out/i.test(error.message));
  const timedOut = kind === "unavailable" && (says || TIME_LIMIT_CODES.includes(code) || TIME_LIMIT_CODES.includes(status));
  return new ModelError(kind, { status, code, ...(timedOut ? { timedOut } : {}) });
}

// The OpenAI-compatible form of a chat message. An assistant message with calls and no text has the content null, as in
// the probe of slice 13 Task 5.
function platformMessage(message: ConversationMessage): Record<string, unknown> {
  if (message.role === "tool") return { role: "tool", tool_call_id: message.callId, content: message.content };
  const { role, content } = message;
  if (message.role !== "assistant" || message.calls === undefined || message.calls.length === 0) return { role, content };
  return {
    role,
    content: content === "" ? null : content,
    tool_calls: message.calls.map(({ id, name, arguments: args }) => ({ id, type: "function", function: { name, arguments: args } })),
  };
}

const STOPPED = Symbol("stopped");

function rethrowAsChatError(error: unknown): never {
  throw chatError(error);
}

// Close a stream that nobody reads more. A failure to close changes nothing.
function discard(stream: { cancel(): Promise<void> }): void {
  stream.cancel().catch(() => undefined);
}

type Stop = Promise<typeof STOPPED>;

// One piece of the stream: reasoning of the model, or text of the reply. For the second watch of a chat, writing is a piece of a tool call.
export type ModelPiece = { kind: "thinking" | "writing"; text: string };
// Looks for a model that repeats itself. A call gets its own watch, and the watch gets each piece in order. true stops the call as a failure of
// the kind "repeated". The rule must look at repetition only. It must not limit the length, the time, or the reasoning (Nic).
// The watch keeps the text in memory for the time of the call only, and it must log nothing.
export type RepeatWatch = (piece: ModelPiece) => boolean;

const SILENT = Symbol("silent");

// Watches the chunks of one run call. silent resolves when no chunk of the model came for the limit. end stops the timer and gives the
// times. It has its own clock, so the clock of the caller measures only the duration of the call.
type ChunkWatch = { silent: Promise<typeof SILENT>; sign(): void; end(): ChunkTimes };

function watchChunks(): ChunkWatch {
  let expire!: (value: typeof SILENT) => void;
  const silent = new Promise<typeof SILENT>((resolve) => (expire = resolve));
  const wait = () => setTimeout(() => expire(SILENT), MODEL_SILENCE_LIMIT_MS);
  let timer = wait();
  const startedAt = Date.now();
  let lastAt: number | undefined;
  const times: ChunkTimes = { firstChunkMs: null, longestGapMs: null };
  const gap = (now: number) => {
    if (lastAt !== undefined) times.longestGapMs = Math.max(times.longestGapMs ?? 0, now - lastAt);
  };
  return {
    silent,
    sign() {
      clearTimeout(timer);
      timer = wait();
      const now = Date.now();
      times.firstChunkMs ??= now - startedAt;
      gap(now);
      lastAt = now;
    },
    end() {
      clearTimeout(timer);
      gap(Date.now());
      return times;
    },
  };
}

function stopOf(signal: AbortSignal | undefined): Stop {
  return new Promise((resolve) => signal?.addEventListener("abort", () => resolve(STOPPED), { once: true }));
}

// Wait until the platform accepts the call. An abort or a silence stops the wait, and a stream that comes later is cancelled.
async function accepted(call: Promise<unknown>, stopped: Stop, watch?: ChunkWatch): Promise<unknown> {
  const reply = await Promise.race([stopped, call.catch(rethrowAsChatError), ...(watch === undefined ? [] : [watch.silent])]);
  if (reply === STOPPED || reply === SILENT) call.then((late) => late instanceof ReadableStream && discard(late), () => undefined);
  if (reply === SILENT) throw new ModelError("unavailable", { silent: true });
  return reply;
}

// Read a stream to its end. An abort stops each wait: for the next chunk, and for onText. STOPPED is first in each race, so that
// a fast stream cannot hide an abort. With a watch, a silence of the model stops the wait for the next chunk. repeats reads the reasoning and
// the text, and callRepeats reads the tool calls. Only a chat gives callRepeats.
async function receive(stream: unknown, reader: ChatStreamReader, stopped: Stop, { onOpen, onThinking, onText }: Partial<ChatListener> = {}, watch?: ChunkWatch, repeats?: RepeatWatch, callRepeats?: RepeatWatch): Promise<ChatEnd> {
  if (stream === STOPPED) return { end: "stopped" };
  if (!(stream instanceof ReadableStream)) throw new ModelError("bad-reply");

  const source: ReadableStreamDefaultReader<unknown> = stream.getReader();
  try {
    onOpen?.();
    while (!reader.done) {
      const chunk = await Promise.race([stopped, source.read().catch(rethrowAsChatError), ...(watch === undefined ? [] : [watch.silent])]);
      if (chunk === STOPPED) return { end: "stopped" };
      if (chunk === SILENT) throw new ModelError("unavailable", { silent: true });
      if (chunk.done) break;
      const step = reader.push(chunk.value);
      if (reader.fromModel) watch?.sign();
      if (!step.ok) throw step.error === undefined ? new ModelError("bad-reply") : chatError(step.error);
      if (reader.thought !== "" && repeats?.({ kind: "thinking", text: reader.thought })) throw new ModelError("repeated");
      if (step.text !== "" && repeats?.({ kind: "writing", text: step.text })) throw new ModelError("repeated");
      if (reader.asked !== "" && callRepeats?.({ kind: "writing", text: reader.asked })) throw new ModelError("repeated");
      if (step.text === "" && reader.thinking) onThinking?.();
      if (step.text !== "" && (await Promise.race([stopped, onText?.(step.text)])) === STOPPED) return { end: "stopped" };
    }
  } finally {
    discard(source);
  }
  const end = reader.end();
  if (end === null) throw new ModelError("bad-reply");
  return end;
}

// The whole reply of a run call, for readReply: the text and the tool calls of its stream, or a reply that came with no stream.
// The second case is not expected. The docs of JSON Mode say that it has no stream, but both chat models give one.
async function collect(call: Promise<unknown>, reader: ChatStreamReader, watch: ChunkWatch, signal: AbortSignal | undefined, repeats: RepeatWatch, onPhase?: (phase: ModelPhase) => void): Promise<unknown> {
  const stopped = stopOf(signal);
  const given = await accepted(call, stopped, watch);
  if (given !== STOPPED && !(given instanceof ReadableStream)) return given;
  const last = await receive(given, reader, stopped, { onThinking: () => onPhase?.("thinking"), onText: () => onPhase?.("writing") }, watch, repeats);
  if (last.end === "stopped") throw new ModelStopped();
  if (last.end === "cut") throw new ModelError(reader.atLimit ? "bad-reply" : "unavailable");
  const calls = last.calls.map(({ name, arguments: args }) => ({ type: "function", function: { name, arguments: args } }));
  return { choices: [{ message: { content: reader.text, tool_calls: calls } }], usage: reader.usage() };
}

// observer is optional. With no observer, the adapter works exactly as it does with one. The observer never changes
// the inputs of env.AI.run. makeRepeatWatch gives the watch of each call (repeat-watch.ts). A chat has it too: the person can
// press Stop, but the page never shows the reasoning or the arguments that still come. A chat has a second watch for its tool calls.
export function workersAiModel(env: ModelEnv, clock: () => number = Date.now, observer?: ModelObserver, makeRepeatWatch: () => RepeatWatch = repeatWatch): Model {
  return {
    async run({ task, messages, output, effort, model: named, maxTokens }: ModelRequest, signal?: AbortSignal, onPhase?: (phase: ModelPhase) => void): Promise<ModelReply> {
      const ai = env.AI;
      if (ai === undefined) throw new ModelError("no-binding");
      const model = named ?? env.AI_MODEL;
      if (typeof model !== "string" || model === "") throw new ModelError("failed");

      if (signal?.aborted) throw new ModelStopped();

      // No output cap for each output method. reasoning_effort only when the request sets an effort.
      const inputs = requestInputs(messages, output);
      if (maxTokens !== undefined) inputs.max_tokens = maxTokens;
      const sent = { ...inputs, stream: true, stream_options: { include_usage: true }, ...(effort === undefined ? {} : { reasoning_effort: effort }) };
      // With no observer, no report exists, so the adapter does not measure the prompt.
      const base = { model, task, ...(effort === undefined ? {} : { effort }), promptBytes: observer === undefined ? 0 : utf8Bytes(messages) };

      const reader = new ChatStreamReader();
      const started = clock();
      const watch = watchChunks();
      let reply: unknown;
      try {
        reply = await collect((async () => ai.run(model, sent))(), reader, watch, signal, makeRepeatWatch(), onPhase);
      } catch (error) {
        const durationMs = elapsed(clock, started);
        const report = error instanceof ModelError ? errorReport(base, durationMs, error) : { ...base, outcome: "stopped" as const, durationMs };
        notify(observer, { ...report, ...chatTokens({ usage: reader.usage() }) }, watch.end());
        throw error;
      }
      const durationMs = elapsed(clock, started);
      const times = watch.end();

      const read = readReply(reply, output);
      const outcome = read === null ? "bad-reply" : "ok";
      notify(observer, { ...base, outcome, durationMs, ...chatTokens(reply) }, times);
      if (read === null) throw new ModelError("bad-reply");
      return { ...read, model, durationMs, ...readUsage(reply) };
    },

    async chat({ task, messages, tools, effort }: ChatRequest, listener: ChatListener): Promise<ChatReply> {
      const ai = env.AI;
      if (ai === undefined) throw new ModelError("no-binding");
      const model = env.AI_MODEL;
      if (typeof model !== "string" || model === "") throw new ModelError("failed");
      if (listener.signal?.aborted) return { end: "stopped", text: "", model, durationMs: 0 };

      const sent = messages.map(platformMessage);
      const inputs = {
        messages: sent,
        ...(tools.length === 0 ? {} : { tools, tool_choice: "auto" }),
        stream: true,
        stream_options: { include_usage: true },
        ...(effort === undefined ? {} : { reasoning_effort: effort }),
      };
      const base = { model, task, ...(effort === undefined ? {} : { effort }), promptBytes: observer === undefined ? 0 : utf8Bytes(sent) };

      const reader = new ChatStreamReader();
      const started = clock();
      let end: ChatEnd;
      try {
        const stopped = stopOf(listener.signal);
        end = await receive(await accepted((async () => ai.run(model, inputs))(), stopped), reader, stopped, listener, undefined, makeRepeatWatch(), makeRepeatWatch());
      } catch (error) {
        const durationMs = elapsed(clock, started);
        // An error that is not a ModelError comes from the listener, so the caller stopped the call.
        const report = error instanceof ModelError ? errorReport(base, durationMs, error) : { ...base, outcome: "stopped" as const, durationMs };
        notify(observer, { ...report, ...chatTokens({ usage: reader.usage() }) });
        throw error;
      }
      const durationMs = elapsed(clock, started);
      const reply = { usage: reader.usage() };
      notify(observer, { ...base, outcome: end.end === "complete" ? "ok" : end.end, durationMs, ...chatTokens(reply) });
      return { ...end, text: reader.text, model, durationMs, ...readUsage(reply) };
    },
  };
}

// The Clef decision call. Code checks and measures the inputs before the call (decision.ts).
// A 429, 502, or 504 gives rate-limited or unavailable, which the caller shows as a blocking issue.
// The adapter does not retry, and it never picks a default answer. The browser job runner of the map-submission calls
// retries a failed unit once (Task 9o). That retry is not in the adapter.
// Clef has no output cap and no reasoning setting, so the inputs are only model, state, and questions.
// observer is optional, as for workersAiModel.
export function workersAiDecider(env: ModelEnv, clock: () => number = Date.now, observer?: ModelObserver): Decider {
  return {
    async decide(request: DecisionRequest): Promise<DecisionReply> {
      const ai = env.AI;
      if (ai === undefined) throw new ModelError("no-binding");
      const built = decisionInputs(request);
      if ("refused" in built) throw new ModelError(built.refused);
      const base = {
        model: request.model,
        promptBytes: observer === undefined ? 0 : utf8Bytes({ state: built.inputs.state, questions: built.inputs.questions }),
      };

      const started = clock();
      let reply: unknown;
      try {
        reply = await ai.run(request.model, built.inputs);
      } catch (error) {
        const failure = platformError(error);
        notify(observer, errorReport(base, elapsed(clock, started), failure));
        throw failure;
      }
      const durationMs = elapsed(clock, started);

      const read = readDecisionReply(reply, Object.keys(request.answers));
      notify(observer, { ...base, outcome: read === null ? "bad-reply" : "ok", durationMs, ...clefTokens(reply) });
      if (read === null) throw new ModelError("bad-reply");
      return { ...read, model: request.model, durationMs };
    },
  };
}

// A length in seconds as whole milliseconds, or undefined when it is not a number of 0 or more.
function lengthMs(seconds: unknown): number | undefined {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : undefined;
}

// The marks of a doubtful segment, from the dictation probe (docs/model-results.md). With a mean log probability of -0.44 or
// more, a segment had its words right, or with some wrong words, in all recordings but the one with a second voice. Below
// -0.5, most segments had many wrong or invented words. A long segment with few words had lost the words of quiet speech: at
// most 0.75 words a second in 25 s or more. The limits leave room for a person who stops to think.
const DOUBTFUL_LOGPROB = -0.5;
const LONG_SEGMENT_S = 20;
const FEW_WORDS_A_SECOND = 0.8;

const hasWord = (text: string) => /[\p{L}\p{N}]/u.test(text);

function isUnsure(segments: unknown): boolean {
  if (!Array.isArray(segments)) return false;
  return segments.some((segment: unknown) => {
    if (!isObject(segment) || typeof segment.text !== "string") return false;
    const words = segment.text.split(/\s+/).filter(hasWord).length;
    if (words === 0) return false;
    const { avg_logprob: logprob, start, end } = segment;
    const seconds = typeof start === "number" && typeof end === "number" ? end - start : 0;
    return (typeof logprob === "number" && logprob < DOUBTFUL_LOGPROB) || (seconds > LONG_SEGMENT_S && words < seconds * FEW_WORDS_A_SECOND);
  });
}

// The transcription call. condition_on_previous_text is false, so a wrong text does not lead the model wrong in the next
// segments. vad_filter removes the parts with no speech before Whisper reads the audio. Without it, Whisper
// wrote the prompt or "Thank you." for silence, and its no_speech_prob was 0 (the probe of slice 13 Task 24).
// Source of the inputs, read on 2026-12-24:
// https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/schema-input.json
// observer is optional, as for workersAiModel.
export function workersAiTranscriber(env: ModelEnv, clock: () => number = Date.now, observer?: ModelObserver): Transcriber {
  return {
    async transcribe({ audio, language, prompt }: TranscribeRequest, signal?: AbortSignal): Promise<TranscribeReply> {
      const ai = env.AI;
      if (ai === undefined) throw new ModelError("no-binding");
      if (signal?.aborted) return { end: "stopped" };
      const base = { model: WHISPER, task: "transcribe", promptBytes: new TextEncoder().encode(prompt).length };
      const stopped = new Promise<typeof STOPPED>((resolve) => signal?.addEventListener("abort", () => resolve(STOPPED), { once: true }));

      const started = clock();
      let reply: unknown;
      try {
        reply = await Promise.race([stopped, (async () => ai.run(WHISPER, { audio, language, initial_prompt: prompt, vad_filter: true, condition_on_previous_text: false }))()]);
      } catch (error) {
        const failure = chatError(error);
        notify(observer, errorReport(base, elapsed(clock, started), failure));
        throw failure;
      }
      const durationMs = elapsed(clock, started);
      if (reply === STOPPED) {
        notify(observer, { ...base, outcome: "stopped", durationMs });
        return { end: "stopped" };
      }

      const info = isObject(reply) && isObject(reply.transcription_info) ? reply.transcription_info : {};
      // A recording of 0 s is not possible, so 0 means that the length is not known. The cost must not be zero then.
      const audioMs = lengthMs(info.duration) || undefined;
      const speechMs = lengthMs(info.duration_after_vad);
      // The model can write only marks, such as "...", for sound that it cannot read.
      const text = isObject(reply) && typeof reply.text === "string" ? (hasWord(reply.text) ? reply.text.trim() : "") : null;
      const length = audioMs === undefined ? {} : { audioMs };
      const segments = isObject(reply) ? reply.segments : undefined;
      notify(observer, { ...base, outcome: text === null ? "bad-reply" : "ok", durationMs, ...length });
      if (text === null) throw new ModelError("bad-reply");
      return { end: "complete", text, ...length, ...(speechMs === undefined ? {} : { speechMs }), unsure: isUnsure(segments), overlapWords: wordsInOverlap(segments), model: WHISPER, durationMs };
    },
  };
}
