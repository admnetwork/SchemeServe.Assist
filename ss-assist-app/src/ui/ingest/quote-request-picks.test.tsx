// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SESSION_ENDED_MESSAGE } from "../../client/cookie-session";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";

// Slice 5 Task 23: a new business quote request with ClientId or AgentId. Assist reads the client and the agent once,
// and fills the picks. A failed read gives a note, and no id goes in the body. Synthetic data only. No value comes from
// inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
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
const AGENT_NAME = "Synthetic Agent";
const INSURED = "Synthetic Holdings Ltd";
const DEFAULT_BROKER = "Synthetic Default Broker";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: true };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// One Agent of GET /agents/{id} (AgentsApi/Models/Agent.cs:87-97). Synthetic.
function agentReply() {
  return { agentId: AGENT_ID, masterAccountId: 7, accountRef: "AG-1", name: AGENT_NAME, insurer: "", badBroker: false, sendAgentStatementsTo: null };
}

// One Client of GET /clients/{id} (ClientsApi/Models/Client.cs:68-72). Synthetic.
function clientReply(fields: Record<string, unknown> = {}) {
  return { clientId: CLIENT_ID, clientRef: "CL-1", name: INSURED, title: null, firstname: null, surname: null, badClient: false, ...fields };
}

// A handler that answers only when the test calls release. With no call, the read never ends.
function deferred() {
  let release: (response: Response) => void = () => {};
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { handler: (() => answer) as FetchHandler, release: (response: Response) => release(response) };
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
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: { Page1: { isVisible: true, isValid: valid } }, questions };
}

function caseRecord() {
  return {
    siteId: 1,
    agentId: 7,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: RECORD_ID,
    recordType: "First Premium",
    recordStatus: "Quotation",
    inceptionDate: "2026-12-08T00:00:00",
    expiryDate: "2027-12-07T23:59:59",
    totalPremium: 512.5,
    policyFee: 25,
    commissionToAgent: 0,
    tax: 59,
    currency: "GBP",
    referred: false,
  };
}

function routes(overrides: Record<string, FetchHandler> = {}) {
  let sent: Answer[] = [];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, questionSet()),
    [`${DEV}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${DEV}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${DEV}/datalookups/${LOOKUP_ID}`]: () => json(200, { dataLookupId: LOOKUP_ID, rowCount: 1, rows: [{ items: ["Residential - Flat", "R"] }] }),
    [`${DEV}/clients/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 0, items: [] }),
    [`${DEV}/agents/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 0, items: [] }),
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, clientReply()),
    [`${DEV}/quote/`]: (_url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return json(200, { caseRecord: caseRecord() });
    },
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, sent),
    [`${DEV}/cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
    [`${DEV}/agents/${AGENT_ID}`]: () => json(200, agentReply()),
    ...overrides,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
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

function reads(api: Api, path: string) {
  return api.calls.filter((call) => call.url === `${DEV}${path}`);
}

async function confirmBody(api: Api): Promise<Record<string, unknown>> {
  await waitFor(() => expect(confirmButton()).toBeTruthy());
  fireEvent.click(confirmButton()!);
  await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
  const quotes = api.calls.filter((call) => call.url === `${DEV}/quote/`);
  expect(quotes).toHaveLength(1);
  return JSON.parse(String(quotes[0]!.init.body)) as Record<string, unknown>;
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

describe("the ClientId of a quote request", () => {
  it("fills the client picker with the client that exists, and sends its clientId", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`${INSURED}, client ${CLIENT_ID}`)).toBeTruthy();
    expect(who().getByText("The platform updates this client from the answers.")).toBeTruthy();
    const body = await confirmBody(api);
    expect(body.clientId).toBe(CLIENT_ID);
    expect("agentId" in body).toBe(false);
  });

  it("reads the client once, and accepts a ClientId given as a string of digits", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: String(CLIENT_ID) }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${INSURED}, client ${CLIENT_ID}`);
    expect(reads(api, `/clients/${CLIENT_ID}`)).toHaveLength(1);
  });

  it("says that a ClientId that gives 404 does not exist, and sends no clientId", async () => {
    const api = routes({ [`${DEV}/clients/${CLIENT_ID}`]: () => json(404, {}) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`Client ${CLIENT_ID} does not exist on dev, or you cannot see it. Assist left it out.`)).toBeTruthy();
    const body = await confirmBody(api);
    expect("clientId" in body).toBe(false);
  });

  it("says that Assist could not read the client on another failure, and sends no clientId", async () => {
    const api = routes({ [`${DEV}/clients/${CLIENT_ID}`]: () => json(500, {}) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`Assist could not read client ${CLIENT_ID}, so Assist left it out. SchemeServe returned status 500.`)).toBeTruthy();
    const body = await confirmBody(api);
    expect("clientId" in body).toBe(false);
  });

  it("lets the person clear the client, and then sends no clientId", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${INSURED}, client ${CLIENT_ID}`);
    fireEvent.click(who().getByRole("button", { name: "Remove the client" }));
    const body = await confirmBody(api);
    expect("clientId" in body).toBe(false);
  });

  it("ends the session when the read of the client answers 401", async () => {
    const api = routes({ [`${DEV}/clients/${CLIENT_ID}`]: () => json(401, {}) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
  });

  it("reads no client for a body with no ClientId", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect(confirmButton()).toBeTruthy());
    expect(reads(api, `/clients/${CLIENT_ID}`)).toHaveLength(0);
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/agents/${AGENT_ID}`))).toHaveLength(0);
  });
});

describe("the AgentId of a quote request", () => {
  it("fills the agent picker with the agent that exists, and sends its agentId", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`${AGENT_NAME}, agent ${AGENT_ID}`)).toBeTruthy();
    const body = await confirmBody(api);
    expect(body.agentId).toBe(AGENT_ID);
    expect(reads(api, `/agents/${AGENT_ID}`)).toHaveLength(1);
  });

  it("sends no agentId after the person clears the agent", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${AGENT_NAME}, agent ${AGENT_ID}`);
    fireEvent.click(who().getByRole("button", { name: "Remove the agent" }));
    expect(who().getByText("None picked. The platform uses your account as the agent.")).toBeTruthy();
    const body = await confirmBody(api);
    expect("agentId" in body).toBe(false);
  });

  it("says that an AgentId that gives 404 does not exist, and sends no agentId", async () => {
    const api = routes({ [`${DEV}/agents/${AGENT_ID}`]: () => json(404, {}) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`Agent ${AGENT_ID} does not exist on dev, or you cannot see it. Assist left it out.`)).toBeTruthy();
    const body = await confirmBody(api);
    expect("agentId" in body).toBe(false);
  });

  it("says that Assist could not read the agent when the reply does not parse, and sends no agentId", async () => {
    const api = routes({ [`${DEV}/agents/${AGENT_ID}`]: () => json(200, { name: "No id" }) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`Assist could not read agent ${AGENT_ID}, so Assist left it out. The answer is not JSON that Assist can read.`)).toBeTruthy();
    const body = await confirmBody(api);
    expect("agentId" in body).toBe(false);
  });
});

describe("the picks of a quote request after the review of Task 23", () => {
  it("shows the bad client mark on a client that the ClientId picks", async () => {
    const api = routes({ [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, clientReply({ badClient: true })) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${INSURED}, client ${CLIENT_ID}`);
    expect(within(who().getByRole("group", { name: "Client" })).getByText("Marked as a bad client")).toBeTruthy();
  });

  it("shows no bad client mark on a client that is not marked", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${INSURED}, client ${CLIENT_ID}`);
    expect(who().queryByText("Marked as a bad client")).toBeNull();
  });

  it("shows the bad broker mark on an agent that the AgentId picks", async () => {
    const api = routes({ [`${DEV}/agents/${AGENT_ID}`]: () => json(200, { ...agentReply(), badBroker: true }) });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`${AGENT_NAME}, agent ${AGENT_ID}`);
    expect(within(who().getByRole("group", { name: "Agent" })).getByText("Marked as a bad broker")).toBeTruthy();
  });

  it("lets the person leave out a client read that does not end, and then shows the proposal with no clientId", async () => {
    const read = deferred();
    const api = routes({ [`${DEV}/clients/${CLIENT_ID}`]: read.handler });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    expect(await who().findByText(`Assist reads client ${CLIENT_ID} of the quote request.`)).toBeTruthy();
    expect(confirmButton()).toBeNull();
    fireEvent.click(who().getByRole("button", { name: `Leave out client ${CLIENT_ID}` }));
    expect(who().queryByText(`Assist reads client ${CLIENT_ID} of the quote request.`)).toBeNull();
    // The read ends after Leave out. Assist does not use it. The read-back after the quote reads the same path.
    read.release(json(200, clientReply()));
    await settle();
    expect(who().queryByText(`${INSURED}, client ${CLIENT_ID}`)).toBeNull();
    const body = await confirmBody(api);
    expect("clientId" in body).toBe(false);
  });

  it("lets the person leave out an agent read that does not end, and then sends no agentId", async () => {
    const read = deferred();
    const api = routes({ [`${DEV}/agents/${AGENT_ID}`]: read.handler });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    fireEvent.click(await who().findByRole("button", { name: `Leave out agent ${AGENT_ID}` }));
    const body = await confirmBody(api);
    expect("agentId" in body).toBe(false);
  });

  it("keeps the client that the person picks from Find when the read of the ClientId ends later", async () => {
    const read = deferred();
    const other = 700002;
    const found = { clientId: other, agentId: 7, masterAccountId: 7, clientRef: "CL-2", name: "Synthetic Other Ltd", title: "", firstname: "", surname: "", badClient: false };
    const api = routes({
      [`${DEV}/clients/${CLIENT_ID}`]: read.handler,
      [`${DEV}/clients/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 1, items: [found] }),
    });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ ClientId: CLIENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    await who().findByText(`Assist reads client ${CLIENT_ID} of the quote request.`);
    fireEvent.click(who().getByRole("button", { name: "Find a client" }));
    fireEvent.change(who().getByLabelText("Client name"), { target: { value: "Synthetic" } });
    fireEvent.click(who().getByRole("button", { name: "Search clients" }));
    fireEvent.click(await who().findByRole("button", { name: `Pick Synthetic Other Ltd, client ${other}` }));
    await who().findByText(`Synthetic Other Ltd, client ${other}`);
    read.release(json(200, clientReply()));
    await settle();
    expect(who().getByText(`Synthetic Other Ltd, client ${other}`)).toBeTruthy();
    expect(who().queryByText(`${INSURED}, client ${CLIENT_ID}`)).toBeNull();
    const body = await confirmBody(api);
    expect(body.clientId).toBe(other);
  });

  it("clears the failure note of the row after a pick or a remove", async () => {
    const api = routes({
      [`${DEV}/agents/${AGENT_ID}`]: () => json(404, {}),
      [`${DEV}/agents/`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [agentReply()] }),
    });
    await openDrop(api);
    dropFiles([requestFile(requestBody({ AgentId: AGENT_ID }))]);
    await (await checkStatus()).findByText("Valid");
    const note = `Agent ${AGENT_ID} does not exist on dev, or you cannot see it. Assist left it out.`;
    await who().findByText(note);
    fireEvent.click(who().getByRole("button", { name: "Find an agent" }));
    fireEvent.click(who().getByRole("button", { name: "Search agents" }));
    fireEvent.click(await who().findByRole("button", { name: `Pick ${AGENT_NAME}, agent ${AGENT_ID}` }));
    await who().findByText(`${AGENT_NAME}, agent ${AGENT_ID}`);
    expect(who().queryByText(note)).toBeNull();
  });
});
