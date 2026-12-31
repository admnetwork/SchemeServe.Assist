// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { openCookieSession, SESSION_ENDED_MESSAGE } from "../../client/cookie-session";
import { SEARCH_SIZE } from "../../client/schemes";
import { foundAgent, foundClient, foundRecord, listOf, NOTHING_FOUND } from "../../../test/find-answers";
import type { FindPurpose } from "../../jobs/find/kinds";
import { useFind } from "../../jobs/find/useFind";
import { App } from "../App";
import { FindDialog } from "./FindDialog";
import { FindLayer } from "./FindLayer";

vi.mock("../../client/retry", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/retry")>()), READ_PAUSE_MS: 0 }));

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };

// Synthetic schemes in the camelCase shape that Core sends.
function item(schemeId: number, name = `Synthetic scheme ${schemeId}`) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function devSession() {
  const result = openCookieSession(PAGE);
  if (!result.ok) throw new Error(`no session: ${result.kind}`);
  return result.session;
}

// The handler answers for the schemes. Each other search gets its answer from more, and no match without it.
function renderPanel(handler: FetchHandler, more: Record<string, FetchHandler> = {}, props: { purpose?: FindPurpose; openSchemeId?: number; casesOff?: boolean } = {}) {
  const answers: Record<string, FetchHandler> = { ...NOTHING_FOUND, ...more };
  const api = fakeFetch((url, init) => {
    const { pathname } = new URL(url);
    return pathname.startsWith("/schemes/") ? handler(url, init) : (answers[`GET ${pathname}`]?.(url, init) ?? json(404, {}));
  });
  const [onOpen, onCase, onClose, onSessionEnded] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const session = devSession();
  const [button, picked] = [{ current: null }, { current: false }];
  function Panel() {
    const state = useFind({ session, fetch: api.fetch, onSessionEnded });
    const dialog = <FindDialog id="find" find={state} purpose={props.purpose ?? "open"} openSchemeId={props.openSchemeId} casesOff={props.casesOff ?? false} onScheme={onOpen} onCase={onCase} onClose={onClose} />;
    return (
      <FindLayer dialog={dialog} button={button} picked={picked}>
        <p>Made-up page</p>
      </FindLayer>
    );
  }
  render(<Panel />);
  const schemeCalls = () => api.calls.filter(({ url }) => new URL(url).pathname.startsWith("/schemes/"));
  return { api, schemeCalls, onOpen, onCase, onClose, onSessionEnded };
}

const group = (name: string) => within(screen.getByRole("region", { name }));

function find(text: string) {
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
}

afterEach(cleanup);

describe("FindDialog: the schemes", () => {
  it("finds schemes by part of the name and shows name and id in mono", async () => {
    const { schemeCalls } = renderPanel(() => json(200, page([item(101, "Synthetic motor"), item(102, "Synthetic home")])));
    find("Synthetic");
    const row = await screen.findByRole("button", { name: "Open Synthetic motor, id 101" });
    expect(within(row).getByText("101").className).toMatch(/\bmono\b/);
    expect(screen.getByRole("button", { name: "Open Synthetic home, id 102" })).toBeTruthy();
    expect(schemeCalls()).toHaveLength(1);
    const url = new URL(schemeCalls()[0].url);
    expect(url.origin + url.pathname).toBe(`${DEV}/schemes/`);
    expect(url.searchParams.get("Search")).toBe("Synthetic");
    expect(url.searchParams.get("Size")).toBe("100");
    expect(schemeCalls()[0].init.method).toBe("GET");
  });

  it("reads one scheme when the text is an id", async () => {
    const { schemeCalls } = renderPanel(() => json(200, item(4321)));
    find("4321");
    expect(await screen.findByRole("button", { name: "Open Synthetic scheme 4321, id 4321" })).toBeTruthy();
    expect(schemeCalls().map((call) => [call.init.method, call.url])).toEqual([["GET", `${DEV}/schemes/4321`]]);
  });

  it("opens the chosen row with Saved by default", async () => {
    const { onOpen } = renderPanel(() => json(200, page([item(7, "Synthetic fleet")])));
    expect((screen.getByRole("radio", { name: "Saved" }) as HTMLInputElement).checked).toBe(true);
    find("fleet");
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic fleet, id 7" }));
    expect(onOpen).toHaveBeenCalledWith({ schemeId: 7, name: "Synthetic fleet", version: "saved" });
  });

  it("opens the chosen row with Published when the person chooses it", async () => {
    const { onOpen } = renderPanel(() => json(200, page([item(8, "Synthetic yacht")])));
    find("yacht");
    fireEvent.click(screen.getByRole("radio", { name: "Published" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic yacht, id 8" }));
    expect(onOpen).toHaveBeenCalledWith({ schemeId: 8, name: "Synthetic yacht", version: "published" });
  });

  it("says that a full page of 100 has more", async () => {
    renderPanel(() => json(200, page(Array.from({ length: SEARCH_SIZE }, (_, index) => item(index + 1)))));
    find("Synthetic");
    expect(await screen.findByText("Showing 100 of more. Type more of the name.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Open Synthetic scheme/ })).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Show 90 more" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open Synthetic scheme 11, id 11" }));
    expect(screen.getAllByRole("button", { name: /^Open Synthetic scheme/ })).toHaveLength(100);
  });

  it("does not say there are more when the page is not full", async () => {
    renderPanel(() => json(200, page([item(1)])));
    find("Synthetic");
    await screen.findByRole("button", { name: "Open Synthetic scheme 1, id 1" });
    expect(screen.queryByText("Showing 100 of more. Type more of the name.")).toBeNull();
  });

  it("says when no scheme matches", async () => {
    renderPanel(() => json(200, page([])));
    find("Nothing like this");
    expect(await screen.findByText("No scheme matches.")).toBeTruthy();
  });

  it("shows an API failure in the panel and keeps the panel open", async () => {
    const { onClose, onOpen } = renderPanel(() => json(400, { message: "boom" }));
    find("Synthetic");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Assist could not read the schemes. SchemeServe returned status 400.");
    expect(screen.getByLabelText("Scheme name or id")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("shows a network failure in the panel", async () => {
    renderPanel(() => {
      throw new TypeError("offline");
    });
    find("Synthetic");
    expect((await screen.findByRole("alert")).textContent).toBe("Assist could not read the schemes. Assist could not connect to SchemeServe.");
  });

  it("sends a search for 24/7 as Search=24%2F7", async () => {
    const { schemeCalls } = renderPanel(() => json(200, page([item(247, "Synthetic 24/7 cover")])));
    find("24/7");
    expect(await screen.findByRole("button", { name: "Open Synthetic 24/7 cover, id 247" })).toBeTruthy();
    expect(schemeCalls().map((call) => call.url)).toEqual([`${DEV}/schemes/?Search=24%2F7&Size=100`]);
  });

  it("says that no scheme matches when no scheme has the id", async () => {
    renderPanel(() => json(404, {}));
    find("404");
    expect(await screen.findByText("No scheme matches.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says that the person has no access when Core refuses the id with 403", async () => {
    renderPanel(() => json(403, {}));
    find("77");
    expect((await screen.findByRole("alert")).textContent).toBe("You do not have access to scheme 77.");
    expect(screen.queryByText("No scheme matches.")).toBeNull();
  });

  it("names a scheme without a name by its id", async () => {
    renderPanel(() => json(200, page([{ ...item(31), name: "" }])));
    find("Synthetic");
    expect(await screen.findByRole("button", { name: "Open scheme 31" })).toBeTruthy();
  });

  it("drops a late answer from an earlier search", async () => {
    const first = deferred<Response>();
    const { schemeCalls } = renderPanel((url) => (url.includes("Search=alpha") ? first.promise : json(200, page([item(2, "Synthetic beta")]))));
    find("alpha");
    find("beta");
    expect(await screen.findByRole("button", { name: "Open Synthetic beta, id 2" })).toBeTruthy();
    first.resolve(json(200, page([item(1, "Synthetic alpha")])));
    await waitFor(() => expect(schemeCalls()).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByRole("button", { name: "Open Synthetic alpha, id 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Synthetic beta, id 2" })).toBeTruthy();
  });

  it("keeps Find usable and the focus in the panel while a search runs", async () => {
    const held = deferred<Response>();
    const { onClose } = renderPanel(() => held.promise);
    const box = screen.getByLabelText("Scheme name or id");
    find("Synthetic");
    expect((await screen.findByText("Finding schemes")).closest(".working-line")).not.toBeNull();
    const button = screen.getByRole("button", { name: "Find" });
    expect(button.hasAttribute("disabled")).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    held.resolve(json(200, page([])));
  });

  it("calls onSessionEnded and leaves Finding schemes when the session ends", async () => {
    const { onSessionEnded } = renderPanel(() => json(401, {}));
    find("Synthetic");
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Finding schemes")).toBeNull();
  });

  it("closes with the Close button and with Escape", () => {
    const { onClose } = renderPanel(() => json(200, page([])));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(screen.getByLabelText("Scheme name or id"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("puts the focus in the text box when it opens", () => {
    renderPanel(() => json(200, page([])));
    expect(document.activeElement).toBe(screen.getByLabelText("Scheme name or id"));
  });
});

describe("FindDialog: the cases", () => {
  const CASES = {
    "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Bakery")])),
    "GET /agents/": () => json(200, listOf([foundAgent(61, "Harbour Brokers")])),
    "GET /cases/caserecords/": (url: string) => json(200, listOf(url.includes("Clients=") ? [foundRecord(9003, 502, { schemeId: 40 }), foundRecord(9001, 502)] : [foundRecord(9004, 503)])),
  };

  it("is one dialog with one box, which names each thing that it finds", () => {
    renderPanel(() => json(200, page([])));
    const dialog = screen.getByRole("dialog", { name: "Open or find" });
    expect(dialog.getAttribute("data-clarity-mask")).toBe("true");
    expect(within(dialog).getByRole("searchbox", { name: "What do you want to find? Scheme name or id Case id Case record id Client name Agent name" })).toBeTruthy();
  });

  it("shows each kind of result under its own heading, and gives the picked case", async () => {
    const { onCase } = renderPanel(() => json(200, page([item(7, "Harbour Fleet")])), CASES, { openSchemeId: 12 });
    find("harbour");
    const byClient = await group("Cases by client name").findByRole("button", { name: /Harbour Bakery case 502 record 9003/ });
    expect(byClient.textContent).toContain("on scheme 40");
    expect(byClient.textContent).toContain("2 records found");
    const byAgent = group("Cases by agent name").getByRole("button", { name: /Harbour Brokers case 503/ });
    expect(byAgent.textContent).not.toContain("on scheme");
    expect(group("Schemes").getByRole("button", { name: "Open Harbour Fleet, id 7" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Schemes: 1 result. Cases by client name: 1 result. Cases by agent name: 1 result.");
    fireEvent.click(byClient);
    expect(onCase).toHaveBeenCalledWith(expect.objectContaining({ row: expect.objectContaining({ caseId: 502, caseRecordId: 9003, schemeId: 40 }) }), "client");
  });

  it("shows a failed search as a failure in its own group, and searches that group again", async () => {
    let isDown = true;
    renderPanel(() => json(200, page([item(7, "Harbour Fleet")])), { ...CASES, "GET /clients/": () => (isDown ? json(400, {}) : json(200, listOf([]))) });
    find("harbour");
    const clients = group("Cases by client name");
    expect((await clients.findByRole("alert")).textContent).toBe("Assist could not search the clients. SchemeServe returned status 400.");
    expect(clients.queryByText("No client matches.")).toBeNull();
    expect(group("Schemes").getByRole("button", { name: "Open Harbour Fleet, id 7" })).toBeTruthy();
    isDown = false;
    fireEvent.click(clients.getByRole("button", { name: "Try again" }));
    expect(await clients.findByText("No client matches.")).toBeTruthy();
    expect(clients.queryByRole("alert")).toBeNull();
  });

  it("opens no case during a run", async () => {
    const { onCase } = renderPanel(() => json(200, page([])), CASES, { casesOff: true });
    find("harbour");
    const row = await group("Cases by client name").findByRole<HTMLButtonElement>("button", { name: /case 502/ });
    expect(row.disabled).toBe(true);
    fireEvent.click(row);
    expect(onCase).not.toHaveBeenCalled();
  });

  it("finds schemes only when the person goes on with a scheme", async () => {
    const { api } = renderPanel(() => json(200, page([item(7, "Harbour Fleet")])), CASES, { purpose: "rules" });
    expect(screen.queryByLabelText("Client name")).toBeNull();
    find("harbour");
    await screen.findByRole("button", { name: "Open Harbour Fleet, id 7" });
    expect(api.calls).toHaveLength(1);
  });
});

describe("Open or find in the subject bar", () => {
  // The table key is the route without the query. A handler reads the query from the parsed URL.
  function routes(extra: Record<string, FetchHandler> = {}) {
    const table: Record<string, FetchHandler> = {
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
      ...extra,
    };
    return fakeFetch((url, init) => {
      const parsed = new URL(url, "https://assist.invalid");
      const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
      const handler = table[key];
      return handler ? handler(url, init) : json(404, { error: "not_found" });
    });
  }

  // The schemes list route. It answers only a search for the given text with Size=100.
  function schemesRoute(search: string, items: unknown[]): Record<string, FetchHandler> {
    return {
      [`${DEV}/schemes/`]: (url) => {
        const query = new URL(url).searchParams;
        return query.get("Search") === search && query.get("Size") === "100" ? json(200, page(items)) : json(400, {});
      },
    };
  }

  it("opens the panel, finds a scheme, and closes the panel on a choice", async () => {
    const api = routes(schemesRoute("Synthetic", [item(55, "Synthetic cargo")]));
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    const open = screen.getByRole("button", { name: "Open or find" });
    expect(open.hasAttribute("disabled")).toBe(false);
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    find("Synthetic");
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    await waitFor(() => expect(screen.queryByLabelText("Scheme name or id")).toBeNull());
    expect(document.activeElement).toBe(open);
    // Every call after the start is a GET to SchemeServe. Nothing goes to the Assist API.
    const later = api.calls.filter((call) => call.url !== SESSION_URL);
    expect(later.every((call) => call.init.method === "GET" && call.url.startsWith(`${DEV}/`))).toBe(true);
    expect(api.calls.filter((call) => call.url.startsWith("/apps/assist/api/"))).toHaveLength(1);
  });

  it("returns the focus to Open or find after Escape", async () => {
    const api = routes();
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    const open = screen.getByRole("button", { name: "Open or find" });
    fireEvent.click(open);
    fireEvent.keyDown(screen.getByLabelText("Scheme name or id"), { key: "Escape" });
    expect(screen.queryByLabelText("Scheme name or id")).toBeNull();
    expect(document.activeElement).toBe(open);
    expect(open.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the ended message when SchemeServe answers 401 in cookie mode", async () => {
    const api = routes({ [`${DEV}/schemes/`]: () => json(401, {}) });
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    find("Synthetic");
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
    expect(screen.queryByLabelText("Scheme name or id")).toBeNull();
  });

  it("writes no scheme data to browser storage", async () => {
    const api = routes(schemesRoute("Synthetic", [item(56, "Synthetic marine")]));
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    find("Synthetic");
    await screen.findByRole("button", { name: "Open Synthetic marine, id 56" });
    const stored = [localStorage, sessionStorage].flatMap((store) =>
      Array.from({ length: store.length }, (_, index) => store.getItem(store.key(index) ?? "") ?? ""),
    );
    expect(stored.some((value) => value.includes("Synthetic marine"))).toBe(false);
  });
});
