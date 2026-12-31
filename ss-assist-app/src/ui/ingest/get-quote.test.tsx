// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { lockRoutes } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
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
const SECOND = "Second request.";
const OUTDATED = "A Publish of this scheme ran after Assist read its questions and defaults. Read them again before you confirm.";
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
  // Each publish makes a new template id, as Core does.
  let nextId = QUESTION_SET_ID;
  const publishedNames = () => (published.questionPages as { questions: { formName: string }[] }[]).flatMap((item) => item.questions.map((question) => question.formName));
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
      published = { ...saved, questionSetId: ++nextId };
      saved = published;
      return json(200, published);
    },
    ...Object.fromEntries([0, 1, 2, 3].map((n) => [`${DEV}/questionsets/${QUESTION_SET_ID + n}`, () => json(200, published)])),
    [`${DEV}/datalookups/`]: () => json(200, pageOf([], 100)),
    ...lockRoutes(DEV),
    [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () =>
      json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: published.questionSetId,
        answers: [
          { questionName: "PolicyholderType", value: "- Select -" },
          { questionName: "BrokerName", value: "Synthetic Default Broker" },
          { questionName: "InsuredName", value: INSURED },
        ].filter((answer) => publishedNames().includes(answer.questionName)),
        quoteType: "First Premium",
        quoteStage: "Quote",
      }),
    [`${DEV}/quote/${REQUEST_ID}:validate-all`]: (_url, init) => {
      const { answers } = JSON.parse(String(init.body)) as { answers: Answer[] };
      const valid = !publishedNames().includes("PolicyholderType") || answers.some((answer) => answer.questionName === "PolicyholderType" && answer.value !== "");
      return json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: published.questionSetId,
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
    await result.findByText(`The new case is ${CASE_ID}.`);
    expect(result.getByText(new RegExp(`the record id ${RECORD_ID}\\.`))).toBeTruthy();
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
    leaveWork();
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
    leaveWork();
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

  it("moves the focus to the title when the form opens, and when the person removes it", async () => {
    const api = server();
    await publish(api);
    await waitFor(() => expect(getQuote()?.disabled).toBe(false));
    getQuote()!.focus();
    fireEvent.click(getQuote()!);
    const title = await panel().findByRole("heading", { name: FORM_TITLE });
    expect(document.activeElement).toBe(title);
    await answerForm();
    const remove = panel().getByRole("button", { name: "Remove the form" });
    remove.focus();
    fireEvent.click(remove);
    leaveWork();
    expect(document.activeElement).toBe(panel().getByRole("heading", { name: "Quote from a submission: no proposal open" }));
  });

  it("is off with a reason while other work runs", async () => {
    let answer = () => {};
    let acts = 0;
    const wait = new Promise<void>((resolve) => (answer = resolve));
    const api = server({
      "/apps/assist/api/act": async () => {
        acts += 1;
        if (acts > 1) await wait;
        return json(200, { changes: [CHANGE], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] });
      },
    });
    await publish(api);
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: SECOND } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    backToPublish();
    const button = await waitFor(() => {
      const found = getQuote();
      expect(found?.disabled).toBe(true);
      return found!;
    });
    expect(button.getAttribute("aria-describedby")).toBe(panel().getByText("Assist is busy with other work. Wait for it to finish.").id);
    await act(async () => answer());
  });
});

// Review of Task 47, point 3: a Publish makes the check of an open form or an open submission old.
describe("a Publish while a form or a submission is open", { timeout: TIME_LIMIT }, () => {
  const OPTIONAL_AGAIN: OneChange = { op: "update-question", formName: "BrokerName", field: "required", value: false };
  // The act double gives CHANGE first, then the given change, then OPTIONAL_AGAIN.
  function twoChanges(second: OneChange, extra: Record<string, FetchHandler> = {}) {
    let acts = 0;
    return server({ "/apps/assist/api/act": () => json(200, { changes: [[CHANGE, second, OPTIONAL_AGAIN][acts++]], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] }), ...extra });
  }

  async function dropByHand() {
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(await panel().findByLabelText("Answer the required questions by hand"));
    fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [new File(["Synthetic submission text."], "synthetic.md", { type: "text/markdown" })] } });
  }

  // Publish the second change, then go back to the form.
  async function publishAgain(api: Api, n = 3) {
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: SECOND } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await panel().findByRole("heading", { name: `Proposal ${n}: ${SECOND}` });
    fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
    await panel().findByRole("list", { name: "Results" });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(callsTo(api, `/questionsets/scheme/${SCHEME_ID}:publish`)).toHaveLength(n - 1);
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  }

  const confirm = () => panel().getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
  const readAgain = () => panel().getByRole("button", { name: "Read and check again" });
  const INSURED_REQUIRED: OneChange = { op: "update-question", formName: "InsuredName", field: "required", value: true };

  it.each(["form", "submission"])("turns Confirm off for a %s until the person reads and checks again, and keeps the answers", async (kind) => {
    const api = twoChanges(INSURED_REQUIRED);
    if (kind === "form") await openForm(api);
    else {
      await publish(api);
      await dropByHand();
    }
    await answerForm();
    expect(confirm().disabled).toBe(false);
    await publishAgain(api);

    expect(panel().getByText(OUTDATED)).toBeTruthy();
    expect(confirm().disabled).toBe(true);
    expect(panel().getByText("The scheme changed after the check")).toBeTruthy();
    fireEvent.click(confirm());
    expect(callsTo(api, "/quote/")).toHaveLength(0);
    const checks = callsTo(api, `/quote/${REQUEST_ID}:validate-all`).length;

    readAgain().focus();
    fireEvent.click(readAgain());
    await waitFor(() => expect(confirm().disabled).toBe(false));
    expect(document.activeElement).toBe(panel().getAllByRole("heading", { level: 1 })[0]);
    expect(panel().queryByText(OUTDATED)).toBeNull();
    expect(callsTo(api, `/quote/schemes/${SCHEME_ID}:initialise`)).toHaveLength(2);
    const sent = callsTo(api, `/quote/${REQUEST_ID}:validate-all`);
    expect(sent.length).toBe(checks + 1);
    const body = JSON.parse(String(sent.at(-1)!.init.body)) as { questionSetId: number; answers: Answer[] };
    expect(body.questionSetId).toBe(QUESTION_SET_ID + 2);
    expect(body.answers).toContainEqual({ questionName: "PolicyholderType", value: "Company" });
    expect(panel().queryByText(/Assist removed/)).toBeNull();
    fireEvent.click(confirm());
    await panel().findByRole("group", { name: "Quote result" });
    expect(callsTo(api, "/quote/")).toHaveLength(1);
  });

  it("names each answer whose question is not in the new set, and does not send it", async () => {
    const api = twoChanges({ op: "remove-question", formName: "PolicyholderType" });
    await openForm(api);
    await answerForm();
    await publishAgain(api);
    fireEvent.click(readAgain());
    expect(await panel().findByText("The new question set does not have these questions, so Assist removed your answers: PolicyholderType.")).toBeTruthy();
    await waitFor(() => expect(confirm().disabled).toBe(false));
    fireEvent.click(confirm());
    await panel().findByRole("group", { name: "Quote result" });
    const { answers } = JSON.parse(String(callsTo(api, "/quote/")[0]!.init.body)) as { answers: Answer[] };
    expect(answers.map((answer) => answer.questionName)).not.toContain("PolicyholderType");
  });

  it("says it in a status line that is always there, and only while the set does not have the question", async () => {
    // The second read of the set has no PolicyholderType. The other reads have it.
    let reads = 0;
    const read: FetchHandler = (url) => {
      reads += 1;
      const set = { ...questionSet(), questionSetId: Number(url.split("/").at(-1)) } as ReturnType<typeof questionSet> & Record<string, unknown>;
      if (reads === 2) for (const item of set.questionPages as { questions: { formName: string }[] }[]) item.questions = item.questions.filter((question) => question.formName !== "PolicyholderType");
      return json(200, set);
    };
    const api = twoChanges(INSURED_REQUIRED, Object.fromEntries([0, 1, 2, 3].map((n) => [`${DEV}/questionsets/${QUESTION_SET_ID + n}`, read])));
    await openForm(api);
    await answerForm();
    const status = () => panel().getByRole("status", { name: "Removed answers" });
    expect(status().textContent).toBe("");
    await publishAgain(api);
    const line = status();
    fireEvent.click(readAgain());
    await waitFor(() => expect(line.textContent).toContain("removed your answers: PolicyholderType."));
    expect(status()).toBe(line);
    await publishAgain(api, 4);
    fireEvent.click(readAgain());
    await waitFor(() => expect(status().textContent).toBe(""));
    expect(reads).toBe(3);
  });

  it("sends no check by itself while the questions are old", async () => {
    const api = twoChanges(INSURED_REQUIRED);
    await openForm(api);
    await answerForm();
    await publishAgain(api);
    const checks = () => callsTo(api, `/quote/${REQUEST_ID}:validate-all`).length;
    const before = checks();
    fireEvent.click(within(panel().getByRole("group", { name: "D1 PolicyholderType" })).getByRole("button", { name: "Individual" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(checks()).toBe(before);
    expect(panel().getByText(OUTDATED)).toBeTruthy();
  });

  it("after a failed read, keeps Confirm away and offers Try again", async () => {
    let reads = 0;
    const good = server();
    const path = `${DEV}/quote/schemes/${SCHEME_ID}:initialise`;
    const api = twoChanges(INSURED_REQUIRED, {
      [path]: async (url, init) => {
        reads += 1;
        if (reads === 2) return json(500, {});
        const response = await good.fetch(url, init);
        const body = (await response.json()) as Json;
        return json(200, { ...body, questionSetId: reads === 1 ? QUESTION_SET_ID + 1 : QUESTION_SET_ID + 2 });
      },
    });
    await openForm(api);
    await answerForm();
    await publishAgain(api);
    fireEvent.click(readAgain());
    expect((await panel().findByRole("alert")).textContent).toContain("Assist could not read the scheme defaults for new business.");
    expect(panel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    fireEvent.click(panel().getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(confirm().disabled).toBe(false));
    expect(panel().queryByText(OUTDATED)).toBeNull();
  });

  it("does not ask for a new read after the quote is made", async () => {
    const api = twoChanges(INSURED_REQUIRED);
    await openForm(api);
    await answerForm();
    fireEvent.click(confirm());
    await panel().findByRole("group", { name: "Quote result" });
    await publishAgain(api);
    expect(panel().queryByText(OUTDATED)).toBeNull();
    expect(panel().getByRole("group", { name: "Quote result" })).toBeTruthy();
  });
});

describe("the chat with a form open", { timeout: TIME_LIMIT }, () => {
  let off = () => {};
  afterEach(() => off());

  it("opens no other scheme, and keeps the answers of the form while a tool shows another view", async () => {
    off = turnChatOn();
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    const bodies: string[] = [];
    const api = server({
      "/apps/assist/api/chat": (_url, init) => {
        bodies.push(String(init.body));
        // The chat makes the proposal (slice 13 Task 16).
        if (bodies.length === 1) return reply(done(callOf("c0", "propose_scheme_change")));
        if (bodies.length === 3) return reply(done(callOf("c1", "open_scheme", { schemeId: OTHER_ID }), callOf("c2", "open_panel", { panel: "export" })));
        if (bodies.length === 5) return reply(done(callOf("c3", "open_panel", { panel: "submission" })));
        return reply(say("Made-up end."), done());
      },
    });
    render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
    await screen.findByText("Test Person");
    await openScheme(SCHEME_NAME, SCHEME_ID, 1);
    const send = (text: string) => {
      fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
      fireEvent.keyDown(screen.getByLabelText("Message to Assist"), { key: "Enter" });
    };
    send(REQUEST);
    await panel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    await screen.findByText("Made-up end.");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
    fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
    await waitFor(() => expect(getQuote()?.disabled).toBe(false));
    fireEvent.click(getQuote()!);
    await panel().findByRole("heading", { name: FORM_TITLE });
    await answerForm();
    send("Open the other scheme.");
    await waitFor(() => expect(bodies).toHaveLength(4));
    expect(bodies[3]).toContain("A quote form is open. The chat does not open another scheme, because the form then closes. Use Open or find.");
    // Slice 13 Task 15: the page holds the form, so a tool can show another view.
    await panel().findByRole("heading", { name: `Export ${SCHEME_NAME}` });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
    send("Go back to the form.");
    await panel().findByRole("heading", { name: FORM_TITLE });
    expect(within(panel().getByRole("group", { name: "D1 PolicyholderType" })).getByRole("button", { name: "Company" }).getAttribute("aria-pressed")).toBe("true");
    expect(panel().getByRole("heading", { name: FORM_TITLE })).toBeTruthy();
    expect(within(panel().getByRole("status", { name: "Validation check" })).getByText("Valid")).toBeTruthy();
  });
});
