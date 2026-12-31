// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { INGEST_TEXT } from "../../jobs/submission/submission-state";

// Slice 5 Task 24: "Run again" on the result of a quote from a quote request. It keeps the draft, the left-out items,
// and the picks. It reads :initialise again, runs the check with the new requestId, and shows the proposal again. Only
// a new Confirm writes. A line above the new proposal shows the previous run. Synthetic data only. No value comes from
// inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
// Each read of :initialise gives the next requestId.
const REQUEST_IDS = [
  "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01",
  "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e02",
  "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e03",
  "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e04",
];
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const LOOKUP_ID = 9001;
const CASE_ID = 910001;
// Each quote gives the next record, with its own premium.
const RECORDS = [
  { caseRecordId: 920001, totalPremium: 512.5 },
  { caseRecordId: 920002, totalPremium: 640 },
  { caseRecordId: 920003, totalPremium: 700 },
];
const CLIENT_ID = 700001;
const INSURED = "Synthetic Holdings Ltd";
const DEFAULT_BROKER = "Synthetic Default Broker";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: true };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// One Client of GET /clients/{id} (ClientsApi/Models/Client.cs:68-72). Synthetic.
function clientReply() {
  return { clientId: CLIENT_ID, clientRef: "CL-1", name: INSURED, title: null, firstname: null, surname: null, badClient: false };
}

function questionSet() {
  const set = setOf([
    page(
      "Page1",
      [
        q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "Start date" }),
        q("PolicyholderType", "DropDown", {
          required: true,
          text: "Policyholder type",
          defaultValue: "- Select -",
          options: [
            { key: "Individual", value: "Individual" },
            { key: "Company", value: "Company" },
          ],
        }),
        q("RolloverYN", "Radio", { required: true, text: "Is this a rollover?", options: yesNo() }),
        q("RolloverDetail", "TextArea", { required: true, text: "Rollover detail" }),
        q("PropertyType", "FileLookup", { required: true, text: "Property type", fileLookup: `DATALOOKUP_ID_${LOOKUP_ID}` }),
        q("BrokerName", "Text", { text: "Broker name", defaultValue: DEFAULT_BROKER }),
        q("InsuredName", "Client.CompanyName", { text: "Insured name", defaultValue: INSURED }),
      ],
      [
        show("RolloverYN", rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01")),
        show("RolloverDetail", rule("RolloverYN", "EQUAL", "String", "Yes")),
      ],
    ),
  ]);
  return { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

function initialiseReply(requestId: string) {
  return {
    requestId,
    schemeId: SCHEME_ID,
    questionSetId: QUESTION_SET_ID,
    answers: [
      { questionName: "Start_Date", value: "Today" },
      { questionName: "PolicyholderType", value: "- Select -" },
      { questionName: "RolloverYN", value: "" },
      { questionName: "RolloverDetail", value: "" },
      { questionName: "PropertyType", value: "" },
      { questionName: "BrokerName", value: DEFAULT_BROKER },
      { questionName: "InsuredName", value: INSURED },
    ],
    quoteType: "First Premium",
    quoteStage: "Quote",
  };
}

type Answer = { questionName: string; value: string };
type Body = { answers: Answer[] };

function checkReply(requestId: string, body: Body) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const required = ["PolicyholderType", "RolloverYN", "PropertyType"];
  const questions: Record<string, unknown> = {};
  for (const name of required) {
    const isValid = (values.get(name) ?? "") !== "";
    questions[name] = isValid ? { isVisible: true, isValid } : { isVisible: true, isValid, validationError: `This question is required for ${name}` };
  }
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return { requestId, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: { Page1: { isVisible: true, isValid: valid } }, questions };
}

function caseRecord(index: number, fields: Record<string, unknown>) {
  const { caseRecordId, totalPremium } = RECORDS[index]!;
  return {
    siteId: 1,
    agentId: 7,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId,
    recordType: "First Premium",
    recordStatus: "Quotation",
    inceptionDate: "2026-12-08T00:00:00",
    expiryDate: "2027-12-07T23:59:59",
    totalPremium,
    policyFee: 25,
    commissionToAgent: 0,
    tax: 59,
    currency: "GBP",
    referred: false,
    ...fields,
  };
}

const CHECK = /^\/quote\/([0-9a-f-]+):validate-all$/;

// recordFields gives extra fields for the record of each quote, by its index. initialise can answer a read of
// :initialise, by its index, in place of the normal reply.
type Options = {
  // The reply of the quote with this index, or undefined for a good one.
  quote?: (index: number) => Response | undefined;
  recordFields?: (index: number) => Record<string, unknown>;
  initialise?: (index: number) => Response | Promise<Response> | undefined;
};

function routes({ recordFields = () => ({}), initialise = () => undefined, quote = () => undefined }: Options = {}) {
  let sent: Answer[] = [];
  let initialised = 0;
  let quoted = 0;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, questionSet()),
    [`${DEV}${INITIALISE_PATH}`]: () => {
      const index = initialised++;
      return initialise(index) ?? json(200, initialiseReply(REQUEST_IDS[index]!));
    },
    [`${DEV}/datalookups/${LOOKUP_ID}`]: () => json(200, { dataLookupId: LOOKUP_ID, rowCount: 1, rows: [{ items: ["Residential - Flat", "R"] }] }),
    [`${DEV}/clients/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 0, items: [] }),
    [`${DEV}/agents/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 0, items: [] }),
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, clientReply()),
    [`${DEV}/quote/`]: (_url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      const index = quoted++;
      return quote(index) ?? json(200, { caseRecord: caseRecord(index, recordFields(index)) });
    },
  };
  for (const { caseRecordId } of RECORDS) {
    table[`${DEV}/cases/caserecords/${caseRecordId}/answers`] = () => json(200, sent);
    table[`${DEV}/cases/caserecords/${caseRecordId}/referrals`] = () => json(200, []);
  }
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const check = parsed.origin === DEV ? CHECK.exec(parsed.pathname) : null;
    if (check !== null) return json(200, checkReply(check[1]!, JSON.parse(String(init.body)) as Body));
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

function requestBody(overrides: Record<string, unknown> = {}) {
  return {
    SchemeId: SCHEME_ID,
    Answers: [
      { questionName: "PolicyholderType", value: "Company" },
      { questionName: "RolloverYN", value: "No" },
      { questionName: "PropertyType", value: "Residential - Flat" },
      { questionName: "BrokerName", value: null },
    ],
    ...overrides,
  };
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function openDrop(api: Api) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
}

function dropFiles(files: File[]) {
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files } });
}

function requestFile(value: unknown = requestBody(), name = "quote-request.json") {
  return new File([JSON.stringify(value)], name, { type: "application/json" });
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ });
}

function who() {
  return within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
}

function quotes(api: Api) {
  return api.calls.filter((call) => call.url === `${DEV}/quote/`).map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown> & Body);
}

function initialiseReads(api: Api) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`));
}

function checksFor(api: Api, requestId: string) {
  return api.calls.filter((call) => call.url === `${DEV}/quote/${requestId}:validate-all`);
}

function previousRun(record: number, premium: string) {
  return `Previous run: record ${record}, total premium ${premium} GBP`;
}

// Confirm the shown proposal, and wait for the result of the quote.
async function confirmAndWait() {
  await waitFor(() => expect((confirmButton() as HTMLButtonElement | null)?.disabled).toBe(false));
  fireEvent.click(confirmButton()!);
  const result = within(await proposalPanel().findByRole("group", { name: "Quote result" }));
  await result.findByText(/^(Done|Held)$/);
  return result;
}

// Press Run again, and wait until the check with the requestId of the new :initialise is Valid.
async function runAgain(api: Api, requestId: string) {
  fireEvent.click(proposalPanel().getByRole("button", { name: "Run again" }));
  await waitFor(() => expect(checksFor(api, requestId).length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
  await (await checkStatus()).findByText("Valid");
  await waitFor(() => expect((confirmButton() as HTMLButtonElement | null)?.disabled).toBe(false));
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Run again on a quote request", () => {
  it("reads :initialise again, checks with the new requestId, and writes a second quote only after a second Confirm", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    const first = await confirmAndWait();
    expect(first.getByText("Total premium 512.50 GBP")).toBeTruthy();
    expect(quotes(api)).toHaveLength(1);
    expect(initialiseReads(api)).toHaveLength(1);

    await runAgain(api, REQUEST_IDS[1]!);
    expect(initialiseReads(api)).toHaveLength(2);
    // Run again sends no write before the second Confirm.
    await settle();
    expect(quotes(api)).toHaveLength(1);
    // The result of the first run is gone. The line above the new proposal shows it.
    expect(proposalPanel().queryByRole("group", { name: "Quote result" })).toBeNull();
    expect(proposalPanel().getByText(previousRun(RECORDS[0]!.caseRecordId, "512.50"))).toBeTruthy();

    const second = await confirmAndWait();
    expect(second.getByText("Total premium 640.00 GBP")).toBeTruthy();
    const sent = quotes(api);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.answers).toEqual(sent[0]!.answers);
    expect(proposalPanel().getByText(previousRun(RECORDS[0]!.caseRecordId, "512.50"))).toBeTruthy();
  });

  it("shows the second run as the previous run after a third run", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[2]!);
    expect(proposalPanel().getByText(previousRun(RECORDS[1]!.caseRecordId, "640.00"))).toBeTruthy();
    expect(proposalPanel().queryByText(previousRun(RECORDS[0]!.caseRecordId, "512.50"))).toBeNull();
  });

  it("says that the previous run was referred, with no premium", async () => {
    const api = routes({ recordFields: (index) => (index === 0 ? { referred: true, totalPremium: 0 } : {}) });
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    expect(proposalPanel().getByText(`Previous run: record ${RECORDS[0]!.caseRecordId}. The rules referred the quote.`)).toBeTruthy();
  });

  it("says that the previous run was declined, with no premium", async () => {
    const api = routes({ recordFields: (index) => (index === 0 ? { recordStatus: "Declined" } : {}) });
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    expect(proposalPanel().getByText(`Previous run: record ${RECORDS[0]!.caseRecordId}. The record is Declined.`)).toBeTruthy();
  });

  it("clears the previous-run line on a new drop", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    expect(proposalPanel().getByText(previousRun(RECORDS[0]!.caseRecordId, "512.50"))).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    dropFiles([requestFile()]);
    await waitFor(() => expect(checksFor(api, REQUEST_IDS[2]!).length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect(confirmButton()).toBeTruthy());
    expect(proposalPanel().queryByText(/^Previous run:/)).toBeNull();
  });

  it("keeps the client that the ClientId picked, and reads the client only once", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${INSURED}, client ${CLIENT_ID}`);
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    expect(who().getByText(`${INSURED}, client ${CLIENT_ID}`)).toBeTruthy();
    await confirmAndWait();
    const sent = quotes(api);
    expect(sent.map((body) => body.clientId)).toEqual([CLIENT_ID, CLIENT_ID]);
    expect(api.calls.filter((call) => call.url === `${DEV}/clients/${CLIENT_ID}`)).toHaveLength(1);
  });

  it("keeps a left-out name left out", async () => {
    const api = routes();
    await openDrop(api);
    const body = requestBody({ Answers: [...requestBody().Answers, { questionName: "PolicyholderTyp", value: "Company" }] });
    dropFiles([requestFile(body)]);
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("table", { name: "Answers of the draft" });
    fireEvent.click(within(proposalPanel().getByRole("group", { name: /PolicyholderTyp/ })).getByRole("button", { name: "Leave out" }));
    await confirmAndWait();
    await runAgain(api, REQUEST_IDS[1]!);
    const checked = (JSON.parse(String(checksFor(api, REQUEST_IDS[1]!).at(-1)!.init.body)) as Body).answers;
    expect(checked.map((item) => item.questionName)).not.toContain("PolicyholderTyp");
    expect(within(proposalPanel().getByRole("group", { name: /PolicyholderTyp/ })).getByRole("button", { name: "Undo" })).toBeTruthy();
    await confirmAndWait();
    const sent = quotes(api);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.answers.map((item) => item.questionName)).not.toContain("PolicyholderTyp");
    expect(sent[1]!.answers).toEqual(sent[0]!.answers);
  });

  it("stops the submission when :initialise names another question set, and sends no check", async () => {
    const api = routes({ initialise: (index) => (index === 1 ? json(200, { ...initialiseReply(REQUEST_IDS[1]!), questionSetId: QUESTION_SET_ID + 1 }) : undefined) });
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Run again" }));
    expect((await proposalPanel().findByRole("alert")).textContent).toBe(INGEST_TEXT.setChanged);
    await settle();
    expect(checksFor(api, REQUEST_IDS[1]!)).toHaveLength(0);
    expect(confirmButton()).toBeNull();
    expect(proposalPanel().queryByRole("status", { name: "Validation check" })).toBeNull();
    expect(quotes(api)).toHaveLength(1);
  });

  it("blocks the check and Confirm after a failed read, and reads again on Try again", async () => {
    const api = routes({ initialise: (index) => (index === 1 ? json(500, { error: "synthetic" }) : undefined) });
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await confirmAndWait();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Run again" }));
    const alert = await proposalPanel().findByRole("alert");
    expect(alert.textContent).toContain(INGEST_TEXT.initialiseFailed);
    await settle();
    expect(checksFor(api, REQUEST_IDS[0]!)).toHaveLength(1);
    expect(confirmButton()).toBeNull();
    expect(proposalPanel().queryByRole("status", { name: "Validation check" })).toBeNull();

    fireEvent.click(proposalPanel().getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(checksFor(api, REQUEST_IDS[2]!).length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect((confirmButton() as HTMLButtonElement | null)?.disabled).toBe(false));
    expect(proposalPanel().queryByRole("alert")).toBeNull();
    expect(quotes(api)).toHaveLength(1);
  });

  it("sends no check with the old requestId when an answer changes while the read is open", async () => {
    let release: (response: Response) => void = () => {};
    const open = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const api = routes({ initialise: (index) => (index === 1 ? open : undefined) });
    await openDrop(api);
    const body = requestBody({ Answers: [...requestBody().Answers, { questionName: "PolicyholderTyp", value: "Company" }] });
    dropFiles([requestFile(body)]);
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("table", { name: "Answers of the draft" });
    fireEvent.click(within(proposalPanel().getByRole("group", { name: /PolicyholderTyp/ })).getByRole("button", { name: "Leave out" }));
    await confirmAndWait();
    const before = checksFor(api, REQUEST_IDS[0]!).length;
    fireEvent.click(proposalPanel().getByRole("button", { name: "Run again" }));
    fireEvent.click(within(proposalPanel().getByRole("group", { name: /PolicyholderTyp/ })).getByRole("button", { name: "Undo" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(checksFor(api, REQUEST_IDS[0]!)).toHaveLength(before);
    expect(proposalPanel().queryByRole("table", { name: "Answers of the draft" })).toBeNull();
    expect(confirmButton()).toBeNull();

    await act(async () => {
      release(json(200, initialiseReply(REQUEST_IDS[1]!)));
    });
    await waitFor(() => expect(checksFor(api, REQUEST_IDS[1]!).length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
    const checked = (JSON.parse(String(checksFor(api, REQUEST_IDS[1]!).at(-1)!.init.body)) as Body).answers;
    expect(checked).toContainEqual({ questionName: "PolicyholderTyp", value: "Company" });
    expect(checksFor(api, REQUEST_IDS[0]!)).toHaveLength(before);
  }, 10000);
});

// Slice 14 Task 12: Run again is a way to go on, so a failed quote does not end the job of a quote request.
describe("the summary of the job of a quote request", () => {
  const outcomes = (api: Api) =>
    api.calls.filter((call) => call.url === "/apps/assist/api/usage").map((call) => (JSON.parse(String(call.init.body)) as { outcome: string }).outcome);
  const refused = () => json(200, { validationErrors: [{ questionName: "PolicyholderType", errorMessage: "Synthetic message" }] });

  async function failOnce() {
    const api = routes({ quote: (index) => (index === 0 ? refused() : undefined) });
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect((confirmButton() as HTMLButtonElement | null)?.disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Failed");
    await settle();
    expect(outcomes(api)).toEqual([]);
    return api;
  }
  const remove = () => fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));

  it("a failed quote and a removal give one summary, failed", async () => {
    const api = await failOnce();
    remove();
    expect(outcomes(api)).toEqual(["failed"]);
  });

  it("a failed quote, Run again, and a removal give one summary, not-confirmed", async () => {
    const api = await failOnce();
    await runAgain(api, REQUEST_IDS[1]!);
    remove();
    expect(outcomes(api)).toEqual(["not-confirmed"]);
  });

  it("a failed quote, Run again, and a good quote give one summary, confirmed, also after a third run", async () => {
    const api = await failOnce();
    await runAgain(api, REQUEST_IDS[1]!);
    await confirmAndWait();
    await waitFor(() => expect(outcomes(api)).toEqual(["confirmed"]));
    await runAgain(api, REQUEST_IDS[2]!);
    await confirmAndWait();
    remove();
    await settle();
    expect(outcomes(api)).toEqual(["confirmed"]);
  });
});
