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

// Slice 5 Task 16: the adjustment. With an On Cover case open, the purpose "Adjustment" is offered. The check sends
// :initialise with quoteType=Adjustment and the case's answers over the defaults, then the changes (spec A13). The write
// sends the case id, the effective date, and only the changes. Confirm reads the new record back.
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
const NEW_RECORD_ID = 920002;
const CLIENT_ID = 700001;
const CASE_BROKER = "Synthetic Case Broker";
const DEFAULT_BROKER = "Synthetic Default Broker";
const FILE_NAME = "synthetic-change.md";

const FLATS = "the block is now 14 flats";
const SUM = "Buildings sum insured to increase to 2650000";
const ALARM = "The alarm is still bells only";
const FROM = "Please amend the policy from 1 December 2026";
const COVER_STARTED = "The cover started on 2026-10-01";
const SUBMISSION_TEXT = `${FROM}.\n${FLATS}.\n${SUM}.\n${ALARM}.\n${COVER_STARTED}.\n`;

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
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

// The reply of POST /quote/adjustment: the new record (QA/Models/CaseRecordCreation/CaseResponse.cs:17-38).
function newRecord(change: { referred?: boolean } = {}) {
  return {
    siteId: 1,
    agentId: 6,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: NEW_RECORD_ID,
    recordType: "Adjustment",
    recordStatus: "Quotation",
    inceptionDate: "2026-12-01T00:00:00",
    expiryDate: "2027-09-30T23:59:59",
    totalPremium: 40,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 5,
    currency: "GBP",
    referred: change.referred ?? false,
  };
}

// The reply of POST /documents/, in the shape of dev request 13 (DocumentsApi/Models/Document.cs:84-130).
function documentReply() {
  return {
    documentId: 830001,
    body: "",
    fileUrl: "https://synthetic-storage.invalid/archive/830001.md?sig=SYNTHETIC",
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
    storagePath: "synthetic/archive/830001.md",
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

const FACTS = [
  { id: "fact-1", topic: "submission", label: "Effective date", value: "2026-12-01", source: "submission", quote: FROM },
  { id: "fact-2", topic: "submission", label: "Flats", value: "14", source: "submission", quote: FLATS },
  { id: "fact-3", topic: "submission", label: "Buildings sum insured", value: "2650000", source: "submission", quote: SUM },
  { id: "fact-4", topic: "submission", label: "Alarm", value: "Bells only", source: "submission", quote: ALARM },
];

const DISPOSITIONS: Disposition[] = [
  { factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-12-01" },
  { factId: "fact-2", state: "mapped", destination: { kind: "question", name: "FlatCount" }, value: "14" },
  { factId: "fact-3", state: "mapped", destination: { kind: "cell", table: "MP", column: "BuildingSI", row: 0 }, value: "2650000" },
  { factId: "fact-4", state: "mapped", destination: { kind: "question", name: "AlarmType" }, value: "Bells only" },
];

// dateValue gives a date fact that repeats the start of the cover, with the quote that states it.
function act_(withDate: boolean, dateValue?: string): FetchHandler {
  return (_url, init) => {
    const body = JSON.parse(String(init.body)) as { task: string; context?: { pages: { pageId: string }[] } };
    const dated = dateValue === undefined ? FACTS : [{ ...FACTS[0]!, value: dateValue, quote: COVER_STARTED }, ...FACTS.slice(1)];
    const facts = withDate ? dated : FACTS.slice(1);
    if (body.task === "extract-facts") return json(200, { facts, dropped: [], model: GLM, durationMs: 1000, issues: [] });
    if (body.task === "map-submission") {
      const pageIds = (body.context?.pages ?? []).map((item) => item.pageId);
      const datedDispositions =
        dateValue === undefined ? DISPOSITIONS : [{ ...DISPOSITIONS[0]!, value: dateValue } as Disposition, ...DISPOSITIONS.slice(1)];
      const dispositions = withDate ? datedDispositions : DISPOSITIONS.slice(1);
      return json(200, { dispositions, dropped: [], pageIds, model: GLM, durationMs: 1000, issues: [] });
    }
    return json(400, { error: "bad_request", message: "x" });
  };
}

type Options = { status?: string; environment?: "dev" | "live"; adjust?: FetchHandler; withDate?: boolean; dateValue?: string };

function routes({ status = "On Cover", environment = "dev", adjust, withDate = true, dateValue }: Options = {}) {
  const base = environment === "live" ? LIVE : DEV;
  let sent: Answer[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: act_(withDate, dateValue),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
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
    [`${base}/quote/adjustment`]: (url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return adjust ? adjust(url, init) : json(200, { caseRecord: newRecord() });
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

// The open scheme, the On Cover case, an adjustment submission, and the check Valid.
async function toValid(api: Api = routes()) {
  await start(api);
  await openScheme();
  await openCase();
  await showDrop();
  fireEvent.click(purpose("Adjustment"));
  drop();
  await (await checkStatus()).findByText("Valid");
  return api;
}

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ });
}

function adjustCalls(api: Api, base = DEV) {
  return api.calls.filter((call) => call.url === `${base}/quote/adjustment`);
}

function checkBodies(api: Api): Body[] {
  return api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => JSON.parse(String(call.init.body)) as Body);
}

async function resultShows(text: string) {
  await within(await proposalPanel().findByRole("group", { name: "Adjustment result" })).findByText(text);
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

describe("the adjustment purpose", () => {
  it("is offered with an On Cover case of the open scheme open", async () => {
    await start(routes());
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Adjustment").disabled).toBe(false);
    expect(proposalPanel().getByText(`An adjustment of case ${CASE_ID}, from its latest record ${RECORD_ID}.`)).toBeTruthy();
  });

  it("is not offered for a case at another status, and the reason shows", async () => {
    await start(routes({ status: "Quotation" }));
    await openScheme();
    await openCase();
    await showDrop();
    expect(purpose("Adjustment").disabled).toBe(true);
    expect(proposalPanel().getByText(`Case ${CASE_ID} is at Quotation. An adjustment needs an On Cover case.`)).toBeTruthy();
  });

  it("is not offered with no case open, and the reason shows", async () => {
    await start(routes());
    await openScheme();
    await showDrop();
    expect(purpose("Adjustment").disabled).toBe(true);
    expect(proposalPanel().getByText("Open an On Cover case of this scheme first.")).toBeTruthy();
  });

  it("reads the defaults with quoteType=Adjustment", async () => {
    const api = await toValid();
    const reads = api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`));
    expect(reads).toHaveLength(1);
    expect(reads[0]!.url).toContain("quoteType=Adjustment");
  });
});

// Spec A13: the check body and the write body differ.
describe("the check body and the write body", () => {
  it("checks the case answers over the defaults, then the changes, and writes only the changes", async () => {
    const api = await toValid();
    const check = checkBodies(api).at(-1)!;
    const checked = new Map(check.answers.map((answer) => [answer.questionName, answer.value]));
    // The case answer, not the default, for an answer that does not change.
    expect(checked.get("BrokerName")).toBe(CASE_BROKER);
    expect(checked.get("AlarmType")).toBe("Bells only");
    // The changes over the case answers.
    expect(checked.get("FlatCount")).toBe("14");
    expect(checked.get("MP_BuildingSI_Row#0")).toBe("2650000");
    // No _Row<n> name, and no row count.
    expect([...checked.keys()].some((name) => /_Row\d/.test(name) || /_RowCount$/.test(name))).toBe(false);

    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const calls = adjustCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("POST");
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toEqual({
      caseId: CASE_ID,
      answers: [
        { questionName: "FlatCount", value: "14" },
        { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
      ],
      inceptionDate: "2026-12-01",
    });
  });
});

describe("the adjustment step", () => {
  it("shows only the changed answers, with before from the case", async () => {
    await toValid();
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" }));
    const table = within(step.getByRole("table", { name: "Answers that change" }));
    const flats = within(table.getByRole("row", { name: /FlatCount/ }));
    expect(flats.getByText("12")).toBeTruthy();
    expect(flats.getByText("14")).toBeTruthy();
    const sum = within(table.getByRole("row", { name: /MP_BuildingSI_Row#0/ }));
    expect(sum.getByText("2400000")).toBeTruthy();
    expect(sum.getByText("2650000")).toBeTruthy();
    expect(table.queryByRole("row", { name: /AlarmType/ })).toBeNull();
    expect(table.queryByRole("row", { name: /BrokerName/ })).toBeNull();
    // The client and agent picks are for new business only.
    expect(proposalPanel().queryByRole("group", { name: "Who the quote is for" })).toBeNull();
  });

  it("fills the effective date from the fact, and sends the date that the person sets", async () => {
    const api = await toValid();
    const date = proposalPanel().getByLabelText("Effective date") as HTMLInputElement;
    expect(date.value).toBe("2026-12-01");
    fireEvent.change(date, { target: { value: "2026-12-15" } });
    await waitFor(() => expect(confirmButton()).toBeTruthy());
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = JSON.parse(String(adjustCalls(api)[0]!.init.body)) as Record<string, unknown>;
    expect(body.inceptionDate).toBe("2026-12-15");
  });

  // Q8 of slice 19. The dates come from the latest record of the case.
  it("says if the effective date is in the period of the latest record, and a date outside it does not stop Confirm", async () => {
    await toValid();
    const period = () => proposalPanel().getByRole("status", { name: "Policy period" }).textContent;
    expect(period()).toBe("Policy period on the latest record: 2026-10-01 to 2027-09-30. The effective date is in this period.");
    const date = proposalPanel().getByLabelText("Effective date");
    fireEvent.change(date, { target: { value: "2027-10-01" } });
    expect(period()).toBe("Policy period on the latest record: 2026-10-01 to 2027-09-30. The effective date is not in this period.");
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(date, { target: { value: "" } });
    expect(period()).toBe("Policy period on the latest record: 2026-10-01 to 2027-09-30.");
  });

  // Q6, Q7, and Q8 of slice 19.
  it("shows the record before and after, the count of the answers that stay, and the question and the quote of each change", async () => {
    await toValid();
    const step = within(proposalPanel().getByRole("listitem", { name: "Step 1: Create the adjustment" }));
    expect(within(step.getByRole("group", { name: "Before" })).getByText(`Latest record: ${RECORD_ID}`)).toBeTruthy();
    const after = within(step.getByRole("group", { name: "After" }));
    expect(after.getByText("New record: adjustment, effective 2026-12-01")).toBeTruthy();
    expect(after.getByText("Answers that change: 2")).toBeTruthy();
    expect(after.getByText(/^Answers that stay as they are on the case: [1-9]/)).toBeTruthy();
    const table = step.getByRole("table", { name: "Answers that change" });
    expect(table.querySelectorAll("tbody .answer-cell__title")).toHaveLength(2);
    expect(table.querySelectorAll("tbody q")).toHaveLength(2);
  });

  it("leaves the date empty with no fact, and sends no inceptionDate", async () => {
    const api = await toValid(routes({ withDate: false }));
    const date = proposalPanel().getByLabelText("Effective date") as HTMLInputElement;
    expect(date.value).toBe("");
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = JSON.parse(String(adjustCalls(api)[0]!.init.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("inceptionDate");
  });

  // The latest record starts on 2026-10-01. A submission that repeats that date changes nothing, so it must not
  // back-date the adjustment. With no date, Core uses today once the cover has started (CRCS:403-405).
  it("leaves the date empty for a fact that repeats the start of the cover, and sends no inceptionDate", async () => {
    const api = await toValid(routes({ dateValue: "2026-10-01" }));
    const date = proposalPanel().getByLabelText("Effective date") as HTMLInputElement;
    expect(date.value).toBe("");
    expect(proposalPanel().getByText(/^No date in the submission\./)).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = JSON.parse(String(adjustCalls(api)[0]!.init.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("inceptionDate");
  });

  it("locks the date after Confirm", async () => {
    await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    expect((proposalPanel().getByLabelText("Effective date") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("Confirm", () => {
  it("reads the new record back and shows done", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const result = within(proposalPanel().getByRole("group", { name: "Adjustment result" }));
    expect(result.getByText(`The new record of case ${CASE_ID} is ${NEW_RECORD_ID}.`)).toBeTruthy();
    expect(result.getByText(`Its new record has the record id ${NEW_RECORD_ID}. To find the case, use the case id.`)).toBeTruthy();
    for (const chip of [`Case ${CASE_ID}`, "Quotation", "Not referred"]) expect(result.getByText(chip)).toBeTruthy();
    expect(result.getByText("Read-back: the record holds the 2 answers of the change with the same values.")).toBeTruthy();
    const reads = api.calls.filter((call) => call.url === `${DEV}/cases/caserecords/${NEW_RECORD_ID}/answers`);
    expect(reads).toHaveLength(1);
  });

  it("attaches the file to the new record, not the latest record", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    await within(await proposalPanel().findByRole("group", { name: "Attach result" })).findByText("Done");
    const attach = api.calls.filter((call) => call.url === `${DEV}/documents/`);
    expect(attach).toHaveLength(1);
    expect((JSON.parse(String(attach[0]!.init.body)) as { caseRecordId: number }).caseRecordId).toBe(NEW_RECORD_ID);
  });

  it("opens the case of a held quote with its button, writes nothing more, and puts the focus on the heading of the case", async () => {
    const api = await toValid(routes({ adjust: () => json(200, { caseRecord: newRecord({ referred: true }) }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Held");
    await within(await proposalPanel().findByRole("group", { name: "Attach result" })).findByText("Done");
    const writes = () => api.calls.filter((call) => (call.init.method ?? "GET") !== "GET").length;
    const before = writes();
    const button = proposalPanel().getByRole("button", { name: `Open case ${CASE_ID}` });
    act(() => button.focus());
    fireEvent.click(button);
    const heading = await proposalPanel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    await settle();
    expect(document.activeElement).toBe(heading);
    expect(writes()).toBe(before);
  });

  it("shows failed with Core's message for a refusal", async () => {
    await toValid(routes({ adjust: () => json(400, { title: "Case must be on cover.", status: 400 }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    const errors = within(proposalPanel().getByRole("list", { name: "Errors from the platform" }));
    expect(errors.getByText("Message from the platform")).toBeTruthy();
    expect(errors.getByText("Case must be on cover.")).toBeTruthy();
  });

  it("sends one POST for a double click on Confirm", async () => {
    const api = await toValid();
    const button = confirmButton()!;
    fireEvent.click(button);
    fireEvent.click(button);
    await resultShows("Done");
    await settle();
    expect(adjustCalls(api)).toHaveLength(1);
  });

  it("does not write on a typed yes", async () => {
    const api = await toValid();
    const composer = screen.getByRole("textbox", { name: /message/i });
    fireEvent.change(composer, { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(adjustCalls(api)).toHaveLength(0);
    expect(confirmButton()).toBeTruthy();
  });
});

describe("live", () => {
  it("shows the adjustment step with the email warning in a cookie session, and Confirm sends one write to live", async () => {
    const api = routes({ environment: "live" });
    await start(api, LIVE_HOST);
    await openScheme();
    await openCase();
    await showDrop();
    fireEvent.click(purpose("Adjustment"));
    drop();
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("listitem", { name: "Step 1: Create the adjustment" });
    const button = proposalPanel().getByRole("button", { name: "Confirm 2 changes on live" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(proposalPanel().queryByText("This session is read-only")).toBeNull();
    expect(proposalPanel().getByText("This is live. The change affects real customers.")).toBeTruthy();
    expect(proposalPanel().getByText(/On live the emails that the platform sends are real/)).toBeTruthy();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.liveCheck)).toBeNull();
    expect(proposalPanel().queryByText(INGEST_COLUMN_TEXT.noWrite)).toBeNull();
    expect(proposalPanel().queryByText("not available on live")).toBeNull();
    expect(adjustCalls(api, LIVE)).toHaveLength(0);
    fireEvent.click(button);
    await resultShows("Done");
    expect(adjustCalls(api, LIVE).map((call) => [call.init.method, call.url])).toEqual([["POST", "https://api.schemeserve.com/quote/adjustment"]]);
    // Step 2 attaches the file once, after the quote, also on live.
    const documents = "https://api.schemeserve.com/documents/";
    await waitFor(() => expect(api.calls.some((call) => call.url === documents)).toBe(true));
    await settle();
    const writes = api.calls.filter((call) => call.init.method === "POST" && ["https://api.schemeserve.com/quote/adjustment", documents].includes(call.url));
    expect(writes.map((call) => call.url)).toEqual(["https://api.schemeserve.com/quote/adjustment", documents]);
  });

  it("shows no proposal and sends no adjustment in an own session", async () => {
    const api = routes({ environment: "live" });
    await startOwnLive(api);
    await openScheme();
    await openCase();
    await showDrop();
    fireEvent.click(purpose("Adjustment"));
    drop();
    await (await checkStatus()).findByText("Valid");
    await settle();
    expect(proposalPanel().queryByRole("listitem", { name: "Step 1: Create the adjustment" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(adjustCalls(api, LIVE)).toHaveLength(0);
  });
});

describe("the email warning", () => {
  it("covers an adjustment, so labs and beta show it", () => {
    expect(EMAIL_OPERATIONS.has("quote.adjust")).toBe(true);
  });
});
