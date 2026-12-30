import { WORKFLOWS, checkUsageEvent, type ConversionEvent, type ModelCallEvent, type UsageEvent } from "./event";

// The Arden record of one usage event (docs/specs/doing/slice-14-usage-cost-logging.md, The Arden record).
// The Worker sends the record to the logs sink. The usage page maps a search row back to the event.

// The body of POST /logs/sink (SchemeServe.Core, SchemeServe.Libs/SchemeServe.Core.ArdenLogging/Models/ArdenLogInput.cs:13-40).
// The keys use the casing of the framework (SchemeServe.CloudFlare.Workers, workers/api-framework/src/logging.ts:95-104).
export type ArdenLogInput = {
  messageId: string;
  correlationId: string;
  viewId: null;
  siteId: number;
  userId: number;
  isAdmEndpoint: true;
  jwtPermissions: Record<string, never>;
  origin: string;
  requestMethod: "POST";
  requestHost: string;
  requestPath: string;
  requestParameters: Record<string, string>;
  requestHeaders: Record<string, never>;
  requestBody: null;
  requestIpAddress: "";
  responseStatusCode: number;
  // It must be an object. Arden reads a header from it and fails on null (SchemeServe.LogsApi/BLL/ArdenLogTranslationService.cs:25, :46-47).
  responseHeaders: Record<string, never>;
  responseBody: null;
  startDateTime: string;
  endDateTime: string;
  modifiedDateTime: null;
  // Arden's read gives 404 for a row whose Status has text that is not a task status (ArdenLogTranslationService.cs:32-41).
  status: null;
  result: null;
};

// The path of a usage record is this text and a workflow. It is a label for the search, not a route of the Worker.
export const USAGE_PATH_PREFIX = "/apps/assist/usage/";

// RequestParameters.job holds this text when the event has no job. The correlation id is then a new GUID.
export const NO_JOB = "none";

// The fields of the event that go in a column of the record. Each other field goes in RequestParameters.
const COLUMN_FIELDS = new Set(["eventId", "jobId", "siteId", "userId", "host", "workflow", "status", "startedAt", "endedAt"]);

// The fields in RequestParameters that hold a number. Each other field holds a name.
const NUMBER_FIELDS = new Set([
  "v",
  "browserInputBytes",
  "browserInputPages",
  "browserInputChars",
  "browserInputFiles",
  "platformStatus",
  "platformCode",
  "durationMs",
  "wallMs",
  "requestBytes",
  "responseBytes",
  "promptBytes",
  "promptTokens",
  "cachedPromptTokens",
  "completionTokens",
  "reasoningTokens",
  "neurons",
  "audioMs",
  "submissionChars",
  "fileBytes",
  "unitPages",
  "facts",
  "textChars",
  "browserMs",
  "browserEvents",
]);

// newGuid makes the correlation id of an event with no job. The caller gives it, so the map stays pure.
// A job summary has no status of its own. Its record takes the status of the usage route.
export type CallRecordOptions = { newGuid: () => string };
export type RecordOptions = CallRecordOptions & { summaryStatus: number };

// Maps a checked event to the body of the sink, by the table of the spec.
// The ids are in lowercase, because Arden returns a GUID in lowercase. So the event that a row gives back holds
// lowercase ids.
// For a job summary, a summaryStatus that is not a whole number from 100 to 599 gives null, and the record is not sent.
// The function does not throw for it, because the sink must never throw.
export function toArdenRecord(event: ModelCallEvent | ConversionEvent, options: CallRecordOptions): ArdenLogInput;
export function toArdenRecord(event: UsageEvent, options: RecordOptions): ArdenLogInput | null;
export function toArdenRecord(event: UsageEvent, options: CallRecordOptions & { summaryStatus?: number }): ArdenLogInput | null {
  const status = event.kind === "job-summary" ? options.summaryStatus : event.status;
  if (!isHttpStatus(status)) return null;
  const requestParameters: Record<string, string> = {};
  for (const [key, value] of Object.entries(event)) {
    if (COLUMN_FIELDS.has(key) || value === undefined) continue;
    requestParameters[key] = String(value);
  }
  if (event.jobId === undefined) requestParameters.job = NO_JOB;
  return {
    messageId: event.eventId.toLowerCase(),
    correlationId: (event.jobId ?? options.newGuid()).toLowerCase(),
    viewId: null,
    siteId: event.siteId,
    userId: event.userId,
    isAdmEndpoint: true,
    jwtPermissions: {},
    origin: `https://${event.host}`,
    requestMethod: "POST",
    requestHost: event.host,
    requestPath: `${USAGE_PATH_PREFIX}${event.workflow}`,
    requestParameters,
    requestHeaders: {},
    requestBody: null,
    requestIpAddress: "",
    responseStatusCode: status,
    responseHeaders: {},
    responseBody: null,
    startDateTime: event.startedAt,
    endDateTime: event.endedAt,
    modifiedDateTime: null,
    status: null,
    result: null,
  };
}

// A time of Arden's reply. Arden stores the start and the end as timestamptz (SchemeServe.LogsApi/DAL/ArdenDb.cs:580, :600), so
// the reply gives a UTC time. The fraction can be shorter than 3 digits or absent. A time with no zone fails, so that the
// browser never reads it as a local time.
const ROW_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/;

function isHttpStatus(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// A time of a search row as ISO 8601 text in UTC with milliseconds, or undefined.
export function rowTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !ROW_TIME.test(value)) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

// A number in the text that String() gives for it. Other text, such as "014800" or "", gives undefined.
function numberOf(text: string): number | undefined {
  const value = Number(text);
  return text !== "" && String(value) === text ? value : undefined;
}

// Maps a search row of Arden (SchemeServe.LogsApi/Models/ArdenLogOutput.cs:8-52) back to the event.
// A row that does not match the schema gives null. checkUsageEvent makes the last check. It never throws.
export function fromArdenRow(row: unknown): UsageEvent | null {
  try {
    const event = eventOf(row);
    if (event === null) return null;
    const check = checkUsageEvent(event);
    return check.ok ? check.event : null;
  } catch {
    // A getter or a proxy can throw while the map reads a field.
    return null;
  }
}

function eventOf(row: unknown): Record<string, unknown> | null {
  if (!isPlainObject(row)) return null;
  const parameters = row.requestParameters;
  if (!isPlainObject(parameters)) return null;
  const path = row.requestPath;
  if (typeof path !== "string" || !path.startsWith(USAGE_PATH_PREFIX)) return null;
  const workflow = path.slice(USAGE_PATH_PREFIX.length);
  if (!(WORKFLOWS as readonly string[]).includes(workflow)) return null;
  const startedAt = rowTime(row.startDate);
  const endedAt = rowTime(row.endDate);
  if (startedAt === undefined || endedAt === undefined) return null;

  const event: Record<string, unknown> = {};
  let noJob = false;
  for (const [key, text] of Object.entries(parameters)) {
    // An own __proto__ key would set the prototype of the event, not a field. So it fails.
    if (typeof text !== "string" || COLUMN_FIELDS.has(key) || key === "__proto__") return null;
    if (key === "job") {
      if (text !== NO_JOB) return null;
      noJob = true;
      continue;
    }
    if (NUMBER_FIELDS.has(key)) {
      const value = numberOf(text);
      if (value === undefined) return null;
      event[key] = value;
    } else {
      event[key] = text;
    }
  }

  event.eventId = row.messageId;
  if (!noJob) event.jobId = row.correlationId;
  event.siteId = row.siteId;
  event.userId = row.userId;
  event.host = row.requestHost;
  event.workflow = workflow;
  event.startedAt = startedAt;
  event.endedAt = endedAt;
  if (event.kind !== "job-summary") event.status = row.responseStatusCode;
  return event;
}
