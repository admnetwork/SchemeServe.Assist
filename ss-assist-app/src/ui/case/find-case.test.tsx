// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pageRaw from "../../../test/fixtures/case/record-page.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";

// Slice 4 Task 4: the find panel and the case records of the open scheme. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
// The synthetic page holds three records of scheme 800001. Case 910001 has two of them: 900002 and 900001.
const SCHEME_ID = 800001;
const SCHEME_NAME = "Synthetic cargo";
const LIST_URL = `${DEV}/cases/caserecords/`;
const TWO_RECORD_CASE = 910001;

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

type Node = Record<string, unknown>;

function recordPage(): Node {
  return JSON.parse(pageRaw) as Node;
}

// A page of the list with a total larger than the page, so that "Read the next 100" shows.
function largePage(skip: number, total: number): Node {
  const base = recordPage();
  const template = (base.items as Node[])[0];
  const count = Math.min(100, total - skip);
  const items = Array.from({ length: count }, (_value, index) => ({
    ...template,
    caseRecordId: 950000 - skip - index,
    caseId: 960000 - skip - index,
  }));
  return { ...base, skip, totalItemCount: total, items };
}

// GET /cases/caserecords/{id} for the open of a picked case.
function caseRecord(caseRecordId: number, caseId: number) {
  return {
    lcid: 2057,
    status: "On Cover",
    type: "Adjustment",
    inceptionDate: "2030-02-01T00:00:00",
    expiryDate: "2031-01-31T00:00:00",
    questionSetId: 9,
    caseId,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId,
    clientId: 700001,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremium: 1033,
  };
}

function routes(list: FetchHandler = () => json(200, recordPage()), extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [LIST_URL]: (url, init) => {
      const params = new URL(url).searchParams;
      if (params.has("Cases")) {
        const caseId = Number(params.get("Cases"));
        const items = (recordPage().items as Node[]).filter((item) => item.caseId === caseId);
        return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });
      }
      return list(url, init);
    },
    [`${DEV}/cases/caserecords/900002`]: () => json(200, caseRecord(900002, TWO_RECORD_CASE)),
    [`${DEV}/cases/${TWO_RECORD_CASE}/history`]: () => json(200, { ...recordPage(), items: [] , totalItemCount: 0 }),
    [`${DEV}/cases/caserecords/900002/referrals`]: () => json(200, []),
    [`${DEV}/cases/caserecords/900002/answers`]: () => json(200, []),
    ...extra,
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

// "Open or find" with a scheme open. The find panel takes the proposal column.
function openFind() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  return proposalPanel().getByRole("heading", { name: `Find a case on ${SCHEME_NAME}` });
}

// A status or type check box of the filters.
function check(group: "Status" | "Type", name: string) {
  fireEvent.click(within(proposalPanel().getByRole("group", { name: group })).getByRole("checkbox", { name }));
}

function schemeListCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(LIST_URL) && new URL(call.url).searchParams.has("Schemes"));
}

function recordRows() {
  return within(proposalPanel().getByRole("list", { name: "Case records" })).queryAllByRole("listitem");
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

describe("the find panel", () => {
  it("opens in the proposal column from Open or find, with three tabs", async () => {
    await start();
    await openScheme();
    openFind();
    const tabs = proposalPanel().getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["Cases of this scheme", "Client name", "Case id"]);
    expect(proposalPanel().getByRole("tab", { name: "Cases of this scheme" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens no scheme search over the find panel when a scheme is open, and Change scheme opens it", async () => {
    await start();
    await openScheme();
    openFind();
    expect(screen.queryByLabelText("Scheme name or id")).toBeNull();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change scheme" }));
    expect(screen.getByLabelText("Scheme name or id")).toBeTruthy();
    // The scheme search has no case id field. The Case id tab is the one place for it.
    expect(within(document.getElementById("find-scheme") as HTMLElement).queryByLabelText("Case id")).toBeNull();
  });

  it("keeps the open case while the find panel shows, and the case chip shows the case again", async () => {
    await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    fireEvent.click(within(recordRows()[1]).getByRole("button", { name: `Open case ${TWO_RECORD_CASE}. Opens its latest record.` }));
    await proposalPanel().findByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` });
    openFind();
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(TWO_RECORD_CASE))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Show case ${TWO_RECORD_CASE}, record 900002` }));
    expect(await proposalPanel().findByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` })).toBeTruthy();
  });

  it("marks the case chip as off while a scheme open runs, and a click then keeps the proposal column", async () => {
    const held = deferred<Response>();
    let reads = 0;
    await start(
      routes(undefined, {
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => {
          reads += 1;
          return reads === 1 ? json(200, JSON.parse(validRaw)) : held.promise;
        },
      }),
    );
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    fireEvent.click(within(recordRows()[1]).getByRole("button", { name: `Open case ${TWO_RECORD_CASE}. Opens its latest record.` }));
    await proposalPanel().findByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` });
    const chip = () => screen.getByRole("button", { name: `Show case ${TWO_RECORD_CASE}, record 900002` });
    expect(chip().getAttribute("aria-disabled")).toBeNull();
    // Open the same scheme again. Its question set read waits, so a loop runs.
    openFind();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change scheme" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await waitFor(() => expect(reads).toBe(2));
    expect(chip().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(chip());
    expect(proposalPanel().queryByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` })).toBeNull();
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await held.promise;
    });
  });

  it("does not replace a scheme open in progress, so its failure reason still shows", async () => {
    const held = deferred<Response>();
    let reads = 0;
    await start(
      routes(undefined, {
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => {
          reads += 1;
          return reads === 1 ? json(200, JSON.parse(validRaw)) : held.promise;
        },
      }),
    );
    await openScheme();
    openFind();
    // Open the same scheme again. Its question set read waits.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change scheme" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await waitFor(() => expect(reads).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    expect(proposalPanel().queryByRole("heading", { name: `Find a case on ${SCHEME_NAME}` })).toBeNull();
    await act(async () => {
      held.resolve(json(500, {}));
      await held.promise;
    });
    expect(
      await proposalPanel().findByText("Assist could not read the question set from SchemeServe. SchemeServe returned status 500.", { exact: false }),
    ).toBeTruthy();
  });

  it("opens the scheme search when no scheme is open, asks for a scheme on the scheme tab, and sends no list call", async () => {
    const api = await start();
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    expect(screen.getByLabelText("Scheme name or id")).toBeTruthy();
    expect(await proposalPanel().findByText("Open a scheme to list its case records.")).toBeTruthy();
    expect(schemeListCalls(api)).toHaveLength(0);
  });

  it("opens a case from the Case id tab", async () => {
    await start();
    await openScheme();
    openFind();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Case id" }));
    fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: String(TWO_RECORD_CASE) } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Open case" }));
    expect(await proposalPanel().findByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` })).toBeTruthy();
  });
});

describe("the case records of the open scheme", () => {
  it("reads one page with Schemes=<id> and no SortBy, and shows one row for each record, newest first", async () => {
    const api = await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    const calls = schemeListCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${LIST_URL}?Schemes=${SCHEME_ID}&Skip=0&Size=100`);
    expect(calls[0].init.method).toBe("GET");
    const text = recordRows().map((row) => row.textContent ?? "");
    expect(text[0]).toContain("case 910002");
    expect(text[0]).toContain("record 900003");
    expect(text[1]).toContain("record 900002");
    expect(text[2]).toContain("record 900001");
  });

  it("shows the case id, the record id, the client id, the type, the status, the inception date, the total premium, and the referred mark", async () => {
    await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    const row = within(recordRows()[0]);
    for (const text of ["case 910002", "record 900003", "client 700001", "First Premium", "Quotation", "Referred", "2030-02-01", "1,033.00"]) {
      expect(row.getByText(text, { exact: false })).toBeTruthy();
    }
    expect(within(recordRows()[1]).queryByText("Referred")).toBeNull();
  });

  it("shows two rows for a case with two records, and marks them", async () => {
    await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    const rows = recordRows().filter((row) => (row.textContent ?? "").includes(`case ${TWO_RECORD_CASE}`));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(within(row).getByText("2 records of this case in the list")).toBeTruthy();
  });

  it("says how many records it shows of how many match", async () => {
    await start();
    await openScheme();
    openFind();
    expect(await proposalPanel().findByText("Showing 3 of 3 case records, newest first.", { exact: false })).toBeTruthy();
  });

  it("sends the query of each filter, and no SortBy", async () => {
    const api = await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    check("Status", "On Cover");
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(2));
    check("Status", "Pending (Invited)");
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(3));
    check("Type", "First Premium");
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(4));
    check("Type", "Renewal");
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(5));
    fireEvent.change(proposalPanel().getByLabelText("Date"), { target: { value: "InceptionDate" } });
    fireEvent.change(proposalPanel().getByLabelText("From"), { target: { value: "2026-11-20" } });
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(6));
    fireEvent.change(proposalPanel().getByLabelText("To"), { target: { value: "2026-11-26" } });
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(7));
    const filters = `Schemes=${SCHEME_ID}&Statuses=On%20Cover&Statuses=Pending&Types=First%20Premium&Types=Renewal`;
    const urls = schemeListCalls(api).map((call) => call.url);
    expect(urls.slice(1)).toEqual([
      `${LIST_URL}?Schemes=${SCHEME_ID}&Statuses=On%20Cover&Skip=0&Size=100`,
      `${LIST_URL}?Schemes=${SCHEME_ID}&Statuses=On%20Cover&Statuses=Pending&Skip=0&Size=100`,
      `${LIST_URL}?Schemes=${SCHEME_ID}&Statuses=On%20Cover&Statuses=Pending&Types=First%20Premium&Skip=0&Size=100`,
      `${LIST_URL}?${filters}&Skip=0&Size=100`,
      `${LIST_URL}?${filters}&DateType=InceptionDate&StartDate=2026-11-20&Skip=0&Size=100`,
      `${LIST_URL}?${filters}&DateType=InceptionDate&StartDate=2026-11-20&EndDate=2026-11-26&Skip=0&Size=100`,
    ]);
    for (const url of urls) expect(url).not.toMatch(/SortBy|SortDirection/);
  });

  it("says that the From date is after the To date, and sends no call", async () => {
    const api = await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    fireEvent.change(proposalPanel().getByLabelText("From"), { target: { value: "2026-11-27" } });
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(2));
    fireEvent.change(proposalPanel().getByLabelText("To"), { target: { value: "2026-11-26" } });
    expect(await proposalPanel().findByText("The From date is after the To date.")).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(schemeListCalls(api)).toHaveLength(2);
    expect(proposalPanel().queryByRole("list", { name: "Case records" })).toBeNull();
  });

  it("offers the 12 statuses: the 10 targets, then Error and Imminent, and shows Pending as Pending (Invited)", async () => {
    await start();
    await openScheme();
    openFind();
    const options = within(proposalPanel().getByRole("group", { name: "Status" }))
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);
    expect(options).toEqual([
      "Quotation",
      "Cancelled",
      "Declined",
      "Draft",
      "Lapsed",
      "More Info",
      "NTU",
      "On Cover",
      "Pending (Invited)",
      "User Saved",
      "Error",
      "Imminent",
    ]);
    const types = within(proposalPanel().getByRole("group", { name: "Type" }))
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);
    expect(types).toEqual(["First Premium", "Adjustment", "Renewal"]);
  });

  it("clears the filters and reads the list again", async () => {
    const api = await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    check("Status", "Draft");
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(2));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(schemeListCalls(api)).toHaveLength(3));
    expect(schemeListCalls(api)[2].url).toBe(`${LIST_URL}?Schemes=${SCHEME_ID}&Skip=0&Size=100`);
  });

  it("reads the next 100 with Skip, and adds the rows", async () => {
    const api = await start(routes((url) => json(200, largePage(Number(new URL(url).searchParams.get("Skip")), 150))));
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(100));
    expect(proposalPanel().getByText("Showing 100 of 150 case records, newest first.", { exact: false })).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read the next 100" }));
    await waitFor(() => expect(recordRows()).toHaveLength(150));
    expect(schemeListCalls(api).map((call) => call.url)).toEqual([
      `${LIST_URL}?Schemes=${SCHEME_ID}&Skip=0&Size=100`,
      `${LIST_URL}?Schemes=${SCHEME_ID}&Skip=100&Size=100`,
    ]);
    expect(proposalPanel().queryByRole("button", { name: "Read the next 100" })).toBeNull();
  });

  it("lists the page of records as a source in Context, with its count", async () => {
    await start(routes((url) => json(200, largePage(Number(new URL(url).searchParams.get("Skip")), 150))));
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(100));
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByText("Case records of the scheme")).toBeTruthy();
    expect(sources.getByText("100 case records, 150 matching case records")).toBeTruthy();
    expect(sources.getByText("50 matching case records not read yet. The list reads 100 at a time.")).toBeTruthy();
    expect(sources.getByText(SCHEME_NAME)).toBeTruthy();
    expect(sources.getByText("1 scheme, name and id only")).toBeTruthy();
    expect(sources.getByText("No case is open, so no answers or referrals were read.")).toBeTruthy();
  });

  it("opens the case of a picked row", async () => {
    await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    fireEvent.click(within(recordRows()[1]).getByRole("button", { name: `Open case ${TWO_RECORD_CASE}. Opens its latest record.` }));
    expect(await proposalPanel().findByRole("heading", { name: `Case ${TWO_RECORD_CASE}: no proposal open` })).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(TWO_RECORD_CASE))).toBeTruthy();
  });

  it("shows a 403 once and does not read the list again", async () => {
    const api = await start(routes(() => json(403, {})));
    await openScheme();
    openFind();
    expect(
      await proposalPanel().findByText(
        "Assist could not read the case records of this scheme. SchemeServe returned status 403: a record of the list may belong to another site.",
      ),
    ).toBeTruthy();
    // Close the find panel and open it again. The 403 stays, and no call goes again.
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    openFind();
    await act(async () => {
      await Promise.resolve();
    });
    expect(schemeListCalls(api)).toHaveLength(1);
  });

  it("drops the reply of an earlier filter that arrives after a later one", async () => {
    const first = deferred<Response>();
    let call = 0;
    await start(
      routes(() => {
        call += 1;
        return call === 1 ? first.promise : json(200, { ...recordPage(), totalItemCount: 1, items: [(recordPage().items as Node[])[0]] });
      }),
    );
    await openScheme();
    openFind();
    check("Status", "Quotation");
    await waitFor(() => expect(recordRows()).toHaveLength(1));
    await act(async () => {
      first.resolve(json(200, recordPage()));
      await first.promise;
    });
    expect(recordRows()).toHaveLength(1);
    expect(proposalPanel().getByText("Showing 1 of 1 case record, newest first.", { exact: false })).toBeTruthy();
  });

  it("writes nothing new to browser storage", async () => {
    await start();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    check("Status", "On Cover");
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of ["900003", "910001", "700001", "On Cover", "Quotation", "caseRecordId"]) expect(stored).not.toContain(value);
  });
});

// Slice 4 Task 7: the canvas note "findpanel" and artboard C10a. Below 1000 with the find panel open, Context
// collapses to its rail, and a record row keeps every field on two lines.
describe("the find panel at a narrow width", () => {
  // jsdom measures no width. The fake observer gives the workspace its width.
  function narrowTo(width: number) {
    let report: ((value: number) => void) | undefined;
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        report = (value) => callback([{ contentRect: { width: value } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    return () => act(() => report!(width));
  }

  afterEach(() => vi.unstubAllGlobals());

  it("collapses Context to its rail at 900, and each record row keeps every field on two lines", async () => {
    const resize = narrowTo(900);
    await start();
    resize();
    await openScheme();
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open context panel: 2 sources, 1 not read" })).toBeTruthy();
    const row = within(recordRows()[0]);
    for (const text of ["case 910002", "record 900003", "client 700001", "First Premium", "Quotation", "Referred", "2030-02-01", "1,033.00"]) {
      expect(row.getByText(text, { exact: false })).toBeTruthy();
    }
    expect(recordRows()[0].querySelectorAll(".find-case__line")).toHaveLength(2);
  });

  it("opens Context from its rail with one press, with the sources of the find", async () => {
    const resize = narrowTo(900);
    await start();
    resize();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    const rail = screen.getByRole("button", { name: "Open context panel: 2 sources, 1 not read" });
    fireEvent.click(rail);
    expect(rail.getAttribute("aria-expanded")).toBe("true");
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByText("Case records of the scheme")).toBeTruthy();
    expect(sources.getByText(SCHEME_NAME)).toBeTruthy();
    expect(sources.getByText("No case is open, so no answers or referrals were read.")).toBeTruthy();
    // The find panel stays beside the open Context.
    expect(recordRows()).toHaveLength(3);
  });

  it("keeps Context as a panel at 1040 with the find panel open", async () => {
    const resize = narrowTo(1040);
    await start();
    resize();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    expect(contextPanel().getByText("Case records of the scheme")).toBeTruthy();
  });

  it("brings the Context panel back when a picked row opens the case", async () => {
    const resize = narrowTo(900);
    await start();
    resize();
    await openScheme();
    openFind();
    await waitFor(() => expect(recordRows()).toHaveLength(3));
    expect(screen.getByRole("button", { name: /^Open context panel/ })).toBeTruthy();
    fireEvent.click(proposalPanel().getAllByRole("button", { name: `Open case ${TWO_RECORD_CASE}. Opens its latest record.` })[0]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull());
    expect(screen.getByRole("region", { name: "Context" })).toBeTruthy();
  });
});
