// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import type { ApiClient } from "../../client/api";
import { SEARCH_SIZE } from "../../client/schemes";
import type { SessionIdentity } from "../../client/session";
import { REFERRED_NO_READABLE_REASON } from "../../domain/case/referrals";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { CASE_ANSWERS_SOURCE_ID, loadOpenCase } from "./useOpenCase";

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
const ANSWERS_PATH = `${CASE_PATH}/answers`;
const PUBLISHED_PATH = `/questionsets/scheme/${SCHEME_ID}/published`;
// Case values that must never reach browser storage.
const REASON_ONE = "Synthetic reason sum insured";
const REASON_TWO = "Synthetic reason claims";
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
  return { caseRecordId, caseId: CASE_ID, schemeId: SCHEME_ID, status: "Quotation", type: "First Premium", masterAccountId: 7 };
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
    [`${DEV}${ANSWERS_PATH}`]: () => json(200, JSON.parse(answersRaw)),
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

// The Case id tab of the find panel (slice 4 Task 4).
function openCase(text: string) {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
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
    // The record, the history, the answers, the referrals, and the Published question set.
    expect(contextPanel().getAllByText(/^read \d\d:\d\d:\d\d$/)).toHaveLength(5);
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
      log.getByText(`Case ${CASE_ID} is open. Assist read its latest record, 2 records of history, 6 answers, and 2 live referrals.`),
    ).toBeTruthy();
  });

  it("writes nothing new to browser storage", async () => {
    await start();
    await openScheme();
    openCase(String(CASE_ID));
    await caseOpen();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [REASON_ONE, REASON_TWO, String(RECORD_ID), String(CASE_ID), "First Premium", "Quotation", "caseRecordId", ...ANSWER_VALUES]) {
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
    expect(latest.getByText("2026-01-01")).toBeTruthy();
    expect(latest.getByText("expiry")).toBeTruthy();
    expect(latest.getByText("2026-12-31")).toBeTruthy();
    expect(older.getByText(String(OLDER_RECORD_ID))).toBeTruthy();
    expect(older.getByText("2025-01-01")).toBeTruthy();
    expect(older.getByText("2025-12-31")).toBeTruthy();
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

  it("lists the answers as a source with the count only", async () => {
    await openWithAnswers();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    expect(sources.getByText(`Answers, record ${RECORD_ID}`)).toBeTruthy();
    expect(sources.getByText("6 answers")).toBeTruthy();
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

  it("shows the first 20 answers, and the next 20 on request", async () => {
    const many = Array.from({ length: 45 }, (_, index) => ({ questionId: index, questionName: `Synthetic${index}`, value: String(index), questionType: "Text" }));
    await openWithAnswers(routes({ [`${DEV}${ANSWERS_PATH}`]: () => json(200, many) }));
    expect(answerRowNames()).toHaveLength(20);
    fireEvent.click(contextPanel().getByRole("button", { name: "Showing 20 of 45 answers. Show the next 20." }));
    expect(answerRowNames()).toHaveLength(40);
    fireEvent.click(contextPanel().getByRole("button", { name: "Showing 40 of 45 answers. Show the next 20." }));
    expect(answerRowNames()).toHaveLength(45);
    expect(contextPanel().queryByRole("button", { name: /Show the next 20/ })).toBeNull();
  });

  it("reads the Published question set of the case's scheme when the Saved version is open", async () => {
    const api = await openWithAnswers();
    expect(callsTo(api, PUBLISHED_PATH)).toHaveLength(1);
    expect(within(contextPanel().getByRole("list", { name: "Sources" })).getByText("Question set, published")).toBeTruthy();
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
    openCase(String(CASE_ID));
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
    openCase(String(CASE_ID));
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
    for (const value of [...ANSWER_VALUES, "ShopName", "StockItems_Value_Row#0", "SyntheticOrphan"]) expect(text).not.toContain(value);
  });
});
