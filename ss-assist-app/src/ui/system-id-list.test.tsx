// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";

// The send path of the list reader. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 4.
// A request with only items of the form "<SystemId> - <old> => <new>" gives a proposal with no model call. A request
// with items and other words keeps the model path until Task 5. The apply of the op comes in Task 2, so a proposal
// from the list shows that Assist cannot change the system id yet. All names are synthetic.
// The fixture set has the questions ShopName, ShopType, StockItems with the columns Description and Value, CoverTerm,
// and BasicPremiumTotal.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The routes of the page. act counts the calls of the act route, so a test can show that no model call occurs.
function routes() {
  const act = { calls: 0 };
  const actHandler: FetchHandler = () => {
    act.calls += 1;
    return json(200, { changes: [UPDATE_REQUIRED], model: MODEL, durationMs: 1_000, issues: [] });
  };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw) as unknown),
    [`${DEV}/datalookups/`]: () => json(200, page([{ dataLookupId: 41, displayName: "Vehicle Makes" }], 100)),
    [ACT_URL]: actHandler,
  };
  const fetch = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { fetch: fetch.fetch, act };
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function startAndOpen() {
  const page = routes();
  render(<App fetch={page.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  return page;
}

function send(request: string) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: request } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a request with only system id items", () => {
  it("shows the proposal with no model call and no model time", async () => {
    const page = await startAndOpen();
    const request = "ShopName - Shop => Store StockItems_Value - Value => Amount";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(page.act.calls).toBe(0);
    expect(proposalPanel().getByText("Code")).toBeTruthy();
    expect(proposalPanel().queryByText(/drafted the change in/)).toBeNull();
    // Until Task 3 checks the references outside the set, the proposal blocks the save of a system id change.
    expect(proposalPanel().getAllByText("Assist does not yet check the rules, ratings, and templates that name this system id. Assist cannot save this change yet.").length).toBeGreaterThan(0);
  });

  it("shows a blocking issue for an item whose old text is not in the system id", async () => {
    const page = await startAndOpen();
    send("ShopName - Shop => Store ShopType - Kind => Sort");
    expect(await proposalPanel().findByText("The system id ShopType does not contain Kind. Upper and lower case must match.")).toBeTruthy();
    expect(proposalPanel().getAllByText("Item 2 of the list cannot change the system id").length).toBeGreaterThan(0);
    expect(page.act.calls).toBe(0);
  });

  it("shows a blocking issue for an item whose old text occurs two times", async () => {
    const page = await startAndOpen();
    send("StockItems - t => T");
    expect(await proposalPanel().findByText("The system id StockItems contains t more than one time. Assist does not know which one to change.")).toBeTruthy();
    expect(page.act.calls).toBe(0);
  });

  it("shows a note and no change for an item whose old text equals its new text", async () => {
    const page = await startAndOpen();
    send("ShopName - Shop => Shop");
    expect(await proposalPanel().findByText("In the system id ShopName, the item changes Shop to Shop. Assist leaves out this item.")).toBeTruthy();
    expect(proposalPanel().getByText("Item 1 of the list changes nothing")).toBeTruthy();
    expect(proposalPanel().queryByText("The model did not give a change that Assist can read")).toBeNull();
    expect(page.act.calls).toBe(0);
  });
});

describe("a request with system id items and other words", () => {
  it("keeps the model path", async () => {
    const page = await startAndOpen();
    const request = "ShopName - Shop => Store and make the shop name optional.";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(page.act.calls).toBe(1);
  });
});

// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 15. All the items of a request form one proposal with
// one Confirm.
describe("one proposal for the system id items of a request", () => {
  it("shows all the items in one proposal, with no later change", async () => {
    const page = await startAndOpen();
    const request = "ShopName - Shop => Store StockItems_Value - Value => Amount CoverTerm - Term => Period";
    send(request);
    // The title of the proposal is the first 80 characters of the request.
    expect(await proposalPanel().findByRole("heading", { name: /^Proposal 2: ShopName - Shop => Store/ })).toBeTruthy();
    expect(page.act.calls).toBe(0);
    expect(screen.queryByRole("heading", { name: /change 2 of/ })).toBeNull();
    expect(screen.queryByText("Planned changes")).toBeNull();
    expect(proposalPanel().queryByText(/change 1 of/)).toBeNull();
  });

  it("shows a swap of two system ids as one proposal that applies", async () => {
    await startAndOpen();
    send("ShopName - Name => Type ShopType - Type => Name");
    expect(await proposalPanel().findByRole("heading", { name: /^Proposal 2:/ })).toBeTruthy();
    expect(proposalPanel().queryByText("Assist cannot apply the change")).toBeNull();
    expect(proposalPanel().getAllByText("Assist does not yet check the rules, ratings, and templates that name this system id. Assist cannot save this change yet.").length).toBeGreaterThan(0);
  });

  it("names the items of a repeated system id", async () => {
    await startAndOpen();
    send("ShopName - Shop => Store ShopName - Name => Title");
    expect(await proposalPanel().findByText("Items 1 and 2 change the same system id ShopName. Each system id can have one item only.")).toBeTruthy();
  });
});
