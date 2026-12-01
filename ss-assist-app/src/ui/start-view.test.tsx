// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { lockRoutes } from "../../test/edit-lock-double";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import type { Proposal } from "../domain/proposal";
import { App } from "./App";

// Slice 7 Task 16: "Start" in the subject bar clears the subject, the open case, and the proposal column. The start
// cards and "Import a bundle" then show again. The proposal history stays. Synthetic data only.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const BUSY = "Assist is busy. Start is off until the run ends.";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function echo(message: string): Proposal {
  return {
    id: `p-${message}`,
    title: message,
    environment: "dev",
    accountId: "7",
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues: [] },
    change: { steps: [] },
    result: null,
  };
}

// The reply of the Worker to a scheme edit request.
function editReply() {
  return { changes: [UPDATE_REQUIRED], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] };
}

// Core's save response gives the saved set without its template id.
function savedReply(body: unknown) {
  const set = JSON.parse(String(body)) as Record<string, unknown>;
  delete set.questionSetId;
  return set;
}

// The routes of a scheme edit and its Confirm, with the edit lock of Core.
function editRoutes(extra: Record<string, FetchHandler> = {}) {
  return routes({
    ...lockRoutes(DEV),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [ACT_URL]: () => json(200, editReply()),
    ...extra,
  });
}

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/datalookups/`]: () => json(200, { ...page([]), size: 100 }),
    [ACT_URL]: (_url, init) => json(200, echo(String(JSON.parse(String(init.body)).message))),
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

function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  return screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }).then((button) => fireEvent.click(button));
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function request(text: string) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function startButton() {
  return screen.queryByRole("button", { name: "Start" });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Start in the subject bar", () => {
  it("does not show with no subject, no open case, and no proposal column", async () => {
    await start();
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(startButton()).toBeNull();
  });

  it("clears the open scheme and its proposal, shows the start cards again, and keeps the history", async () => {
    const api = await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(screen.queryByRole("button", { name: "Import a bundle" })).toBeNull();

    const button = startButton();
    expect(button).toBeTruthy();
    expect(button?.className).toMatch(/\bsmall-button\b/);
    const callsBefore = api.calls.length;
    fireEvent.click(button as HTMLElement);
    await act(async () => {});

    expect(screen.queryByRole("group", { name: "Open scheme" })).toBeNull();
    expect(screen.getByText("No subject yet")).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import a bundle" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Import a scheme bundle/ })).toBeTruthy();
    expect(startButton()).toBeNull();
    // The proposal history stays.
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
    // Start sends no request.
    expect(api.calls).toHaveLength(callsBefore);
  });

  it("shows with a proposal and no subject, and a click shows the start cards again", async () => {
    const api = await start();
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Hello" });

    const callsBefore = api.calls.length;
    fireEvent.click(startButton() as HTMLElement);
    await act(async () => {});
    expect(proposalPanel().getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
    expect(api.calls).toHaveLength(callsBefore);
  });

  it("shows the import view again after a new import entry", async () => {
    await start();
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(startButton() as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
    expect(await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" })).toBeTruthy();
  });

  it("is off while an open runs, and a click then changes nothing", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => held.promise }));
    await openScheme();
    const button = await screen.findByRole("button", { name: "Start" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("title")).toBe(BUSY);
    fireEvent.click(button);
    expect(screen.getByRole("group", { name: "Open scheme" })).toBeTruthy();

    const response = json(200, JSON.parse(validRaw));
    held.resolve(response);
    await waitFor(() => expect(response.bodyUsed).toBe(true));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect((startButton() as HTMLElement).hasAttribute("disabled")).toBe(false);
    expect((startButton() as HTMLElement).getAttribute("title")).toBeNull();
  });

  it("is off while a Confirm runs, and a click then keeps the scheme and the proposal", async () => {
    const held = deferred<Response>();
    const api = await start(editRoutes({ [SAVE_URL]: () => held.promise }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    request(REQUEST);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    const change = within(proposalPanel().getByRole("region", { name: "Change" }));
    fireEvent.click(change.getByRole("button", { name: /^Confirm/ }));
    const saves = () => api.calls.filter((call) => call.init.method === "POST" && call.url === SAVE_URL);
    await waitFor(() => expect(saves()).toHaveLength(1));

    const button = startButton() as HTMLElement;
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("title")).toBe(BUSY);
    fireEvent.click(button);
    expect(screen.getByRole("group", { name: "Open scheme" })).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: `Proposal 2: ${REQUEST}` })).toBeTruthy();

    await act(async () => {
      held.resolve(json(200, savedReply(saves()[0].init.body)));
    });
    await within(proposalPanel().getByRole("region", { name: "Result" })).findByRole("list", { name: "Results" });
    await waitFor(() => expect((startButton() as HTMLElement).hasAttribute("disabled")).toBe(false));
  });

  it("is off while a request in words runs", async () => {
    const held = deferred<Response>();
    await start(editRoutes({ [ACT_URL]: () => held.promise }));
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    request(REQUEST);
    await waitFor(() => expect((startButton() as HTMLElement).hasAttribute("disabled")).toBe(true));
    expect((startButton() as HTMLElement).getAttribute("title")).toBe(BUSY);
    fireEvent.click(startButton() as HTMLElement);
    expect(screen.getByRole("group", { name: "Open scheme" })).toBeTruthy();

    const response = json(200, editReply());
    held.resolve(response);
    await waitFor(() => expect(response.bodyUsed).toBe(true));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect((startButton() as HTMLElement).hasAttribute("disabled")).toBe(false);
  });

  it("stops the read of the lookups, so a late page gives no further read and no edit base", async () => {
    const held = deferred<Response>();
    const lookup = (id: number) => ({ dataLookupId: id, displayName: `Synthetic list ${id}` });
    const lookups = (skip: number) => ({ ...page(Array.from({ length: 100 }, (_, index) => lookup(skip + index + 1))), skip, size: 100, totalItemCount: 250 });
    const api = await start(
      routes({
        [`${DEV}/datalookups/`]: (url) => {
          const skip = Number(new URL(url).searchParams.get("Skip"));
          return skip === 100 ? held.promise : json(200, lookups(skip));
        },
      }),
    );
    await openScheme();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const lookupReads = () => api.calls.filter((call) => call.url.startsWith(`${DEV}/datalookups`));
    await waitFor(() => expect(lookupReads()).toHaveLength(2));

    fireEvent.click(startButton() as HTMLElement);
    const response = json(200, lookups(100));
    held.resolve(response);
    await waitFor(() => expect(response.bodyUsed).toBe(true));
    await act(async () => {});
    expect(lookupReads()).toHaveLength(2);

    // With no edit base, a request goes to the echo loop, not to a scheme edit.
    request("Hello");
    expect(await proposalPanel().findByRole("heading", { name: "Proposal 2: Hello" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Open scheme" })).toBeNull();
  });
});
