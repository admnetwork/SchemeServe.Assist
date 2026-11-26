import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { MAX_PAGE_SIZE, readAllPages } from "./paged-list";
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

type Item = { id: number };

function items(from: number, count: number): Item[] {
  return Array.from({ length: count }, (_value, index) => ({ id: from + index }));
}

// A PagedList in the shape that Core sends. PagedList.cs:15-20.
function page(skip: number, list: unknown[], totalItemCount: number) {
  return { skip, size: MAX_PAGE_SIZE, sortBy: "Id", sortDirection: "ASC", totalItemCount, items: list };
}

function skipOf(url: string): number {
  return Number(new URL(url).searchParams.get("Skip"));
}

function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

function read(api: ApiClient, isCurrent?: () => boolean) {
  return readAllPages<Item>(api, {
    path: (skip) => `/things?Skip=${skip}&Size=${MAX_PAGE_SIZE}`,
    toItem: (value) => (typeof value === "object" && value !== null && typeof (value as Item).id === "number" ? { id: (value as Item).id } : undefined),
    idOf: (item) => item.id,
    isCurrent,
  });
}

// Each first-page read gets the next list from firsts. The second page is fixed.
function twoPages(firsts: { list: Item[]; total: number }[]) {
  let index = 0;
  return client((url) => {
    if (skipOf(url) === 100) return json(200, page(100, items(101, 20), 120));
    const first = firsts[Math.min(index, firsts.length - 1)];
    index += 1;
    return json(200, page(0, first.list, first.total));
  });
}

describe("readAllPages", () => {
  it("uses the largest page that Core gives", () => {
    // PageOptions.cs:25.
    expect(MAX_PAGE_SIZE).toBe(100);
  });

  it("does not read the first page again when the list has one page", async () => {
    const { api, fake } = client(() => json(200, page(0, items(1, 100), 100)));
    const result = await read(api);
    expect(result.ok && result.data.length).toBe(100);
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0]);
    expect(new URL(fake.calls[0].url).pathname).toBe("/things/");
    expect(fake.calls[0].url.startsWith(DEV)).toBe(true);
  });

  it("reads the first page again at the end of a read of more than one page, and gives the list when it is the same", async () => {
    const { api, fake } = twoPages([{ list: items(1, 100), total: 120 }]);
    const result = await read(api);
    expect(result.ok && result.data.map((item) => item.id)).toEqual(items(1, 120).map((item) => item.id));
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100, 0]);
  });

  it("gives incomplete when the first page holds other ids at the end", async () => {
    const { api } = twoPages([
      { list: items(1, 100), total: 120 },
      { list: [...items(2, 99), { id: 900 }], total: 120 },
    ]);
    expect(await read(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives incomplete when the first page gives another total at the end", async () => {
    const { api } = twoPages([
      { list: items(1, 100), total: 120 },
      { list: items(1, 100), total: 121 },
    ]);
    expect(await read(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives the failure of the second read of the first page", async () => {
    let firstReads = 0;
    const { api } = client((url) => {
      if (skipOf(url) === 100) return json(200, page(100, items(101, 20), 120));
      firstReads += 1;
      return firstReads === 1 ? json(200, page(0, items(1, 100), 120)) : json(500, {});
    });
    expect(await read(api)).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it("sends no call when the caller is not current at the start", async () => {
    const { api, fake } = client(() => json(200, page(0, [], 0)));
    expect(await read(api, () => false)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toEqual([]);
  });

  it("stops before the second read of the first page when the caller is no longer current", async () => {
    let current = true;
    const { api, fake } = client((url) => {
      if (skipOf(url) === 100) {
        current = false;
        return json(200, page(100, items(101, 20), 120));
      }
      return json(200, page(0, items(1, 100), 120));
    });
    expect(await read(api, () => current)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100]);
  });
});
