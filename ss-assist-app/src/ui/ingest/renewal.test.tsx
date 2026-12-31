// @vitest-environment jsdom
import { listCases } from "../../../test/find";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { ownLiveSession } from "../../../test/live-sessions";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import type { Disposition } from "../../domain/ingest/facts";
import { App } from "../App";
import { LoopWorkspace } from "../LoopWorkspace";
import { EMAIL_OPERATIONS } from "../../jobs/email-warning";
import { INGEST_COLUMN_TEXT } from "./IngestColumn";

// The attach waits ATTACH_WAIT_MS after a not-ready 503. The tests do not wait.
vi.mock("../../client/documents", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/documents")>()), ATTACH_WAIT_MS: 0 }));

// Slice 5 Task 17: the renewal. With an On Cover case open on a renewable scheme, the purpose "Renewal" is offered. The
// check sends :initialise with quoteType=Renewal and the case's answers over the defaults, then the changes. The write
// sends the case id and only the changes, with no date: Core starts the renewal on the renewal date of the case
// (QA/BLL/CaseRecordCreationService.cs:421). Confirm reads the new record back. A scheme that is not renewable gives the
// reason of artboard S11.
// Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const LIVE_HOST = "acme.schemeserve.com";
const GLM = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const CASE_ID = 910001;
const RECORD_ID = 920001;
const NEW_RECORD_ID = 920003;
const CLIENT_ID = 700001;
const CASE_BROKER = "Synthetic Case Broker";
const DEFAULT_BROKER = "Synthetic Default Broker";
const FILE_NAME = "synthetic-renewal.md";

const FLATS = "the block now has 14 flats";
const SUM = "Buildings sum insured at renewal 2650000";
const ALARM = "The alarm is still bells only";
const FROM = "Renewal from 1 October 2027";
const SUBMISSION_TEXT = `${FROM}.\n${FLATS}.\n${SUM}.\n${ALARM}.\n`;

const CONDITIONS = "A renewal needs a renewable scheme and an On Cover case.";

// renewable is the scheme's Renewable flag (SchemesApi/Models/Schemes/Scheme.cs:75). Null leaves it out.
function scheme(renewable: boolean | null) {
  const record: Record<string, unknown> = {
    schemeId: SCHEME_ID,
    name: SCHEME_NAME,
    description: "Test only",
    lcid: 2057,
    currencyCode: "GBP",
    masterAccountId: 7,
    insurers: [],
    viaAgent: false,
  };
  if (renewable !== null) record.renewable = renewable;
  return record;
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
    quoteType: "Renewal",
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

// GET /cases/caserecords/{id}, in the shape that slice 4 reads.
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

// The reply of POST /quote/renewal: the new record (QA/Models/CaseRecordCreation/CaseResponse.cs:17-38).
function newRecord() {
  return {
    siteId: 1,
    agentId: 6,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: NEW_RECORD_ID,
    recordType: "Renewal",
    recordStatus: "Quotation",
    inceptionDate: "2027-10-01T00:00:00",
    expiryDate: "2028-09-30T23:59:59",
    totalPremium: 1300,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 120,
    currency: "GBP",
    referred: false,
  };
}

// The reply of POST /documents/, in the shape of dev request 13 (DocumentsApi/Models/Document.cs:84-130).
function documentReply() {
  return {
    documentId: 830002,
    body: "",
    fileUrl: "https://synthetic-storage.invalid/archive/830002.md?sig=SYNTHETIC",
    type: "File",
    emailed: false,
    visibleToSubAccount: true,
    fileName: FILE_NAME,
    documentTemplateId: 0,
    claimId: null,
    attachmentSortOrder: 0,
    history: 0,
    fileExtension: "md",
    fileLocationAccountId: null,
    fileSizeInBytes: SUBMISSION_TEXT.length,
    caseId: CASE_ID,
    caseRecordId: NEW_RECORD_ID,
    generatedAtStatus: null,
    accountId: 7,
    masterAccountId: 7,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    storagePath: "synthetic/archive/830002.md",
  };
}

type Answer = { questionName: string; value: string };
type Body = { answers: Answer[]; quoteType?: string };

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

const FACTS = [
  { id: "fact-1", topic: "submission", label: "Renewal date", value: "2027-10-01", source: "submission", quote: FROM },
  { id: "fact-2", topic: "submission", label: "Flats", value: "14", source: "submission", quote: FLATS },
  { id: "fact-3", topic: "submission", label: "Buildings sum insured", value: "2650000", source: "submission", quote: SUM },
  { id: "fact-4", topic: "submission", label: "Alarm", value: "Bells only", source: "submission", quote: ALARM },
];

const DISPOSITIONS: Disposition[] = [
  { factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2027-10-01" },
  { factId: "fact-2", state: "mapped", destination: { kind: "question", name: "FlatCount" }, value: "14" },
  { factId: "fact-3", state: "mapped", destination: { kind: "cell", table: "MP", column: "BuildingSI", row: 0 }, value: "2650000" },
  { factId: "fact-4", state: "mapped", destination: { kind: "question", name: "AlarmType" }, value: "Bells only" },
];

const actHandler: FetchHandler = (_url, init) => {
  const body = JSON.parse(String(init.body)) as { task: string; context?: { pages: { pageId: string }[] } };
  if (body.task === "extract-facts") return json(200, { facts: FACTS, dropped: [], model: GLM, durationMs: 1000, issues: [] });
  if (body.task === "map-submission") {
    const pageIds = (body.context?.pages ?? []).map((item) => item.pageId);
    return json(200, { dispositions: DISPOSITIONS, dropped: [], pageIds, model: GLM, durationMs: 1000, issues: [] });
  }
  return json(400, { error: "bad_request", message: "x" });
};

type Options = { status?: string; environment?: "dev" | "live"; renewal?: FetchHandler; renewable?: boolean | null };

function routes({ status = "On Cover", environment = "dev", renewal, renewable = true }: Options = {}) {
  const base = environment === "live" ? LIVE : DEV;
  let sent: Answer[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: actHandler,
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, schemePage([scheme(renewable)])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme(renewable)),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${base}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${base}/cases/caserecords/`]: () => json(200, recordList(status)),
    [`${base}/cases/caserecords/${RECORD_ID}`]: () => json(200, latestRecord(status)),
    [`${base}/cases/${CASE_ID}/history`]: () => json(200, history(status)),
    [`${base}/cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
    [`${base}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, caseAnswers()),
    [`${base}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "SYN-1", name: "Synthetic Lettings Ltd", badClient: false }),
    [`${base}/quote/renewal`]: (url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return renewal ? renewal(url, init) : json(200, { caseRecord: newRecord() });
    },
    // The new record holds the case answers with the changes over them.
    [`${base}/cases/caserecords/${NEW_RECORD_ID}/answers`]: () => {
      const stored = new Map(caseAnswers().map((answer) => [answer.questionName, answer.value]));
      for (const answer of sent) stored.set(answer.questionName, answer.value);
      return json(200, [...stored].map(([questionName, value]) => ({ questionName, value })));
    },
    [`${base}/cases/caserecords/${NEW_RECORD_ID}/referrals`]: () => json(200, []),
    [`${base}/fileuploads/upload`]: () => json(202, { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b" }),
    [`${base}/documents/`]: () => json(200, documentReply()),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

async function start(api: Api, hostname = PAGE.hostname) {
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

async function openCase() {
  listCases();
  fireEvent.click(screen.getByRole("button", { name: "Case id" }));
  fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
  fireEvent.click(screen.getByRole("button", { name: "Open case" }));
  await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
}

async function showDrop() {
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
}

function purpose(name: string) {
  return proposalPanel().getByRole("button", { name }) as HTMLButtonElement;
}

function drop() {
  const file = new File([SUBMISSION_TEXT], FILE_NAME, { type: "text/markdown" });
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

// The open renewable scheme, the On Cover case, a renewal submission, and the check Valid.
async function toValid(api: Api = routes()) {
  await start(api);
  await openScheme();
  await openCase();
  await showDrop();
  fireEvent.click(purpose("Renewal"));
  drop();
  await (await checkStatus()).findByText("Valid");
  return api;
}

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ });
}

function renewalCalls(api: Api, base = DEV) {
  return api.calls.filter((call) => call.url === `${base}/quote/renewal`);
}

function checkBodies(api: Api): Body[] {
  return api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => JSON.parse(String(call.init.body)) as Body);
}

async function resultShows(text: string) {
  await within(await proposalPanel().findByRole("group", { name: "Renewal result" })).findByText(text);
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

describe("the renewal purpose", () => {
  it("is offered with an On Cover case open on a renewable scheme", async () => {
    await start(routes());
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(false);
    expect(proposalPanel().getByText(`A renewal of case ${CASE_ID}, from its latest record ${RECORD_ID}.`)).toBeTruthy();
  });

  // Artboard S11. CreateRenewal refuses a scheme that is not renewable (QA/BLL/CaseRecordCreationService.cs:249-252).
  it("is not offered on a scheme with renewable false, and the reason names the two conditions", async () => {
    const api = await start(routes({ renewable: false }));
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(true);
    expect(purpose("Renewal").getAttribute("aria-disabled")).toBe("true");
    expect(proposalPanel().getByText(`This scheme is not renewable. ${CONDITIONS}`)).toBeTruthy();
    // A click on the button that is off does nothing, and a drop goes on as new business.
    fireEvent.click(purpose("Renewal"));
    drop();
    await (await checkStatus()).findByText("Valid");
    expect(api.calls.some((call) => call.url.includes("quoteType=Renewal"))).toBe(false);
    expect(proposalPanel().queryByRole("listitem", { name: "Step 1: Create the renewal" })).toBeNull();
  });

  it("gives the reason of a scheme with renewable false also with no case open", async () => {
    await start(routes({ renewable: false }));
    await openScheme();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(true);
    expect(proposalPanel().getByText(`This scheme is not renewable. ${CONDITIONS}`)).toBeTruthy();
  });

  it("is not offered for a case at another status, and the reason shows", async () => {
    await start(routes({ status: "Quotation" }));
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(true);
    expect(proposalPanel().getByText(`Case ${CASE_ID} is at Quotation. ${CONDITIONS}`)).toBeTruthy();
  });

  it("is not offered with no case open, and the reason shows", async () => {
    await start(routes());
    await openScheme();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(true);
    expect(proposalPanel().getByText(`Open an On Cover case of this scheme first. ${CONDITIONS}`)).toBeTruthy();
  });

  it("is not offered when the scheme record has no renewable flag", async () => {
    await start(routes({ renewable: null }));
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Renewal").disabled).toBe(true);
    expect(proposalPanel().getByText(`Assist could not read whether this scheme is renewable. ${CONDITIONS}`)).toBeTruthy();
  });

  it("reads the defaults and checks with quoteType=Renewal", async () => {
    const api = await toValid();
    const reads = api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`));
    expect(reads).toHaveLength(1);
    expect(reads[0]!.url).toContain("quoteType=Renewal");
    expect(checkBodies(api).at(-1)!.quoteType).toBe("Renewal");
  });
});

describe("the check body and the write body", () => {
  it("checks the case answers over the defaults, then the changes, and writes the case id and only the changes", async () => {
    const api = await toValid();
    const check = checkBodies(api).at(-1)!;
    const checked = new Map(check.answers.map((answer) => [answer.questionName, answer.value]));
    expect(checked.get("BrokerName")).toBe(CASE_BROKER);
    expect(checked.get("AlarmType")).toBe("Bells only");
    expect(checked.get("FlatCount")).toBe("14");
    expect(checked.get("MP_BuildingSI_Row#0")).toBe("2650000");

    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const calls = renewalCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("POST");
    // RenewalRequest has CaseId only (QA/Models/CaseRecordCreation/RenewalRequest.cs:11-14). No date goes in the body.
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toEqual({
      caseId: CASE_ID,
      answers: [
        { questionName: "FlatCount", value: "14" },
        { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
      ],
    });
  });
});

describe("the renewal step", () => {
  it("shows only the changed answers, with before from the case, and no date control", async () => {
    await toValid();
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the renewal" }));
    const table = within(step.getByRole("table", { name: "Answers that change" }));
    const flats = within(table.getByRole("row", { name: /FlatCount/ }));
    expect(flats.getByText("12")).toBeTruthy();
    expect(flats.getByText("14")).toBeTruthy();
    expect(table.queryByRole("row", { name: /AlarmType/ })).toBeNull();
    expect(step.getByText("The platform starts the renewal on the renewal date of the case.")).toBeTruthy();
    expect(proposalPanel().queryByLabelText("Effective date")).toBeNull();
    expect(proposalPanel().queryByRole("group", { name: "Who the quote is for" })).toBeNull();
  });
});

describe("Confirm", () => {
  it("sends the renewal and reads the new record back", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const result = within(proposalPanel().getByRole("group", { name: "Renewal result" }));
    expect(result.getByText(`The new record of case ${CASE_ID} is ${NEW_RECORD_ID}.`)).toBeTruthy();
    expect(result.getByText("Read-back: the record holds the 2 answers of the change with the same values.")).toBeTruthy();
    const reads = api.calls.filter((call) => call.url === `${DEV}/cases/caserecords/${NEW_RECORD_ID}/answers`);
    expect(reads).toHaveLength(1);
  });

  it("attaches the file to the new record of the renewal", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    await within(await proposalPanel().findByRole("group", { name: "Attach result" })).findByText("Done");
    const attach = api.calls.filter((call) => call.url === `${DEV}/documents/`);
    expect(attach).toHaveLength(1);
    expect((JSON.parse(String(attach[0]!.init.body)) as { caseRecordId: number }).caseRecordId).toBe(NEW_RECORD_ID);
  });

  // CreateRenewal refuses a record that is not On Cover before it starts the renewal record
  // (QA/BLL/CaseRecordCreationService.cs:255-260, :475).
  it("shows Core's refusal as failed, with the text of a refusal before the record", async () => {
    const api = await toValid(routes({ renewal: () => json(400, { title: "Case record must be on cover.", status: 400 }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    expect(proposalPanel().getByText("SchemeServe refused the renewal. The reply status was 400. It did not change the case.")).toBeTruthy();
    expect(within(proposalPanel().getByRole("list", { name: "Errors from the platform" })).getByText("Case record must be on cover.")).toBeTruthy();
    expect(renewalCalls(api)).toHaveLength(1);
    expect(api.calls.some((call) => call.url === `${DEV}/documents/`)).toBe(false);
  });

  it("sends one POST for a double click on Confirm", async () => {
    const api = await toValid();
    const button = confirmButton()!;
    fireEvent.click(button);
    fireEvent.click(button);
    await resultShows("Done");
    await settle();
    expect(renewalCalls(api)).toHaveLength(1);
  });

  it("does not write on a typed yes", async () => {
    const api = await toValid();
    const composer = screen.getByRole("textbox", { name: /message/i });
    fireEvent.change(composer, { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(renewalCalls(api)).toHaveLength(0);
    expect(confirmButton()).toBeTruthy();
  });
});

describe("live", () => {
  it("shows the renewal step with the email warning in a cookie session, and Confirm sends one write to live", async () => {
    const api = routes({ environment: "live" });
    await start(api, LIVE_HOST);
    await openScheme();
    await openCase();
    await showDrop();
    fireEvent.click(purpose("Renewal"));
    drop();
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the renewal" });
    const button = proposalPanel().getByRole("button", { name: "Confirm 2 changes on live" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(proposalPanel().queryByText("This session is read-only")).toBeNull();
    expect(proposalPanel().getByText("This is live. The change affects real customers.")).toBeTruthy();
    expect(proposalPanel().getByText(/On live the emails that the platform sends are real/)).toBeTruthy();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.liveCheck)).toBeNull();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.noWrite)).toBeNull();
    expect(proposalPanel().queryByText("not available on live")).toBeNull();
    expect(renewalCalls(api, LIVE)).toHaveLength(0);
    fireEvent.click(button);
    await resultShows("Done");
    expect(renewalCalls(api, LIVE).map((call) => [call.init.method, call.url])).toEqual([["POST", "https://api.schemeserve.com/quote/renewal"]]);
    // Step 2 attaches the file once, after the quote, also on live.
    const documents = "https://api.schemeserve.com/documents/";
    await waitFor(() => expect(api.calls.some((call) => call.url === documents)).toBe(true));
    await settle();
    const writes = api.calls.filter((call) => call.init.method === "POST" && ["https://api.schemeserve.com/quote/renewal", documents].includes(call.url));
    expect(writes.map((call) => call.url)).toEqual(["https://api.schemeserve.com/quote/renewal", documents]);
  });

  it("shows no proposal and sends no renewal in an own session", async () => {
    const api = routes({ environment: "live" });
    await startOwnLive(api);
    await openScheme();
    await openCase();
    await showDrop();
    fireEvent.click(purpose("Renewal"));
    drop();
    await (await checkStatus()).findByText("Valid");
    await settle();
    expect(proposalPanel().queryByRole("listitem", { name: "Step 1: Create the renewal" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(renewalCalls(api, LIVE)).toHaveLength(0);
  });
});

describe("the email warning", () => {
  it("covers a renewal, so labs and beta show it", () => {
    expect(EMAIL_OPERATIONS.has("quote.renew")).toBe(true);
  });
});
