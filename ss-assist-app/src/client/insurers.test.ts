import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { INSURER_PAGE_SIZE, listAccountInsurers, listSchemeInsurerRecords, listSchemeInsurers, readInsurerRecord } from "./insurers";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;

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

// A synthetic list item in the camelCase shape of InsurersApi/Models/InsurerListItem.cs:6-16 with InsurerBase
// (Insurer.cs:36-50). Assist keeps only insurerId and name.
function item(insurerId: number, name: string | null = `Synthetic insurer ${insurerId}`) {
  return {
    insurerId,
    masterAccountId: 7,
    name,
    prefix: "SYN",
    policyRefPrefix: "SYN",
    fullname: `Synthetic insurer ${insurerId} Limited`,
    regulator: "Test regulator",
    tradeDeclaration: "Test only",
    logoPath: "logo.png",
    aggregationLogoPath: null,
  };
}

function items(from: number, count: number) {
  return Array.from({ length: count }, (_value, index) => item(from + index));
}

// A PagedList in the shape that Core sends. SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:15-20.
function page(skip: number, list: unknown[], totalItemCount: number) {
  return { skip, size: INSURER_PAGE_SIZE, sortBy: "InsurerId", sortDirection: "ASC", totalItemCount, items: list };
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

describe("listSchemeInsurers", () => {
  it("reads every page with GET, filtered to the scheme, and keeps only the id and the name of each insurer", async () => {
    const all = items(1, 230);
    const { api, fake } = client((url) => {
      const skip = skipOf(url);
      return json(200, page(skip, all.slice(skip, skip + INSURER_PAGE_SIZE), all.length));
    });
    const result = await listSchemeInsurers(api, SCHEME_ID);
    if (!result.ok) throw new Error("The list does not load.");
    expect(result.data).toHaveLength(230);
    expect(result.data[0]).toEqual({ insurerId: 1, name: "Synthetic insurer 1" });
    expect(result.data[229]).toEqual({ insurerId: 230, name: "Synthetic insurer 230" });
    // The last call reads the first page again, to check that the list did not change during the read.
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100, 200, 0]);
    for (const call of fake.calls) {
      const url = new URL(call.url);
      // "insurers" is the root route of the service (RoutePrefixes.cs:48), so the path ends with a slash.
      expect(url.origin + url.pathname).toBe(`${DEV}/insurers/`);
      // InsurerQueryOptions.Schemes (InsurerQueryOptions.cs:9) filters to the scheme's insurers (InsurersDb.cs:69-79).
      expect(url.searchParams.getAll("schemes")).toEqual([String(SCHEME_ID)]);
      expect(url.searchParams.get("Size")).toBe(String(INSURER_PAGE_SIZE));
      // Ascending by id, so an insurer that is added during the read goes to the end and does not move a later page.
      expect(url.searchParams.get("SortBy")).toBe("InsurerId");
      expect(url.searchParams.get("SortDirection")).toBe("ASC");
      expect(call.init.method).toBe("GET");
    }
  });

  it("reads one page when the scheme has no insurers", async () => {
    const { api, fake } = client(() => json(200, page(0, [], 0)));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: true, status: 200, data: [] });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives an empty name for an insurer with a null name", async () => {
    const { api } = client(() => json(200, page(0, [item(5, null)], 1)));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: true, status: 200, data: [{ insurerId: 5, name: "" }] });
  });

  it.each([0, -1, 1.5, 2_147_483_648])("refuses the scheme id %s and sends no call", async (schemeId) => {
    const { api, fake } = client(() => json(200, page(0, [], 0)));
    expect(await listSchemeInsurers(api, schemeId)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["a list in place of a page", []],
    ["a page with no items", { totalItemCount: 1 }],
    ["a page with no total", { items: [item(1)] }],
    ["a total that is not a whole number", page(0, [item(1)], 1.5)],
    ["a negative total", page(0, [], -1)],
    ["an item with no id", page(0, [{ name: "No id" }], 1)],
    ["an item with an id that is not a whole number above 0", page(0, [item(0)], 1)],
    ["an item with an id as text", page(0, [{ ...item(1), insurerId: "1" }], 1)],
    ["an item with a name that is not text", page(0, [{ ...item(1), name: 5 }], 1)],
    ["an item that is not an object", page(0, [null], 1)],
  ])("refuses %s as bad-json and keeps no insurer", async (_name, body) => {
    const { api } = client(() => json(200, body));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("refuses a bad second page, and keeps none of the first page", async () => {
    const { api, fake } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, { items: "bad" })));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    expect(fake.calls).toHaveLength(2);
  });

  it("gives incomplete, not a short list, for a page with fewer items than the total needs", async () => {
    const { api, fake } = client(() => json(200, page(0, items(1, 40), 150)));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives incomplete for a last page that is short", async () => {
    const { api, fake } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, page(100, items(101, 49), 150))));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
    expect(fake.calls).toHaveLength(2);
  });

  it("gives incomplete for a page with more items than the total allows", async () => {
    const { api } = client(() => json(200, page(0, items(1, 3), 2)));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives incomplete when the total changes between pages", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, page(100, items(101, 51), 151))));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives incomplete when an insurer id comes twice, because the pages moved", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(200, page(100, items(51, 50), 150))));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("gives the failure of a page that Core refuses, and keeps none of the first page", async () => {
    const { api } = client((url) => (skipOf(url) === 0 ? json(200, page(0, items(1, 100), 150)) : json(500, {})));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it("gives the failure of a first page that Core refuses", async () => {
    const { api } = client(() => json(403, {}));
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "http", status: 403 });
  });

  it("gives incomplete when the first page holds other insurers at the end of the read", async () => {
    let firstReads = 0;
    const { api, fake } = client((url) => {
      const skip = skipOf(url);
      if (skip === 100) return json(200, page(100, items(101, 50), 150));
      firstReads += 1;
      // An insurer left the first page and another came in, so the total stays the same.
      return json(200, page(0, firstReads === 1 ? items(1, 100) : [...items(2, 99), item(500)], 150));
    });
    expect(await listSchemeInsurers(api, SCHEME_ID)).toEqual({ ok: false, kind: "incomplete", status: 200 });
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100, 0]);
  });

  it("stops before the next page when the caller is no longer current", async () => {
    let current = true;
    const { api, fake } = client(() => {
      current = false;
      return json(200, page(0, items(1, 100), 150));
    });
    expect(await listSchemeInsurers(api, SCHEME_ID, () => current)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("listAccountInsurers", () => {
  it("reads every page of the account's insurers with GET and no schemes key, and keeps only the id and the name", async () => {
    const all = items(1, 150);
    const { api, fake } = client((url) => {
      const skip = skipOf(url);
      return json(200, page(skip, all.slice(skip, skip + INSURER_PAGE_SIZE), all.length));
    });
    const result = await listAccountInsurers(api);
    if (!result.ok) throw new Error("The list does not load.");
    expect(result.data).toHaveLength(150);
    expect(result.data[149]).toEqual({ insurerId: 150, name: "Synthetic insurer 150" });
    expect(fake.calls.map((call) => skipOf(call.url))).toEqual([0, 100, 0]);
    for (const call of fake.calls) {
      const url = new URL(call.url);
      expect(url.origin + url.pathname).toBe(`${DEV}/insurers/`);
      // With no Schemes option, Core gives every insurer of the master account that is not deleted (InsurersDb.cs:56-57).
      expect(url.searchParams.has("schemes")).toBe(false);
      expect(url.searchParams.get("Size")).toBe(String(INSURER_PAGE_SIZE));
      expect(url.searchParams.get("SortBy")).toBe("InsurerId");
      expect(url.searchParams.get("SortDirection")).toBe("ASC");
      expect(call.init.method).toBe("GET");
    }
  });

  it("gives incomplete, and keeps no insurer, for a list that does not join", async () => {
    const { api } = client(() => json(200, page(0, items(1, 40), 150)));
    expect(await listAccountInsurers(api)).toEqual({ ok: false, kind: "incomplete", status: 200 });
  });

  it("stops before the next page when the caller is no longer current", async () => {
    let current = true;
    const { api, fake } = client(() => {
      current = false;
      return json(200, page(0, items(1, 100), 150));
    });
    expect(await listAccountInsurers(api, () => current)).toEqual({ ok: false, kind: "stopped" });
    expect(fake.calls).toHaveLength(1);
  });
});

// Slice 7 Task 2: the insurers of a scheme with the fields that import needs to create them. No logo path.
describe("listSchemeInsurerRecords", () => {
  it("keeps the InsurerBase fields of each insurer of the scheme, with GET only", async () => {
    const { api, fake } = client(() => json(200, page(0, [item(5), { ...item(6), regulator: null, tradeDeclaration: undefined }], 2)));
    expect(await listSchemeInsurerRecords(api, SCHEME_ID)).toEqual({
      ok: true,
      status: 200,
      data: [
        {
          insurerId: 5,
          name: "Synthetic insurer 5",
          prefix: "SYN",
          policyRefPrefix: "SYN",
          fullname: "Synthetic insurer 5 Limited",
          regulator: "Test regulator",
          tradeDeclaration: "Test only",
        },
        {
          insurerId: 6,
          name: "Synthetic insurer 6",
          prefix: "SYN",
          policyRefPrefix: "SYN",
          fullname: "Synthetic insurer 6 Limited",
          regulator: null,
          tradeDeclaration: null,
        },
      ],
    });
    const url = new URL(fake.calls[0].url);
    expect(url.searchParams.getAll("schemes")).toEqual([String(SCHEME_ID)]);
    expect(fake.calls.every((call) => call.init.method === "GET")).toBe(true);
  });

  it("refuses a list with an insurer whose prefix is not text", async () => {
    const { api } = client(() => json(200, page(0, [{ ...item(5), prefix: 3 }], 1)));
    expect((await listSchemeInsurerRecords(api, SCHEME_ID)).ok).toBe(false);
  });
});

// Slice 10 Task 12: the record of one insurer that is not on the scheme, for a template of that insurer.
describe("readInsurerRecord", () => {
  it("keeps the InsurerBase fields of one insurer, with GET /insurers/{id}", async () => {
    const { api, fake } = client(() => json(200, { ...item(9), createdById: 4, logoPath: "logo.png" }));
    expect(await readInsurerRecord(api, 9)).toEqual({
      ok: true,
      status: 200,
      data: {
        insurerId: 9,
        name: "Synthetic insurer 9",
        prefix: "SYN",
        policyRefPrefix: "SYN",
        fullname: "Synthetic insurer 9 Limited",
        regulator: "Test regulator",
        tradeDeclaration: "Test only",
      },
    });
    expect(new URL(fake.calls[0].url).pathname).toBe("/insurers/9");
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("refuses an answer that is not the insurer of the id, or whose prefix is not text", async () => {
    expect(await readInsurerRecord(client(() => json(200, item(10))).api, 9)).toMatchObject({ ok: false, kind: "bad-json" });
    expect(await readInsurerRecord(client(() => json(200, { ...item(9), prefix: 3 })).api, 9)).toMatchObject({ ok: false, kind: "bad-json" });
  });

  it("gives the failure of the read, such as 404", async () => {
    expect(await readInsurerRecord(client(() => json(404, {})).api, 9)).toMatchObject({ ok: false, kind: "http", status: 404 });
  });

  it("sends no request for an id that is not an id", async () => {
    const { api, fake } = client(() => json(200, item(9)));
    expect(await readInsurerRecord(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});
