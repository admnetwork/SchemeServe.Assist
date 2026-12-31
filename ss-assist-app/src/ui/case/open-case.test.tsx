// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findCase, findText, listCases } from "../../../test/find";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { startOnLive, type LiveSession } from "../../../test/live-sessions";
import type { ApiClient } from "../../client/api";
import { SEARCH_SIZE } from "../../client/schemes";
import type { SessionIdentity } from "../../client/session";
import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { CASE_ANSWERS_SOURCE_ID, CASE_CLIENT_SOURCE_ID, loadOpenCase, openCaseReply } from "../../jobs/case/useOpenCase";

// Slice 4 Task 2: open a case by its case id as a workspace subject. Synthetic data only. No value comes from inputs/.
// The case page follows artboard C03, and C09 on live.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const OTHER_SCHEME_ID = 77;
const OTHER_SCHEME_NAME = "Synthetic marine";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const OLDER_RECORD_ID = 789500;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const LIST_URL = `${DEV}/cases/caserecords/`;
const HISTORY_PATH = `/cases/${CASE_ID}/history`;
const REFERRALS_PATH = `${CASE_PATH}/referrals`;
const ANSWERS_PATH = `${CASE_PATH}/answers`;
const PUBLISHED_PATH = `/questionsets/scheme/${SCHEME_ID}/published`;
// Case values that must never reach browser storage.
const REASON_ONE = "Synthetic reason sum insured";
const REASON_TWO = "Synthetic reason claims";
// The client of the case. The name shows in the case summary only. It must never reach a Source, the conversation,
// a log line, or browser storage.
const CLIENT_ID = 5;
const CLIENT_PATH = `/clients/${CLIENT_ID}`;
const CLIENT_NAME = "Synthetic Lettings Ltd";
const CLIENT_403 = `Assist could not read client ${CLIENT_ID} of case ${CASE_ID}. SchemeServe returned status 403: the client may belong to another site.`;
// Answer values from the synthetic fixture. They must never reach browser storage, a Source, or a log line.
const ANSWER_VALUES = ["Synthetic Corner Shop", "Synthetic grocer", "Synthetic shelving", "Synthetic orphan value"];

function scheme(schemeId = SCHEME_ID, name = SCHEME_NAME) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// GET /cases/caserecords/{id} (CasesApi/Models/CaseRecord.cs:69-117).
function caseRecord(fields: Record<string, unknown> = {}) {
  return {
    lcid: 2057,
    status: "Quotation",
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: 5,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: true,
    totalPremium: 120,
    ...fields,
  };
}

function listItem(caseRecordId: number) {
  return { ...historyRow(caseRecordId, "Quotation"), masterAccountId: 7 };
}

function recordList(items: unknown[] = [listItem(OLDER_RECORD_ID), listItem(RECORD_ID)]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items };
}

// One row of GET /cases/{id}/history. Core sends them oldest first.
function historyRow(caseRecordId: number, status: string, dates = { inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00" }) {
  return {
    caseRecordId,
    caseId: CASE_ID,
    clientId: 5,
    schemeId: SCHEME_ID,
    referred: false,
    status,
    type: "First Premium",
    ...dates,
    createdDate: "2026-01-01T00:00:00",
    totalPremium: 120,
    caseRecordRiskGroups: null,
    tags: null,
  };
}

function history(rows = [historyRow(OLDER_RECORD_ID, "On Cover"), historyRow(RECORD_ID, "Quotation")]) {
  return { skip: 0, size: 100, sortBy: "CaseRecordId", sortDirection: "DESC", totalItemCount: rows.length, items: rows };
}

function referral(referralId: number, reason: string, level: number, deleted = false) {
  return {
    referralId,
    caseRecordId: RECORD_ID,
    reason,
    referralAuthLevel: level,
    masterAccountId: 7,
    createdById: 1,
    deletedById: deleted ? 42 : 0,
    deletedDate: deleted ? "2026-02-01T00:00:00" : null,
  };
}

function referrals() {
  return [referral(1, REASON_ONE, 1), referral(2, REASON_TWO, 3), referral(3, "Synthetic removed", 1, true)];
}

// GET /clients/{id} (CL/Controllers/ClientsController.cs:18, BaseApi/Controllers/CrudController.cs:48-73, CL/Models/Client.cs:11-72).
function clientReply(clientId = CLIENT_ID, name = CLIENT_NAME) {
  return {
    clientId,
    clientRef: "SYN-0005",
    name,
    title: null,
    firstname: null,
    surname: null,
    address1: "1 Synthetic Street",
    postcode: "ZZ1 1ZZ",
    badClient: false,
  };
}

function routes(extra: Record<string, FetchHandler> = {}, base = DEV, environment: "dev" | "live" = "dev") {
  const DEV = base;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/schemes/${OTHER_SCHEME_ID}`]: () => json(200, scheme(OTHER_SCHEME_ID, OTHER_SCHEME_NAME)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/cases/caserecords/`]: () => json(200, recordList()),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord()),
    [`${DEV}${HISTORY_PATH}`]: () => json(200, history()),
    [`${DEV}${REFERRALS_PATH}`]: () => json(200, referrals()),
    [`${DEV}${ANSWERS_PATH}`]: () => json(200, JSON.parse(answersRaw)),
    [`${DEV}${CLIENT_PATH}`]: () => json(200, clientReply()),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = routes(), hostname = PAGE.hostname) {
  render(<App fetch={api.fetch} page={{ ...PAGE, hostname }} />);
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

// The Case id tab of the find panel (slice 4 Task 4).
function openCase(text: string) {
  listCases();
  fireEvent.click(screen.getByRole("button", { name: "Case id" }));
  fireEvent.change(screen.getByLabelText("Case id"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Open case" }));
}

async function caseOpen() {
  return proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
}

// The calls of the case open. The find panel's list of the scheme's records (Schemes=<id>) is not one of them.
function caseCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/cases/`) && !new URL(call.url).searchParams.has("Schemes"));
}

function callsTo(api: ReturnType<typeof routes>, path: string) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}${path}`) && new URL(call.url).pathname === path);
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

describe("open a case by its case id", () => {
  it("reads the records of the case, the latest record, the history, the referrals, and the answers with GET", async () => {
    const api = await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const calls = caseCalls(api);
    expect(calls[0].url).toBe(`${LIST_URL}?Cases=${CASE_ID}&Skip=0&Size=100`);
    expect(new URL(calls[1].url).pathname).toBe(CASE_PATH);
    expect(calls.slice(2).map((call) => call.url).sort()).toEqual(
      [`${DEV}${HISTORY_PATH}?Skip=0&Size=100`, `${DEV}${REFERRALS_PATH}`, `${DEV}${ANSWERS_PATH}`].sort(),
    );
    expect(calls).toHaveLength(5);
    expect(calls.every((call) => call.init.method === "GET")).toBe(true);
    // The client of the record, for its name in the case summary.
    const client = callsTo(api, CLIENT_PATH);
    expect(client).toHaveLength(1);
    expect(client[0].init.method).toBe("GET");
  });

  it("shows the case chip beside the scheme chip, and the latest record in the proposal column", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const chip = within(screen.getByRole("group", { name: "Open case" }));
    expect(chip.getByText(String(CASE_ID))).toBeTruthy();
    expect(chip.getByText(`record ${RECORD_ID}`)).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy();
    const summary = within(proposalPanel().getByRole("group", { name: "Latest record" }));
    expect(summary.getByText("Quotation")).toBeTruthy();
    expect(summary.getByText("First Premium")).toBeTruthy();
    expect(summary.getByText("Referred")).toBeTruthy();
  });

  // Artboard C03: line 1 the client, the case, and the latest record, then the referred mark. Line 2 the type and the
  // status as tags, then the dates and the total premium.
  it("shows the client name, the ids, the tags, the dates, and the total premium in the case summary, as C03", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const group = proposalPanel().getByRole("group", { name: "Latest record" });
    const summary = within(group);
    expect(await summary.findByText(CLIENT_NAME)).toBeTruthy();
    expect(summary.getByText("case")).toBeTruthy();
    expect(summary.getByText(String(CASE_ID))).toBeTruthy();
    expect(summary.getByText("latest record")).toBeTruthy();
    expect(summary.getByText(String(RECORD_ID))).toBeTruthy();
    expect(summary.getByText("Referred").className).toContain("find-case__referred");
    expect(summary.getByText("First Premium").className).toContain("find-case__tag");
    expect(summary.getByText("Quotation").className).toContain("find-case__tag");
    expect(summary.getByText("inception")).toBeTruthy();
    expect(summary.getByText("01/01/2026")).toBeTruthy();
    expect(summary.getByText("expiry")).toBeTruthy();
    expect(summary.getByText("31/12/2026")).toBeTruthy();
    expect(summary.getByText("total premium")).toBeTruthy();
    expect(summary.getByText("120.00")).toBeTruthy();
    // The client name comes first, before the ids.
    expect(group.textContent?.indexOf(CLIENT_NAME)).toBe(0);
  });

  it("shows no referred mark and a thousands separator for a record that is not referred", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ referred: false, totalPremium: 2065.4 })) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const summary = within(proposalPanel().getByRole("group", { name: "Latest record" }));
    expect(summary.queryByText("Referred")).toBeNull();
    expect(summary.getByText("2,065.40")).toBeTruthy();
  });

  it("shows the heading and the loop strip with the count of the sources in Context, as C03", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const strip = within(proposalPanel().getByRole("list", { name: "The loop" }));
    expect(strip.getByText("1 Load")).toBeTruthy();
    // The record, the client, the history, the answers, the Published question set, and the referrals.
    expect(await strip.findByText("6 sources read")).toBeTruthy();
    expect(contextPanel().getAllByText(/^read \d\d:\d\d:\d\d$/)).toHaveLength(6);
    expect(strip.getByText("2 Act")).toBeTruthy();
    expect(strip.getByText("no change asked for")).toBeTruthy();
    expect(strip.getByText("3 Apply")).toBeTruthy();
    expect(strip.getByText("nothing to apply")).toBeTruthy();
    const note = proposalPanel().getByText("No proposal is open. The case is shown in full in Context, on the left.");
    // The note is in the same column group as the summary and the controls, so it has their 12 pixel gap, as C03.
    expect(note.parentElement).toBe(proposalPanel().getByRole("group", { name: "Latest record" }).parentElement);
  });

  it("says why Test the rules on this case is off while the scheme of the case is not open", async () => {
    await start(routes({ [`${DEV}/schemes/${OTHER_SCHEME_ID}`]: () => json(500, {}), [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const button = await waitFor(() => {
      const found = proposalPanel().getByRole("button", { name: "Test the rules on this case" }) as HTMLButtonElement;
      expect(found.disabled).toBe(true);
      return found;
    });
    const reason = proposalPanel().getByText("Opens when the scheme of the case is open.");
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("shows the two case controls below the summary, and Find another case opens the find panel", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const test = proposalPanel().getByRole("button", { name: "Test the rules on this case" });
    const find = proposalPanel().getByRole("button", { name: "Find another case" });
    const summary = proposalPanel().getByRole("group", { name: "Latest record" });
    expect(summary.compareDocumentPosition(test) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(test.compareDocumentPosition(find) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(find);
    expect(await proposalPanel().findByRole("heading", { name: `Find a case on ${SCHEME_NAME}: no proposal open` })).toBeTruthy();
    // The case stays open in the subject bar.
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
  });

  it("lists the sources with the titles, codes, and summaries of C03, each open", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    const record = within(sources.getByRole("listitem", { name: "Latest record" }));
    expect(record.getByText(`${CASE_ID} / ${RECORD_ID}`)).toBeTruthy();
    expect(record.getByText("1 case record, First Premium")).toBeTruthy();
    const history = within(sources.getByRole("listitem", { name: "History" }));
    expect(history.getByText(String(CASE_ID))).toBeTruthy();
    expect(history.getByText("2 records of the case")).toBeTruthy();
    const answers = within(sources.getByRole("listitem", { name: "Answers" }));
    expect(answers.getByText(`${CASE_ID} / ${RECORD_ID}`)).toBeTruthy();
    expect(answers.getByText("6 answers, 2 of them table cells")).toBeTruthy();
    const referrals = within(sources.getByRole("listitem", { name: "Referrals" }));
    expect(referrals.getByText(`${CASE_ID} / ${RECORD_ID}`)).toBeTruthy();
    expect(referrals.getByText("2 referral reasons")).toBeTruthy();
    // Each source starts open, as in C03, and closes on a click.
    for (const name of ["Latest record", "History", "Answers", "Referrals"]) {
      const head = within(sources.getByRole("listitem", { name })).getAllByRole("button", { expanded: true })[0]!;
      expect(head.getAttribute("aria-expanded")).toBe("true");
    }
    const recordHead = record.getAllByRole("button", { expanded: true })[0]!;
    fireEvent.click(recordHead);
    expect(recordHead.getAttribute("aria-expanded")).toBe("false");
    // The reasons show in the browser, in memory only.
    expect(contextPanel().getByText(REASON_ONE)).toBeTruthy();
    expect(contextPanel().getByText(REASON_TWO)).toBeTruthy();
    expect(contextPanel().queryByText("Synthetic removed")).toBeNull();
  });

  it("shows the fields of the latest record in its source, with the formats of the summary", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const record = within(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("listitem", { name: "Latest record" }));
    const line = (label: string) => record.getByText(`${label}:`).parentElement?.textContent;
    expect(line("CaseId")).toBe(`CaseId: ${CASE_ID}`);
    expect(line("RecordId")).toBe(`RecordId: ${RECORD_ID}`);
    expect(line("Type")).toBe("Type: First Premium");
    expect(line("Status")).toBe("Status: Quotation");
    expect(line("InceptionDate")).toBe("InceptionDate: 01/01/2026");
    expect(line("ExpiryDate")).toBe("ExpiryDate: 31/12/2026");
    expect(line("TotalPremium")).toBe("TotalPremium: 120.00");
    expect(line("Referred")).toBe("Referred: Yes");
  });

  it("shows each referral reason on its own row with its authority level, as C03", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const rows = within(contextPanel().getByRole("list", { name: "Referral reasons" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const [one, two] = rows.map((row) => within(row));
    expect(one.getByText(REASON_ONE)).toBeTruthy();
    expect(one.getByText("authority level")).toBeTruthy();
    expect(one.getByText("1")).toBeTruthy();
    expect(two.getByText(REASON_TWO)).toBeTruthy();
    expect(two.getByText("3")).toBeTruthy();
  });

  // Slice 7 Task 21: the documents have a card of their own, so the not-read box keeps the notes line only.
  it("lists the notes of the case as not read, and no longer the documents", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(contextPanel().getByText("Notes and diary entries on the case not read.")).toBeTruthy();
    expect(contextPanel().queryByText(/Documents already on the case/)).toBeNull();
    expect(contextPanel().queryByText(/Assist cannot list them/)).toBeNull();
  });

  it("says that the reasons are above the referral authority level when a referred record gives no live referral", async () => {
    await start(routes({ [`${DEV}${REFERRALS_PATH}`]: () => json(200, []) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(contextPanel().getByText(REFERRED_NO_READABLE_REASON)).toBeTruthy();
  });

  it("says how many referral items Assist cannot show, and never says that it could not read them", async () => {
    const odd = [referral(1, REASON_ONE, 1), { referralId: 9 }, { ...referral(4, "Synthetic date only", 1), deletedDate: "2026-02-01T00:00:00" }];
    await start(routes({ [`${DEV}${REFERRALS_PATH}`]: () => json(200, odd) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(contextPanel().getByText(REASON_ONE)).toBeTruthy();
    expect(contextPanel().getByText("Assist cannot show 2 items of the referrals list.")).toBeTruthy();
    expect(contextPanel().queryByText(/could not read/)).toBeNull();
  });

  it("shows Core's reason for a 403 on the records of the case, and sends no further call", async () => {
    const api = await start(routes({ [LIST_URL]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    expect(
      await proposalPanel().findByText(
        `Assist could not read the case records of case ${CASE_ID}. SchemeServe returned status 403: a record of the case may belong to another site.`,
      ),
    ).toBeTruthy();
    expect(caseCalls(api)).toHaveLength(1);
    expect(screen.queryByRole("group", { name: "Open case" })).toBeNull();
  });

  it("shows Core's reason for a 403 on the history, reads it once, and still opens the case", async () => {
    const api = await start(routes({ [`${DEV}${HISTORY_PATH}`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(
      contextPanel().getByText(
        `Assist could not read the history of case ${CASE_ID}. SchemeServe returned status 403: a record of the case may belong to another site.`,
      ),
    ).toBeTruthy();
    expect(callsTo(api, HISTORY_PATH)).toHaveLength(1);
  });

  it("shows Core's reason for a 403 on the referrals, and reads them once", async () => {
    const api = await start(routes({ [`${DEV}${REFERRALS_PATH}`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(
      contextPanel().getByText(
        `Assist could not read the referrals of record ${RECORD_ID}. SchemeServe returned status 403: the record may belong to another site.`,
      ),
    ).toBeTruthy();
    expect(callsTo(api, REFERRALS_PATH)).toHaveLength(1);
  });

  it("opens the scheme of a case on another scheme, and shows both chips", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(OTHER_SCHEME_NAME)).toBeTruthy());
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`)).toBe(true);
  });

  it("puts the case that was open back when the person stays", async () => {
    let schemeId = SCHEME_ID;
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId })) }));
    await openScheme();
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByRole("textbox"), { target: { value: "Synthetic words" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this text" }));
    await proposalPanel().findByRole("button", { name: "Remove the submission" });
    openCase(String(CASE_ID));
    await caseOpen();
    schemeId = OTHER_SCHEME_ID;
    openCase(String(CASE_ID));
    fireEvent.click(await screen.findByRole("button", { name: "Stay here" }));
    expect(await caseOpen()).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy();
    expect(proposalPanel().getAllByRole("heading").includes(document.activeElement as HTMLElement)).toBe(true);
  });

  // Slice 19 Task 24. Only the read of the case shows its scheme, so the question comes after that read.
  it("asks before a case on another scheme drops a submission", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openScheme();
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByRole("textbox"), { target: { value: "Synthetic words" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this text" }));
    await proposalPanel().findByRole("button", { name: "Remove the submission" });
    openCase(String(CASE_ID));
    const stay = await screen.findByRole("button", { name: "Stay here" });
    expect(screen.getByRole("alertdialog", { name: "You have a submission. Leave it?" })).toBeTruthy();
    fireEvent.click(stay);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Open case" })).toBeNull());
    expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy();
    await waitFor(() => expect(proposalPanel().getByRole("button", { name: "Open case" })).toBeTruthy());
    expect(proposalPanel().getAllByRole("heading").includes(document.activeElement as HTMLElement)).toBe(true);
    openCase(String(CASE_ID));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, leave it" }));
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(OTHER_SCHEME_NAME)).toBeTruthy());
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
  });

  it("opens the scheme of the case when no scheme is open", async () => {
    await start();
    await findCase(CASE_ID);
    await caseOpen();
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy());
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
  });

  // Slice 19 Task 30. A change of status works on the latest record, so the case opens at that one.
  it("opens the case of an earlier case record at its latest record, and says so", async () => {
    await start(routes({ [LIST_URL]: (url) => json(200, recordList(url.includes("CaseRecords=") ? [listItem(OLDER_RECORD_ID)] : url.includes("Cases=790") || url.includes("Cases=789") ? [] : undefined)) }));
    findText(String(OLDER_RECORD_ID));
    expect(await screen.findByText("No case that you can see has this id.")).toBeTruthy();
    fireEvent.click(await within(screen.getByRole("region", { name: "Case with this case record id" })).findByRole("button", { name: new RegExp(`case ${CASE_ID} record ${OLDER_RECORD_ID}`) }));
    await caseOpen();
    expect(await screen.findByText(`Case record ${OLDER_RECORD_ID} is not the latest record of its case. The case is open at its latest record, ${RECORD_ID}.`)).toBeTruthy();
  });

  it("does not open the scheme again when the case is on the open scheme", async () => {
    const api = await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(callsTo(api, `/schemes/${SCHEME_ID}`)).toHaveLength(1);
  });

  it("sends no call for a case id that is not a whole number", async () => {
    const api = await start();
    await openScheme();
    listCases();
    fireEvent.click(screen.getByRole("button", { name: "Case id" }));
    for (const text of ["abc", "1.5", "-4", "0"]) {
      fireEvent.change(screen.getByLabelText("Case id"), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Open case" }));
      // The panel stays open, so the person can correct the id.
      expect(screen.getByText("Enter the case id as a whole number, such as 790312.")).toBeTruthy();
    }
    expect(caseCalls(api)).toHaveLength(0);
  });

  it("says in the conversation what Assist read, with counts only", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const log = within(screen.getByRole("log"));
    expect(
      log.getByText(
        `Case ${CASE_ID} is open. I read the latest record, 2 records of history, 6 answers, and 2 referral reasons. Pick a status to build a proposal.`,
      ),
    ).toBeTruthy();
  });

  it("writes nothing new to browser storage", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    await proposalPanel().findByText(CLIENT_NAME);
    for (const value of [REASON_ONE, REASON_TWO, String(RECORD_ID), String(CASE_ID), "First Premium", "Quotation", "caseRecordId", CLIENT_NAME, ...ANSWER_VALUES]) {
      expect(stored).not.toContain(value);
    }
  });

  it("shows the inception date and the expiry date of each record in the history, as the case summary does", async () => {
    const rows = [
      historyRow(OLDER_RECORD_ID, "On Cover", { inceptionDate: "2025-01-01T00:00:00", expiryDate: "2025-12-31T00:00:00" }),
      historyRow(RECORD_ID, "Quotation"),
    ];
    await start(routes({ [`${DEV}${HISTORY_PATH}`]: () => json(200, history(rows)) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const records = within(contextPanel().getByRole("list", { name: "Records of the case" })).getAllByRole("listitem");
    expect(records).toHaveLength(2);
    const [latest, older] = records.map((item) => within(item));
    expect(latest.getByText(String(RECORD_ID))).toBeTruthy();
    expect(latest.getByText("inception")).toBeTruthy();
    expect(latest.getByText("01/01/2026")).toBeTruthy();
    expect(latest.getByText("expiry")).toBeTruthy();
    expect(latest.getByText("31/12/2026")).toBeTruthy();
    expect(older.getByText(String(OLDER_RECORD_ID))).toBeTruthy();
    expect(older.getByText("01/01/2025")).toBeTruthy();
    expect(older.getByText("31/12/2025")).toBeTruthy();
  });

  // Artboard C03: line 1 the record id, the type and the status as tags, then the referred mark at the right.
  // The latest row says that a status change acts on it.
  it("shows the type, the status, and the referred mark of each history row, and marks the latest", async () => {
    const rows = [{ ...historyRow(OLDER_RECORD_ID, "On Cover"), type: "Adjustment" }, { ...historyRow(RECORD_ID, "Quotation"), referred: true }];
    await start(routes({ [`${DEV}${HISTORY_PATH}`]: () => json(200, history(rows)) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const [latest, older] = within(contextPanel().getByRole("list", { name: "Records of the case" }))
      .getAllByRole("listitem")
      .map((item) => within(item));
    expect(latest.getByText("Quotation").className).toContain("find-case__tag");
    expect(latest.getByText("First Premium").className).toContain("find-case__tag");
    expect(latest.getByText("Referred").className).toContain("find-case__referred");
    expect(latest.getByText("latest: a status change acts on this record")).toBeTruthy();
    expect(older.getByText("Adjustment").className).toContain("find-case__tag");
    expect(older.getByText("On Cover")).toBeTruthy();
    expect(older.getByText("Not referred")).toBeTruthy();
    expect(older.queryByText(/^latest/)).toBeNull();
  });

  it("says that the history holds more records than the first page", async () => {
    const rows = [historyRow(OLDER_RECORD_ID, "On Cover"), historyRow(RECORD_ID, "Quotation")];
    await start(routes({ [`${DEV}${HISTORY_PATH}`]: () => json(200, { ...history(rows), totalItemCount: 150 }) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(
      contextPanel().getByText(`History of case ${CASE_ID}: the first page holds 2 of 150 records. Assist did not read the rest.`),
    ).toBeTruthy();
  });

  // The case closes when the person opens another scheme while the scheme of the case opens. The held open then ends,
  // and Assist says nothing about the closed case (the isOpen check in openCaseById).
  it("says nothing about a case that closed while its scheme opened", async () => {
    const held = deferred<Response>();
    const api = await start(
      routes({
        [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })),
        [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => held.promise,
      }),
    );
    await openScheme();
    openCase(String(CASE_ID));
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith(`/questionsets/scheme/${OTHER_SCHEME_ID}/published`))).toBe(true));
    // The scheme open runs, so Open or find opens the scheme search. Pick the first scheme again.
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Open case" })).toBeNull());
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const log = within(screen.getByRole("log"));
    expect(log.queryByText(new RegExp(`^Case ${CASE_ID} is open`))).toBeNull();
    expect(screen.queryByRole("group", { name: "Open case" })).toBeNull();
  });

  // Slice 4 Task 4 review: the find panel does not replace a run in progress. So a second case cannot start from the
  // find panel while the scheme of the first case opens. The first case opens and says what it read.
  it("keeps the proposal column while the scheme of an opened case opens, and then says what the case read", async () => {
    const held = deferred<Response>();
    const api = await start(
      routes({
        [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })),
        [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => held.promise,
      }),
    );
    await openScheme();
    openCase(String(CASE_ID));
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith(`/questionsets/scheme/${OTHER_SCHEME_ID}/published`))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    expect(screen.queryByRole("button", { name: "Case id" })).toBeNull();
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const log = within(screen.getByRole("log"));
    expect(await log.findByText(new RegExp(`^Case ${CASE_ID} is open`))).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: `Case ${CASE_ID}: no proposal open` })).toBeTruthy();
  });
});

// Slice 4 Task 3: the answers of the latest record with the question text of the Published question set.
describe("answers with question text", () => {
  function answersTable() {
    return within(contextPanel().getByRole("table", { name: "Answers of the latest record" }));
  }

  // The body rows of the table, without the header row.
  function answerRowNames(): string[] {
    return answersTable()
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.querySelector("code")?.textContent ?? "");
  }

  function search(text: string) {
    fireEvent.change(contextPanel().getByRole("searchbox", { name: "Search the answers" }), { target: { value: text } });
  }

  async function openScheme(version: "Saved" | "Published" = "Saved") {
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("radio", { name: version }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  }

  async function openWithAnswers(api = routes()) {
    await start(api);
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    await contextPanel().findByRole("table", { name: "Answers of the latest record" });
    return api;
  }

  it("lists the answers as a source with the counts only", async () => {
    await openWithAnswers();
    const answers = within(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("listitem", { name: "Answers" }));
    expect(answers.getByText("6 answers, 2 of them table cells")).toBeTruthy();
  });

  it("shows the question text, the form name, and the value of each answer", async () => {
    await openWithAnswers();
    const shop = within(answersTable().getByRole("row", { name: /ShopName/ }));
    expect(shop.getByText("Shop name")).toBeTruthy();
    expect(shop.getByText("ShopName").tagName).toBe("CODE");
    expect(shop.getByText("Synthetic Corner Shop").className).toContain("case-value");
    const cell = within(answersTable().getByRole("row", { name: /StockItems_Description_Row#0/ }));
    expect(cell.getByText("Stock items, row 0, Description")).toBeTruthy();
    expect(cell.getByText("Synthetic shelving")).toBeTruthy();
  });

  it("shows the form name when no question matches", async () => {
    await openWithAnswers();
    const orphan = answersTable().getByRole("row", { name: /SyntheticOrphan/ });
    const question = orphan.querySelector("td");
    expect(question?.textContent).toBe("SyntheticOrphan");
    expect(within(orphan).getByText("Synthetic orphan value")).toBeTruthy();
  });

  it("finds an answer by its question text, by its form name, and by its value", async () => {
    await openWithAnswers();
    search("shop name");
    expect(answerRowNames()).toEqual(["ShopName"]);
    search("stockitems_value");
    expect(answerRowNames()).toEqual(["StockItems_Value_Row#0"]);
    search("4200");
    expect(answerRowNames()).toEqual(["StockItems_Value_Row#0"]);
    search("no such answer");
    expect(contextPanel().getByText("No answer matches the search.")).toBeTruthy();
    search("");
    expect(answerRowNames()).toHaveLength(6);
  });

  it("marks the answers of a deleted table row, and keeps them in the table and in the search", async () => {
    const answers = [
      { questionId: 3, questionName: "StockItems_Description_Row#0", value: "Synthetic shelving", questionType: "Text" },
      { questionId: 3, questionName: "StockItems_Description_Row#1", value: "Synthetic old till", questionType: "Text" },
      { questionId: 3, questionName: "StockItems_DeletedTableRow_Row#1", value: "true", questionType: "Text" },
    ];
    await openWithAnswers(routes({ [`${DEV}${ANSWERS_PATH}`]: () => json(200, answers) }));
    expect(answerRowNames()).toEqual(["StockItems_Description_Row#0", "StockItems_Description_Row#1", "StockItems_DeletedTableRow_Row#1"]);
    const kept = within(answersTable().getByRole("row", { name: /StockItems_Description_Row#0/ }));
    expect(kept.queryByText("deleted row")).toBeNull();
    const deleted = within(answersTable().getByRole("row", { name: /StockItems_Description_Row#1/ }));
    expect(deleted.getByText("deleted row")).toBeTruthy();
    expect(deleted.getByText("Stock items, row 1, Description")).toBeTruthy();
    expect(within(answersTable().getByRole("row", { name: /StockItems_DeletedTableRow_Row#1/ })).getByText("deleted row")).toBeTruthy();
    search("old till");
    expect(answerRowNames()).toEqual(["StockItems_Description_Row#1"]);
    expect(answersTable().getByText("deleted row")).toBeTruthy();
  });

  // Artboard C03: 8 rows first, then 20 more on each request.
  it("shows the first 8 answers, and the next 20 on request", async () => {
    const many = Array.from({ length: 45 }, (_, index) => ({ questionId: index, questionName: `Synthetic${index}`, value: String(index), questionType: "Text" }));
    await openWithAnswers(routes({ [`${DEV}${ANSWERS_PATH}`]: () => json(200, many) }));
    expect(answerRowNames()).toHaveLength(8);
    fireEvent.click(contextPanel().getByRole("button", { name: "Showing 8 of 45 answers. Show the next 20." }));
    expect(answerRowNames()).toHaveLength(28);
    fireEvent.click(contextPanel().getByRole("button", { name: "Showing 28 of 45 answers. Show the next 20." }));
    expect(answerRowNames()).toHaveLength(45);
    expect(contextPanel().queryByRole("button", { name: /Show the next 20/ })).toBeNull();
    // A new search starts again at 8 rows.
    search("Synthetic");
    expect(answerRowNames()).toHaveLength(8);
  });

  it("reads the Published question set of the case's scheme when the Saved version is open", async () => {
    const api = await openWithAnswers();
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
    expect(within(contextPanel().getByRole("list", { name: "Sources" })).getByText("Question set, published")).toBeTruthy();
    // Slice 7 Task 19: the card of the set that the case read has Show.
    expect(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("button", { name: "Show Question set, published" }).className).toBe("source-row__press");
  });

  it("uses the Published question set of the open scheme, and does not read it again", async () => {
    const api = await start();
    await openScheme("Published");
    openCase(String(CASE_ID));
    await caseOpen();
    await waitFor(() => expect(answersTable().getByText("Shop name")).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
  });

  it("uses the Published question set that the case's scheme opened with, when no scheme was open", async () => {
    const api = await start();
    await findCase(CASE_ID);
    await caseOpen();
    await waitFor(() => expect(contextPanel().getByRole("table", { name: "Answers of the latest record" })).toBeTruthy());
    await waitFor(() => expect(answersTable().getByText("Shop name")).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
  });

  it("shows a not-read line for a 403 on the answers, and reads them once", async () => {
    const api = await start(routes({ [`${DEV}${ANSWERS_PATH}`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(
      contextPanel().getByText(
        `Assist could not read the answers of record ${RECORD_ID} of case ${CASE_ID}. SchemeServe returned status 403: the record may belong to another site.`,
      ),
    ).toBeTruthy();
    expect(contextPanel().queryByRole("table", { name: "Answers of the latest record" })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, ANSWERS_PATH)).toHaveLength(1);
  });

  it("shows a not-read line for a 403 on the Published question set, reads it once, and shows the form names", async () => {
    const api = await start(routes({ [`${DEV}${PUBLISHED_PATH}`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const text = `Published question set of scheme ${SCHEME_ID} not read. SchemeServe returned status 403. The answers show form names, not question text.`;
    expect(await contextPanel().findByText(text)).toBeTruthy();
    expect(contextPanel().getAllByText(text)).toHaveLength(1);
    expect(answersTable().queryByText("Shop name")).toBeNull();
    expect(answersTable().getByText("ShopName")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
  });

  it("does not read the Published question set again after the open of the case's scheme got 403 for it", async () => {
    const api = await start(routes({ [`${DEV}${PUBLISHED_PATH}`]: () => json(403, {}) }));
    await findCase(CASE_ID);
    await caseOpen();
    const text = `Published question set of scheme ${SCHEME_ID} not read. SchemeServe returned status 403. The answers show form names, not question text.`;
    expect(await contextPanel().findByText(text)).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
    expect(answersTable().getByText("ShopName")).toBeTruthy();
  });

  it("says that it reads the question text while the question set loads", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}${PUBLISHED_PATH}`]: () => held.promise }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(await contextPanel().findByText("Reading the question text.")).toBeTruthy();
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(contextPanel().queryByText("Reading the question text.")).toBeNull();
    expect(answersTable().getByText("Shop name")).toBeTruthy();
  });

  it("shows an answer value with markup as text, and adds no element", async () => {
    const markup = "<img src=x onerror=alert(1)>";
    const list = [{ questionId: 1, questionName: "ShopName", value: markup, questionType: "Text" }];
    await openWithAnswers(routes({ [`${DEV}${ANSWERS_PATH}`]: () => json(200, list) }));
    expect(answersTable().getByText(markup)).toBeTruthy();
    expect(contextPanel().getByRole("table", { name: "Answers of the latest record" }).querySelector("img")).toBeNull();
  });

  it("names the three search fields in the placeholder", async () => {
    await openWithAnswers();
    const box = contextPanel().getByRole("searchbox", { name: "Search the answers" });
    expect(box.getAttribute("placeholder")).toBe("Search 6 answers by question, form name, or value");
  });

  // Artboard C03: a label element that only a screen reader reads, around the search icon and the input.
  it("names the search with a label element for screen readers", async () => {
    await openWithAnswers();
    const box = contextPanel().getByRole("searchbox", { name: "Search the answers" }) as HTMLInputElement;
    expect(box.getAttribute("aria-label")).toBeNull();
    expect(box.labels?.[0]?.textContent).toBe("Search the answers");
  });

  it("drops the question set of an earlier case that arrives after a later case opened", async () => {
    const B_CASE_ID = 620002;
    const B_RECORD_ID = 790002;
    const B_PATH = `/cases/caserecords/${B_RECORD_ID}`;
    const held = deferred<Response>();
    let reads = 0;
    const api = await start(
      routes({
        [LIST_URL]: (url) => {
          const caseId = Number(new URL(url).searchParams.get("Cases"));
          const item = caseId === B_CASE_ID ? { ...listItem(B_RECORD_ID), caseId: B_CASE_ID } : listItem(RECORD_ID);
          return json(200, recordList([item]));
        },
        [`${DEV}${B_PATH}`]: () => json(200, caseRecord({ caseId: B_CASE_ID, caseRecordId: B_RECORD_ID })),
        [`${DEV}/cases/${B_CASE_ID}/history`]: () => json(200, history([])),
        [`${DEV}${B_PATH}/referrals`]: () => json(200, []),
        [`${DEV}${B_PATH}/answers`]: () => json(200, JSON.parse(answersRaw)),
        // The open of the Saved version reads nothing here. The first case read waits. The second gives 403.
        [`${DEV}${PUBLISHED_PATH}`]: () => (++reads === 1 ? held.promise : json(403, {})),
      }),
    );
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    await waitFor(() => expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1));
    openCase(String(B_CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${B_CASE_ID}: no proposal open` });
    const text = `Published question set of scheme ${SCHEME_ID} not read. SchemeServe returned status 403. The answers show form names, not question text.`;
    await contextPanel().findByText(text);
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(contextPanel().getByText(text)).toBeTruthy();
    expect(answersTable().queryByText("Shop name")).toBeNull();
  });

  it("never puts an answer in a Source, a log line, the conversation, or browser storage", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    await openWithAnswers();
    search("Synthetic");
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    const lines = logged.map((item) => (item instanceof Error ? item.message : String(item))).join("\n");
    const conversation = screen.getByRole("log").textContent ?? "";
    for (const value of [...ANSWER_VALUES, "ShopName", "SyntheticOrphan"]) {
      expect(stored).not.toContain(value);
      expect(lines).not.toContain(value);
      expect(conversation).not.toContain(value);
    }
  });
});

describe("the Source of the answers", () => {
  it("holds the count of the answers only, never a name or a value", async () => {
    const answers = JSON.parse(answersRaw);
    const data: Record<string, unknown> = {
      "/cases/caserecords": recordList(),
      [CASE_PATH]: caseRecord(),
      [HISTORY_PATH]: history(),
      [REFERRALS_PATH]: referrals(),
      [ANSWERS_PATH]: answers,
      [CLIENT_PATH]: clientReply(),
    };
    const api = {
      get: async (path: string) => {
        const key = new URL(path, DEV).pathname;
        return key in data ? { ok: true, status: 200, data: data[key] } : { ok: false, kind: "http", status: 404 };
      },
    } as unknown as ApiClient;
    const identity = { environment: "dev" } as SessionIdentity;
    const outcome = await loadOpenCase(api, identity, CASE_ID, { openSchemeId: SCHEME_ID, otherScheme: "open" }, "case-1", () => true);
    if (outcome.kind !== "open") throw new Error(`The case did not open: ${outcome.kind}.`);
    const source = outcome.openCase.sources.find((item) => item.id === CASE_ANSWERS_SOURCE_ID);
    expect(source).toBeDefined();
    expect(source?.size).toEqual({ answers: 6 });
    expect(source?.fields).toBeUndefined();
    const text = JSON.stringify(outcome.openCase.sources);
    for (const value of [...ANSWER_VALUES, "ShopName", "StockItems_Value_Row#0", "SyntheticOrphan", CLIENT_NAME]) expect(text).not.toContain(value);
  });

  it("holds the client read with the id and the count only, never the name", async () => {
    const data: Record<string, unknown> = {
      "/cases/caserecords": recordList(),
      [CASE_PATH]: caseRecord(),
      [HISTORY_PATH]: history(),
      [REFERRALS_PATH]: referrals(),
      [ANSWERS_PATH]: JSON.parse(answersRaw),
      [CLIENT_PATH]: clientReply(),
    };
    const api = {
      get: async (path: string) => {
        const key = new URL(path, DEV).pathname;
        return key in data ? { ok: true, status: 200, data: data[key] } : { ok: false, kind: "http", status: 404 };
      },
    } as unknown as ApiClient;
    const identity = { environment: "dev" } as SessionIdentity;
    const outcome = await loadOpenCase(api, identity, CASE_ID, { openSchemeId: SCHEME_ID, otherScheme: "open" }, "case-1", () => true);
    if (outcome.kind !== "open") throw new Error(`The case did not open: ${outcome.kind}.`);
    const source = outcome.openCase.sources.find((item) => item.id === CASE_CLIENT_SOURCE_ID);
    expect(source).toEqual(expect.objectContaining({ path: CLIENT_PATH, size: { clients: 1 } }));
    expect(source?.fields).toBeUndefined();
    expect(JSON.stringify(outcome.openCase.sources)).not.toContain(CLIENT_NAME);
    expect(outcome.openCase.client).toMatchObject({ kind: "read", clientId: CLIENT_ID, name: CLIENT_NAME });
    expect(openCaseReply(outcome.openCase, false)).not.toContain(CLIENT_NAME);
  });
});

// The client of the case, for its name in the case summary (Nic, 2026-11-27).
// GET /clients/{id} (CL/Controllers/ClientsController.cs:18, BaseApi/Controllers/CrudController.cs:48-73).
describe("the client of the case", () => {
  it("lists the client read as a source with the id and no name", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    await proposalPanel().findByText(CLIENT_NAME);
    const client = within(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("listitem", { name: "Client" }));
    expect(client.getByText(String(CLIENT_ID))).toBeTruthy();
    expect(client.getByText("1 client, name only")).toBeTruthy();
    expect(contextPanel().queryByText(CLIENT_NAME)).toBeNull();
  });

  it("shows the client id and a not-read line for a 403, reads the client once, and still opens the case", async () => {
    const api = await start(routes({ [`${DEV}${CLIENT_PATH}`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const summary = within(proposalPanel().getByRole("group", { name: "Latest record" }));
    expect(summary.getByText(`Client ${CLIENT_ID}`)).toBeTruthy();
    expect(summary.getByText("name not read")).toBeTruthy();
    expect(summary.queryByText("Test the rules on this case")).toBeNull();
    expect(proposalPanel().queryByText("Opens when the scheme of the case is open.")).toBeNull();
    expect(screen.getAllByText(CLIENT_403)).toHaveLength(1);
    expect(within(contextPanel().getByRole("list", { name: "Sources" })).queryByRole("listitem", { name: "Client" })).toBeNull();
    expect(contextPanel().getByRole("table", { name: "Answers of the latest record" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callsTo(api, CLIENT_PATH)).toHaveLength(1);
  });

  it("shows the client id and says that the client record has no name, when the name fields are empty", async () => {
    const reply = { ...clientReply(), name: "", title: null, firstname: " ", surname: null };
    await start(routes({ [`${DEV}${CLIENT_PATH}`]: () => json(200, reply) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const summary = within(proposalPanel().getByRole("group", { name: "Latest record" }));
    expect(await summary.findByText(`Client ${CLIENT_ID}`)).toBeTruthy();
    expect(summary.getByText("no name on the client record")).toBeTruthy();
    expect(summary.queryByText("name not read")).toBeNull();
    expect(within(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("listitem", { name: "Client" })).getByText("1 client, name only")).toBeTruthy();
  });

  it("shows the client id and a not-read line for a reply that does not parse or names another client", async () => {
    for (const reply of [{ clientId: "5", name: CLIENT_NAME }, clientReply(6)]) {
      const api = await start(routes({ [`${DEV}${CLIENT_PATH}`]: () => json(200, reply) }));
      await openScheme();
      openCase(String(CASE_ID));
      await caseOpen();
      const summary = within(proposalPanel().getByRole("group", { name: "Latest record" }));
      expect(summary.getByText(`Client ${CLIENT_ID}`)).toBeTruthy();
      expect(summary.queryByText(CLIENT_NAME)).toBeNull();
      expect(
        contextPanel().getByText(`Assist could not read client ${CLIENT_ID} of case ${CASE_ID}. The answer is not JSON that Assist can read.`),
      ).toBeTruthy();
      expect(callsTo(api, CLIENT_PATH)).toHaveLength(1);
      cleanup();
    }
  });

  it("drops the client of an earlier case that arrives after a later case opened", async () => {
    const B_CASE_ID = 620002;
    const B_RECORD_ID = 790002;
    const B_PATH = `/cases/caserecords/${B_RECORD_ID}`;
    const B_CLIENT_NAME = "Synthetic Holdings Ltd";
    const held = deferred<Response>();
    await start(
      routes({
        [LIST_URL]: (url) => {
          const caseId = Number(new URL(url).searchParams.get("Cases"));
          const item = caseId === B_CASE_ID ? { ...listItem(B_RECORD_ID), caseId: B_CASE_ID } : listItem(RECORD_ID);
          return json(200, recordList([item]));
        },
        [`${DEV}${B_PATH}`]: () => json(200, caseRecord({ caseId: B_CASE_ID, caseRecordId: B_RECORD_ID, clientId: 6 })),
        [`${DEV}/cases/${B_CASE_ID}/history`]: () => json(200, history([])),
        [`${DEV}${B_PATH}/referrals`]: () => json(200, []),
        [`${DEV}${B_PATH}/answers`]: () => json(200, JSON.parse(answersRaw)),
        [`${DEV}${CLIENT_PATH}`]: () => held.promise,
        [`${DEV}/clients/6`]: () => json(200, clientReply(6, B_CLIENT_NAME)),
      }),
    );
    await openScheme();
    openCase(String(CASE_ID));
    await waitFor(() => expect(screen.getByRole("heading", { name: `Opening case ${CASE_ID}` })).toBeTruthy());
    openCase(String(B_CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${B_CASE_ID}: no proposal open` });
    expect(await proposalPanel().findByText(B_CLIENT_NAME)).toBeTruthy();
    await act(async () => {
      held.resolve(json(200, clientReply()));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText(CLIENT_NAME)).toBeNull();
    expect(proposalPanel().getByText(B_CLIENT_NAME)).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: `Case ${B_CASE_ID}: no proposal open` })).toBeTruthy();
  });

  it("never puts the client name in a Source, a log line, the conversation, or browser storage", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    await proposalPanel().findByText(CLIENT_NAME);
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    expect(storedValues().join("\n")).not.toContain(CLIENT_NAME);
    expect(logged.map((item) => (item instanceof Error ? item.message : String(item))).join("\n")).not.toContain(CLIENT_NAME);
    expect(screen.getByRole("log").textContent ?? "").not.toContain(CLIENT_NAME);
    expect(contextPanel().queryByText(CLIENT_NAME)).toBeNull();
  });
});

// Artboard C09: the case open on live with the own login. The case reads as on dev. Nothing offers a change.
// A cookie session on live can write, so it shows the case as on dev (slice 13 spec, "Writes on live").
describe("the case on live", () => {
  async function openOnLive(mode: LiveSession = "own") {
    await startOnLive(mode, routes());
    await findCase(CASE_ID);
    await caseOpen();
  }

  it("shows the picker and no read-only text or label in a cookie session", async () => {
    await openOnLive("cookie");
    expect(proposalPanel().getByRole("group", { name: "Set the status of the latest record" })).toBeTruthy();
    expect(within(proposalPanel().getByRole("list", { name: "The loop" })).queryByText("not available on live")).toBeNull();
    expect(proposalPanel().queryByText(/Live is read only/)).toBeNull();
    expect(proposalPanel().queryByText(/No status control on live/)).toBeNull();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByRole("listitem", { name: "Documents on the case" })).toBeTruthy();
    expect(sources.queryByText("Read only")).toBeNull();
    expect(await within(screen.getByRole("log")).findByText(/^Case 620001 is open\. .* Pick a status to build a proposal\.$/)).toBeTruthy();
  });

  it("says that Apply is not available on live, and that the status cannot be changed from Assist", async () => {
    await openOnLive();
    const strip = within(proposalPanel().getByRole("list", { name: "The loop" }));
    expect(strip.getByText("not available on live")).toBeTruthy();
    expect(strip.queryByText("nothing to apply")).toBeNull();
    expect(proposalPanel().getByText("Live is read only.").parentElement?.textContent).toBe("Live is read only. The case can be read here. Its status cannot be changed from Assist.");
    expect(proposalPanel().getByText("No status control on live. Open this case on an environment that can be written to.")).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: "Test the rules on this case" })).toBeTruthy();
    const log = within(screen.getByRole("log"));
    expect(
      await log.findByText(
        `Case ${CASE_ID} is open. I read the latest record, 2 records of history, 6 answers, and 2 referral reasons. Live is read only, so there is no status control here.`,
      ),
    ).toBeTruthy();
  });

  it("marks each case source as read only", async () => {
    await openOnLive();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    for (const name of ["Latest record", "History", "Answers", "Referrals", "Documents on the case"]) {
      const mark = within(sources.getByRole("listitem", { name })).getByText("Read only");
      // The lock icon comes before the words, as C09.
      expect(mark.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    }
  });

  it("shows no live notes on dev", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    expect(proposalPanel().queryByText(/Live is read only/)).toBeNull();
    expect(proposalPanel().queryByText(/No status control on live/)).toBeNull();
    expect(within(contextPanel().getByRole("list", { name: "Sources" })).queryByText("Read only")).toBeNull();
  });
});

// Slice 7 Task 16: "Start" in the subject bar closes the open case with the subject and the case view.
describe("Start with an open case", () => {
  it("clears the scheme, the case, and the case view, keeps the history, and sends no request", async () => {
    const api = await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const callsBefore = api.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await act(async () => {});
    expect(screen.queryByRole("group", { name: "Open case" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Open scheme" })).toBeNull();
    expect(proposalPanel().getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import a bundle" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
    expect(api.calls).toHaveLength(callsBefore);
  });
});

// Slice 7 Task 21: the card "Documents on the case". It reads nothing until Show. Show lists the documents of the case,
// 50 a page with More, from GET /documents/?Cases={id} (DocumentsApi/Controllers/DocumentsController.cs:31-34). A list
// item has no file name and no file link (DocumentsApi/Models/DocumentListItem.cs:13-30). Synthetic values only.
describe("the documents on the case", () => {
  const DOCUMENTS = "Documents on the case";
  const DOCUMENT_TYPE = "Synthetic schedule";

  function documentItem(documentId: number, fields: Record<string, unknown> = {}) {
    return {
      documentId,
      caseId: CASE_ID,
      caseRecordId: RECORD_ID,
      schemeId: SCHEME_ID,
      claimId: 0,
      type: DOCUMENT_TYPE,
      generatedAtStatus: "Quotation",
      createdDate: "2026-11-30T10:15:00",
      modifiedLastDate: "2026-11-30T10:15:00",
      documentTemplateId: 31,
      accountId: 7,
      masterAccountId: 7,
      clientId: CLIENT_ID,
      visibleToSubAccount: false,
      ...fields,
    };
  }

  // The list of the case, with total documents. The first document is an upload, with template id 0.
  function documentList(total: number): FetchHandler {
    return (url) => {
      const query = new URL(url).searchParams;
      const skip = Number(query.get("Skip"));
      const size = Number(query.get("Size"));
      const items = Array.from({ length: Math.max(0, Math.min(size, total - skip)) }, (_value, index) => {
        const id = 830001 + skip + index;
        return id === 830001 ? documentItem(id, { documentTemplateId: 0, generatedAtStatus: "On Cover" }) : documentItem(id);
      });
      return json(200, { skip, size, sortBy: "DocumentId", sortDirection: "ASC", totalItemCount: total, items });
    };
  }

  function documentCalls(api: ReturnType<typeof routes>, base = DEV) {
    return api.calls.filter((call) => call.url.startsWith(base) && new URL(call.url).pathname.toLowerCase().startsWith("/documents"));
  }

  function documentsCard() {
    return within(within(contextPanel().getByRole("list", { name: "Sources" })).getByRole("listitem", { name: DOCUMENTS }));
  }

  it("shows the card with no read time and no count, says that a press on the row reads it, and reads nothing", async () => {
    const api = await start(routes({ [`${DEV}/documents/`]: documentList(3) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const card = documentsCard();
    expect(card.getByText(DOCUMENTS)).toBeTruthy();
    expect(card.getByText("Press the row to read the list of the documents.")).toBeTruthy();
    expect(card.queryByText(/^read \d\d:\d\d:\d\d$/)).toBeNull();
    expect(card.getByRole("button", { name: `Show ${DOCUMENTS}` })).toBeTruthy();
    expect(documentCalls(api)).toHaveLength(0);
    // The card is not a source that the open read.
    expect(within(proposalPanel().getByRole("list", { name: "The loop" })).getByText("6 sources read")).toBeTruthy();
  });

  it("lists the id, the type, the status at generation, the created date, and the template id, 50 a page with More", async () => {
    const api = await start(routes({ [`${DEV}/documents/`]: documentList(60) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    const table = within(await documentsCard().findByRole("table", { name: DOCUMENTS }));
    expect(table.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Id", "Type", "Status at generation", "Created", "Template"]);
    const rows = table.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(50);
    expect(within(rows[0]!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["830001", DOCUMENT_TYPE, "On Cover", "30/11/2026", "None"]);
    expect(within(rows[1]!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["830002", DOCUMENT_TYPE, "Quotation", "30/11/2026", "31"]);
    expect(documentsCard().getByText("Documents 1 to 50 of 60.")).toBeTruthy();
    expect(documentCalls(api).map((call) => call.url)).toEqual([`${DEV}/documents/?Cases=${CASE_ID}&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC`]);
    fireEvent.click(documentsCard().getByRole("button", { name: "More" }));
    expect(await documentsCard().findByText("Documents 1 to 60 of 60.")).toBeTruthy();
    expect(documentCalls(api).map((call) => new URL(call.url).searchParams.get("Skip"))).toEqual(["0", "50"]);
    expect(documentsCard().queryByRole("button", { name: "More" })).toBeNull();
    // Hide unmounts the viewer, so the rows go.
    fireEvent.click(documentsCard().getByRole("button", { name: `Hide ${DOCUMENTS}` }));
    expect(documentsCard().queryByRole("table", { name: DOCUMENTS })).toBeNull();
  });

  it("reads no file and no single document, and keeps nothing in browser storage", async () => {
    const api = await start(routes({ [`${DEV}/documents/`]: documentList(3) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    await documentsCard().findByText("Documents 1 to 3 of 3.");
    const calls = documentCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => call.init.method === "GET" && new URL(call.url).pathname === "/documents/")).toBe(true);
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [DOCUMENT_TYPE, "830001", "830002"]) expect(stored).not.toContain(value);
  });

  // Core refuses the whole page when the user may not open one document (DocumentsController.cs:43-50).
  it("says that SchemeServe refused the list on a 403", async () => {
    await start(routes({ [`${DEV}/documents/`]: () => json(403, {}) }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    expect(
      await documentsCard().findByText("SchemeServe refused the list. One or more documents on this case are not open to this user.", { exact: false }),
    ).toBeTruthy();
    expect(documentsCard().queryByText(/status 403/)).toBeNull();
  });

  it("says that SchemeServe sent a shape that Assist does not read, for an item of another case", async () => {
    const other = (url: string) => {
      const reply = documentList(2)(url, {}) as Response;
      return reply.json().then((body: { items: Record<string, unknown>[] }) => {
        body.items[1] = { ...body.items[1], caseId: CASE_ID + 1 };
        return json(200, body);
      });
    };
    await start(routes({ [`${DEV}/documents/`]: other as FetchHandler }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    expect(await documentsCard().findByText("Assist could not read this source. SchemeServe sent a shape that Assist does not read.", { exact: false })).toBeTruthy();
    expect(documentsCard().queryByRole("table", { name: DOCUMENTS })).toBeNull();
  });

  it("shows not known for a missing type and a missing status, as for the created date", async () => {
    const empty: FetchHandler = () =>
      json(200, { skip: 0, size: 50, sortBy: "DocumentId", sortDirection: "ASC", totalItemCount: 1, items: [documentItem(830009, { type: null, generatedAtStatus: null, createdDate: null })] });
    await start(routes({ [`${DEV}/documents/`]: empty }));
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    const table = within(await documentsCard().findByRole("table", { name: DOCUMENTS }));
    const row = table.getAllByRole("row")[1]!;
    expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["830009", "not known", "not known", "not known", "31"]);
  });

  it("lists the documents on live, because the list is a GET", async () => {
    const urls = await startOnLive("own", routes({ [`${DEV}/documents/`]: documentList(2) }));
    await findCase(CASE_ID);
    await caseOpen();
    expect(documentsCard().getByText("Read only")).toBeTruthy();
    fireEvent.click(documentsCard().getByRole("button", { name: `Show ${DOCUMENTS}` }));
    expect(await documentsCard().findByText("Documents 1 to 2 of 2.")).toBeTruthy();
    expect(urls.filter((url) => url.startsWith(`${LIVE}/documents/`))).toEqual([`${LIVE}/documents/?Cases=${CASE_ID}&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC`]);
  });
});
