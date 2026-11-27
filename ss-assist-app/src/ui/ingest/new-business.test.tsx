// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { EMAIL_OPERATIONS } from "../Proposal";

// Slice 5 Task 14: the new business proposal. With the check Valid, part 3 shows the client and agent picks, one step
// that creates the quote, and Confirm. Confirm sends POST /quote/ once, then reads the answers and the referrals of the
// new record. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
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
// A rule of the scheme writes the broker name when the quote is made, so the record holds another value.
const RULE_BROKER = "Synthetic Broker From A Rule";
const DETAIL_ANSWER = "Synthetic rollover detail";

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

type Options = { quote?: FetchHandler; viaAgent?: boolean; environment?: "dev" | "live" };

function routes({ quote, viaAgent = true, environment = "dev" }: Options = {}) {
  const base = environment === "live" ? LIVE : DEV;
  let sent: Answer[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, schemePage([scheme(viaAgent)])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme(viaAgent)),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${base}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${base}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${base}/datalookups/${LOOKUP_ID}`]: () => json(200, lookupReply()),
    [`${base}/clients`]: () => json(200, clientPage()),
    [`${base}/agents`]: () => json(200, agentPage()),
    [`${base}/quote/`]: (url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return quote ? quote(url, init) : json(200, { caseRecord: caseRecord() });
    },
    [`${base}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, storedAnswers(sent)),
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

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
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

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: "Confirm 1 change on dev" });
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
    expect(who.getByText("None picked. The platform creates the client from the answers.")).toBeTruthy();
    expect(who.getByText("This scheme sells through agents.")).toBeTruthy();
    expect(who.getByText("None picked. The platform uses your account as the agent.")).toBeTruthy();
    const step = within(await proposalPanel().findByRole("listitem", { name: "Step 1: Create the quote" }));
    expect(step.getByText("New business quote with 6 answers")).toBeTruthy();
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
  });

  it("does not say that the scheme sells through agents when it does not", async () => {
    await toValid(routes({ viaAgent: false }));
    expect(proposalPanel().queryByText("This scheme sells through agents.")).toBeNull();
    expect(proposalPanel().getByText("None picked. The platform uses your account as the agent.")).toBeTruthy();
  });

  it("Confirm, then done with the read-back of the draft answers only", async () => {
    const api = await toValid();
    fireEvent.click(confirmButton()!);
    await resultShows("Done");
    const body = quoteBody(api);
    expect(body.schemeId).toBe(SCHEME_ID);
    expect(Object.keys(body)).toEqual(["schemeId", "answers"]);
    expect(body.answers.find((answer) => answer.questionName === "PolicyholderType")?.value).toBe("Company");
    expect(result().getByText(`Case ${CASE_ID}, record ${RECORD_ID}, at Quotation.`)).toBeTruthy();
    expect(result().getByText("Total premium 512.50 GBP")).toBeTruthy();
    // The broker name came back changed by a rule. It is a default, not a draft answer, so it is not a difference.
    expect(result().getByText("Read-back: the record holds the 3 answers of the draft with the same values.")).toBeTruthy();
    expect(proposalPanel().queryByRole("table", { name: "Read-back differences" })).toBeNull();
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
    const table = within(await proposalPanel().findByRole("table", { name: "Read-back differences" }));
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
  });

  it("Confirm, then failed with each validationErrors entry", async () => {
    const errors = [
      { questionName: "PolicyholderType", errorMessage: "Synthetic message one" },
      { questionName: "PropertyType", errorMessage: "Synthetic message two" },
    ];
    const api = await toValid(routes({ quote: () => json(200, { validationErrors: errors }) }));
    fireEvent.click(confirmButton()!);
    await resultShows("Failed");
    const list = within(result().getByRole("list", { name: "Errors from the platform" }));
    expect(list.getByText("PolicyholderType: Synthetic message one")).toBeTruthy();
    expect(list.getByText("PropertyType: Synthetic message two")).toBeTruthy();
    // No record, so Assist reads nothing again.
    expect(api.calls.some((call) => call.url.includes("/cases/caserecords/"))).toBe(false);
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
    await who.findByText("None picked. The platform creates the client from the answers.");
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
  it("shows no proposal and sends no quote", async () => {
    const api = routes({ environment: "live" });
    await start(api, "acme.schemeserve.com");
    await openScheme();
    await dropSubmission();
    await answerAll();
    await settle();
    expect(proposalPanel().queryByRole("group", { name: "Who the quote is for" })).toBeNull();
    expect(proposalPanel().queryByRole("listitem", { name: "Step 1: Create the quote" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(quoteCalls(api, LIVE)).toHaveLength(0);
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
