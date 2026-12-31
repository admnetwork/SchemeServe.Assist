// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findCase, listCases } from "../../../test/find";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { ownLiveSession } from "../../../test/live-sessions";
import { SEARCH_SIZE } from "../../client/schemes";
import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { READ_BACK_TEXT } from "../../domain/case/status-read-back";
import { openCookieSession } from "../../client/cookie-session";
import { StaleSessionError, type SessionIdentity } from "../../client/session";
import { compareStatus } from "../../domain/case/status-read-back";
import { App } from "../App";
import { LoopWorkspace } from "../LoopWorkspace";
import { PICKER_TEXT, StatusPicker } from "./StatusPicker";
import { StatusResult } from "./StatusResult";
import { STATUS_CHANGE_TEXT } from "../../jobs/case/useStatusChange";
import { CONSEQUENCES_UI_TEXT } from "./Consequences";
import { pickProposal } from "../../../test/history";
import { smallSet } from "../../../test/outcome-scheme";

// Slice 4 Task 10: the status picker, the status proposal, Confirm, and the read-back. Synthetic data only. No value
// comes from inputs/. The picker follows artboard C03. The proposal follows C04, and C05 on labs.

const SESSION_URL = "/apps/assist/api/session";
const BASES = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
  live: "https://api.schemeserve.com",
} as const;
type Env = keyof typeof BASES;
const HOSTS: Record<Env, string> = {
  dev: "acme.dev.schemeserve.com",
  labs: "acme.labs.schemeserve.com",
  beta: "acme.beta.schemeserve.com",
  live: "acme.schemeserve.com",
};
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const OLDER_RECORD_ID = 789500;
const NEW_RECORD_ID = 790002;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const HISTORY_PATH = `/cases/${CASE_ID}/history`;
const REFERRALS_PATH = `${CASE_PATH}/referrals`;
const ANSWERS_PATH = `${CASE_PATH}/answers`;
const SET_STATUS_PATH = `/quote/${RECORD_ID}:setstatus`;
const CLIENT_ID = 5;
const REASON_ONE = "Synthetic reason flat roof";
const REASON_TWO = "Synthetic reason flood area";

// The order of the picker in artboard C03.
const PICKER_ORDER = ["Quotation", "User Saved", "Pending (Invited)", "More Info", "On Cover", "Draft", "Declined", "NTU", "Lapsed", "Cancelled"];

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// The state of the synthetic case on the fake server. A write changes it, as Core would.
type CaseState = { status: string; referred: boolean; records: number[] };

// GET /cases/caserecords/{id} (CasesApi/Models/CaseRecord.cs:69-117).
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
  return { ...historyRow(caseRecordId, "Quotation"), masterAccountId: 7 };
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

function history(state: CaseState) {
  const rows = state.records.map((id) => historyRow(id, id === RECORD_ID ? state.status : "On Cover"));
  return { skip: 0, size: 100, sortBy: "CaseRecordId", sortDirection: "DESC", totalItemCount: rows.length, items: rows };
}

function referral(referralId: number, reason: string, level: number) {
  return { referralId, caseRecordId: RECORD_ID, reason, referralAuthLevel: level, masterAccountId: 7, createdById: 1, deletedById: 0, deletedDate: null };
}

// The reply to POST /quote/{id}:setstatus (QA/Models/CaseRecordCreation/CaseResponse.cs:17-38).
function setStatusReply(state: CaseState) {
  return {
    siteId: 1,
    agentId: 6,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: RECORD_ID,
    recordType: "First Premium",
    recordStatus: state.status,
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    totalPremium: 120,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 0,
    currency: "GBP",
    referred: state.referred,
  };
}

// What the fake server does with a POST to :setstatus. It gets the state and the label, and gives the response.
type OnSetStatus = (state: CaseState, label: string) => Response;

// A 200 that applies the label, as on dev on 2026-11-26.
const APPLY: OnSetStatus = (state, label) => {
  state.status = label;
  return json(200, setStatusReply(state));
};

type ServerOptions = {
  env?: Env;
  state?: Partial<CaseState>;
  onSetStatus?: OnSetStatus;
  referrals?: unknown[];
  extra?: Record<string, FetchHandler>;
};

function server({ env = "dev", state: start = {}, onSetStatus = APPLY, referrals = [], extra = {} }: ServerOptions = {}) {
  const base = BASES[env];
  const state: CaseState = { status: "Quotation", referred: false, records: [OLDER_RECORD_ID, RECORD_ID], ...start };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: env, accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${base}/cases/caserecords/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 2, items: [listItem(OLDER_RECORD_ID), listItem(RECORD_ID)] }),
    [`${base}${CASE_PATH}`]: () => json(200, caseRecord(state)),
    [`${base}${HISTORY_PATH}`]: () => json(200, history(state)),
    [`${base}${REFERRALS_PATH}`]: () => json(200, referrals),
    [`${base}${ANSWERS_PATH}`]: () => json(200, JSON.parse(answersRaw)),
    [`${base}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "SYN-0005", name: "Synthetic Lettings Ltd", badClient: false }),
    [`${base}${SET_STATUS_PATH}`]: (_url, init) => {
      const body = JSON.parse(String(init.body)) as { status: string };
      return onSetStatus(state, body.status);
    },
    ...extra,
  };
  const api = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...api, state, base };
}

type Server = ReturnType<typeof server>;

async function start(api: Server, env: Env = "dev") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[env] }} />);
  await screen.findByText("Test Person");
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: string) {
  return within(proposalPanel().getByRole("region", { name }));
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

async function openCase() {
  await findCase(CASE_ID);
  await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
}

// The scheme, then the case, on a writable environment. The scheme open is Proposal 1.
async function caseOnScheme(api: Server, env: Env = "dev") {
  await start(api, env);
  await openScheme();
  await openCase();
}

function picker() {
  return within(proposalPanel().getByRole("group", { name: "Set the status of the latest record" }));
}

async function pick(label: string, number = 2, target = label.replace(" (Invited)", "")) {
  fireEvent.click(picker().getByRole("button", { name: new RegExp(`^${label.replace(/[()]/g, "\\$&")}`) }));
  return proposalPanel().findByRole("heading", { name: `Proposal ${number}: Set case ${CASE_ID} to ${target}` });
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

function setStatusCalls(api: Server) {
  return api.calls.filter((call) => call.url.includes(":setstatus"));
}

// The SchemeServe calls after a given count, as method and path.
function callsAfter(api: Server, count: number): string[] {
  return api.calls
    .slice(count)
    .filter((call) => call.url.startsWith(api.base))
    .map((call) => `${call.init.method ?? "GET"} ${new URL(call.url).pathname}`);
}

// The consequences block of the status proposal, Task 11. It shows after its reads.
async function consequences() {
  const block = await part("Change").findByRole("region", { name: "Consequences" }, { timeout: 5000 });
  await waitFor(() => expect(within(block).queryByText(CONSEQUENCES_UI_TEXT.reading)).toBeNull(), { timeout: 5000 });
  return within(block);
}

async function result() {
  await proposalPanel().findByRole("list", { name: "Results" }, { timeout: 3000 });
  return within(part("Result").getByRole("listitem", { name: "Step 1: Set the case status" }));
}

// The banner of the result, with the look that it has.
function banner() {
  const element = proposalPanel().getByRole("region", { name: "Result" }).querySelector<HTMLElement>(".banner");
  return { look: element?.className.replace("banner banner--", ""), text: element?.textContent };
}

function strip(index: number) {
  return proposalPanel().getByRole("list", { name: "The loop" }).children[index]?.textContent;
}

const sourceCount = () => screen.getAllByRole("list", { name: "Sources" })[0]?.querySelectorAll(":scope > li time").length;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the status picker", () => {
  it("offers the 10 target statuses in the order of C03, marks the current status, and offers no Error or Imminent", async () => {
    const api = server({ state: { status: "Pending" } });
    await caseOnScheme(api);
    const buttons = picker().getAllByRole("button");
    expect(buttons.map((button) => button.textContent?.replace(/current$/, "").trim())).toEqual(PICKER_ORDER);
    const current = picker().getByRole("button", { name: /^Pending \(Invited\)/ });
    expect(within(current).getByText("current")).toBeTruthy();
    expect(picker().queryByRole("button", { name: /^Error/ })).toBeNull();
    expect(picker().queryByRole("button", { name: /^Imminent/ })).toBeNull();
    expect(
      picker().getByText((_, element) => element?.textContent === "Picking a status builds a proposal with one step. Nothing is written until you press Confirm in it. Error and Imminent can be read but not set."),
    ).toBeTruthy();
  });

  it("builds a proposal with one step from the record when the person picks a status, and sends no write", async () => {
    const api = server();
    await caseOnScheme(api);
    const count = api.calls.length;
    await pick("User Saved");
    const step = within(part("Change").getByRole("listitem", { name: "Step 1: Set the case status" }));
    expect(step.getByRole("group", { name: "Before" }).textContent).toBe("Quotation");
    expect(step.getByRole("group", { name: "After" }).textContent).toBe("User Saved");
    // Task 11: the consequences block reads the rules, the matrix, and the endorsements. Each call is a GET.
    await consequences();
    // The rules list gives 404 here, so loadRules stops after it.
    expect([...new Set(callsAfter(api, count))].sort()).toEqual(
      [`GET /rules/`, `GET ${CASE_PATH}/matrix`, `GET ${CASE_PATH}/endorsements`].sort(),
    );
    expect(setStatusCalls(api)).toHaveLength(0);
    expect(confirmButton().disabled).toBe(false);
  });

  it("says on dev that the rules run and that documents and emails go to the scheme's own recipients", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    expect(part("Change").getByText(/^Writes 1 change to/).textContent).toBe(
      "Writes 1 change to DEV. Then the platform runs the rules at the new status. Documents and emails may not go out while the record is referred or declined, except emails marked (Even if Referred). Documents and emails go to the scheme's own recipients.",
    );
  });

  it.each(["labs", "beta"] as const)("says on %s that these emails are real, with the full text of C05", async (env) => {
    const api = server({ env });
    await caseOnScheme(api, env);
    await pick("On Cover");
    expect(part("Change").getByText(/^Writes 1 change to/).textContent).toBe(
      `Writes 1 change to ${env.toUpperCase()}. Then the platform runs the rules at the new status. Documents and emails may not go out while the record is referred or declined, except emails marked (Even if Referred). On ${env} the emails that the platform sends are real: they go to the scheme's own recipients, not to a test inbox.`,
    );
    expect(confirmButton().textContent).toBe(`Confirm 1 change on ${env}`);
  });

  it("shows the status warnings in part 2, and none blocks Confirm", async () => {
    const api = server({ state: { referred: true } });
    await caseOnScheme(api);
    await pick("On Cover");
    const notes = within(part("Change").getByRole("region", { name: "Notes on this change" }));
    expect(notes.getByText("This case is referred. Core lets an Administrator set it On Cover anyway.")).toBeTruthy();
    expect(notes.getAllByText("Fact from the platform").length).toBeGreaterThan(0);
    expect(part("Action").queryByText("This case is referred. Core lets an Administrator set it On Cover anyway.")).toBeNull();
    expect(part("Action").getByText(/^\d+ notes? (is|are) below, in Change\.$/)).toBeTruthy();
    expect(confirmButton().disabled).toBe(false);
  });

  it("sends the Pending label for Pending (Invited)", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("Pending (Invited)");
    fireEvent.click(confirmButton());
    await result();
    expect(JSON.parse(String(setStatusCalls(api)[0].init.body))).toEqual({ status: "Pending" });
  });

  it("replaces the proposal when the person picks another status: the earlier proposal cannot be confirmed", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(within(screen.getByRole("group", { name: "Open case" })).getByRole("button"));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    fireEvent.click(picker().getByRole("button", { name: /^On Cover/ }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Set case ${CASE_ID} to On Cover` });
    expect(confirmButton().disabled).toBe(false);
    // History selects Proposal 2 again.
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText("A later pick replaced this proposal. Pick the status again in the case view.")).toBeTruthy();
  });
});

describe("Confirm and the read-back", () => {
  it("reads the record, sends one POST with the status only, reads the record and the history again, and shows done", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    const count = api.calls.length;
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText("done")).toBeTruthy();
    expect(banner()).toEqual({ look: "all-done", text: expect.stringMatching(/^1 of 1 change done on (dev|live)\. The record read again has the status User Saved\.$/) as string });
    const after = callsAfter(api, count);
    expect(after.slice(0, 2)).toEqual([`GET ${CASE_PATH}`, `POST ${SET_STATUS_PATH}`]);
    expect(after.slice(2, 4).sort()).toEqual([`GET ${CASE_PATH}`, `GET ${HISTORY_PATH}`].sort());
    expect(setStatusCalls(api)).toHaveLength(1);
    expect(JSON.parse(String(setStatusCalls(api)[0].init.body))).toEqual({ status: "User Saved" });
    expect(within(screen.getByRole("log")).getByText("Done. I read the record again and it is at User Saved. I cannot see which documents went out, so check the case screen.")).toBeTruthy();
  });

  it("counts in the strip the sources that Context lists, before the run, during the new read of the case, and after it", async () => {
    let hold: ReturnType<typeof deferred<Response>> | undefined;
    const api = server({ extra: { [`${BASES.dev}${ANSWERS_PATH}`]: () => (hold ? hold.promise : json(200, JSON.parse(answersRaw))) } });
    await caseOnScheme(api);
    await pick("User Saved");
    expect(sourceCount()).toBeGreaterThan(3);
    await waitFor(() => expect(strip(0)).toBe(`1 Load${sourceCount()} sources read`));
    hold = deferred<Response>();
    fireEvent.click(confirmButton());
    await result();
    await waitFor(() => expect(strip(0)).toBe("1 Loadreading the case again"));
    hold.resolve(json(200, JSON.parse(answersRaw)));
    await waitFor(() => expect(sourceCount()).toBeGreaterThan(3));
    expect(strip(0)).toBe(`1 Load${sourceCount()} sources read`);
  });

  it("opens only the latest record in Context while a proposal is open, and keeps a source that the person opened", async () => {
    const api = server();
    await caseOnScheme(api);
    const heads = () =>
      within(screen.getAllByRole("list", { name: "Sources" })[0])
        .getAllByRole("button")
        .filter((button) => button.classList.contains("scheme-source__head"));
    const open = () => heads().filter((button) => button.getAttribute("aria-expanded") === "true").map((button) => button.querySelector(".source-row__name")?.textContent);
    expect(open()).toEqual(["Latest record", "History", "Answers"]);
    await pick("User Saved");
    expect(open()).toEqual(["Latest record"]);
    fireEvent.click(heads()[1]);
    expect(open()).toEqual(["Latest record", "History"]);
    // The new read of the case after the run keeps the choice.
    fireEvent.click(confirmButton());
    await result();
    await waitFor(() => expect(open()).toEqual(["Latest record", "History"]));
  });

  it("shows no box below Referrals for a record that is not referred", async () => {
    await caseOnScheme(server());
    const row = within(screen.getAllByRole("list", { name: "Sources" })[0]).getByRole("listitem", { name: "Referrals" });
    expect(row.querySelector(".scheme-source__body")).toBeNull();
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("shows first how the change ended, then who confirmed it, when, and where", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    await result();
    const body = proposalPanel().getByRole("region", { name: "Result" }).querySelector(".proposal-part__body");
    expect(body?.children[0]?.className).toContain("banner--all-done");
    expect(body?.children[1]?.textContent).toMatch(/^Confirmed by Test Person at \d\d:\d\d:\d\d on dev\. 1 of 1 change was included\.$/);
  });

  it("shows done for a referred record that changed and stayed referred, as on dev", async () => {
    const api = server({ state: { referred: true } });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    expect((await result()).getByText("done")).toBeTruthy();
  });

  it("shows held when SchemeServe answers 200 and the record stays at another status", async () => {
    const api = server({
      onSetStatus: (state) => {
        state.referred = true;
        return json(200, setStatusReply(state));
      },
      referrals: [referral(1, REASON_ONE, 1)],
    });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText("held")).toBeTruthy();
    expect(banner()).toEqual({ look: "warning", text: "Held. SchemeServe accepted the change, but the record read again has the status Quotation, not User Saved." });
    expect(strip(2)).toBe("3 Applyheld at Quotation");
  });

  it("shows failed with the reply status when SchemeServe refuses and the record keeps the status before", async () => {
    const api = server({ onSetStatus: () => json(400, { message: "Synthetic refusal" }) });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText("failed")).toBeTruthy();
    expect(banner()).toEqual({ look: "stop", text: `Failed. ${READ_BACK_TEXT.refusedNoChange(400)}` });
    expect(strip(2)).toBe("3 Applyfailed at step 1");
    // Core's message shows after the status sentence. The outcome still comes from the read.
    expect(row.getByText("SchemeServe said: Synthetic refusal")).toBeTruthy();
  });

  it("shows an unknown outcome after a 500, and says what the read shows", async () => {
    const api = server({ onSetStatus: () => json(500, {}) });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText("outcome unknown")).toBeTruthy();
    expect(banner()).toEqual({ look: "unknown-outcome", text: `Outcome unknown. ${READ_BACK_TEXT.errorNoChange(500)}` });
    expect(strip(2)).toBe("3 Applyoutcome unknown at step 1");
  });

  it("lists a new record in the history as a side effect", async () => {
    const api = server({
      onSetStatus: (state, label) => {
        state.status = label;
        state.records = [...state.records, NEW_RECORD_ID];
        return json(200, setStatusReply(state));
      },
    });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText(`The history read again has a new record: ${NEW_RECORD_ID}.`)).toBeTruthy();
  });

  it("sends the change once: a second click does nothing", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    const button = confirmButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await result();
    expect(setStatusCalls(api)).toHaveLength(1);
  });

  it("reads the case again after the run, so the case view shows the new status", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    await result();
    fireEvent.click(within(screen.getByRole("group", { name: "Open case" })).getByRole("button"));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await waitFor(() => expect(within(picker().getByRole("button", { name: /^User Saved/ })).getByText("current")).toBeTruthy());
  });
});

// The facts of the page that block the Confirm of a status proposal. The rule is statusConfirmOffReason in src/jobs/off.ts.
describe("the other work of the page that blocks Confirm", () => {
  it("blocks an earlier proposal while the run of a later one goes", async () => {
    const held = deferred<Response>();
    const api = server({ extra: { [`${BASES.dev}${SET_STATUS_PATH}`]: () => held.promise } });
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(within(screen.getByRole("group", { name: "Open case" })).getByRole("button"));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await pick("On Cover", 3);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(setStatusCalls(api)).toHaveLength(1));
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    expect(confirmButton().disabled).toBe(true);
    // Without the fact, the reason is that a later pick replaced the proposal.
    expect(part("Change").getByText("Assist is applying another change. Wait for it to finish.")).toBeTruthy();
    api.state.status = "On Cover";
    held.resolve(json(200, setStatusReply(api.state)));
    expect(await part("Change").findByText("A later pick replaced this proposal. Pick the status again in the case view.")).toBeTruthy();
    expect(setStatusCalls(api)).toHaveLength(1);
  });

  it("blocks Confirm while SchemeServe checks answer sets", async () => {
    const held = deferred<Response>();
    const base = BASES.dev;
    const set = () => json(200, { ...smallSet(), schemeId: SCHEME_ID, questionSetId: 2001 });
    const api = server({
      extra: {
        [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: set,
        [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: set,
        [`${base}/rules/`]: () => json(200, [rawRule(3, { actions: [rawAction("Refer")] })]),
      },
    });
    const answer = (url: string) => (url.includes(":initialise") ? json(200, { requestId: "00000000-0000-4000-8000-000000000001", schemeId: SCHEME_ID, questionSetId: 2001, quoteType: "First Premium", quoteStage: "Quote", answers: [] }) : held.promise);
    const fetch: typeof api.fetch = async (input, init) => (/:initialise|:validate-all/.test(String(input)) ? answer(String(input)) : api.fetch(input, init));
    await caseOnScheme({ ...api, fetch });
    await pick("User Saved");
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Make answer sets" }));
    fireEvent.change(await proposalPanel().findByLabelText("Outcome"), { target: { value: "refer" } });
    fireEvent.change(proposalPanel().getByLabelText("Count"), { target: { value: "1" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Make" }));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Check 1 set" }, { timeout: 15_000 }));
    await proposalPanel().findAllByText(/checking answer set 1 of 1/);
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to User Saved` });
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText("Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.")).toBeTruthy();
    held.resolve(json(200, { status: "Valid", questions: {}, pages: {} }));
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
    expect(setStatusCalls(api)).toHaveLength(0);
  }, 20_000);
});

describe("only the Confirm button writes", () => {
  it("sends no write when the person types yes in the composer", async () => {
    const api = server();
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await within(screen.getByRole("log")).findByText("yes");
    // The loop ends: the composer is free again.
    await waitFor(() => expect((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value).toBe(""));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(setStatusCalls(api)).toHaveLength(0);
    expect(api.calls.filter((call) => call.url.startsWith(api.base)).every((call) => (call.init.method ?? "GET") === "GET")).toBe(true);
  });
});

describe("the case on live with a cookie session", () => {
  it("shows the picker, and takes one status change through Confirm to one write, with the live text and the email warning", async () => {
    const api = server({ env: "live" });
    await caseOnScheme(api, "live");
    await pick("User Saved");
    expect(proposalPanel().queryByText("This session is read-only")).toBeNull();
    expect(part("Change").getByText("This is live. The change affects real customers.")).toBeTruthy();
    expect(part("Change").getByText(/On live the emails that the platform sends are real/)).toBeTruthy();
    expect(confirmButton().disabled).toBe(false);
    expect(setStatusCalls(api)).toHaveLength(0);
    fireEvent.click(confirmButton());
    const row = await result();
    expect(row.getByText("done")).toBeTruthy();
    expect(banner()).toEqual({ look: "all-done", text: expect.stringMatching(/^1 of 1 change done on (dev|live)\. The record read again has the status User Saved\.$/) as string });
    expect(setStatusCalls(api).map((call) => [call.init.method, call.url])).toEqual([["POST", `https://api.schemeserve.com${SET_STATUS_PATH}`]]);
    expect(JSON.parse(String(setStatusCalls(api)[0].init.body))).toEqual({ status: "User Saved" });
  });
});

describe("the case on live with the own login", () => {
  it("shows no picker and no Confirm, and sends no call other than GET", async () => {
    const api = server({ env: "live" });
    render(<LoopWorkspace session={await ownLiveSession()} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
    await openCase();
    expect(proposalPanel().queryByRole("group", { name: "Set the status of the latest record" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    const calls = api.calls.filter((call) => call.url.startsWith(api.base));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => (call.init.method ?? "GET") === "GET")).toBe(true);
  });
});

// The result view of a status change, artboards C06 (done) and C07 (held).
describe("the result of a status change", () => {
  function heldServer(referrals: unknown[] | (() => Response)) {
    const hold: OnSetStatus = (state) => {
      state.referred = true;
      return json(200, setStatusReply(state));
    };
    return typeof referrals === "function"
      ? server({ onSetStatus: hold, extra: { [`${BASES.dev}${REFERRALS_PATH}`]: referrals } })
      : server({ onSetStatus: hold, referrals });
  }

  async function confirmAndRead(api: Server) {
    await caseOnScheme(api);
    await pick("User Saved");
    fireEvent.click(confirmButton());
    await result();
    return part("Result");
  }

  function readAgain(view: ReturnType<typeof part>) {
    return within(view.getByRole("group", { name: "Read again" }));
  }

  it("shows the status before and the status read again, and the history read again, for done", async () => {
    const view = await confirmAndRead(server());
    const before = within(view.getByRole("group", { name: "Before the change" }));
    expect(before.getByText(/^Before, read at \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(before.getByText("Quotation")).toBeTruthy();
    expect(before.getByText("No")).toBeTruthy();
    const after = readAgain(view);
    expect(after.getByText(/^After, read again at \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(after.getByText("User Saved")).toBeTruthy();
    expect(view.getByText("History read again: 2 records, no new record since the change.")).toBeTruthy();
    expect(view.getByText("Assist cannot read which documents and emails the platform produced. Check the case screen.")).toBeTruthy();
    expect(view.queryByRole("group", { name: "Referral reasons on the record" })).toBeNull();
  });

  it("lists a new record of the history as a side effect", async () => {
    const view = await confirmAndRead(
      server({
        onSetStatus: (state, label) => {
          state.status = label;
          state.records = [...state.records, NEW_RECORD_ID];
          return json(200, setStatusReply(state));
        },
      }),
    );
    expect(view.getByText(`History read again: 3 records. New since the change: ${NEW_RECORD_ID}.`)).toBeTruthy();
  });

  it("shows the referral reasons that the person can read for held", async () => {
    const api = heldServer([referral(1, REASON_ONE, 1), referral(2, REASON_TWO, 2)]);
    const view = await confirmAndRead(api);
    const after = readAgain(view);
    expect(after.getByText("Quotation")).toBeTruthy();
    expect(after.getByText("Yes")).toBeTruthy();
    expect(view.getByText("Status asked for:")).toBeTruthy();
    const reasons = within(view.getByRole("group", { name: "Referral reasons on the record" }));
    expect(reasons.getByText("2 reasons")).toBeTruthy();
    // The documents note of C07. The note of C06 is for done only.
    expect(view.getByText("A referred case normally sends nothing. Assist cannot read what was produced.")).toBeTruthy();
    expect(view.queryByText(/Check the case screen/)).toBeNull();
    const rows = reasons.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([`${REASON_ONE}authority level 1`, `${REASON_TWO}authority level 2`]);
    // The step reads the referrals of the record again after held.
    expect(api.calls.filter((call) => call.url === `${BASES.dev}${REFERRALS_PATH}`).length).toBeGreaterThanOrEqual(2);
  });

  it("says that the reasons are above the person's level when a held record gives no live referral", async () => {
    const view = await confirmAndRead(heldServer([]));
    const reasons = within(view.getByRole("group", { name: "Referral reasons on the record" }));
    expect(reasons.getByText(REFERRED_NO_READABLE_REASON)).toBeTruthy();
  });

  it("says how many items of the referrals list Assist cannot show", async () => {
    const view = await confirmAndRead(heldServer([referral(1, REASON_ONE, 1), { referralId: 2 }]));
    const reasons = within(view.getByRole("group", { name: "Referral reasons on the record" }));
    expect(reasons.getByText(REASON_ONE)).toBeTruthy();
    expect(reasons.getByText("Assist cannot show 1 item of the referrals list.")).toBeTruthy();
  });

  it("says when Assist could not read the referrals again", async () => {
    const view = await confirmAndRead(heldServer(() => json(500, {})));
    const reasons = within(view.getByRole("group", { name: "Referral reasons on the record" }));
    expect(reasons.getByText("Assist could not read the referral reasons of the record again.")).toBeTruthy();
  });

  it("says that Assist could not read the record again after a refusal", async () => {
    // The case open and the check before the send read the record. The read after the change fails.
    let reads = 0;
    const record: FetchHandler = () => (++reads <= 2 ? json(200, caseRecord({ status: "Quotation", referred: false, records: [] })) : json(500, {}));
    const view = await confirmAndRead(server({ onSetStatus: () => json(403, {}), extra: { [`${BASES.dev}${CASE_PATH}`]: record } }));
    expect(view.getByText("Assist could not read the record again.")).toBeTruthy();
    expect(view.queryByRole("group", { name: "Read again" })).toBeNull();
  });
});

describe("review changes", () => {
  it("blocks Confirm when the record holds no status text", async () => {
    const api = server({ extra: { [`${BASES.dev}${CASE_PATH}`]: () => json(200, { ...caseRecord({ status: "", referred: false, records: [] }), status: null }) } });
    await caseOnScheme(api);
    await pick("User Saved");
    expect(part("Action").getAllByText("Assist cannot read the status of the record, so it cannot judge the change.").length).toBeGreaterThan(0);
    expect(confirmButton().disabled).toBe(true);
  });

  it("shows no picker on a read-only session that is not on live, and sends only GET", async () => {
    const api = server();
    // A cookie session on dev, made read-only. The same object keeps its token binding. UI code never reads the token.
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS.dev });
    if (!opened.ok) throw new Error("no session");
    const session = opened.session as unknown as { identity: SessionIdentity; current: () => SessionIdentity; assertCurrent: (seen: SessionIdentity) => void };
    const identity: SessionIdentity = Object.freeze({ ...session.identity, readOnly: true });
    session.identity = identity;
    session.current = () => identity;
    session.assertCurrent = (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    };
    render(<LoopWorkspace session={opened.session} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
    await openCase();
    expect(proposalPanel().queryByRole("group", { name: "Set the status of the latest record" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    const calls = api.calls.filter((call) => call.url.startsWith(api.base));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => (call.init.method ?? "GET") === "GET")).toBe(true);
  });

  it("turns the picker off with the busy reason, linked to each option", () => {
    render(<StatusPicker record={{ status: "Quotation", referred: false, laterQuote: false }} accessGroup="Administrators" onPick={() => {}} offReason={PICKER_TEXT.busy} />);
    const group = within(screen.getByRole("group", { name: "Set the status of the latest record" }));
    const options = group.getAllByRole("button") as HTMLButtonElement[];
    expect(options.every((option) => option.disabled)).toBe(true);
    const id = options[0].getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id ?? "")?.textContent).toBe(PICKER_TEXT.busy);
  });

  it("says that Assist did not read the record again after a call that was not sent", () => {
    const change = { target: "User Saved" as const, before: "Quotation", caseRecordId: RECORD_ID, recordIdsBefore: [] };
    const result = compareStatus(change, { ok: false, kind: "read-only" }, { ok: false });
    render(
      <StatusResult
        detail={{ result, target: "User Saved", sent: false, before: { status: "Quotation", referred: false, readAt: null }, after: null, newRecords: null }}
      />,
    );
    expect(screen.getByText("Assist did not send the change, so it did not read the record again.")).toBeTruthy();
    expect(screen.queryByText("Assist could not read the record again.")).toBeNull();
  });
});

// Slice 4 Task 11: the consequences block, artboard C04. Synthetic rules only. Rule 401 reads an Agent field, so the
// run stops at a question. Rule 404 has a condition type that Assist does not evaluate, so its line may run.
// Rule 405 is at Referral and rule 406 at Quotation, so neither runs at User Saved.
let rawId = 5000;

function rawCondition(type: string, parameters: Record<string, string>, testValue = "") {
  return {
    conditionId: rawId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: "Equal_To",
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

function rawAction(type: string, parameters: Record<string, string> = {}) {
  return {
    actionId: rawId++,
    actionTypeId: 1,
    actionTypeName: type,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

function rawRule(ruleId: number, fields: Record<string, unknown>) {
  return {
    ruleId,
    schemeId: SCHEME_ID,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "User Saved",
    masterAccountId: 7,
    conditions: [rawCondition("Always Run", {})],
    actions: [],
    ...fields,
  };
}

const QUESTION_RULE = () =>
  rawRule(401, {
    priority: 1,
    conditions: [rawCondition("Formula", { FormulaOne: '[Agent.Group] = "A"' }, "true")],
    actions: [rawAction("Include Endorsement", { EndorsementValue: "SYN3C" })],
  });

function blockRules(question = true) {
  return [
    ...(question ? [QUESTION_RULE()] : []),
    rawRule(402, { priority: 2, actions: [rawAction("Generate Document", { DocumentName: "Synthetic schedule" })] }),
    rawRule(403, { priority: 3, actions: [rawAction("Send Email", { EmailTemplate: "Synthetic quote email" })] }),
    rawRule(404, { priority: 4, conditions: [rawCondition("Sales Type", {})], actions: [rawAction("Refer", { Reason: "Synthetic referral", AuthLevel: "1" })] }),
    rawRule(405, { caseRecordStatus: "Referral", actions: [rawAction("Decline", { Reason: "Synthetic decline" })] }),
    rawRule(406, { caseRecordStatus: "Quotation", actions: [rawAction("Generate Document", { DocumentName: "Synthetic other" })] }),
  ];
}

// The matrix of the case names one insurer, so the test uses it (CasesApi matrix route).
function blockMatrix() {
  return {
    caseRecordId: RECORD_ID,
    riskGroups: [{ riskGroupId: 1721, insurerId: 42, riskGroupName: "Main", isAddOn: false, paymentFlow: 0, questions: [], modifiers: [], commissions: [] }],
    commissions: [],
  };
}

function blockRoutes(rules: unknown[] = blockRules()): Record<string, FetchHandler> {
  const base = BASES.dev;
  return {
    [`${base}/rules/`]: () => json(200, rules),
    [`${base}${CASE_PATH}/matrix`]: () => json(200, blockMatrix()),
    [`${base}${CASE_PATH}/endorsements`]: () => json(200, page([])),
    [`${base}/endorsements/`]: () => json(200, page([])),
    [`${base}/documenttemplates/`]: () => json(200, page([])),
  };
}

function blockLine(block: ReturnType<typeof within>, name: string) {
  return within(block.getByRole("listitem", { name }));
}

function ruleTestOpenShows() {
  return ruleNote() !== undefined;
}

// The text of the note that names the rules that Assist did not decide.
function ruleNote(): string | undefined {
  const row = proposalPanel().queryByRole("region", { name: "Notes on this change" })?.querySelector('[data-check-id="rule-test-open"].check-row--note');
  return row?.querySelector(".check-row__findings")?.textContent ?? undefined;
}

describe("the consequences block", () => {
  it("shows the block with its label, asks the question, and shows the lines after the answer, with a may run line", async () => {
    const api = server({ extra: blockRoutes() });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(block.getByText("Assist's reading of the rules, not a platform run.")).toBeTruthy();
    expect(block.getByRole("heading").textContent).toBe("Consequences: what the rules would give when the status change to User Saved is written");
    // The run stops at rule 401. The question has no answer, so the warning shows.
    const card = within(block.getByRole("group", { name: "Assist asks, question 1" }));
    expect(ruleNote()).toBe("Rule 401 waits for your answer. Assist cannot say the consequences before it.");
    fireEvent.change(card.getByLabelText("Value of Agent.Group"), { target: { value: "A" } });
    fireEvent.click(card.getByRole("button", { name: "Use this answer" }));

    const answered = within(await block.findByRole("group", { name: "Assist asked, question 1. Answered." }));
    expect(answered.getByText("A")).toBeTruthy();
    expect(answered.getByRole("button", { name: "Change answer to question 1" })).toBeTruthy();
    expect(blockLine(block, "Endorsement added, from rule 401, at User Saved").getByText("Would run")).toBeTruthy();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("Synthetic schedule")).toBeTruthy();
    // Rule 404 may refer the case, so the document and the email may not send.
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("May not send")).toBeTruthy();
    // The document and the email have the same reason, so it shows one time and names both rules.
    expect(block.getAllByText(/Rule 404 may refer the case, and Assist did not decide it\./).map((item) => item.textContent)).toEqual([expect.stringMatching(/^Rules 402 and 403: /)]);
    // The raw action type is for Debug only.
    expect(block.queryByText("Generate Document")).toBeNull();
    expect(blockLine(block, "Email, from rule 403, at User Saved").getByText("Synthetic quote email")).toBeTruthy();
    const mayRun = blockLine(block, "Referral, from rule 404, at User Saved");
    expect(mayRun.getByText("May run")).toBeTruthy();
    expect(mayRun.getByText(/^Assist cannot say if rule 404 fires\./)).toBeTruthy();
    // Rules at Referral and at another status do not run.
    expect(block.queryByRole("listitem", { name: /from rule 405/ })).toBeNull();
    expect(block.queryByRole("listitem", { name: /from rule 406/ })).toBeNull();
    // Rule 404 may run, so the warning still shows. A warning never blocks Confirm.
    expect(ruleNote()).toBe("Assist cannot say if rule 404 fires. The consequences may run.");
    expect(confirmButton().disabled).toBe(false);
  });

  it("shows before Confirm that a document also goes out by email, and each parameter that has no words", async () => {
    const rules = [
      rawRule(402, { priority: 2, actions: [rawAction("Generate Document", { DocumentName: "Synthetic schedule", SendEmail: "True", EmailTemplateSystemName: "SynthMail", Visible: "False", Synthetic: "x" })] }),
    ];
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("also sends an email with template SynthMail")).toBeTruthy();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("not visible")).toBeTruthy();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("Synthetic").parentElement?.textContent).toBe("Synthetic x");
    // The document sends an email, so the block does not say that it read none.
    expect(block.queryByText(/Emails: none read/)).toBeNull();
    expect(block.getByText(/Referrals: none read\./)).toBeTruthy();
  });

  it("says that it read no email for a document that sends none", async () => {
    const rules = [rawRule(402, { priority: 2, actions: [rawAction("Generate Document", { DocumentName: "Synthetic schedule", SendEmail: "False", Visible: "True" })] })];
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("sends no email")).toBeTruthy();
    expect(block.getByText(/Emails: none read\./)).toBeTruthy();
  });

  it("does not show the rule-test-open warning when every line is evaluated and no question is open", async () => {
    const rules = blockRules(false).filter((rule) => rule.ruleId !== 404);
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("Would run")).toBeTruthy();
    expect(ruleTestOpenShows()).toBe(false);
  });

  it("shows the documents and emails of a referred case as may not send, and an email (Even if Referred) as would run", async () => {
    const rules = [
      ...blockRules(false).filter((rule) => rule.ruleId !== 404),
      rawRule(407, { priority: 5, actions: [rawAction("Send Email (Even if Referred)", { EmailTemplate: "Synthetic referral email" })] }),
    ];
    const api = server({ state: { referred: true }, extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    for (const name of ["Document, from rule 402, at User Saved", "Email, from rule 403, at User Saved"]) {
      const row = blockLine(block, name);
      expect(row.getByText("May not send")).toBeTruthy();
      expect(row.queryByText("Would run")).toBeNull();
      expect(row.queryByText(/SchemeServe sends no/)).toBeNull();
    }
    expect(block.getAllByText(/The record is referred\. .*may not send/).map((item) => item.textContent)).toEqual([expect.stringMatching(/^Rules 402 and 403: The record is referred\./)]);
    expect(blockLine(block, "Email, from rule 407, at User Saved").getByText("Would run")).toBeTruthy();
  });

  it("shows the documents and emails as may not send at the target Declined", async () => {
    const rules = blockRules(false)
      .filter((rule) => rule.ruleId !== 404)
      .map((rule) => (rule.caseRecordStatus === "User Saved" ? { ...rule, caseRecordStatus: "Declined" } : rule));
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("Declined");
    const block = await consequences();
    expect(blockLine(block, "Document, from rule 402, at Declined").getByText("May not send")).toBeTruthy();
    expect(block.getByText(/^Rules 402 and 403: The target status is Declined, so the record is declined\./)).toBeTruthy();
  });

  it("moves focus to the answered question after an answer, and to the reopened input after Change answer", async () => {
    const api = server({ extra: blockRoutes() });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    const card = within(block.getByRole("group", { name: "Assist asks, question 1" }));
    fireEvent.change(card.getByLabelText("Value of Agent.Group"), { target: { value: "A" } });
    fireEvent.click(card.getByRole("button", { name: "Use this answer" }));
    const answered = await block.findByRole("group", { name: "Assist asked, question 1. Answered." });
    await waitFor(() => expect(document.activeElement).toBe(answered));
    fireEvent.click(within(answered).getByRole("button", { name: "Change answer to question 1" }));
    const input = (await block.findByLabelText("Value of Agent.Group")) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.value).toBe("A");
  });

  it("says that it reads the rules in a status note", async () => {
    const api = server({ extra: { ...blockRoutes(), [`${BASES.dev}/rules/`]: () => new Promise<Response>(() => undefined) } });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = within(await part("Change").findByRole("region", { name: "Consequences" }));
    expect(block.getByRole("status").textContent).toBe(CONSEQUENCES_UI_TEXT.reading);
  });

  it("shows the not-read line of the Published set when that read fails", async () => {
    const api = server({ extra: { ...blockRoutes(), [`${BASES.dev}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(500, {}) } });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(within(block.getByRole("group", { name: "Not read" })).getByText(/^Published question set not read\./)).toBeTruthy();
  });

  it("reads the rules of the case's scheme when the case is on another scheme than the open one", async () => {
    const otherId = 77;
    const record = caseRecord({ status: "Quotation", referred: false, records: [OLDER_RECORD_ID, RECORD_ID] });
    const api = server({
      extra: {
        ...blockRoutes(blockRules(false).filter((rule) => rule.ruleId !== 404).map((rule) => ({ ...rule, schemeId: otherId }))),
        [`${BASES.dev}${CASE_PATH}`]: () => json(200, { ...record, schemeId: otherId }),
        [`${BASES.dev}/cases/caserecords/`]: () =>
          json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 2, items: [OLDER_RECORD_ID, RECORD_ID].map((id) => ({ ...listItem(id), schemeId: otherId })) }),
        [`${BASES.dev}/schemes/${otherId}`]: () => json(200, { ...scheme(), schemeId: otherId, name: "Synthetic marine" }),
        [`${BASES.dev}/questionsets/scheme/${otherId}/saved`]: () => json(200, JSON.parse(validRaw)),
        [`${BASES.dev}/questionsets/scheme/${otherId}/published`]: () => json(200, JSON.parse(validRaw)),
      },
    });
    await caseOnScheme(api);
    const heading = await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    expect(heading).toBeTruthy();
    fireEvent.click(picker().getByRole("button", { name: /^User Saved/ }));
    await proposalPanel().findByRole("heading", { name: /^Proposal \d+: Set case 620001 to User Saved$/ });
    const block = await consequences();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("Would run")).toBeTruthy();
    const ruleReads = api.calls.filter((call) => call.url.includes("/rules"));
    expect(ruleReads.map((call) => new URL(call.url).searchParams.get("Schemes"))).toEqual([String(otherId)]);
  });

  it("never changes the step, before, or after, and Confirm sends the status only", async () => {
    const api = server({ extra: blockRoutes() });
    await caseOnScheme(api);
    await pick("User Saved");
    const stepRow = () => part("Change").getByRole("listitem", { name: "Step 1: Set the case status" });
    const step = () => within(stepRow());
    const stepText = stepRow().textContent;
    expect(stepText).toContain("User Saved");
    const block = await consequences();
    const card = within(block.getByRole("group", { name: "Assist asks, question 1" }));
    fireEvent.change(card.getByLabelText("Value of Agent.Group"), { target: { value: "A" } });
    fireEvent.click(card.getByRole("button", { name: "Use this answer" }));
    await block.findByRole("group", { name: "Assist asked, question 1. Answered." });
    expect(stepRow().textContent).toBe(stepText);
    expect(step().getByRole("group", { name: "Before" }).textContent).toBe("Quotation");
    expect(step().getByRole("group", { name: "After" }).textContent).toBe("User Saved");
    fireEvent.click(confirmButton());
    await result();
    expect(setStatusCalls(api)).toHaveLength(1);
    expect(JSON.parse(String(setStatusCalls(api)[0].init.body))).toEqual({ status: "User Saved" });
  });

  it("shows a refused rules read as a not-read line, and reads the rules once only", async () => {
    const api = server({ extra: { ...blockRoutes(), [`${BASES.dev}/rules/`]: () => json(403, null) } });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(block.getByText(/^Assist could not read the rules from SchemeServe\./)).toBeTruthy();
    expect(block.queryByRole("listitem")).toBeNull();
    // With no rule test, the warning is not evaluated, and Confirm stays enabled.
    expect(ruleTestOpenShows()).toBe(false);
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(within(screen.getByRole("group", { name: "Open case" })).getByRole("button"));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    fireEvent.click(picker().getByRole("button", { name: /^On Cover/ }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Set case ${CASE_ID} to On Cover` });
    await consequences();
    expect(api.calls.filter((call) => new URL(call.url, "https://assist.invalid").pathname === "/rules/")).toHaveLength(1);
  });

  // Nic stated on 2026-11-27 that the rules filed under On Save Questions run when a status change is written.
  // Rule 410 refers the case, so the target status document of rule 402 may not send. Rule 405 is at Referral.
  it("shows the target status lines, then the On Save Questions lines, each with its group mark, and never changes the step", async () => {
    const rules = [
      ...blockRules(false).filter((rule) => rule.ruleId !== 404),
      rawRule(410, { caseRecordStatus: "On Save Questions", priority: 1, actions: [rawAction("Refer", { Reason: "Synthetic referral", AuthLevel: "1" })] }),
      rawRule(411, {
        caseRecordStatus: "On Save Questions",
        priority: 2,
        conditions: [rawCondition("Formula", { FormulaOne: '[Record.Status] = "User Saved"' }, "true")],
        actions: [rawAction("Send Email", { EmailTemplate: "Synthetic saved email" })],
      }),
    ];
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const stepRow = () => part("Change").getByRole("listitem", { name: "Step 1: Set the case status" });
    const stepText = stepRow().textContent;
    const block = await consequences();
    expect(block.getAllByRole("listitem").map((row) => row.getAttribute("aria-label"))).toEqual([
      "Document, from rule 402, at User Saved",
      "Email, from rule 403, at User Saved",
      "Referral, from rule 410, on save questions",
      "Email, from rule 411, on save questions",
    ]);
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("at User Saved")).toBeTruthy();
    expect(blockLine(block, "Referral, from rule 410, on save questions").getByText("on save questions")).toBeTruthy();
    expect(blockLine(block, "Email, from rule 411, on save questions").getByText("on save questions")).toBeTruthy();
    expect(blockLine(block, "Document, from rule 402, at User Saved").getByText("May not send")).toBeTruthy();
    expect(block.getByText(/Rule 410 of this test refers the case\./)).toBeTruthy();
    expect(block.queryByRole("listitem", { name: /from rule 405/ })).toBeNull();
    expect(block.getByText("Assist's reading of the rules, not a platform run.")).toBeTruthy();
    expect(stepRow().textContent).toBe(stepText);
    expect(within(stepRow()).getByRole("group", { name: "Before" }).textContent).toBe("Quotation");
    expect(within(stepRow()).getByRole("group", { name: "After" }).textContent).toBe("User Saved");
    fireEvent.click(confirmButton());
    await result();
    expect(setStatusCalls(api)).toHaveLength(1);
    expect(JSON.parse(String(setStatusCalls(api)[0].init.body))).toEqual({ status: "User Saved" });
  });

  it("counts a may run line of the On Save Questions group in the rule-test-open warning", async () => {
    const rules = [
      ...blockRules(false).filter((rule) => rule.ruleId !== 404),
      rawRule(412, { caseRecordStatus: "On Save Questions", conditions: [rawCondition("Sales Type", {})], actions: [rawAction("Send Email", { EmailTemplate: "Synthetic saved email" })] }),
    ];
    const api = server({ extra: blockRoutes(rules) });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    expect(blockLine(block, "Email, from rule 412, on save questions").getByText("May run")).toBeTruthy();
    expect(ruleTestOpenShows()).toBe(true);
  });

  it("keeps the answer of the question out of browser storage", async () => {
    const api = server({ extra: blockRoutes() });
    await caseOnScheme(api);
    await pick("User Saved");
    const block = await consequences();
    const card = within(block.getByRole("group", { name: "Assist asks, question 1" }));
    fireEvent.change(card.getByLabelText("Value of Agent.Group"), { target: { value: "Synthetic agent group 7781" } });
    fireEvent.click(card.getByRole("button", { name: "Use this answer" }));
    await block.findByRole("group", { name: "Assist asked, question 1. Answered." });
    const stored = [localStorage, sessionStorage].flatMap((store) => Object.keys(store).map((key) => store.getItem(key) ?? ""));
    expect(stored.join("\n")).not.toContain("Synthetic agent group 7781");
  });
});

// Slice 19 Task 24: a status proposal goes with no question, because one click makes it again (Nic, 2026-12-30).
describe("a click that drops a status proposal", () => {
  const OTHER_CASE_ID = 620009;
  const OTHER_RECORD_ID = 790009;
  const chip = () => within(screen.getByRole("group", { name: "Open case" }));
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  // A second case on the same scheme.
  const twoCases = () => {
    const extra: Record<string, FetchHandler> = {
      [`${BASES.dev}/rules/`]: () => json(200, []),
      [`${BASES.dev}/cases/caserecords/`]: (url) => {
        const id = new URL(url).searchParams.get("Cases");
        const items = id === null || id === String(CASE_ID) ? [listItem(RECORD_ID)] : id === String(OTHER_CASE_ID) ? [{ ...listItem(OTHER_RECORD_ID), caseId: OTHER_CASE_ID }] : [];
        return json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });
      },
      [`${BASES.dev}/cases/caserecords/${OTHER_RECORD_ID}`]: () => json(200, { ...caseRecord({ status: "Quotation", referred: false, records: [] }), caseId: OTHER_CASE_ID, caseRecordId: OTHER_RECORD_ID }),
    };
    return server({ extra });
  };

  function findCase(caseId: number) {
    listCases();
    press("Case id");
    fireEvent.change(screen.getByLabelText("Case id"), { target: { value: String(caseId) } });
    press("Open case");
  }

  async function canConfirm() {
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to On Cover` });
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
  }

  it("does not ask for Start or for another case on the same scheme", async () => {
    await caseOnScheme(twoCases());
    await pick("On Cover");
    findCase(OTHER_CASE_ID);
    await waitFor(() => expect(chip().getByText(String(OTHER_CASE_ID))).toBeTruthy());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(false));
    fireEvent.click(picker().getByRole("button", { name: /^On Cover/ }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Set case ${OTHER_CASE_ID} to On Cover` });
    press("Start");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  });

  it("keeps the case and its proposal when Assist cannot read the other case, and says why", async () => {
    await caseOnScheme(twoCases());
    await pick("On Cover");
    findCase(620010);
    expect((await screen.findAllByText(/case 620010/i)).length).toBeGreaterThan(0);
    await waitFor(() => expect(chip().getByText(String(CASE_ID))).toBeTruthy());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await canConfirm();
  });

  const toCase = async () => {
    fireEvent.click(chip().getByRole("button"));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
  };
  const option = (name: RegExp) => fireEvent.click(picker().getByRole("button", { name }));

  it("replaces the proposal at once for a pick of another status, and the conversation says so", async () => {
    await caseOnScheme(server());
    await pick("On Cover");
    await toCase();
    option(/^User Saved/);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 3: Set case ${CASE_ID} to User Saved` })).toBeTruthy();
    expect(within(screen.getByRole("log")).getByText(STATUS_CHANGE_TEXT.replaces(2))).toBeTruthy();
  });

  it("shows the waiting proposal, with no question and no new proposal, for a pick of the same status", async () => {
    await caseOnScheme(server());
    await pick("On Cover");
    await toCase();
    option(/^On Cover/);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to On Cover` })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^History, 2 proposals/ })).toBeTruthy();
    expect(confirmButton().disabled).toBe(false);
  });
});
