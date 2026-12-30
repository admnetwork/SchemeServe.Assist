import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { toArdenRecord } from "../domain/usage/arden-record";
import type { ConversionEvent } from "../domain/usage/event";
import { createApiClient } from "./api";
import { JOB_GROUP_SIZE, searchCoreRecords, searchUsage } from "./logs";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Synthetic values only.
const JOB_ID = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const DAY = { from: "2026-12-04", to: "2026-12-04" };

type Row = Record<string, unknown>;
type SearchBody = { StartDate: string; EndDate: string; Skip: number; Size: number; SortDirection: string; Filters: Row[] };

function guid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function makeSession(environment: "dev" | "live"): Session {
  const { identity } = openSession({ mode: "cookie", environment, accountId: 7, userId: 42 });
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

function client(handler: FetchHandler, environment: "dev" | "live" = "dev") {
  const fake = fakeFetch(handler);
  return { api: createApiClient(makeSession(environment), { fetch: fake.fetch }), fake };
}

// A session of the own login. Each refresh gives the next token.
function refreshingClient(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  let token = 1;
  const session: Session = {
    ...makeSession("dev"),
    refresh: async () => {
      token += 1;
      return true;
    },
  };
  bindToken(session, () => `t-${token}`);
  return { api: createApiClient(session, { fetch: fake.fetch }), fake };
}

function bodyOf(init: RequestInit): SearchBody {
  return JSON.parse(String(init.body)) as SearchBody;
}

function makeEvent(n: number): ConversionEvent {
  return {
    v: 1,
    eventId: guid(n),
    startedAt: "2026-12-04T10:14:21.070Z",
    endedAt: "2026-12-04T10:14:22.120Z",
    environment: "dev",
    siteId: 1234,
    userId: 5678,
    host: "example.dev.schemeserve.com",
    workflow: "ingestion",
    kind: "conversion",
    jobId: JOB_ID,
    browserInputKind: "docx",
    browserInputBytes: 88000,
    route: "convert",
    task: "convert",
    status: 200,
    model: "toMarkdown",
    outcome: "ok",
    durationMs: 900,
    wallMs: 1000,
    requestBytes: 88000,
    responseBytes: 4000,
    promptBytes: 0,
    rates: "2026-12-04",
    fileBytes: 88000,
    fileKind: "docx",
    textChars: 3900,
  };
}

// The search row that Arden gives for a record (SchemeServe.LogsApi/Models/ArdenLogOutput.cs:8-52).
function usageRow(n: number): Row {
  const { startDateTime, endDateTime, ...rest } = toArdenRecord(makeEvent(n), { newGuid: () => guid(0) });
  return { ...rest, startDate: startDateTime, endDate: endDateTime, modifiedDate: null, responseTime: 1050 };
}

function coreRow(n: number, overrides: Row = {}): Row {
  return {
    startDate: "2026-12-04T10:14:21.0701234Z",
    messageId: guid(n),
    correlationId: JOB_ID,
    isAdmEndpoint: false,
    siteId: 1234,
    userId: 5678,
    viewId: null,
    requestMethod: "GET",
    requestIpAddress: "SECRET-ip",
    origin: "SECRET-origin",
    requestHost: "SECRET-host",
    requestPath: "/schemes/12",
    requestParameters: { q: "SECRET-parameter" },
    jwtPermissions: { p: "SECRET-permission" },
    requestHeaders: { h: "SECRET-header" },
    requestBody: { b: "SECRET-body" },
    responseStatusCode: 200,
    responseHeaders: { h: "SECRET-header" },
    responseBody: { b: "SECRET-body" },
    responseTime: 50,
    status: null,
    result: "SECRET-result",
    modifiedDate: null,
    endDate: "2026-12-04T10:14:21.12Z",
    ...overrides,
  };
}

// The PagedList of Core (SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20).
function page(items: unknown[], totalItemCount: number): Response {
  return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount, items });
}

// Core with a LIMIT and an OFFSET. An empty page has a total of 0, because the total is a column of the first row
// (SchemeServe.LogsApi/DAL/ArdenDb.cs:168-169).
function paged(rows: unknown[]): FetchHandler {
  return (_url, init) => {
    const { Skip, Size } = bodyOf(init);
    const items = rows.slice(Skip, Skip + Size);
    return page(items, items.length === 0 ? 0 : rows.length);
  };
}

function rowsUpTo(count: number, make: (n: number) => Row): Row[] {
  return Array.from({ length: count }, (_, index) => make(index + 1));
}

describe("searchUsage", () => {
  it("sends one POST to the search with the path filter and the whole UTC day", async () => {
    const { api, fake } = client(() => page([], 0));
    expect(await searchUsage(api, DAY)).toEqual({ ok: true, rows: [], unmatched: 0, gaps: [] });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe("https://api.dev.schemeserve.com/logs/search/adm");
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    expect(bodyOf(call!.init)).toEqual({
      StartDate: "2026-12-04T00:00:00.000Z",
      EndDate: "2026-12-04T23:59:59.999999Z",
      Filters: [{ Key: "RequestPath", Operator: "StartsWith", Value: "/apps/assist/usage/" }],
      Skip: 0,
      Size: 100,
      SortDirection: "ASC",
    });
  });

  it("adds the site as a number", async () => {
    const { api, fake } = client(() => page([], 0));
    await searchUsage(api, { ...DAY, siteId: 1234 });
    expect(bodyOf(fake.calls[0]!.init).Filters).toEqual([
      { Key: "RequestPath", Operator: "StartsWith", Value: "/apps/assist/usage/" },
      { Key: "SiteId", Operator: "Equals", Value: 1234 },
    ]);
  });

  it("works on live", async () => {
    const { api, fake } = client(() => page([usageRow(1)], 1), "live");
    expect(await searchUsage(api, DAY)).toMatchObject({ ok: true, rows: [makeEvent(1)] });
    expect(fake.calls[0]!.url).toBe("https://api.schemeserve.com/logs/search/adm");
  });

  it("reads one day for each call, across the end of a month", async () => {
    const { api, fake } = client(() => page([], 0));
    await searchUsage(api, { from: "2028-02-28", to: "2028-03-01" });
    expect(fake.calls.map((call) => bodyOf(call.init).StartDate.slice(0, 10))).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(fake.calls.map((call) => bodyOf(call.init).EndDate.slice(0, 10))).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });

  it("takes every row of a reply without paging in one call", async () => {
    const { api, fake } = client(() => page(rowsUpTo(230, usageRow), 230));
    const read = await searchUsage(api, DAY);
    expect(read).toEqual({ ok: true, rows: rowsUpTo(230, makeEvent), unmatched: 0, gaps: [] });
    expect(fake.calls).toHaveLength(1);
  });

  it("reads on with Skip when Core pages the reply", async () => {
    const { api, fake } = client(paged(rowsUpTo(230, usageRow)));
    const read = await searchUsage(api, DAY);
    expect(read).toEqual({ ok: true, rows: rowsUpTo(230, makeEvent), unmatched: 0, gaps: [] });
    expect(fake.calls.map((call) => bodyOf(call.init).Skip)).toEqual([0, 100, 200]);
  });

  it("counts a row that does not match the schema and leaves it out", async () => {
    const bad = [{ ...usageRow(2), requestParameters: { v: "1", extra: "x" } }, null, "text", {}];
    const { api } = client(() => page([usageRow(1), ...bad, usageRow(3)], 6));
    expect(await searchUsage(api, DAY)).toEqual({ ok: true, rows: [makeEvent(1), makeEvent(3)], unmatched: 4, gaps: [] });
  });

  it("counts the rows that do not match in the Skip", async () => {
    const rows: unknown[] = [...Array.from({ length: 100 }, () => ({})), usageRow(1)];
    const { api, fake } = client(paged(rows));
    expect(await searchUsage(api, DAY)).toEqual({ ok: true, rows: [makeEvent(1)], unmatched: 100, gaps: [] });
    expect(fake.calls).toHaveLength(2);
  });

  it("stops at an empty page and reports the gap", async () => {
    const { api, fake } = client((_url, init) => (bodyOf(init).Skip === 0 ? page([usageRow(1)], 3) : page([], 0)));
    expect(await searchUsage(api, DAY)).toEqual({
      ok: true,
      rows: [makeEvent(1)],
      unmatched: 0,
      gaps: [{ ...DAY, reason: "empty-page", received: 1, total: 3 }],
    });
    expect(fake.calls).toHaveLength(2);
  });

  it("stops at a repeated page, keeps each row once, and reports the gap", async () => {
    const { api, fake } = client(() => page([usageRow(1), usageRow(2)], 5));
    expect(await searchUsage(api, DAY)).toEqual({
      ok: true,
      rows: [makeEvent(1), makeEvent(2)],
      unmatched: 0,
      gaps: [{ ...DAY, reason: "repeated-row", received: 2, total: 5 }],
    });
    expect(fake.calls).toHaveLength(2);
  });

  it("ends when a repeated page holds only rows that do not match", async () => {
    const { api, fake } = client(() => page([{}, {}], 5));
    expect(await searchUsage(api, DAY)).toMatchObject({ ok: true, rows: [], gaps: [{ reason: "total-mismatch" }] });
    expect(fake.calls).toHaveLength(3);
  });

  it("stops when the total changes between pages, and keeps the rows of that page", async () => {
    let n = 0;
    const { api, fake } = client(() => {
      n += 1;
      return page([usageRow(n)], 2 + n);
    });
    expect(await searchUsage(api, DAY)).toEqual({
      ok: true,
      rows: [makeEvent(1), makeEvent(2)],
      unmatched: 0,
      gaps: [{ ...DAY, reason: "total-mismatch", received: 2, total: 4 }],
    });
    expect(fake.calls).toHaveLength(2);
  });

  it("reports a gap for its own day and reads the other days", async () => {
    const { api } = client((_url, init) => {
      const body = bodyOf(init);
      if (body.StartDate.startsWith("2026-12-05")) return page([usageRow(2)], 1);
      return body.Skip === 0 ? page([usageRow(1)], 2) : page([], 0);
    });
    expect(await searchUsage(api, { from: "2026-12-04", to: "2026-12-05" })).toEqual({
      ok: true,
      rows: [makeEvent(1), makeEvent(2)],
      unmatched: 0,
      gaps: [{ ...DAY, reason: "empty-page", received: 1, total: 2 }],
    });
  });

  it("reports an empty first page with a total above 0 as a gap, and ends", async () => {
    const { api, fake } = client(() => page([], 3));
    expect(await searchUsage(api, DAY)).toEqual({
      ok: true,
      rows: [],
      unmatched: 0,
      gaps: [{ ...DAY, reason: "empty-page", received: 0, total: 3 }],
    });
    expect(fake.calls).toHaveLength(2);
  });

  // The client does not send a POST again after a 401. The search writes nothing, so logs.ts sends it once more.
  it("sends a search once more after a 401 and a good refresh, and gives all the rows", async () => {
    const { api, fake } = refreshingClient((_url, init) => {
      const day = Number(bodyOf(init).StartDate.slice(8, 10));
      if (day === 5 && header(init, "authorization") === "Bearer t-1") return json(401, {});
      return page([usageRow(day)], 1);
    });
    expect(await searchUsage(api, { from: "2026-12-04", to: "2026-12-06" })).toEqual({
      ok: true,
      rows: [makeEvent(4), makeEvent(5), makeEvent(6)],
      unmatched: 0,
      gaps: [],
    });
    expect(fake.calls.map((call) => header(call.init, "authorization"))).toEqual(["Bearer t-1", "Bearer t-1", "Bearer t-2", "Bearer t-2"]);
    expect(fake.calls[2]!.init.body).toBe(fake.calls[1]!.init.body);
  });

  it("gives the failure when the second send also gets a 401", async () => {
    const { api, fake } = refreshingClient(() => json(401, {}));
    expect(await searchUsage(api, DAY)).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
    expect(fake.calls).toHaveLength(2);
  });

  it("does not send a search once more when the caller no longer needs the rows", async () => {
    const { api, fake } = refreshingClient(() => json(401, {}));
    expect(await searchUsage(api, DAY, () => fake.calls.length < 1)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toHaveLength(1);
  });

  it("reads the parts of a day after a server fault, with each row one time", async () => {
    const { api, fake } = client((_url, init) => {
      const { StartDate, EndDate, Skip } = bodyOf(init);
      const hours = Number(EndDate.slice(11, 13)) - Number(StartDate.slice(11, 13)) + 1;
      // A whole day fails on its second page, so the rows of its first page must not count twice.
      if (hours === 24) return Skip === 0 ? page([usageRow(1)], 2) : json(500, {});
      return StartDate.slice(11, 13) === "06" ? page([usageRow(1), usageRow(2)], 2) : page([], 0);
    });
    expect(await searchUsage(api, DAY)).toMatchObject({ ok: true, rows: { length: 2 }, unmatched: 0, gaps: [] });
    expect(fake.calls.slice(2).map(({ init }) => [bodyOf(init).StartDate, bodyOf(init).EndDate].map((time) => time.slice(11)))).toEqual([
      ["00:00:00.000Z", "05:59:59.999999Z"],
      ["06:00:00.000Z", "11:59:59.999999Z"],
      ["12:00:00.000Z", "17:59:59.999999Z"],
      ["18:00:00.000Z", "23:59:59.999999Z"],
    ]);
  });

  it("names the hour that Core cannot read, and gives the other hours", async () => {
    const { api } = client((_url, init) => {
      const { StartDate, EndDate } = bodyOf(init);
      const [first, last] = [StartDate, EndDate].map((time) => Number(time.slice(11, 13))) as [number, number];
      return first <= 8 && last >= 8 ? json(500, {}) : page(first === 7 ? [usageRow(1)] : [], first === 7 ? 1 : 0);
    });
    expect(await searchUsage(api, DAY)).toEqual({
      ok: true,
      rows: [expect.anything()],
      unmatched: 0,
      gaps: [{ ...DAY, hours: { from: 8, to: 9 }, reason: "not-read", received: 0, total: 0 }],
    });
  });

  it("reads on after two failed hours when another search passed", async () => {
    const { api } = client((_url, init) => {
      const { StartDate, EndDate } = bodyOf(init);
      const [first, last] = [StartDate, EndDate].map((time) => Number(time.slice(11, 13))) as [number, number];
      if ([8, 15].some((hour) => first <= hour && last >= hour)) return json(500, {});
      return page(first === 16 ? [usageRow(1)] : [], first === 16 ? 1 : 0);
    });
    expect(await searchUsage(api, DAY)).toMatchObject({ ok: true, rows: { length: 1 }, gaps: [{ hours: { from: 8, to: 9 } }, { hours: { from: 15, to: 16 } }] });
  });

  it("stops after 4 calls when each search fails", async () => {
    const { api, fake } = client(() => json(500, {}));
    expect(await searchUsage(api, DAY)).toEqual({ ok: false, kind: "http", status: 500 });
    expect(fake.calls).toHaveLength(4);
  });

  it("gives the failure of a call, and no part of the period", async () => {
    const { api, fake } = client((_url, init) =>
      bodyOf(init).StartDate.startsWith("2026-12-04") ? page([usageRow(1)], 1) : json(403, { message: "SECRET" }),
    );
    expect(await searchUsage(api, { from: "2026-12-04", to: "2026-12-06" })).toEqual({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(2);
  });

  it.each([null, [], {}, { items: [] }, { items: {}, totalItemCount: 0 }, { items: [], totalItemCount: -1 }, { items: [], totalItemCount: "1" }])(
    "gives bad-json for the reply %j",
    async (reply) => {
      const { api } = client(() => json(200, reply));
      expect(await searchUsage(api, DAY)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    },
  );

  it.each([
    { from: "2026-12-05", to: "2026-12-04" },
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "2026-12-04T00:00:00Z", to: "2026-12-04" },
    { from: "", to: "2026-12-04" },
    { ...DAY, siteId: 0 },
    { ...DAY, siteId: 1.5 },
    { ...DAY, siteId: 2_147_483_648 },
  ])("sends no call for the query %j", async (query) => {
    const { api, fake } = client(() => page([], 0));
    expect(await searchUsage(api, query)).toEqual({ ok: false, kind: "bad-query" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends no further call when the caller no longer needs the rows", async () => {
    const { api, fake } = client(() => page([usageRow(1)], 3));
    expect(await searchUsage(api, DAY, () => fake.calls.length < 1)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("searchCoreRecords", () => {
  const query = { ...DAY, jobIds: [JOB_ID] };

  it("filters by each job id, the dates, and a path that is not a usage path", async () => {
    const { api, fake } = client(() => page([], 0));
    await searchCoreRecords(api, { from: "2026-12-04", to: "2026-12-06", jobIds: [JOB_ID, guid(2)] });
    expect(fake.calls).toHaveLength(1);
    expect(bodyOf(fake.calls[0]!.init)).toEqual({
      StartDate: "2026-12-04T00:00:00.000Z",
      EndDate: "2026-12-06T23:59:59.999999Z",
      Filters: [
        { Key: "CorrelationId", Operator: "Equals", Value: JOB_ID },
        { Key: "CorrelationId", Operator: "Equals", Value: guid(2) },
        { Key: "RequestPath", Operator: "NotContains", Value: "/apps/assist/usage/" },
      ],
      Skip: 0,
      Size: 100,
      SortDirection: "ASC",
    });
  });

  it("keeps only the fields of CoreRecord", async () => {
    const { api } = client(() => page([coreRow(1)], 1));
    const read = await searchCoreRecords(api, query);
    expect(read).toEqual({
      ok: true,
      rows: [
        {
          messageId: guid(1),
          correlationId: JOB_ID,
          siteId: 1234,
          userId: 5678,
          method: "GET",
          path: "/schemes/12",
          statusCode: 200,
          startedAt: "2026-12-04T10:14:21.070Z",
          endedAt: "2026-12-04T10:14:21.120Z",
        },
      ],
      unmatched: 0,
      gaps: [],
    });
    expect(JSON.stringify(read)).not.toContain("SECRET");
  });

  it("drops a query string from the path", async () => {
    const { api } = client(() => page([coreRow(1, { requestPath: "/cases/?name=SECRET" })], 1));
    const read = await searchCoreRecords(api, query);
    expect(read).toMatchObject({ rows: [{ path: "/cases/" }] });
    expect(JSON.stringify(read)).not.toContain("SECRET");
  });

  it.each<Row>([
    { messageId: "SECRET" },
    { correlationId: null },
    { siteId: "1234" },
    { userId: 1.5 },
    { requestMethod: null },
    { requestPath: null },
    { responseStatusCode: "200" },
    { startDate: "2026-12-04T10:14:21" },
    { endDate: null },
  ])("counts a record with %j and leaves it out, with none of its content", async (overrides) => {
    const { api } = client(() => page([coreRow(1, overrides), coreRow(2)], 2));
    const read = await searchCoreRecords(api, query);
    expect(read).toMatchObject({ ok: true, rows: [{ messageId: guid(2) }], unmatched: 1, gaps: [] });
    expect(JSON.stringify(read)).not.toContain("SECRET");
  });

  // The key of a row in Arden is its start and its message id (SchemeServe.LogsApi/Models/ArdenLogDb.cs:10-13).
  it("keeps two records with one message id and different starts", async () => {
    const later = coreRow(1, { startDate: "2026-12-04T10:14:21.0801234Z" });
    const { api } = client(() => page([coreRow(1), later], 2));
    expect(await searchCoreRecords(api, query)).toMatchObject({
      ok: true,
      rows: [
        { messageId: guid(1), startedAt: "2026-12-04T10:14:21.070Z" },
        { messageId: guid(1), startedAt: "2026-12-04T10:14:21.080Z" },
      ],
      unmatched: 0,
      gaps: [],
    });
  });

  it("splits a large list of ids into groups, with each id once", async () => {
    const jobIds = Array.from({ length: JOB_GROUP_SIZE + 1 }, (_, index) => guid(index + 1));
    const { api, fake } = client(() => page([], 0));
    await searchCoreRecords(api, { ...DAY, jobIds: [...jobIds, JOB_ID.toUpperCase(), JOB_ID] });
    const groups = fake.calls.map((call) =>
      bodyOf(call.init)
        .Filters.filter((filter) => filter.Key === "CorrelationId")
        .map((filter) => filter.Value),
    );
    expect(groups).toEqual([jobIds.slice(0, JOB_GROUP_SIZE), [guid(JOB_GROUP_SIZE + 1), JOB_ID]]);
  });

  it("reads on with Skip, and names the jobs of a gap", async () => {
    const rows = rowsUpTo(150, coreRow);
    const full = client(paged(rows));
    expect(await searchCoreRecords(full.api, query)).toMatchObject({ ok: true, rows: { length: 150 }, gaps: [] });

    const short = client((_url, init) => (bodyOf(init).Skip === 0 ? page([coreRow(1)], 2) : page([], 0)));
    expect(await searchCoreRecords(short.api, query)).toMatchObject({
      ok: true,
      rows: { length: 1 },
      gaps: [{ ...DAY, jobIds: [JOB_ID], reason: "empty-page", received: 1, total: 2 }],
    });
  });

  // With no CorrelationId filter, Core gives the records of every caller.
  it("sends no call for an empty list of ids", async () => {
    const { api, fake } = client(() => page([coreRow(1)], 1));
    expect(await searchCoreRecords(api, { ...DAY, jobIds: [] })).toEqual({ ok: true, rows: [], unmatched: 0, gaps: [] });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    { ...DAY, jobIds: [JOB_ID, "none"] },
    { from: "2026-12-05", to: "2026-12-04", jobIds: [JOB_ID] },
  ])("sends no call for the query %j", async (bad) => {
    const { api, fake } = client(() => page([], 0));
    expect(await searchCoreRecords(api, bad)).toEqual({ ok: false, kind: "bad-query" });
    expect(fake.calls).toHaveLength(0);
  });

  it("puts no part of a reply in a failure", async () => {
    const http = client(() => json(400, { message: "SECRET" }));
    expect(await searchCoreRecords(http.api, query)).toEqual({ ok: false, kind: "http", status: 400 });
    const shape = client(() => json(200, { items: "SECRET", totalItemCount: 1 }));
    expect(await searchCoreRecords(shape.api, query)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });
});
