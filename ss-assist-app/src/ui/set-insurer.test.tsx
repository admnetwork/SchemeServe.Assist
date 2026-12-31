// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { lockUrls, lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";

// The risk group insurer change in the UI, from the request to the read-back of the risk group record after Publish.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. The valid fixture has the risk groups Main
// (defaultInsurer 0) and Contents (defaultInsurer 5). All names and ids are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Set the insurer of the Main risk group to Northgate Insurance.";
const SET_MAIN: OneChange = { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Northgate Insurance" };
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const { take: TAKE_URL, release: RELEASE_URL } = lockUrls(DEV);
const INSURERS_URL = `${DEV}/insurers/`;
const RISK_GROUPS_URL = `${DEV}/riskgroups/scheme/${SCHEME_ID}`;
const INSURERS = [
  { insurerId: 5, name: "Harbour Mutual" },
  { insurerId: 7, name: "Northgate Insurance" },
];
const PUBLISH_REQUIRED =
  "This change needs Publish. SchemeServe changes the risk group record, and so the quote, only when it publishes the set. " +
  "Publish publishes the whole saved set, with each earlier change that was saved and not published. You cannot leave out this step.";

type QuestionSetJson = { riskGroups: { name: string; defaultInsurer: number }[] } & Record<string, unknown>;

function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function savedSet(): QuestionSetJson {
  const set = JSON.parse(validRaw) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(...changes: OneChange[]) {
  return { changes, model: MODEL, durationMs: 1500, issues: [] };
}

// A SchemeServe double that acts as Core does. Publish patches each risk group record by its name with the
// defaultInsurer of the set (QSA/DAL/QuestionSetsData.cs:478-485).
function server(extra: Record<string, FetchHandler> = {}) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
  let nextId = 3002;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [SAVED_URL]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [PUBLISHED_URL]: (_url, init) => (init.method === "GET" ? json(200, published) : json(405, {})),
    [SAVE_URL]: (_url, init) => {
      saved = savedReply(init.body);
      return json(200, saved);
    },
    [PUBLISH_URL]: (_url, init) => {
      if (init.method !== "POST") return json(405, {});
      published = { ...saved, questionSetId: nextId++ };
      saved = published;
      records = records.map((record) => ({ ...record, defaultInsurer: published.riskGroups.find((group) => group.name === record.name)?.defaultInsurer ?? record.defaultInsurer }));
      return json(200, published);
    },
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    ...lockRoutes(DEV),
    [INSURERS_URL]: () => json(200, page(INSURERS, 100)),
    [RISK_GROUPS_URL]: (_url, init) => (init.method === "GET" ? json(200, records) : json(405, {})),
    [ACT_URL]: () => json(200, editReply(SET_MAIN)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = server()) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function request(text = REQUEST) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

// Opens the scheme again while a wait goes on. The new open is a new base.
async function openAgain() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
}

function includePublish() {
  return part("Change").getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
}

function callsAfter(api: { calls: FetchCall[] }, count: number): string[] {
  return api.calls.slice(count).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
}

async function proposalReady(n = 2, text = REQUEST) {
  request(text);
  await proposalPanel().findByRole("heading", { name: new RegExp(`^Proposal ${n}: `) });
}

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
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

describe("the risk group insurer change", () => {
  it("shows the insurer names, requires Publish, and checks the risk group record after Publish", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();

    // Part 3 in plain words: the names from the set and the list. No id and no path shows with Debug off.
    const card = within(part("Change").getByRole("listitem", { name: "Change risk group: Main" }));
    expect(within(card.getByRole("group", { name: "Before" })).getByText("No insurer")).toBeTruthy();
    expect(within(card.getByRole("group", { name: "After" })).getByText("Northgate Insurance")).toBeTruthy();
    expect(part("Change").queryByText(/riskGroups\[/)).toBeNull();

    // Step 2 is included, its control is locked, and a plain line says why.
    expect(includePublish().checked).toBe(true);
    expect(includePublish().disabled).toBe(true);
    expect(part("Change").getByText(PUBLISH_REQUIRED)).toBeTruthy();
    expect(confirmButton().textContent).toBe("Confirm 2 steps on dev");

    const before = api.calls.length;
    await confirmAndWait();
    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `GET ${RISK_GROUPS_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText(/The risk group record has the new insurer\./)).toBeTruthy();
  });

  it("marks step 2 failed when the risk group record does not have the new insurer after Publish", async () => {
    const api = await start(server({ [RISK_GROUPS_URL]: () => json(200, [{ riskGroupId: 11, schemeId: SCHEME_ID, name: "Main", defaultInsurer: 0 }]) }));
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    expect(stepResult(2).getByText("failed")).toBeTruthy();
    expect(stepResult(2).getByText(/the risk group record does not have the new insurer/)).toBeTruthy();
    // The read-back row names the risk group and the insurers in plain words.
    const row = within(part("Result").getByRole("table", { name: "Read-back differences" }));
    expect(row.getByText("Risk group Main / Insurer")).toBeTruthy();
    expect(row.getByText("Northgate Insurance")).toBeTruthy();
    expect(row.getByText("No insurer")).toBeTruthy();
    expect(api.calls.filter((call) => call.url === RISK_GROUPS_URL)).toHaveLength(1);
  });

  it("does not read the risk group records after the Publish of another change", async () => {
    const api = await start(server({ [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED)) }));
    await openScheme();
    await proposalReady(2, "Make the shop name optional.");
    expect(includePublish().disabled).toBe(false);
    expect(part("Change").queryByText(PUBLISH_REQUIRED)).toBeNull();
    await confirmAndWait();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(api.calls.filter((call) => call.url.startsWith(RISK_GROUPS_URL))).toEqual([]);
  });

  it("does not make another change wait for the insurer read", async () => {
    const insurers = deferred<Response>();
    await start(server({ [INSURERS_URL]: () => insurers.promise, [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED)) }));
    await openScheme();
    await proposalReady(2, "Make the shop name optional.");
    expect(confirmButton().disabled).toBe(false);
  });

  it("waits for the insurer read before it builds the proposal of the change, and sends the insurer names when they are read", async () => {
    const insurers = deferred<Response>();
    const api = await start(server({ [INSURERS_URL]: () => insurers.promise }));
    await openScheme();
    request();
    await waitFor(() => expect(api.calls.filter((call) => call.url === ACT_URL)).toHaveLength(1));
    // The read did not finish before the request, so the context says that the list is not read.
    const body = JSON.parse(String(api.calls.find((call) => call.url === ACT_URL)?.init.body)) as { context: { insurers: unknown } };
    expect(body.context.insurers).toEqual({ read: false, names: [] });
    await act(async () => {});
    expect(proposalPanel().queryByRole("heading", { name: /^Proposal 2: / })).toBeNull();

    insurers.resolve(json(200, page(INSURERS, 100)));
    await proposalPanel().findByRole("heading", { name: /^Proposal 2: / });
    expect(confirmButton().disabled).toBe(false);
  });

  it("sends the risk group names with their insurer names, and the scheme's insurer names, with no id", async () => {
    const api = await start();
    await openScheme();
    // Two reads: the scheme's insurers, and the account's insurers (plan Task 25).
    await waitFor(() => expect(api.calls.filter((call) => call.url.startsWith(INSURERS_URL))).toHaveLength(2));
    await act(async () => {});
    await proposalReady();
    const raw = String(api.calls.find((call) => call.url === ACT_URL)?.init.body);
    const body = JSON.parse(raw) as { context: { riskGroups: unknown; insurers: unknown } };
    expect(body.context.riskGroups).toEqual([
      { name: "Main", insurer: null },
      { name: "Contents", insurer: "Harbour Mutual" },
    ]);
    expect(body.context.insurers).toEqual({ read: true, names: ["Harbour Mutual", "Northgate Insurance"] });
    for (const key of ["insurerId", "defaultInsurer", "riskGroupId"]) expect(raw).not.toContain(key);
  });

  it("blocks the change with a plain reason when Assist could not read all the insurers", async () => {
    await start(server({ [INSURERS_URL]: () => json(500, {}) }));
    await openScheme();
    await proposalReady();
    expect(part("Action").getByText("Assist could not read all the insurers of this scheme, so it cannot set the insurer of the risk group Main.")).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
  });

  it("requires Publish for the change as a later change in a request with changes in order", async () => {
    await start(server({ [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED, SET_MAIN)) }));
    await openScheme();
    await proposalReady(2, "Make the shop name optional, then set the Main insurer to Northgate Insurance.");
    await confirmAndWait();
    await proposalPanel().findByRole("heading", { name: /^Proposal 3: / });
    expect(includePublish().checked).toBe(true);
    expect(includePublish().disabled).toBe(true);
    expect(part("Change").getByText(PUBLISH_REQUIRED)).toBeTruthy();
  });

  it("with Debug on, keeps the include control of a required Publish disabled, and Publish runs", async () => {
    const api = await start(server({ [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }) }));
    await openScheme();
    await proposalReady();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(includePublish().disabled).toBe(true);
    fireEvent.click(includePublish());
    expect(includePublish().checked).toBe(true);
    const before = api.calls.length;
    await confirmAndWait();
    expect(callsAfter(api, before)).toContain(`POST ${PUBLISH_URL}`);
    expect(stepResult(2).getByText("done")).toBeTruthy();
  });

  it("drops the request when the person opens the scheme again during the insurer wait", async () => {
    const insurers = deferred<Response>();
    const api = await start(server({ [INSURERS_URL]: () => insurers.promise }));
    await openScheme();
    request();
    await waitFor(() => expect(api.calls.filter((call) => call.url === ACT_URL)).toHaveLength(1));
    await act(async () => {});
    await openAgain();
    expect(await screen.findByText("You opened another scheme or version. Send the request again.")).toBeTruthy();
    insurers.resolve(json(200, page(INSURERS, 100)));
    await act(async () => {});
    expect(proposalPanel().queryByRole("heading", { name: new RegExp(`^Proposal \\d+: ${REQUEST}`) })).toBeNull();
    expect(api.calls.filter((call) => call.init.method === "POST" && call.url.startsWith(DEV))).toEqual([]);
  });

  it("drops a later insurer change when the person opens the scheme again while it waits for the insurer list", async () => {
    const insurers = deferred<Response>();
    const api = await start(server({ [INSURERS_URL]: () => insurers.promise, [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED, SET_MAIN)) }));
    await openScheme();
    // The first change is not an insurer change, so it does not wait for the insurer list.
    await proposalReady(2, "Make the shop name optional, then set the Main insurer to Northgate Insurance.");
    await confirmAndWait();
    await act(async () => {});
    expect(proposalPanel().queryByRole("heading", { name: /^Proposal 3: / })).toBeNull();
    await openAgain();
    expect(await screen.findByText(/You opened the scheme again, or another scheme or version\./)).toBeTruthy();
    insurers.resolve(json(200, page(INSURERS, 100)));
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: /\(change 2 of 2\)$/ })).toBeNull();
    expect(api.calls.filter((call) => call.url.startsWith(RISK_GROUPS_URL))).toEqual([]);
  });

  it("does not wait for the insurer list when the next change is not an insurer change", async () => {
    const insurers = deferred<Response>();
    await start(server({ [INSURERS_URL]: () => insurers.promise, [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED, SET_MAIN)) }));
    await openScheme();
    await proposalReady(2, "Make the shop name optional, then set the Main insurer to Northgate Insurance.");
    expect(confirmButton().disabled).toBe(false);
  });
});
