// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession, SESSION_ENDED_MESSAGE } from "../client/cookie-session";
import { SEARCH_SIZE } from "../client/schemes";
import type { Proposal } from "../domain/proposal";
import { App } from "./App";
import { LoopWorkspace } from "./LoopWorkspace";
import { PANEL_SIZES_KEY } from "./Workspace";
import { pickProposal } from "../../test/history";

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
// fakeAccessToken gives MasterAccountId 7.
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const OWN_ACCOUNT = 7;
const OTHER_ACCOUNT = 99;
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const COUNTS = "3 pages, 5 questions, 2 columns, 1 question trigger, 1 page trigger, 1 validator, 2 risk groups";
// The counts in the head of the source row. With Debug off, the calculation and underwriting pages do not count.
const SHOWN_COUNTS = "1 page, 4 questions";
const DEBUG_COUNTS = "3 pages, 5 questions";
const RISK_GROUPS_NOT_READ = "Risk groups: Core returns them only to a user of the owning account";
// Form names and texts from the synthetic fixture. None of them may reach storage or the Worker.
const SET_VALUES = ["ShopName", "StockItems", "BasicPremiumTotal", "Shop name", "Stock items"];

function validSet(): Record<string, unknown> {
  return JSON.parse(validRaw) as Record<string, unknown>;
}

// A synthetic scheme record in the camelCase shape that Core sends.
function scheme(schemeId = SCHEME_ID, name = SCHEME_NAME, masterAccountId = OWN_ACCOUNT) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The table key is the route without the query.
function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme(), scheme(66, "Synthetic marine")])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/schemes/66`]: () => json(200, scheme(66, "Synthetic marine")),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, validSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, validSet()),
    [`${DEV}/questionsets/scheme/66/saved`]: () => json(200, validSet()),
    // An open of the Saved version also reads the data lookups. Synthetic names.
    [`${DEV}/datalookups/`]: () => json(200, { ...page([{ dataLookupId: 41, displayName: "Synthetic list" }]), size: 100 }),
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

// From "Open or find" to a choice of a row, with the given version in the find panel.
async function openScheme(name = SCHEME_NAME, id = SCHEME_ID, version: "Saved" | "Published" = "Saved") {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  if (version === "Published") fireEvent.click(screen.getByRole("radio", { name: "Published" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}, id ${id}` }));
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

function actionPart() {
  return within(proposalPanel().getByRole("region", { name: "Action" }));
}

function chip() {
  return within(screen.getByRole("group", { name: "Open scheme" }));
}

function reads(api: ReturnType<typeof routes>, path: string) {
  return api.calls.filter((call) => call.url === `${DEV}${path}`);
}

// Resolve a held response, wait until the page reads its body, then let React finish its updates.
async function release(held: { resolve: (value: Response) => void }, response: Response) {
  held.resolve(response);
  await waitFor(() => expect(response.bodyUsed).toBe(true));
  await act(async () => {});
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

describe("open a scheme", () => {
  it("runs from Open or find to a proposal with one source row for the scheme", async () => {
    const api = await start();
    await openScheme();

    const panel = proposalPanel();
    expect(await panel.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` })).toBeTruthy();
    expect(actionPart().getByText("Code")).toBeTruthy();
    expect(panel.getByText("Nothing to confirm")).toBeTruthy();
    expect(panel.getByRole("button", { name: /^Confirm/ }).hasAttribute("disabled")).toBe(true);
    expect(panel.getByText("Not run")).toBeTruthy();

    // One row: name, environment tag, id in mono, time read, and the counts. It is open in place.
    const context = contextPanel();
    const sources = context.getByRole("list", { name: "Sources" });
    expect(Array.from(sources.children)).toHaveLength(1);
    const row = within(context.getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` }));
    const head = row.getByRole("button", { name: new RegExp(SCHEME_NAME) });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(within(head).getByText(SCHEME_NAME)).toBeTruthy();
    expect(within(head).getByText("DEV")).toBeTruthy();
    expect(within(head).getByText(String(SCHEME_ID)).tagName).toBe("CODE");
    expect(within(head).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(head).getByText(SHOWN_COUNTS)).toBeTruthy();
    expect(row.getByRole("group", { name: "Question-set pages" })).toBeTruthy();
    expect(context.queryByRole("button", { name: "Pages and questions" })).toBeNull();
    expect(context.queryByText(RISK_GROUPS_NOT_READ)).toBeNull();

    // The chip shows the name, the id in mono, and the version.
    expect(chip().getByText(SCHEME_NAME)).toBeTruthy();
    expect(chip().getByText(String(SCHEME_ID)).className).toMatch(/\bmono\b/);
    expect(chip().getByRole("button", { name: "Saved" }).getAttribute("aria-pressed")).toBe("true");
    expect(chip().getByRole("button", { name: "Published" }).getAttribute("aria-pressed")).toBe("false");

    expect(reads(api, `/schemes/${SCHEME_ID}`)).toHaveLength(1);
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(1);
  });

  it("shows no API path, read list, or field names when Debug is off", async () => {
    await start(routes({ [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const context = contextPanel();
    expect(context.queryByText(`/schemes/${SCHEME_ID}`)).toBeNull();
    expect(context.queryByText(`/questionsets/scheme/${SCHEME_ID}/saved`)).toBeNull();
    expect(context.queryByText("Question set, saved")).toBeNull();
    expect(context.queryByRole("button", { name: "Field names" })).toBeNull();
    expect(context.queryByText(COUNTS)).toBeNull();
    expect(context.getByText(SHOWN_COUNTS)).toBeTruthy();
    expect(context.queryByText("PageCalculation")).toBeNull();
  });

  it("shows each read with its API path, read time, counts, and field names when Debug is on", async () => {
    await start(routes({ [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    const reads = within(contextPanel().getByRole("list", { name: "Reads" }));
    expect(reads.getByText("Scheme")).toBeTruthy();
    expect(reads.getByText(`/schemes/${SCHEME_ID}`)).toBeTruthy();
    expect(reads.getByText("Question set, saved")).toBeTruthy();
    expect(reads.getByText(`/questionsets/scheme/${SCHEME_ID}/saved`)).toBeTruthy();
    expect(reads.getAllByText(/^read \d\d:\d\d:\d\d$/)).toHaveLength(2);
    expect(reads.getByText(COUNTS)).toBeTruthy();
    expect(reads.getByText("6 fields")).toBeTruthy();
    expect(reads.getAllByRole("button", { name: "Field names" })).toHaveLength(2);
    // With Debug on, the head counts the calculation and underwriting pages, as the tree shows them.
    expect(contextPanel().getByText(DEBUG_COUNTS)).toBeTruthy();
    expect(within(contextPanel().getByRole("group", { name: "Question-set pages" })).getAllByRole("button", { expanded: false })).toHaveLength(3);
  });

  it("shows the question set as a tree of pages in part 1", async () => {
    await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const tree = within(contextPanel().getByRole("group", { name: "Question-set pages" }));
    // Each page also has "Add a note" (slice 13 Task 28).
    const pages = tree.getAllByRole("button", { expanded: false });
    expect(pages.map((page) => page.getAttribute("aria-expanded"))).toEqual(["false"]);
    expect(tree.queryByText("ShopName")).toBeNull();
    fireEvent.click(pages[0]);
    expect(tree.getByText("ShopName")).toBeTruthy();
  });

  it("starts the tree closed for another proposal after a page is open on the first", async () => {
    await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await openScheme("Synthetic marine", 66);
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Open Synthetic marine" });

    const tree = within(contextPanel().getByRole("group", { name: "Question-set pages" }));
    fireEvent.click(tree.getAllByRole("button")[0]);
    expect(screen.getByText("ShopName")).toBeTruthy();

    // History selects proposal 1 with no Load stage between, so the same part 1 stays mounted.
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(contextPanel().getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` })).toBeTruthy();
    expect(screen.queryByText("ShopName")).toBeNull();
  });

  it("sends a GET for each SchemeServe call", async () => {
    const api = await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const schemeServe = api.calls.filter((call) => call.url.startsWith(`${DEV}/`));
    expect(schemeServe.length).toBeGreaterThan(2);
    expect(schemeServe.every((call) => call.init.method === "GET")).toBe(true);
  });

  it("sends no request to the Assist API and stores no question-set data", async () => {
    const api = await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    // The start session check is the only call to the Assist API.
    expect(api.calls.filter((call) => call.url.startsWith("/apps/assist/api/")).map((call) => call.url)).toEqual([SESSION_URL]);
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [...SET_VALUES, SCHEME_NAME]) expect(stored).not.toContain(value);
  });

  it("opens the published version when the find panel chooses it", async () => {
    const api = await start();
    await openScheme(SCHEME_NAME, SCHEME_ID, "Published");
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/published`)).toHaveLength(1);
    expect(chip().getByRole("button", { name: "Published" }).getAttribute("aria-pressed")).toBe("true");
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(0);
  });
});

describe("open a scheme, risk groups", () => {
  it("adds a not-read row when the list is empty and the scheme belongs to another account", async () => {
    const empty = { ...validSet(), riskGroups: [] };
    await start(
      routes({
        [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme(SCHEME_ID, SCHEME_NAME, OTHER_ACCOUNT)),
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, empty),
      }),
    );
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(contextPanel().getByText(RISK_GROUPS_NOT_READ)).toBeTruthy();
    expect(contextPanel().getByText("Not read")).toBeTruthy();
  });

  it("adds a not-read row when the list is empty and the scheme belongs to the session account", async () => {
    // A user in a sub-account of the owner is not a master user, so Core also gives an empty list.
    const empty = { ...validSet(), riskGroups: [] };
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, empty) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(contextPanel().getByText(RISK_GROUPS_NOT_READ)).toBeTruthy();
  });
});

describe("open a scheme, failures", () => {
  it("gives a blocking issue in part 2 and no tree when the question set does not parse", async () => {
    const broken = { ...validSet(), questionPages: "ShopName" };
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, broken) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(actionPart().getByText("Assist cannot read this question set")).toBeTruthy();
    expect(actionPart().getByText("SchemeServe sent the question set in a form that Assist does not expect. Assist runs no checks on it.")).toBeTruthy();
    expect(actionPart().getByText("Blocks sign-off")).toBeTruthy();
    // The place shows only in Debug.
    expect(actionPart().queryByText(/\$\.questionPages/)).toBeNull();
    // The reason names the place, never the input value.
    expect(actionPart().queryByText(/ShopName/)).toBeNull();
    expect(screen.queryByRole("group", { name: "Question-set pages", hidden: true })).toBeNull();
    // The row stays, with no counts.
    expect(contextPanel().getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` })).toBeTruthy();
    expect(contextPanel().queryByText(SHOWN_COUNTS)).toBeNull();
    expect(contextPanel().queryByText(COUNTS)).toBeNull();
    expect(screen.getByText("Proposal 1 has an issue that blocks sign-off.")).toBeTruthy();
  });

  it("shows a Load failure when the scheme read fails", async () => {
    const api = await start(routes({ [`${DEV}/schemes/${SCHEME_ID}`]: () => json(500, {}) }));
    await openScheme();
    expect(await proposalPanel().findByText("Load failed")).toBeTruthy();
    expect(proposalPanel().getByText("Blocks sign-off")).toBeTruthy();
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(0);
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("shows a Load failure when the question-set read fails", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(500, {}) }));
    await openScheme();
    expect(await proposalPanel().findByText("Load failed")).toBeTruthy();
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("shows the ended message when SchemeServe answers 401", async () => {
    await start(routes({ [`${DEV}/schemes/${SCHEME_ID}`]: () => json(401, {}) }));
    await openScheme();
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
  });
});

// Slice 19 Task 30: Published is the default (Nic, 2026-12-31).
describe("open a scheme at its Published version", () => {
  const PUBLISHED = `/questionsets/scheme/${SCHEME_ID}/published`;
  const SAVED = `/questionsets/scheme/${SCHEME_ID}/saved`;
  const NO_PUBLISHED = "This scheme has no published question set, so the Saved version is open.";
  async function openDefault() {
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  }
  const opened = (n: number) => proposalPanel().findByRole("heading", { name: `Proposal ${n}: Open ${SCHEME_NAME}` });

  it("is the default, and reads no Saved set", async () => {
    const api = await start();
    await openDefault();
    await opened(1);
    expect(chip().getByRole("button", { name: "Published" }).getAttribute("aria-pressed")).toBe("true");
    expect([reads(api, PUBLISHED).length, reads(api, SAVED).length]).toEqual([1, 0]);
  });

  it("opens Saved and says so when the scheme has no published set", async () => {
    await start(routes({ [`${DEV}${PUBLISHED}`]: () => json(404, {}) }));
    await openDefault();
    await opened(1);
    expect(chip().getByRole("button", { name: "Saved" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(NO_PUBLISHED)).toBeTruthy();
  });

  it("shows a failed read of the published set, and does not open Saved in its place", async () => {
    const api = await start(routes({ [`${DEV}${PUBLISHED}`]: () => json(403, {}) }));
    await openDefault();
    expect((await screen.findAllByText(/status 403/)).length).toBeGreaterThan(0);
    expect(reads(api, SAVED)).toHaveLength(0);
    expect(screen.queryByText(NO_PUBLISHED)).toBeNull();
  });

  it("does not open Saved when the person presses Published in the subject bar", async () => {
    const api = await start(routes({ [`${DEV}${PUBLISHED}`]: () => json(404, {}) }));
    await openScheme();
    await opened(1);
    fireEvent.click(chip().getByRole("button", { name: "Published" }));
    expect((await screen.findAllByText(/status 404/)).length).toBeGreaterThan(0);
    expect(reads(api, SAVED)).toHaveLength(1);
  });

  it.each([
    ["differs from", { ...validSet(), pageTriggers: [] }, /^The Saved version is open\. It has changes that are not published/],
    ["is the same as", validSet(), "The Saved version is open. Its question set is the same as the published one."],
  ])("says that the Saved set %s the published one", async (_name, saved, line) => {
    await start(routes({ [`${DEV}${SAVED}`]: () => json(200, saved) }));
    await openDefault();
    await opened(1);
    fireEvent.click(chip().getByRole("button", { name: "Saved" }));
    expect(await screen.findByText(line)).toBeTruthy();
  });
});

describe("open a scheme, version change", () => {
  it("reads the other version again and adds a new proposal", async () => {
    const api = await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(chip().getByRole("button", { name: "Published" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/published`)).toHaveLength(1);
    expect(contextPanel().getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` })).toBeTruthy();
    expect(chip().getByRole("button", { name: "Published" }).getAttribute("aria-pressed")).toBe("true");
    const strip = proposalPanel().getByRole("group", { name: "This session" });
    expect(within(strip).getAllByText(/^Proposal \d$/)).toHaveLength(2);
  });

  it("discards a result that arrives after a change of version", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => held.promise }));
    await openScheme();
    await waitFor(() => expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(1));
    fireEvent.click(chip().getByRole("button", { name: "Published" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await release(held, json(200, validSet()));
    expect(proposalPanel().getByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` })).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: /^Proposal 2/ })).toBeNull();
    // The one proposal is the published read. The saved read that came late was discarded.
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/published`)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
  });

  it("discards a result that arrives after the person opens another scheme", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => held.promise }));
    await openScheme();
    await waitFor(() => expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(1));
    await openScheme("Synthetic marine", 66);
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Open Synthetic marine" });
    await release(held, json(200, validSet()));
    expect(proposalPanel().queryByRole("heading", { name: /^Proposal 2/ })).toBeNull();
    expect(chip().getByText("Synthetic marine")).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
  });
});

describe("open a scheme, review findings", () => {
  it("makes no further read and no state update after unmount during a held read", async () => {
    const opened = openCookieSession(PAGE);
    if (!opened.ok) throw new Error("no session");
    const held = deferred<Response>();
    const api = routes({ [`${DEV}/schemes/${SCHEME_ID}`]: () => held.promise });
    const ended = vi.fn();
    const errors = vi.spyOn(console, "error");
    const view = render(<LoopWorkspace session={opened.session} fetch={api.fetch} onSessionEnded={ended} width={1440} />);
    await openScheme();
    await waitFor(() => expect(reads(api, `/schemes/${SCHEME_ID}`)).toHaveLength(1));
    view.unmount();
    await release(held, json(200, scheme()));
    expect(ended).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(0);
  });

  it("sends a scheme-edit request with no scheme name after an open of the Saved version", async () => {
    const reply = { changes: [], model: "@cf/zai-org/glm-5.3", durationMs: 1, issues: [] };
    const api = await start(routes({ [ACT_URL]: () => json(200, reply) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Hello" });
    const acts = api.calls.filter((call) => call.url === ACT_URL);
    expect(acts).toHaveLength(1);
    const body = String(acts[0].init.body);
    expect((JSON.parse(body) as { task?: unknown }).task).toBe("scheme-edit");
    expect(body).not.toContain(SCHEME_NAME);
  });

  it.each([
    [403, "scheme"],
    [500, "scheme"],
    [500, "question set"],
  ])("lets the person try again after a %i on the %s read", async (status, part) => {
    let failures = 1;
    const path = part === "scheme" ? `/schemes/${SCHEME_ID}` : `/questionsets/scheme/${SCHEME_ID}/saved`;
    const good = part === "scheme" ? () => json(200, scheme()) : () => json(200, validSet());
    const api = await start(routes({ [`${DEV}${path}`]: () => (failures-- > 0 ? json(status, {}) : good()) }));
    await openScheme();
    expect(await proposalPanel().findByText("Load failed")).toBeTruthy();
    const hint = chip().getByText("Not opened. Select a version to read it again.");
    expect(chip().getByRole("button", { name: "Saved" }).getAttribute("aria-describedby")).toBe(hint.id);
    fireEvent.click(chip().getByRole("button", { name: "Saved" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(reads(api, path)).toHaveLength(2);
    expect(chip().queryByText(/Not opened/)).toBeNull();
    expect(chip().getByRole("button", { name: "Saved" }).hasAttribute("aria-describedby")).toBe(false);
  });

  it("does not read again on a click of the current version after a successful open", async () => {
    const api = await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(chip().getByRole("button", { name: "Saved" }));
    await act(async () => {});
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/saved`)).toHaveLength(1);
  });
});

describe("open a scheme, checks", () => {
  const MAIN_TITLE = "The scheme has a risk group named Main";
  const MAIN_SOURCE = "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350";

  function checkRow(title: string): HTMLElement {
    const list = actionPart().getByRole("list", { name: "Checks to read" });
    const row = within(list).getByText(title).closest("li");
    if (!row) throw new Error("no check row");
    return row;
  }

  function badge(): string {
    return actionPart().getByText("Code").closest(".method-badge")?.textContent ?? "";
  }

  function withoutMain(): Record<string, unknown> {
    const set = validSet();
    const groups = set.riskGroups as Record<string, unknown>[];
    set.riskGroups = groups.map((group) => ({ ...group, name: group.name === "Main" ? "Primary" : group.name }));
    return set;
  }

  async function opened(api = routes(), version: "Saved" | "Published" = "Saved") {
    await start(api);
    await openScheme(SCHEME_NAME, SCHEME_ID, version);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  }

  it("shows the Code badge with one summary line, the checks that passed in a closed list, and no Core path", async () => {
    await opened();
    expect(badge()).toBe("Code14 checks: 14 passed.");
    expect(actionPart().queryByRole("list", { name: "Checks to read" })).toBeNull();
    const details = actionPart().getByText("Show the 14 checks that passed").closest("details");
    expect(details?.open).toBe(false);
    expect(within(actionPart().getByRole("list", { name: "Checks that passed" })).getByText(MAIN_TITLE)).toBeTruthy();
    expect(actionPart().queryByText(MAIN_SOURCE)).toBeNull();
    expect(proposalPanel().getByRole("region", { name: "Action" }).textContent).not.toMatch(/\.cs:|SchemeServe\.QuestionSetsApi/);
    expect(actionPart().getByText("No questions for you. No issues block sign-off.")).toBeTruthy();
  });

  it("shows a failed check once, with its findings in plain words, and blocks sign-off", async () => {
    await opened(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, withoutMain()) }));
    // The questions that name Main now name a missing risk group, so risk-group-exists gives a note too.
    expect(badge()).toBe("Code14 checks: 12 passed, 1 problem, 1 note.");
    const row = within(checkRow(MAIN_TITLE));
    expect(row.getByText("Problem")).toBeTruthy();
    expect(row.getByText('No risk group has the name "Main". The next save of the scheme fails.')).toBeTruthy();
    expect(actionPart().getAllByText(MAIN_TITLE)).toHaveLength(1);
    expect(actionPart().getAllByText("Blocks sign-off")).toHaveLength(1);
    expect(actionPart().queryByText(/No issues block sign-off/)).toBeNull();
  });

  it("shows the reason of a check that did not run, in plain words", async () => {
    const empty = { ...validSet(), riskGroups: [] };
    await opened(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, empty) }));
    // modifier-insurer-values reads the risk groups too, so it does not run either.
    expect(badge()).toBe("Code14 checks: 11 passed, 3 not run.");
    const row = within(checkRow(MAIN_TITLE));
    expect(row.getByText("Not run")).toBeTruthy();
    expect(row.getByText("Assist received no risk groups for this scheme. SchemeServe sends them only to a user of the account that owns the scheme.")).toBeTruthy();
    expect(actionPart().getAllByText(MAIN_TITLE)).toHaveLength(1);
    expect(actionPart().queryByText("Blocks sign-off")).toBeNull();
  });

  it("on Published, does not list or count the two saved-only checks, and says why", async () => {
    await opened(routes(), "Published");
    expect(badge()).toBe("Code12 checks: 12 passed.");
    expect(actionPart().getByText("Two checks apply to the saved version only.")).toBeTruthy();
    expect(actionPart().queryByText("No new form name has a space or another blank character")).toBeNull();
    expect(actionPart().queryByText("No new form name is one that SchemeServe keeps for its own use")).toBeNull();
  });

  it("runs no check when the question set does not parse", async () => {
    const broken = { ...validSet(), questionPages: "ShopName" };
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, broken) }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(actionPart().queryByText(/checks that passed/)).toBeNull();
  });
});
