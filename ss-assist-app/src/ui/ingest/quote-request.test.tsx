// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { QUOTE_PROPOSAL_TEXT } from "../../domain/quote/quote-proposal";

const REQUEST_ISSUES_TITLE = QUOTE_PROPOSAL_TEXT.requestIssuesTitle;

// Slice 5 Task 21: a dropped or pasted quote request. Code reads the body with no model call. The check, the proposal,
// Confirm, and the read-back then run as for the manual form. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const OTHER_SCHEME_ID = 71616;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const LOOKUP_ID = 9001;
const CASE_ID = 910001;
const RECORD_ID = 920001;
const CLIENT_ID = 700001;
const INSURED = "Synthetic Holdings Ltd";
const DEFAULT_BROKER = "Synthetic Default Broker";
// A value that must never reach browser storage, a log line, or a Worker call.
const SECRET_DETAIL = "SYNTHETIC-REQUEST-DETAIL-7c1d";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: true };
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

function routes() {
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
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, name: INSURED, title: null, firstname: null, surname: null }),
    [`${DEV}/quote/`]: (_url, init) => {
      sent = (JSON.parse(String(init.body)) as Body).answers;
      return json(200, { caseRecord: caseRecord() });
    },
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, sent),
    [`${DEV}/cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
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

function workerCalls(api: Api) {
  return api.calls.filter((call) => call.url.startsWith("/") && call.url !== SESSION_URL);
}

// One log argument as text. An object is serialised, so a value inside it is visible to the check.
function logText(item: unknown): string {
  if (typeof item === "string") return item;
  if (item instanceof Error) return `${item.message}\n${item.stack ?? ""}`;
  try {
    return JSON.stringify(item) ?? String(item);
  } catch {
    return String(item);
  }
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

// Wait until the fake has answered count checks.
async function waitForCheck(api: Api, count: number) {
  await waitFor(() => expect(api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).length).toBeGreaterThanOrEqual(count), { timeout: 3000 });
}

describe("a dropped quote request for new business", () => {
  it("loads the defaults, checks the body, and writes the quote after Confirm, with no model call", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    expect(await (await checkStatus()).findByText("Valid")).toBeTruthy();
    // :initialise ran once, and the check sent the answers of the body over the defaults.
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}${INITIALISE_PATH}`))).toHaveLength(1);
    const checks = api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`);
    expect(checks).toHaveLength(1);
    const checked = (JSON.parse(String(checks[0]!.init.body)) as Body).answers;
    expect(checked).toContainEqual({ questionName: "PolicyholderType", value: "Company" });
    expect(checked).toContainEqual({ questionName: "PropertyType", value: "Residential - Flat" });
    // The null value left out its answer, so the default goes out.
    expect(checked).toContainEqual({ questionName: "BrokerName", value: DEFAULT_BROKER });
    expect(proposalPanel().getByText("3 answers read. Left out, because the value is null: BrokerName.")).toBeTruthy();
    // The draft table names the request as the source of each answer.
    const table = within(await proposalPanel().findByRole("table", { name: "Answers of the draft" }));
    expect(within(table.getByRole("row", { name: /PolicyholderType/ })).getByText("Request")).toBeTruthy();
    // Step 2, the attach, is off by default for a quote request.
    const attach = within(proposalPanel().getByRole("listitem", { name: "Step 2: Attach the file" }));
    expect((attach.getByLabelText("Include step 2") as HTMLInputElement).checked).toBe(false);
    expect(proposalPanel().getByRole("button", { name: "Confirm 1 change on dev" })).toBeTruthy();
    // Nothing is written before Confirm.
    expect(api.calls.filter((call) => call.url === `${DEV}/quote/`)).toHaveLength(0);
    fireEvent.click(confirmButton()!);
    const result = within(await proposalPanel().findByRole("group", { name: "Quote result" }));
    await result.findByText("Done");
    expect(result.getByText("Total premium 512.50 GBP")).toBeTruthy();
    const quotes = api.calls.filter((call) => call.url === `${DEV}/quote/`);
    expect(quotes).toHaveLength(1);
    const body = JSON.parse(String(quotes[0]!.init.body)) as Record<string, unknown> & Body;
    expect(body.schemeId).toBe(SCHEME_ID);
    // The body has no cover dates, so none are sent.
    expect(Object.keys(body)).toEqual(["schemeId", "answers"]);
    expect(body.answers).toContainEqual({ questionName: "RolloverYN", value: "No" });
    // No upload: the attach is off.
    expect(api.calls.filter((call) => call.url.includes("/fileuploads/"))).toHaveLength(0);
    // No model call: the Worker got the session read and the summary of the job only (slice 14 Task 12).
    await waitFor(() => expect(workerCalls(api).map((call) => call.url)).toEqual(["/apps/assist/api/usage"]));
  });

  it("shows the file name and its size in Context", async () => {
    const api = routes();
    await openDrop(api);
    const file = requestFile();
    dropFiles([file]);
    await (await checkStatus()).findByText("Valid");
    const context = within(screen.getByRole("region", { name: "Context" }));
    expect(context.getAllByText("quote-request.json").length).toBeGreaterThan(0);
  });

  it("reads a SchemeId given as a string of digits for the open scheme", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ SchemeId: String(SCHEME_ID) }))]);
    expect(await (await checkStatus()).findByText("Valid")).toBeTruthy();
  });

  it("reads a pasted quote request with no model call", async () => {
    const api = routes();
    await openDrop(api);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByLabelText("Submission text"), { target: { value: JSON.stringify(requestBody()) } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Use this text" }));
    expect(await (await checkStatus()).findByText("Valid")).toBeTruthy();
    const context = within(screen.getByRole("region", { name: "Context" }));
    expect(context.getAllByText("Pasted quote request").length).toBeGreaterThan(0);
    expect(workerCalls(api)).toEqual([]);
  });
});

describe("a refused quote request", () => {
  async function refused(files: File[]) {
    const api = routes();
    await openDrop(api);
    const before = api.calls.length;
    dropFiles(files);
    const alert = await proposalPanel().findByRole("alert");
    await settle();
    expect(api.calls.slice(before)).toEqual([]);
    return alert.textContent;
  }

  it("refuses a body for another scheme, and names both ids", async () => {
    expect(await refused([requestFile(requestBody({ SchemeId: OTHER_SCHEME_ID }))])).toBe(
      `The body is for scheme ${OTHER_SCHEME_ID}, but the open scheme is ${SCHEME_ID}.`,
    );
  });

  it("refuses a SchemeId that is not an id with a fixed text, and shows no value of the body", async () => {
    const text = await refused([requestFile(requestBody({ SchemeId: "SYNTHETIC-NOT-AN-ID" }))]);
    expect(text).toBe("The SchemeId of the body is not a scheme id. Use a whole number.");
    expect(text).not.toContain("SYNTHETIC-NOT-AN-ID");
  });

  it("refuses a .json file in a drop of several files", async () => {
    const other = new File(["Synthetic note"], "note.txt", { type: "text/plain" });
    expect(await refused([requestFile(), other])).toBe("Drop a quote request on its own, with no other file.");
  });

  it("refuses a number value, and names the answer", async () => {
    const body = requestBody({ Answers: [{ questionName: "SumInsured", value: 250000 }] });
    const text = await refused([requestFile(body)]);
    expect(text).toBe(
      "The value of SumInsured is not text or null. Assist does not change a number or a true or false value to text. Put the value in quotes.",
    );
  });
});

describe("the privacy of a quote request", () => {
  it("never puts the body text or an answer in browser storage, a log line, or a Worker call", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    const api = routes();
    await openDrop(api);
    const body = requestBody({ Answers: [...requestBody().Answers, { questionName: "RolloverDetail", value: SECRET_DETAIL }] });
    dropFiles([requestFile(body)]);
    await (await checkStatus()).findByText("Valid");
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    await settle();
    const bodyText = JSON.stringify(body);
    const written = setItem.mock.calls.map((args) => args.join("\n")).join("\n");
    const stored = [localStorage, sessionStorage]
      .flatMap((store) => Array.from({ length: store.length }, (_, index) => store.getItem(store.key(index) ?? "") ?? ""))
      .join("\n");
    const lines = logged.map(logText).join("\n");
    for (const text of [written, stored, lines]) {
      expect(text).not.toContain(SECRET_DETAIL);
      expect(text).not.toContain(bodyText);
      expect(text).not.toContain("Residential - Flat");
    }
    for (const call of workerCalls(api)) expect(String(call.init.body ?? "")).not.toContain(SECRET_DETAIL);
  });
});

// Slice 5 Task 22: the issues of a quote request block Confirm until the person leaves each one out.
describe("the issues of a quote request", () => {
  function checkBodies(api: Api): Answer[][] {
    return api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => (JSON.parse(String(call.init.body)) as Body).answers);
  }

  function issueRow(name: RegExp) {
    return within(proposalPanel().getByRole("group", { name }));
  }

  it("blocks Confirm for an unknown name until Leave out, and blocks it again after Undo", async () => {
    const api = routes();
    await openDrop(api);
    const body = requestBody({ Answers: [...requestBody().Answers, { questionName: "PolicyholderTyp", value: "Company" }] });
    dropFiles([requestFile(body)]);
    await (await checkStatus()).findByText("Valid");
    // The unknown name goes out until the person leaves it out.
    expect(checkBodies(api).at(-1)).toContainEqual({ questionName: "PolicyholderTyp", value: "Company" });
    await proposalPanel().findByRole("table", { name: "Answers of the draft" });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    expect(proposalPanel().getAllByText(REQUEST_ISSUES_TITLE).length).toBeGreaterThan(0);

    fireEvent.click(issueRow(/PolicyholderTyp/).getByRole("button", { name: "Leave out" }));
    await waitForCheck(api, 2);
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api).at(-1)!.map((item) => item.questionName)).not.toContain("PolicyholderTyp");
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(issueRow(/PolicyholderTyp/).getByRole("button", { name: "Undo" }));
    await waitForCheck(api, 3);
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api).at(-1)).toContainEqual({ questionName: "PolicyholderTyp", value: "Company" });
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(true));
  });

  it("sends a readable InceptionDate in the POST /quote/ body as inceptionDate, as its date part", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ InceptionDate: "2026-12-08T00:00:00", ExpiryDate: "2027-12-07" }))]);
    await (await checkStatus()).findByText("Valid");
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    const quotes = api.calls.filter((call) => call.url === `${DEV}/quote/`);
    const sent = JSON.parse(String(quotes[0]!.init.body)) as Record<string, unknown>;
    expect(sent.inceptionDate).toBe("2026-12-08");
    expect(sent.expiryDate).toBe("2027-12-07");
  });

  it("sends the changed answer of the inception date question as inceptionDate, because Core refuses two different dates", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ InceptionDate: "2026-12-08" }))]);
    await (await checkStatus()).findByText("Valid");
    const checks = checkBodies(api).length;
    const details = proposalPanel().getByText(/^All questions \(\d+\)$/).closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.change(proposalPanel().getByRole("searchbox", { name: "Find a question or an answer" }), { target: { value: "Start_Date" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change the answer of Start date" }));
    fireEvent.change(proposalPanel().getByLabelText("Start date"), { target: { value: "2026-12-15" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Save" }));
    await waitForCheck(api, checks + 1);
    await (await checkStatus()).findByText("Valid");
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    const sent = JSON.parse(String(api.calls.filter((call) => call.url === `${DEV}/quote/`)[0]!.init.body)) as { inceptionDate?: string; answers: unknown[] };
    expect(sent.inceptionDate).toBe("2026-12-15");
    expect(sent.answers).toContainEqual({ questionName: "Start_Date", value: "2026-12-15" });
  });

  it("blocks Confirm for a cover date that Assist cannot read, and sends no date after Leave out", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile(requestBody({ InceptionDate: "08/12/2026" }))]);
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("table", { name: "Answers of the draft" });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(issueRow(/InceptionDate/).getByRole("button", { name: "Leave out" }));
    await waitFor(() => expect((confirmButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirmButton()!);
    await within(await proposalPanel().findByRole("group", { name: "Quote result" })).findByText("Done");
    const sent = JSON.parse(String(api.calls.filter((call) => call.url === `${DEV}/quote/`)[0]!.init.body)) as Record<string, unknown>;
    expect(Object.keys(sent)).toEqual(["schemeId", "answers"]);
  });

  it("shows the note of the differences from a Postman call once, for a quote request only", async () => {
    const api = routes();
    await openDrop(api);
    dropFiles([requestFile()]);
    await (await checkStatus()).findByText("Valid");
    await proposalPanel().findByRole("table", { name: "Answers of the draft" });
    const notes = proposalPanel().getAllByRole("note", { name: "Differences from a Postman call" });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toContain("out of play");
  });
});
