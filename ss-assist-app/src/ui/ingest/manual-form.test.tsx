// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { ownLiveSession } from "../../../test/live-sessions";
import { col, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SESSION_ENDED_MESSAGE } from "../../client/cookie-session";
import { SEARCH_SIZE } from "../../client/schemes";
import { presentationPdf } from "../../../test/pdf-fixture";
import { syntheticDocx } from "../../../test/convert-fixtures";
import { App } from "../App";
import { LoopWorkspace } from "../LoopWorkspace";
import { PANEL_SIZES_KEY } from "../Workspace";

// The tests run the legacy build of pdf.js in Node. The page loads the browser build and its worker from its own origin.
vi.mock("../../jobs/submission/pdf-js", () => ({ loadPdfJs: () => import("pdfjs-dist/legacy/build/pdf.mjs") }));

// Slice 5 Task 3: the manual form. With a scheme open, "Add a submission" opens the drop. A .txt or .md file, or pasted
// text, becomes a source. Assist reads :initialise, runs the check with the defaults, and shows a "Required" row for
// each required question with no answer. Synthetic data only. No value comes from inputs/.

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
const LOOKUP_PATH = `/datalookups/${LOOKUP_ID}`;

// Values that must never reach a Source, a log line, the conversation, or browser storage.
const SUBMISSION_TEXT = "Synthetic submission: the insured is Synthetic Holdings Ltd, with one block of flats.";
const DEFAULT_BROKER = "Synthetic Default Broker";
const DETAIL_ANSWER = "Synthetic rollover detail";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

function schemePage(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items };
}

// The Published set: a start date that brings a rollover question into play, a rollover detail that a Yes brings into
// play, a policyholder type with a placeholder default, and a property type from a data lookup.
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

// GET /quote/schemes/{id}:initialise, in the shape of the saved dev reply. The values are synthetic.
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

type Body = { answers: { questionName: string; value: string }[] };

// POST /quote/{requestId}:validate-all. A required question with no answer is invalid, as Core's required rule says.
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
  return {
    dataLookupId: LOOKUP_ID,
    rowCount: 3,
    rows: [{ items: ["Residential - Flat", "R"] }, { items: ["Commercial - Shop", "C"] }, { items: ["Residential - Flat", "R2"] }],
  };
}

function routes(extra: Record<string, FetchHandler> = {}, base = DEV, environment: "dev" | "live" = "dev") {
  const DEV = base;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, schemePage([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    // The set that :initialise names, read by its id.
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${DEV}${INITIALISE_PATH}`]: () => json(200, initialiseReply()),
    [`${DEV}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body)),
    [`${DEV}${LOOKUP_PATH}`]: () => json(200, lookupReply()),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = routes(), hostname = PAGE.hostname) {
  render(<App fetch={api.fetch} page={{ ...PAGE, hostname }} />);
  await screen.findByText("Test Person");
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

async function openDrop() {
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
}

// The manual form: the person picks "by hand" before the drop, so the submission goes to no model (slice 5 Task 11).
function chooseFile(file: File) {
  fireEvent.click(proposalPanel().getByLabelText("Answer the required questions by hand"));
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

function submissionFile(name = "synthetic-submission.md", text = SUBMISSION_TEXT) {
  return new File([text], name, { type: "text/markdown" });
}

function row(name: string) {
  return within(proposalPanel().getByRole("group", { name }));
}

function callsTo(api: ReturnType<typeof routes>, path: string, base = DEV) {
  return api.calls.filter((call) => call.url.startsWith(`${base}${path}`) && new URL(call.url).pathname === path);
}

// Every call other than the session GET is a GET, or the :validate-all POST, on any base.
function expectOnlyReadsAndTheCheck(api: ReturnType<typeof routes>) {
  for (const call of api.calls) {
    const method = call.init.method ?? "GET";
    if (call.url === SESSION_URL) {
      expect(method).toBe("GET");
      continue;
    }
    if (method === "GET") continue;
    expect(method).toBe("POST");
    expect(new URL(call.url, "https://assist.invalid").pathname).toBe(CHECK_PATH);
  }
}

function checkBodies(api: ReturnType<typeof routes>): Body[] {
  return callsTo(api, CHECK_PATH).map((call) => JSON.parse(String(call.init.body)) as Body);
}

// The validation status shows once the scheme defaults and the set are read.
async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

// Answers the three Required rows. The last answer closes the last decision.
async function answerAll() {
  await row("D3 PropertyType").findByRole("button", { name: "Residential - Flat" });
  fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
  fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "No" }));
  fireEvent.click(row("D3 PropertyType").getByRole("button", { name: "Residential - Flat" }));
}

function checkButtons(): string[] {
  return proposalPanel()
    .queryAllByRole("button", { name: /^Check / })
    .map((button) => button.textContent ?? "");
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the submission drop", () => {
  it("opens from the subject bar with a scheme open, with its purpose", async () => {
    await start();
    expect(screen.queryByRole("button", { name: "Add a submission" })).toBeNull();
    await openScheme();
    await openDrop();
    expect(proposalPanel().getByText("Drop a submission here, or paste its text")).toBeTruthy();
    expect(proposalPanel().getByText(/Up to 200,000 characters in all/)).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: "New business" }).getAttribute("aria-pressed")).toBe("true");
    // Slice 5 Task 16: with no case open, the adjustment is off, and the reason shows.
    expect((proposalPanel().getByRole("button", { name: "Adjustment" }) as HTMLButtonElement).disabled).toBe(true);
    expect(proposalPanel().getByText("Open an On Cover case of this scheme first.")).toBeTruthy();
    // Slice 5 Task 17: with no case open, the renewal is off, and the reason names the two conditions.
    expect((proposalPanel().getByRole("button", { name: "Renewal" }) as HTMLButtonElement).disabled).toBe(true);
    expect(contextPanel().getByText("No submission yet.")).toBeTruthy();
    // The purposes that this phase does not take are off for assistive technology too.
    for (const name of ["Adjustment", "Renewal"]) {
      expect(proposalPanel().getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }
    // New business has a Confirm in part 3 (slice 5 Task 14). The lead says that only it writes.
    expect(proposalPanel().getByText(/Nothing is written until you press Confirm in part 3\./)).toBeTruthy();
    expect(proposalPanel().queryByText(/Nothing is written in this phase/)).toBeNull();
  });

  // Slice 5 Task 18: a DOCX goes to the Worker for conversion, with no file name. The converted text is the source.
  it("converts a DOCX through the Worker, and the source row says that the file was converted", async () => {
    const api = await start(routes({ "/apps/assist/api/convert": () => json(200, { text: SUBMISSION_TEXT }) }));
    await openScheme();
    await openDrop();
    chooseFile(new File([syntheticDocx()], "broker.docx"));
    await contextPanel().findByText("broker.docx");
    expect(contextPanel().getByText("Converted from DOCX")).toBeTruthy();
    expect(contextPanel().getByText(`${SUBMISSION_TEXT.length} characters`)).toBeTruthy();
    const converts = api.calls.filter((call) => call.url === "/apps/assist/api/convert");
    expect(converts).toHaveLength(1);
    expect(converts[0].init.body).not.toBeInstanceOf(File);
    await (await checkStatus()).findByText("Invalid: 3 questions");
  });

  // Slice 5 Task 18b: the browser reads a PDF with pdf.js. The PDF never goes to the Worker. The pages that Assist
  // could not read show in the source row and in a note before the decisions.
  it("reads a PDF in the browser, sends nothing to the convert route, and names the pages not read", async () => {
    const api = await start(routes({ "/apps/assist/api/convert": () => json(500, { error: "never" }) }));
    await openScheme();
    await openDrop();
    chooseFile(new File([presentationPdf()], "broker.pdf", { type: "application/pdf" }));
    await contextPanel().findByText("broker.pdf", undefined, { timeout: 5000 });
    expect(contextPanel().getByText("Converted from PDF. Pages not read: 4, 5.")).toBeTruthy();
    expect(api.calls.filter((call) => call.url === "/apps/assist/api/convert")).toHaveLength(0);
    await (await checkStatus()).findByText("Invalid: 3 questions");
    const note = proposalPanel().getByRole("list", { name: "Pages not read" });
    expect(within(note).getByText("Page 4: The page has no text layer.")).toBeTruthy();
    expect(within(note).getByText("Page 5: The page has a box glyph that Assist does not know: U+F071 in Wingdings-Regular.")).toBeTruthy();
    // pdf.js reads the five pages in Node. That can take more than the default time of a test.
  }, 20_000);

  it("ends the session when the convert route answers 401", async () => {
    await start(routes({ "/apps/assist/api/convert": () => json(401, { error: "unauthenticated" }) }));
    await openScheme();
    await openDrop();
    chooseFile(new File([syntheticDocx()], "broker.docx"));
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
  });

  // Slice 5 Task 18f: two files in one drop give one bundle, with a bundle row and a row for each file.
  it("reads two files at once as one bundle", async () => {
    await start();
    await openScheme();
    await openDrop();
    const zone = proposalPanel().getByRole("group", { name: "Submission drop" });
    fireEvent.drop(zone, { dataTransfer: { files: [submissionFile("a.md"), submissionFile("b.md", "Synthetic second file.")] } });
    await contextPanel().findByText("Bundle of 2 files");
    expect(contextPanel().getByText("2 files read.")).toBeTruthy();
    expect(contextPanel().getByText("a.md")).toBeTruthy();
    expect(contextPanel().getByText("File 2.")).toBeTruthy();
  });

  it("takes pasted text as a source", async () => {
    await start();
    await openScheme();
    await openDrop();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByLabelText("Submission text"), { target: { value: SUBMISSION_TEXT } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Use this text" }));
    await contextPanel().findByText("Pasted text");
    expect(contextPanel().getByText(`${SUBMISSION_TEXT.length} characters`)).toBeTruthy();
  });
});

describe("the manual form", () => {
  it("lists every question in play, so that the person can change a default that asks nothing", async () => {
    const api = await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    const details = proposalPanel().getByText(/^All questions \(\d+\)$/).closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.change(proposalPanel().getByRole("searchbox", { name: "Find a question or an answer" }), { target: { value: "broker" } });
    const broker = () => within(proposalPanel().getByRole("listitem", { name: "Question BrokerName" }));
    expect(broker().getByText(`${DEFAULT_BROKER} (the scheme default)`)).toBeTruthy();
    fireEvent.click(broker().getByRole("button", { name: "Change the answer of Broker name" }));
    fireEvent.change(broker().getByRole("textbox", { name: "Broker name" }), { target: { value: "Synthetic Brokers" } });
    fireEvent.click(broker().getByRole("button", { name: "Save" }));
    expect(broker().getByText("Synthetic Brokers (you)")).toBeTruthy();
    await answerAll();
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api).at(-1)!.answers.find((answer) => answer.questionName === "BrokerName")?.value).toBe("Synthetic Brokers");
  });

  it("drop, :initialise, check, three required rows, three answers, the check by itself, Valid", async () => {
    const api = await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());

    // The submission is a source in Context, with its name and size.
    await contextPanel().findByText("synthetic-submission.md");
    expect(contextPanel().getByText(`${SUBMISSION_TEXT.length} characters`)).toBeTruthy();

    // Assist reads :initialise for new business, and runs the check with the defaults.
    await (await checkStatus()).findByText("Invalid: 3 questions");
    const initialise = callsTo(api, INITIALISE_PATH);
    expect(initialise).toHaveLength(1);
    expect(initialise[0].init.method).toBe("GET");
    expect(new URL(initialise[0].url).search).toBe("?quoteStage=Quote&quoteType=FirstPremium");
    const first = checkBodies(api);
    expect(first).toHaveLength(1);
    const firstNames = first[0].answers.map((answer) => answer.questionName);
    // The placeholder default is left out, and the date token goes out as a date.
    expect(firstNames).not.toContain("PolicyholderType");
    expect(first[0].answers.find((answer) => answer.questionName === "Start_Date")?.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Core's messages show as plain text.
    expect((await checkStatus()).getByText("This question is required for PolicyholderType")).toBeTruthy();

    // Three "Required" rows, with the question's own control.
    const rows = proposalPanel().getAllByRole("group", { name: /^D\d+ / });
    expect(rows.map((item) => item.getAttribute("aria-label"))).toEqual(["D1 PolicyholderType", "D2 RolloverYN", "D3 PropertyType"]);
    // The lookup is read once, and its first column gives the options.
    await row("D3 PropertyType").findByRole("button", { name: "Commercial - Shop" });
    expect(row("D3 PropertyType").getAllByRole("button", { name: "Residential - Flat" })).toHaveLength(1);
    expect(callsTo(api, LOOKUP_PATH)).toHaveLength(1);
    expect(callsTo(api, LOOKUP_PATH)[0].init.method).toBe("GET");

    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
    fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "No" }));
    fireEvent.click(row("D3 PropertyType").getByRole("button", { name: "Residential - Flat" }));
    expect(row("D1 PolicyholderType").getByText("Answered by you")).toBeTruthy();
    // The last answer closes the last decision, so the check runs by itself.
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api)).toHaveLength(2);
    const second = checkBodies(api)[1].answers;
    expect(second).toContainEqual({ questionName: "PolicyholderType", value: "Company" });
    expect(second).toContainEqual({ questionName: "RolloverYN", value: "No" });
    expect(second).toContainEqual({ questionName: "PropertyType", value: "Residential - Flat" });
    expect(second).toContainEqual({ questionName: "BrokerName", value: DEFAULT_BROKER });
    expect(callsTo(api, LOOKUP_PATH)).toHaveLength(1);
    // With the check Valid, the new business proposal shows its Confirm (slice 5 Task 14), for the quote and the attach
    // (Task 15). Nothing is written without it.
    expect(await proposalPanel().findByRole("button", { name: "Confirm 2 changes on dev" })).toBeTruthy();
    expectOnlyReadsAndTheCheck(api);
  });

  // Task 9q, sub-task 1a (2026-11-30): a set on labs stores a DropDown default as "&#163;2,500", and Core's check refuses
  // it. The body sends the option that the decoded default is. Synthetic values only.
  it("sends the option for a default with an HTML entity, in the check body", async () => {
    const money = ["£2,500", "£5,000"].map((value) => ({ key: value, value }));
    const withLimit = () => {
      const set = questionSet();
      set.questionPages[0].questions.push(q("SignsLimit", "DropDown", { text: "Signs limit", defaultValue: "&#163;2,500", options: money }));
      return JSON.parse(JSON.stringify(set)) as unknown;
    };
    const reply = { ...initialiseReply(), answers: [...initialiseReply().answers, { questionName: "SignsLimit", value: "&#163;2,500" }] };
    const api = await start(
      routes({
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, withLimit()),
        [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, withLimit()),
        [`${DEV}${INITIALISE_PATH}`]: () => json(200, reply),
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect(checkBodies(api)[0].answers).toContainEqual({ questionName: "SignsLimit", value: "£2,500" });
  });

  it("names the question set and each lookup in Context, and keeps the ids out of the names", async () => {
    const named = { ...lookupReply(), displayName: "Synthetic property types" };
    await start(routes({ [`${DEV}${LOOKUP_PATH}`]: () => json(200, named) }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect(await contextPanel().findByText("Synthetic property types")).toBeTruthy();
    expect(contextPanel().getByText("Question set, new business")).toBeTruthy();
    // Slice 7 Task 19: the cards of the set and of the lookup that the ingestion read have Show.
    expect(contextPanel().getByRole("button", { name: "Show Question set, new business" })).toBeTruthy();
    expect(contextPanel().getByRole("button", { name: "Show Synthetic property types" })).toBeTruthy();
    expect(contextPanel().queryByText(`Data lookup ${LOOKUP_ID}`)).toBeNull();
    expect(contextPanel().queryByText(`Question set ${QUESTION_SET_ID}`)).toBeNull();
  });

  it("names a lookup with no name by its id", async () => {
    await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    expect(await contextPanel().findByText(`Data lookup ${LOOKUP_ID}`)).toBeTruthy();
  });

  it("shows a required question that a trigger brings into play after the answer that triggers it", async () => {
    await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect(proposalPanel().queryByRole("group", { name: /RolloverDetail$/ })).toBeNull();
    fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "Yes" }));
    const detail = await proposalPanel().findByRole("group", { name: "D3 RolloverDetail" });
    expect(within(detail).getByLabelText("Rollover detail").tagName).toBe("TEXTAREA");
    expect(row("D4 PropertyType")).toBeTruthy();
  });

  it("says plainly when the check gives Invalid and names no question", async () => {
    const reply = {
      requestId: REQUEST_ID,
      schemeId: SCHEME_ID,
      questionSetId: QUESTION_SET_ID,
      status: "Invalid",
      pages: {},
      // Only a _Row0 cell failed. readDryRun keeps the _Row# form only.
      questions: { MP_Units_Row0: { isVisible: true, isValid: false, validationError: "Synthetic message" } },
    };
    await start(routes({ [`${DEV}${CHECK_PATH}`]: () => json(200, reply) }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid");
    expect(
      (await checkStatus()).getByText("SchemeServe named no question that Assist can show. A saved default of a table or multi-page row may have failed the check."),
    ).toBeTruthy();
  });

  // R24: Core skips "_Row#0" of a table, and with no later row it refuses each column by its name with no row.
  describe("a table with one row", () => {
    const start24 = async (rowValue: string) => {
      const questions = [
        q("Any_Loss", "Radio", { required: true, text: "Any loss?", options: yesNo() }),
        q("Loss", "TableControl", { columns: [col("Cause", "Text", { required: true, text: "Cause of the loss" })] }),
      ];
      const set = { ...setOf([page("Page1", questions, [show("Loss", rule("Any_Loss", "EQUAL", "String", "Yes"))])]), schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
      const reply = {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: QUESTION_SET_ID,
        status: "Invalid",
        pages: { Page1: { isVisible: true, isValid: false } },
        questions: { Loss_Cause: { isVisible: true, isValid: false, validationError: "This question is required for Loss_Cause" } },
      };
      await start(
        routes({
          [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, set),
          [`${DEV}${INITIALISE_PATH}`]: () => json(200, { ...initialiseReply(), answers: [{ questionName: "Any_Loss", value: "Yes" }, { questionName: "Loss_Cause_Row#0", value: rowValue }] }),
          [`${DEV}${CHECK_PATH}`]: () => json(200, reply),
        }),
      );
      await openScheme();
      await openDrop();
      chooseFile(submissionFile());
    };

    it("asks for the cell of the first row once, when it has no answer", async () => {
      await start24("");
      await (await checkStatus()).findByText("Invalid: 1 question");
      expect(proposalPanel().getAllByRole("group", { name: /Loss_Cause/ })).toHaveLength(1);
      expect((await checkStatus()).getByText("Loss_Cause_Row#0")).toBeTruthy();
    });

    it("names the platform fault and asks nothing, when the first row has its answer", async () => {
      await start24("Burst pipe");
      const status = await checkStatus();
      await status.findByText("Invalid");
      expect(status.getByText(/The platform does not read the first row of a table\./)).toBeTruthy();
      expect(within(status.getByRole("list", { name: "Table columns that the platform cannot check" })).getByText("Loss_Cause")).toBeTruthy();
      expect(proposalPanel().queryByRole("group", { name: /Loss_Cause/ })).toBeNull();
    });

    it("links to the cell of the row, and to the answer that shows the table", async () => {
      await start24("Burst pipe");
      const question = (name: string) => within(proposalPanel().getByRole("listitem", { name: `Question ${name}` }));
      const link = async (name: string) => (await checkStatus()).findByRole("button", { name });
      fireEvent.click(await link("Change the answer of Cause of the loss, row 1"));
      expect(document.activeElement).toBe(question("Loss_Cause_Row#0").getByRole("textbox"));
      fireEvent.click(question("Loss_Cause_Row#0").getByRole("button", { name: "Cancel" }));
      fireEvent.click(await link("Change the answer of Any loss?"));
      fireEvent.click(question("Any_Loss").getByRole("button", { name: "No" }));
      expect(proposalPanel().queryByRole("listitem", { name: "Question Loss_Cause_Row#0" })).toBeNull();
    });
  });

  it("says why the check did not run when :initialise fails", async () => {
    await start(routes({ [`${DEV}${INITIALISE_PATH}`]: () => json(500, { title: "Synthetic failure" }) }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    expect(await proposalPanel().findByText("Assist could not read the scheme defaults for new business. SchemeServe returned status 500.")).toBeTruthy();
  });

  it("never puts the submission, an answer, or a default in a Source, a log line, the conversation, or browser storage", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    const api = await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    fireEvent.click(row("D2 RolloverYN").getByRole("button", { name: "Yes" }));
    const detail = await proposalPanel().findByRole("group", { name: "D3 RolloverDetail" });
    fireEvent.change(within(detail).getByLabelText("Rollover detail"), { target: { value: DETAIL_ANSWER } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checkBodies(api)).toHaveLength(2));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = [localStorage, sessionStorage]
      .flatMap((store) => Array.from({ length: store.length }, (_, index) => store.getItem(store.key(index) ?? "") ?? ""))
      .join("\n");
    const lines = logged.map((item) => (item instanceof Error ? item.message : String(item))).join("\n");
    const conversation = screen.getByRole("log").textContent ?? "";
    // Part 1 Context shows each Source.
    const panel = screen.getByRole("region", { name: "Context" }).cloneNode(true) as HTMLElement;
    // The card of the submission shows its text on the page. No Source holds it.
    panel.querySelector('[aria-label="Submission text"]')!.remove();
    const context = panel.textContent ?? "";
    for (const value of [SUBMISSION_TEXT, "Synthetic Holdings", DEFAULT_BROKER, DETAIL_ANSWER]) {
      expect(stored).not.toContain(value);
      expect(lines).not.toContain(value);
      expect(conversation).not.toContain(value);
      expect(context).not.toContain(value);
    }
    // The submission text never leaves the browser in this phase.
    for (const call of api.calls) expect(String(call.init.body ?? "")).not.toContain("Synthetic Holdings");
    // The Worker gets no submission, no answer, and no default.
    const workerCalls = api.calls.filter((call) => call.url.startsWith("/"));
    expect(workerCalls.length).toBeGreaterThan(0);
    for (const call of workerCalls) {
      const sent = `${call.url}\n${String(call.init.body ?? "")}`;
      for (const value of [SUBMISSION_TEXT, "Synthetic Holdings", DEFAULT_BROKER, DETAIL_ANSWER, "Today", "- Select -"]) {
        expect(sent).not.toContain(value);
      }
    }
  });
});

describe("the manual form, its scheme, and live", () => {
  it("refuses a question set that belongs to another scheme", async () => {
    const other = { ...questionSet(), schemeId: SCHEME_ID + 1 };
    const api = await start(routes({ [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(other))) }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await proposalPanel().findByText("The question set that the scheme defaults name belongs to another scheme.");
    expect(callsTo(api, CHECK_PATH)).toHaveLength(0);
    expect(proposalPanel().queryByRole("group", { name: /^D\d+ / })).toBeNull();
  });

  it("shows no read-only banner on live in a cookie session, because the session can write", async () => {
    await start(routes({}, LIVE, "live"), "acme.schemeserve.com");
    await openScheme();
    await openDrop();
    expect(proposalPanel().queryByText("On live, Assist sends the check only.")).toBeNull();
  });

  it("shows the live banner, and sends the check and no other POST in an own session on live", async () => {
    const api = routes({}, LIVE, "live");
    render(<LoopWorkspace session={await ownLiveSession()} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
    await openScheme();
    await openDrop();
    expect(proposalPanel().getByText("On live, Assist sends the check only.").parentElement?.textContent).toBe("On live, Assist sends the check only. SchemeServe saves a copy of each check.");
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect(callsTo(api, CHECK_PATH, LIVE)).toHaveLength(1);
    expect(callsTo(api, CHECK_PATH, LIVE)[0].init.method).toBe("POST");
    // On live the check runs by itself in the same way.
    await answerAll();
    await (await checkStatus()).findByText("Valid");
    expect(callsTo(api, CHECK_PATH, LIVE)).toHaveLength(2);
    expect(callsTo(api, CHECK_PATH, LIVE).every((call) => call.init.method === "POST")).toBe(true);
    expectOnlyReadsAndTheCheck(api);
  });

  it("clears the form on Remove the submission", async () => {
    await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    leaveWork();
    await proposalPanel().findByText("Drop a submission here, or paste its text");
    expect(contextPanel().getByText("No submission yet.")).toBeTruthy();
    expect(contextPanel().queryByText("synthetic-submission.md")).toBeNull();
    // A new drop starts from the defaults, with no answer of the person.
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect(row("D1 PolicyholderType").getByRole("button", { name: "Company" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("clears the form when the person opens another scheme", async () => {
    const otherId = SCHEME_ID + 1;
    const otherName = "Synthetic other scheme";
    const otherScheme = { ...scheme(), schemeId: otherId, name: otherName };
    const otherSet = JSON.parse(JSON.stringify({ ...questionSet(), schemeId: otherId }));
    await start(
      routes({
        [`${DEV}/schemes/`]: () => json(200, schemePage([scheme(), otherScheme])),
        [`${DEV}/schemes/${otherId}`]: () => json(200, otherScheme),
        [`${DEV}/questionsets/scheme/${otherId}/saved`]: () => json(200, otherSet),
        [`${DEV}/questionsets/scheme/${otherId}/published`]: () => json(200, otherSet),
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    // With a scheme open, "Open or find" shows the find panel. Its "Change scheme" opens the scheme search.
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Change scheme" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${otherName}, id ${otherId}` }));
    leaveWork();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${otherName}` });
    await openDrop();
    expect(proposalPanel().getByText("Drop a submission here, or paste its text")).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: /^D\d+ / })).toBeNull();
    expect(contextPanel().getByText("No submission yet.")).toBeTruthy();
  });
});

describe("the check by itself, and stale (slice 5 Task 4)", () => {
  it("shows Checking while a check is in flight, with no check button", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}${CHECK_PATH}`]: () => held.promise }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    const checking = await (await checkStatus()).findByText("Checking");
    expect(checking.closest(".working-line")).not.toBeNull();
    // The validation check box is the one live region. The working line in it adds none.
    expect(checking.closest("[aria-live]")).toBeNull();
    // Checking shows once the request is sent, with the count of answers sent.
    // The defaults give 5 answers. The placeholder is left out.
    expect((await checkStatus()).getByText("Sent 5 answers.")).toBeTruthy();
    expect(checkButtons()).toEqual([]);
    held.resolve(json(200, checkReply({ answers: [] })));
    await (await checkStatus()).findByText("Invalid: 3 questions");
    expect((await checkStatus()).getByText("The check runs again after each change.")).toBeTruthy();
    // A result for the current answers needs no button.
    expect(checkButtons()).toEqual([]);
  });

  it("shows Not checked with Check now anyway after an answer while decisions are open, and sends nothing by itself", async () => {
    const api = await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Company" }));
    const status = await checkStatus();
    await status.findByText("Not checked");
    // The old result does not show as the current one.
    expect(status.queryByText("Invalid: 3 questions")).toBeNull();
    expect(status.queryByText("This question is required for PolicyholderType")).toBeNull();
    expect(checkButtons()).toEqual(["Check now anyway"]);
    expect(status.getByText("2 decisions are open.")).toBeTruthy();
    await settle();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(checkBodies(api)).toHaveLength(1);

    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now anyway" }));
    await (await checkStatus()).findByText("Invalid: 2 questions");
    expect(checkBodies(api)).toHaveLength(2);
    expect(checkButtons()).toEqual([]);
  });

  it("runs the check by itself once no decision is open, and shows Valid", async () => {
    const api = await start();
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    await answerAll();
    const status = await checkStatus();
    await status.findByText("Valid");
    expect(status.getByText(/with 6 answers\.$/)).toBeTruthy();
    expect(checkBodies(api)).toHaveLength(2);
    expect(checkButtons()).toEqual([]);
  });

  it("shows Stale with Check again when an answer changed and the platform did not answer the new check", async () => {
    let failing = false;
    const api = await start(
      routes({
        [`${DEV}${CHECK_PATH}`]: (_url, init) => (failing ? json(500, { title: "Synthetic failure" }) : json(200, checkReply(JSON.parse(String(init.body)) as Body))),
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    await answerAll();
    await (await checkStatus()).findByText("Valid");

    failing = true;
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Individual" }));
    const status = await checkStatus();
    await status.findByText("Stale");
    expect(status.queryByText("Valid")).toBeNull();
    expect(status.getByText("Assist did not run the check. SchemeServe returned status 500.")).toBeTruthy();
    expect(checkButtons()).toEqual(["Check again"]);
    expect(checkBodies(api)).toHaveLength(3);

    failing = false;
    fireEvent.click(proposalPanel().getByRole("button", { name: "Check again" }));
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api)).toHaveLength(4);
    expect(checkBodies(api)[3].answers).toContainEqual({ questionName: "PolicyholderType", value: "Individual" });
    expect(checkButtons()).toEqual([]);
  });

  it("drops the reply of an older check when a newer check is in flight", async () => {
    const held = deferred<Response>();
    let count = 0;
    const api = await start(
      routes({
        [`${DEV}${CHECK_PATH}`]: (_url, init) => {
          count += 1;
          if (count === 2) return held.promise;
          return json(200, checkReply(JSON.parse(String(init.body)) as Body));
        },
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText("Invalid: 3 questions");
    await answerAll();
    await waitFor(() => expect(checkBodies(api)).toHaveLength(2));
    await (await checkStatus()).findByText("Checking");

    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Individual" }));
    await (await checkStatus()).findByText("Valid");
    expect(checkBodies(api)).toHaveLength(3);

    held.resolve(
      json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: QUESTION_SET_ID,
        status: "Invalid",
        pages: {},
        questions: { PolicyholderType: { isVisible: true, isValid: false, validationError: "Synthetic older message" } },
      }),
    );
    await settle();
    const status = await checkStatus();
    expect(status.getByText("Valid")).toBeTruthy();
    expect(screen.queryByText("Synthetic older message")).toBeNull();
  });

  it("makes a question that the check names an Invalid decision row, linked to its message", async () => {
    const message = "<b>Synthetic</b> broker message";
    const api = await start(
      routes({
        [`${DEV}${CHECK_PATH}`]: (_url, init) => {
          const reply = checkReply(JSON.parse(String(init.body)) as Body);
          return json(200, {
            ...reply,
            status: "Invalid",
            questions: { ...reply.questions, BrokerName: { isVisible: true, isValid: false, validationError: message } },
          });
        },
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    const status = await checkStatus();
    await status.findByText("Invalid: 4 questions");
    const broker = row("D4 BrokerName");
    expect(broker.getByText("Invalid")).toBeTruthy();
    expect(broker.getByText("Needs you")).toBeTruthy();
    // Core's message shows as plain text only.
    expect(broker.getByText(message)).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    // The status links each named question to its row.
    fireEvent.click(status.getByRole("button", { name: "Go to D4" }));
    expect(document.activeElement).toBe(proposalPanel().getByRole("group", { name: "D4 BrokerName" }));

    // The Invalid row is open, so the three answers do not run the check by itself.
    await answerAll();
    await (await checkStatus()).findByText("Not checked");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(checkBodies(api)).toHaveLength(1);
    expect(checkButtons()).toEqual(["Check now anyway"]);

    // A typed answer closes the row. The message from the older check shows its time.
    fireEvent.change(row("D4 BrokerName").getByLabelText("Broker name"), { target: { value: "Synthetic broker" } });
    expect(row("D4 BrokerName").getByText("Answered by you")).toBeTruthy();
    expect(row("D4 BrokerName").getByText(/^From the check at /)).toBeTruthy();
    // A text answer waits longer than a choice before the check runs by itself.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(checkBodies(api)).toHaveLength(1);
    expect((await checkStatus()).getByText("Not checked")).toBeTruthy();
    await waitFor(() => expect(checkBodies(api)).toHaveLength(2), { timeout: 3000 });
    // The check of these answers still names the row, so the row is open again.
    await (await checkStatus()).findByText("Invalid: 1 question");
    expect(row("D4 BrokerName").getByText("Needs you")).toBeTruthy();
    expect(row("D4 BrokerName").queryByText(/^From the check at /)).toBeNull();
  });
});

describe("the parts of a composite question", () => {
  it("gives each part of a name and an address its own labelled control, and sends each value under its part name", async () => {
    const set = {
      ...setOf([
        page("Page1", [
          q("Contact_Name", "Client.ContactName", {
            required: true,
            text: "Contact name",
            options: [
              { key: "-select-", value: "-select-" },
              { key: "Mr", value: "Mr" },
              { key: "Ms", value: "Ms" },
            ],
          }),
          q("Correspondence_Address", "Address", { required: true, text: "Correspondence address" }),
          q("ContactEmail", "Client.Email", { required: true, text: "Contact email" }),
        ]),
      ]),
      schemeId: SCHEME_ID,
      questionSetId: QUESTION_SET_ID,
    };
    const api = await start(
      routes({
        [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(set))),
        [`${DEV}${INITIALISE_PATH}`]: () => json(200, { ...initialiseReply(), answers: [] }),
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText(/^Invalid/);
    const name = row("D1 Contact_Name");
    expect(name.getAllByRole("button", { name: "Mr" })).toHaveLength(1);
    expect(name.queryByRole("button", { name: "-select-" })).toBeNull();
    expect(name.getAllByRole("textbox")).toHaveLength(2);
    for (const label of ["Title", "First name", "Surname"]) expect(name.getByText(label)).toBeTruthy();
    const address = row("D2 Correspondence_Address");
    expect(address.getAllByRole("textbox")).toHaveLength(5);
    for (const label of ["Address line 1", "Address line 2", "Town or city", "County", "Postcode"]) expect(address.getByText(label)).toBeTruthy();

    fireEvent.click(name.getByRole("button", { name: "Ms" }));
    fireEvent.change(name.getByLabelText("Contact name, First name"), { target: { value: "Synthetic" } });
    fireEvent.change(name.getByLabelText("Contact name, Surname"), { target: { value: "Person" } });
    fireEvent.change(address.getByLabelText("Correspondence address, Address line 1"), { target: { value: "1 Synthetic Street" } });
    const email = row("D3 ContactEmail");
    expect(email.getAllByRole("textbox")).toHaveLength(1);
    fireEvent.change(email.getByLabelText("Contact email, Email"), { target: { value: "person@example.invalid" } });
    fireEvent.change(address.getByLabelText("Correspondence address, Town or city"), { target: { value: "Synthetic Town" } });
    fireEvent.change(address.getByLabelText("Correspondence address, Postcode"), { target: { value: "ZZ1 1ZZ" } });
    // The last answer closes the last decision, so the check runs by itself.
    await waitFor(() => expect(checkBodies(api)).toHaveLength(2));
    const sent = checkBodies(api)[1].answers;
    expect(sent).toContainEqual({ questionName: "Contact_Name_Title", value: "Ms" });
    expect(sent).toContainEqual({ questionName: "Contact_Name_Firstname", value: "Synthetic" });
    expect(sent).toContainEqual({ questionName: "Contact_Name_Surname", value: "Person" });
    expect(sent).toContainEqual({ questionName: "Correspondence_Address_AddressLine1", value: "1 Synthetic Street" });
    expect(sent).toContainEqual({ questionName: "Correspondence_Address_Postcode", value: "ZZ1 1ZZ" });
    expect(sent).toContainEqual({ questionName: "Correspondence_Address_TownCity", value: "Synthetic Town" });
    // Core compares the email with its confirmation, so both names hold the same value.
    expect(sent).toContainEqual({ questionName: "ContactEmail_Email", value: "person@example.invalid" });
    expect(sent).toContainEqual({ questionName: "ContactEmail_ConfirmEmail", value: "person@example.invalid" });
    // The empty optional parts do not keep the row open, so the check ran by itself.
    expect(row("D2 Correspondence_Address").getByText("Answered by you")).toBeTruthy();
  });

  it("waits the typed delay after the email box, though the row also sends the confirmation", async () => {
    const set = {
      ...setOf([page("Page1", [q("ContactEmail", "Client.Email", { required: true, text: "Contact email" })])]),
      schemeId: SCHEME_ID,
      questionSetId: QUESTION_SET_ID,
    };
    const api = await start(
      routes({
        [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(set))),
        [`${DEV}${INITIALISE_PATH}`]: () => json(200, { ...initialiseReply(), answers: [] }),
      }),
    );
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await (await checkStatus()).findByText(/^Invalid/);
    expect(checkBodies(api)).toHaveLength(1);
    fireEvent.change(row("D1 ContactEmail").getByLabelText("Contact email, Email"), { target: { value: "person@example.invalid" } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(checkBodies(api)).toHaveLength(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(checkBodies(api)).toHaveLength(2);
  });
});
