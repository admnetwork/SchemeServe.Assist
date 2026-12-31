import { CLEF, CLEF_FLASH } from "../../src/worker/decision";
import { EXTRACT_FACTS_OUTPUT_NAME } from "../../src/worker/prompts/extract-facts";
import { MAP_SUBMISSION_OUTPUT_NAME } from "../../src/worker/prompts/map-submission";

// The key and the parts of one env.AI call (slice 5 Task 28, spec "Recording and replay"). The record binding and the
// replay binding compute them in the e2e Worker, and the recorder computes them again in Node. So this module uses only
// Web Crypto and TextEncoder, which workerd and Node both give.
//
// The binding does not see the act route. So the key reads the call kind from the request itself, never from the system
// prompt text, because a stale report must still name the kind after a change of the system prompt:
// - a Clef model id gives choose-option;
// - a user message with an image gives read-page;
// - the name of the response_format schema gives extract-facts or map-submission;
// - the model name toMarkdown gives convert-file: the conversion of a Word submission (slice 5 Task 31);
// - any other request gives other.
//
// The hash covers the whole call: the model, the inputs (messages, schema, effort, and any other field), and the options.
// The parts split the same call, so that a stale report can name what changed. Each field of the call is in one part.

export type ModelCall = { model: string; inputs: Record<string, unknown>; options?: Record<string, unknown> };

export type CallKind = "convert-file" | "extract-facts" | "map-submission" | "choose-option" | "read-page" | "other";

// id is "<kind>|<unit>|<hash>", with an empty unit when the request names none.
export type CallKey = { kind: CallKind; unit?: string; hash: string; id: string };

// system: the fixed prompt. transcript: the submission text, the Clef evidence, or the page image. context: the curated
// context, the facts, the options, or the option words. settings: the model, the schema, the effort, and each other field.
// messages: the messages of a request whose form the key cannot split. Each part maps to the SHA-256 hash of its value.
export type PartName = "system" | "transcript" | "context" | "settings" | "messages";
export type PartHashes = Partial<Record<PartName, string>>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// JSON with the keys of each object in sorted order, so two equal values always give the same text. An undefined field
// is left out, as JSON.stringify leaves it out.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sorted(value));
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isObject(value)) return value;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) if (value[key] !== undefined) result[key] = sorted(value[key]);
  return result;
}

export function sha256Hex(text: string): Promise<string> {
  return sha256HexOf(new TextEncoder().encode(text));
}

async function sha256HexOf(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

type Message = { role?: unknown; content?: unknown };

function messagesOf(call: ModelCall): Message[] | undefined {
  const messages = call.inputs.messages;
  return Array.isArray(messages) && messages.every(isObject) ? (messages as Message[]) : undefined;
}

function hasImage(messages: Message[]): boolean {
  return messages.some((message) => Array.isArray(message.content) && message.content.some((part) => isObject(part) && part.type === "image_url"));
}

function schemaName(call: ModelCall): unknown {
  const format = call.inputs.response_format;
  return isObject(format) && isObject(format.json_schema) ? format.json_schema.name : undefined;
}

// The conversion of a file, env.AI.toMarkdown(). It has no model id, so its method name stands in the model field. The
// inputs hold the name, the type, the size, and the SHA-256 hash of the file, never its bytes.
export const CONVERT_CALL = "toMarkdown";

export async function conversionCall(document: { name: string; blob: Blob }, options?: Record<string, unknown>): Promise<ModelCall> {
  const bytes = await document.blob.arrayBuffer();
  const inputs = { name: document.name, type: document.blob.type, bytes: bytes.byteLength, sha256: await sha256HexOf(bytes) };
  return { model: CONVERT_CALL, inputs, ...(options === undefined ? {} : { options }) };
}

export function callKind(call: ModelCall): CallKind {
  if (call.model === CONVERT_CALL) return "convert-file";
  if (call.model === CLEF || call.model === CLEF_FLASH) return "choose-option";
  const messages = messagesOf(call);
  if (messages === undefined) return "other";
  if (hasImage(messages)) return "read-page";
  const name = schemaName(call);
  if (name === EXTRACT_FACTS_OUTPUT_NAME) return "extract-facts";
  if (name === MAP_SUBMISSION_OUTPUT_NAME) return "map-submission";
  return "other";
}

// The values of each part. A form that the key does not know gives the messages part, so no field is lost.
type Parts = Partial<Record<PartName, unknown>>;

const EXTRACT_PREFIX = "The submission:\n";
const FACTS_PREFIX = "The facts:\n";
const SUBMISSION_MARK = "\n\nThe submission:\n";
const CONTEXT_MARK = "\n\nThe context:\n";

function withoutKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
}

// The settings of a chat call: the model, each input except the messages, the options, and each field of a message
// other than role and content. So a change to such a field, such as a name, changes a part too.
function chatSettings(call: ModelCall): unknown {
  const messageFields = messagesOf(call)?.map((message) => withoutKey(withoutKey(message as Record<string, unknown>, "role"), "content"));
  return { model: call.model, inputs: withoutKey(call.inputs, "messages"), options: call.options, messageFields };
}

function systemAndUser(messages: Message[]): { system: string; user: unknown } | undefined {
  const [system, user] = messages;
  if (messages.length !== 2 || system?.role !== "system" || typeof system.content !== "string" || user?.role !== "user") return undefined;
  return { system: system.content, user: user.content };
}

function unsplit(call: ModelCall): Parts {
  return { messages: call.inputs.messages, settings: chatSettings(call) };
}

// extract-facts: the user message is "The submission:\n" and the submission (src/worker/prompts/extract-facts.ts).
function extractFactsParts(call: ModelCall, messages: Message[]): Parts {
  const split = systemAndUser(messages);
  if (split === undefined || typeof split.user !== "string" || !split.user.startsWith(EXTRACT_PREFIX)) return unsplit(call);
  return { system: split.system, transcript: split.user.slice(EXTRACT_PREFIX.length), settings: chatSettings(call) };
}

// map-submission: the user message is the facts, the submission, and the context (src/worker/prompts/map-submission.ts).
// The facts and the context are JSON on one line, so the first submission mark and the last context mark split it.
function mapSubmissionSplit(user: unknown): { facts: string; submission: string; context: string } | undefined {
  if (typeof user !== "string" || !user.startsWith(FACTS_PREFIX)) return undefined;
  const submissionAt = user.indexOf(SUBMISSION_MARK);
  const contextAt = user.lastIndexOf(CONTEXT_MARK);
  if (submissionAt < 0 || contextAt < submissionAt + SUBMISSION_MARK.length) return undefined;
  return {
    facts: user.slice(FACTS_PREFIX.length, submissionAt),
    submission: user.slice(submissionAt + SUBMISSION_MARK.length, contextAt),
    context: user.slice(contextAt + CONTEXT_MARK.length),
  };
}

function mapSubmissionParts(call: ModelCall, messages: Message[]): Parts {
  const split = systemAndUser(messages);
  const user = split === undefined ? undefined : mapSubmissionSplit(split.user);
  if (split === undefined || user === undefined) return unsplit(call);
  return { system: split.system, transcript: user.submission, context: { facts: user.facts, context: user.context }, settings: chatSettings(call) };
}

// The page ids of the context of a map-submission call, in context order, joined with commas.
function mapSubmissionUnit(call: ModelCall): string | undefined {
  const messages = messagesOf(call);
  const split = messages === undefined ? undefined : systemAndUser(messages);
  const user = split === undefined ? undefined : mapSubmissionSplit(split.user);
  if (user === undefined) return undefined;
  let context: unknown;
  try {
    context = JSON.parse(user.context);
  } catch {
    return undefined;
  }
  if (!isObject(context) || !Array.isArray(context.pages)) return undefined;
  const ids = context.pages.map((page) => (isObject(page) ? page.pageId : undefined));
  return ids.length > 0 && ids.every((id) => typeof id === "string" || typeof id === "number") ? ids.join(",") : undefined;
}

// read-page: the user message is a text part with the option words and an image part (src/worker/prompts/read-page.ts).
function readPageParts(call: ModelCall, messages: Message[]): Parts {
  const split = systemAndUser(messages);
  if (split === undefined || !Array.isArray(split.user) || !split.user.every(isObject)) return unsplit(call);
  const items = split.user as Record<string, unknown>[];
  const images = items.filter((part) => part.type === "image_url");
  const texts = items.filter((part) => part.type !== "image_url");
  return { system: split.system, transcript: images, context: texts, settings: chatSettings(call) };
}

// choose-option: Clef gets { model, state, questions } (src/worker/decision.ts). The instructions are the fixed prompt.
// The evidence is submission text. The question, the value, and the criteria (the options) are the curated context.
function clefParts(call: ModelCall): Parts {
  const { state, questions } = call.inputs;
  if (!isObject(questions) || !Object.values(questions).every(isObject)) return { messages: call.inputs, settings: { model: call.model, options: call.options } };
  const entries = Object.entries(questions as Record<string, Record<string, unknown>>);
  const instructions = Object.fromEntries(entries.map(([id, question]) => [id, question.instructions]));
  const criteria = Object.fromEntries(entries.map(([id, question]) => [id, question.criteria]));
  const rest = Object.fromEntries(entries.map(([id, question]) => [id, withoutKey(withoutKey(question, "instructions"), "criteria")]));
  const evidence = isObject(state) ? state.evidence : state;
  const stateContext = isObject(state) ? withoutKey(state, "evidence") : undefined;
  const inputs = withoutKey(withoutKey(call.inputs, "state"), "questions");
  return {
    system: instructions,
    transcript: evidence,
    context: { state: stateContext, criteria },
    settings: { model: call.model, inputs, questions: rest, options: call.options },
  };
}

function partsOf(call: ModelCall): Parts {
  const kind = callKind(call);
  if (kind === "choose-option") return clefParts(call);
  if (kind === "convert-file") {
    const { bytes, sha256, ...rest } = call.inputs;
    return { transcript: { bytes, sha256 }, settings: { model: call.model, inputs: rest, options: call.options } };
  }
  const messages = messagesOf(call);
  if (messages === undefined) return { settings: { model: call.model, inputs: call.inputs, options: call.options } };
  if (kind === "extract-facts") return extractFactsParts(call, messages);
  if (kind === "map-submission") return mapSubmissionParts(call, messages);
  if (kind === "read-page") return readPageParts(call, messages);
  return unsplit(call);
}

export async function partHashes(call: ModelCall): Promise<PartHashes> {
  const hashes: PartHashes = {};
  for (const [name, value] of Object.entries(partsOf(call)) as [PartName, unknown][]) hashes[name] = await sha256Hex(canonicalJson(value ?? null));
  return hashes;
}

// The hash of the whole call: the model, the inputs, and the options.
export function requestHash(call: ModelCall): Promise<string> {
  return sha256Hex(canonicalJson({ model: call.model, inputs: call.inputs, options: call.options }));
}

export async function callKey(call: ModelCall): Promise<CallKey> {
  const kind = callKind(call);
  const unit = kind === "map-submission" ? mapSubmissionUnit(call) : undefined;
  const hash = await requestHash(call);
  return { kind, ...(unit === undefined ? {} : { unit }), hash, id: `${kind}|${unit ?? ""}|${hash}` };
}

// The words of a stale report for each part.
const LABELS: Readonly<Record<PartName, string>> = {
  system: "the system prompt",
  transcript: "the transcript",
  context: "the curated context",
  settings: "the settings (model, schema, effort, and other fields)",
  messages: "the messages, in a form that the key cannot split",
};

const KIND_LABELS: Readonly<Partial<Record<CallKind, Partial<Record<PartName, string>>>>> = {
  "convert-file": { transcript: "the submission file", settings: "the settings of the conversion" },
  "map-submission": { context: "the curated context (the facts and the pages)" },
  "choose-option": { system: "the system prompt (the Clef instructions)", transcript: "the transcript (the evidence)", context: "the curated context (the question, the value, and the options)" },
  "read-page": { transcript: "the page image", context: "the curated context (the option words)" },
};

export function partLabel(kind: CallKind, part: PartName): string {
  return KIND_LABELS[kind]?.[part] ?? LABELS[part];
}
