import { describe, expect, it } from "vitest";
import { fakeAccessToken } from "../../test/fake-fetch";
import { presentationEntry } from "../corpus/builders";
import { CaptureLog, decideRequest, type CaptureReply } from "./captureFilter";
import { findMock } from "./mocks";

// The filter of pnpm e2e:capture (slice 5 Task 31). It decides which requests of the browser may go out and which
// replies become mocks. Every value here is made up. No test sends a request.

const UI = "http://localhost:5174";
const LABS = "https://api.labs.schemeserve.com";
const SCOPE = { environment: "labs", uiOrigin: UI } as const;
const REQUEST_ID = "3f6c1e2a-0000-4000-8000-000000000001";

const decide = (method: string, url: string) => decideRequest(SCOPE, method, url);

function reply(url: string, body: unknown, extra: Partial<CaptureReply> = {}): CaptureReply {
  return { url, status: 200, body: JSON.stringify(body), ...extra };
}

function logOf(...replies: CaptureReply[]): CaptureLog {
  const log = new CaptureLog(SCOPE);
  for (const item of replies) log.add(item);
  return log;
}

describe("decideRequest", () => {
  it("allows and saves a GET of the chosen environment", () => {
    expect(decide("GET", `${LABS}/schemes/910055`)).toEqual({ action: "allow", save: true });
    expect(decide("GET", `${LABS}/insurers/?schemes=910055&Skip=0`)).toEqual({ action: "allow", save: true });
  });

  it("allows sign-in, the user record, the preflight, and the read POST, and saves none of them", () => {
    for (const [method, path] of [
      ["POST", "/auth/token"],
      ["POST", "/auth/refresh"],
      ["GET", "/users/self"],
      ["GET", "/Users/Self/"],
      ["OPTIONS", "/schemes/910055"],
      ["POST", "/logs/search/adm"],
    ] as const) {
      expect(decide(method, `${LABS}${path}`), `${method} ${path}`).toEqual({ action: "allow", save: false });
    }
  });

  // Nic, 2026-12-31: the capture does not send the check. SchemeServe keeps a copy of its request, with client data.
  it("aborts the check of a quote, and saves nothing of it", () => {
    expect(decide("POST", `${LABS}/quote/${REQUEST_ID}:validate-all`)).toEqual({ action: "abort", reason: "check" });
  });

  it("aborts each write, also a write that Assist itself can send, and each unknown method or route", () => {
    for (const [method, path] of [
      ["POST", "/quote/"],
      ["POST", "/quote/adjustment"],
      ["POST", "/quote/12:setstatus"],
      ["POST", "/questionsets/scheme/910055/"],
      ["POST", "/interfaceaccess/access"],
      ["POST", "/fileuploads/upload"],
      ["POST", "/auth/other"],
      ["POST", "/auth/token?x=1"],
      ["POST", `/quote/${REQUEST_ID}:validate-all/`],
      ["PUT", "/datalookups/5"],
      ["PATCH", "/rules/5"],
      ["DELETE", "/schemes/910055"],
      ["HEAD", "/schemes/910055"],
      ["get", "/schemes/910055"],
    ] as const) {
      expect(decide(method, `${LABS}${path}`), `${method} ${path}`).toEqual({ action: "abort", reason: "refused" });
    }
  });

  it("aborts a GET that Assist refuses because it can save or read a file, and a GET under /auth", () => {
    for (const path of ["/questionsets/scheme/910055/default", "/documents/5/file", "/auth/session", "//schemes/1", "/schemes/%31"]) {
      expect(decide("GET", `${LABS}${path}`), path).toEqual({ action: "abort", reason: "refused" });
    }
  });

  it("lets no request reach another environment or another host", () => {
    for (const base of ["https://api.dev.schemeserve.com", "https://api.beta.schemeserve.com", "https://api.schemeserve.com"]) {
      for (const [method, path] of [["GET", "/schemes/1"], ["POST", "/auth/token"], ["OPTIONS", "/schemes/1"]] as const) {
        expect(decide(method, `${base}${path}`), `${method} ${base}`).toEqual({ action: "abort", reason: "other-environment" });
      }
    }
    for (const url of ["https://example.invalid/x", "https://api.labs.schemeserve.com.example.invalid/schemes/1", "http://api.labs.schemeserve.com/schemes/1", "http://localhost:9999/x", "http://127.0.0.1:5174/x", "not a url"]) {
      expect(decide("GET", url), url).toEqual({ action: "abort", reason: "outside" });
    }
  });

  it("allows each request to the UI and saves none of them", () => {
    expect(decide("GET", `${UI}/apps/assist/`)).toEqual({ action: "allow", save: false });
    expect(decide("POST", `${UI}/apps/assist/api/act`)).toEqual({ action: "allow", save: false });
  });
});

describe("the saved mocks", () => {
  it("holds the route, the query, and the data, and no header", () => {
    const withHeaders = { ...reply(`${LABS}/insurers/?schemes=910055&Skip=0`, { items: [] }), headers: { "set-cookie": "synthetic-cookie", authorization: "synthetic-authorization" } };
    const { mocks } = logOf(withHeaders).result();
    expect(mocks).toEqual([{ name: "insurers.json", file: { openapi: { method: "GET", route: "/insurers/" }, query: { schemes: "910055", Skip: "0" }, data: { items: [] } } }]);
    expect(JSON.stringify(mocks)).not.toMatch(/synthetic-|cookie|authorization/);
  });

  it("gives each query of one path its own mock, and findMock serves the right one", () => {
    const urls = [`${LABS}/insurers/`, `${LABS}/insurers/?Skip=0`, `${LABS}/insurers/?schemes=910055&Skip=0`, `${LABS}/insurers/?schemes=910055&Skip=100`, `${LABS}/schemes/910055`, `${LABS}/schemes/910056`];
    // Both orders give the same answer.
    for (const order of [urls, [...urls].reverse()]) {
      const { mocks } = logOf(...order.map((url) => reply(url, { from: url }))).result();
      expect(mocks).toHaveLength(urls.length);
      expect(new Set(mocks.map((mock) => mock.name)).size).toBe(urls.length);
      for (const url of urls) expect(findMock(mocks, "GET", new URL(url))?.file.data, url).toEqual({ from: url });
    }
  });

  it("names a file from the route name, with no id and no search text", () => {
    const { mocks } = logOf(reply(`${LABS}/clients/?search=Synthetic%20Person&Size=100`, {}), reply(`${LABS}/quote/schemes/910055:initialise?quoteType=FirstPremium`, {}), reply(`${LABS}/schemes/910055`, {}), reply(`${LABS}/schemes/910056`, {}), reply(`${LABS}/unknown/910055`, {})).result();
    expect(mocks.map((mock) => mock.name)).toEqual(["clients.json", "quote-schemes-id-initialise.json", "schemes-id.json", "schemes-id-2.json", "other.json"]);
  });

  it("keeps one mock of a repeated GET, and says when the replies differ", () => {
    const url = `${LABS}/quote/schemes/910055:initialise?quoteType=FirstPremium`;
    const same = logOf(reply(url, { requestId: "a" }), reply(url, { requestId: "a" })).result();
    expect(same.mocks).toHaveLength(1);
    expect(same.notes).toEqual([]);
    const differs = logOf(reply(url, { requestId: "a" }), reply(url, { requestId: "b" })).result();
    expect(differs.mocks.map((mock) => mock.file.data)).toEqual([{ requestId: "a" }]);
    expect(differs.notes.join("\n")).toMatch(/GET \/quote\/schemes\/\{id\}:initialise.*different replies.*first/);
  });

  it("prefers a good reply to an error reply of the same request, in both orders", () => {
    const url = `${LABS}/schemes/910055`;
    const missing = reply(url, { message: "none" }, { status: 404 });
    for (const pair of [[missing, reply(url, { schemeId: 910055 })], [reply(url, { schemeId: 910055 }), missing]]) {
      const { mocks, notes } = logOf(...pair).result();
      expect(mocks.map((mock) => mock.file)).toEqual([{ openapi: { method: "GET", route: "/schemes/910055" }, data: { schemeId: 910055 } }]);
      expect(notes.join("\n")).toMatch(/different replies/);
    }
  });

  it("saves a lasting error with its status, also with a body that is not JSON", () => {
    const { mocks } = logOf(reply(`${LABS}/questionsets/scheme/910055/saved`, { message: "none" }, { status: 404 }), { url: `${LABS}/riskgroups/scheme/910055`, status: 403, body: "<html>" }, { url: `${LABS}/rules/5`, status: 204, body: "" }).result();
    expect(mocks.map((mock) => [mock.file.openapi.status, mock.file.data])).toEqual([[404, { message: "none" }], [403, null], [204, null]]);
  });

  it("does not save a sign-in error, a passing error, a redirect, a body that is not JSON, or a body that it could not read", () => {
    const url = `${LABS}/schemes/910055`;
    for (const item of [...[401, 408, 429, 500, 503, 307, 304].map((status) => reply(url, {}, { status })), { url, status: 200, body: "<html>" }, { url, status: 200, body: "" }, { url, status: 200, body: null }, { url, status: 0, body: null }]) {
      const { mocks, notes } = logOf(item).result();
      expect(mocks, String(item.status)).toEqual([]);
      expect(notes.join("\n"), String(item.status)).toMatch(/^Not saved: GET \/schemes\/\{id\}/);
    }
  });

  it("refuses a reply that holds a JWT, a bearer, a signed link, or a token field, and names the route only", () => {
    const jwt = fakeAccessToken();
    const secret = "synthetic-secret-value";
    for (const body of [{ note: `x ${jwt} y` }, { [jwt]: 1 }, { items: [{ accessToken: secret }] }, { Refresh_Token: secret }, { password: secret }, { api_key: secret }, { note: `Bearer ${secret}` }, { link: `https://files.example.invalid/a?sv=1&sig=${secret}` }, jwt]) {
      const { mocks, notes } = logOf(reply(`${LABS}/schemes/910055`, body)).result();
      expect(mocks).toEqual([]);
      expect(notes).toEqual(["Not saved: GET /schemes/{id} (it holds something that looks like a credential)."]);
    }
    expect(logOf(reply(`${LABS}/schemes/?Search=${jwt}`, {})).result().mocks).toEqual([]);
  });

  it("saves a reply whose field names only sound like a credential", () => {
    const body = { tokens: ["Client_Name"], passwordRequired: true, token: null, secret: "" };
    expect(logOf(reply(`${LABS}/endorsements/5`, body)).result().mocks.map((mock) => mock.file.data)).toEqual([body]);
  });

  it("never saves a reply that decideRequest does not mark, also when the caller gives it", () => {
    for (const url of [`${LABS}/users/self`, `${LABS}/auth/token`, "https://api.dev.schemeserve.com/schemes/1", `${UI}/apps/assist/api/session`]) {
      expect(logOf(reply(url, { a: 1 })).result().mocks, url).toEqual([]);
    }
  });
});

// Nic, 2026-12-31: a run must not stop when the model reads the client name in another way.
describe("the client search", () => {
  it("matches any client name, and keeps the other query values", () => {
    const { mocks, notes } = logOf(reply(`${LABS}/clients/?search=Synthetic%20Person&Size=100&Skip=0`, { items: [] })).result();
    expect(mocks).toEqual([{ name: "clients.json", file: { openapi: { method: "GET", route: "/clients/" }, query: { Size: "100", Skip: "0" }, data: { items: [] } } }]);
    expect(findMock(mocks, "GET", new URL(`${LABS}/clients/?search=Other%20Name&Size=100&Skip=0`))?.name).toBe("clients.json");
    expect(notes).toEqual([]);
  });

  it("keeps the search text of each other route", () => {
    const { mocks } = logOf(reply(`${LABS}/schemes/?Search=Synthetic`, {})).result();
    expect(mocks[0]?.file.query).toEqual({ Search: "Synthetic" });
  });
});

describe("the check of a quote", () => {
  it("gets one made-up Valid reply, equal to the mock of the synthetic corpus, and a note that says so", () => {
    const log = new CaptureLog(SCOPE);
    log.decide("POST", `${LABS}/quote/${REQUEST_ID}:validate-all`);
    log.decide("POST", `${LABS}/quote/${REQUEST_ID}:validate-all`);
    const { mocks, notes } = log.result();
    expect(mocks).toEqual([{ name: "quote-validate-all.json", file: JSON.parse(presentationEntry()["mocks/quote-validate-all.json"] as string) as unknown }]);
    expect(findMock(mocks, "POST", new URL(`${LABS}/quote/3f6c1e2a-0000-4000-8000-000000000002:validate-all`))?.name).toBe("quote-validate-all.json");
    expect(notes).toEqual(["Blocked: POST /quote/{requestId}:validate-all (2 times, the check of a quote). The mock is a made-up Valid reply."]);
  });
});

describe("the notes", () => {
  it("names each POST that still needs a mock by hand, once, with the file to add, and no id and no body", () => {
    const log = new CaptureLog(SCOPE);
    log.decide("POST", `${LABS}/auth/token`);
    log.decide("POST", `${LABS}/logs/search/adm`);
    log.decide("POST", `${LABS}/logs/search/adm`);
    expect(log.result().notes).toEqual(["Needs a mock by hand: POST /logs/search/adm. Add mocks/logs-search-adm.json. Its data must be the real reply of this capture."]);
    const other = new CaptureLog(SCOPE);
    other.decide("POST", `${LABS}/logs/search/adm`);
    expect(other.result().notes).toEqual(["Needs a mock by hand: POST /logs/search/adm. Add mocks/logs-search-adm.json. Its data must be the real reply of this capture."]);
  });

  it("blocks each WebSocket except those of the UI, and names the host only", () => {
    const log = new CaptureLog(SCOPE);
    for (const url of ["wss://api.labs.schemeserve.com/hub?id=Synthetic", "wss://api.schemeserve.com/hub", "ws://127.0.0.1:5174/x", "not a url"]) expect(log.blocksSocket(url), url).toBe(true);
    expect(log.blocksSocket("ws://localhost:5174/apps/assist/?token=x")).toBe(false);
    log.addSocket("wss://api.labs.schemeserve.com/hub?id=Synthetic");
    log.addSocket("wss://api.labs.schemeserve.com/hub?id=Synthetic");
    expect(log.result().notes).toEqual(["Blocked: a WebSocket to api.labs.schemeserve.com (2 times)."]);
  });

  it("counts the aborted requests by route or host, with no id and no query", () => {
    const log = new CaptureLog(SCOPE);
    log.decide("POST", `${LABS}/quote/`);
    log.decide("POST", `${LABS}/quote/`);
    log.decide("GET", "https://api.dev.schemeserve.com/clients/?search=Synthetic");
    log.decide("GET", "https://fonts.example.invalid/a?search=Synthetic");
    const text = log.result().notes.join("\n");
    expect(text).toMatch(/Blocked: POST \/quote \(2 times/);
    expect(text).toMatch(/Blocked: GET \/clients.*other environment/);
    expect(text).toMatch(/Blocked: fonts\.example\.invalid/);
    expect(text).not.toMatch(/Synthetic|search=/);
  });
});
