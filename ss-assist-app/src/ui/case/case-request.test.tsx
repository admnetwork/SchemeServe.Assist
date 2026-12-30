// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openAct } from "../../../test/act-stream";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { ownLiveSession } from "../../../test/live-sessions";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { App } from "../App";
import { LoopWorkspace } from "../LoopWorkspace";

// Slice 4 Task 16: requests in words on cases. The composer sends the typed request and the curated context to
// /api/act. A fake act route gives the CaseRequest, as the fake model would. The browser checks it and runs it.
// Synthetic data only. No value comes from inputs/. The replies follow artboard C08.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const BASES = { dev: "https://api.dev.schemeserve.com", live: "https://api.schemeserve.com" } as const;
type Env = keyof typeof BASES;
const HOSTS: Record<Env, string> = { dev: "acme.dev.schemeserve.com", live: "acme.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const OLDER_RECORD_ID = 789500;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const CLIENT_ID = 5;
// Synthetic client names. They must never reach /api/act or the conversation.
const SEARCH_TEXT = "Brookfield";
const CLIENT_NAME = "Brookfield Synthetic Holdings";
const MODEL = "glm-test";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

type CaseState = { status: string; referred: boolean };

function caseRecord(state: CaseState) {
  return {
    lcid: 2057,
    status: state.status,
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: state.referred,
    totalPremium: 120,
  };
}

function listItem(caseRecordId: number) {
  return { caseRecordId, caseId: CASE_ID, schemeId: SCHEME_ID, clientId: CLIENT_ID, status: "Quotation", type: "First Premium", masterAccountId: 7 };
}

function historyRow(caseRecordId: number, status: string) {
  return {
    caseRecordId,
    caseId: CASE_ID,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    referred: false,
    status,
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    createdDate: "2026-01-01T00:00:00",
    totalPremium: 120,
    caseRecordRiskGroups: null,
    tags: null,
  };
}

function clientItem(clientId: number, name: string) {
  return { clientId, agentId: 6, masterAccountId: 7, clientRef: `SYN-${clientId}`, name, title: "", firstname: "", surname: "", badClient: false };
}

// One reply of the act route: a CaseRequest as the fake model gives it, or a Worker error.
// With hold, the route waits for the promise before it answers, as a slow model would.
type ActReply = { request: unknown; hold?: Promise<void> } | { status: number; error: string };

function server(env: Env = "dev", start: Partial<CaseState> = {}) {
  const base = BASES[env];
  const state: CaseState = { status: "Quotation", referred: false, ...start };
  const replies: ActReply[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: env, accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: async () => {
      const reply = replies.shift();
      if (!reply) return json(500, { error: "no_reply", message: "No reply." });
      if ("status" in reply) return json(reply.status, { error: reply.error, message: "Synthetic error." });
      if (reply.hold) await reply.hold;
      return json(200, { request: reply.request, model: MODEL, durationMs: 4000, issues: [] });
    },
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${base}/cases/caserecords/`]: () => json(200, { ...page([listItem(RECORD_ID), listItem(OLDER_RECORD_ID)], 100), sortDirection: "DESC" }),
    [`${base}${CASE_PATH}`]: () => json(200, caseRecord(state)),
    [`${base}/cases/${CASE_ID}/history`]: () =>
      json(200, { ...page([historyRow(OLDER_RECORD_ID, "On Cover"), historyRow(RECORD_ID, state.status)], 100), sortBy: "CaseRecordId", sortDirection: "DESC" }),
    [`${base}${CASE_PATH}/referrals`]: () => json(200, []),
    [`${base}${CASE_PATH}/answers`]: () => json(200, JSON.parse(answersRaw)),
    [`${base}/clients/`]: () => json(200, { ...page([clientItem(CLIENT_ID, CLIENT_NAME), clientItem(6, "Synthetic Other Ltd")], 100), sortDirection: "DESC" }),
    [`${base}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "SYN-0005", name: CLIENT_NAME, badClient: false }),
  };
  const api = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...api, state, base, replies, table };
}

type Server = ReturnType<typeof server>;

async function start(api: Server, env: Env = "dev") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[env] }} />);
  await screen.findByText("Test Person");
}

// The own login on live (local dev). It is read-only (session.ts, openSession).
async function startOwnLive(api: Server) {
  render(<LoopWorkspace session={await ownLiveSession()} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: string) {
  return within(proposalPanel().getByRole("region", { name }));
}

function messages() {
  return within(screen.getByRole("log", { name: "Messages" }));
}

function lastReply(): HTMLElement {
  const items = messages().getAllByRole("listitem").filter((item) => item.textContent?.startsWith("Assist") && item.querySelector(".message-bubble__text"));
  return items[items.length - 1]!;
}

function lastReplyText(): string {
  return lastReply().querySelector(".message-bubble__text")?.textContent ?? "";
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

// The find panel of the open scheme.
async function showFind() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  await proposalPanel().findByRole("heading", { name: `Find a case on ${SCHEME_NAME}: no proposal open` });
}

async function openCaseByHand() {
  fireEvent.click(proposalPanel().getByRole("button", { name: "Case id" }));
  fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
  fireEvent.click(proposalPanel().getByRole("button", { name: "Open case" }));
  await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
}

async function schemeAndFind(api: Server, env: Env = "dev") {
  await start(api, env);
  await openScheme();
  await showFind();
}

function actCalls(api: Server) {
  return api.calls.filter((call) => call.url === ACT_URL);
}

function listCalls(api: Server) {
  return api.calls.filter((call) => call.url.startsWith(`${api.base}/cases/caserecords/?`));
}

function setStatusCalls(api: Server) {
  return api.calls.filter((call) => call.url.includes(":setstatus"));
}

// Type a request and send it. The fake act route gives the reply.
async function ask(api: Server, text: string, reply?: ActReply) {
  if (reply) api.replies.push(reply);
  const before = messages().getAllByRole("listitem").length;
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  // The person's line, then one Assist line.
  await waitFor(() => expect(messages().getAllByRole("listitem").length).toBeGreaterThanOrEqual(before + 2));
  await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true));
}

function filterButton(name: "Status" | "Type" | "Date" | "From" | "To") {
  return proposalPanel().getByRole("button", { name: new RegExp(`^${name}: `) });
}

function chooser(name: "Status" | "Type") {
  if (!proposalPanel().queryByRole("dialog", { name: `${name} filter` })) fireEvent.click(filterButton(name));
  return within(proposalPanel().getByRole("dialog", { name: `${name} filter` }));
}

// Today's date in the browser's time zone, as YYYY-MM-DD.
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const NO_WRITE = "I have not changed anything, and a reply from you will not change anything either. Only Confirm in the proposal writes.";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a request in progress", () => {
  // Slice 11 Task 38: the workspace gives the progress of the request to the conversation.
  it("shows what the model does, and no line after the reply", async () => {
    const api = server();
    const reply = openAct(actPhaseLine("waiting"));
    api.table[ACT_URL] = () => reply.response;
    await schemeAndFind(api);
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "All cases" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await messages().findByText(`Assist is working on your request. ${PHASE_TEXT.waiting}`)).toBeTruthy();
    reply.send(actPhaseLine("thinking"));
    expect(await messages().findByText(`Assist is working on your request. ${PHASE_TEXT.thinking}`)).toBeTruthy();
    reply.end({ request: { kind: "list-scheme-cases" }, model: MODEL, durationMs: 4000, issues: [] });
    await waitFor(() => expect(lastReplyText()).toContain("I cleared the filters"));
    await waitFor(() => expect(messages().queryByText(/Assist is working on your request/)).toBeNull());
  });
});

describe("a list request", () => {
  it("sets the filters, reads the list with them, and each filter stays editable", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "Find the Quotation and Invited first premium cases from last week", {
      request: { kind: "list-scheme-cases", statuses: ["Quotation", "Pending"], types: ["First Premium"], from: "2026-11-16", to: "2026-11-22" },
    });
    expect(lastReplyText()).toBe(
      "I set the filters of the case list: status Quotation or Pending (Invited), type First Premium, created from 16/11/2026 to 22/11/2026. The list shows the case records that match. You can change each filter.",
    );
    expect(filterButton("Status").textContent).toContain("2 statuses");
    expect(filterButton("Type").textContent).toContain("First Premium");
    expect(filterButton("From").textContent).toContain("16/11/2026");
    expect(filterButton("To").textContent).toContain("22/11/2026");
    await waitFor(() =>
      expect(listCalls(api).map((call) => new URL(call.url).search)).toContain(
        "?Schemes=55&Statuses=Quotation&Statuses=Pending&Types=First%20Premium&DateType=CreatedDate&StartDate=2026-11-16&EndDate=2026-11-22&Skip=0&Size=100",
      ),
    );
    // The person changes a filter after the request. The list reads again with it.
    fireEvent.click(chooser("Status").getByRole("checkbox", { name: "Pending (Invited)" }));
    await waitFor(() =>
      expect(new URL(listCalls(api).at(-1)!.url).search).toBe(
        "?Schemes=55&Statuses=Quotation&Types=First%20Premium&DateType=CreatedDate&StartDate=2026-11-16&EndDate=2026-11-22&Skip=0&Size=100",
      ),
    );
  });

  it("replaces the earlier filters, and names the date type of the request", async () => {
    const api = server();
    await schemeAndFind(api);
    fireEvent.click(chooser("Type").getByRole("checkbox", { name: "Renewal" }));
    await ask(api, "Cases that incept from 1 December", { request: { kind: "list-scheme-cases", dateType: "InceptionDate", from: "2026-12-01" } });
    expect(lastReplyText()).toBe(
      "I set the filters of the case list: inception from 01/12/2026. The list shows the case records that match. You can change each filter.",
    );
    expect(filterButton("Type").textContent).toContain("All 3");
    await waitFor(() =>
      expect(new URL(listCalls(api).at(-1)!.url).search).toBe("?Schemes=55&DateType=InceptionDate&StartDate=2026-12-01&Skip=0&Size=100"),
    );
  });

  it("shows the model badge with the reply", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "All cases", { request: { kind: "list-scheme-cases" } });
    expect(lastReplyText()).toBe("I cleared the filters of the case list. The list shows every case record of the scheme. You can change each filter.");
    expect(within(lastReply()).getByText(MODEL)).toBeTruthy();
    expect(within(lastReply()).getByText("read the request in 4 s")).toBeTruthy();
  });
});

describe("a client search request", () => {
  it("fills the Client name tab, runs the search, and keeps the names out of the conversation", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, `Cases for ${SEARCH_TEXT}`, { request: { kind: "search-clients", text: SEARCH_TEXT } });
    expect(proposalPanel().getByRole("button", { name: "Client name" }).getAttribute("aria-pressed")).toBe("true");
    expect((proposalPanel().getByLabelText("Client name") as HTMLInputElement).value).toBe(SEARCH_TEXT);
    await proposalPanel().findByText(CLIENT_NAME);
    expect(api.calls.some((call) => call.url.startsWith(`${api.base}/clients/?search=${SEARCH_TEXT}&`))).toBe(true);
    expect(lastReplyText()).toBe(
      "I searched the clients by the name in your request. The Client name tab shows the clients that match. Pick a client to see its case records.",
    );
    expect(lastReplyText()).not.toContain(SEARCH_TEXT);
    // The box stays editable. A new search uses the person's text.
    fireEvent.change(proposalPanel().getByLabelText("Client name"), { target: { value: "Other" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Search" }));
    await waitFor(() => expect(api.calls.some((call) => call.url.startsWith(`${api.base}/clients/?search=Other&`))).toBe(true));
  });
});

describe("an open request", () => {
  it("opens the case and says what it read, and the status picker stays usable", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, `Open case ${CASE_ID}`, { request: { kind: "open-case", caseId: CASE_ID } });
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await waitFor(() => expect(lastReplyText()).toMatch(new RegExp(`^Case ${CASE_ID} is open\\. I read the latest record`)));
    expect(within(lastReply()).getByText(MODEL)).toBeTruthy();
    const picker = within(proposalPanel().getByRole("group", { name: "Set the status of the latest record" }));
    expect((picker.getByRole("button", { name: /^User Saved/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("a status request", () => {
  it("opens the named case, then builds the proposal from the record, and writes nothing", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, `Put case ${CASE_ID} on User Saved`, { request: { kind: "propose-status", caseId: CASE_ID, status: "User Saved" } });
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    const step = within(part("Change").getByRole("listitem", { name: "Step 1: Set the case status" }));
    expect(step.getByRole("group", { name: "Before" }).textContent).toBe("Quotation");
    expect(step.getByRole("group", { name: "After" }).textContent).toBe("User Saved");
    await waitFor(() =>
      expect(lastReplyText()).toBe(`I opened case ${CASE_ID} and built a proposal to set its latest record to User Saved. ${NO_WRITE}`),
    );
    // The reply has the model badge, as in C08. The proposal panel shows the proposal.
    expect(within(lastReply()).queryByRole("button", { name: /^Proposal/ })).toBeNull();
    expect(within(lastReply()).getByText(MODEL)).toBeTruthy();
    expect(part("Action").getByText(MODEL)).toBeTruthy();
    // Confirm stays the person's choice. Nothing was written.
    expect((part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(setStatusCalls(api)).toHaveLength(0);
  });

  it("builds the proposal for the open case when the request names no case, and says that the case is referred", async () => {
    const api = server("dev", { referred: true });
    await schemeAndFind(api);
    await openCaseByHand();
    await ask(api, "Put it on Lapsed", { request: { kind: "propose-status", status: "Lapsed" } });
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to Lapsed` });
    expect(lastReplyText()).toBe(
      `I built a proposal to set the latest record of case ${CASE_ID} to Lapsed. The case is referred. See the notes. ${NO_WRITE}`,
    );
    expect(setStatusCalls(api)).toHaveLength(0);
  });

  it("builds the proposal on live in a cookie session, and writes nothing", async () => {
    const api = server("live");
    await schemeAndFind(api, "live");
    await ask(api, `Put case ${CASE_ID} on User Saved`, { request: { kind: "propose-status", caseId: CASE_ID, status: "User Saved" } });
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    expect(lastReplyText()).toContain(`I opened case ${CASE_ID} and built a proposal to set its latest record to User Saved.`);
    expect(setStatusCalls(api)).toHaveLength(0);
  });

  it("refuses a status request in an own session on live with the fixed reason, and builds no proposal", async () => {
    const api = server("live");
    await startOwnLive(api);
    await openScheme();
    await showFind();
    await ask(api, `Put case ${CASE_ID} on User Saved`, { request: { kind: "propose-status", caseId: CASE_ID, status: "User Saved" } });
    expect(lastReplyText()).toBe("I did not run the request. This session cannot write. Assist does not change a status. Nothing changed.");
    expect(api.calls.some((call) => call.url.endsWith(CASE_PATH))).toBe(false);
  });
});

describe("a typed yes after a proposal", () => {
  it("gets the reply that only Confirm writes, calls no model, and writes nothing", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, `Put case ${CASE_ID} on User Saved`, { request: { kind: "propose-status", caseId: CASE_ID, status: "User Saved" } });
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    const acts = actCalls(api).length;
    await ask(api, "yes");
    expect(lastReplyText()).toBe("A typed yes does not confirm. Press Confirm in the proposal when you have read the step and its notes.");
    expect(actCalls(api)).toHaveLength(acts);
    expect(setStatusCalls(api)).toHaveLength(0);
    expect(proposalPanel().getByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` })).toBeTruthy();
  });
});

describe("the act body", () => {
  it("holds only the task, the request text, and the curated context, after a client search and an open", async () => {
    const api = server();
    await schemeAndFind(api);
    // Client names and a record list are in React state now. None may go to the Worker.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Client name" }));
    fireEvent.change(proposalPanel().getByLabelText("Client name"), { target: { value: SEARCH_TEXT } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Search" }));
    await proposalPanel().findByText(CLIENT_NAME);
    await openCaseByHand();
    await ask(api, "Set this case to NTU", { request: { kind: "propose-status", status: "NTU" } });
    const calls = actCalls(api);
    expect(calls).toHaveLength(1);
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toEqual({ task: "case-request", request: "Set this case to NTU", context: { today: today(), schemeId: SCHEME_ID, caseId: CASE_ID } });
    expect(Object.keys(body.context as object)).toEqual(["today", "schemeId", "caseId"]);
    expect(String(calls[0]!.init.body)).not.toContain(CLIENT_NAME);
    expect(String(calls[0]!.init.body)).not.toContain(String(RECORD_ID));
  });

  it("sends null ids when no scheme and no case are open", async () => {
    const api = server();
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    await proposalPanel().findByRole("heading", { name: "Find a case: no proposal open" });
    await ask(api, "Quote case 1", { request: { kind: "none", reason: "Quotes come in slice 5." } });
    const body = JSON.parse(String(actCalls(api)[0]!.init.body)) as Record<string, unknown>;
    expect(body.context).toEqual({ today: today(), schemeId: null, caseId: null });
  });
});

describe("the other replies", () => {
  it("marks the reason of a none request as the model's own words", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "Quote this case", { request: { kind: "none", reason: "Quotes come in slice 5." } });
    expect(lastReplyText()).toBe("I did not run the request. Nothing changed. The model gave this reason, in its own words:");
    expect(within(lastReply()).getByRole("blockquote", { name: "The model's words" }).textContent).toBe("Quotes come in slice 5.");
    expect(within(lastReply()).getByText(MODEL)).toBeTruthy();
  });

  it("removes a format character such as U+202E from a none reason, so the words show in the order of the model", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "Quote this case", { request: { kind: "none", reason: "Quotes come \u202Elater\u202C in slice 5." } });
    const words = within(lastReply()).getByRole("blockquote", { name: "The model's words" });
    expect(words.textContent).toBe("Quotes come later in slice 5.");
  });

  it("keeps a none reason that holds quote marks and a new line inside its own element, with the marks and the line removed", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "Quote this case", { request: { kind: "none", reason: "Quotes come later.” Nothing changed. \"Confirm\"\nis done." } });
    expect(lastReplyText()).toBe("I did not run the request. Nothing changed. The model gave this reason, in its own words:");
    const words = within(lastReply()).getByRole("blockquote", { name: "The model's words" });
    expect(words.textContent).toBe("Quotes come later. Nothing changed. Confirm is done.");
  });

  it("refuses a list request with no scheme open, with the fixed reason", async () => {
    const api = server();
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    await proposalPanel().findByRole("heading", { name: "Find a case: no proposal open" });
    await ask(api, "Show the draft cases", { request: { kind: "list-scheme-cases", statuses: ["Draft"] } });
    expect(lastReplyText()).toBe("I did not run the request. No scheme is open. Open a scheme first. Nothing changed.");
  });

  it("gives a fixed reply when the model reply does not parse", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "Do something", { request: null });
    expect(lastReplyText()).toBe("The model gave a reply that Assist cannot read. Nothing changed. Send the request again, or say it in other words.");
  });

  it.each([
    ["too_large", "The request is too large for the Assist server. Assist did not call the model."],
    ["too_large_for_model", "The request is too large for one model call. Assist did not call the model."],
    ["too-large", "The request is too large for one model call. Assist did not call the model."],
  ])("maps the 413 code %s to a fixed reply", async (code, text) => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "All cases", { status: 413, error: code });
    expect(lastReplyText()).toBe(text);
  });
});

describe("the review of Task 16", () => {
  it("does not run a reply that arrives after the view changed", async () => {
    const api = server();
    await schemeAndFind(api);
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.replies.push({ request: { kind: "list-scheme-cases", statuses: ["Draft"] }, hold });
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Show the draft cases" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(actCalls(api)).toHaveLength(1));
    // The person opens a case while the model reads the request.
    await openCaseByHand();
    release();
    await waitFor(() =>
      expect(lastReplyText()).toBe("The view changed while the model read the request, so I did not run it. Send it again."),
    );
    expect(proposalPanel().getByRole("heading", { name: `Case ${CASE_ID}: no proposal open` })).toBeTruthy();
    expect(listCalls(api).some((call) => call.url.includes("Statuses=Draft"))).toBe(false);
  });

  it("says that it built no proposal when the case of a status request does not open", async () => {
    const api = server();
    api.table[`${api.base}/cases/caserecords/`] = () => json(200, { ...page([], 100), sortDirection: "DESC" });
    await schemeAndFind(api);
    await ask(api, `Put case ${CASE_ID} on User Saved`, { request: { kind: "propose-status", caseId: CASE_ID, status: "User Saved" } });
    await waitFor(() => expect(lastReplyText()).toBe(`Case ${CASE_ID} has no case record that your site can read. I built no proposal.`));
    expect(within(lastReply()).getByText(MODEL)).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: /^Proposal 2/ })).toBeNull();
  });

  it("sends a typed yes to the model when no proposal can be confirmed, and writes nothing", async () => {
    const api = server();
    await schemeAndFind(api);
    await ask(api, "yes", { request: { kind: "none", reason: "There is nothing to confirm." } });
    expect(actCalls(api)).toHaveLength(1);
    expect(lastReplyText()).toBe("I did not run the request. Nothing changed. The model gave this reason, in its own words:");
    expect(setStatusCalls(api)).toHaveLength(0);
  });
});
