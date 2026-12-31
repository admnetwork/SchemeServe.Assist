// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { foundAgent, foundClient, foundRecord, listOf, NOTHING_FOUND } from "../../../test/find-answers";
import { kindsOf } from "./kinds";
import { FIND_TEXT } from "./search";
import { useFind } from "./useFind";

// Slice 19 Task 30: one text, and one search for each kind of result. Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/retry")>()), READ_PAUSE_MS: 0 }));

afterEach(cleanup);

type Routes = Record<string, FetchHandler>;

function setup(routes: Routes = {}) {
  const all: Routes = { ...NOTHING_FOUND, ...routes };
  const fake = fakeFetch((url, init) => {
    const answer = all[`${init.method ?? "GET"} ${new URL(url).pathname}`];
    return answer ? answer(url, init) : json(404, {});
  });
  const onSessionEnded = vi.fn();
  const session = boundSession();
  const hook = renderHook(() => useFind({ session, fetch: fake.fetch, onSessionEnded }));
  const paths = () => fake.calls.map(({ url }) => url.replace("https://api.dev.schemeserve.com", ""));
  const start = (text: string) => act(async () => hook.result.current.start(text, "open"));
  return { hook, paths, start, onSessionEnded, groups: () => hook.result.current.state.groups };
}

describe("kindsOf", () => {
  it("searches a number as three ids, other text as three names, and blank text not at all", () => {
    expect(kindsOf(" 620001 ", "open")).toEqual(["scheme", "case", "record"]);
    expect(kindsOf("harbour", "open")).toEqual(["scheme", "client", "agent"]);
    expect(kindsOf("  ", "open")).toEqual([]);
  });

  it("finds schemes only when the person goes on with a scheme", () => {
    expect(kindsOf("harbour", "rules")).toEqual(["scheme"]);
    expect(kindsOf("620001", "submission")).toEqual(["scheme"]);
  });
});

describe("useFind", () => {
  // The client refuses a raw ! ' ( ) * in a query. So the path must have each one encoded, else no request goes out.
  it.each([["O'Brien", "O%27Brien"], ["Smith (Builders)", "Smith%20%28Builders%29"], ["Harbour* & Co!", "Harbour%2A%20%26%20Co%21"]])("searches the clients and the agents for %s", async (text, encoded) => {
    const { start, groups, paths } = setup();
    await start(text);
    expect(paths().filter((path) => !path.startsWith("/schemes/")).sort()).toEqual([`/agents/?search=${encoded}&Size=100&Skip=0`, `/clients/?search=${encoded}&Size=100&Skip=0`]);
    expect(groups()).toMatchObject({ client: { kind: "listed", cases: [] }, agent: { kind: "listed", cases: [] } });
  });

  it("searches a number as a scheme, a case, and a case record, each with its own result", async () => {
    const { start, groups, paths } = setup({
      "GET /schemes/501": () => json(200, { schemeId: 501, name: "Harbour" }),
      "GET /cases/caserecords/": (url) => json(200, listOf(url.includes("?Cases=501&") ? [foundRecord(9002, 501), foundRecord(9001, 501)] : [foundRecord(501, 88)])),
    });
    await start("501");
    expect(paths().sort()).toEqual(["/cases/caserecords/?CaseRecords=501&Skip=0&Size=100", "/cases/caserecords/?Cases=501&Skip=0&Size=100", "/schemes/501"]);
    expect(groups()).toMatchObject({
      scheme: { kind: "listed", schemes: [{ schemeId: 501, name: "Harbour" }] },
      case: { kind: "listed", cases: [{ row: { caseId: 501, caseRecordId: 9002 }, records: 2 }] },
      record: { kind: "listed", cases: [{ row: { caseId: 88, caseRecordId: 501 }, records: 1 }] },
    });
  });

  it("finds the cases of a client name and of an agent name through their ids, with the name on each case", async () => {
    const { start, groups, paths } = setup({
      "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Bakery"), foundClient(72, "Harbour Tools")])),
      "GET /agents/": () => json(200, listOf([foundAgent(61, "Harbour Brokers")])),
      "GET /cases/caserecords/": (url) => json(200, listOf(url.includes("Clients=") ? [foundRecord(9003, 502, { clientId: 72 })] : [foundRecord(9004, 503)])),
    });
    await start("harbour");
    expect(paths()).toContain("/cases/caserecords/?Clients=71&Clients=72&Skip=0&Size=100");
    expect(paths()).toContain("/cases/caserecords/?Agents=61&Skip=0&Size=100");
    expect(groups()).toMatchObject({ client: { cases: [{ row: { caseId: 502 }, name: "Harbour Tools" }] }, agent: { cases: [{ row: { caseId: 503 }, name: "Harbour Brokers" }] } });
  });

  // An empty search gives every client and every agent, and a filter with no id gives every record.
  it("reads no list of all records when no client and no agent has the name, or the text is blank", async () => {
    const { start, groups, paths } = setup();
    await start("   ");
    expect(paths()).toEqual([]);
    await start("harbour");
    expect(paths().some((path) => path.includes("caserecords"))).toBe(false);
    expect(groups()).toMatchObject({ client: { kind: "listed", cases: [], notes: [] }, agent: { kind: "listed", cases: [] } });
  });

  it("says when a client matches and has no case", async () => {
    const { start, groups } = setup({ "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Bakery")])) });
    await start("harbour");
    expect(groups().client).toMatchObject({ kind: "listed", cases: [], notes: ["1 client with this name, and no case that you can see."] });
  });

  it("says when there are more schemes, clients, or records than it read", async () => {
    const { start, groups } = setup({
      "GET /schemes/": () => json(200, listOf(Array.from({ length: 100 }, (_, index) => ({ schemeId: index + 1, name: `Harbour ${index}` })), 240)),
      "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Bakery")], 180)),
      "GET /cases/caserecords/": () => json(200, listOf([foundRecord(9003, 502)], 340)),
    });
    await start("harbour");
    expect(groups()).toMatchObject({
      scheme: { more: true, notes: [FIND_TEXT.moreSchemes] },
      client: { more: true, notes: [FIND_TEXT.moreClients, "Assist read the newest 1 case record of 340."] },
    });
  });

  it("shows a failed search as a failure, keeps the other results, and searches that kind again", async () => {
    let status = 500;
    const { start, groups, hook, paths } = setup({
      "GET /schemes/": () => json(200, listOf([{ schemeId: 12, name: "Harbour" }])),
      "GET /agents/": () => (status === 500 ? json(400, {}) : json(200, listOf([]))),
    });
    await start("harbour");
    expect(groups()).toMatchObject({ scheme: { kind: "listed", schemes: [{ schemeId: 12 }] }, client: { kind: "listed" }, agent: { kind: "failed", text: `${FIND_TEXT.agentsFailed} SchemeServe returned status 400.`, canRetry: true } });
    status = 200;
    const before = paths().length;
    await act(async () => hook.result.current.retry("agent"));
    expect(paths().slice(before)).toEqual(["/agents/?search=harbour&Size=100&Skip=0"]);
    expect(groups().agent).toMatchObject({ kind: "listed", cases: [] });
  });

  it("says a refusal of one scheme, with no second try", async () => {
    const { start, groups, hook, paths } = setup({ "GET /schemes/501": () => json(403, {}) });
    await start("501");
    expect(groups().scheme).toEqual({ kind: "failed", text: "You do not have access to scheme 501.", canRetry: false });
    const before = paths().length;
    await act(async () => hook.result.current.retry("scheme"));
    expect(paths().length).toBe(before);
  });

  it("keeps the results of the last search only", async () => {
    const late = deferred<Response>();
    const { start, hook, groups } = setup({
      "GET /schemes/": (url) => (url.includes("first") ? late.promise : json(200, listOf([{ schemeId: 13, name: "Second" }]))),
    });
    let first: unknown = "waits";
    act(() => void hook.result.current.start("first", "open").then((results) => (first = results)));
    await start("second");
    await act(async () => late.resolve(json(200, listOf([{ schemeId: 12, name: "First" }]))));
    expect(groups().scheme).toMatchObject({ schemes: [{ schemeId: 13 }] });
    expect(hook.result.current.state.text).toBe("second");
    expect(first).toBeUndefined();
  });

  it("tells the page one time that the session ended", async () => {
    const { start, onSessionEnded } = setup({ "GET /schemes/": () => json(401, {}), "GET /clients/": () => json(401, {}), "GET /agents/": () => json(401, {}) });
    await start("harbour");
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it("puts no text and no name in the storage of the browser", async () => {
    const { start } = setup({ "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Bakery")])) });
    await start("harbour");
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/harbour/i);
  });
});
