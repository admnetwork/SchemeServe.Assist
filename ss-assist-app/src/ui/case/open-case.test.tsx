// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";

// Slice 4 Task 2: open a case by its case id as a workspace subject. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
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
// Case values that must never reach browser storage.
const REASON_ONE = "Synthetic reason sum insured";
const REASON_TWO = "Synthetic reason claims";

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
  return { caseRecordId, caseId: CASE_ID, schemeId: SCHEME_ID, status: "Quotation", type: "First Premium", masterAccountId: 7 };
}

function recordList(items: unknown[] = [listItem(OLDER_RECORD_ID), listItem(RECORD_ID)]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items };
}

// One row of GET /cases/{id}/history. Core sends them oldest first.
function historyRow(caseRecordId: number, status: string) {
  return {
    caseRecordId,
    caseId: CASE_ID,
    clientId: 5,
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

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/schemes/${OTHER_SCHEME_ID}`]: () => json(200, scheme(OTHER_SCHEME_ID, OTHER_SCHEME_NAME)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [LIST_URL]: () => json(200, recordList()),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord()),
    [`${DEV}${HISTORY_PATH}`]: () => json(200, history()),
    [`${DEV}${REFERRALS_PATH}`]: () => json(200, referrals()),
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

function openCase(text: string) {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Case id"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Open case" }));
}

async function caseOpen() {
  return proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
}

function caseCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/cases/`));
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
  it("reads the records of the case, the latest record, the history, and the referrals with GET", async () => {
    const api = await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const calls = caseCalls(api);
    expect(calls[0].url).toBe(`${LIST_URL}?Cases=${CASE_ID}&Skip=0&Size=100`);
    expect(new URL(calls[1].url).pathname).toBe(CASE_PATH);
    expect(calls.slice(2).map((call) => call.url).sort()).toEqual(
      [`${DEV}${HISTORY_PATH}?Skip=0&Size=100`, `${DEV}${REFERRALS_PATH}`].sort(),
    );
    expect(calls).toHaveLength(4);
    expect(calls.every((call) => call.init.method === "GET")).toBe(true);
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

  it("lists the record, the history, and the referrals as sources with times and counts", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByText(`Latest record, case ${CASE_ID}`)).toBeTruthy();
    expect(sources.getByText(`History, case ${CASE_ID}`)).toBeTruthy();
    expect(sources.getByText("2 records")).toBeTruthy();
    expect(sources.getByText(`Referrals, record ${RECORD_ID}`)).toBeTruthy();
    expect(sources.getByText("2 live referrals")).toBeTruthy();
    expect(contextPanel().getAllByText(/^read \d\d:\d\d:\d\d$/)).toHaveLength(3);
    // The reasons show in the browser, in memory only.
    expect(contextPanel().getByText(REASON_ONE)).toBeTruthy();
    expect(contextPanel().getByText(REASON_TWO)).toBeTruthy();
    expect(contextPanel().queryByText("Synthetic removed")).toBeNull();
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

  it("opens the scheme of the case when no scheme is open", async () => {
    await start();
    openCase(String(CASE_ID));
    await caseOpen();
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy());
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(CASE_ID))).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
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
    expect(log.getByText(`Case ${CASE_ID} is open. Assist read its latest record, 2 records of history, and 2 live referrals.`)).toBeTruthy();
  });

  it("writes nothing new to browser storage", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [REASON_ONE, REASON_TWO, String(RECORD_ID), String(CASE_ID), "First Premium", "Quotation", "caseRecordId"]) {
      expect(stored).not.toContain(value);
    }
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

  it("says nothing about a case whose open a later case replaced while its scheme opened", async () => {
    // Case A is on the other scheme. Its scheme open waits. Case B, on the first scheme, opens meanwhile.
    const B_CASE_ID = 620002;
    const B_RECORD_ID = 790002;
    const B_PATH = `/cases/caserecords/${B_RECORD_ID}`;
    const held = deferred<Response>();
    const api = await start(
      routes({
        [LIST_URL]: (url) => {
          const caseId = Number(new URL(url).searchParams.get("Cases"));
          const item = caseId === B_CASE_ID ? { ...listItem(B_RECORD_ID), caseId: B_CASE_ID } : listItem(RECORD_ID);
          return json(200, recordList([item]));
        },
        [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })),
        [`${DEV}${B_PATH}`]: () => json(200, caseRecord({ caseId: B_CASE_ID, caseRecordId: B_RECORD_ID })),
        [`${DEV}/cases/${B_CASE_ID}/history`]: () => json(200, history([])),
        [`${DEV}${B_PATH}/referrals`]: () => json(200, []),
        [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => held.promise,
      }),
    );
    await openScheme();
    openCase(String(CASE_ID));
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith(`/questionsets/scheme/${OTHER_SCHEME_ID}/published`))).toBe(true));
    openCase(String(B_CASE_ID));
    const log = within(screen.getByRole("log"));
    await log.findByText(`Case ${B_CASE_ID} is open. Assist read its latest record, 0 records of history, and 0 live referrals.`);
    await act(async () => {
      held.resolve(json(200, JSON.parse(validRaw)));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(log.queryByText(new RegExp(`^Case ${CASE_ID} is open`))).toBeNull();
    expect(within(screen.getByRole("group", { name: "Open case" })).getByText(String(B_CASE_ID))).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: `Case ${B_CASE_ID}: no proposal open` })).toBeTruthy();
  });
});
