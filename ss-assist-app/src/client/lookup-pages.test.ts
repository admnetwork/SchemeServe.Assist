import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { readLookupListPage, readLookupPage, VIEW_PAGE_SIZE } from "./data-lookups";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Task 9af: the source viewers read one page of a data lookup, or one page of the lookup list, on demand.
// All names and values are synthetic.

const DEV = "https://api.dev.schemeserve.com";

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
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

function client(handler: FetchHandler): { api: ApiClient; calls: { url: string; init: RequestInit }[] } {
  const fake = fakeFetch(handler);
  return { api: createApiClient(devSession(), { fetch: fake.fetch }), calls: fake.calls };
}

// One page of a lookup in the shape of DataLookup.cs:57-77: columns as DbColumnData, rows as Row.
function lookupBody(id: number, skip: number, count: number, rowCount: number) {
  return {
    dataLookupId: id,
    displayName: "Synthetic lookup",
    organiseDirectory: null,
    rowCount,
    columns: [
      { position: 2, name: "Name", dataType: "varchar" },
      { position: 1, name: "Code", dataType: "varchar" },
    ],
    rows: Array.from({ length: count }, (_value, index) => ({ rowNumber: skip + index + 1, items: [`C${skip + index + 1}`, `Name ${skip + index + 1}`] })),
  };
}

describe("readLookupPage", () => {
  it("always sends Skip and Size, and gives the columns in position order, the rows, and the row count", async () => {
    const { api, calls } = client((url) => {
      const skip = Number(new URL(url).searchParams.get("Skip"));
      return json(200, lookupBody(12, skip, 50, 120));
    });
    const first = await readLookupPage(api, 12, 0);
    const next = await readLookupPage(api, 12, 50);
    expect(calls.map((call) => call.url)).toEqual([
      `${DEV}/datalookups/12?Skip=0&Size=${VIEW_PAGE_SIZE}&SortDirection=ASC`,
      `${DEV}/datalookups/12?Skip=50&Size=${VIEW_PAGE_SIZE}&SortDirection=ASC`,
    ]);
    expect(calls.every((call) => call.init.method === "GET")).toBe(true);
    if (!first.ok || !next.ok) throw new Error("The pages do not read.");
    expect(VIEW_PAGE_SIZE).toBe(50);
    expect(first.data.columns).toEqual(["Code", "Name"]);
    expect(first.data.rowCount).toBe(120);
    expect(first.data.rows).toHaveLength(50);
    expect(first.data.rows[0]).toEqual(["C1", "Name 1"]);
    expect(next.data.rows[0]).toEqual(["C51", "Name 51"]);
  });

  it("names a column with no name by its position, and reads a missing row count as 0", async () => {
    const { api } = client(() => json(200, { dataLookupId: 3, columns: [{ position: 1, name: null }], rows: [] }));
    const result = await readLookupPage(api, 3, 0);
    if (!result.ok) throw new Error("The page does not read.");
    expect(result.data.columns).toEqual(["Column 1"]);
    expect(result.data.rowCount).toBe(0);
  });

  it("refuses an id that is not a whole number, and a body of another lookup, with no guess", async () => {
    const { api, calls } = client(() => json(200, lookupBody(99, 0, 1, 1)));
    expect(await readLookupPage(api, 0, 0)).toEqual({ ok: false, kind: "bad-id" });
    expect(calls).toHaveLength(0);
    const other = await readLookupPage(api, 12, 0);
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.kind).toBe("bad-json");
  });

  it("gives the failure of the read", async () => {
    const { api } = client(() => json(500, {}));
    const result = await readLookupPage(api, 12, 0);
    expect(result).toMatchObject({ ok: false, kind: "http", status: 500 });
  });
});

describe("readLookupListPage", () => {
  it("reads one page of the lookup list, ascending by id, and keeps the id and the name only", async () => {
    const { api, calls } = client(() =>
      json(200, {
        skip: 0,
        size: 50,
        totalItemCount: 75,
        items: [
          { dataLookupId: 4, displayName: "Synthetic list A", rowCount: 9, columnNames: ["Code"] },
          { dataLookupId: 5, displayName: null, rowCount: 1, columnNames: ["Code"] },
        ],
      }),
    );
    const result = await readLookupListPage(api, 0);
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/datalookups/?Skip=0&Size=${VIEW_PAGE_SIZE}&SortBy=DataLookupId&SortDirection=ASC`]);
    if (!result.ok) throw new Error("The page does not read.");
    expect(result.data).toEqual({
      items: [
        { dataLookupId: 4, displayName: "Synthetic list A" },
        { dataLookupId: 5, displayName: "" },
      ],
      total: 75,
    });
  });
});
