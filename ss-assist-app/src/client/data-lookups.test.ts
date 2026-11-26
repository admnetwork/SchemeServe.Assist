import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { LOOKUP_PAGE_SIZE, listDataLookups } from "./data-lookups";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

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

// A synthetic list item in the camelCase shape of DataLookupListItem.cs:10-41. It has the row count and the column
// names, which Assist must not keep.
function item(dataLookupId: number, displayName: string | null = `Synthetic lookup ${dataLookupId}`) {
  return {
    dataLookupId,
    displayName,
    organiseDirectory: "Test",
    rowCount: 10,
    accountId: 7,
    masterAccountId: 7,
    matchType: 0,
    columnNames: ["Code", "Name"],
    createdByIp: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
  };
}

function items(from: number, count: number) {
  return Array.from({ length: count }, (_value, index) => item(from + index));
}

// A PagedList in the shape that Core sends. PagedList.cs:15-20.
function page(skip: number, list: unknown[], totalItemCount: number) {
  return { skip, size: LOOKUP_PAGE_SIZE, sortBy: null, sortDirection: "DESC", totalItemCount, items: list };
}

function skipOf(url: string): number {
  return Number(new URL(url).searchParams.get("Skip"));
}

// The client, and a guard that fails the test if any method other than get is used.
function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

describe("listDataLookups", () => {
  it("reads every page with GET on the list route, and keeps only the id and the name of each lookup", async () => {
    const all = items(1, 250);
    const { api, fake } = client((url) => {
      const skip = skipOf(url);
      return json(200, page(skip, all.slice(skip, skip + LOOKUP_PAGE_SIZE), all.length));
    });
    const result = await listDataLookups(api);
    if (!result.ok) throw new Error("The list does not load.");
    expect(result.data).toHaveLength(250);
    expect(result.data[0]).toEqual({ dataLookupId: 1, displayName: "Synthetic lookup 1" });
    expect(result.data[249]).toEqual({ dataLookupId: 250, displayName: "Synthetic lookup 250" });
    // The last call reads the first page again, to check that the list did not change during the read.
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100, 200, 0]);
    for (const call of fake.calls) {
      const url = new URL(call.url);
      // The list route only. No call reads a lookup by id, so no row and no column is read.
      expect(url.origin + url.pathname).toBe(`${DEV}/datalookups/`);
      expect(url.searchParams.get("Size")).toBe(String(LOOKUP_PAGE_SIZE));
      // Ascending by id, so a lookup that is made during the read goes to the end and does not move a later page.
      expect(url.searchParams.get("SortBy")).toBe("DataLookupId");
      expect(url.searchParams.get("SortDirection")).toBe("ASC");
      expect(call.init.method).toBe("GET");
    }
  });

  it("uses the largest page that Core gives", () => {
    // PageOptions.cs:25.
    expect(LOOKUP_PAGE_SIZE).toBe(100);
  });

  it("reads one page when the account has no lookups", async () => {
    const { api, fake } = client(() => json(200, page(0, [], 0)));
    expect(await listDataLookups(api)).toEqual({ ok: true, status: 200, data: [] });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives an empty name for a lookup with a null name", async () => {
    const { api } = client(() => json(200, page(0, [item(5, null)], 1)));
    expect(await listDataLookups(api)).toEqual({ ok: true, status: 200, data: [{ dataLookupId: 5, displayName: "" }] });
  });

  it.each<[string, unknown]>([
    ["a list in place of a page", []],
    ["a page with no items", { totalItemCount: 1 }],
    ["a page with no total", { items: [item(1)] }],
    ["a total that is not a whole number", page(0, [item(1)], 1.5)],
    ["a negative total", page(0, [], -1)],
    ["an item with no id", page(0, [{ displayName: "No id" }], 1)],
    ["an item with an id that is not a whole number above 0", page(0, [item(0)], 1)],
    ["an item with an id as text", page(0, [{ ...item(1), dataLookupId: "1" }], 1)],
    ["an item with a name that is not text", page(0, [{ ...item(1), displayName: 5 }], 1)],
    ["an item that is not an object", page(0, [null], 1)],
  ])("refuses %s as bad-json and keeps no lookup", async (_name, body) => {
    const { api } = client(() => json(200, body));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("refuses a bad second page, and keeps none of the first page", async () => {
    const { api, fake } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, { items: "bad" })));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    expect(fake.calls).toHaveLength(2);
  });

  it("gives incomplete for a page with fewer items than the total needs", async () => {
    const { api, fake } = client(() => json(200, page(0, items(1, 40), 150)));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives incomplete for a page with more items than the total allows", async () => {
    const { api } = client(() => json(200, page(0, items(1, 3), 2)));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives incomplete when the total changes between pages", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, page(100, items(101, 51), 151))));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives incomplete when a lookup id comes twice, because the pages moved", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, page(100, items(51, 50), 150))));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives the failure of a page that Core refuses", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(403, {})));
    expect(await listDataLookups(api)).toEqual({ ok: false, kind: "http", status: 403 });
  });
});
