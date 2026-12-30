import { describe, expect, it } from "vitest";
import clientsRaw from "../../test/fixtures/case/clients.json?raw";
import recordPageRaw from "../../test/fixtures/case/record-page.json?raw";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { CLIENT_SEARCH_PAGE_SIZE, clientPath, clientRecordsPath, clientSearchPath, getClient, getClientDetail, getClientRow, listClientCaseRecords, searchClients } from "./clients";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 4 Task 5: the client search and the case records of one client. Synthetic data only.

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

type Node = Record<string, unknown>;

function clientPage(): Node {
  return JSON.parse(clientsRaw) as Node;
}

function recordPage(): Node {
  return JSON.parse(recordPageRaw) as Node;
}

describe("searchClients", () => {
  it("reads one page of 100 with GET /clients/?search=<text>", async () => {
    const { api, fake } = client(() => json(200, clientPage()));
    const result = await searchClients(api, "Pemb");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(fake.calls[0].url).toBe(`${DEV}/clients/?search=Pemb&Size=100&Skip=0`);
    expect(CLIENT_SEARCH_PAGE_SIZE).toBe(100);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.page.items.map((item) => item.clientId)).toEqual([700001, 700002]);
    expect(result.data.problems).toEqual([]);
    expect(result.data.more).toBe(false);
  });

  it("encodes the text, and removes the spaces at the two ends", async () => {
    expect(clientSearchPath("  Pemberton & Row  ")).toBe("/clients/?search=Pemberton%20%26%20Row&Size=100&Skip=0");
    expect(clientSearchPath("a?b=c#d")).toBe("/clients/?search=a%3Fb%3Dc%23d&Size=100&Skip=0");
  });

  // Core puts the text in a LIKE pattern (CL/DAL/ClientsDb.cs:60-64). In SQL Server, %, _ and [ are wildcards there.
  it("escapes the LIKE wildcards, so that each one matches as a literal character", async () => {
    expect(clientSearchPath("50%")).toBe("/clients/?search=50%5B%25%5D&Size=100&Skip=0");
    expect(clientSearchPath("a_b")).toBe("/clients/?search=a%5B_%5Db&Size=100&Skip=0");
    expect(clientSearchPath("[x]")).toBe("/clients/?search=%5B%5B%5Dx%5D&Size=100&Skip=0");
    const { api, fake } = client(() => json(200, clientPage()));
    await searchClients(api, "%");
    expect(new URL(fake.calls[0].url).searchParams.get("search")).toBe("[%]");
  });

  // Core gives the whole client list for an empty search (CL/Controllers/ClientsController.cs:39-42).
  it("sends no call for blank text", async () => {
    const { api, fake } = client(() => json(200, clientPage()));
    for (const text of ["", " ", "\t\n"]) {
      expect(clientSearchPath(text)).toBeNull();
      expect(await searchClients(api, text)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("says that more clients match when the total is larger than the page", async () => {
    const page = clientPage();
    page.totalItemCount = 140;
    const { api } = client(() => json(200, page));
    const result = await searchClients(api, "Pem");
    expect(result.ok && result.data.more).toBe(true);
  });

  it("does not hold the search text in the result", async () => {
    const { api } = client(() => json(200, clientPage()));
    const result = await searchClients(api, "Pemb");
    expect(JSON.stringify(result)).not.toContain("Pemb");
  });

  it("gives bad-json for an answer that is not a page", async () => {
    const { api } = client(() => json(200, [{ clientId: 1 }]));
    expect(await searchClients(api, "Pemb")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives the 403 of Core as it is, and sends the call once", async () => {
    const { api, fake } = client(() => json(403, {}));
    expect(await searchClients(api, "Pemb")).toMatchObject({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("listClientCaseRecords", () => {
  it("reads one page of 100 with Clients=<id> and no SortBy", async () => {
    const { api, fake } = client(() => json(200, recordPage()));
    const result = await listClientCaseRecords(api, 700001);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(fake.calls[0].url).toBe(`${DEV}/cases/caserecords/?Clients=700001&Skip=0&Size=100`);
    expect(fake.calls[0].url).not.toMatch(/SortBy|SortDirection|Schemes/);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.path).toBe(clientRecordsPath(700001));
    expect(result.data.path).toBe("/cases/caserecords/?Clients=700001&Skip=0&Size=100");
    expect(result.data.page.items.map((row) => row.caseRecordId)).toEqual([900003, 900002, 900001]);
  });

  it("keeps a record on another scheme", async () => {
    const page = recordPage();
    (page.items as Node[])[0].schemeId = 800002;
    const { api } = client(() => json(200, page));
    const result = await listClientCaseRecords(api, 700001);
    expect(result.ok && result.data.page.items.map((row) => row.schemeId)).toEqual([800002, 800001, 800001]);
  });

  it("sends no call for a client id that is not a whole number from 1", async () => {
    const { api, fake } = client(() => json(200, recordPage()));
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(await listClientCaseRecords(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the 403 of Core as it is", async () => {
    const { api, fake } = client(() => json(403, {}));
    expect(await listClientCaseRecords(api, 700001)).toMatchObject({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(1);
  });
});

// Slice 4, the case page of artboard C03: the name of the client of the open case.
describe("getClient", () => {
  function single(fields: Node = {}): Node {
    return { clientId: 700003, clientRef: "CL-0003", name: "Synthetic Lettings Ltd", title: null, firstname: null, surname: null, ...fields };
  }

  const NAMES = { clientId: 700003, name: "Synthetic Lettings Ltd", title: null, firstname: null, surname: null };
  const NO_DETAIL = { phoneNo: null, address1: null, address2: null, townCity: null, county: null, postcode: null, businessDescription: null, mobileNumber: null, dateOfBirth: null };

  it("reads one client with GET /clients/{id}", async () => {
    const { api, fake } = client(() => json(200, single()));
    const result = await getClient(api, 700003);
    expect(clientPath(700003)).toBe("/clients/700003");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(fake.calls[0].url).toBe(`${DEV}/clients/700003`);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: { ...NAMES, detail: { ...NAMES, ...NO_DETAIL } },
    });
  });

  // Slice 13 Task 14. The chat then hides nothing by a part of the client, so it sends no case with hidden data.
  it("gives the names and no detail when another field does not parse", async () => {
    const { api } = client(() => json(200, single({ address1: 4 })));
    expect(await getClient(api, 700003)).toEqual({ ok: true, status: 200, data: { ...NAMES, detail: null } });
  });

  it("sends no call for an id that is not a whole number above 0", async () => {
    const { api, fake } = client(() => json(200, single()));
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(await getClient(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("gives bad-json for a reply that does not parse, or that names another client", async () => {
    for (const reply of [single({ clientId: "700003" }), single({ clientId: 700004 }), [single()]]) {
      const { api } = client(() => json(200, reply));
      expect(await getClient(api, 700003)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    }
  });

  it("gives the 403 of Core as it is, and sends the call once", async () => {
    const { api, fake } = client(() => json(403, {}));
    expect(await getClient(api, 700003)).toMatchObject({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(1);
  });
});

// Slice 5 Task 20: the fields of the new client of a quote, for the read-back.
describe("getClientDetail", () => {
  it("reads one client with GET /clients/{id}", async () => {
    const { api, fake } = client(() => json(200, { clientId: 700005, name: "Synthetic Holdings Ltd", postcode: "ZZ1 1ZZ" }));
    const result = await getClientDetail(api, 700005);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(fake.calls[0].url).toBe(`${DEV}/clients/700005`);
    expect(result).toMatchObject({ ok: true, data: { clientId: 700005, name: "Synthetic Holdings Ltd", postcode: "ZZ1 1ZZ", townCity: null } });
  });

  it("sends no call for a bad id, and gives bad-json for another client", async () => {
    const { api, fake } = client(() => json(200, { clientId: 700006 }));
    expect(await getClientDetail(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
    expect(await getClientDetail(api, 700005)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });
});

// Slice 5 Task 23: the pick of the ClientId of a quote request. Client has ClientRef and BadClient
// (ClientsApi/Models/Client.cs:71-72).
describe("getClientRow", () => {
  function single(fields: Record<string, unknown> = {}) {
    return { clientId: 700003, clientRef: "CL-0003", name: "Synthetic Lettings Ltd", title: null, firstname: null, surname: null, badClient: true, ...fields };
  }

  it("reads the client reference and the bad client flag", async () => {
    const { api, fake } = client(() => json(200, single()));
    expect(await getClientRow(api, 700003)).toEqual({
      ok: true,
      status: 200,
      data: { clientId: 700003, clientRef: "CL-0003", name: "Synthetic Lettings Ltd", title: null, firstname: null, surname: null, badClient: true },
    });
    expect(fake.calls[0].url).toBe(`${DEV}/clients/700003`);
  });

  it("takes an absent reference as null and an absent flag as false", async () => {
    const { clientRef: _ref, badClient: _bad, ...rest } = single();
    const result = await getClientRow(client(() => json(200, rest)).api, 700003);
    expect(result.ok && result.data).toMatchObject({ clientRef: null, badClient: false });
  });

  it("gives bad-json for a flag or a reference of another type, or another client", async () => {
    expect(await getClientRow(client(() => json(200, single({ badClient: "yes" }))).api, 700003)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    expect(await getClientRow(client(() => json(200, single({ clientRef: 5 }))).api, 700003)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    expect(await getClientRow(client(() => json(200, single({ clientId: 700004 }))).api, 700003)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });
});
