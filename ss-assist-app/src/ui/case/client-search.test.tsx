// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pageRaw from "../../../test/fixtures/case/record-page.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { clientSearchContext, type ClientSearchState } from "../../jobs/case/useClientSearch";

// Slice 4 Task 5: the Client name tab of the find panel. Synthetic data only. No value comes from inputs/.
// The client names are sample names of artboard C02 (design/README.md#sample-data).

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 800001;
const SCHEME_NAME = "Synthetic cargo";
const OTHER_SCHEME_ID = 800002;
const OTHER_SCHEME_NAME = "Synthetic marine";
const CLIENTS_URL = `${DEV}/clients/`;
const LIST_URL = `${DEV}/cases/caserecords/`;
const CLIENT_ID = 700101;
const CLIENT_NAME = "Pemberton Row Estates Ltd";
const OTHER_CLIENT_NAME = "Pembury Lettings";
// The names of the client rows: the client, the client reference, and a press that shows the case records.
const CLIENT_BUTTON = `Show the case records of ${CLIENT_NAME}, client reference CL-0101.`;
const OTHER_CLIENT_BUTTON = `Show the case records of ${OTHER_CLIENT_NAME}, client reference CL-0102.`;
// The record of the client on the other scheme, and its case.
const OTHER_RECORD_ID = 900003;
const OTHER_CASE_ID = 910002;

type Node = Record<string, unknown>;

function scheme(schemeId = SCHEME_ID, name = SCHEME_NAME) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

function clientItem(clientId: number, name: string, clientRef: string) {
  return { clientId, agentId: 600001, masterAccountId: 500001, clientRef, name, title: "", firstname: "", surname: "", badClient: false };
}

function clientPage(items = [clientItem(CLIENT_ID, CLIENT_NAME, "CL-0101"), clientItem(700102, OTHER_CLIENT_NAME, "CL-0102")], total = items.length) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: total, items };
}

// The three synthetic records, all of the client. The newest is on the other scheme.
function clientRecords(): Node {
  const page = JSON.parse(pageRaw) as Node;
  const items: Node[] = (page.items as Node[]).map((item) => ({ ...item, clientId: CLIENT_ID }));
  items[0].schemeId = OTHER_SCHEME_ID;
  return { ...page, items };
}

function caseRecord(caseRecordId: number, caseId: number, schemeId: number) {
  return {
    lcid: 2057,
    status: "Quotation",
    type: "First Premium",
    inceptionDate: "2030-02-01T00:00:00",
    expiryDate: "2031-01-31T00:00:00",
    questionSetId: 9,
    caseId,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId,
    clientId: CLIENT_ID,
    schemeId,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremium: 1033,
  };
}

function routes(extra: { clients?: FetchHandler; records?: FetchHandler } = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/schemes/${OTHER_SCHEME_ID}`]: () => json(200, scheme(OTHER_SCHEME_ID, OTHER_SCHEME_NAME)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [CLIENTS_URL]: extra.clients ?? (() => json(200, clientPage())),
    [LIST_URL]: (url, init) => {
      const params = new URL(url).searchParams;
      if (params.has("Cases")) {
        const caseId = Number(params.get("Cases"));
        const items = (clientRecords().items as Node[]).filter((item) => item.caseId === caseId);
        return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });
      }
      if (params.has("Clients")) return (extra.records ?? (() => json(200, clientRecords())))(url, init);
      return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 0, items: [] });
    },
    [`${DEV}/cases/caserecords/${OTHER_RECORD_ID}`]: () => json(200, caseRecord(OTHER_RECORD_ID, OTHER_CASE_ID, OTHER_SCHEME_ID)),
    [`${DEV}/cases/${OTHER_CASE_ID}/history`]: () => json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] }),
    [`${DEV}/cases/caserecords/${OTHER_RECORD_ID}/referrals`]: () => json(200, []),
    [`${DEV}/cases/caserecords/${OTHER_RECORD_ID}/answers`]: () => json(200, []),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

// "Open or find" with a scheme open, then the Client name tab.
async function openClientTab() {
  await openScheme();
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.click(proposalPanel().getByRole("button", { name: "Client name" }));
}

function search(text: string) {
  fireEvent.change(proposalPanel().getByLabelText("Client name"), { target: { value: text } });
  fireEvent.click(proposalPanel().getByRole("button", { name: "Search" }));
}

function clientRows() {
  return within(proposalPanel().getByRole("list", { name: "Clients" })).queryAllByRole("listitem");
}

function recordRows() {
  return within(proposalPanel().getByRole("list", { name: "Case records of the client" })).queryAllByRole("listitem");
}

function clientCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(CLIENTS_URL));
}

function clientRecordCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(LIST_URL) && new URL(call.url).searchParams.has("Clients"));
}

async function pickClient(name = CLIENT_BUTTON) {
  fireEvent.click(await proposalPanel().findByRole("button", { name }));
  await waitFor(() => expect(recordRows()).toHaveLength(3));
}

function storedValues(): string[] {
  return [localStorage, sessionStorage].flatMap((store) =>
    Array.from({ length: store.length }, (_, index) => `${store.key(index) ?? ""}=${store.getItem(store.key(index) ?? "") ?? ""}`),
  );
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the Client name tab", () => {
  it("says beside the box that the name goes into the address of a request", async () => {
    await start();
    await openClientTab();
    const box = proposalPanel().getByLabelText("Client name");
    expect(document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent).toContain("The name goes into the address of a SchemeServe request, and SchemeServe keeps the address in its log.");
  });

  it("searches with GET /clients/?search=<text>, one page of 100, and lists each client with name and client reference", async () => {
    const api = await start();
    await openClientTab();
    search("Pemb");
    await waitFor(() => expect(clientRows()).toHaveLength(2));
    expect(clientCalls(api).map((call) => [call.init.method, call.url])).toEqual([["GET", `${CLIENTS_URL}?search=Pemb&Size=100&Skip=0`]]);
    const first = within(clientRows()[0]);
    expect(first.getByText(CLIENT_NAME)).toBeTruthy();
    expect(first.getByText("CL-0101")).toBeTruthy();
    expect(within(clientRows()[1]).getByText(OTHER_CLIENT_NAME)).toBeTruthy();
    expect(proposalPanel().getByText("2 clients match “Pemb”.")).toBeTruthy();
  });

  it("shows a client row as in C02: the person icon, the name, the client reference, no client id, and a chevron", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await waitFor(() => expect(clientRows()).toHaveLength(2));
    const row = clientRows()[0];
    expect(row.textContent).not.toContain(String(CLIENT_ID));
    expect(row.querySelector(".find-case__client-icon svg")).not.toBeNull();
    expect(row.querySelector(".find-case__client-open")).not.toBeNull();
    await pickClient();
    // The picked row has a tick before "picked", and no chevron.
    const picked = clientRows()[0];
    expect(picked.querySelector(".find-case__client-open")).toBeNull();
    expect(within(picked).getByText("picked").querySelector("svg")).not.toBeNull();
    expect(clientRows()[1].querySelector(".find-case__client-open")).not.toBeNull();
  });

  it("names each client row by the client, and says that a press lists the case records", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    expect(await proposalPanel().findByRole("button", { name: CLIENT_BUTTON })).toBeTruthy();
  });

  it("puts the bad client mark in the name of a client row, and says when the client has no reference", async () => {
    const bad = { ...clientItem(CLIENT_ID, CLIENT_NAME, "CL-0101"), badClient: true };
    const noRef = clientItem(700102, OTHER_CLIENT_NAME, "");
    await start(routes({ clients: () => json(200, clientPage([bad, noRef])) }));
    await openClientTab();
    search("Pemb");
    expect(
      await proposalPanel().findByRole("button", {
        name: `Show the case records of ${CLIENT_NAME}, client reference CL-0101. Marked as a bad client.`,
      }),
    ).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: `Show the case records of ${OTHER_CLIENT_NAME}, no client reference.` })).toBeTruthy();
  });

  it("shows no count of records on a client that is not picked", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await waitFor(() => expect(clientRows()).toHaveLength(2));
    for (const row of clientRows()) expect(row.textContent).not.toMatch(/case record/);
  });

  it("says that SchemeServe matches the name or the search text of a client", async () => {
    await start();
    await openClientTab();
    expect(
      proposalPanel().getByText(/^Type part of the name\. SchemeServe finds each client whose name or search text holds this text\./),
    ).toBeTruthy();
  });

  it("gives the picked mark a neutral class, not the referred class", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    const mark = within(clientRows()[0]).getByText("picked");
    expect(mark.className).not.toContain("find-case__referred");
    expect(mark.className).toContain("find-case__picked");
  });

  it("sends no second call when Search is pressed again during a read of the same text", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ clients: () => held.promise }));
    await openClientTab();
    search("Pemb");
    search("Pemb");
    search(" Pemb ");
    await act(async () => {
      await Promise.resolve();
    });
    expect(clientCalls(api)).toHaveLength(1);
    await act(async () => {
      held.resolve(json(200, clientPage()));
      await held.promise;
    });
    await waitFor(() => expect(clientRows()).toHaveLength(2));
  });

  it("works with no scheme open", async () => {
    const api = await start();
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Client name" }));
    search("Pemb");
    await waitFor(() => expect(clientRows()).toHaveLength(2));
    expect(clientCalls(api)).toHaveLength(1);
  });

  it("sends no call for blank text, and asks for a name", async () => {
    const api = await start();
    await openClientTab();
    search("   ");
    expect(await proposalPanel().findByText("Type part of a client name.")).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(clientCalls(api)).toHaveLength(0);
  });

  it("says that more clients match when the page is full", async () => {
    const items = Array.from({ length: 100 }, (_value, index) => clientItem(710000 + index, `${OTHER_CLIENT_NAME} ${index}`, `CL-${index}`));
    await start(routes({ clients: () => json(200, clientPage(items, 140)) }));
    await openClientTab();
    search("Pem");
    await waitFor(() => expect(clientRows()).toHaveLength(100));
    expect(proposalPanel().getByText("More clients match. Type more of the name.")).toBeTruthy();
    expect(proposalPanel().getByText("Showing 100 of 140 clients.")).toBeTruthy();
  });

  it("drops the reply of an earlier search that arrives after a later one", async () => {
    const first = deferred<Response>();
    let call = 0;
    await start(
      routes({
        clients: () => {
          call += 1;
          return call === 1 ? first.promise : json(200, clientPage([clientItem(CLIENT_ID, CLIENT_NAME, "CL-0101")]));
        },
      }),
    );
    await openClientTab();
    search("Pem");
    search("Pemb");
    await waitFor(() => expect(clientRows()).toHaveLength(1));
    await act(async () => {
      first.resolve(json(200, clientPage()));
      await first.promise;
    });
    expect(clientRows()).toHaveLength(1);
    expect(proposalPanel().getByText("1 client matches “Pemb”.")).toBeTruthy();
  });

  it("shows a 403 once, asks for more of the name, and does not send the same search again", async () => {
    const api = await start(routes({ clients: () => json(403, {}) }));
    await openClientTab();
    search("Pe");
    expect(
      await proposalPanel().findByText(
        "Assist could not search the clients. SchemeServe returned status 403: a client of the list may belong to another site. Type more of the name.",
      ),
    ).toBeTruthy();
    search("Pe");
    await act(async () => {
      await Promise.resolve();
    });
    expect(clientCalls(api)).toHaveLength(1);
  });
});

describe("the case records of a picked client", () => {
  it("reads the records with Clients=<id>, and shows the count for the picked client only", async () => {
    const api = await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    expect(clientRecordCalls(api).map((call) => [call.init.method, call.url])).toEqual([
      ["GET", `${LIST_URL}?Clients=${CLIENT_ID}&Skip=0&Size=100`],
    ]);
    expect(proposalPanel().getByRole("heading", { name: `Case records of ${CLIENT_NAME}` })).toBeTruthy();
    expect(proposalPanel().getByText("3 case records in 2 cases, newest first.")).toBeTruthy();
    expect(within(clientRows()[0]).getByText("picked")).toBeTruthy();
    expect(within(clientRows()[1]).queryByText("picked")).toBeNull();
  });

  it("shows the Client name tab as pressed in the tab row of the find panel", async () => {
    await start();
    await openClientTab();
    const tabs = within(proposalPanel().getByRole("group", { name: "Find a case" }));
    expect(tabs.getByRole("button", { name: "Client name" }).getAttribute("aria-pressed")).toBe("true");
    expect(tabs.getByRole("button", { name: "Cases of this scheme" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("gives a record row the row style of artboard C01: two lines, dd/mm/yyyy, and an amount with a separator", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    const lines = Array.from(recordRows()[0].querySelectorAll<HTMLElement>(".find-case__line"));
    expect(lines).toHaveLength(2);
    const text = (lines[1].textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("inception 01/02/2030");
    expect(text).toContain("total premium 1,033.00");
    expect(lines[0].querySelector(".find-case__spacer")).not.toBeNull();
    expect(lines[1].querySelector(".find-case__spacer")).not.toBeNull();
  });

  it("marks a record on another scheme with the scheme id", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    expect(within(recordRows()[0]).getByText(`on scheme ${OTHER_SCHEME_ID}`)).toBeTruthy();
    expect(within(recordRows()[1]).queryByText(/on scheme/)).toBeNull();
    expect(within(recordRows()[2]).queryByText(/on scheme/)).toBeNull();
  });

  it("opens the case of a picked record, and a case on another scheme opens that scheme", async () => {
    const api = await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    fireEvent.click(within(recordRows()[0]).getByRole("button", { name: `Open case ${OTHER_CASE_ID}, record ${OTHER_RECORD_ID}, Quotation, Referred. Opens its latest record.` }));
    expect(await proposalPanel().findByRole("heading", { name: `Case ${OTHER_CASE_ID}: no proposal open` })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(OTHER_SCHEME_NAME)).toBeTruthy());
    expect(api.calls.some((call) => call.url === `${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`)).toBe(true);
  });

  it("shows a 403 on the records once, and does not read them again when the client is picked again", async () => {
    const api = await start(routes({ records: () => json(403, {}) }));
    await openClientTab();
    search("Pemb");
    fireEvent.click(await proposalPanel().findByRole("button", { name: CLIENT_BUTTON }));
    expect(
      await proposalPanel().findByText(
        "Assist could not read the case records of this client. SchemeServe returned status 403: a record of the list may belong to another site.",
      ),
    ).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: CLIENT_BUTTON }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(clientRecordCalls(api)).toHaveLength(1);
  });

  it("drops the records of a pick that arrive after a new search starts", async () => {
    const records = deferred<Response>();
    let searches = 0;
    await start(
      routes({
        clients: () => {
          searches += 1;
          return json(200, searches === 1 ? clientPage() : clientPage([clientItem(700102, OTHER_CLIENT_NAME, "CL-0102")]));
        },
        records: () => records.promise,
      }),
    );
    await openClientTab();
    search("Pemb");
    fireEvent.click(await proposalPanel().findByRole("button", { name: CLIENT_BUTTON }));
    search("Pembury");
    await waitFor(() => expect(clientRows()).toHaveLength(1));
    await act(async () => {
      records.resolve(json(200, clientRecords()));
      await records.promise;
    });
    expect(proposalPanel().queryByRole("heading", { name: `Case records of ${CLIENT_NAME}` })).toBeNull();
    expect(proposalPanel().queryByRole("list", { name: "Case records of the client" })).toBeNull();
    expect(within(clientRows()[0]).queryByText("picked")).toBeNull();
  });

  it("drops the records of an earlier pick that arrive after a later pick", async () => {
    const first = deferred<Response>();
    let call = 0;
    await start(
      routes({
        records: () => {
          call += 1;
          if (call === 1) return first.promise;
          const page = clientRecords();
          return json(200, { ...page, totalItemCount: 1, items: [(page.items as Node[])[2]] });
        },
      }),
    );
    await openClientTab();
    search("Pemb");
    fireEvent.click(await proposalPanel().findByRole("button", { name: CLIENT_BUTTON }));
    fireEvent.click(proposalPanel().getByRole("button", { name: OTHER_CLIENT_BUTTON }));
    await waitFor(() => expect(recordRows()).toHaveLength(1));
    await act(async () => {
      first.resolve(json(200, clientRecords()));
      await first.promise;
    });
    expect(recordRows()).toHaveLength(1);
    expect(proposalPanel().getByRole("heading", { name: `Case records of ${OTHER_CLIENT_NAME}` })).toBeTruthy();
  });
});

describe("client names stay in React state", () => {
  it("lists the search and the records as sources with counts, and no name or search text", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByText("Client search")).toBeTruthy();
    expect(sources.getByText("2 clients, 2 matching clients")).toBeTruthy();
    expect(sources.getByText("Case records of the picked client")).toBeTruthy();
    expect(sources.getByText("3 case records, 3 matching case records")).toBeTruthy();
    const text = contextPanel().getByRole("list", { name: "Sources" }).textContent ?? "";
    for (const value of [CLIENT_NAME, OTHER_CLIENT_NAME, "Pemb", "CL-0101"]) expect(text).not.toContain(value);
  });

  it("gives Sources that hold counts and the path with the client id only", () => {
    const state: ClientSearchState = {
      revision: 1,
      search: {
        kind: "listed",
        query: "Pemb",
        clients: [
          { clientId: CLIENT_ID, clientRef: "CL-0101", name: CLIENT_NAME, title: "", firstname: "", surname: "", badClient: false },
        ],
        total: 1,
        problems: 0,
        more: false,
        readAt: "2030-01-01T00:00:00.000Z",
      },
      picked: {
        client: { clientId: CLIENT_ID, clientRef: "CL-0101", name: CLIENT_NAME, title: "", firstname: "", surname: "", badClient: false },
        records: {
          kind: "listed",
          rows: [],
          total: 0,
          problems: 0,
          path: `/cases/caserecords/?Clients=${CLIENT_ID}&Skip=0&Size=100`,
          readAt: "2030-01-01T00:00:01.000Z",
        },
      },
    };
    const context = clientSearchContext(state, "dev");
    const text = JSON.stringify(context);
    for (const value of [CLIENT_NAME, "Pemb", "CL-0101"]) expect(text).not.toContain(value);
    expect(context.sources.map((source) => source.path)).toEqual([
      "/clients/?search=(not kept)&Size=100&Skip=0",
      `/cases/caserecords/?Clients=${CLIENT_ID}&Skip=0&Size=100`,
    ]);
  });

  it("writes no client name and no search text to browser storage", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [CLIENT_NAME, OTHER_CLIENT_NAME, "Pemb", "CL-0101", String(CLIENT_ID)]) expect(stored).not.toContain(value);
  });

  it("puts no client name or search text in the conversation", async () => {
    await start();
    await openClientTab();
    search("Pemb");
    await pickClient();
    const conversation = screen.getByRole("region", { name: "Conversation" }).textContent ?? "";
    for (const value of [CLIENT_NAME, OTHER_CLIENT_NAME, "Pemb"]) expect(conversation).not.toContain(value);
  });
});
