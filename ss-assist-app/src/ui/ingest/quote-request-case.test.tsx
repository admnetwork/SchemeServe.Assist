// @vitest-environment jsdom
import { listCases } from "../../../test/find";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { QUOTE_PROPOSAL_TEXT } from "../../domain/quote/quote-proposal";
import { App } from "../App";
import { quoteRequestRefusalText } from "../../jobs/submission/drop-words";

// Quote request plan Task 25: an adjustment or a renewal body. The body has a CaseId and no SchemeId. The purpose that
// the person picks decides the kind, and the CaseId must be the open case. The before values come from the case. Code
// reads the body with no model call. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const CASE_ID = 910001;
const OTHER_CASE_ID = 910077;
const RECORD_ID = 920001;
const NEW_RECORD_ID = 920002;
const CLIENT_ID = 700001;
const CASE_BROKER = "Synthetic Case Broker";
const DEFAULT_BROKER = "Synthetic Default Broker";
const REQUEST_ISSUES_TITLE = QUOTE_PROPOSAL_TEXT.requestIssuesTitle;

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false, renewable: true };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

function questionSet() {
  const set = setOf([
    page("Page1", [
      q("FlatCount", "Number", { required: true, text: "Number of flats" }),
      q("AlarmType", "DropDown", {
        required: true,
        text: "What type of intruder alarm is fitted?",
        defaultValue: "- Select -",
        options: [
          { key: "Bells only", value: "Bells only" },
          { key: "Monitored", value: "Monitored" },
        ],
      }),
      q("BrokerName", "Text", { text: "Broker name", defaultValue: DEFAULT_BROKER }),
      q("MP", "MultiPage", { text: "Buildings", columns: [col("BuildingSI", "Number", { text: "Buildings sum insured" })] }),
    ]),
  ]);
  return { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

function initialiseReply() {
  return {
    requestId: REQUEST_ID,
    schemeId: SCHEME_ID,
    questionSetId: QUESTION_SET_ID,
    answers: [
      { questionName: "FlatCount", value: "" },
      { questionName: "AlarmType", value: "- Select -" },
      { questionName: "BrokerName", value: DEFAULT_BROKER },
      { questionName: "MP_BuildingSI_Row0", value: "" },
    ],
    quoteType: "Adjustment",
    quoteStage: "Quote",
  };
}

// The answers of the latest record of the case.
function caseAnswers() {
  return [
    { questionName: "FlatCount", value: "12" },
    { questionName: "AlarmType", value: "Bells only" },
    { questionName: "BrokerName", value: CASE_BROKER },
    { questionName: "MP_BuildingSI_Row#0", value: "2400000" },
    { questionName: "MP_RowCount", value: "1" },
  ];
}

function latestRecord(status: string) {
  return {
    lcid: 2057,
    status,
    type: "First Premium",
    inceptionDate: "2026-10-01T00:00:00",
    expiryDate: "2027-09-30T23:59:59",
    questionSetId: QUESTION_SET_ID,
    caseId: CASE_ID,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremium: 1200,
  };
}

function recordList(status: string) {
  const items = [{ caseRecordId: RECORD_ID, caseId: CASE_ID, schemeId: SCHEME_ID, status, type: "First Premium", masterAccountId: 7 }];
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items };
}

function history(status: string) {
  const items = [
    {
      caseRecordId: RECORD_ID,
      caseId: CASE_ID,
      clientId: CLIENT_ID,
      schemeId: SCHEME_ID,
      referred: false,
      status,
      type: "First Premium",
      inceptionDate: "2026-10-01T00:00:00",
      expiryDate: "2027-09-30T23:59:59",
      createdDate: "2026-09-20T00:00:00",
      totalPremium: 1200,
      caseRecordRiskGroups: null,
      tags: null,
    },
  ];
  return { skip: 0, size: 100, sortBy: "CaseRecordId", sortDirection: "DESC", totalItemCount: items.length, items };
}

function newRecord(recordType: string) {
  return {
    siteId: 1,
    agentId: 6,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: NEW_RECORD_ID,
    recordType,
    recordStatus: "Quotation",
    inceptionDate: "2026-12-01T00:00:00",
    expiryDate: "2027-09-30T23:59:59",
    totalPremium: 40,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 5,
    currency: "GBP",
    referred: false,
  };
}

type Answer = { questionName: string; value: string };
type Body = { answers: Answer[] };

function checkReply(body: Body) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const questions: Record<string, unknown> = {};
  for (const name of ["FlatCount", "AlarmType"]) {
    const isValid = (values.get(name) ?? "") !== "";
    questions[name] = isValid ? { isVisible: true, isValid } : { isVisible: true, isValid, validationError: "This question is required" };
  }
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: {}, questions };
}

function routes(status = "On Cover") {
  let sent: Answer[] = [];
  const write = (recordType: string): FetchHandler => (_url, init) => {
    sent = (JSON.parse(String(init.body)) as Body).answers;
    return json(200, { caseRecord: newRecord(recordType) });
  };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: () => json(400, { error: "bad_request", message: "x" }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, questionSet()),
    [`${DEV}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${DEV}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${DEV}/cases/caserecords/`]: () => json(200, recordList(status)),
    [`${DEV}/cases/caserecords/${RECORD_ID}`]: () => json(200, latestRecord(status)),
    [`${DEV}/cases/${CASE_ID}/history`]: () => json(200, history(status)),
    [`${DEV}/cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, caseAnswers()),
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "SYN-1", name: "Synthetic Lettings Ltd", badClient: false }),
    [`${DEV}/quote/adjustment`]: write("Adjustment"),
    [`${DEV}/quote/renewal`]: write("Renewal"),
    [`${DEV}/cases/caserecords/${NEW_RECORD_ID}/answers`]: () => {
      const stored = new Map(caseAnswers().map((answer) => [answer.questionName, answer.value]));
      for (const answer of sent) stored.set(answer.questionName, answer.value);
      return json(200, [...stored].map(([questionName, value]) => ({ questionName, value })));
    },
    [`${DEV}/cases/caserecords/${NEW_RECORD_ID}/referrals`]: () => json(200, []),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

// The open scheme, the open On Cover case, and the drop.
async function openDrop(api: Api) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  listCases();
  fireEvent.click(screen.getByRole("button", { name: "Case id" }));
  fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
  fireEvent.click(screen.getByRole("button", { name: "Open case" }));
  await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
}

function purpose(name: string) {
  return proposalPanel().getByRole("button", { name }) as HTMLButtonElement;
}

function caseBody(overrides: Record<string, unknown> = {}) {
  return {
    CaseId: CASE_ID,
    Answers: [
      { questionName: "FlatCount", value: "14" },
      { questionName: "AlarmType", value: "Bells only" },
    ],
    ...overrides,
  };
}

function dropBody(value: unknown) {
  const file = new File([JSON.stringify(value)], "quote-request.json", { type: "application/json" });
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ });
}

function writeCalls(api: Api, path: string) {
  return api.calls.filter((call) => call.url === `${DEV}${path}`);
}

function issueRow(name: RegExp) {
  return within(proposalPanel().getByRole("group", { name }));
}

async function refusal() {
  return (await proposalPanel().findByRole("alert")).textContent;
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

describe("an adjustment body", () => {
  it("writes POST /quote/adjustment with the case id, the changed answers, and the dates of the body, with before from the case", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    dropBody(caseBody({ InceptionDate: "2026-12-01T00:00:00", ExpiryDate: "2027-09-30" }));
    await (await checkStatus()).findByText("Valid");
    // The defaults are for an adjustment, and the case answers are under the body.
    const reads = api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`));
    expect(reads).toHaveLength(1);
    expect(reads[0]!.url).toContain("quoteType=Adjustment");
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" }));
    const table = within(step.getByRole("table", { name: "Answers that change" }));
    const flats = within(table.getByRole("row", { name: /FlatCount/ }));
    expect(flats.getByText("12")).toBeTruthy();
    expect(flats.getByText("14")).toBeTruthy();
    expect(table.queryByRole("row", { name: /AlarmType/ })).toBeNull();
    // The readable InceptionDate of the body is the effective date.
    expect((proposalPanel().getByLabelText("Effective date") as HTMLInputElement).value).toBe("2026-12-01");

    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Adjustment result" })).findByText("Done");
    const calls = writeCalls(api, "/quote/adjustment");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      caseId: CASE_ID,
      answers: [{ questionName: "FlatCount", value: "14" }],
      inceptionDate: "2026-12-01",
      expiryDate: "2027-09-30",
    });
    expect(writeCalls(api, "/quote/")).toHaveLength(0);
    expect(api.calls.filter((call) => call.url === ACT_URL)).toHaveLength(0);
  });

  it("blocks Confirm for an unknown name until Leave out", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    dropBody(caseBody({ Answers: [...caseBody().Answers, { questionName: "FlatCont", value: "3" }] }));
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    expect(proposalPanel().getAllByText(REQUEST_ISSUES_TITLE).length).toBeGreaterThan(0);
    fireEvent.click(issueRow(/FlatCont/).getByRole("button", { name: "Leave out" }));
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
  });

  it("gives an issue for a ClientId, and sends no clientId after Leave out", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    dropBody(caseBody({ ClientId: CLIENT_ID }));
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    expect(issueRow(/ClientId/).getByText(/not used for an adjustment/)).toBeTruthy();
    fireEvent.click(issueRow(/ClientId/).getByRole("button", { name: "Leave out" }));
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Adjustment result" })).findByText("Done");
    const sent = JSON.parse(String(writeCalls(api, "/quote/adjustment")[0]!.init.body)) as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["caseId", "answers"]);
  });
});

describe("a renewal body", () => {
  it("writes POST /quote/renewal with the case id and the changed answers", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Renewal"));
    dropBody(caseBody());
    await (await checkStatus()).findByText("Valid");
    const reads = api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`));
    expect(reads[0]!.url).toContain("quoteType=Renewal");
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the renewal" }));
    expect(within(step.getByRole("row", { name: /FlatCount/ })).getByText("12")).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Renewal result" })).findByText("Done");
    const calls = writeCalls(api, "/quote/renewal");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ caseId: CASE_ID, answers: [{ questionName: "FlatCount", value: "14" }] });
    expect(api.calls.filter((call) => call.url === ACT_URL)).toHaveLength(0);
  });

  it("blocks Confirm for a date on a renewal until Leave out, and sends no date", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Renewal"));
    dropBody(caseBody({ InceptionDate: "2027-10-01" }));
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the renewal" });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    expect(issueRow(/InceptionDate/).getByText(/renewal/)).toBeTruthy();
    fireEvent.click(issueRow(/InceptionDate/).getByRole("button", { name: "Leave out" }));
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Renewal result" })).findByText("Done");
    const sent = JSON.parse(String(writeCalls(api, "/quote/renewal")[0]!.init.body)) as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["caseId", "answers"]);
  });
});

describe("the refusals of a body with a CaseId", () => {
  // No read and no write goes out after the drop.
  function sentAfter(api: Api, before: number) {
    return api.calls.slice(before);
  }

  it("refuses a CaseId that is not the open case, and sends no request", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    const before = api.calls.length;
    dropBody(caseBody({ CaseId: OTHER_CASE_ID }));
    expect(await refusal()).toBe(
      `The body is for case ${OTHER_CASE_ID}, but the open case is ${CASE_ID}. Open case ${OTHER_CASE_ID}, then pick Adjustment or Renewal.`,
    );
    expect(sentAfter(api, before)).toEqual([]);
  });

  it("refuses a body for the open case with New business picked, and says to pick Adjustment or Renewal", async () => {
    const api = routes();
    await openDrop(api);
    const before = api.calls.length;
    dropBody(caseBody());
    expect(await refusal()).toBe(
      `The body is for case ${CASE_ID}, so it is an adjustment or a renewal. Pick Adjustment or Renewal, then drop the body again.`,
    );
    expect(sentAfter(api, before)).toEqual([]);
  });

  it("refuses a body with a SchemeId when Adjustment is picked, and says to pick New business", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    const before = api.calls.length;
    dropBody({ SchemeId: SCHEME_ID, Answers: [{ questionName: "FlatCount", value: "14" }] });
    expect(await refusal()).toBe(quoteRequestRefusalText({ kind: "pick-new-business" }));
    expect(quoteRequestRefusalText({ kind: "pick-new-business" })).toContain("New business");
    expect(sentAfter(api, before)).toEqual([]);
  });

  it("refuses a body with both a SchemeId and a CaseId", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Renewal"));
    const before = api.calls.length;
    dropBody(caseBody({ SchemeId: SCHEME_ID }));
    expect(await refusal()).toBe(quoteRequestRefusalText({ kind: "both-ids" }));
    expect(sentAfter(api, before)).toEqual([]);
  });
});

// The points of the review of Task 25.
describe("the review points of Task 25", () => {
  async function adjustmentReady(api: Api, body: unknown) {
    await openDrop(api);
    fireEvent.click(purpose("Adjustment"));
    dropBody(body);
    await (await checkStatus()).findByText("Valid");
    return within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" }));
  }

  it("shows the expiry of the case before the ExpiryDate of the body", async () => {
    const step = await adjustmentReady(routes(), caseBody({ InceptionDate: "2099-12-01", ExpiryDate: "2100-09-30" }));
    expect(step.getByText("Expiry date: 2027-09-30 on the case, 2100-09-30 from the quote request. The platform sets it on the new record.")).toBeTruthy();
  });

  it("blocks Confirm for an ExpiryDate on or before the effective date, and sends no expiryDate after Leave out", async () => {
    const api = routes();
    await adjustmentReady(api, caseBody({ InceptionDate: "2026-12-01", ExpiryDate: "2026-11-01" }));
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    expect(issueRow(/ExpiryDate/).getByText(/2026-11-01 is on or before 2026-12-01/)).toBeTruthy();
    // The expiry-order issue compares with the body's dates, so the proposal does not offer a change of the effective date.
    expect(proposalPanel().getByText(/^The expiry date 2026-11-01 is on or before 2026-12-01\..*Leave out the ExpiryDate of the quote request\.$/)).toBeTruthy();
    expect(proposalPanel().queryByText(/or change the effective date/)).toBeNull();
    fireEvent.click(issueRow(/ExpiryDate/).getByRole("button", { name: "Leave out" }));
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Adjustment result" })).findByText("Done");
    const sent = JSON.parse(String(writeCalls(api, "/quote/adjustment")[0]!.init.body)) as Record<string, unknown>;
    expect(sent).not.toHaveProperty("expiryDate");
    expect(sent.inceptionDate).toBe("2026-12-01");
  });

  it("shows a note beside an effective date from the body on or before the start of the latest record", async () => {
    const step = await adjustmentReady(routes(), caseBody({ InceptionDate: "2026-10-01" }));
    expect(step.getByText("From the submission.")).toBeTruthy();
    expect(
      step.getByText("This date is on or before 2026-10-01, the start of the latest record. If the scheme allows back-dating, SchemeServe rates the adjustment from this date."),
    ).toBeTruthy();
  });

  it("shows no back-dating note for an effective date after today", async () => {
    const step = await adjustmentReady(routes(), caseBody({ InceptionDate: "2099-12-01" }));
    expect(step.queryByText(/back-dating/)).toBeNull();
  });

  it("says in the Postman note that an answer that equals the record is not sent", async () => {
    await adjustmentReady(routes(), caseBody());
    const note = proposalPanel().getByRole("note", { name: "Differences from a Postman call" });
    expect(note.textContent).toContain("Assist sends only the answers that differ from the latest record of the case.");
    expect(note.textContent).toContain("the premium can differ");
  });

  it("shows no Run again after an adjustment result", async () => {
    const api = routes();
    await adjustmentReady(api, caseBody());
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Adjustment result" })).findByText("Done");
    expect(proposalPanel().queryByRole("button", { name: "Run again" })).toBeNull();
  });

  it("shows no Run again after a renewal result", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(purpose("Renewal"));
    dropBody(caseBody());
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the renewal" });
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Renewal result" })).findByText("Done");
    expect(proposalPanel().queryByRole("button", { name: "Run again" })).toBeNull();
  });

  it("gives the reason of the off offer, not Pick Adjustment or Renewal, when the open case is not On Cover", async () => {
    const api = routes("Quotation");
    await openDrop(api);
    expect(purpose("Adjustment").disabled).toBe(true);
    expect(purpose("Renewal").disabled).toBe(true);
    const before = api.calls.length;
    dropBody(caseBody());
    const text = await refusal();
    expect(text).toBe(
      `The body is for case ${CASE_ID}, so it is an adjustment or a renewal. Assist offers no adjustment and no renewal of this case. Case ${CASE_ID} is at Quotation. An adjustment needs an On Cover case.`,
    );
    expect(text).not.toContain("Pick Adjustment or Renewal");
    expect(api.calls.slice(before)).toEqual([]);
  });
});
