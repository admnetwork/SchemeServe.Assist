import type { EnvironmentName } from "../environments";
import { isRatedModel, type RatedModel } from "./rates";

// The usage event, version 1 (docs/specs/doing/slice-14-usage-cost-logging.md, The usage event).
// One flat record of ids, counts, sizes, durations, and names from closed lists. USD is not in the event.

export const USAGE_EVENT_VERSION = 1;

// The largest JSON record of one event, in UTF-8 bytes (rule 4).
export const USAGE_EVENT_MAX_BYTES = 4096;

// The largest whole number of a count, a size, or a duration (rule 3). The smallest is 0.
export const USAGE_NUMBER_MAX = 1_000_000_000;

export const EVENT_KINDS = ["model-call", "conversion", "job-summary"] as const;
export const ENVIRONMENT_NAMES = ["dev", "labs", "beta", "live"] as const satisfies readonly EnvironmentName[];
export const WORKFLOWS = ["ingestion", "scheme-edit", "rules", "case", "build", "export", "import", "echo", "chat", "voice", "synthetic", "privacy", "specification"] as const;
export const BROWSER_INPUT_KINDS = ["text", "markdown", "pasted", "bundle", "quote-request", "pdf", "docx"] as const;

// The 21 tasks of the act route (src/worker/routes/act.ts). The echo task has no task key in its body.
export const ACT_TASKS = [
  "scheme-edit",
  "rules-request",
  "case-request",
  "case-status",
  "extract-facts",
  "map-submission",
  "choose-option",
  "match-options",
  "read-page",
  "build-plan",
  "build-page",
  "build-correct",
  "build-suggest",
  "build-rules",
  "build-ratings",
  "build-opposites",
  "build-sections",
  "build-checklist",
  "write-submission",
  "find-personal",
  "scheme-summary",
] as const;

// The task of a model call: one of the 21 act tasks, echo, chat, or transcribe. The adapter names the echo task "echo" (act.ts).
// chat is the one task of the chat route (src/worker/routes/chat.ts), and transcribe is the one task of the transcribe
// route (src/worker/routes/transcribe.ts).
export const MODEL_TASKS = [...ACT_TASKS, "echo", "chat", "transcribe"] as const;
export const MODEL_ROUTES = ["act", "chat", "transcribe"] as const;

export const EFFORTS = ["max", "high", "low"] as const;
// "ok", or a ModelErrorKind of src/worker/model.ts. The domain imports nothing from the Worker, so the list is here.
// The adapter never reports no-binding, bad-request, or too-large today. Each comes from a refusal before the platform
// call, and a refusal before the call gives no event. The kinds stay in the list, so that it matches ModelErrorKind.
// Only a chat stream gives cut (ChatEnd of src/worker/model.ts): a stream that ended early. Only a chat and a
// transcription give stopped, for an abort.
export const MODEL_CALL_OUTCOMES = ["ok", "rate-limited", "unavailable", "no-binding", "bad-reply", "bad-request", "too-large", "repeated", "failed", "cut", "stopped"] as const;
export const CONVERSION_OUTCOMES = ["ok", "not-convertible", "too-long", "failed"] as const;
export const JOB_OUTCOMES = ["confirmed", "not-confirmed", "failed", "abandoned"] as const;
export const FILE_KINDS = ["docx", "png", "jpeg"] as const;

export type EventKind = (typeof EVENT_KINDS)[number];
export type Workflow = (typeof WORKFLOWS)[number];
export type BrowserInputKind = (typeof BROWSER_INPUT_KINDS)[number];
export type ActTask = (typeof ACT_TASKS)[number];
export type ModelTask = (typeof MODEL_TASKS)[number];
export type Effort = (typeof EFFORTS)[number];
export type ModelCallOutcome = (typeof MODEL_CALL_OUTCOMES)[number];
export type ConversionOutcome = (typeof CONVERSION_OUTCOMES)[number];
export type JobOutcome = (typeof JOB_OUTCOMES)[number];
export type FileKind = (typeof FILE_KINDS)[number];

// The fields of every event.
type EventBase = {
  v: 1;
  eventId: string;
  startedAt: string;
  endedAt: string;
  environment: EnvironmentName;
  siteId: number;
  userId: number;
  host: string;
  jobId?: string;
  workflow: Workflow;
  browserInputKind?: BrowserInputKind;
  browserInputBytes?: number;
  browserInputPages?: number;
  browserInputChars?: number;
  browserInputFiles?: number;
};

// The fields of a model call and of a conversion.
type CallFields = {
  status: number;
  durationMs: number;
  wallMs: number;
  requestBytes: number;
  responseBytes: number;
  promptBytes: number;
  platformStatus?: number;
  platformCode?: number;
  promptTokens?: number;
  cachedPromptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  neurons?: number;
  rates: string;
  submissionChars?: number;
  fileBytes?: number;
  fileKind?: FileKind;
  unitPages?: number;
  facts?: number;
};

export type ModelCallEvent = EventBase &
  CallFields & {
    kind: "model-call";
    route: (typeof MODEL_ROUTES)[number];
    task: ModelTask;
    model: RatedModel;
    effort?: Effort;
    outcome: ModelCallOutcome;
    // The length of the recording of a transcription, as the model gave it.
    audioMs?: number;
  };

export type ConversionEvent = EventBase &
  CallFields & {
    kind: "conversion";
    route: "convert";
    task: "convert";
    model: "toMarkdown";
    effort?: Effort;
    outcome: ConversionOutcome;
    textChars?: number;
  };

export type JobSummaryEvent = EventBase & {
  kind: "job-summary";
  outcome: JobOutcome;
  browserMs: number;
  browserEvents: number;
};

// The body of POST /apps/assist/api/usage: the fields of a summary that the browser reports. The Worker adds the others.
export type JobSummaryBody = { jobId: string } & Pick<
  JobSummaryEvent,
  "workflow" | "outcome" | "browserMs" | "browserEvents" | "browserInputKind" | "browserInputBytes" | "browserInputPages" | "browserInputChars" | "browserInputFiles"
>;

export type UsageEvent = ModelCallEvent | ConversionEvent | JobSummaryEvent;

// The result of the check. field names the first field that failed, and never holds a value of the event.
export type UsageEventCheck = { ok: true; event: UsageEvent } | { ok: false; field: string };

// A test of one value. A field is in the schema when it has a test.
type Test = (value: unknown) => boolean;

// A GUID in the 8-4-4-4-12 form of crypto.randomUUID(), in either case.
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An ISO 8601 time in the form of Date.prototype.toISOString(), in UTC with milliseconds.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// The host of a URL: lowercase DNS labels of 1 to 63 characters with no hyphen at either end, and an optional port.
// The name before the port is at most 253 characters (RFC 1035, section 2.3.4).
const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/;
const HOST_NAME_MAX = 253;

const oneOf =
  (list: readonly unknown[]): Test =>
  (value) =>
    list.includes(value);
const matches =
  (pattern: RegExp): Test =>
  (value) =>
    typeof value === "string" && pattern.test(value);
const wholeIn =
  (min: number, max: number): Test =>
  (value) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

const guid = matches(GUID);
const count = wholeIn(0, USAGE_NUMBER_MAX);
// The ids of the ss_access token are whole numbers from 1 to the largest 32-bit integer (src/worker/access.ts:133).
const id = wholeIn(1, 2147483647);

// The checks of a job id and of a browser number. The grammar of X-Assist-Job uses them too (job-context.ts).
export const isGuid = (value: unknown): value is string => guid(value);
export const isUsageNumber = (value: unknown): value is number => count(value);

const httpStatus = wholeIn(100, 599);

// A time or a date that reads back to the same text, so that 2026-02-30 fails.
const isoTime: Test = (value) => matches(ISO_TIME)(value) && !Number.isNaN(Date.parse(value as string)) && new Date(value as string).toISOString() === value;
const isoDate: Test = (value) => matches(ISO_DATE)(value) && isoTime(`${value as string}T00:00:00.000Z`);
const host: Test = (value) => {
  if (!matches(HOST)(value)) return false;
  const [name, port = "0"] = (value as string).split(":");
  return name.length <= HOST_NAME_MAX && wholeIn(0, 65535)(Number(port));
};
// The neurons are a computed number with a fraction, from 0 to the same limit as a count.
const neurons: Test = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= USAGE_NUMBER_MAX;

// The fields of every event. true marks a field that must be there.
const BASE_FIELDS: Record<string, [Test, boolean]> = {
  v: [oneOf([USAGE_EVENT_VERSION]), true],
  eventId: [guid, true],
  kind: [oneOf(EVENT_KINDS), true],
  startedAt: [isoTime, true],
  endedAt: [isoTime, true],
  environment: [oneOf(ENVIRONMENT_NAMES), true],
  siteId: [id, true],
  userId: [id, true],
  host: [host, true],
  jobId: [guid, false],
  workflow: [oneOf(WORKFLOWS), true],
  browserInputKind: [oneOf(BROWSER_INPUT_KINDS), false],
  browserInputBytes: [count, false],
  browserInputPages: [count, false],
  browserInputChars: [count, false],
  browserInputFiles: [count, false],
};

const CALL_FIELDS: Record<string, [Test, boolean]> = {
  status: [httpStatus, true],
  effort: [oneOf(EFFORTS), false],
  platformStatus: [count, false],
  platformCode: [count, false],
  durationMs: [count, true],
  wallMs: [count, true],
  requestBytes: [count, true],
  responseBytes: [count, true],
  promptBytes: [count, true],
  promptTokens: [count, false],
  cachedPromptTokens: [count, false],
  completionTokens: [count, false],
  reasoningTokens: [count, false],
  neurons: [neurons, false],
  rates: [isoDate, true],
  submissionChars: [count, false],
  fileBytes: [count, false],
  fileKind: [oneOf(FILE_KINDS), false],
  unitPages: [count, false],
  facts: [count, false],
};

const FIELDS_OF_KIND: Readonly<Record<EventKind, Record<string, [Test, boolean]>>> = {
  "model-call": {
    ...BASE_FIELDS,
    ...CALL_FIELDS,
    route: [oneOf(MODEL_ROUTES), true],
    task: [oneOf(MODEL_TASKS), true],
    model: [isRatedModel, true],
    outcome: [oneOf(MODEL_CALL_OUTCOMES), true],
    audioMs: [count, false],
  },
  conversion: {
    ...BASE_FIELDS,
    ...CALL_FIELDS,
    route: [oneOf(["convert"]), true],
    task: [oneOf(["convert"]), true],
    model: [oneOf(["toMarkdown"]), true],
    outcome: [oneOf(CONVERSION_OUTCOMES), true],
    // The characters of the converted text. Absent when the convert route does not know them.
    textChars: [count, false],
  },
  "job-summary": {
    ...BASE_FIELDS,
    outcome: [oneOf(JOB_OUTCOMES), true],
    browserMs: [count, true],
    browserEvents: [count, true],
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Accepts an event only when it matches the schema exactly: no other field, each value in its form, and a JSON record
// of at most 4 KiB (rule 4). It never throws.
// A builder omits an absent field and never sets it to undefined. A key with the value undefined fails the check.
// The size check comes after the field checks, so JSON.stringify sees only checked values. The largest valid event is
// far below 4 KiB, so the size check guards against a later schema change.
export function checkUsageEvent(value: unknown): UsageEventCheck {
  try {
    return checkFields(value);
  } catch {
    // A getter or a proxy can throw while the check reads a field.
    return { ok: false, field: "(event)" };
  }
}

function checkFields(value: unknown): UsageEventCheck {
  if (!isPlainObject(value)) return { ok: false, field: "(event)" };
  const kind = value.kind;
  if (!oneOf(EVENT_KINDS)(kind)) return { ok: false, field: "kind" };
  const fields = FIELDS_OF_KIND[kind as EventKind];
  // A key that is not in the schema fails. The failure does not name it, because the key is not from a closed list.
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) return { ok: false, field: "(extra)" };
  for (const [key, [test, required]] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) {
      if (required) return { ok: false, field: key };
      continue;
    }
    if (!test(value[key])) return { ok: false, field: key };
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > USAGE_EVENT_MAX_BYTES) return { ok: false, field: "(size)" };
  return { ok: true, event: value as UsageEvent };
}
