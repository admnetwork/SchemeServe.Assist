// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listCases } from "../../../test/find";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { leaveWork } from "../../../test/leave-work";
import { SEARCH_SIZE } from "../../client/schemes";
import { READINGS } from "../../domain/rules/readings";
import { NO_INSURER_REASON } from "../../domain/rule-test/run";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { pickProposal } from "../../../test/history";

// The Test on a case tab. Task 12: open a case by its case id, at its latest case record. Task 15: run the test, and show the trace and
// the combined result. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const OTHER_SCHEME_ID = 77;
const OTHER_SCHEME_NAME = "Synthetic marine";
const MUTUAL = 41;
const RE = 42;
const INSURER_NAMES: Record<number, string> = { [MUTUAL]: "Synthetic Mutual", [RE]: "Synthetic Re" };
// The case id that the SchemeServe case screen shows, and the id of its latest case record.
const CASE_ID = 620001;
const RECORD_ID = 790001;
const OLDER_RECORD_ID = 789500;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const LIST_URL = `${DEV}/cases/caserecords/`;
// Answer values that must never reach browser storage.
const ANSWER_VALUE = "Synthetic answer value 5512";
const ROW_VALUE = "Synthetic row value 8821";

function rule(ruleId: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ruleId,
    schemeId: SCHEME_ID,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [],
    ...fields,
  };
}

function rules(): unknown[] {
  return [rule(101), rule(102, { caseRecordStatus: "On Cover" }), rule(103, { caseRecordStatus: "Pending", insurerId: MUTUAL })];
}

function scheme(schemeId = SCHEME_ID, name = SCHEME_NAME) {
  return { schemeId, name, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [MUTUAL, RE] };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

function caseRecord(fields: Record<string, unknown> = {}) {
  return {
    lcid: 2057,
    status: "On Cover",
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [{ riskGroupId: 1721, paymentFlow: 0 }],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: 5,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremiumNet: 100,
    ...fields,
  };
}

// One item of GET /cases/caserecords/?Cases={id} (CasesApi/Models/CaseRecord.cs:69-117).
function listItem(caseRecordId: number, caseId = CASE_ID) {
  return { caseRecordId, caseId, schemeId: SCHEME_ID, status: "On Cover", type: "First Premium", masterAccountId: 7 };
}

// The list of the case records of a case. Core counts the whole list in totalItemCount (CaseRecordsDb.cs:339).
function recordList(items: unknown[] = [listItem(OLDER_RECORD_ID), listItem(RECORD_ID)]) {
  return { skip: 0, size: 100, sortBy: "EndorsementId", sortDirection: "ASC", totalItemCount: items.length, items };
}

function answers() {
  return [
    { questionId: 1, questionName: "ShopType", value: ANSWER_VALUE, questionType: "DropDown" },
    { questionId: 2, questionName: "Stock_Value_Row#0", value: ROW_VALUE, questionType: "Currency" },
  ];
}

function matrix(insurerIds: number[] = [RE]) {
  return {
    caseRecordId: RECORD_ID,
    riskGroups: insurerIds.map((insurerId, index) => ({
      riskGroupId: 1721 + index,
      insurerId,
      riskGroupName: "Main",
      isAddOn: false,
      paymentFlow: 0,
      questions: [{ questionId: 1, rate: 0.5, result: 50, value: 10000, name: "BuildingSI", type: "Currency", displayName: "Buildings" }],
      modifiers: [],
      commissions: [],
    })),
    commissions: [],
  };
}

function caseEndorsements() {
  return page([{ caseRecordId: RECORD_ID, title: "Synthetic", body: "<p>Synthetic</p>", identifier: "SYN1A", endorsementType: 1, endorsementLibId: 3, endorsementId: 11 }]);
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
    [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${OTHER_SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/rules/`]: () => json(200, rules()),
    [`${DEV}/insurers/${MUTUAL}`]: () => json(200, { insurerId: MUTUAL, name: INSURER_NAMES[MUTUAL] }),
    [`${DEV}/insurers/${RE}`]: () => json(200, { insurerId: RE, name: INSURER_NAMES[RE] }),
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
    [LIST_URL]: () => json(200, recordList()),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord()),
    [`${DEV}${CASE_PATH}/answers`]: () => json(200, answers()),
    [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix()),
    [`${DEV}${CASE_PATH}/endorsements`]: () => json(200, caseEndorsements()),
    // Slice 4 Task 2: the open of a case also reads its history and the referrals of its latest record.
    [`${DEV}/cases/${CASE_ID}/history`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 0, items: [] }),
    [`${DEV}${CASE_PATH}/referrals`]: () => json(200, []),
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

async function openTestTab() {
  await openScheme();
  fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
  await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
  fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
}

function enterCase(text: string) {
  // The case box folds after a read (row RT2 of slice 19).
  const another = proposalPanel().queryByRole("button", { name: "Test another case", expanded: false });
  if (another) fireEvent.click(another);
  fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: text } });
  fireEvent.click(proposalPanel().getByRole("button", { name: "Read the case" }));
}

// The find panel's list of the scheme's records (Schemes=<id>) is not a call of the case read.
function caseCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/cases/`) && !new URL(call.url).searchParams.has("Schemes"));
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

describe("open a case on the Test tab", () => {
  it("reads the records of the case id, then the latest record, its answers, its matrix, and its endorsements with GET", async () => {
    const api = await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    const calls = caseCalls(api);
    expect(calls[0].url).toBe(`${LIST_URL}?Cases=${CASE_ID}&Skip=0&Size=100`);
    const paths = calls.slice(1).map((call) => new URL(call.url).pathname);
    // Slice 4 Task 2: the case id box opens the case as the workspace case, so the open also reads the history and the referrals.
    expect(paths).toEqual(
      expect.arrayContaining([
        CASE_PATH,
        `/cases/${CASE_ID}/history`,
        `${CASE_PATH}/referrals`,
        `${CASE_PATH}/answers`,
        `${CASE_PATH}/matrix`,
        `${CASE_PATH}/endorsements`,
      ]),
    );
    expect(paths).toHaveLength(6);
    expect(calls.every((call) => call.init.method === "GET")).toBe(true);
    expect(proposalPanel().getByText(`Case ${CASE_ID}, record ${RECORD_ID} (the latest of 2 records)`)).toBeTruthy();
  });

  it("ignores a record of another case in the list", async () => {
    const other = RECORD_ID + 500;
    const api = await start(routes({ [LIST_URL]: () => json(200, recordList([listItem(RECORD_ID), listItem(other, CASE_ID + 1)])) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    expect(proposalPanel().getByText(`Case ${CASE_ID}, record ${RECORD_ID} (the only record)`)).toBeTruthy();
    expect(caseCalls(api).some((call) => call.url.includes(String(other)))).toBe(false);
  });

  it("reads every page of the records of the case, and takes the latest record from the last page", async () => {
    const LATEST = 900150;
    const first = Array.from({ length: 100 }, (_, index) => listItem(900001 + index));
    const second = Array.from({ length: 50 }, (_, index) => listItem(900101 + index));
    const latestPath = `/cases/caserecords/${LATEST}`;
    const api = await start(
      routes({
        [LIST_URL]: (url) => {
          const skip = Number(new URL(url).searchParams.get("Skip"));
          const items = skip === 0 ? first : skip === 100 ? second : [];
          return json(200, { skip, size: 100, sortBy: "EndorsementId", sortDirection: "ASC", totalItemCount: 150, items });
        },
        [`${DEV}${latestPath}`]: () => json(200, caseRecord({ caseRecordId: LATEST })),
        [`${DEV}${latestPath}/answers`]: () => json(200, answers()),
        [`${DEV}${latestPath}/matrix`]: () => json(200, matrix()),
        [`${DEV}${latestPath}/endorsements`]: () => json(200, caseEndorsements()),
      }),
    );
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    const lists = caseCalls(api).filter((call) => new URL(call.url).pathname === "/cases/caserecords/");
    expect(lists.map((call) => call.url)).toEqual([
      `${LIST_URL}?Cases=${CASE_ID}&Skip=0&Size=100`,
      `${LIST_URL}?Cases=${CASE_ID}&Skip=100&Size=100`,
    ]);
    expect(proposalPanel().getByText(`Case ${CASE_ID}, record ${LATEST} (the latest of 150 records)`)).toBeTruthy();
  });

  it("says that the case has no case record that the site can read, and reads no record", async () => {
    const api = await start(routes({ [LIST_URL]: () => json(200, recordList([])) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(await proposalPanel().findByText(`Case ${CASE_ID} has no case record that your site can read.`)).toBeTruthy();
    expect(caseCalls(api)).toHaveLength(1);
    expect(proposalPanel().queryByRole("group", { name: "Test inputs" })).toBeNull();
  });

  it("says plainly that a record of another site gives 403", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(403, {}) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(
      await proposalPanel().findByText(
        `Assist could not read record ${RECORD_ID} of case ${CASE_ID}. SchemeServe returned status 403: the record may belong to another site.`,
      ),
    ).toBeTruthy();
  });

  it("says plainly that a 403 on the list may come from a record of another site", async () => {
    const api = await start(routes({ [LIST_URL]: () => json(403, {}) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(
      await proposalPanel().findByText(
        `Assist could not read the case records of case ${CASE_ID}. SchemeServe returned status 403: a record of the case may belong to another site.`,
      ),
    ).toBeTruthy();
    expect(caseCalls(api)).toHaveLength(1);
  });

  it("says that Assist could not read the listed records when it can read none of them, and reads no record", async () => {
    const api = await start(routes({ [LIST_URL]: () => json(200, recordList([{ caseId: CASE_ID }, { caseId: CASE_ID, caseRecordId: "x" }])) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(await proposalPanel().findByText(`Assist could not read the 2 case records that SchemeServe listed for case ${CASE_ID}.`)).toBeTruthy();
    expect(caseCalls(api)).toHaveLength(1);
  });

  it("lists the list items that Assist could not read as not read, and still opens the latest record it read", async () => {
    await start(routes({ [LIST_URL]: () => json(200, recordList([listItem(RECORD_ID), { caseId: CASE_ID }])) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    expect(
      contextPanel().getByText(
        `Case records of case ${CASE_ID}: Assist could not read 1 of the items that SchemeServe listed. Record ${RECORD_ID} may not be the latest record.`,
      ),
    ).toBeTruthy();
  });

  it("refuses a record that is not a record of the case, and reads nothing more", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ caseId: CASE_ID + 1 })) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(await proposalPanel().findByText(`Record ${RECORD_ID} is not a record of case ${CASE_ID}. Assist stopped the read.`)).toBeTruthy();
    expect(caseCalls(api).map((call) => new URL(call.url).pathname)).toEqual(["/cases/caserecords/", CASE_PATH]);
    expect(proposalPanel().queryByRole("group", { name: "Test inputs" })).toBeNull();
  });

  it("sends no call for a case id that is not a whole number", async () => {
    const api = await start();
    await openTestTab();
    for (const text of ["abc", "1.5", "-4", "0", ""]) {
      enterCase(text);
      expect(proposalPanel().getByText("Enter the case id as a whole number, such as 790312.")).toBeTruthy();
    }
    expect(caseCalls(api)).toHaveLength(0);
  });

  it("shows the case in the subject bar and in Context", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    const chip = within(screen.getByRole("group", { name: "Open case" }));
    expect(chip.getByText("Case")).toBeTruthy();
    expect(chip.getByText(String(CASE_ID))).toBeTruthy();
    expect(chip.getByText(`record ${RECORD_ID}`)).toBeTruthy();
    expect(contextPanel().getByText(`Case ${CASE_ID}, record ${RECORD_ID}`)).toBeTruthy();
    // The API path shows only with Debug on (decision D4 of 2026-11-26).
    expect(contextPanel().queryByText(CASE_PATH)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(contextPanel().getByText(CASE_PATH)).toBeTruthy();
    expect(contextPanel().getByText("2 answers, 1 risk group, 1 endorsement")).toBeTruthy();
    // Before a run, Context shows counts and field names, and no answer value.
    expect(screen.queryByText(ANSWER_VALUE)).toBeNull();
  });

  it("shows the record type from the case, the case status as the status to test, and the one insurer of the matrix", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
    expect(inputs.getByText("First Premium")).toBeTruthy();
    const status = inputs.getByLabelText("Status to test") as HTMLSelectElement;
    expect(status.value).toBe("On Cover");
    expect(Array.from(status.options).map((option) => option.value)).toEqual(["Quotation", "Pending", "On Cover"]);
    fireEvent.change(status, { target: { value: "Quotation" } });
    expect(status.value).toBe("Quotation");
    const insurer = inputs.getByLabelText("Insurer") as HTMLSelectElement;
    expect(insurer.value).toBe(String(RE));
    expect(inputs.getByText("From the matrix of the case.")).toBeTruthy();
    fireEvent.change(insurer, { target: { value: String(MUTUAL) } });
    expect(insurer.value).toBe(String(MUTUAL));
  });

  // Task 6 of slice 4, readings ON_SAVE_QUESTIONS_TESTED and REFERRAL_NOT_TESTED. Nic stated the reasons on 2026-11-27.
  it("offers On Save Questions and not Referral as the status to test, and says why", async () => {
    const withRuleOnly = () =>
      json(200, [...rules(), rule(104, { caseRecordStatus: "Referral" }), rule(105, { caseRecordStatus: "On Save Questions" })]);
    await start(routes({ [`${DEV}/rules/`]: withRuleOnly }));
    await openTestTab();
    enterCase(String(CASE_ID));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    const status = inputs.getByLabelText("Status to test") as HTMLSelectElement;
    expect(status.value).toBe("On Cover");
    expect(Array.from(status.options).map((option) => option.value)).toEqual(["Quotation", "Pending", "On Cover", "On Save Questions"]);
    expect(
      inputs.getByText(
        'Offered: "On Save Questions". The platform runs these rules when a status change is written. At this status, [Record.Status] reads the status of the case record.',
      ),
    ).toBeTruthy();
    expect(
      inputs.getByText('Not offered: "Referral". Referral is a status that the rules apply. A change to it does not run the rules.'),
    ).toBeTruthy();
  });

  it("does not offer Referral with another case, and quotes the stored value", async () => {
    const withRuleOnly = () => json(200, [...rules(), rule(104, { caseRecordStatus: "referral" })]);
    await start(routes({ [`${DEV}/rules/`]: withRuleOnly }));
    await openTestTab();
    enterCase(String(CASE_ID));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    const status = inputs.getByLabelText("Status to test") as HTMLSelectElement;
    expect(Array.from(status.options).map((option) => option.value)).toEqual(["Quotation", "Pending", "On Cover"]);
    expect(
      inputs.getByText('Not offered: "referral". Referral is a status that the rules apply. A change to it does not run the rules.'),
    ).toBeTruthy();
    expect(inputs.queryByText(/^Offered:/)).toBeNull();
  });

  it("gives no note on rule statuses when no rule uses one", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.queryByText(/^Not offered:/)).toBeNull();
    expect(inputs.queryByText(/^Offered:/)).toBeNull();
  });

  it("asks for a choice of the scheme's insurers when the matrix has more than one insurer", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix([MUTUAL, RE])) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    const insurer = inputs.getByLabelText("Insurer") as HTMLSelectElement;
    expect(insurer.value).toBe("");
    expect(Array.from(insurer.options).map((option) => option.text)).toEqual(["Choose an insurer", INSURER_NAMES[MUTUAL], INSURER_NAMES[RE]]);
    expect(inputs.getByText("The matrix of the case names 2 insurers. Choose the insurer to test.")).toBeTruthy();
  });

  it("refuses a case on another scheme, names that scheme, and runs no test", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    const refusal = within(await proposalPanel().findByRole("alert"));
    expect(
      refusal.getByText(`Case ${CASE_ID} is on ${OTHER_SCHEME_NAME}, scheme ${OTHER_SCHEME_ID}. These are the rules of ${SCHEME_NAME}. Assist tests a case only on the rules of its own scheme.`),
    ).toBeTruthy();
    expect(refusal.getAllByRole("button")).toHaveLength(1);
    expect(refusal.getByRole("button", { name: `Open ${OTHER_SCHEME_NAME} and read its rules` })).toBeTruthy();
    // No test runs: no test inputs, and no read of the answers, the matrix, or the endorsements.
    expect(proposalPanel().queryByRole("group", { name: "Test inputs" })).toBeNull();
    expect(caseCalls(api).map((call) => new URL(call.url).pathname)).toEqual(["/cases/caserecords/", CASE_PATH]);
    expect(screen.queryByRole("group", { name: "Open case" })).toBeNull();
  });

  it("opens the other scheme and reads its rules with the one control", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    const refusal = within(await proposalPanel().findByRole("alert"));
    fireEvent.click(refusal.getByRole("button", { name: `Open ${OTHER_SCHEME_NAME} and read its rules` }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${OTHER_SCHEME_NAME}: no proposal open` });
    const subject = within(screen.getByRole("group", { name: "Open scheme" }));
    expect(subject.getByText(OTHER_SCHEME_NAME)).toBeTruthy();
    await waitFor(() => expect(api.calls.some((call) => call.url.startsWith(`${DEV}/rules/?Schemes=${OTHER_SCHEME_ID}`))).toBe(true));
  });

  // Slice 19 Task 24.
  it("asks before the one control drops a submission", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ schemeId: OTHER_SCHEME_ID })) }));
    await openTestTab();
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByRole("textbox"), { target: { value: "Synthetic words" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this text" }));
    await proposalPanel().findByRole("button", { name: "Remove the submission" });
    pickProposal(1);
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    fireEvent.click(await proposalPanel().findByRole("tab", { name: "Test on a case" }));
    enterCase(String(CASE_ID));
    const open = await proposalPanel().findByRole("button", { name: `Open ${OTHER_SCHEME_NAME} and read its rules` });
    fireEvent.click(open);
    expect(screen.getByRole("alertdialog", { name: "You have a submission. Leave it?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(within(screen.getByRole("group", { name: "Open scheme" })).getByText(SCHEME_NAME)).toBeTruthy();
    fireEvent.click(open);
    leaveWork();
    expect(await proposalPanel().findByRole("heading", { name: `Rules of ${OTHER_SCHEME_NAME}: no proposal open` })).toBeTruthy();
  });

  it("keeps the case, its answers, and its matrix out of browser storage", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [ANSWER_VALUE, ROW_VALUE, String(RECORD_ID), String(CASE_ID), "First Premium", "On Cover", "BuildingSI", "SYN1A", "caseRecordId"]) {
      expect(stored).not.toContain(value);
    }
  });

  it("lists case endorsements that Assist could not read as not read", async () => {
    const items = [caseEndorsements().items[0], { identifier: "NOID" }];
    await start(routes({ [`${DEV}${CASE_PATH}/endorsements`]: () => json(200, { ...page(items), totalItemCount: items.length }) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    expect(
      contextPanel().getByText(
        `Endorsements of case ${CASE_ID}: Assist could not read 1 of the 2 endorsements that SchemeServe sent. A check for an endorsement on the case is not evaluated.`,
      ),
    ).toBeTruthy();
  });

  it("shows why a case was not read", async () => {
    await start(routes({ [`${DEV}${CASE_PATH}`]: () => json(404, {}) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    expect(await proposalPanel().findByText(`Assist could not read record ${RECORD_ID} of case ${CASE_ID}. SchemeServe returned status 404.`)).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: "Test inputs" })).toBeNull();
  });
});

// Slice 4 Task 2. The rule test reads the one open case of the workspace.
describe("the rule test on the open case", () => {
  function openCaseFromFind(text: string) {
    listCases();
    // The find panel takes the proposal column. Look only in its Case id tab.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Case id" }));
    const find = within(proposalPanel().getByRole("region", { name: "Find by case id" }));
    fireEvent.change(find.getByLabelText("Case id"), { target: { value: text } });
    fireEvent.click(find.getByRole("button", { name: "Open case" }));
  }

  function pathCalls(api: ReturnType<typeof routes>, path: string) {
    return caseCalls(api).filter((call) => new URL(call.url).pathname === path);
  }

  it("tests a case that Open or find opened, and reads its record only once", async () => {
    const api = await start();
    await openScheme();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    pickProposal(1);
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
    expect(pathCalls(api, CASE_PATH)).toHaveLength(1);
    expect(pathCalls(api, "/cases/caserecords/")).toHaveLength(1);
    expect(pathCalls(api, `${CASE_PATH}/answers`)).toHaveLength(1);
  });

  // Artboard C03: the case view's control opens the rules view on its Test tab with the open case.
  it("opens the Test tab with the open case from Test the rules on this case, and reads its record only once", async () => {
    const api = await start();
    await openScheme();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Test the rules on this case" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    await waitFor(() => expect(proposalPanel().getByRole("tab", { name: "Test on a case" }).getAttribute("aria-selected")).toBe("true"));
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
    expect(pathCalls(api, CASE_PATH)).toHaveLength(1);
    expect(pathCalls(api, `${CASE_PATH}/answers`)).toHaveLength(1);
    expect(api.calls.filter((call) => call.url.startsWith(DEV) && new URL(call.url).pathname === "/rules/")).toHaveLength(1);
  });

  it("does not leave the Test tab chosen for a later rules view when Test the rules on this case could not read the rules", async () => {
    let reads = 0;
    const api = await start(routes({ [`${DEV}/rules/`]: () => (++reads === 1 ? json(500, {}) : json(200, rules())) }));
    await openScheme();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Test the rules on this case" }));
    await waitFor(() => expect(api.calls.filter((call) => call.url.startsWith(DEV) && new URL(call.url).pathname === "/rules/")).toHaveLength(1));
    await waitFor(() => expect(proposalPanel().queryByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` })).toBeNull());
    pickProposal(1);
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(proposalPanel().getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
  });

  // A case on the other scheme, for the refusal of the case id box.
  const OTHER_CASE_ID = 620009;
  const OTHER_RECORD_ID = 790009;

  function twoCaseRoutes() {
    return routes({
      [LIST_URL]: (url) =>
        new URL(url).searchParams.get("Cases") === String(OTHER_CASE_ID)
          ? json(200, recordList([listItem(OTHER_RECORD_ID, OTHER_CASE_ID)]))
          : json(200, recordList()),
      [`${DEV}/cases/caserecords/${OTHER_RECORD_ID}`]: () =>
        json(200, caseRecord({ caseId: OTHER_CASE_ID, caseRecordId: OTHER_RECORD_ID, schemeId: OTHER_SCHEME_ID })),
    });
  }

  async function backToTestTab() {
    pickProposal(1);
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
  }

  it("keeps the open case when the case id box refuses a case on another scheme", async () => {
    await start(twoCaseRoutes());
    await openScheme();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await backToTestTab();
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    enterCase(String(OTHER_CASE_ID));
    await proposalPanel().findByRole("button", { name: `Open ${OTHER_SCHEME_NAME} and read its rules` });
    const chip = within(screen.getByRole("group", { name: "Open case" }));
    expect(chip.getByText(String(CASE_ID))).toBeTruthy();
    expect(chip.getByText(`record ${RECORD_ID}`)).toBeTruthy();
  });

  it("replaces an invalid id on the Test tab with a case that Open or find opens later", async () => {
    await start();
    await openTestTab();
    enterCase("abc");
    expect(proposalPanel().getByText("Enter the case id as a whole number, such as 790312.")).toBeTruthy();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await backToTestTab();
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
  });

  it("replaces a refusal on the Test tab with a case that Open or find opens later", async () => {
    await start(twoCaseRoutes());
    await openTestTab();
    enterCase(String(OTHER_CASE_ID));
    await proposalPanel().findByRole("button", { name: `Open ${OTHER_SCHEME_NAME} and read its rules` });
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await backToTestTab();
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
  });

  it("replaces a failed read on the Test tab with a case that Open or find opens later", async () => {
    await start(
      routes({
        [LIST_URL]: (url) =>
          new URL(url).searchParams.get("Cases") === String(OTHER_CASE_ID) ? json(403, {}) : json(200, recordList()),
      }),
    );
    await openTestTab();
    enterCase(String(OTHER_CASE_ID));
    await proposalPanel().findByText(new RegExp(`^Assist could not read the case records of case ${OTHER_CASE_ID}`));
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await backToTestTab();
    const inputs = within(await proposalPanel().findByRole("group", { name: "Test inputs" }));
    expect(inputs.getByText(String(CASE_ID))).toBeTruthy();
  });

  it("reads the answers once when they give 403 through the case id box", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}/answers`]: () => json(403, {}) }));
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByText(new RegExp(`^Assist could not read the answers of record ${RECORD_ID}`));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(pathCalls(api, `${CASE_PATH}/answers`)).toHaveLength(1);
  });

  it("reads the answers once when they give 403 for a case that Open or find opened", async () => {
    const api = await start(routes({ [`${DEV}${CASE_PATH}/answers`]: () => json(403, {}) }));
    await openScheme();
    openCaseFromFind(String(CASE_ID));
    await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    pickProposal(1);
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
    await proposalPanel().findByText(new RegExp(`^Assist could not read the answers of record ${RECORD_ID}`));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(pathCalls(api, `${CASE_PATH}/answers`)).toHaveLength(1);
  });

  it("keeps the case open after the person leaves the rules view", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const chip = within(screen.getByRole("group", { name: "Open case" }));
    expect(chip.getByText(String(CASE_ID))).toBeTruthy();
    expect(chip.getByText(`record ${RECORD_ID}`)).toBeTruthy();
  });
});

// Task 15. The rules of the run, at the status Quotation. Rule 201 sets ShopType, and rule 202 reads the set value.
// Rule 204 has a condition type that Assist does not evaluate, and it may set ShopType again.
const SET_VALUE = "Synthetic bakery";
const REFER_REASON = "Synthetic referral";
const DECLINE_REASON = "Synthetic decline";
const LABEL = "Assist's reading of the rules, not a platform run.";
let rawId = 1000;

function rawCondition(type: string, parameters: Record<string, string>, testValue = "", operator = "Equal_To") {
  return {
    conditionId: rawId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator,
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

const alwaysRun = () => rawCondition("Always Run", {});

function runRules(): unknown[] {
  return [
    rule(201, { priority: 1, conditions: [alwaysRun()], actions: [rawAction("Set Answer", { QuestionName: "ShopType", AnswerValue: SET_VALUE })] }),
    rule(202, {
      priority: 2,
      conditions: [rawCondition("Get Answer", { QuestionName: "ShopType" }, SET_VALUE)],
      actions: [rawAction("Refer", { Reason: REFER_REASON, AuthLevel: "1" })],
    }),
    rule(203, {
      priority: 3,
      conditions: [rawCondition("Get Answer", { QuestionName: "ShopType" }, "Synthetic florist")],
      actions: [rawAction("Decline", { Reason: DECLINE_REASON })],
    }),
    rule(204, {
      priority: 4,
      conditions: [rawCondition("Sales Type", {})],
      actions: [rawAction("Set Answer", { QuestionName: "ShopType", AnswerValue: "Synthetic other" })],
    }),
    rule(205, { priority: 5, conditions: [alwaysRun()], actions: [rawAction("Include Endorsement", { EndorsementValue: "SYN2B" })] }),
    rule(206, { priority: 6, conditions: [alwaysRun()], actions: [rawAction("Send Email", { EmailTemplate: "Synthetic template" })] }),
    rule(102, { caseRecordStatus: "On Cover" }),
  ];
}

function runRoutes(extra: Record<string, FetchHandler> = {}) {
  return routes({
    [`${DEV}/rules/`]: () => json(200, runRules()),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord({ status: "Quotation" })),
    ...extra,
  });
}

async function readCaseForRun(api = runRoutes()) {
  await start(api);
  await openTestTab();
  enterCase(String(CASE_ID));
  await proposalPanel().findByRole("group", { name: "Test inputs" });
  return api;
}

function runTest() {
  fireEvent.click(proposalPanel().getByRole("button", { name: "Run the test" }));
}

function trace() {
  return within(proposalPanel().getByRole("region", { name: "Trace" }));
}

function combined() {
  return within(proposalPanel().getByRole("region", { name: "Combined result" }));
}

function traceRow(ruleId: number) {
  return within(trace().getByRole("listitem", { name: `Rule ${ruleId}` }));
}

function conversation() {
  return within(screen.getByRole("region", { name: "Conversation" }));
}

describe("run the test on the Test tab", () => {
  it("shows the coverage line, and the trace in run order with an outcome in words for each rule", async () => {
    await readCaseForRun();
    runTest();
    expect(proposalPanel().getByText("Coverage: 6 rules apply to the test. 5 evaluated, 1 not evaluated.")).toBeTruthy();
    const rows = trace().getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual(["Rule 201", "Rule 202", "Rule 203", "Rule 204", "Rule 205", "Rule 206"]);
    // The outcome is text, so colour is never the only signal.
    expect(traceRow(201).getByText("Fired")).toBeTruthy();
    expect(traceRow(202).getByText("Fired")).toBeTruthy();
    expect(traceRow(203).getByText("Did not fire")).toBeTruthy();
    expect(traceRow(204).getByText("Not evaluated")).toBeTruthy();
    expect(traceRow(204).getByText("Assist does not evaluate the condition type Sales Type.")).toBeTruthy();
    // Rule 202 reads the answer that rule 201 set.
    expect(traceRow(202).getByText(/rule 201 set in this run/)).toBeTruthy();
  });

  // StockItems of the Published set has the key column Description.
  it("shows why a rule with two conditions on one table fired or did not fire", async () => {
    const stock = (child: string, value: string) => rawCondition("Get Table Column (by name)", { QuestionName: "StockItems", ColumnName: child }, value);
    const cells = [["Description", "Shelf", "Till"], ["Value", "10", "20"]].flatMap(([child, ...values]) =>
      values.map((value, row) => ({ questionId: 3, questionName: `StockItems_${child}_Row#${row}`, value, questionType: "Text" })),
    );
    await readCaseForRun(
      runRoutes({
        [`${DEV}/rules/`]: () =>
          json(200, [
            rule(301, { priority: 1, conditions: [stock("Description", "Till"), stock("Value", "20")] }),
            rule(302, { priority: 2, conditions: [stock("Description", "Shelf"), stock("Value", "20")] }),
          ]),
        [`${DEV}${CASE_PATH}/answers`]: () => json(200, [...cells, { questionId: 4, questionName: "StockItems_RowCount", value: "2", questionType: "Number" }]),
      }),
    );
    runTest();
    expect(traceRow(301).getByText("Fired")).toBeTruthy();
    expect(traceRow(301).getByText("Row 1 of StockItems matches all the conditions on StockItems.")).toBeTruthy();
    expect(traceRow(302).getByText("Did not fire")).toBeTruthy();
    expect(traceRow(302).getByText(/no row of StockItems matches all/)).toBeTruthy();
  });

  it("shows the label on the trace and on the combined result", async () => {
    await readCaseForRun();
    runTest();
    expect(trace().getByText(LABEL)).toBeTruthy();
    expect(combined().getByText(LABEL)).toBeTruthy();
  });

  it("filters the trace by outcome", async () => {
    await readCaseForRun();
    runTest();
    expect(trace().getByRole("button", { name: "All, 6 rules" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(trace().getByRole("button", { name: "Did not fire, 1" }));
    expect(trace().getAllByRole("listitem").map((row) => row.getAttribute("aria-label"))).toEqual(["Rule 203"]);
    fireEvent.click(trace().getByRole("button", { name: "Not evaluated, 1" }));
    expect(trace().getAllByRole("listitem").map((row) => row.getAttribute("aria-label"))).toEqual(["Rule 204"]);
    fireEvent.click(trace().getByRole("button", { name: "Fired, 4" }));
    expect(trace().getAllByRole("listitem")).toHaveLength(4);
  });

  it("names the rule of each line of the combined result, with replacement and email send status", async () => {
    await readCaseForRun();
    runTest();
    const referrals = within(combined().getByRole("region", { name: "Referrals" }));
    expect(referrals.getByText(`Refers the case to an underwriter, at authority level 1: “${REFER_REASON}”`)).toBeTruthy();
    expect(referrals.getByRole("button", { name: "Open rule 202" })).toBeTruthy();
    expect(within(combined().getByRole("region", { name: "Declines" })).getByText("none")).toBeTruthy();
    const answersSet = within(combined().getByRole("region", { name: "Answers set" }));
    expect(answersSet.getByText(`Sets “Shop type” to ${SET_VALUE}`)).toBeTruthy();
    expect(answersSet.getByText("May be replaced by rule 204 (not evaluated).")).toBeTruthy();
    const added = within(combined().getByRole("region", { name: "Endorsements added" }));
    expect(added.getByText("Adds endorsement SYN2B")).toBeTruthy();
    expect(added.getByRole("button", { name: "Open rule 205" })).toBeTruthy();
    const emails = within(combined().getByRole("region", { name: "Emails" }));
    expect(emails.getByText("May not send")).toBeTruthy();
    expect(emails.getByText(/Rule 202 of this test refers the case\./)).toBeTruthy();
  });

  it("shows the email of a document in the Emails group, and counts the document one time", async () => {
    const document = (ruleId: number, values: Record<string, string>) => rule(ruleId, { conditions: [alwaysRun()], actions: [rawAction("Generate Document", { DocumentName: `Synthetic ${ruleId}`, Visible: "True", ...values })] });
    const rules = [document(301, { SendEmail: "True", EmailTemplateSystemName: "SynthMail" }), document(302, { SendEmail: "False" }), document(303, { SendEmail: "true" })];
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, rules) }));
    runTest();
    const group = (name: string) => within(combined().getByRole("region", { name }));
    expect(group("Documents").getByText("Documents, 3")).toBeTruthy();
    // The engine sends no email for "true", so the line is not in the count.
    expect(group("Emails").getByText("Emails, 1")).toBeTruthy();
    expect(group("Emails").getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([
      "Document Synthetic 301 also sends an email with template SynthMailfrom rule301",
      "Document Synthetic 303 sends no email, because SendEmail is “true” and not “True”from rule303",
    ]);
    expect(group("Emails").getByRole("button", { name: "Open rule 301" })).toBeTruthy();
  });

  it("adds one line made by code to the conversation, with counts only", async () => {
    await readCaseForRun();
    runTest();
    const line = conversation().getByText(
      "This is my reading of the rules, not a platform run. 6 rules apply: 4 would fire, 1 would not fire, and 1 is not evaluated.",
    );
    expect(line).toBeTruthy();
    const text = screen.getByRole("log", { name: "Messages" }).textContent ?? "";
    for (const value of [SET_VALUE, ANSWER_VALUE, REFER_REASON, String(RECORD_ID), String(CASE_ID), "SYN2B"]) expect(text).not.toContain(value);
  });

  it("clears the old result when an input changes", async () => {
    await readCaseForRun();
    runTest();
    expect(proposalPanel().getByRole("region", { name: "Trace" })).toBeTruthy();
    fireEvent.change(proposalPanel().getByLabelText("Status to test"), { target: { value: "On Cover" } });
    expect(proposalPanel().queryByRole("region", { name: "Trace" })).toBeNull();
    expect(proposalPanel().queryByRole("region", { name: "Combined result" })).toBeNull();
  });

  it("opens the rule on the Rules tab from a rule id in the trace", async () => {
    await readCaseForRun();
    runTest();
    fireEvent.click(traceRow(203).getByRole("button", { name: "Open rule 203" }));
    expect(proposalPanel().getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(proposalPanel().getByRole("listitem", { name: "Rule 203" }).getAttribute("aria-current")).toBe("true"));
  });

  it("refuses a run with no insurer and points to the insurer control", async () => {
    const rules = [...runRules(), rule(207, { insurerId: MUTUAL, conditions: [alwaysRun()] })];
    await readCaseForRun(
      runRoutes({ [`${DEV}/rules/`]: () => json(200, rules), [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix([MUTUAL, RE])) }),
    );
    runTest();
    const refusal = within(proposalPanel().getByRole("alert"));
    expect(refusal.getByText(NO_INSURER_REASON)).toBeTruthy();
    fireEvent.click(refusal.getByRole("button", { name: "Choose the insurer" }));
    expect(document.activeElement).toBe(proposalPanel().getByLabelText("Insurer"));
    expect(proposalPanel().queryByRole("region", { name: "Trace" })).toBeNull();
  });

  it("shows that the run stopped at a question, and which rule", async () => {
    const rules = [
      ...runRules().slice(0, 2),
      rule(210, { priority: 3, conditions: [rawCondition("Formula", { FormulaOne: '[Agent.Group] = "A"' }, "true")] }),
    ];
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, rules) }));
    runTest();
    expect(proposalPanel().getByText(/The run stopped at rule 210\./)).toBeTruthy();
    expect(traceRow(210).getByText("Needs an answer")).toBeTruthy();
    expect(proposalPanel().queryByRole("region", { name: "Combined result" })).toBeNull();    // The counts of the conversation line add up to the rules that apply.
    expect(
      conversation().getByText(
        "This is my reading of the rules, not a platform run. 3 rules apply: 2 would fire, 0 would not fire, 0 are not evaluated, and 1 needs an answer.",
      ),
    ).toBeTruthy();
  });

  // Reading ON_SAVE_QUESTIONS_TESTED. The case is at Quotation. Only the rules filed under On Save Questions run.
  it("runs the rules filed under On Save Questions, and [Record.Status] reads the status of the case record", async () => {
    const onSaveRules = () =>
      json(200, [
        ...runRules(),
        rule(301, { caseRecordStatus: "On Save Questions", priority: 1, conditions: [rawCondition("Formula", { FormulaOne: '[Record.Status] = "Quotation"' }, "true")] }),
        rule(302, {
          caseRecordStatus: "On Save Questions",
          priority: 2,
          conditions: [rawCondition("Formula", { FormulaOne: '[Record.Status] = "On Save Questions"' }, "true")],
        }),
      ]);
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: onSaveRules }));
    const inputs = within(proposalPanel().getByRole("group", { name: "Test inputs" }));
    fireEvent.change(inputs.getByLabelText("Status to test"), { target: { value: "On Save Questions" } });
    runTest();
    expect(trace().getAllByRole("listitem").map((row) => row.getAttribute("aria-label"))).toEqual(["Rule 301", "Rule 302"]);
    expect(traceRow(301).getByText("Fired")).toBeTruthy();
    expect(traceRow(302).getByText("Did not fire")).toBeTruthy();
  });

  it("shows the case value that each condition read in the trace, and keeps it out of storage and the conversation", async () => {
    await readCaseForRun();
    runTest();
    const row = trace().getByRole("listitem", { name: "Rule 203" });
    expect(row.textContent).toContain(`The answer to “Shop type” is ${SET_VALUE}, which is not Synthetic florist.`);
    expect(traceRow(202).getByText(SET_VALUE)).toBeTruthy();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    expect(storedValues().join("\n")).not.toContain(SET_VALUE);
    expect(screen.getByRole("log", { name: "Messages" }).textContent).not.toContain(SET_VALUE);
  });

  // Slice 19, rows RT2 and RT3.
  it("folds the case box after the read, names the case in the title, and puts the result title first", async () => {
    await readCaseForRun();
    expect(proposalPanel().queryByLabelText("Case id")).toBeNull();
    expect(proposalPanel().getByRole("heading", { level: 1, name: `Rule test on case ${CASE_ID}: no proposal open` })).toBeTruthy();
    const card = within(proposalPanel().getByRole("group", { name: "Test inputs" }));
    expect(card.getByRole("button", { name: "Run the test" })).toBeTruthy();
    runTest();
    const title = proposalPanel().getByRole("heading", { level: 2, name: `What the rules would do on case ${CASE_ID} at Quotation` });
    expect(title.compareDocumentPosition(proposalPanel().getByRole("group", { name: "Test inputs" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Rules" }));
    expect(proposalPanel().getByRole("heading", { level: 1, name: `Rules of ${SCHEME_NAME}: no proposal open` })).toBeTruthy();
  });

  it("keeps the focus when the case box folds after a read", async () => {
    await readCaseForRun();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Test another case" }));
    expect(document.activeElement).toBe(proposalPanel().getByLabelText("Case id"));
    enterCase(String(CASE_ID));
    await vi.waitFor(() => expect(proposalPanel().queryByLabelText("Case id")).toBeNull());
    expect(document.activeElement).toBe(proposalPanel().getByRole("button", { name: "Test another case" }));
  });

  // Slice 19, rows RT4 and RT5.
  it("gives one line for each reason, and the old and new value of an answer that a rule sets", async () => {
    await readCaseForRun();
    runTest();
    expect(trace().getByRole("listitem", { name: "Rule 203" }).textContent).not.toContain(": false");
    const setter = trace().getByRole("listitem", { name: "Rule 201" }).textContent;
    expect(setter).toContain(`Changes “Shop type” from ${ANSWER_VALUE} to ${SET_VALUE}. Rules 202 and 203 below read this value.`);
    expect(setter).not.toContain("because");
  });

  // Slice 19, row RT9.
  it("shows the answers that the rules read in the card of the case, with the value on the case", async () => {
    await readCaseForRun();
    expect(contextPanel().queryByText("Current answers the rules read")).toBeNull();
    runTest();
    expect(contextPanel().getByText("Current answers the rules read").parentElement?.textContent).toBe("Current answers the rules read 1 of 2 answers");
    expect(contextPanel().getByText(ANSWER_VALUE)).toBeTruthy();
    expect(contextPanel().queryByText(ROW_VALUE)).toBeNull();
    expect(storedValues().join("\n")).not.toContain(ANSWER_VALUE);
  });

  it("shows the first 8 rows of the trace, and starts again at 8 rows after a filter change or a new run", async () => {
    const many = Array.from({ length: 10 }, (_, index) => rule(301 + index, { priority: index + 1, conditions: [alwaysRun()] }));
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, many) }));
    runTest();
    expect(trace().getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(trace().getByRole("button", { name: "2 more rules: 2 fired, 0 did not fire, 0 not evaluated" }));
    expect(trace().getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(trace().getByRole("button", { name: "Fired, 10" }));
    expect(trace().getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(trace().getByRole("button", { name: "All, 10 rules" }));
    expect(trace().getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(trace().getByRole("button", { name: /^2 more rules/ }));
    expect(trace().getAllByRole("listitem")).toHaveLength(10);
    // The control is gone, so the focus goes to the first rule that it showed.
    expect(document.activeElement).toBe(trace().getByRole("button", { name: "Open rule 309" }));
    runTest();
    expect(trace().getAllByRole("listitem")).toHaveLength(8);
  });

  it("hides the coverage bar from assistive technology, because the coverage line says the same", async () => {
    await readCaseForRun();
    runTest();
    expect(proposalPanel().queryByRole("img", { name: /Coverage/ })).toBeNull();
    expect(proposalPanel().getByText("Coverage: 6 rules apply to the test. 5 evaluated, 1 not evaluated.")).toBeTruthy();
  });

  it("keeps the result out of browser storage", async () => {
    await readCaseForRun();
    runTest();
    await proposalPanel().findByRole("region", { name: "Trace" });
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [SET_VALUE, ANSWER_VALUE, REFER_REASON, "SYN2B", String(RECORD_ID), String(CASE_ID)]) expect(stored).not.toContain(value);
  });
});

// Task 16. A question from the run, the answer, and the include controls of artboards R05 and R07.
const AGENT_VALUE = "Synthetic agent group 7";

function questionRules(): unknown[] {
  return [
    ...runRules().slice(0, 2),
    rule(210, {
      priority: 3,
      conditions: [rawCondition("Formula", { FormulaOne: `[Agent.Group] = "${AGENT_VALUE}"` }, "true")],
      actions: [rawAction("Decline", { Reason: DECLINE_REASON })],
    }),
    rule(211, { priority: 4, conditions: [alwaysRun()] }),
  ];
}

function questionCard(n: number) {
  return within(proposalPanel().getByRole("group", { name: `Assist asks, question ${n}` }));
}

function answerQuestion(n: number, value: string) {
  fireEvent.change(questionCard(n).getByLabelText("Value of Agent.Group"), { target: { value } });
  fireEvent.click(questionCard(n).getByRole("button", { name: "Use this answer" }));
}

function includeGroup() {
  return within(proposalPanel().getByRole("group", { name: "Also include" }));
}

function chooseRule(text: string) {
  fireEvent.click(includeGroup().getByRole("switch", { name: "One rule you choose" }));
  fireEvent.change(includeGroup().getByLabelText("Rule id to include"), { target: { value: text } });
  fireEvent.click(includeGroup().getByRole("button", { name: "Include the rule" }));
}

// Rule 250 is switched off and runs between rule 301 and rule 302 by its priority. Rule 251 is also switched off.
function offRules(): unknown[] {
  return [
    rule(301, { priority: 10, conditions: [alwaysRun()] }),
    rule(250, { priority: 15, enabled: false, conditions: [alwaysRun()], actions: [rawAction("Decline", { Reason: DECLINE_REASON })] }),
    rule(302, { priority: 20, conditions: [alwaysRun()] }),
    rule(251, { priority: 30, enabled: false, conditions: [alwaysRun()] }),
  ];
}

function traceIds(): (string | null)[] {
  return trace()
    .getAllByRole("listitem")
    .map((row) => row.getAttribute("aria-label"));
}

describe("a question from the run", () => {
  it("asks with the question card when an Agent condition stops the run, and completes the run with the answer", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, questionRules()) }));
    runTest();
    expect(proposalPanel().getByText("1 open. One answer applies to the whole test.")).toBeTruthy();
    expect(questionCard(1).getByText(/The run stopped at rule 210\./)).toBeTruthy();
    expect(proposalPanel().queryByText(/Assist does not ask for this answer yet/)).toBeNull();
    expect(proposalPanel().queryByRole("region", { name: "Combined result" })).toBeNull();

    answerQuestion(1, AGENT_VALUE);
    // The answer runs the test again at once. The run completes.
    expect(proposalPanel().queryByRole("group", { name: "Assist asks, question 1" })).toBeNull();
    expect(proposalPanel().getByText("Coverage: 4 rules apply to the test. 4 evaluated, 0 not evaluated.")).toBeTruthy();
    expect(traceRow(210).getByText("Fired")).toBeTruthy();
    expect(traceRow(211).getByText("Fired")).toBeTruthy();
    expect(within(combined().getByRole("region", { name: "Declines" })).getByText(`Declines the case: “${DECLINE_REASON}”`)).toBeTruthy();
    const answered = within(proposalPanel().getByRole("group", { name: "Your answers" }));
    expect(answered.getByText("Your answer to question 1, used for the whole test:")).toBeTruthy();
    expect(answered.getByText(AGENT_VALUE)).toBeTruthy();
  });

  it("keeps the answer out of the conversation line and out of browser storage", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, questionRules()) }));
    runTest();
    answerQuestion(1, AGENT_VALUE);
    expect(
      conversation().getByText("This is my reading of the rules, not a platform run. 4 rules apply: 4 would fire, 0 would not fire, and 0 are not evaluated."),
    ).toBeTruthy();
    expect(screen.getByRole("log", { name: "Messages" }).textContent).not.toContain(AGENT_VALUE);
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    expect(storedValues().join("\n")).not.toContain(AGENT_VALUE);
  });

  it("runs the test again from the case with Change answer, with no working state of the earlier run", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, questionRules()) }));
    runTest();
    answerQuestion(1, AGENT_VALUE);
    expect(traceRow(210).getByText("Fired")).toBeTruthy();

    fireEvent.click(proposalPanel().getByRole("button", { name: "Change answer to question 1" }));
    // The old result is gone. The run stops at the question again.
    expect(traceRow(210).getByText("Needs an answer")).toBeTruthy();
    expect(proposalPanel().queryByRole("region", { name: "Combined result" })).toBeNull();

    answerQuestion(1, "Synthetic other group");
    expect(traceRow(210).getByText("Did not fire")).toBeTruthy();
    expect(within(combined().getByRole("region", { name: "Declines" })).getByText("none")).toBeTruthy();
    // Rule 202 reads the answer that rule 201 set in this run only, not in the earlier runs.
    expect(traceRow(202).getByText("rule 201", { exact: false }).textContent).toContain("which rule 201 set in this run");
    expect(traceRow(202).queryByText(/rule 201, rule 201/)).toBeNull();
    expect(proposalPanel().queryByText(AGENT_VALUE)).toBeNull();
  });

  it("moves focus to the answers after an answer, and to the reopened input, with the old value, after Change answer", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, questionRules()) }));
    runTest();
    answerQuestion(1, AGENT_VALUE);
    await waitFor(() => expect(document.activeElement).toBe(proposalPanel().getByRole("group", { name: "Your answers" })));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change answer to question 1" }));
    const input = questionCard(1).getByLabelText("Value of Agent.Group") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.value).toBe(AGENT_VALUE);
  });

  it("keeps the number of each question in the order it was first asked", async () => {
    const rules = [
      ...questionRules(),
      rule(212, { priority: 5, conditions: [rawCondition("Formula", { FormulaOne: '[Agent.Team] = "Synthetic team"' }, "true")] }),
    ];
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, rules) }));
    runTest();
    expect(proposalPanel().getByRole("heading", { name: /Questions from the run/ })).toBeTruthy();
    answerQuestion(1, AGENT_VALUE);
    fireEvent.change(questionCard(2).getByLabelText("Value of Agent.Team"), { target: { value: "Synthetic team" } });
    fireEvent.click(questionCard(2).getByRole("button", { name: "Use this answer" }));
    expect(traceRow(212).getByText("Fired")).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change answer to question 1" }));
    expect(questionCard(1).getByLabelText("Value of Agent.Group")).toBeTruthy();
    const answered = within(proposalPanel().getByRole("group", { name: "Your answers" }));
    expect(answered.getByText("Your answer to question 2, used for the whole test:")).toBeTruthy();
    expect(answered.queryByText("Your answer to question 1, used for the whole test:")).toBeNull();
  });

  it("does not use an empty answer", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, questionRules()) }));
    runTest();
    fireEvent.change(questionCard(1).getByLabelText("Value of Agent.Group"), { target: { value: "  " } });
    expect((questionCard(1).getByRole("button", { name: "Use this answer" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("include switched-off rules in the test", () => {
  it("runs one switched-off rule that the person chooses at its own run position, marked Included by you", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, offRules()) }));
    runTest();
    expect(traceIds()).toEqual(["Rule 301", "Rule 302"]);

    chooseRule("250");
    // A change of an include choice clears the old result.
    expect(proposalPanel().queryByRole("region", { name: "Trace" })).toBeNull();
    expect(includeGroup().getByText("250")).toBeTruthy();
    expect(includeGroup().getByRole("button", { name: "Change rule" })).toBeTruthy();

    runTest();
    expect(traceIds()).toEqual(["Rule 301", "Rule 250", "Rule 302"]);
    expect(traceRow(250).getByText("Included by you")).toBeTruthy();
    expect(traceRow(250).getByText("Included by you. This rule is switched off on the scheme.")).toBeTruthy();
    expect(traceRow(250).getByText("Runs at position 2 by its priority 15, between rule 301 and rule 302.")).toBeTruthy();
    expect(traceRow(301).queryByText("Included by you")).toBeNull();
    expect(proposalPanel().getByText("2 rules that are on, plus 1 switched-off rule that you included.")).toBeTruthy();
    fireEvent.click(trace().getByRole("button", { name: "Included by you, 1" }));
    expect(traceIds()).toEqual(["Rule 250"]);
  });

  it("runs every switched-off rule at the status with the switch", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, offRules()) }));
    fireEvent.click(includeGroup().getByRole("switch", { name: "Switched-off rules at this status" }));
    expect(includeGroup().getByRole("switch", { name: "Switched-off rules at this status" }).getAttribute("aria-checked")).toBe("true");
    // A click on the visible text also toggles the switch.
    fireEvent.click(includeGroup().getByText("Switched-off rules at this status"));
    expect(includeGroup().getByRole("switch", { name: "Switched-off rules at this status" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(includeGroup().getByText("Switched-off rules at this status"));
    runTest();
    expect(traceIds()).toEqual(["Rule 301", "Rule 250", "Rule 302", "Rule 251"]);
    expect(proposalPanel().getByText("2 rules that are on, plus 2 switched-off rules that you included.")).toBeTruthy();
  });

  it("shows why a chosen rule is not in the test, next to the include control", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, [...offRules(), rule(260, { enabled: false, caseRecordStatus: "Pending" })]) }));
    chooseRule("999");
    runTest();
    expect(includeGroup().getByText("Rule 999 is not in this test. No rule of the scheme has the id 999.")).toBeTruthy();
    fireEvent.click(includeGroup().getByRole("button", { name: "Change rule" }));
    fireEvent.change(includeGroup().getByLabelText("Rule id to include"), { target: { value: "260" } });
    fireEvent.click(includeGroup().getByRole("button", { name: "Include the rule" }));
    runTest();
    expect(includeGroup().getByText(/^Rule 260 is not in this test\. The rule is at the status Pending/)).toBeTruthy();
  });

  it("says that a chosen rule that is switched on runs without an include", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, offRules()) }));
    chooseRule("301");
    expect(includeGroup().getByText("Rule 301 is switched on. It is in the test without an include.")).toBeTruthy();
  });

  it("refuses a rule id that is not a whole number", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, offRules()) }));
    chooseRule("abc");
    expect(includeGroup().getByText("Enter the rule id as a whole number.")).toBeTruthy();
    expect(includeGroup().queryByRole("button", { name: "Change rule" })).toBeNull();
  });

  it("stops including the chosen rule when the person turns the switch off", async () => {
    await readCaseForRun(runRoutes({ [`${DEV}/rules/`]: () => json(200, offRules()) }));
    chooseRule("250");
    fireEvent.click(includeGroup().getByRole("switch", { name: "One rule you choose" }));
    runTest();
    expect(traceIds()).toEqual(["Rule 301", "Rule 302"]);
  });
});

describe("the Debug view of the rules", () => {
  it("lists READINGS", async () => {
    await start(
      routes({ [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }) }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    await openScheme();
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    const readings = within(proposalPanel().getByRole("table", { name: "Readings" }));
    for (const reading of READINGS) expect(readings.getByText(reading.id)).toBeTruthy();
  });
});
