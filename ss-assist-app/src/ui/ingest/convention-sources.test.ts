import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../client/api";

// Task 9u: the sources of scheme conventions. The local file is read only when the build sets
// VITE_ASSIST_LOCAL_CONVENTIONS to "1". The scheme lookup is off on each environment until Nic switches it on.

type Module = typeof import("./convention-sources");

async function load(flag: string): Promise<Module> {
  vi.stubEnv("VITE_ASSIST_LOCAL_CONVENTIONS", flag);
  vi.resetModules();
  return import("./convention-sources");
}

// An API client that answers GET from a table, and fails each other call.
function fakeApi(table: Record<string, unknown>): ApiClient & { paths: string[] } {
  const paths: string[] = [];
  const fail = () => Promise.resolve({ ok: false as const, kind: "unexpected" as const });
  const get = (path: string) => {
    paths.push(path);
    const key = Object.keys(table).find((item) => path.startsWith(item));
    return Promise.resolve(key === undefined ? { ok: false as const, kind: "not-found" as const, status: 404 } : { ok: true as const, status: 200, data: table[key] });
  };
  return { paths, get, post: fail, put: fail, patch: fail, delete: fail } as unknown as ApiClient & { paths: string[] };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the local file source", () => {
  it("gives no rows when the flag is off", async () => {
    const source = await load("");
    expect(source.LOCAL_CONVENTIONS_ON).toBe(false);
    expect(await source.localConventionSource().rows("labs", 2313)).toBeNull();
    const api = fakeApi({});
    expect(await source.conventionSourceFor(api).rows("labs", 2313)).toBeNull();
    expect(api.paths).toEqual([]);
  });

  it("gives no rows when the flag is any value other than 1", async () => {
    const source = await load("true");
    expect(await source.localConventionSource().rows("labs", 2313)).toBeNull();
  });

  it("gives the rows of dev-conventions/<schemeId>.json when the flag is 1", async () => {
    const source = await load("1");
    const read = await source.conventionSourceFor(fakeApi({})).rows("labs", 2313);
    expect(read?.name).toBe("dev-conventions/2313.json");
    expect(read?.rows.map((row) => row.question)).toContain("2313AgeBuildDB");
    expect(read?.rows).toHaveLength(6);
    // A scheme with no file gives no rows.
    expect(await source.localConventionSource().rows("labs", 71616)).toBeNull();
  });
});

describe("the scheme lookup source", () => {
  const NAME = "AssistConventions 2313";
  const list = { skip: 0, size: 1000, sortBy: "DataLookupId", sortDirection: "ASC", totalItemCount: 2, items: [{ dataLookupId: 9001, displayName: "Other" }, { dataLookupId: 9002, displayName: NAME }] };
  const lookup = {
    dataLookupId: 9002,
    displayName: NAME,
    rowCount: 2,
    rows: [
      { rowNumber: 1, items: ["2313AgeBuildDB", "Post 1850", "no-answer", "Synthetic pattern."] },
      { rowNumber: 2, items: ["CCTVRecord", "No", "no-answer", null] },
    ],
  };

  it("is off on each environment by default and sends no request", async () => {
    const source = await load("");
    const api = fakeApi({ "/datalookups?": list, "/datalookups/9002": lookup });
    expect(source.LOOKUP_CONVENTION_ENVIRONMENTS.size).toBe(0);
    expect(await source.lookupConventionSource(api).rows("labs", 2313)).toBeNull();
    expect(api.paths).toEqual([]);
  });

  it("finds the lookup of the scheme by its name and reads the four columns", async () => {
    const source = await load("");
    const api = fakeApi({ "/datalookups?": list, "/datalookups/9002": lookup });
    const read = await source.lookupConventionSource(api, new Set(["labs"])).rows("labs", 2313);
    expect(read).toEqual({
      name: NAME,
      path: "/datalookups/9002",
      rows: [{ question: "2313AgeBuildDB", value: "Post 1850", condition: "no-answer", basis: "Synthetic pattern." }],
      bad: 1,
    });
    expect(api.paths.every((path) => path.startsWith("/datalookups"))).toBe(true);
    // Another environment stays off.
    expect(await source.lookupConventionSource(api, new Set(["labs"])).rows("beta", 2313)).toBeNull();
  });

  it("gives no rows when no lookup or more than one lookup has the name", async () => {
    const source = await load("");
    const none = fakeApi({ "/datalookups?": { ...list, totalItemCount: 1, items: [list.items[0]] } });
    expect(await source.lookupConventionSource(none, new Set(["labs"])).rows("labs", 2313)).toBeNull();
    const two = fakeApi({ "/datalookups?": { ...list, totalItemCount: 3, items: [...list.items, { dataLookupId: 9003, displayName: NAME }] } });
    expect(await source.lookupConventionSource(two, new Set(["labs"])).rows("labs", 2313)).toBeNull();
  });
});
