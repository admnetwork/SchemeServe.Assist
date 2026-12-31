import { describe, expect, it } from "vitest";
import { USAGE_EVENT_MAX_BYTES, USAGE_NUMBER_MAX, checkUsageEvent } from "./event";

// Synthetic values only.
const EVENT_ID = "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11";
const JOB_ID = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";

function common(): Record<string, unknown> {
  return {
    v: 1,
    eventId: EVENT_ID,
    startedAt: "2026-12-04T10:14:21.070Z",
    endedAt: "2026-12-04T10:15:02.120Z",
    environment: "dev",
    siteId: 1234,
    userId: 5678,
    host: "example.dev.schemeserve.com",
    workflow: "ingestion",
  };
}

function modelCall(): Record<string, unknown> {
  return {
    ...common(),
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

function conversion(): Record<string, unknown> {
  return {
    ...common(),
    kind: "conversion",
    route: "convert",
    task: "convert",
    status: 200,
    model: "toMarkdown",
    outcome: "ok",
    durationMs: 900,
    wallMs: 950,
    requestBytes: 50000,
    responseBytes: 8000,
    promptBytes: 0,
    rates: "2026-12-04",
    fileBytes: 49000,
    fileKind: "docx",
  };
}

function jobSummary(): Record<string, unknown> {
  return {
    ...common(),
    kind: "job-summary",
    jobId: JOB_ID,
    browserInputKind: "text",
    browserInputChars: 3000,
    outcome: "confirmed",
    browserMs: 120000,
    browserEvents: 4,
  };
}

function without(event: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  const copy = { ...event };
  for (const key of keys) delete copy[key];
  return copy;
}

const bytesOf = (event: unknown) => new TextEncoder().encode(JSON.stringify(event)).length;

const accepts = (event: unknown) => expect(checkUsageEvent(event)).toEqual({ ok: true, event });
const refuses = (event: unknown) => expect(checkUsageEvent(event).ok).toBe(false);

describe("checkUsageEvent: events that match the schema", () => {
  it("accepts a model call with every field", () => accepts(modelCall()));

  it("accepts a model call with only the fields that must be there", () =>
    accepts(
      without(
        modelCall(),
        "jobId", "browserInputKind", "browserInputBytes", "browserInputPages", "browserInputChars", "browserInputFiles",
        "effort", "platformStatus", "platformCode", "promptTokens", "cachedPromptTokens", "completionTokens",
        "reasoningTokens", "neurons", "submissionChars", "fileBytes", "fileKind", "unitPages", "facts",
      ),
    ));

  it("accepts a failed model call", () =>
    accepts({ ...without(modelCall(), "promptTokens", "completionTokens", "neurons"), status: 503, outcome: "rate-limited", platformStatus: 429 }));

  it("accepts each model call outcome", () => {
    for (const outcome of ["ok", "rate-limited", "unavailable", "no-binding", "bad-reply", "bad-request", "too-large", "failed", "cut", "stopped"])
      accepts({ ...modelCall(), outcome });
  });

  it("accepts a conversion", () => accepts(conversion()));

  it("accepts each conversion outcome", () => {
    for (const outcome of ["ok", "not-convertible", "too-long", "failed"]) accepts({ ...conversion(), outcome });
  });

  it("accepts a job summary", () => accepts(jobSummary()));

  it("accepts each job summary outcome", () => {
    for (const outcome of ["confirmed", "not-confirmed", "failed", "abandoned"]) accepts({ ...jobSummary(), outcome });
  });

  it("accepts each act task, the echo task, the chat and transcribe tasks, and each workflow", () => {
    for (const task of ["scheme-edit", "rules-request", "case-request", "case-status", "extract-facts", "map-submission",
      "choose-option", "read-page", "build-plan", "build-page", "build-correct", "build-suggest", "build-rules", "build-ratings", "build-opposites", "build-sections", "build-checklist", "write-submission", "find-personal", "match-options", "scheme-summary", "echo", "chat", "transcribe"])
      accepts({ ...modelCall(), task });
    for (const workflow of ["ingestion", "scheme-edit", "rules", "case", "build", "export", "import", "echo", "chat", "voice", "synthetic", "privacy", "specification"])
      accepts({ ...jobSummary(), workflow });
    accepts({ ...modelCall(), route: "chat", task: "chat", workflow: "chat" });
    accepts({ ...modelCall(), route: "transcribe", task: "transcribe", workflow: "voice", model: "@cf/openai/whisper-large-v3-turbo" });
  });

  it("accepts each environment, each browser input kind, each effort, each file kind, and each model", () => {
    for (const environment of ["dev", "labs", "beta", "live"]) accepts({ ...modelCall(), environment });
    for (const browserInputKind of ["text", "markdown", "pasted", "bundle", "quote-request", "pdf", "docx"])
      accepts({ ...jobSummary(), browserInputKind });
    for (const effort of ["max", "high", "low"]) accepts({ ...modelCall(), effort });
    for (const fileKind of ["docx", "png", "jpeg"]) accepts({ ...modelCall(), fileKind });
    for (const model of ["@cf/zai-org/glm-5.3", "@cf/cloudflare/clef", "@cf/cloudflare/clef-flash", "@cf/meta/llama-4-scout-17b-16e-instruct"])
      accepts({ ...modelCall(), model });
  });

  it("accepts a local host with a port", () => accepts({ ...modelCall(), host: "localhost:8788" }));

  it("accepts the number limits", () => {
    accepts({ ...jobSummary(), browserInputBytes: 0, browserMs: USAGE_NUMBER_MAX });
    accepts({ ...modelCall(), siteId: 1, userId: 2147483647 });
  });

  it("accepts the longest host: labels of 63 characters, 253 characters in all", () => {
    const label = "a".repeat(63);
    const host = `${label}.${label}.${label}.${"a".repeat(61)}`;
    expect(host.length).toBe(253);
    accepts({ ...modelCall(), host });
    accepts({ ...modelCall(), host: `${host}:65535` });
  });

  // A record of exactly 4 KiB is not reachable through valid fields: the largest model call is far below the limit.
  // So the 4 KiB check only guards against a schema change that makes an event larger.
  it("keeps the largest model call under 4 KiB", () => {
    const label = "a".repeat(63);
    const largest: Record<string, unknown> = {
      ...modelCall(),
      environment: "labs",
      siteId: 2147483647,
      userId: 2147483647,
      host: `${label}.${label}.${label}.${"a".repeat(61)}:65535`,
      workflow: "scheme-edit",
      browserInputKind: "quote-request",
      task: "map-submission",
      status: 599,
      model: "@cf/meta/llama-4-scout-17b-16e-instruct",
      outcome: "rate-limited",
      neurons: 999999999.9999999,
      fileKind: "jpeg",
    };
    for (const [key, value] of Object.entries(largest))
      if (typeof value === "number" && key !== "v" && key !== "siteId" && key !== "userId" && key !== "status" && key !== "neurons")
        largest[key] = USAGE_NUMBER_MAX;
    accepts(largest);
    expect(bytesOf(largest)).toBeLessThan(USAGE_EVENT_MAX_BYTES);
  });

  it("accepts audioMs in a model call only, from 0 to 1,000,000,000", () => {
    accepts({ ...modelCall(), audioMs: 0 });
    accepts({ ...modelCall(), audioMs: USAGE_NUMBER_MAX });
    for (const value of [-1, USAGE_NUMBER_MAX + 1, 1.5, "10", null]) refuses({ ...modelCall(), audioMs: value });
    refuses({ ...conversion(), audioMs: 10 });
  });

  it("accepts textChars in a conversion only, from 0 to 1,000,000,000", () => {
    accepts({ ...conversion(), textChars: 0 });
    accepts({ ...conversion(), textChars: USAGE_NUMBER_MAX });
    for (const value of [-1, USAGE_NUMBER_MAX + 1, 1.5, "10", null]) refuses({ ...conversion(), textChars: value });
    refuses({ ...modelCall(), textChars: 10 });
    refuses({ ...jobSummary(), textChars: 10 });
  });
});

describe("checkUsageEvent: events that do not match the schema", () => {
  it("refuses a value that is not a plain object", () => {
    for (const value of [null, undefined, 1, "event", [], [modelCall()]]) refuses(value);
  });

  it("refuses an extra field", () => {
    refuses({ ...modelCall(), extra: 1 });
    refuses({ ...jobSummary(), route: "act" });
    refuses({ ...jobSummary(), model: "@cf/zai-org/glm-5.3" });
    refuses({ ...conversion(), browserMs: 1 });
    refuses({ ...modelCall(), browserEvents: 1 });
    refuses({ ...modelCall(), usd: 0.01 });
  });

  it("refuses a field with the value undefined", () => refuses({ ...modelCall(), effort: undefined }));

  it.each(["v", "eventId", "kind", "startedAt", "endedAt", "environment", "siteId", "userId", "host", "workflow"])(
    "refuses an event with no %s",
    (key) => {
      refuses(without(modelCall(), key));
      refuses(without(jobSummary(), key));
    },
  );

  it.each(["route", "task", "status", "model", "outcome", "durationMs", "wallMs", "requestBytes", "responseBytes", "promptBytes", "rates"])(
    "refuses a model call or a conversion with no %s",
    (key) => {
      refuses(without(modelCall(), key));
      refuses(without(conversion(), key));
    },
  );

  it.each(["outcome", "browserMs", "browserEvents"])("refuses a job summary with no %s", (key) => refuses(without(jobSummary(), key)));

  it.each([
    ["v", [2, "1", 0]],
    ["eventId", ["0b9f6c1e5a434b0e9d0a2f6f1c7e8a11", "{0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a11}", "0b9f6c1e-5a43-4b0e-9d0a-2f6f1c7e8a1z", "", 1]],
    ["jobId", ["job-1", "", null]],
    ["kind", ["model", "summary", ""]],
    ["startedAt", ["2026-12-04", "2026-12-04T10:14:21Z", "2026-13-04T10:14:21.070Z", "2026-12-04T10:14:21.070+01:00", "yesterday", 1733307261070]],
    ["endedAt", ["2026-02-30T10:14:21.070Z", ""]],
    ["environment", ["prod", "Dev", ""]],
    ["siteId", [0, -1, 1.5, "1234", 2147483648, null]],
    ["userId", [0, Number.NaN, "5678"]],
    ["host", ["https://example.dev.schemeserve.com", "example.dev.schemeserve.com/path", "Example.dev.schemeserve.com", "ex ample.com", "", "-a.com", "a.com:", "a.com:999999"]],
    ["workflow", ["scheme", "Ingestion", ""]],
    ["browserInputKind", ["xlsx", ""]],
  ])("refuses a %s in the wrong form", (key, values) => {
    for (const value of values as unknown[]) refuses({ ...modelCall(), [key]: value });
  });

  it.each([
    ["route", ["convert", "usage", ""]],
    ["task", ["convert", "unknown", ""]],
    ["status", [99, 600, 200.5, "200"]],
    ["model", ["toMarkdown", "@cf/other/model", ""]],
    ["effort", ["medium", ""]],
    ["outcome", ["not-convertible", "confirmed", "error"]],
    ["rates", ["2026-12", "04-12-2026", "2026-12-32", ""]],
    ["fileKind", ["pdf", ""]],
    ["neurons", [-1, Number.POSITIVE_INFINITY, Number.NaN, "10", USAGE_NUMBER_MAX + 1]],
  ])("refuses a model call %s in the wrong form", (key, values) => {
    for (const value of values as unknown[]) refuses({ ...modelCall(), [key]: value });
  });

  it.each([
    ["route", ["act"]],
    ["task", ["map-submission", "echo"]],
    ["model", ["@cf/zai-org/glm-5.3"]],
    ["outcome", ["rate-limited", "confirmed"]],
  ])("refuses a conversion %s in the wrong form", (key, values) => {
    for (const value of values as unknown[]) refuses({ ...conversion(), [key]: value });
  });

  it("refuses a job summary outcome in the wrong form", () => {
    for (const outcome of ["ok", "failed-later", ""]) refuses({ ...jobSummary(), outcome });
  });

  it.each([
    "browserInputBytes", "browserInputPages", "browserInputChars", "browserInputFiles",
    "durationMs", "wallMs", "requestBytes", "responseBytes", "promptBytes",
    "promptTokens", "cachedPromptTokens", "completionTokens", "reasoningTokens",
    "platformStatus", "platformCode", "submissionChars", "fileBytes", "unitPages", "facts",
  ])("refuses a model call %s outside 0 to 1,000,000,000 or not a whole number", (key) => {
    accepts({ ...modelCall(), [key]: 0 });
    accepts({ ...modelCall(), [key]: USAGE_NUMBER_MAX });
    for (const value of [-1, USAGE_NUMBER_MAX + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1", null])
      refuses({ ...modelCall(), [key]: value });
  });

  it.each(["browserMs", "browserEvents", "browserInputBytes"])("refuses a job summary %s outside 0 to 1,000,000,000", (key) => {
    for (const value of [-1, USAGE_NUMBER_MAX + 1, 0.5]) refuses({ ...jobSummary(), [key]: value });
  });

  it("checks the fields before the size, so a record over 4 KiB with an extra key fails on the key", () => {
    const base = jobSummary();
    const event = { ...base, pad: "" };
    event.pad = "a".repeat(USAGE_EVENT_MAX_BYTES + 1 - bytesOf(event));
    expect(bytesOf(event)).toBe(USAGE_EVENT_MAX_BYTES + 1);
    expect(checkUsageEvent(event)).toEqual({ ok: false, field: "(extra)" });
  });

  it("refuses a BigInt value, a record that refers to itself, and a getter that throws, and does not throw", () => {
    const withBigInt = { ...jobSummary(), n: 1n };
    expect(() => checkUsageEvent(withBigInt)).not.toThrow();
    expect(checkUsageEvent(withBigInt).ok).toBe(false);
    expect(checkUsageEvent({ ...jobSummary(), browserMs: 1n }).ok).toBe(false);

    const looped: Record<string, unknown> = jobSummary();
    looped.self = looped;
    expect(() => checkUsageEvent(looped)).not.toThrow();
    expect(checkUsageEvent(looped).ok).toBe(false);

    const getter = jobSummary();
    Object.defineProperty(getter, "browserMs", { enumerable: true, get: () => { throw new Error("no"); } });
    expect(() => checkUsageEvent(getter)).not.toThrow();
    expect(checkUsageEvent(getter).ok).toBe(false);
  });

  it("refuses a host label over 63 characters and a host over 253 characters", () => {
    refuses({ ...modelCall(), host: `${"a".repeat(64)}.example.com` });
    const label = "a".repeat(63);
    const host = `${label}.${label}.${label}.${"a".repeat(62)}`;
    expect(host.length).toBe(254);
    refuses({ ...modelCall(), host });
  });

  it("never throws, and names only the field of the failure", () => {
    const result = checkUsageEvent({ ...modelCall(), host: "secret value" });
    expect(result).toEqual({ ok: false, field: "host" });
    const extra = checkUsageEvent({ ...modelCall(), "some key": 1 });
    expect(extra.ok).toBe(false);
  });
});
