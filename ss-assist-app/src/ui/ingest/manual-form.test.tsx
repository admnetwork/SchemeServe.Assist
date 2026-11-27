// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";

// Slice 5 Task 3: the manual form. With a scheme open, "Add a submission" opens the drop. A .txt or .md file, or pasted
// text, becomes a source. Assist reads :initialise, runs the check with the defaults, and shows a "Required" row for
// each required question with no answer. Synthetic data only. No value comes from inputs/.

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

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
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

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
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

function chooseFile(file: File) {
  fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [file] } });
}

function submissionFile(name = "synthetic-submission.md", text = SUBMISSION_TEXT) {
  return new File([text], name, { type: "text/markdown" });
}

function row(name: string) {
  return within(proposalPanel().getByRole("group", { name }));
}

function callsTo(api: ReturnType<typeof routes>, path: string) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}${path}`) && new URL(call.url).pathname === path);
}

function checkBodies(api: ReturnType<typeof routes>): Body[] {
  return callsTo(api, CHECK_PATH).map((call) => JSON.parse(String(call.init.body)) as Body);
}

// The validation status shows once the scheme defaults and the set are read.
async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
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
    expect(proposalPanel().getByText(/One file, up to 200,000 characters/)).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: "New business" }).getAttribute("aria-pressed")).toBe("true");
    expect((proposalPanel().getByRole("button", { name: "Adjustment: open an On Cover case first" }) as HTMLButtonElement).disabled).toBe(true);
    expect(
      (proposalPanel().getByRole("button", { name: "Renewal: open an On Cover case on a renewable scheme first" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(contextPanel().getByText("No submission yet.")).toBeTruthy();
  });

  it("refuses a PDF in this phase and sends nothing", async () => {
    const api = await start();
    await openScheme();
    await openDrop();
    const before = api.calls.length;
    chooseFile(new File(["%PDF"], "broker.pdf", { type: "application/pdf" }));
    await proposalPanel().findByText("Assist cannot read this kind of file. Use a .txt or .md file, or paste the text.");
    expect(api.calls.length).toBe(before);
  });

  it("refuses two files at once", async () => {
    await start();
    await openScheme();
    await openDrop();
    const zone = proposalPanel().getByRole("group", { name: "Submission drop" });
    fireEvent.drop(zone, { dataTransfer: { files: [submissionFile("a.md"), submissionFile("b.md")] } });
    await proposalPanel().findByText("Drop one submission at a time.");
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
  it("drop, :initialise, check, three required rows, three answers, check again, Valid", async () => {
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
    // An answer does not run the check in this task. "Check now" does.
    expect(checkBodies(api)).toHaveLength(1);

    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now" }));
    await (await checkStatus()).findByText("Valid");
    const second = checkBodies(api)[1].answers;
    expect(second).toContainEqual({ questionName: "PolicyholderType", value: "Company" });
    expect(second).toContainEqual({ questionName: "RolloverYN", value: "No" });
    expect(second).toContainEqual({ questionName: "PropertyType", value: "Residential - Flat" });
    expect(second).toContainEqual({ questionName: "BrokerName", value: DEFAULT_BROKER });
    expect(callsTo(api, LOOKUP_PATH)).toHaveLength(1);
    // No Confirm in this phase, and no write.
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    const posts = api.calls.filter((call) => call.init.method !== undefined && call.init.method !== "GET" && call.url.startsWith(DEV));
    expect(posts.every((call) => new URL(call.url).pathname === CHECK_PATH)).toBe(true);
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

  it("says why the check did not run when :initialise fails", async () => {
    await start(routes({ [`${DEV}${INITIALISE_PATH}`]: () => json(500, { title: "Synthetic failure" }) }));
    await openScheme();
    await openDrop();
    chooseFile(submissionFile());
    await proposalPanel().findByText("Assist could not read the scheme defaults for new business. SchemeServe returned status 500.");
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
    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now" }));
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
    const context = screen.getByRole("region", { name: "Context" }).textContent ?? "";
    for (const value of [SUBMISSION_TEXT, "Synthetic Holdings", DEFAULT_BROKER, DETAIL_ANSWER]) {
      expect(stored).not.toContain(value);
      expect(lines).not.toContain(value);
      expect(conversation).not.toContain(value);
      expect(context).not.toContain(value);
    }
    // The submission text never leaves the browser in this phase.
    for (const call of api.calls) expect(String(call.init.body ?? "")).not.toContain("Synthetic Holdings");
  });
});
