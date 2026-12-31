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
// with items and other words keeps the model path until Task 5. The fake Core has no route for the places outside the
// set, so a proposal from the list shows that Assist cannot check them (Task 3). All names are synthetic.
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
// With outside, the fake Core also has the places outside the set: one rule that tests ShopName, and one endorsement
// that names StockItems_Value. Each other place is empty.
// reply is the list of changes of the fake model. act.bodies holds the body of each act call.
// issues are the issues of the reply of the act route, such as the issue of a reply that the Worker cannot read.
function routes(outside = false, reply: OneChange[] = [UPDATE_REQUIRED], issues: unknown[] = []) {
  const act = { calls: 0, bodies: [] as Record<string, unknown>[] };
  const actHandler: FetchHandler = (_url, init) => {
    act.calls += 1;
    act.bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return json(200, { changes: reply, model: MODEL, durationMs: 1_000, issues });
  };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw) as unknown),
    [`${DEV}/datalookups/`]: () => json(200, page([{ dataLookupId: 41, displayName: "Vehicle Makes" }], 100)),
    [ACT_URL]: actHandler,
    ...(outside
      ? {
          [`${DEV}/rules/`]: () =>
            json(200, [
              {
                ruleId: 9001,
                schemeId: SCHEME_ID,
                insurerId: 0,
                enabled: true,
                priority: 1,
                caseRecordType: null,
                caseRecordStatus: null,
                masterAccountId: 7,
                conditions: [{ conditionId: 1, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "Yes", parameters: [{ parameterValueId: 1, name: "QuestionName", value: "ShopName" }] }],
                actions: [],
              },
            ]),
          [`${DEV}/ratings/`]: () => json(200, page([])),
          [`${DEV}/ratings/drafts`]: () => json(200, page([])),
          [`${DEV}/endorsements/`]: () => json(200, page([{ endorsementLibId: 8001, schemeId: SCHEME_ID, insurerId: 0, identifier: "E1", title: "Clause", body: "<p>[StockItems_Value]</p>", type: "Conditions" }])),
          // Slice 15 Task 9: the single read of an endorsement that names an old system id.
          [`${DEV}/endorsements/8001`]: () => json(200, { endorsementLibId: 8001, schemeId: SCHEME_ID, insurerId: 0, identifier: "E1", title: "Clause", body: "<p>[StockItems_Value]</p>", type: "Conditions" }),
          [`${DEV}/emails/templates`]: () => json(200, page([])),
          [`${DEV}/documenttemplates/`]: () => json(200, page([])),
        }
      : {}),
  };
  const fetch = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { fetch: fetch.fetch, act, calls: fetch.calls };
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function startAndOpen(outside = false, reply?: OneChange[], issues?: unknown[]) {
  const page = routes(outside, reply, issues);
  render(<App fetch={page.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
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
    // The fake Core has no rules route, so Assist cannot check the rules, and the proposal blocks the save (Task 3).
    expect((await proposalPanel().findAllByText("Rules: Assist could not check the references to the old system id")).length).toBeGreaterThan(0);
  });

  it("reads the places outside the set for a list of two items and shows the references of both items", async () => {
    const page = await startAndOpen(true);
    send("ShopName - Shop => Store StockItems_Value - Value => Amount");
    expect((await proposalPanel().findAllByText("Rules: 1 reference in a rule parameter")).length).toBeGreaterThan(0);
    expect(proposalPanel().getAllByText("Endorsements: 1 token to change").length).toBeGreaterThan(0);
    expect(proposalPanel().getAllByText(/Rule 9001: ShopName in condition 1, QuestionName \(system id ShopName\)/).length).toBeGreaterThan(0);
    expect(proposalPanel().getAllByText(/Endorsement 8001, body, token 1: <p>\[StockItems_Value\]<\/p> to <p>\[StockItems_Amount\]<\/p>/).length).toBeGreaterThan(0);
    expect(proposalPanel().queryByText("Rules: Assist could not check the references to the old system id")).toBeNull();
    expect(page.calls.some(({ url }) => url.startsWith(`${DEV}/rules/`))).toBe(true);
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

// Slice 15 Task 5: the model gets the other words of the request, with the changes of the items. One proposal holds the
// item changes first. The change of the model follows in the queue.
describe("a request with system id items and other words", () => {
  it("sends the other words and the item changes to the model, and shows the item changes first", async () => {
    const page = await startAndOpen();
    const request = "ShopName - Shop => Store and make the shop name optional.";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(page.act.calls).toBe(1);
    expect(page.act.bodies[0]?.request).toBe("and make the shop name optional.");
    expect(page.act.bodies[0]?.listChanges).toEqual([{ op: "change-system-id", formName: "ShopName", newName: "StoreName" }]);
    // The system id change is change 1 of 2. The change of the model waits for its save.
    expect(within(proposalPanel().getByRole("region", { name: "Action" })).getByText("Change 1 of 2")).toBeTruthy();
    expect((await proposalPanel().findAllByText("Rules: Assist could not check the references to the old system id")).length).toBeGreaterThan(0);
  });

  it("keeps the item changes and says so when the model gives no change for the other words", async () => {
    const page = await startAndOpen(false, [{ op: "not-scheme-edit", reason: "other" }]);
    const request = "ShopName - Shop => Store and thanks for the help.";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(page.act.calls).toBe(1);
    expect(proposalPanel().getAllByText("Assist made no change for the other words of the request").length).toBeGreaterThan(0);
    expect(proposalPanel().queryByText(/change 1 of/i)).toBeNull();
  });

  // The Task 5 review: an unreadable reply blocks nothing in a mixed request. One warning says what occurred.
  it("keeps the item changes with one warning that does not block when Assist cannot read the model reply", async () => {
    const unreadable = {
      id: "act:unreadable-change",
      title: "The model did not give a change that Assist can read",
      reason: "The reply of the model is not a list of changes in the expected form. Nothing changes. Send the request again, or say it in other words.",
      blocking: true,
    };
    await startAndOpen(false, [], [unreadable]);
    const request = "ShopName - Shop => Store and make the shop name optional.";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(proposalPanel().getAllByText("Assist could not read the model reply for the other words of the request").length).toBeGreaterThan(0);
    expect(proposalPanel().queryByText("The model did not give a change that Assist can read")).toBeNull();
    expect(proposalPanel().queryByText("Assist made no change for the other words of the request")).toBeNull();
  });

  it("shows the issues of the list items beside the proposal", async () => {
    await startAndOpen();
    send("ShopType - Kind => Sort and make the shop name optional.");
    expect(await proposalPanel().findByText("The system id ShopType does not contain Kind. Upper and lower case must match.")).toBeTruthy();
  });
});

// Slice 15 Task 5: a request in words gives change-system-id from the model.
describe("a system id change in words", () => {
  const RENAME: OneChange = { op: "change-system-id", formName: "ShopName", newName: "StoreName" };

  it("sends the whole request with no list changes and shows the change of the model as one proposal", async () => {
    const page = await startAndOpen(false, [RENAME]);
    const request = "Change the system id ShopName to StoreName.";
    send(request);
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${request}` })).toBeTruthy();
    expect(page.act.calls).toBe(1);
    expect(page.act.bodies[0]?.request).toBe(request);
    expect(page.act.bodies[0]).not.toHaveProperty("listChanges");
    expect(proposalPanel().queryByText("Code")).toBeNull();
    expect((await proposalPanel().findAllByText("Rules: Assist could not check the references to the old system id")).length).toBeGreaterThan(0);
  });

  it("says Change n, not Item n of the list, in the issue of a change from the model", async () => {
    await startAndOpen(false, [RENAME, { op: "change-system-id", formName: "ShopType", newName: "StoreName" }]);
    send("Change the system ids ShopName and ShopType to StoreName.");
    expect((await proposalPanel().findAllByText("Changes 1 and 2 cannot change the system id")).length).toBeGreaterThan(0);
    expect(proposalPanel().queryByText(/of the list/)).toBeNull();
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
    await startAndOpen(true);
    send("ShopName - Name => Type ShopType - Type => Name");
    expect(await proposalPanel().findByRole("heading", { name: /^Proposal 2:/ })).toBeTruthy();
    expect(proposalPanel().queryByText("Assist cannot apply the change")).toBeNull();
    // The swap applies. The fake rule tests ShopName in a rule parameter, so it blocks the save until Core issue R2.
    expect((await proposalPanel().findAllByText("Rules: 1 reference in a rule parameter")).length).toBeGreaterThan(0);
  });

  it("names the items of a repeated system id", async () => {
    await startAndOpen();
    send("ShopName - Shop => Store ShopName - Name => Title");
    expect(await proposalPanel().findByText("Items 1 and 2 change the same system id ShopName. Each system id can have one item only.")).toBeTruthy();
  });
});
