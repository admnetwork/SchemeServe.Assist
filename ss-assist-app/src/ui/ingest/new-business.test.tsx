// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { ownLiveSession } from "../../../test/live-sessions";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { presentationPdf } from "../../../test/pdf-fixture";
import { App } from "../App";
import { LoopWorkspace } from "../LoopWorkspace";
import { EMAIL_OPERATIONS } from "../../jobs/email-warning";
import { INGEST_COLUMN_TEXT } from "./IngestColumn";
import { QUOTE_WRITE_TEXT } from "../../jobs/submission/useQuoteWrite";

// The attach waits ATTACH_WAIT_MS after a not-ready 503. The tests do not wait.
// The tests run the legacy build of pdf.js in Node (slice 5 Task 18b). The page loads the browser build.
vi.mock("../../jobs/submission/pdf-js", () => ({ loadPdfJs: () => import("pdfjs-dist/legacy/build/pdf.mjs") }));
vi.mock("../../client/documents", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/documents")>()), ATTACH_WAIT_MS: 0 }));

// Slice 5 Task 14: the new business proposal. With the check Valid, part 3 shows the client and agent picks, one step
// that creates the quote, and Confirm. Confirm sends POST /quote/ once, then reads the answers and the referrals of the
// new record. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const LIVE_HOST = "acme.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const LOOKUP_ID = 9001;
const CASE_ID = 910001;
const RECORD_ID = 920001;
const CLIENT_ID = 700001;
const AGENT_ID = 600001;

const SUBMISSION_TEXT = "Synthetic submission: the insured is Synthetic Holdings Ltd, with one block of flats.";
const DEFAULT_BROKER = "Synthetic Default Broker";
// The default of the Client.CompanyName question. With no client picked, the platform names the new client by it
// (slice 5 Task 20). Without a name, Confirm is blocked.
const INSURED = "Synthetic Holdings Ltd";
// A rule of the scheme writes the broker name when the quote is made, so the record holds another value.
const RULE_BROKER = "Synthetic Broker From A Rule";
const DETAIL_ANSWER = "Synthetic rollover detail";
const FILE_NAME = "synthetic-submission.md";
const DOCUMENT_ID = 830001;
const UPLOAD_IDS = { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b" };
// The signed link in the reply of POST /documents/. Assist never keeps, shows, or logs it.
const SIGNED_URL = "https://synthetic-storage.invalid/archive/830001.md?sig=SYNTHETIC-SIGNED-URL-SECRET";

function scheme(viaAgent = true) {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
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

function initialiseReply() {
  return {
    requestId: REQUEST_ID,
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

function checkReply(body: Body) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const required = ["PolicyholderType", "RolloverYN", "PropertyType"];
  if (values.get("RolloverYN") === "Yes") required.push("RolloverDetail");
  const questions: Record<string, unknown> = {};
  for (const name of required) {
    const isValid = (values.get(name) ?? "") !== "";
    questions[name] = isValid ? { isVisible: true, isValid } : { isVisible: true, isValid, validationError: `This question is required for ${name}` };
  }
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return {
    requestId: REQUEST_ID,
    schemeId: SCHEME_ID,
    questionSetId: QUESTION_SET_ID,
    status: valid ? "Valid" : "Invalid",
    pages: { Page1: { isVisible: true, isValid: valid } },
    questions,
  };
}

function lookupReply() {
  return { dataLookupId: LOOKUP_ID, rowCount: 2, rows: [{ items: ["Residential - Flat", "R"] }, { items: ["Commercial - Shop", "C"] }] };
}

// The record of a CaseResponse (QA/Models/CaseRecordCreation/CaseResponse.cs:17-38).
function caseRecord(change: { referred?: boolean; recordStatus?: string; totalPremium?: number } = {}) {
  return {
    siteId: 1,
    agentId: 7,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: RECORD_ID,
    recordType: "First Premium",
    recordStatus: change.recordStatus ?? "Quotation",
    inceptionDate: "2026-12-08T00:00:00",
    expiryDate: "2027-12-07T23:59:59",
    totalPremium: change.totalPremium ?? 512.5,
    policyFee: 25,
    commissionToAgent: 0,
    tax: 59,
    currency: "GBP",
    referred: change.referred ?? false,
  };
}

function referral(referralId: number, reason: string, level: number) {
  return { referralId, caseRecordId: RECORD_ID, reason, referralAuthLevel: level, masterAccountId: 7, createdById: 1, deletedById: 0, deletedDate: null };
}

function clientPage() {
  const items = [{ clientId: CLIENT_ID, agentId: AGENT_ID, masterAccountId: 7, clientRef: "CL-1", name: "Synthetic Trading Ltd", title: "", firstname: "", surname: "", badClient: false }];
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items };
}

function agentPage() {
  const items = [{ agentId: AGENT_ID, masterAccountId: 7, accountRef: "AG-1", name: "Synthetic Agent", insurer: "", badBroker: false, importBatchId: 0, sendAgentStatementsTo: null }];
  return { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// The stored answers of the new record: what the quote sent, with the broker name that a rule wrote.
function storedAnswers(sent: Answer[]) {
  return sent.map((answer) => ({ questionName: answer.questionName, value: answer.questionName === "BrokerName" ? RULE_BROKER : answer.value }));
}

// The reply of POST /documents/, in the shape of dev request 13 (DocumentsApi/Models/Document.cs:84-130).
function documentReply(visible = true) {
  return {
    documentId: DOCUMENT_ID,
    body: "",
    fileUrl: SIGNED_URL,
    type: "File",
    emailed: false,
    visibleToSubAccount: visible,
    fileName: FILE_NAME,
    documentTemplateId: 0,
    claimId: null,
    attachmentSortOrder: 0,
    history: 0,
    fileExtension: "md",
    fileLocationAccountId: null,
    fileSizeInBytes: SUBMISSION_TEXT.length,
    caseId: CASE_ID,
    caseRecordId: RECORD_ID,
    generatedAtStatus: null,
    accountId: 7,
    masterAccountId: 7,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    storagePath: "synthetic/archive/830001.md",
  };
}

type Options = { quote?: FetchHandler; answers?: FetchHandler; upload?: FetchHandler; attach?: FetchHandler; viaAgent?: boolean; environment?: "dev" | "live" };

function routes({ quote, answers, upload, attach, viaAgent = true, environment = "dev" }: Options = {}) {
  const base = environment === "live" ? LIVE : DEV;
  let sent: Answer[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    // Slice 5 Task 18: the Worker converts a PDF or a DOCX to text.
    "/apps/assist/api/convert": () => json(200, { text: SUBMISSION_TEXT }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, schemePage([scheme(viaAgent)])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme(viaAgent)),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${base}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${base}/datalookups/${LOOKUP_ID}`]: () => json(200, lookupReply()),
    [`${base}/clients/`]: () => json(200, clientPage()),
    [`${base}/agents/`]: () => json(200, agentPage()),
    // The new client of a quote with no pick (slice 5 Task 20). Its fields agree with the answers.
    [`${base}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, name: INSURED, title: null, firstname: null, surname: null }),
    [`${base}/quote/`]: (url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return quote ? quote(url, init) : json(200, { caseRecord: caseRecord() });
    },
    [`${base}/cases/caserecords/${RECORD_ID}/answers`]: (url, init) => (answers ? answers(url, init) : json(200, storedAnswers(sent))),
    [`${base}/fileuploads/upload`]: (url, init) => (upload ? upload(url, init) : json(202, { ...UPLOAD_IDS, correlationUri: "x", messageUri: "y" })),
    [`${base}/documents/`]: (url, init) => {
      if (attach) return attach(url, init);
      const body = JSON.parse(String(init.body)) as { visibleToAgentsAndClients: boolean };
      return json(200, documentReply(body.visibleToAgentsAndClients));
    },
    [`${base}/cases/caserecords/${RECORD_ID}/referrals`]: () =>
      json(200, [referral(1, "Synthetic sum insured over the limit", 2), referral(2, "Synthetic property near water", 3)]),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

async function start(api: Api = routes(), hostname = PAGE.hostname) {
  render(<App fetch={api.fetch} page={{ ...PAGE, hostname }} />);
  await screen.findByText("Test Person");
  return api;
}

// The own login on live (local dev). It is read-only (session.ts, openSession).
async function startOwnLive(api: Api) {
  render(<LoopWorkspace session={await ownLiveSession()} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

async function dropSubmission() {
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
  fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
  const file = new File([SUBMISSION_TEXT], "synthetic-submission.md", { type: "text/markdown" });
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

function row(name: string) {
  return within(proposalPanel().getByRole("group", { name }));
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

async function answerAll() {
  await (await checkStatus()).findByText("Invalid: 3 questions");
  await row("D3 PropertyType").findByRole("button", { name: "Residential - Flat" });
  fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
  fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "No" }));
  fireEvent.click(row("D3 PropertyType").getByRole("button", { name: "Residential - Flat" }));
  await (await checkStatus()).findByText("Valid");
}

// The open scheme, a dropped submission, and the check Valid.
async function toValid(api: Api = routes()) {
  await start(api);
  await openScheme();
  await dropSubmission();
  await answerAll();
  return api;
}

// One change when the person leaves out the attach, two with it.
function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ });
}

function quoteCalls(api: Api, base = DEV) {
  return api.calls.filter((call) => call.url === `${base}/quote/`);
}

function quoteBody(api: Api): Record<string, unknown> & Body {
  const calls = quoteCalls(api);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.init.method).toBe("POST");
  return JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown> & Body;
}

function result() {
  return within(proposalPanel().getByRole("group", { name: "Quote result" }));
}

// Waits for the result of the run, then for its text.
async function resultShows(text: string) {
  await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText(text);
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
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the new business proposal", () => {
  it("shows the client and agent rows, one step, and Confirm once the check is Valid", async () => {
    await toValid();
    const who = within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
    // Slice 5 Task 20: with no pick, the row shows the client that Confirm creates. The search finds a possible match.
    expect(await who.findByText("Confirm creates this client:")).toBeTruthy();
    expect(within(who.getByRole("group", { name: "New client" })).getByText(INSURED)).toBeTruthy();
    expect(who.getByText("This scheme sells through agents.")).toBeTruthy();
    expect(who.getByText("The platform uses your account as the agent.")).toBeTruthy();
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the quote" }));
    expect(step.getByText("New business quote with 7 answers")).toBeTruthy();
    expect(confirmButton()).toBeTruthy();
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows each draft answer with the default as before and the draft value as after", async () => {
    await toValid();
    const table = within(await proposalPanel().findByRole("table", { name: "Answers of the draft" }));
    const policy = within(table.getByRole("row", { name: /PolicyholderType/ }));
    // The placeholder default is marked as one, never shown as a plain before value.
    expect(policy.getByText("- Select - (placeholder, not sent)")).toBeTruthy();
    expect(policy.getByText("Company")).toBeTruthy();
    // A default that the draft does not change is not a row.
    expect(table.queryByRole("row", { name: /BrokerName/ })).toBeNull();
    // The note of the differences from a Postman call is for a quote request only (slice 5 Task 22).
    expect(proposalPanel().queryByRole("note", { name: "Differences from a Postman call" })).toBeNull();
  });

  it("does not say that the scheme sells through agents when it does not", async () => {
    await toValid(routes({ viaAgent: false }));
    expect(proposalPanel().queryByText("This scheme sells through agents.")).toBeNull();
    expect(proposalPanel().getByText("The platform uses your account as the agent.")).toBeTruthy();
  });

  it("Confirm, then done with the read-back of the draft answers only", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = quoteBody(api);
    expect(body.schemeId).toBe(SCHEME_ID);
    expect(Object.keys(body)).toEqual(["schemeId", "answers"]);
    expect(body.answers.find((answer) => answer.questionName === "PolicyholderType")?.value).toBe("Company");
    const banner = result().getByRole("status");
    expect(banner.className).toContain("banner--all-done");
    expect(banner.textContent).toBe(`2 of 2 changes done on dev. The new case is ${CASE_ID}.`);
    // Nic searched for the record id as a case id. So the case is the main thing, and a line says what the record id is.
    const ids = within(result().getByRole("group", { name: "Where the quote is" }));
    expect(ids.getByText(`Case ${CASE_ID}`).tagName).toBe("STRONG");
    expect(ids.getByRole("button", { name: `Open case ${CASE_ID}` })).toBeTruthy();
    expect(ids.getByText(`Its new record has the record id ${RECORD_ID}. To find the case, use the case id.`)).toBeTruthy();
    for (const chip of ["Quotation", "Not referred"]) expect(result().getByText(chip)).toBeTruthy();
    expect(result().getByText("Total premium 512.50 GBP")).toBeTruthy();
    // The broker name came back changed by a rule. It is a default, not a draft answer, so it is not a difference.
    expect(result().getByText("Read-back: the record holds the 3 answers of the draft with the same values.")).toBeTruthy();
    // Q11 of slice 19: the matches are behind a control.
    expect(result().queryByRole("table", { name: "Answers sent and stored" })).toBeNull();
    fireEvent.click(result().getByRole("button", { name: "Show the 3 answers that match" }));
    const sent = within(result().getByRole("table", { name: "Answers sent and stored" }));
    expect(sent.getAllByText("Matches")).toHaveLength(3);
    expect(sent.queryByText("Differs")).toBeNull();
    expect(result().getByText(/^Assist sent \d+ other answers at the scheme default\./)).toBeTruthy();
    // Assist read the answers of the new record, with GET.
    const reads = api.calls.filter((call) => call.url === `${DEV}/cases/caserecords/${RECORD_ID}/answers`);
    expect(reads).toHaveLength(1);
    expect(reads[0]!.init.method ?? "GET").toBe("GET");
    // Confirm is spent: the box says Confirmed.
    expect(confirmButton()).toBeNull();
    expect(proposalPanel().getByText("Confirmed")).toBeTruthy();
  });

  it("lists a draft answer that the record does not hold as a difference", async () => {
    const api = routes();
    let stored: Answer[] = [];
    const withChange: FetchHandler = (_url, init) => {
      stored = (JSON.parse(String(init.body)) as Body).answers.map((answer) =>
        answer.questionName === "PolicyholderType" ? { ...answer, value: "Individual" } : answer,
      );
      return json(200, { caseRecord: caseRecord() });
    };
    const custom = fakeFetch((url, init) => {
      if (url === `${DEV}/quote/`) return withChange(url, init);
      if (url === `${DEV}/cases/caserecords/${RECORD_ID}/answers`) return json(200, stored);
      return api.fetch(url, init);
    });
    await toValid(custom as Api);
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const table = within(await proposalPanel().findByRole("table", { name: "Answers sent and stored" }));
    // The quote is made, but the record holds another value. The banner says so and is not green.
    expect(result().getByRole("status").className).toContain("banner--warning");
    expect(result().getByRole("status").textContent).toContain("The record does not hold each value that Assist sent.");
    expect(table.getAllByRole("row")).toHaveLength(2);
    const cells = within(table.getByRole("row", { name: /PolicyholderType/ }));
    expect(cells.getByText("Company")).toBeTruthy();
    expect(cells.getByText("Individual")).toBeTruthy();
  });

  it("Confirm, then held with the referrals, and no premium", async () => {
    await toValid(routes({ quote: () => json(200, { caseRecord: caseRecord({ referred: true, totalPremium: 0 }) }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Held");
    expect(result().getByText("Synthetic sum insured over the limit")).toBeTruthy();
    expect(result().getByText("Synthetic property near water")).toBeTruthy();
    expect(result().getByText("Total premium not shown while the record is referred.")).toBeTruthy();
    expect(result().queryByText(/^Total premium 0/)).toBeNull();
    const banner = result().getByRole("status");
    expect(banner.className).toContain("banner--warning");
    expect(banner.textContent).toBe(`Held. SchemeServe made the quote and referred it. The new case is ${CASE_ID}.`);
    expect(result().queryByText(/changes? done/)).toBeNull();
  });

  it("Confirm, then failed with each validationErrors entry", async () => {
    const errors = [
      { questionName: "PolicyholderType", errorMessage: "Synthetic message one" },
      { questionName: "PropertyType", errorMessage: "Synthetic message two" },
    ];
    const api = await toValid(routes({ quote: () => json(200, { validationErrors: errors }) }));
    const before = api.calls.length;
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    const list = within(result().getByRole("list", { name: "Errors from the platform" }));
    expect(list.getByText("PolicyholderType: Synthetic message one")).toBeTruthy();
    expect(list.getByText("PropertyType: Synthetic message two")).toBeTruthy();
    expect(list.getByText("Message 2 of 2 from the platform")).toBeTruthy();
    expect(result().getByRole("alert").textContent).toBe("Failed. SchemeServe did not make the quote. It found errors in the answers.");
    expect(result().queryByRole("button", { name: /^Open case/ })).toBeNull();
    // No record, so Assist reads nothing again.
    expect(api.calls.slice(before).some((call) => call.url.includes("/cases/caserecords/"))).toBe(false);
  });

  it("shows outcome unknown for a 500, and says that a case may exist", async () => {
    await toValid(routes({ quote: () => json(500, {}) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Outcome unknown");
    expect(result().getByText(/SchemeServe may have made the quote\./)).toBeTruthy();
  });
});

describe("the client and agent picks", () => {
  it("puts a clientId in the body only after a pick, and says that the platform updates that client", async () => {
    const api = await toValid();
    const who = within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
    fireEvent.click(who.getByRole("button", { name: "Find a client" }));
    fireEvent.change(who.getByLabelText("Client name"), { target: { value: "Synthetic" } });
    fireEvent.click(who.getByRole("button", { name: "Search clients" }));
    fireEvent.click(await who.findByRole("button", { name: `Pick Synthetic Trading Ltd, client ${CLIENT_ID}` }));
    await who.findByText("The platform updates this client from the answers.");
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = quoteBody(api);
    expect(body.clientId).toBe(CLIENT_ID);
    expect("agentId" in body).toBe(false);
  });

  it("puts an agentId in the body only after a pick", async () => {
    const api = await toValid();
    const who = within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
    fireEvent.click(who.getByRole("button", { name: "Find an agent" }));
    fireEvent.click(who.getByRole("button", { name: "Search agents" }));
    fireEvent.click(await who.findByRole("button", { name: `Pick Synthetic Agent, agent ${AGENT_ID}` }));
    await who.findByText(`Synthetic Agent, agent ${AGENT_ID}`);
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = quoteBody(api);
    expect(body.agentId).toBe(AGENT_ID);
    expect("clientId" in body).toBe(false);
  });

  it("sends no id after the person removes a pick", async () => {
    const api = await toValid();
    const who = within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
    fireEvent.click(who.getByRole("button", { name: "Find a client" }));
    fireEvent.change(who.getByLabelText("Client name"), { target: { value: "Synthetic" } });
    fireEvent.click(who.getByRole("button", { name: "Search clients" }));
    fireEvent.click(await who.findByRole("button", { name: `Pick Synthetic Trading Ltd, client ${CLIENT_ID}` }));
    fireEvent.click(await who.findByRole("button", { name: "Remove the client" }));
    await who.findByText("Confirm creates this client:");
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect("clientId" in quoteBody(api)).toBe(false);
  });
});

describe("the proposal and the check", () => {
  it("is not ready after a change, until the check is Valid again", async () => {
    const api = await toValid();
    expect(confirmButton()).toBeTruthy();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Individual" }));
    await waitFor(() => expect(confirmButton()).toBeNull());
    expect(proposalPanel().getByText("The proposal shows here when the check is Valid.")).toBeTruthy();
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect(confirmButton()).toBeTruthy());
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect(quoteBody(api).answers.find((answer) => answer.questionName === "PolicyholderType")?.value).toBe("Individual");
  });

  it("leaves an answer out of the body when its question left play", async () => {
    const api = routes();
    await start(api);
    await openScheme();
    await dropSubmission();
    await (await checkStatus()).findByText("Invalid: 3 questions");
    await row("D3 PropertyType").findByRole("button", { name: "Residential - Flat" });
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
    fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "Yes" }));
    const detail = await proposalPanel().findByRole("group", { name: "D3 RolloverDetail" });
    fireEvent.change(within(detail).getByLabelText("Rollover detail"), { target: { value: DETAIL_ANSWER } });
    fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "No" }));
    fireEvent.click(row("D3 PropertyType").getByRole("button", { name: "Residential - Flat" }));
    await (await checkStatus()).findByText("Valid", {}, { timeout: 3000 });
    await waitFor(() => expect(confirmButton()).toBeTruthy());
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const sent = quoteBody(api).answers.find((answer) => answer.questionName === "RolloverDetail");
    expect(sent?.value).not.toBe(DETAIL_ANSWER);
  });

  it("does not write on a typed yes", async () => {
    const api = await toValid();
    const composer = screen.getByRole("textbox", { name: /message/i });
    fireEvent.change(composer, { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(quoteCalls(api)).toHaveLength(0);
    expect(confirmButton()).toBeTruthy();
  });
});

describe("live", () => {
  it("shows the quote step with the email warning in a cookie session, and Confirm sends one write to live", async () => {
    const api = routes({ environment: "live" });
    await start(api, LIVE_HOST);
    await openScheme();
    await dropSubmission();
    await answerAll();
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the quote" });
    const button = proposalPanel().getByRole("button", { name: "Confirm 2 changes on live" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(proposalPanel().queryByText("This session is read-only")).toBeNull();
    expect(proposalPanel().getByText("This is live. The change affects real customers.")).toBeTruthy();
    expect(proposalPanel().getByText(/On live the emails that the platform sends are real/)).toBeTruthy();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.liveCheck)).toBeNull();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.noWrite)).toBeNull();
    expect(proposalPanel().queryByText("not available on live")).toBeNull();
    expect(quoteCalls(api, LIVE)).toHaveLength(0);
    fireEvent.click(button);
    await resultShows("Done");
    expect(quoteCalls(api, LIVE).map((call) => [call.init.method, call.url])).toEqual([["POST", "https://api.schemeserve.com/quote/"]]);
    // Step 2 attaches the file once, after the quote, also on live.
    const documents = "https://api.schemeserve.com/documents/";
    await waitFor(() => expect(api.calls.some((call) => call.url === documents)).toBe(true));
    await settle();
    const writes = api.calls.filter((call) => call.init.method === "POST" && ["https://api.schemeserve.com/quote/", documents].includes(call.url));
    expect(writes.map((call) => call.url)).toEqual(["https://api.schemeserve.com/quote/", documents]);
  });

  it("shows no proposal and sends no quote in an own session", async () => {
    const api = routes({ environment: "live" });
    await startOwnLive(api);
    await openScheme();
    await dropSubmission();
    await answerAll();
    await settle();
    expect(proposalPanel().queryByRole("group", { name: "Who the quote is for" })).toBeNull();
    expect(proposalPanel().queryByRole("listitem", { name: "Step 1: Create the quote" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(quoteCalls(api, LIVE)).toHaveLength(0);
    expect(proposalPanel().getByText(INGEST_COLUMN_TEXT.noWrite)).toBeTruthy();
    // Slice 5 Task 20: no automatic client search in a read-only session.
    expect(api.calls.some((call) => call.url.startsWith(`${LIVE}/clients/`) && !call.url.includes("search=Synthetic"))).toBe(false);
  });
});

describe("the email warning", () => {
  it("covers a quote create", () => {
    expect(EMAIL_OPERATIONS.has("quote.create")).toBe(true);
  });
});

// The Apply stage of the loop strip: its status text, and whether it shows as done.
function applyStage() {
  const stage = within(proposalPanel().getByRole("list", { name: "The loop" })).getAllByRole("listitem")[2]!;
  return { text: stage.textContent ?? "", done: stage.className.includes("loop-strip__stage--done") };
}

function checkBodies(api: Api): Body[] {
  return api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => JSON.parse(String(call.init.body)) as Body);
}

describe("the Apply stage after the run", () => {
  it.each<[string, FetchHandler | undefined, string, string, boolean]>([
    ["done", undefined, "Done", "done", true],
    ["held", () => json(200, { caseRecord: caseRecord({ referred: true, totalPremium: 0 }) }), "Held", "held", false],
    ["failed", () => json(200, { validationErrors: [{ questionName: "PropertyType", errorMessage: "Synthetic" }] }), "Failed", "failed", false],
    ["unknown", () => json(500, {}), "Outcome unknown", "outcome unknown", false],
  ])("takes its status from step 1 when the step is %s", async (_name, quote, label, status, done) => {
    await toValid(routes({ quote }));
    fireEvent.click(confirmButton()!);
    await resultShows(label);
    expect(applyStage().text).toBe(`3 Apply${status}`);
    expect(applyStage().done).toBe(done);
  });
});

describe("the no-repeat rule", () => {
  it("sends one POST /quote/ for a double click on Confirm", async () => {
    const api = await toValid();
    const button = confirmButton()!;
    fireEvent.click(button);
    fireEvent.click(button);
    await resultShows("Done");
    await settle();
    expect(quoteCalls(api)).toHaveLength(1);
  });

  it("sends no POST /quote/ on a re-render after the run", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    // A change of an answer re-renders the column and runs the check again.
    fireEvent.click(proposalPanel().getByRole("button", { name: SHOW_WORK }));
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Individual" }));
    await waitFor(() => expect(checkBodies(api).length).toBeGreaterThan(2));
    await settle();
    expect(quoteCalls(api)).toHaveLength(1);
  });

  it("sends the body of the Valid check as the create body", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const bodies = checkBodies(api);
    expect(quoteBody(api).answers).toEqual(bodies[bodies.length - 1]!.answers);
  });

  it("disables Remove the submission while the quote runs", async () => {
    const reply = deferred<Response>();
    await toValid(routes({ quote: () => reply.promise }));
    fireEvent.click(confirmButton()!);
    await waitFor(() => expect((proposalPanel().getByRole("button", { name: "Remove the submission" }) as HTMLButtonElement).disabled).toBe(true));
    reply.resolve(json(200, { caseRecord: caseRecord() }));
    await resultShows("Done");
    expect((proposalPanel().getByRole("button", { name: "Remove the submission" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

// Slice 5 Task 15: step 2 attaches the submission file to the new case record.
function uploadCalls(api: Api) {
  return api.calls.filter((call) => call.url === `${DEV}/fileuploads/upload`);
}

function attachCalls(api: Api) {
  return api.calls.filter((call) => call.url === `${DEV}/documents/`);
}

function attachBody(api: Api, index = 0): Record<string, unknown> {
  return JSON.parse(String(attachCalls(api)[index]!.init.body)) as Record<string, unknown>;
}

function attachStep() {
  return within(proposalPanel().getByRole("listitem", { name: "Step 2: Attach the file" }));
}

async function attachShows(text: string | RegExp) {
  await within(await proposalPanel().findByRole("group", { name: "Attach result" })).findByText(text);
}

function attachResult() {
  return within(proposalPanel().getByRole("group", { name: "Attach result" }));
}

function notReady(): Response {
  return json(503, { Message: "The document is not yet available. Please try again later.", StatusCode: 503 });
}

describe("the attach step", () => {
  it("shows step 2 with the file, its size, its dependency, and the visible box ticked", async () => {
    await toValid();
    const step = attachStep();
    expect(step.getByText("The submission, to the new case")).toBeTruthy();
    expect(step.getByText(`File: ${FILE_NAME}`)).toBeTruthy();
    expect(step.getByText(`Size: ${SUBMISSION_TEXT.length} bytes`)).toBeTruthy();
    expect(step.getByText("Depends on step 1")).toBeTruthy();
    expect((step.getByLabelText("Visible to agents and clients") as HTMLInputElement).checked).toBe(true);
    expect((step.getByLabelText("Include step 2") as HTMLInputElement).checked).toBe(true);
    expect(proposalPanel().getByRole("button", { name: "Confirm 2 changes on dev" })).toBeTruthy();
  });

  it("Confirm makes the quote, uploads the file once, and attaches it to the new record once", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    expect(uploadCalls(api)).toHaveLength(1);
    expect(attachCalls(api)).toHaveLength(1);
    // The order: the quote, then the upload, then the attach.
    const order = api.calls.map((call) => call.url).filter((url) => [`${DEV}/quote/`, `${DEV}/fileuploads/upload`, `${DEV}/documents/`].includes(url));
    expect(order).toEqual([`${DEV}/quote/`, `${DEV}/fileuploads/upload`, `${DEV}/documents/`]);
    const upload = uploadCalls(api)[0]!;
    expect(upload.init.method).toBe("POST");
    expect(new Headers(upload.init.headers).get("file-name")).toBe(FILE_NAME);
    expect(await (upload.init.body as Blob).text()).toBe(SUBMISSION_TEXT);
    // The record id comes from the reply of step 1.
    expect(attachBody(api)).toEqual({ ...UPLOAD_IDS, caseRecordId: RECORD_ID, documentTemplateId: 0, visibleToAgentsAndClients: true });
    expect(attachResult().getByText("Visible to agents and clients.")).toBeTruthy();
  });

  it("sends visibleToAgentsAndClients false after the person unticks the box", async () => {
    const api = await toValid();
    fireEvent.click(attachStep().getByLabelText("Visible to agents and clients"));
    fireEvent.click(confirmButton()!);
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    expect(attachBody(api).visibleToAgentsAndClients).toBe(false);
    expect(attachResult().getByText("Not visible to agents and clients.")).toBeTruthy();
  });

  it("sends the attach again after a not-ready 503, then shows done", async () => {
    let tries = 0;
    const api = await toValid(routes({ attach: () => (++tries === 1 ? notReady() : json(200, documentReply())) }));
    fireEvent.click(confirmButton()!);
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    expect(attachCalls(api)).toHaveLength(2);
    expect(uploadCalls(api)).toHaveLength(1);
    expect(attachResult().getByText("Done")).toBeTruthy();
  });

  it("shows outcome unknown with the upload ids when the 503 lasts to the limit", async () => {
    const api = await toValid(routes({ attach: () => notReady() }));
    fireEvent.click(confirmButton()!);
    await attachShows("Outcome unknown");
    const { ATTACH_TRIES } = await import("../../client/documents");
    expect(attachCalls(api)).toHaveLength(ATTACH_TRIES);
    expect(attachResult().getByText(`Upload correlation id ${UPLOAD_IDS.correlationId}, message id ${UPLOAD_IDS.messageId}.`)).toBeTruthy();
    // Step 1 stays done.
    expect(result().getByText("Done")).toBeTruthy();
  });

  it("shows failed and sends no attach when the upload fails", async () => {
    const api = await toValid(routes({ upload: () => json(400, { title: "Synthetic upload refusal" }) }));
    fireEvent.click(confirmButton()!);
    await attachShows("Failed");
    expect(attachCalls(api)).toHaveLength(0);
    expect(result().getByText("Done")).toBeTruthy();
  });

  it("does not run when step 1 fails", async () => {
    const api = await toValid(routes({ quote: () => json(200, { validationErrors: [{ questionName: "PropertyType", errorMessage: "Synthetic" }] }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    await attachShows("Step 1 did not finish, so this step did not run.");
    expect(uploadCalls(api)).toHaveLength(0);
    expect(attachCalls(api)).toHaveLength(0);
  });

  it("sends one upload and one attach for a double click on Confirm", async () => {
    const api = await toValid();
    const button = confirmButton()!;
    fireEvent.click(button);
    fireEvent.click(button);
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    await settle();
    expect(quoteCalls(api)).toHaveLength(1);
    expect(uploadCalls(api)).toHaveLength(1);
    expect(attachCalls(api)).toHaveLength(1);
  });
});

const SHOW_WORK = "Show the facts, the decisions, and the check";

// Q2 and Q4 of slice 19, artboards S08 and S09.
describe("the page after the write", () => {
  const parts = () => proposalPanel().getAllByRole("heading", { level: 2 }).map(({ textContent }) => textContent);

  it("puts the result first and folds Action to one line that opens again", async () => {
    await toValid();
    expect(parts()).toEqual(["Action", "Change"]);
    expect(proposalPanel().queryByRole("button", { name: SHOW_WORK })).toBeNull();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect(parts()).toEqual(["Result", "Action", "Change"]);
    expect(proposalPanel().getByText(/^The check was Valid at .+, before Confirm\.$/)).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: "D1 PolicyholderType" })).toBeNull();
    const show = proposalPanel().getByRole("button", { name: SHOW_WORK });
    expect(show.getAttribute("aria-expanded")).toBe("false");
    expect(proposalPanel().getByRole("button", { name: "Remove the submission" })).toBeTruthy();
    fireEvent.click(show);
    expect(proposalPanel().getByRole("group", { name: "D1 PolicyholderType" })).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Hide the facts, the decisions, and the check" }));
    expect(proposalPanel().queryByRole("group", { name: "D1 PolicyholderType" })).toBeNull();
  });

  it("gives the focus to the result, because the Confirm button is gone", async () => {
    await toValid();
    confirmButton()!.focus();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect(document.activeElement?.textContent).toBe("Result");
  });

  it("does not move the focus from a control that has it", async () => {
    await toValid();
    fireEvent.click(confirmButton()!);
    const other = screen.getByRole("button", { name: "Open or find" });
    other.focus();
    await resultShows("Done");
    expect(document.activeElement).toBe(other);
  });

  it("puts the result of a failed quote first, and keeps Action open for the correction", async () => {
    await toValid(routes({ quote: () => json(200, { validationErrors: [{ questionName: "PropertyType", errorMessage: "Synthetic" }] }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    expect(parts()[0]).toBe("Result");
    expect(proposalPanel().queryByRole("button", { name: SHOW_WORK })).toBeNull();
    expect(proposalPanel().getByRole("group", { name: "D1 PolicyholderType" })).toBeTruthy();
  });

  it("names the person and the time of Confirm, and opens the new case on a press only", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect(result().getByText(/^Confirmed by Test Person at \d\d:\d\d.* on dev\. 2 of 2 changes were included\.$/)).toBeTruthy();
    const reads = () => api.calls.filter(({ url }) => new RegExp(`/cases/${CASE_ID}(/|\\?|$)|/cases/caserecords/\\?.*${CASE_ID}`).test(url)).length;
    const before = reads();
    fireEvent.click(result().getByRole("button", { name: `Open case ${CASE_ID}` }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(quoteCalls(api)).toHaveLength(1);
  });

  it("does not show a green banner when the attach failed", async () => {
    await toValid(routes({ upload: () => json(400, { title: "Synthetic upload refusal" }) }));
    fireEvent.click(confirmButton()!);
    await attachShows("Failed");
    const banner = result().getByRole("status");
    expect(banner.className).toContain("banner--warning");
    expect(banner.textContent).toContain("1 of 2 changes done on dev.");
    expect(banner.textContent).toContain("The attach failed, so no file is on the case.");
    expect(proposalPanel().queryByRole("button", { name: SHOW_WORK })).toBeNull();
  });

  it("masks each new place that can show client data", async () => {
    await toValid();
    expect(proposalPanel().getByRole("group", { name: "Who the quote is for" }).getAttribute("data-clarity-mask")).toBe("true");
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    for (const name of ["Quote result", "Attach result"]) expect((await proposalPanel().findByRole("group", { name })).getAttribute("data-clarity-mask")).toBe("true");
  });
});

describe("leaving out the attach", () => {
  it("does not change step 1, and sends no upload and no attach", async () => {
    const api = await toValid();
    const stepOne = proposalPanel().getByRole("listitem", { name: "Step 1: Create the quote" }).textContent;
    fireEvent.click(attachStep().getByLabelText("Include step 2"));
    expect(proposalPanel().getByRole("listitem", { name: "Step 1: Create the quote" }).textContent).toBe(stepOne);
    const button = proposalPanel().getByRole("button", { name: "Confirm 1 change on dev" });
    fireEvent.click(button);
    await resultShows("Done");
    await attachShows("You left out this step.");
    await settle();
    expect(uploadCalls(api)).toHaveLength(0);
    expect(attachCalls(api)).toHaveLength(0);
    // The quote body is the body of the Valid check, as with the attach included.
    const bodies = checkBodies(api);
    expect(quoteBody(api).answers).toEqual(bodies[bodies.length - 1]!.answers);
  });

  // Q9 of slice 19: a step has one switch before the result, and the state of the result after it.
  it("has one switch for each step, locks the switch and the visible box after Confirm, and then shows the result", async () => {
    let reply = () => {};
    const hold = new Promise<void>((resolve) => (reply = resolve));
    await toValid(routes({ quote: async () => (await hold, json(200, { caseRecord: caseRecord() })) }));
    const first = () => within(proposalPanel().getByRole("listitem", { name: "Step 1: Create the quote" }));
    const switches = () => [first().getByRole("checkbox"), attachStep().getByLabelText("Include step 2")] as HTMLInputElement[];
    expect(switches().map(({ checked, disabled }) => [checked, disabled])).toEqual([[true, true], [true, false]]);
    expect(attachStep().getAllByText("Included")).toHaveLength(1);
    fireEvent.click(confirmButton()!);
    await waitFor(() => expect(switches()[1]!.disabled).toBe(true));
    reply();
    await resultShows("Done");
    expect(first().getByText("Done")).toBeTruthy();
    expect(attachStep().queryByLabelText("Include step 2")).toBeNull();
    expect((attachStep().getByLabelText("Visible to agents and clients") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("the signed fileUrl", () => {
  it("reaches no part of the page, no browser storage, no log line, and no Worker call", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    await settle();
    expect(document.documentElement.outerHTML).not.toContain("SYNTHETIC-SIGNED-URL-SECRET");
    for (const storage of [localStorage, sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        expect(storage.getItem(storage.key(index)!) ?? "").not.toContain("SYNTHETIC-SIGNED-URL-SECRET");
      }
    }
    for (const spy of spies) {
      for (const args of spy.mock.calls) expect(JSON.stringify(args.map(String))).not.toContain("SYNTHETIC-SIGNED-URL-SECRET");
    }
    // The Worker gets neither the signed link nor the name of the file.
    for (const call of api.calls.filter((entry) => entry.url.startsWith("/"))) {
      expect(String(call.init.body ?? "")).not.toContain("SYNTHETIC-SIGNED-URL-SECRET");
      expect(String(call.init.body ?? "")).not.toContain(FILE_NAME);
      expect(call.url).not.toContain(FILE_NAME);
    }
  });
});

describe("pasted text", () => {
  it("uploads the text with the fixed name", async () => {
    const api = routes();
    await start(api);
    await openScheme();
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
    fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByLabelText("Submission text"), { target: { value: SUBMISSION_TEXT } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Use this text" }));
    await answerAll();
    const { PASTED_FILE_NAME } = await import("../../client/documents");
    expect(attachStep().getByText(`File: ${PASTED_FILE_NAME}`)).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await attachShows(/^File .* is on record/);
    expect(new Headers(uploadCalls(api)[0]!.init.headers).get("file-name")).toBe(PASTED_FILE_NAME);
  });
});

// Nic decided on 2026-11-27: a held quote also gets the attach, because the record exists.
describe("the attach after a held or an unclear quote", () => {
  it("attaches the file to the record of a held quote", async () => {
    const api = await toValid(routes({ quote: () => json(200, { caseRecord: caseRecord({ referred: true, totalPremium: 0 }) }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Held");
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    expect(uploadCalls(api)).toHaveLength(1);
    expect(attachCalls(api)).toHaveLength(1);
    expect(attachBody(api).caseRecordId).toBe(RECORD_ID);
  });

  it("does not attach when the quote has an unknown outcome", async () => {
    const api = await toValid(routes({ quote: () => json(500, {}) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Outcome unknown");
    await attachShows("Step 1 did not finish, so this step did not run.");
    expect(uploadCalls(api)).toHaveLength(0);
    expect(attachCalls(api)).toHaveLength(0);
  });
});

// Review O3: the chat reply says so when step 2 is not done.
function chatTexts(): string[] {
  return [...document.querySelectorAll(".message-bubble__text")].map((element) => element.textContent ?? "");
}

async function chatSays(line: string) {
  await waitFor(() => expect(chatTexts().some((text) => text.includes(line))).toBe(true));
}

describe("the chat reply after the run", () => {
  it.each<[string, Options, string]>([
    ["failed", { upload: () => json(400, { title: "Synthetic upload refusal" }) }, QUOTE_WRITE_TEXT.attachFailed],
    ["outcome unknown", { attach: () => json(500, {}) }, QUOTE_WRITE_TEXT.attachUnknown],
    ["not run", { quote: () => json(200, { validationErrors: [{ questionName: "PropertyType", errorMessage: "Synthetic" }] }) }, QUOTE_WRITE_TEXT.attachNotRun],
  ])("adds a fixed line when the attach is %s", async (_name, options, line) => {
    await toValid(routes(options));
    fireEvent.click(confirmButton()!);
    await proposalPanel().findByRole("group", { name: "Attach result" });
    await chatSays(line);
  });

  it("adds no attach line when the attach is done", async () => {
    await toValid();
    fireEvent.click(confirmButton()!);
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);
    await chatSays("Done. ");
    const lines = [QUOTE_WRITE_TEXT.attachFailed, QUOTE_WRITE_TEXT.attachUnknown, QUOTE_WRITE_TEXT.attachNotRun];
    expect(chatTexts().some((text) => lines.some((line) => text.includes(line)))).toBe(false);
  });

  it("adds the not-run line when the person left out the attach", async () => {
    await toValid();
    fireEvent.click(attachStep().getByLabelText("Include step 2"));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Confirm 1 change on dev" }));
    await attachShows("You left out this step.");
    await chatSays(QUOTE_WRITE_TEXT.attachNotRun);
  });
});

// Nic decided on 2026-11-27: the attach of a converted PDF or DOCX uploads the original file, not the converted text.
const PDF_NAME = "synthetic-broker.pdf";
// A synthetic PDF that pdf.js reads in the browser (slice 5 Task 18b).
const PDF_BYTES = presentationPdf();

async function dropFile(file: File) {
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
  fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

function pdfFile(): File {
  return new File([PDF_BYTES], PDF_NAME, { type: "application/pdf" });
}

describe("the attach of a converted file", () => {
  it("uploads the original PDF bytes under the original name, not the converted text", async () => {
    const api = routes();
    await start(api);
    await openScheme();
    await dropFile(pdfFile());
    await answerAll();
    expect(attachStep().getByText(`File: ${PDF_NAME}`)).toBeTruthy();
    expect(attachStep().getByText(`Size: ${Math.ceil(PDF_BYTES.length / 1024)} KB`)).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await attachShows(/^File .* is on record/);
    const upload = uploadCalls(api)[0]!;
    expect(new Headers(upload.init.headers).get("file-name")).toBe(PDF_NAME);
    const sent = new Uint8Array(await (upload.init.body as Blob).arrayBuffer());
    expect(sent).toEqual(PDF_BYTES);
    expect(await (upload.init.body as Blob).text()).not.toBe(SUBMISSION_TEXT);
  });

  it("keeps the file out of every Worker call, out of storage, and out of every log line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
    const api = routes();
    await start(api);
    await openScheme();
    await dropFile(pdfFile());
    await answerAll();
    fireEvent.click(confirmButton()!);
    await attachShows(/^File .* is on record/);
    await settle();
    const worker = api.calls.filter((call) => call.url.startsWith("/"));
    // pdf.js reads the PDF in the browser. The PDF never goes to the convert route (slice 5 Task 18b).
    expect(worker.filter((call) => call.url === "/apps/assist/api/convert")).toHaveLength(0);
    for (const call of worker) {
      expect(call.url).not.toContain(PDF_NAME);
      expect(JSON.stringify([...new Headers(call.init.headers).entries()])).not.toContain(PDF_NAME);
      // No other Worker call has a file body or the name.
      expect(call.init.body === undefined || typeof call.init.body === "string").toBe(true);
      expect(String(call.init.body ?? "")).not.toContain(PDF_NAME);
    }
    for (const storage of [localStorage, sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        expect(storage.getItem(storage.key(index)!) ?? "").not.toContain(PDF_NAME);
      }
    }
    for (const spy of spies) {
      for (const args of spy.mock.calls) {
        expect(args.some((arg) => arg instanceof Blob)).toBe(false);
        expect(JSON.stringify(args.map(String))).not.toContain(PDF_NAME);
      }
    }
  });

  it("drops the file on Remove: the next text submission uploads its own text", async () => {
    const api = routes();
    await start(api);
    await openScheme();
    await dropFile(pdfFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
    fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
    fireEvent.change(proposalPanel().getByLabelText("Submission file"), {
      target: { files: [new File([SUBMISSION_TEXT], FILE_NAME, { type: "text/markdown" })] },
    });
    await answerAll();
    fireEvent.click(confirmButton()!);
    await attachShows(/^File .* is on record/);
    const upload = uploadCalls(api)[0]!;
    expect(new Headers(upload.init.headers).get("file-name")).toBe(FILE_NAME);
    expect(await (upload.init.body as Blob).text()).toBe(SUBMISSION_TEXT);
  });

  it("still uploads the text of a .md drop under its name", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await attachShows(/^File .* is on record/);
    expect(await (uploadCalls(api)[0]!.init.body as Blob).text()).toBe(SUBMISSION_TEXT);
  });
});

// Slice 14 Task 11: each SchemeServe call of a submission has the job id in x-ss-correlationid. A call before the
// submission has none.
describe("the job id on the SchemeServe calls of a submission", () => {
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  // The path and the job id of each SchemeServe call from the call with the given index.
  function coreCalls(api: Api, from = 0) {
    return api.calls
      .slice(from)
      .filter((call) => call.url.startsWith(DEV))
      .map((call) => ({ path: new URL(call.url).pathname, id: new Headers(call.init.headers).get("x-ss-correlationid") }));
  }
  const ids = (calls: { id: string | null }[]) => [...new Set(calls.map((call) => call.id))];

  it("the form reads, the searches, the quote, the upload, the attach, and the read-back send one id, and the reads before the drop send none", async () => {
    const api = await start();
    await openScheme();
    const before = api.calls.length;
    await dropSubmission();
    await answerAll();
    const who = within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
    fireEvent.click(who.getByRole("button", { name: "Find an agent" }));
    fireEvent.click(who.getByRole("button", { name: "Search agents" }));
    await who.findByRole("button", { name: `Pick Synthetic Agent, agent ${AGENT_ID}` });
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    await attachShows(`File ${FILE_NAME} is on record ${RECORD_ID}, document ${DOCUMENT_ID}.`);

    const reads = coreCalls(api).slice(0, coreCalls(api).length - coreCalls(api, before).length);
    expect(reads.map((call) => call.path)).toEqual(expect.arrayContaining(["/users/self", "/schemes/", `/schemes/${SCHEME_ID}`]));
    expect(ids(reads)).toEqual([null]);

    const calls = coreCalls(api, before);
    expect(calls.map((call) => call.path)).toEqual(
      expect.arrayContaining([
        INITIALISE_PATH,
        `/questionsets/${QUESTION_SET_ID}`,
        CHECK_PATH,
        `/datalookups/${LOOKUP_ID}`,
        `/schemes/${SCHEME_ID}`,
        "/clients/",
        "/agents/",
        "/quote/",
        `/cases/caserecords/${RECORD_ID}/answers`,
        "/fileuploads/upload",
        "/documents/",
      ]),
    );
    expect(ids(calls)).toHaveLength(1);
    expect(calls[0]!.id).toMatch(GUID);
    // The Worker routes never get the header.
    expect(api.calls.filter((call) => call.url.startsWith("/") && new Headers(call.init.headers).has("x-ss-correlationid"))).toEqual([]);
  });

  it("a second submission has an id of its own, and a scheme search after Remove has none", async () => {
    const api = await toValid();
    const first = api.calls.length;
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    leaveWork();
    fireEvent.click(await proposalPanel().findByLabelText("Answer the required questions by hand"));
    fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [new File([SUBMISSION_TEXT], FILE_NAME)] } });
    await answerAll();
    const firstIds = ids(coreCalls({ ...api, calls: api.calls.slice(0, first) })).filter((id) => id !== null);
    const secondIds = ids(coreCalls(api, first));
    expect(firstIds).toHaveLength(1);
    expect(secondIds).toHaveLength(1);
    expect(secondIds[0]).toMatch(GUID);
    expect(secondIds[0]).not.toBe(firstIds[0]);

    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    leaveWork();
    await settle();
    const removed = api.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => expect(coreCalls(api, removed).map((call) => call.path)).toContain("/schemes/"));
    expect(ids(coreCalls(api, removed))).toEqual([null]);
  });
});

// Slice 14 Task 12: the job ends at the read-back of the quote.
describe("the summary of the job after Confirm", () => {
  const summaries = (api: Api) =>
    api.calls.filter((call) => call.url === "/apps/assist/api/usage").map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);

  it.each<[string, string, Options]>([
    ["Done", "confirmed", {}],
    ["Held", "confirmed", { quote: () => json(200, { caseRecord: caseRecord({ referred: true, totalPremium: 0 }) }) }],
    ["Failed", "failed", { quote: () => json(200, { validationErrors: [{ questionName: "PolicyholderType", errorMessage: "Synthetic message" }] }) }],
    ["Outcome unknown", "failed", { quote: () => json(500, {}) }],
    // The quote is made, so the record exists, also when Assist could not read its answers again.
    ["Done", "confirmed", { answers: () => json(500, {}) }],
  ])("%s gives one summary, %s, and Remove sends no second one", async (text, outcome, options) => {
    const api = await toValid(routes(options));
    expect(summaries(api)).toEqual([]);
    fireEvent.click(confirmButton()!);
    await resultShows(text);
    await waitFor(() => expect(summaries(api)).toHaveLength(1));
    // By hand, no model reads the submission, so the job has no event.
    expect(summaries(api)[0]).toMatchObject({ workflow: "ingestion", outcome, browserEvents: 0, browserInputKind: "markdown" });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(summaries(api)).toHaveLength(1);
  });

  it("the summary has the job id of the SchemeServe calls of the submission", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    await waitFor(() => expect(summaries(api)).toHaveLength(1));
    const calls = api.calls.filter((call) => call.url.startsWith(DEV)).map((call) => ({ url: call.url, id: new Headers(call.init.headers).get("x-ss-correlationid") }));
    const { jobId } = summaries(api)[0]!;
    expect(calls.filter((call) => call.url === `${DEV}/quote/`)).toEqual([{ url: `${DEV}/quote/`, id: jobId }]);
    expect([...new Set(calls.map((call) => call.id))]).toEqual([null, jobId]);
  });
});
