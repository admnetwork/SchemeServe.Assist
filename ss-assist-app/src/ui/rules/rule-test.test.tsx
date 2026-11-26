// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";

// The Test on a case tab, Task 12: open a case by its case record id. Synthetic data only. No value comes from inputs/.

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
const CASE_ID = 790001;
const CASE_PATH = `/cases/caserecords/${CASE_ID}`;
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
    caseId: 3,
    caseRecordRiskGroups: [{ riskGroupId: 1721, paymentFlow: 0 }],
    tags: [],
    caseRecordId: CASE_ID,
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

function answers() {
  return [
    { questionId: 1, questionName: "ShopType", value: ANSWER_VALUE, questionType: "DropDown" },
    { questionId: 2, questionName: "Stock_Value_Row#0", value: ROW_VALUE, questionType: "Currency" },
  ];
}

function matrix(insurerIds: number[] = [RE]) {
  return {
    caseRecordId: CASE_ID,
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
  return page([{ caseRecordId: CASE_ID, title: "Synthetic", body: "<p>Synthetic</p>", identifier: "SYN1A", endorsementType: 1, endorsementLibId: 3, endorsementId: 11 }]);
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
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord()),
    [`${DEV}${CASE_PATH}/answers`]: () => json(200, answers()),
    [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix()),
    [`${DEV}${CASE_PATH}/endorsements`]: () => json(200, caseEndorsements()),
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

async function openTestTab() {
  await openScheme();
  fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
  await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
  fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
}

function enterCase(text: string) {
  fireEvent.change(proposalPanel().getByLabelText("Case record id"), { target: { value: text } });
  fireEvent.click(proposalPanel().getByRole("button", { name: "Read the case" }));
}

function caseCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/cases/`));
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
  it("reads the case record, its answers, its matrix, and its endorsements with GET", async () => {
    const api = await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    const paths = caseCalls(api).map((call) => new URL(call.url).pathname);
    expect(paths).toEqual(
      expect.arrayContaining([CASE_PATH, `${CASE_PATH}/answers`, `${CASE_PATH}/matrix`, `${CASE_PATH}/endorsements`]),
    );
    expect(paths).toHaveLength(4);
    expect(caseCalls(api).every((call) => call.init.method === "GET")).toBe(true);
  });

  it("sends no call for a case record id that is not a whole number", async () => {
    const api = await start();
    await openTestTab();
    for (const text of ["abc", "1.5", "-4", "0", ""]) {
      enterCase(text);
      expect(proposalPanel().getByText("Enter the case record id as a whole number, such as 790312.")).toBeTruthy();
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
    expect(contextPanel().getByText(`Case ${CASE_ID}`)).toBeTruthy();
    // The API path shows only with Debug on (decision D4 of 2026-11-26).
    expect(contextPanel().queryByText(CASE_PATH)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(contextPanel().getByText(CASE_PATH)).toBeTruthy();
    expect(contextPanel().getByText("2 answers, 1 risk group, 1 endorsement")).toBeTruthy();
    // Context shows counts and field names, never an answer value.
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
    expect(caseCalls(api).map((call) => new URL(call.url).pathname)).toEqual([CASE_PATH]);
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

  it("keeps the case, its answers, and its matrix out of browser storage", async () => {
    await start();
    await openTestTab();
    enterCase(String(CASE_ID));
    await proposalPanel().findByRole("group", { name: "Test inputs" });
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of [ANSWER_VALUE, ROW_VALUE, String(CASE_ID), "First Premium", "On Cover", "BuildingSI", "SYN1A", "caseRecordId"]) {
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
    expect(await proposalPanel().findByText(`Assist could not read case ${CASE_ID}. SchemeServe returned status 404.`)).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: "Test inputs" })).toBeNull();
  });
});
