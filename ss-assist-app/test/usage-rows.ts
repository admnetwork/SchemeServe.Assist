import { bindToken } from "../src/client/token-access";
import { openSession, StaleSessionError, type Session } from "../src/client/session";
import type { EnvironmentName } from "../src/domain/environments";
import { toArdenRecord } from "../src/domain/usage/arden-record";
import type { ConversionEvent, JobSummaryEvent, ModelCallEvent, UsageEvent } from "../src/domain/usage/event";
import { json, type FetchHandler } from "./fake-fetch";

// Synthetic usage events, and a double of the Arden search. Each value is synthetic.

export const SEARCH_URL = "https://api.dev.schemeserve.com/logs/search/adm";

export const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const common = { v: 1, environment: "dev", siteId: 100, userId: 7, host: "example.dev.schemeserve.com", workflow: "ingestion" } as const;
const times = { startedAt: "2026-12-10T10:00:00.000Z", endedAt: "2026-12-10T10:00:10.000Z" };
const callFields = { status: 200, durationMs: 9000, wallMs: 9100, requestBytes: 1000, responseBytes: 500, promptBytes: 900, rates: "2026-12-04" } as const;

export function makeCall(n: number, overrides: Partial<ModelCallEvent> = {}): ModelCallEvent {
  return {
    ...common,
    ...times,
    ...callFields,
    eventId: guid(n),
    kind: "model-call",
    jobId: guid(901),
    route: "act",
    task: "map-submission",
    model: "@cf/zai-org/glm-5.3",
    outcome: "ok",
    promptTokens: 1000,
    completionTokens: 200,
    neurons: 100000,
    ...overrides,
  };
}

export function makeConversion(n: number, overrides: Partial<ConversionEvent> = {}): ConversionEvent {
  return {
    ...common,
    ...times,
    ...callFields,
    eventId: guid(n),
    kind: "conversion",
    jobId: guid(901),
    route: "convert",
    task: "convert",
    model: "toMarkdown",
    outcome: "ok",
    ...overrides,
  };
}

export function makeSummary(n: number, overrides: Partial<JobSummaryEvent> = {}): JobSummaryEvent {
  return {
    ...common,
    startedAt: "2026-12-10T10:05:00.000Z",
    endedAt: "2026-12-10T10:05:00.000Z",
    eventId: guid(n),
    kind: "job-summary",
    jobId: guid(901),
    outcome: "confirmed",
    browserMs: 60000,
    browserEvents: 1,
    ...overrides,
  };
}

export type ArdenRow = Record<string, unknown> & { startDate: string; correlationId: string; siteId: number };

// The search row that Arden gives back for a usage event.
export function usageRow(event: UsageEvent): ArdenRow {
  const record = toArdenRecord(event, { newGuid: () => guid(999999), summaryStatus: 200 });
  if (record === null) throw new Error("The event gives no record.");
  const { startDateTime, endDateTime, ...rest } = record;
  return { ...rest, startDate: startDateTime, endDate: endDateTime };
}

// The search row of one Core call of a job.
export function coreRow(n: number, jobId: string, overrides: Record<string, unknown> = {}): ArdenRow {
  return {
    messageId: guid(n),
    correlationId: jobId,
    siteId: 100,
    userId: 7,
    requestMethod: "GET",
    requestPath: "/schemes/55",
    responseStatusCode: 200,
    startDate: "2026-12-10T10:01:00.000Z",
    endDate: "2026-12-10T10:01:00.250Z",
    ...overrides,
  };
}

export type SearchBody = { StartDate: string; EndDate: string; Skip: number; Filters: { Key: string; Operator: string; Value: string | number }[] };

export function searchBody(init: RequestInit): SearchBody {
  return JSON.parse(String(init.body)) as SearchBody;
}

export function isCoreSearch(body: SearchBody): boolean {
  return body.Filters.some((filter) => filter.Key === "CorrelationId");
}

export function searchPage(items: unknown[], total = items.length): Response {
  return json(200, { skip: 0, size: 100, totalItemCount: total, items });
}

// The Arden search over fixed rows, with the date, site, and correlation id filters of the page.
export function fakeArden(usage: readonly ArdenRow[], core: readonly ArdenRow[] = []): FetchHandler {
  return (_url, init) => {
    const body = searchBody(init);
    const inPeriod = (row: ArdenRow) => row.startDate >= body.StartDate && row.startDate <= body.EndDate;
    const ids = body.Filters.filter((filter) => filter.Key === "CorrelationId").map((filter) => filter.Value);
    const site = body.Filters.find((filter) => filter.Key === "SiteId")?.Value;
    if (ids.length > 0) return searchPage(core.filter((row) => inPeriod(row) && ids.includes(row.correlationId)));
    return searchPage(usage.filter((row) => inPeriod(row) && (site === undefined || row.siteId === site)));
  };
}

// A session that a test can end or replace.
export function usageSession(options: { accessGroup?: string; environment?: EnvironmentName } = {}): Session {
  const { accessGroup = "AdmSuperUsers", environment = "dev" } = options;
  const state = openSession({ mode: "cookie", environment, accountId: 7, userId: 42, accessGroup });
  const session: Session = {
    identity: state.identity,
    current: state.current,
    assertCurrent: (seen) => {
      if (state.current() !== seen) throw new StaleSessionError();
    },
    signOut: state.end,
  };
  bindToken(session, () => "t-1");
  return session;
}
