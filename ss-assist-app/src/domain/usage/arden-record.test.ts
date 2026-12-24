import { describe, expect, it, vi } from "vitest";
import { fromArdenRow, toArdenRecord, type ArdenLogInput } from "./arden-record";
import type { ConversionEvent, JobSummaryEvent, ModelCallEvent, UsageEvent } from "./event";

// Synthetic values only.
const EVENT_ID = "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11";
const JOB_ID = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const NEW_GUID = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";

const common = {
  v: 1,
  eventId: EVENT_ID,
  startedAt: "2026-12-04T10:14:21.070Z",
  endedAt: "2026-12-04T10:15:02.120Z",
  environment: "dev",
  siteId: 1234,
  userId: 5678,
  host: "example.dev.schemeserve.com",
  workflow: "ingestion",
} as const;

function modelCall(): ModelCallEvent {
  return {
    ...common,
    kind: "model-call",
    jobId: JOB_ID,
    browserInputKind: "pdf",
    browserInputBytes: 245000,
    browserInputPages: 8,
    browserInputChars: 18200,
    browserInputFiles: 1,
    route: "act",
    task: "map-submission",
    status: 200,
    model: "@cf/zai-org/glm-5.3",
    effort: "high",
    outcome: "ok",
    platformStatus: 200,
    platformCode: 3040,
    durationMs: 41050,
    wallMs: 41200,
    requestBytes: 61250,
    responseBytes: 9100,
    promptBytes: 58900,
    promptTokens: 14800,
    cachedPromptTokens: 0,
    completionTokens: 6900,
    reasoningTokens: 1200,
    neurons: 4643.6404,
    rates: "2026-12-04",
    submissionChars: 18200,
    fileBytes: 120000,
    fileKind: "png",
    unitPages: 3,
    facts: 42,
  };
}

function conversion(): ConversionEvent {
  return {
    ...common,
    kind: "conversion",
    route: "convert",
    task: "convert",
    status: 422,
    model: "toMarkdown",
    outcome: "not-convertible",
    durationMs: 900,
    wallMs: 950,
    requestBytes: 50000,
    responseBytes: 8000,
    promptBytes: 0,
    rates: "2026-12-04",
    fileBytes: 49000,
    fileKind: "docx",
    textChars: 7000,
  };
}

function jobSummary(): JobSummaryEvent {
  return {
    ...common,
    kind: "job-summary",
    jobId: JOB_ID,
    workflow: "scheme-edit",
    browserInputKind: "text",
    browserInputChars: 300,
    outcome: "confirmed",
    browserMs: 64000,
    browserEvents: 3,
  };
}

function withoutJob<E extends UsageEvent>(event: E): E {
  const copy = { ...event };
  delete copy.jobId;
  return copy;
}

const CALL_OPTIONS = { newGuid: () => NEW_GUID };
const SUMMARY_OPTIONS = { newGuid: () => NEW_GUID, summaryStatus: 202 };

function recordOf(event: UsageEvent): ArdenLogInput {
  const record = toArdenRecord(event, SUMMARY_OPTIONS);
  if (record === null) throw new Error("no record");
  return record;
}

// The fixed values of every record (docs/specs/doing/slice-14-usage-cost-logging.md, The Arden record).
function fixedFields(host: string) {
  return {
    viewId: null,
    isAdmEndpoint: true,
    jwtPermissions: {},
    origin: `https://${host}`,
    requestMethod: "POST",
    requestHost: host,
    requestHeaders: {},
    requestBody: null,
    requestIpAddress: "",
    responseHeaders: {},
    responseBody: null,
    modifiedDateTime: null,
    status: null,
    result: null,
  };
}

// A time as Arden's reply writes it: a UTC DateTime with the zeros at the end of the fraction removed.
function ardenTime(iso: string): string {
  return iso.replace(/\.?0+Z$/, "Z");
}

// A search row of Arden for a record (SchemeServe.Core, SchemeServe.LogsApi/Models/ArdenLogOutput.cs:8-52).
function rowOf(record: ArdenLogInput): Record<string, unknown> {
  return {
    startDate: ardenTime(record.startDateTime),
    messageId: record.messageId,
    correlationId: record.correlationId,
    isAdmEndpoint: record.isAdmEndpoint,
    siteId: record.siteId,
    userId: record.userId,
    viewId: record.viewId,
    requestMethod: record.requestMethod,
    requestIpAddress: record.requestIpAddress,
    origin: record.origin,
    requestHost: record.requestHost,
    requestPath: record.requestPath,
    requestParameters: { ...record.requestParameters },
    jwtPermissions: record.jwtPermissions,
    requestHeaders: record.requestHeaders,
    requestBody: record.requestBody,
    responseStatusCode: record.responseStatusCode,
    responseHeaders: record.responseHeaders,
    responseBody: record.responseBody,
    responseTime: Date.parse(record.endDateTime) - Date.parse(record.startDateTime),
    status: record.status,
    result: record.result,
    modifiedDate: record.modifiedDateTime,
    endDate: ardenTime(record.endDateTime),
  };
}

// The page reads each event back from Arden, so a field that the map does not know would hide the whole event.
describe("the event of a transcription", () => {
  it("comes back from the Arden row with its audio length and its cost", () => {
    const { promptTokens: _in, completionTokens: _out, cachedPromptTokens: _cached, reasoningTokens: _reasoning, effort: _effort, fileKind: _kind, ...rest } = modelCall();
    const event: ModelCallEvent = { ...rest, workflow: "voice", route: "transcribe", task: "transcribe", model: "@cf/openai/whisper-large-v3-turbo", audioMs: 60159, neurons: 46.7541 };
    const record = recordOf(event);
    expect(record.requestPath).toBe("/apps/assist/usage/voice");
    expect(record.requestParameters.audioMs).toBe("60159");
    expect(fromArdenRow(rowOf(record))).toEqual(event);
  });
});

describe("toArdenRecord", () => {
  it("maps a model call field by field", () => {
    expect(toArdenRecord(modelCall(), CALL_OPTIONS)).toEqual({
      ...fixedFields("example.dev.schemeserve.com"),
      messageId: EVENT_ID,
      correlationId: JOB_ID,
      siteId: 1234,
      userId: 5678,
      requestPath: "/apps/assist/usage/ingestion",
      responseStatusCode: 200,
      startDateTime: "2026-12-04T10:14:21.070Z",
      endDateTime: "2026-12-04T10:15:02.120Z",
      requestParameters: {
        v: "1",
        kind: "model-call",
        environment: "dev",
        browserInputKind: "pdf",
        browserInputBytes: "245000",
        browserInputPages: "8",
        browserInputChars: "18200",
        browserInputFiles: "1",
        route: "act",
        task: "map-submission",
        model: "@cf/zai-org/glm-5.3",
        effort: "high",
        outcome: "ok",
        platformStatus: "200",
        platformCode: "3040",
        durationMs: "41050",
        wallMs: "41200",
        requestBytes: "61250",
        responseBytes: "9100",
        promptBytes: "58900",
        promptTokens: "14800",
        cachedPromptTokens: "0",
        completionTokens: "6900",
        reasoningTokens: "1200",
        neurons: "4643.6404",
        rates: "2026-12-04",
        submissionChars: "18200",
        fileBytes: "120000",
        fileKind: "png",
        unitPages: "3",
        facts: "42",
      },
    });
  });

  it("maps a conversion field by field, with textChars", () => {
    expect(toArdenRecord(conversion(), CALL_OPTIONS)).toEqual({
      ...fixedFields("example.dev.schemeserve.com"),
      messageId: EVENT_ID,
      correlationId: NEW_GUID,
      siteId: 1234,
      userId: 5678,
      requestPath: "/apps/assist/usage/ingestion",
      responseStatusCode: 422,
      startDateTime: "2026-12-04T10:14:21.070Z",
      endDateTime: "2026-12-04T10:15:02.120Z",
      requestParameters: {
        v: "1",
        kind: "conversion",
        environment: "dev",
        job: "none",
        route: "convert",
        task: "convert",
        model: "toMarkdown",
        outcome: "not-convertible",
        durationMs: "900",
        wallMs: "950",
        requestBytes: "50000",
        responseBytes: "8000",
        promptBytes: "0",
        rates: "2026-12-04",
        fileBytes: "49000",
        fileKind: "docx",
        textChars: "7000",
      },
    });
  });

  it("maps a job summary field by field, with the status of the usage route", () => {
    expect(toArdenRecord(jobSummary(), SUMMARY_OPTIONS)).toEqual({
      ...fixedFields("example.dev.schemeserve.com"),
      messageId: EVENT_ID,
      correlationId: JOB_ID,
      siteId: 1234,
      userId: 5678,
      requestPath: "/apps/assist/usage/scheme-edit",
      responseStatusCode: 202,
      startDateTime: "2026-12-04T10:14:21.070Z",
      endDateTime: "2026-12-04T10:15:02.120Z",
      requestParameters: {
        v: "1",
        kind: "job-summary",
        environment: "dev",
        browserInputKind: "text",
        browserInputChars: "300",
        outcome: "confirmed",
        browserMs: "64000",
        browserEvents: "3",
      },
    });
  });

  it("uses the job as the correlation id and makes no new GUID", () => {
    const newGuid = vi.fn(() => NEW_GUID);
    const record = toArdenRecord(modelCall(), { newGuid });
    expect(record.correlationId).toBe(JOB_ID);
    expect(newGuid).not.toHaveBeenCalled();
    expect(record.requestParameters).not.toHaveProperty("job");
  });

  it("gives an event with no job a new GUID as the correlation id, and job none", () => {
    const newGuid = vi.fn(() => NEW_GUID);
    const record = toArdenRecord(withoutJob(modelCall()), { newGuid });
    expect(record.correlationId).toBe(NEW_GUID);
    expect(newGuid).toHaveBeenCalledTimes(1);
    expect(record.requestParameters.job).toBe("none");
  });

  it("gives a GUID in MessageId and CorrelationId", () => {
    const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    for (const event of [modelCall(), withoutJob(conversion()), jobSummary()]) {
      const record = recordOf(event);
      expect(record.messageId).toMatch(guid);
      expect(record.correlationId).toMatch(guid);
    }
  });

  it("keeps the port of the host in the origin and the request host", () => {
    const record = recordOf({ ...modelCall(), host: "localhost:8788" });
    expect(record.origin).toBe("https://localhost:8788");
    expect(record.requestHost).toBe("localhost:8788");
  });

  it("gives no key for an absent field, and no key holds an empty value", () => {
    const event = withoutJob(conversion());
    delete event.textChars;
    delete event.fileKind;
    const parameters = recordOf(event).requestParameters;
    expect(parameters).not.toHaveProperty("textChars");
    expect(parameters).not.toHaveProperty("fileKind");
    expect(parameters).not.toHaveProperty("effort");
    for (const value of Object.values(parameters)) {
      expect(typeof value).toBe("string");
      expect(value).not.toBe("");
    }
  });

  it("writes the message id and the correlation id in lowercase, as Arden returns them", () => {
    const record = recordOf({ ...modelCall(), eventId: EVENT_ID.toUpperCase(), jobId: JOB_ID.toUpperCase() });
    expect(record.messageId).toBe(EVENT_ID);
    expect(record.correlationId).toBe(JOB_ID);
    const noJob = toArdenRecord(withoutJob(modelCall()), { newGuid: () => NEW_GUID.toUpperCase() });
    expect(noJob.correlationId).toBe(NEW_GUID);
  });

  it.each([99, 600, 200.5, Number.NaN, "200" as unknown as number, undefined as unknown as number])(
    "gives no record for a job summary with the usage route status %s",
    (summaryStatus) => {
      expect(toArdenRecord(jobSummary(), { newGuid: () => NEW_GUID, summaryStatus })).toBeNull();
    },
  );

  it("ignores summaryStatus for a call event", () => {
    expect(toArdenRecord(modelCall(), { newGuid: () => NEW_GUID, summaryStatus: 0 })?.responseStatusCode).toBe(200);
  });

  it("puts no field of a column in the request parameters", () => {
    const parameters = recordOf(modelCall()).requestParameters;
    for (const key of ["eventId", "jobId", "siteId", "userId", "host", "workflow", "status", "startedAt", "endedAt"]) {
      expect(parameters).not.toHaveProperty(key);
    }
  });
});

describe("fromArdenRow", () => {
  const events: [string, UsageEvent][] = [
    ["a model call with a job", modelCall()],
    ["a model call with no job", withoutJob(modelCall())],
    ["a conversion with no job", withoutJob(conversion())],
    ["a job summary", jobSummary()],
  ];

  it("reads back a chat that stopped before its stream, with the status 499", () => {
    const event: ModelCallEvent = {
      ...common, workflow: "chat", kind: "model-call", jobId: JOB_ID, route: "chat", task: "chat", status: 499, model: "@cf/zai-org/glm-5.3", effort: "max", outcome: "stopped",
      durationMs: 900, wallMs: 950, requestBytes: 400, responseBytes: 60, promptBytes: 380, rates: "2026-12-04",
    };
    const record = toArdenRecord(event, CALL_OPTIONS);
    expect(record).toMatchObject({ requestPath: "/apps/assist/usage/chat", responseStatusCode: 499 });
    expect(fromArdenRow(rowOf(record))).toEqual(event);
  });

  it("reads back an uppercase id of the event in lowercase", () => {
    const event = { ...modelCall(), eventId: EVENT_ID.toUpperCase(), jobId: JOB_ID.toUpperCase() };
    expect(fromArdenRow(rowOf(recordOf(event)))).toEqual(modelCall());
  });

  it.each(events)("maps the row of %s back to the same event", (_name, event) => {
    expect(fromArdenRow(rowOf(recordOf(event)))).toEqual(event);
  });

  it("reads a time with no fraction or with an offset", () => {
    const row = rowOf(recordOf(modelCall()));
    row.startDate = "2026-12-04T10:14:21Z";
    row.endDate = "2026-12-04T11:15:02.12+01:00";
    expect(fromArdenRow(row)).toEqual({ ...modelCall(), startedAt: "2026-12-04T10:14:21.000Z", endedAt: "2026-12-04T10:15:02.120Z" });
  });

  function rowWith(change: (row: Record<string, unknown>, parameters: Record<string, unknown>) => void): Record<string, unknown> {
    const row = rowOf(recordOf(modelCall()));
    change(row, row.requestParameters as Record<string, unknown>);
    return row;
  }

  const invalid: [string, unknown][] = [
    ["null", null],
    ["text", "row"],
    ["an array", [rowOf(recordOf(modelCall()))]],
    ["a path of another record", rowWith((row) => (row.requestPath = "/schemes/12"))],
    ["a path with a workflow that is not in the list", rowWith((row) => (row.requestPath = "/apps/assist/usage/claims"))],
    ["a path with more after the workflow", rowWith((row) => (row.requestPath = "/apps/assist/usage/ingestion/x"))],
    ["no message id", rowWith((row) => delete row.messageId)],
    ["a message id that is not a GUID", rowWith((row) => (row.messageId = "not-a-guid"))],
    ["a correlation id that is not a GUID", rowWith((row) => (row.correlationId = "x"))],
    ["a site id as text", rowWith((row) => (row.siteId = "1234"))],
    ["a host that is not a host", rowWith((row) => (row.requestHost = "Example .com"))],
    ["a time with no zone", rowWith((row) => (row.startDate = "2026-12-04T10:14:21.07"))],
    ["a time that is not a time", rowWith((row) => (row.endDate = "soon"))],
    ["no request parameters", rowWith((row) => (row.requestParameters = null))],
    ["request parameters as an array", rowWith((row) => (row.requestParameters = []))],
    ["a key that is not in the schema", rowWith((_row, p) => (p.prompt = "text"))],
    ["a key of a column", rowWith((_row, p) => (p.eventId = EVENT_ID))],
    ["a status key", rowWith((_row, p) => (p.status = "200"))],
    ["a value that is not text", rowWith((_row, p) => (p.promptTokens = 14800))],
    ["a number with a letter", rowWith((_row, p) => (p.promptTokens = "14800a"))],
    ["a number with a zero in front", rowWith((_row, p) => (p.promptTokens = "014800"))],
    ["an empty number", rowWith((_row, p) => (p.promptTokens = ""))],
    ["a number out of its limits", rowWith((_row, p) => (p.browserInputBytes = "1000000001"))],
    ["a version that is not 1", rowWith((_row, p) => (p.v = "2"))],
    ["a name that is not in its list", rowWith((_row, p) => (p.outcome = "great"))],
    ["a job key that is not none", rowWith((_row, p) => (p.job = JOB_ID))],
    ["no kind", rowWith((_row, p) => delete p.kind)],
    ["a __proto__ key", rowWith((row) => (row.requestParameters = { ...JSON.parse('{"__proto__":"x"}'), ...(row.requestParameters as object) }))],
  ];

  it.each(invalid)("maps a row with %s to null", (_name, row) => {
    expect(fromArdenRow(row)).toBeNull();
  });

  it("maps a row to null and does not throw when a read throws", () => {
    const row = new Proxy(rowOf(recordOf(modelCall())), {
      get() {
        throw new Error("read");
      },
    });
    expect(fromArdenRow(row)).toBeNull();
  });
});
