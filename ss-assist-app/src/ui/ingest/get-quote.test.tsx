// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockRoutes } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, setOf } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import type { OneChange } from "../../domain/change/one-change";
import { App } from "../App";

// Slice 13 Task 47: "Get quote" after a Publish that reads back. It opens the form for answers by hand, with no
// submission. Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";
const USAGE_URL = "/apps/assist/api/usage";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const OTHER_ID = 56;
const OTHER_NAME = "Synthetic other scheme";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const CASE_ID = 910001;
const RECORD_ID = 920001;
const CLIENT_ID = 700001;
const INSURED = "Synthetic Holdings Ltd";
const REQUEST = "Make the broker name required.";
const CHANGE: OneChange = { op: "update-question", formName: "BrokerName", field: "required", value: true };
const FORM_TITLE = "New quote: answer the required questions";
const OPEN_REASON = "A submission or a form is open. Remove it before you start a new quote.";
const TIME_LIMIT = 20_000;

type Json = Record<string, unknown>;
type Answer = { questionName: string; value: string };

// A save needs the risk group Main.
const MAIN = { id: 11, name: "Main", position: 0, colour: null, defaultInsurer: 0, reportName: null, isAddOn: false, reportName_Active: false, reportName_AsTotal: false, modifiers: [] };

function questionSet(schemeId = SCHEME_ID): Json {
  const set = setOf([
    page("Page1", [
      q("PolicyholderType", "DropDown", {
        required: true,
        text: "Policyholder type",
        defaultValue: "- Select -",
        options: [
          { key: "Individual", value: "Individual" },
          { key: "Company", value: "Company" },
        ],
      }),
      q("BrokerName", "Text", { text: "Broker name", defaultValue: "Synthetic Default Broker" }),
      q("InsuredName", "Client.CompanyName", { text: "Insured name", defaultValue: INSURED }),
    ]),
  ]);
  return JSON.parse(JSON.stringify({ ...set, schemeId, questionSetId: QUESTION_SET_ID, riskGroups: [MAIN] })) as Json;
}

// The saved set has no template id, as Core sends it.
function withoutId(set: Json): Json {
  const copy = { ...set };
  delete copy.questionSetId;
  return copy;
}

function pageOf(items: unknown[], size: number) {
  return { skip: 0, size, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

function server(extra: Record<string, FetchHandler> = {}) {
  let saved = withoutId(questionSet());
  let published = questionSet();
  let sent: Answer[] = [];
  const scheme = { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
  const other = { ...scheme, schemeId: OTHER_ID, name: OTHER_NAME };
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    "/apps/assist/api/act": () => json(200, { changes: [CHANGE], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] }),
    [USAGE_URL]: () => json(200, {}),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, pageOf([scheme, other], SEARCH_SIZE)),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme),
    [`${DEV}/schemes/${OTHER_ID}`]: () => json(200, other),
    [`${DEV}/questionsets/scheme/${OTHER_ID}/saved`]: () => json(200, withoutId(questionSet(OTHER_ID))),
    [`${DEV}/questionsets/scheme/${OTHER_ID}/published`]: () => json(200, questionSet(OTHER_ID)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, saved),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, published),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/`]: (_url, init) => {
      saved = withoutId(JSON.parse(String(init.body)) as Json);
      return json(200, saved);
    },
    [`${DEV}/questionsets/scheme/${SCHEME_ID}:publish`]: () => {
      published = { ...saved, questionSetId: QUESTION_SET_ID };
      saved = published;
      return json(200, published);
    },
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, published),
    [`${DEV}/datalookups/`]: () => json(200, pageOf([], 100)),
    ...lockRoutes(DEV),
    [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () =>
      json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: QUESTION_SET_ID,
        answers: [
          { questionName: "PolicyholderType", value: "- Select -" },
          { questionName: "BrokerName", value: "Synthetic Default Broker" },
          { questionName: "InsuredName", value: INSURED },
        ],
        quoteType: "First Premium",
        quoteStage: "Quote",
      }),
    [`${DEV}/quote/${REQUEST_ID}:validate-all`]: (_url, init) => {
      const { answers } = JSON.parse(String(init.body)) as { answers: Answer[] };
      const valid = answers.some((answer) => answer.questionName === "PolicyholderType" && answer.value !== "");
      return json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: QUESTION_SET_ID,
        status: valid ? "Valid" : "Invalid",
        pages: { Page1: { isVisible: true, isValid: valid } },
        questions: { PolicyholderType: valid ? { isVisible: true, isValid: true } : { isVisible: true, isValid: false, validationError: "This question is required" } },
      });
    },
    [`${DEV}/clients/`]: () => json(200, pageOf([], 100)),
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, name: INSURED, title: null, firstname: null, surname: null }),
    [`${DEV}/quote/`]: (_url, init) => {
      sent = (JSON.parse(String(init.body)) as { answers: Answer[] }).answers;
      return json(200, {
        caseRecord: {
          siteId: 1, agentId: 7, clientId: CLIENT_ID, schemeId: SCHEME_ID, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: "Quotation",
          inceptionDate: "2026-12-08T00:00:00", expiryDate: "2027-12-07T23:59:59", totalPremium: 512.5, policyFee: 25, commissionToAgent: 0, tax: 59, currency: "GBP", referred: false,
        },
      });
    },
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, sent),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const handler = table[url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof server>;

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const getQuote = () => panel().queryByRole("button", { name: "Get quote" }) as HTMLButtonElement | null;
const callsTo = (api: Api, path: string) => api.calls.filter((call) => new URL(call.url, "https://assist.invalid").pathname === path);
const writesOf = (api: Api) =>
  api.calls.filter((call) => call.url.startsWith(DEV) && (call.init.method ?? "GET") !== "GET" && !/:validate-all|:initialise/.test(call.url)).map((call) => call.url);

async function openScheme(name: string, id: number, n: number) {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  const box = screen.queryByLabelText("Scheme name or id");
  if (box === null) fireEvent.click(await panel().findByRole("button", { name: "Change scheme" }));
  fireEvent.change(await screen.findByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}, id ${id}` }));
  await panel().findByRole("heading", { name: `Proposal ${n}: Open ${name}` });
}

async function toProposal(api: Api) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  await openScheme(SCHEME_NAME, SCHEME_ID, 1);
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await panel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
}

async function publish(api: Api) {
  await toProposal(api);
  fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
  await panel().findByRole("list", { name: "Results" });
  // The work after the run: the lock release and the read of the saved set.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function openForm(api: Api) {
  await publish(api);
  await waitFor(() => expect(getQuote()?.disabled).toBe(false));
  fireEvent.click(getQuote()!);
  await panel().findByRole("heading", { name: FORM_TITLE });
}

async function answerForm() {
  await within(await panel().findByRole("status", { name: "Validation check" })).findByText("Invalid: 1 question");
  fireEvent.click(within(panel().getByRole("group", { name: "D1 PolicyholderType" })).getByRole("button", { name: "Company" }));
  await within(panel().getByRole("status", { name: "Validation check" })).findByText("Valid");
}

function backToPublish() {
  fireEvent.click(screen.getByRole("button", { name: /History/ }));
  const list = within(screen.getByRole("list", { name: "Proposals of this session" }));
  fireEvent.click(list.getByRole("button", { name: new RegExp(REQUEST) }));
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

describe("Get quote after a Publish", { timeout: TIME_LIMIT }, () => {
  it("shows only after the read-back of the Publish passes", async () => {
    const api = server();
    await toProposal(api);
    expect(getQuote()).toBeNull();
    fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
    await waitFor(() => expect(getQuote()).not.toBeNull());
    expect(callsTo(api, `/questionsets/scheme/${SCHEME_ID}/published`).length).toBeGreaterThan(0);
  });

  it("opens the form for the scheme with no submission, and writes nothing", async () => {
    const api = server();
    await publish(api);
    const before = writesOf(api);
    await waitFor(() => expect(getQuote()?.disabled).toBe(false));
    fireEvent.click(getQuote()!);
    await panel().findByRole("heading", { name: FORM_TITLE });
    await answerForm();
    expect(callsTo(api, `/quote/schemes/${SCHEME_ID}:initialise`)).toHaveLength(1);
    expect(writesOf(api)).toEqual(before);
    // No part of the page says that a submission is open.
    expect(screen.queryByText("No submission yet.")).toBeNull();
    expect(panel().queryByText(/submission/i)).toBeNull();
    expect(panel().getByRole("button", { name: "Remove the form" })).toBeTruthy();
  });

  it("makes a proposal with one step and no file, and Confirm creates the case", async () => {
    const api = server();
    await openForm(api);
    await answerForm();
    const steps = within(await panel().findByRole("list", { name: "Changes" }));
    expect(steps.getAllByRole("listitem", { name: /^Step/ })).toHaveLength(1);
    expect(steps.getByText("From your answers: 1 answer")).toBeTruthy();
    expect(panel().queryByText(/attach|\bfile\b/i)).toBeNull();
    // Before comes from the scheme default.
    const row = within(within(panel().getByRole("table", { name: "Answers of the draft" })).getByRole("row", { name: /PolicyholderType/ }));
    expect(row.getByText("- Select - (placeholder, not sent)")).toBeTruthy();
    expect(row.getByText("Company")).toBeTruthy();
    expect(callsTo(api, "/quote/")).toHaveLength(0);

    fireEvent.click(panel().getByRole("button", { name: "Confirm 1 change on dev" }));
    const result = within(await panel().findByRole("group", { name: "Quote result" }));
    await result.findByText(`Case ${CASE_ID}, record ${RECORD_ID}, at Quotation.`);
    expect(callsTo(api, "/quote/")).toHaveLength(1);
    expect(panel().queryByRole("group", { name: "Attach result" })).toBeNull();
    expect(screen.queryByText(/The attach/)).toBeNull();
    expect(api.calls.filter((call) => /fileuploads|\/documents\//.test(call.url))).toEqual([]);
  });

  it("sends a usage summary with no input, and keeps no answer in browser storage", async () => {
    const api = server();
    await openForm(api);
    await answerForm();
    fireEvent.click(await panel().findByRole("button", { name: "Confirm 1 change on dev" }));
    const ofIngestion = () => callsTo(api, USAGE_URL).map((call) => JSON.parse(String(call.init.body)) as Json).filter((body) => body.workflow === "ingestion");
    await waitFor(() => expect(ofIngestion()).toHaveLength(1));
    const [summary] = ofIngestion();
    expect(summary).toMatchObject({ outcome: "confirmed" });
    expect(Object.keys(summary!).filter((key) => key.startsWith("browserInput"))).toEqual([]);
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    for (const text of ["Company", INSURED, String(CASE_ID), String(RECORD_ID)]) expect(stored).not.toContain(text);
  });

  it("after a failed quote, says nothing of a file and offers no Run again", async () => {
    const api = server({ [`${DEV}/quote/`]: () => json(500, {}) });
    await openForm(api);
    await answerForm();
    fireEvent.click(await panel().findByRole("button", { name: "Confirm 1 change on dev" }));
    await within(await panel().findByRole("group", { name: "Quote result" })).findByText("Outcome unknown");
    expect(screen.queryByText(/The attach/)).toBeNull();
    expect(panel().queryByRole("button", { name: "Run again" })).toBeNull();
    expect(callsTo(api, "/quote/")).toHaveLength(1);
  });

  it("removes the form, and the next submission has its file again", async () => {
    const api = server();
    await openForm(api);
    await answerForm();
    fireEvent.click(panel().getByRole("button", { name: "Remove the form" }));
    fireEvent.click(await panel().findByLabelText("Answer the required questions by hand"));
    const file = new File(["Synthetic submission text."], "synthetic.md", { type: "text/markdown" });
    fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [file] } });
    await panel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
    await answerForm();
    expect(await panel().findByRole("listitem", { name: "Step 2: Attach the file" })).toBeTruthy();
    expect(panel().getByText("From the submission and your decisions: 1 answer")).toBeTruthy();
    expect(panel().getByRole("button", { name: "Confirm 2 changes on dev" })).toBeTruthy();
    expect(panel().getByRole("button", { name: "Remove the submission" })).toBeTruthy();
  });

  it("says why the form did not open, and offers to remove it", async () => {
    await publish(server({ [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () => json(500, {}) }));
    fireEvent.click(getQuote()!);
    expect((await panel().findByRole("alert")).textContent).toContain("Assist could not read the scheme defaults for new business.");
    expect(panel().queryByRole("button", { name: "Answer the required questions by hand" })).toBeNull();
    expect(panel().getByRole("button", { name: "Remove the form" })).toBeTruthy();
  });

  it("is off with a reason while a form is open, and the answers of that form stay", async () => {
    const api = server();
    await openForm(api);
    await answerForm();
    backToPublish();
    const button = getQuote()!;
    expect(button.disabled).toBe(true);
    const reason = panel().getByText(OPEN_REASON);
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    await panel().findByRole("heading", { name: FORM_TITLE });
    expect(within(panel().getByRole("status", { name: "Validation check" })).getByText("Valid")).toBeTruthy();
    // With the form removed, the button is on again and has no reason.
    fireEvent.click(panel().getByRole("button", { name: "Remove the form" }));
    backToPublish();
    expect(getQuote()!.disabled).toBe(false);
    expect(getQuote()!.getAttribute("aria-describedby")).toBeNull();
    expect(panel().queryByText(OPEN_REASON)).toBeNull();
  });

  it("does not show while another scheme is open", async () => {
    const api = server();
    await publish(api);
    expect(getQuote()).not.toBeNull();
    await openScheme(OTHER_NAME, OTHER_ID, 3);
    backToPublish();
    await panel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(getQuote()).toBeNull();
  });

  it("does not show when the Publish fails", async () => {
    await publish(server({ [`${DEV}/questionsets/scheme/${SCHEME_ID}:publish`]: () => json(500, {}) }));
    expect(panel().getByRole("button", { name: "Read the published set" })).toBeTruthy();
    expect(getQuote()).toBeNull();
  });

  it("does not show when the published set does not read back the same", async () => {
    await publish(server({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet()) }));
    expect(panel().getByText("Read-back: differs")).toBeTruthy();
    expect(getQuote()).toBeNull();
  });

  it("does not show when the person leaves out the Publish", async () => {
    await toProposal(server());
    fireEvent.click(panel().getByRole("checkbox", { name: "Include step 2" }));
    fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
    await panel().findByRole("list", { name: "Results" });
    expect(getQuote()).toBeNull();
  });
});
