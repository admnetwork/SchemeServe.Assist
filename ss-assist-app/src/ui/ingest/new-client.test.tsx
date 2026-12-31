// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, setOf } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { PROPOSED_CLIENT_TEXT } from "../../domain/quote/proposed-client";
import { App } from "../App";
import { PICK_TEXT } from "./ClientAgentPick";

// Slice 5 Task 20: with no client picked, the client row shows the client that Confirm creates from the answers.
// Assist searches the clients once with the proposed name, never picks a client, and blocks Confirm when the platform
// would name the client TEMP or give it a blank name. After a new quote it reads the new client and names each field
// that the platform made differently. Synthetic data only. No value comes from inputs/.

vi.mock("../../jobs/submission/pdf-js", () => ({ loadPdfJs: () => import("pdfjs-dist/legacy/build/pdf.mjs") }));
vi.mock("../../client/documents", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/documents")>()), ATTACH_WAIT_MS: 0 }));

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 56;
const SCHEME_NAME = "Synthetic shop cover";
const QUESTION_SET_ID = 10;
const REQUEST_ID = "1b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e02";
const CASE_ID = 910002;
const RECORD_ID = 920002;
const NEW_CLIENT_ID = 700010;
const OLD_CLIENT_ID = 700011;
const FIRM = "Synthetic Holdings Ltd";
const SUBMISSION_TEXT = "Synthetic submission for a shop.";

// firm: a required Client.CompanyName question and an optional Client.Address. none: the company name is optional, so
// the check is Valid with no name. contact: an optional Client.ContactName question and no company name.
type SetKind = "firm" | "none" | "contact";

function questionSet(kind: SetKind) {
  const questions =
    kind === "contact"
      ? [q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "Start date" }), q("Contact", "Client.ContactName", { text: "Contact name" })]
      : [
          q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "Start date" }),
          q("Firm", "Client.CompanyName", { required: kind === "firm", text: "Company name" }),
          q("Addr", "Client.Address", { text: "Address" }),
        ];
  return { ...setOf([page("Page1", questions)]), schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

function initialiseReply(kind: SetKind) {
  const answers =
    kind === "contact"
      ? [{ questionName: "Start_Date", value: "Today" }]
      : [
          { questionName: "Start_Date", value: "Today" },
          { questionName: "Firm", value: "" },
          { questionName: "Addr_TownCity", value: "Sampletown" },
        ];
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, answers, quoteType: "First Premium", quoteStage: "Quote" };
}

type Answer = { questionName: string; value: string };
type Body = { answers: Answer[] };

function checkReply(kind: SetKind, body: Body) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const questions: Record<string, unknown> = {};
  if (kind === "firm") {
    const isValid = (values.get("Firm") ?? "") !== "";
    questions.Firm = isValid ? { isVisible: true, isValid } : { isVisible: true, isValid, validationError: "This question is required" };
  }
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: { Page1: { isVisible: true, isValid: valid } }, questions };
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
}

function caseRecord(clientId: number) {
  return {
    siteId: 1,
    agentId: 7,
    clientId,
    schemeId: SCHEME_ID,
    caseId: CASE_ID,
    caseRecordId: RECORD_ID,
    recordType: "First Premium",
    recordStatus: "Quotation",
    inceptionDate: "2026-12-08T00:00:00",
    expiryDate: "2027-12-07T23:59:59",
    totalPremium: 100,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 0,
    currency: "GBP",
    referred: false,
  };
}

function clientPage(names: string[]) {
  const items = names.map((name, index) => ({ clientId: OLD_CLIENT_ID + index, agentId: 7, masterAccountId: 7, clientRef: `CL-${index}`, name, title: "", firstname: "", surname: "", badClient: false }));
  return { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items };
}

// The client that the platform made, as GET /clients/{id} gives it (CL/Models/Client.cs:11-31, :68-72).
function storedClient(change: Record<string, unknown> = {}) {
  return {
    clientId: NEW_CLIENT_ID,
    clientRef: "CL-NEW",
    name: FIRM,
    title: null,
    firstname: null,
    surname: null,
    phoneNo: null,
    address1: null,
    address2: null,
    townCity: "Sampletown",
    county: null,
    postcode: null,
    businessDescription: null,
    mobileNumber: null,
    dateOfBirth: null,
    badClient: false,
    ...change,
  };
}

// matches answer the automatic search. findMatches answer a search for the text "Synthetic" in Find.
type Options = { kind?: SetKind; matches?: string[]; findMatches?: string[]; client?: FetchHandler };

function routes({ kind = "firm", matches = [], findMatches = matches, client }: Options = {}) {
  let sent: Answer[] = [];
  let clientId = NEW_CLIENT_ID;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [scheme()] }),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet(kind)))),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet(kind)))),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet(kind)))),
    [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () => json(200, initialiseReply(kind)),
    [`${DEV}/quote/${REQUEST_ID}:validate-all`]: (_url, init) => json(200, checkReply(kind, JSON.parse(String(init.body)) as Body)),
    [`${DEV}/clients/`]: (url) => json(200, clientPage(new URL(url).searchParams.get("search") === "Synthetic" ? findMatches : matches)),
    [`${DEV}/quote/`]: (_url, init) => {
      const body = JSON.parse(String(init.body)) as Body & { clientId?: number };
      sent = body.answers;
      clientId = body.clientId ?? NEW_CLIENT_ID;
      return json(200, { caseRecord: caseRecord(clientId) });
    },
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, sent),
    [`${DEV}/clients/${NEW_CLIENT_ID}`]: (url, init) => (client ? client(url, init) : json(200, storedClient())),
    [`${DEV}/clients/${OLD_CLIENT_ID}`]: () => json(200, storedClient({ clientId: OLD_CLIENT_ID })),
    [`${DEV}/cases/caserecords/?Clients=${OLD_CLIENT_ID}`]: () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: 0, items: [] }),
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

function who() {
  return within(proposalPanel().getByRole("group", { name: "Who the quote is for" }));
}

function card() {
  return within(proposalPanel().getByRole("group", { name: PROPOSED_CLIENT_TEXT.cardLabel }));
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

function confirmButton() {
  return proposalPanel().queryByRole("button", { name: /^Confirm [12] changes? on dev$/ }) as HTMLButtonElement | null;
}

// A blocked Confirm box shows a disabled button.
function confirmEnabled() {
  const button = confirmButton();
  return button !== null && !button.disabled;
}

function searchCalls(api: Api) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/clients/?search=`));
}

function quoteBody(api: Api): Record<string, unknown> & Body {
  const calls = api.calls.filter((call) => call.url === `${DEV}/quote/`);
  expect(calls).toHaveLength(1);
  return JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown> & Body;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function open(api: Api) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  // The search over the page looks for clients too. Each test counts the calls after it.
  api.calls.length = 0;
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
  fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
  const file = new File([SUBMISSION_TEXT], "synthetic-submission.md", { type: "text/markdown" });
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

async function answerFirm(value: string) {
  const input = await proposalPanel().findByLabelText("Company name");
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

// The firm set, with the company name answered and the check Valid.
async function toValid(api: Api, name = FIRM) {
  await open(api);
  await (await checkStatus()).findByText("Invalid: 1 question");
  await answerFirm(name);
  await (await checkStatus()).findByText("Valid");
  await waitFor(() => expect(confirmEnabled()).toBe(true));
  return api;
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

describe("the new client card", () => {
  it("shows the fields with a value, and says that no client matches", async () => {
    const api = await toValid(routes());
    await who().findByText(PICK_TEXT.noMatchCreates);
    expect(card().getByText(FIRM)).toBeTruthy();
    expect(card().getByText("Sampletown")).toBeTruthy();
    expect(card().getByText(PROPOSED_CLIENT_TEXT.fields.name)).toBeTruthy();
    expect(card().getByText(PROPOSED_CLIENT_TEXT.fields.townCity)).toBeTruthy();
    // A field with no value does not show.
    expect(card().queryByText(PROPOSED_CLIENT_TEXT.fields.postcode)).toBeNull();
    expect(card().queryByText(PROPOSED_CLIENT_TEXT.fields.address1)).toBeNull();
    expect(searchCalls(api)).toHaveLength(1);
  });

  it("sends one search with the proposed name", async () => {
    const api = await toValid(routes());
    await who().findByText(PICK_TEXT.noMatchCreates);
    await settle();
    const calls = searchCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method ?? "GET").toBe("GET");
    expect(new URL(calls[0]!.url).searchParams.get("search")).toBe(FIRM);
  });

  it("shows the possible matches with a Pick button, and never picks one", async () => {
    const api = await toValid(routes({ matches: ["Synthetic Holdings Limited"] }));
    await who().findByText(PICK_TEXT.noneCreates);
    expect(who().getByRole("button", { name: `Pick Synthetic Holdings Limited, client ${OLD_CLIENT_ID}` })).toBeTruthy();
    expect(card().getByText(FIRM)).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    expect("clientId" in quoteBody(api)).toBe(false);
    expect(searchCalls(api)).toHaveLength(1);
    // Assist never creates the client itself: only the quote does.
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/clients`) && (call.init.method ?? "GET") !== "GET")).toEqual([]);
  });

  it("puts the client id in the body after the person picks a match, and the card goes", async () => {
    const api = await toValid(routes({ matches: ["Synthetic Holdings Limited"] }));
    fireEvent.click(await who().findByRole("button", { name: `Pick Synthetic Holdings Limited, client ${OLD_CLIENT_ID}` }));
    await who().findByText(PICK_TEXT.pickedClient);
    expect(proposalPanel().queryByRole("group", { name: PROPOSED_CLIENT_TEXT.cardLabel })).toBeNull();
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    expect(quoteBody(api).clientId).toBe(OLD_CLIENT_ID);
    // A picked client is not a new client, so Assist does not read it back.
    expect(api.calls.some((call) => call.url === `${DEV}/clients/${OLD_CLIENT_ID}`)).toBe(false);
  });

  it("follows a changed answer", async () => {
    const api = await toValid(routes());
    await card().findByText(FIRM);
    await answerFirm("Synthetic Second Ltd");
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect(card().getByText("Synthetic Second Ltd")).toBeTruthy());
    expect(card().queryByText(FIRM)).toBeNull();
    // One search for each proposed name.
    await waitFor(() => expect(searchCalls(api)).toHaveLength(2));
    expect(new URL(searchCalls(api)[1]!.url).searchParams.get("search")).toBe("Synthetic Second Ltd");
  });

  it("keeps the results of the person's own Find when an answer changes the proposed name", async () => {
    const api = await toValid(routes({ findMatches: ["Synthetic Found By Find"] }));
    await who().findByText(PICK_TEXT.noMatchCreates);
    fireEvent.click(who().getByRole("button", { name: "Find a client" }));
    fireEvent.change(who().getByLabelText("Client name"), { target: { value: "Synthetic" } });
    fireEvent.click(who().getByRole("button", { name: "Search clients" }));
    await who().findByRole("button", { name: `Pick Synthetic Found By Find, client ${OLD_CLIENT_ID}` });
    await answerFirm("Synthetic Second Ltd");
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect(searchCalls(api)).toHaveLength(3));
    await settle();
    expect(who().getByRole("button", { name: `Pick Synthetic Found By Find, client ${OLD_CLIENT_ID}` })).toBeTruthy();
  });

  it("locks the card after Confirm: no Pick button and no Find", async () => {
    await toValid(routes({ matches: ["Synthetic Holdings Limited"] }));
    await who().findByText(PICK_TEXT.noneCreates);
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    expect(card().getByText(FIRM)).toBeTruthy();
    expect(who().queryByRole("button", { name: /^Pick / })).toBeNull();
    expect(who().queryByRole("button", { name: "Find a client" })).toBeNull();
  });
});

describe("the block on a client with no name", () => {
  it("blocks Confirm with client-temp and sends no search, until the person picks a client", async () => {
    const api = routes({ kind: "none", matches: ["Synthetic Existing Ltd"] });
    await open(api);
    await (await checkStatus()).findByText("Valid");
    // The title shows in the issue list and as the reason of the Confirm box.
    expect(await proposalPanel().findAllByText(PROPOSED_CLIENT_TEXT.tempTitle)).toHaveLength(2);
    expect(confirmEnabled()).toBe(false);
    await settle();
    expect(searchCalls(api)).toHaveLength(0);
    fireEvent.click(who().getByRole("button", { name: "Find a client" }));
    fireEvent.change(who().getByLabelText("Client name"), { target: { value: "Synthetic" } });
    fireEvent.click(who().getByRole("button", { name: "Search clients" }));
    fireEvent.click(await who().findByRole("button", { name: `Pick Synthetic Existing Ltd, client ${OLD_CLIENT_ID}` }));
    await waitFor(() => expect(confirmEnabled()).toBe(true));
    expect(proposalPanel().queryAllByText(PROPOSED_CLIENT_TEXT.tempTitle)).toHaveLength(0);
  });

  it("blocks Confirm with client-blank-name when the contact name has no answer", async () => {
    const api = routes({ kind: "contact" });
    await open(api);
    await (await checkStatus()).findByText("Valid");
    expect(await proposalPanel().findAllByText(PROPOSED_CLIENT_TEXT.blankTitle)).toHaveLength(2);
    expect(confirmEnabled()).toBe(false);
    await settle();
    expect(searchCalls(api)).toHaveLength(0);
  });
});

describe("the read-back of the new client", () => {
  async function confirmNew(api: Api) {
    await toValid(api);
    await who().findByText(PICK_TEXT.noMatchCreates);
    fireEvent.click(confirmButton()!);
    return within(await proposalPanel().findByRole("group", { name: "Quote result" }));
  }

  it("reads the new client with GET and shows nothing when every field agrees", async () => {
    const api = routes();
    const result = await confirmNew(api);
    await result.findByText("Done");
    await settle();
    const reads = api.calls.filter((call) => call.url === `${DEV}/clients/${NEW_CLIENT_ID}`);
    expect(reads).toHaveLength(1);
    expect(reads[0]!.init.method ?? "GET").toBe("GET");
    expect(result.queryByText(/The platform made the client differently/)).toBeNull();
  });

  it("names a field that differs, and keeps the result done", async () => {
    const api = routes({ client: () => json(200, storedClient({ name: "TEMP" })) });
    const result = await confirmNew(api);
    await result.findByText(PROPOSED_CLIENT_TEXT.differs(PROPOSED_CLIENT_TEXT.fields.name));
    expect(result.getByText("Done")).toBeTruthy();
  });

  it("says when Assist could not read the new client, and keeps the result done", async () => {
    const api = routes({ client: () => json(403, {}) });
    const result = await confirmNew(api);
    await result.findByText(PROPOSED_CLIENT_TEXT.notRead);
    expect(result.getByText("Done")).toBeTruthy();
  });
});
