// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { q, rule, show, yesNo } from "../../../test/property-owners-set";
import { sampleReviewDefaults, sampleReviewSet } from "../../../test/sample-review-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { SAMPLE_SUBMISSION_NAME, SAMPLE_SUBMISSION_TEXT } from "../../domain/ingest/sample-review";
import type { ConventionRead } from "../../jobs/submission/convention-sources";
import { DECISION_TEXT } from "../../jobs/submission/decision-words";
import { REVIEW_DATA_MARKER, type ReviewData } from "../../jobs/submission/review-data";

// Task 9u: the scheme conventions of a test. null gives no source, as a build without VITE_ASSIST_LOCAL_CONVENTIONS.
const conventionMock = vi.hoisted(() => ({ read: null as ConventionRead | null }));
vi.mock("../../jobs/submission/convention-sources", async (original) => ({
  ...(await original<typeof import("../../jobs/submission/convention-sources")>()),
  conventionSourceFor: () => ({ rows: () => Promise.resolve(conventionMock.read) }),
}));

// A leftover fact beside the first kept default. leftover-facts.test.ts tests the match itself.
const leftoverMock = vi.hoisted(() => ({ on: false }));
vi.mock("../../jobs/submission/leftover-facts", async (original) => {
  const actual = await original<typeof import("../../jobs/submission/leftover-facts")>();
  const leftoverFacts: typeof actual.leftoverFacts = (review, questions, kept, notNeeded) =>
    leftoverMock.on ? kept.slice(0, 1).map((page) => ({ factId: "F1", quote: "Open fire: Yes", matches: page.items.slice(0, 1) })) : actual.leftoverFacts(review, questions, kept, notNeeded);
  return { ...actual, leftoverFacts };
});

// Slice 5 Task 10: the facts review on the sample mapping, artboards S03 and S04. No model call. Synthetic data only.

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 71616;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const CORE_MESSAGE = "<b>Synthetic message</b> for Insured_Name";

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

// With roofType, the set adds a required drop-down of seven options that no fact answers. With longLists,
// PolicyholderType and POL_Required get more than six options, so each shows as a drop-down.
// With premiumNotes, a required PremiumNotes question shows when Target_Premium is 4200, the value of the first of the
// two facts that conflict on it (review R1 of Task 9s).
// With numberNotes, LegalNotes takes a number. It is in play only while the legal expenses answer is Yes.
function questionSetOf(roofType = false, longLists = false, premiumNotes = false, numberNotes = false) {
  const set = sampleReviewSet();
  if (numberNotes) set.questionPages.flatMap((item) => item.questions).find((item) => item.formName === "LegalNotes")!.controlType = "Number";
  if (premiumNotes) {
    const claims = set.questionPages.find((item) => item.questionPageId === "Claims")!;
    claims.questions.push(q("PremiumNotes", "Text", { required: true, text: "Premium notes" }));
    claims.questionTriggers.push(show("PremiumNotes", rule("Target_Premium", "EQUAL", "String", "4200")));
  }
  if (longLists) {
    const extra = ["Extra 1", "Extra 2", "Extra 3", "Extra 4", "Extra 5"].map((value) => ({ key: value, value }));
    for (const name of ["PolicyholderType", "POL_Required"]) {
      const question = set.questionPages.flatMap((item) => item.questions).find((item) => item.formName === name);
      question?.options?.push(...extra);
    }
  }
  if (roofType) {
    const options = ["Slate", "Tile", "Felt", "Metal", "Glass", "Thatch", "Other"].map((value) => ({ key: value, value }));
    set.questionPages[0].questions.push(q("RoofType", "DropDown", { required: true, text: "Roof type", options }));
  }
  return { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

const YEAR_MESSAGE = "Enter a year that is not after this year";

type Body = { answers: { questionName: string; value: string }[] };

// The check: YearBuilt is required. With invalidName, Core also calls Insured_Name invalid.
function checkReply(body: Body, invalidName: boolean) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const questions: Record<string, unknown> = {};
  questions.YearBuilt = (values.get("YearBuilt") ?? "") === "" ? { isVisible: true, isValid: false, validationError: "This question is required" } : { isVisible: true, isValid: true };
  if (values.get("YearBuilt") === "3000") questions.YearBuilt = { isVisible: true, isValid: false, validationError: YEAR_MESSAGE };
  if (invalidName) questions.Insured_Name = { isVisible: true, isValid: false, validationError: CORE_MESSAGE };
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: {}, questions };
}

function routes({
  invalidName = false,
  roofType = false,
  live = false,
  longLists = false,
  premiumNotes = false,
  numberNotes = false,
  keptDefault = false,
}: { invalidName?: boolean; roofType?: boolean; live?: boolean; longLists?: boolean; premiumNotes?: boolean; numberNotes?: boolean; keptDefault?: boolean } = {}) {
  const DEV = live ? LIVE : "https://api.dev.schemeserve.com";
  const questionSet = () => {
    const set = questionSetOf(roofType, longLists, premiumNotes, numberNotes);
    if (keptDefault) set.questionPages[0].questions.push(q("OpenFire", "Radio", { required: true, text: "Is there an open fire?", options: yesNo() }));
    return set;
  };
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: live ? "live" : "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [scheme()] }),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, JSON.parse(JSON.stringify(questionSet()))),
    [`${DEV}${INITIALISE_PATH}`]: () =>
      json(200, { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, answers: [...sampleReviewDefaults(), ...(keptDefault ? [{ questionName: "OpenFire", value: "No" }] : [])], quoteType: "First Premium", quoteStage: "Quote" }),
    [`${DEV}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body, invalidName)),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

function row(name: string) {
  return within(proposalPanel().getByRole("group", { name }));
}

function decisionNames(): string[] {
  return proposalPanel()
    .getAllByRole("group", { name: /^D\d+ / })
    .map((item) => item.getAttribute("aria-label") ?? "");
}

function checkBodies(api: ReturnType<typeof routes>): Body[] {
  return api.calls.filter((call) => new URL(call.url, "https://assist.invalid").pathname === CHECK_PATH).map((call) => JSON.parse(String(call.init.body)) as Body);
}

async function checkStatus() {
  return within(await proposalPanel().findByRole("status", { name: "Validation check" }));
}

function summary() {
  return within(proposalPanel().getByRole("group", { name: "Summary" }));
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

// Opens the scheme, opens the drop, and starts the sample review. Resolves after the first check.
async function openScheme(api: ReturnType<typeof routes>, page = PAGE) {
  render(<App fetch={api.fetch} page={page} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
}

async function openSample(api = routes()) {
  await openScheme(api);
  fireEvent.click(await proposalPanel().findByRole("button", { name: "Use the sample submission" }));
  await (await checkStatus()).findByText(/^Invalid/);
  return api;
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

describe("the facts review", () => {
  it("shows the summary line, the decisions D1 to D5, the mapped facts by page, then not relevant and replaced, then the check", async () => {
    await openSample();
    expect(await contextPanel().findByText(SAMPLE_SUBMISSION_NAME)).toBeTruthy();
    for (const name of ["14 facts", "7 mapped", "5 need you", "2 not relevant"]) expect(summary().getByRole("button", { name })).toBeTruthy();
    expect(decisionNames()).toEqual(["D1 PolicyholderType", "D2 POL_Required", "D3 Target_Premium", "D4 Legal_Expenses_Required", "D5 YearBuilt"]);
    expect(proposalPanel().getByText("5 open: 2 misfits, 1 conflict, 1 gate, 1 required")).toBeTruthy();
    expect(proposalPanel().getByText("Keyboard: Up and Down move between decisions. Enter accepts the selected option.")).toBeTruthy();
    const pages = proposalPanel().getAllByText(/facts? mapped$/).map((item) => item.textContent);
    expect(pages).toEqual(["Proposer details: 4 facts mapped", "Cover: 2 facts mapped", "Premium and claims: 1 fact mapped"]);
    const unused = within(proposalPanel().getByRole("region", { name: "Not relevant and replaced" }));
    expect(unused.getByText("A later line gives the start date.")).toBeTruthy();
    expect(unused.getByText("The office hours of the broker. No question asks them.")).toBeTruthy();
    // The order of the column: summary, decisions, mapped facts, not relevant and replaced, then the check.
    const order = [
      proposalPanel().getByRole("group", { name: "Summary" }),
      ...["Decisions", "Mapped facts", "Not relevant and replaced", "Validation check by the platform"].map((name) => proposalPanel().getByRole("heading", { name })),
    ];
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("flags a question that kept the scheme default, opens it for a change, and marks the group as checked with no new check", async () => {
    const api = await openSample(routes({ keptDefault: true }));
    expect(summary().getByRole("button", { name: /kept at the scheme default$/ })).toBeTruthy();
    // It is no decision, so it adds nothing to the open decisions, which block Confirm.
    expect(summary().getByRole("button", { name: "5 need you" })).toBeTruthy();
    const group = () => within(proposalPanel().getByRole("region", { name: "Kept at the scheme default" }));
    expect(group().getByText("Is there an open fire?: No")).toBeTruthy();
    fireEvent.click(group().getByRole("button", { name: "Change the default answer of Is there an open fire?" }));
    const list = within(await proposalPanel().findByRole("region", { name: /^All questions/ }));
    // A Yes or No question saves on the click of an option, so the open question has no Save button.
    expect(await list.findByRole("button", { name: "Yes" })).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Cancel" }));
    const bodies = checkBodies(api).length;
    fireEvent.click(group().getByRole("button", { name: "I checked all of these" }));
    expect(summary().getByRole("button", { name: /kept at the scheme default, checked by you$/ })).toBeTruthy();
    expect(summary().getByRole("button", { name: "5 need you" })).toBeTruthy();
    fireEvent.click(group().getByRole("button", { name: "Undo" }));
    expect(summary().getByRole("button", { name: /kept at the scheme default$/ })).toBeTruthy();
    expect((await checkStatus()).queryByText("Stale")).toBeNull();
    expect(checkBodies(api)).toHaveLength(bodies);
  });

  it("opens the group with a leftover fact at the top, until the person checked the group, and adds no open decision", async () => {
    leftoverMock.on = true;
    try {
      await openSample(routes({ keptDefault: true }));
      const hint = "1 can have an answer in the submission";
      expect(summary().getByText(new RegExp(hint))).toBeTruthy();
      expect(summary().getByRole("button", { name: "5 need you" })).toBeTruthy();
      const region = proposalPanel().getByRole("region", { name: "Kept at the scheme default" });
      expect(region.closest("details")?.open ?? region.querySelector("details")?.open).toBe(true);
      expect(within(region).getByText(/^The submission says "Open fire: Yes"\. .+ kept .+\.$/)).toBeTruthy();
      fireEvent.click(within(region).getByRole("button", { name: "I checked all of these" }));
      expect(summary().queryByText(new RegExp(hint))).toBeNull();
    } finally {
      leftoverMock.on = false;
    }
  });

  it("misfit above the threshold: Clef's option has a dashed outline, the word Clef and its score, and is not the person's", async () => {
    await openSample();
    const d1 = row("D1 PolicyholderType");
    expect(d1.getByText("Misfit")).toBeTruthy();
    expect(d1.getByText("Clef chose. Not accepted yet.")).toBeTruthy();
    const option = d1.getByRole("button", { name: "Micro Enterprise customer" });
    expect(option.className).toContain("decision-option--clef");
    expect(option.getAttribute("aria-pressed")).toBe("false");
    expect(d1.getByText("Clef 91%")).toBeTruthy();
    // A placeholder is never an option.
    expect(d1.queryByRole("button", { name: "-select-" })).toBeNull();
    // The row carries its own quote and a locator that the text proves.
    expect(d1.getByText("Policyholder type: Small business").tagName).toBe("Q");
    expect(d1.getByText("line 6")).toBeTruthy();
    expect(d1.getByText("The value Small business fits no option.")).toBeTruthy();
  });

  it("misfit below the threshold: nothing selected, Clef's option and score beside it, and the option labels", async () => {
    await openSample();
    const d2 = row("D2 POL_Required");
    expect(d2.getByText("Needs you")).toBeTruthy();
    for (const button of d2.getAllByRole("button")) expect(button.className).not.toContain("decision-option--clef");
    expect(d2.getByRole("button", { name: "£5,000,000" })).toBeTruthy();
    expect(d2.getByRole("button", { name: "NIL" })).toBeTruthy();
    expect(d2.getByText("Clef 62%")).toBeTruthy();
    expect(d2.getByText("Clef's score is under the 80% threshold, so nothing is selected.")).toBeTruthy();
  });

  it("gate, conflict, and required with no fact", async () => {
    await openSample();
    const gate = row("D4 Legal_Expenses_Required");
    expect(gate.getByText("Gate")).toBeTruthy();
    expect(gate.getByRole("button", { name: "Yes" }).className).toContain("decision-option--clef");
    expect(gate.getByText("Clef 93%")).toBeTruthy();
    expect(gate.getByText("Legal expenses: 7 tenancy agreements")).toBeTruthy();
    expect(gate.getByText(/TenancyAgreementsNumberOfProperties/)).toBeTruthy();

    const conflict = row("D3 Target_Premium");
    expect(conflict.getByText("Conflict")).toBeTruthy();
    expect(conflict.getByText("Target premium: 4200")).toBeTruthy();
    expect(conflict.getByText("Budget for the premium: 4500")).toBeTruthy();
    expect(conflict.getByRole("button", { name: "4200" })).toBeTruthy();
    expect(conflict.getByRole("button", { name: "4500" })).toBeTruthy();
    expect(conflict.getByText("Two facts give the question different values. Pick the value to send.")).toBeTruthy();

    const required = row("D5 YearBuilt");
    expect(required.getByText("Required")).toBeTruthy();
    expect(required.getByText("No fact in the submission for this question.")).toBeTruthy();
    expect(required.getByLabelText("In what year was the building built?")).toBeTruthy();
  });

  it("invalid: a question that the check names, with Core's message as plain text", async () => {
    await openSample(routes({ invalidName: true }));
    const invalid = await proposalPanel().findByRole("group", { name: "D6 Insured_Name" });
    expect(within(invalid).getByText("Invalid")).toBeTruthy();
    expect(within(invalid).getByText(CORE_MESSAGE)).toBeTruthy();
    expect(invalid.querySelector("b")).toBeNull();
  });

  it("accepts the choices Clef made: each row stays, the numbers stay, and the counts follow", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    expect(row("D1 PolicyholderType").getByText("Accepted")).toBeTruthy();
    expect(row("D1 PolicyholderType").getByRole("button", { name: "Micro Enterprise customer" }).getAttribute("aria-pressed")).toBe("true");
    expect(row("D4 Legal_Expenses_Required").getByText("Accepted")).toBeTruthy();
    // The Yes of the gate brings LegalNotes into play. It takes the next number, and no number moves.
    // Task 9z: the accepted rows move to the Done group, after the open rows. Each keeps its number.
    const byNumber = (a: string, b: string) => Number(a.slice(1, a.indexOf(" "))) - Number(b.slice(1, b.indexOf(" ")));
    await waitFor(() =>
      expect(decisionNames().sort(byNumber)).toEqual([
        "D1 PolicyholderType",
        "D2 POL_Required",
        "D3 Target_Premium",
        "D4 Legal_Expenses_Required",
        "D5 YearBuilt",
        "D6 LegalNotes",
      ]),
    );
    expect(summary().getByRole("button", { name: "4 need you" })).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: /^Accept the/ })).toBeNull();
  });

  it("changed by you: the person's option has a solid outline, and the row says what Clef had chosen", async () => {
    await openSample();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    const d1 = row("D1 PolicyholderType");
    expect(d1.getByText("Changed by you")).toBeTruthy();
    expect(d1.getByRole("button", { name: "Commercial SME customer" }).className).toContain("decision-option--chosen");
    expect(d1.getByText("Clef had chosen Micro Enterprise customer.")).toBeTruthy();
    // Accept all skips a decision that the person closed.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 1 choice Clef made" }));
    expect(row("D1 PolicyholderType").getByText("Changed by you")).toBeTruthy();
    expect(row("D4 Legal_Expenses_Required").getByText("Accepted")).toBeTruthy();
  });

  it("an open decision stops the check by itself, and the check runs once the last decision closes", async () => {
    const api = await openSample();
    expect(checkBodies(api)).toHaveLength(1);
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    await wait(400);
    expect(checkBodies(api)).toHaveLength(1);
    expect((await checkStatus()).getByText("Not checked")).toBeTruthy();
    expect(proposalPanel().getByRole("button", { name: "Check now anyway" })).toBeTruthy();
    expect(summary().getByRole("button", { name: "4 need you" })).toBeTruthy();

    fireEvent.click(row("D2 POL_Required").getByRole("button", { name: "£5,000,000" }));
    fireEvent.click(row("D3 Target_Premium").getByRole("button", { name: "4500" }));
    fireEvent.click(row("D4 Legal_Expenses_Required").getByRole("button", { name: "No" }));
    expect(summary().getByRole("button", { name: "1 need you" })).toBeTruthy();
    fireEvent.change(row("D5 YearBuilt").getByLabelText("In what year was the building built?"), { target: { value: "1984" } });
    expect(summary().getByRole("button", { name: "0 need you" })).toBeTruthy();
    await (await checkStatus()).findByText("Valid", undefined, { timeout: 3000 });
    const body = checkBodies(api)[1].answers;
    expect(body).toContainEqual({ questionName: "PolicyholderType", value: "Commercial SME customer" });
    expect(body).toContainEqual({ questionName: "POL_Required", value: "5000000" });
    expect(body).toContainEqual({ questionName: "Target_Premium", value: "4500" });
    expect(body).toContainEqual({ questionName: "Legal_Expenses_Required", value: "No" });
    expect(body).toContainEqual({ questionName: "YearBuilt", value: "1984" });
    // The mapped facts go into the body.
    expect(body).toContainEqual({ questionName: "Insured_Name", value: "Larchmont Lettings Ltd" });
    expect(body).toContainEqual({ questionName: "Contact_Name_Surname", value: "Pell" });
    expect(body).toContainEqual({ questionName: "Start_Date", value: "2027-02-01" });
    expect(body.filter((answer) => answer.questionName === "Target_Premium")).toHaveLength(1);
  });

  it("selecting a fact marks its quote in the submission in Context", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByText("Proposer details: 4 facts mapped"));
    const fact = within(proposalPanel().getByRole("group", { name: "Fact Insured name" }));
    expect(fact.getByText("Insured: Larchmont Lettings Ltd").tagName).toBe("Q");
    expect(fact.getByText("Proposer name")).toBeTruthy();
    expect(fact.getByText("Larchmont Lettings Ltd")).toBeTruthy();
    fireEvent.click(fact.getByRole("button", { name: "Show in the submission" }));
    const text = within(contextPanel().getByRole("region", { name: "Submission text" }));
    const marks = text.getAllByText((_, element) => element?.tagName === "MARK");
    expect(marks.map((mark) => mark.textContent)).toEqual(["Insured: Larchmont Lettings Ltd"]);
    // A conflict marks both of its quotes.
    fireEvent.focus(proposalPanel().getByRole("group", { name: "D3 Target_Premium" }));
    const both = text.getAllByText((_, element) => element?.tagName === "MARK").map((mark) => mark.textContent);
    expect(both).toEqual(["Target premium: 4200", "Budget for the premium: 4500"]);
  });

  it("the check names a question by its text, then its form name, with the link to its decision", async () => {
    await openSample();
    const list = within((await checkStatus()).getByRole("list", { name: "Invalid questions" }));
    const [item] = list.getAllByRole("listitem");
    expect(item!.textContent).toMatch(/^In what year was the building built\?YearBuiltGo to D\d+Message from the platform/);
  });

  it("Up and Down move between decisions, and Enter accepts Clef's selected option", async () => {
    await openSample();
    const d1 = proposalPanel().getByRole("group", { name: "D1 PolicyholderType" });
    d1.focus();
    fireEvent.keyDown(d1, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("D2 POL_Required");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(d1);
    fireEvent.keyDown(d1, { key: "Enter" });
    expect(row("D1 PolicyholderType").getByText("Accepted")).toBeTruthy();
    // Enter on a row with no preselected option does nothing.
    const d2 = proposalPanel().getByRole("group", { name: "D2 POL_Required" });
    d2.focus();
    fireEvent.keyDown(d2, { key: "Enter" });
    expect(row("D2 POL_Required").getByText("Needs you")).toBeTruthy();
  });

  it("keeps the submission, the facts, and the answers out of a Source, a log line, and browser storage", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    await wait(20);
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const lines = logged.map((item) => (item instanceof Error ? item.message : String(item))).join("\n");
    expect(lines).not.toContain("Larchmont");
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    // The card of the submission shows its text on the page. No Source holds it.
    const text = sources.getByRole("region", { name: "Submission text" });
    expect(sources.getAllByText(/Larchmont/).every((element) => text.contains(element))).toBe(true);
    expect(sources.getByText(`${[...SAMPLE_SUBMISSION_TEXT].length} characters`)).toBeTruthy();
  });

  it("leaves Up and Down to a control inside a row: a drop-down keeps the focus and its own key", async () => {
    await openSample(routes({ roofType: true }));
    const roof = proposalPanel().getByRole("group", { name: /^D\d+ RoofType$/ });
    const select = within(roof).getByLabelText("Roof type") as HTMLSelectElement;
    select.focus();
    // fireEvent gives false when a handler called preventDefault.
    expect(fireEvent.keyDown(select, { key: "ArrowDown" })).toBe(true);
    fireEvent.change(select, { target: { value: "Tile" } });
    expect(document.activeElement).toBe(select);
    expect(select.value).toBe("Tile");
    // A text box inside a row keeps the arrow keys too.
    const year = row("D5 YearBuilt").getByLabelText("In what year was the building built?");
    year.focus();
    expect(fireEvent.keyDown(year, { key: "ArrowUp" })).toBe(true);
    expect(document.activeElement).toBe(year);
  });

  it("calls no model: the fake fetch gets no /api/act call", async () => {
    const api = await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    await wait(20);
    expect(api.calls.some((call) => new URL(call.url, "https://assist.invalid").pathname.endsWith("/api/act"))).toBe(false);
  });

  it("does not offer the sample on live, because each check on live saves a copy", async () => {
    await openScheme(routes({ live: true }), { ...PAGE, hostname: "acme.schemeserve.com" });
    await proposalPanel().findByText("Drop a submission here, or paste its text");
    expect(proposalPanel().queryByRole("button", { name: "Use the sample submission" })).toBeNull();
  });
});

// Task 9q, sub-task 3 (2026-11-30): the person copies the review as plain text. The text goes to the clipboard only on the
// click. Nothing goes to browser storage.
describe("the facts review: copy as text", () => {
  it("copies the review as text to the clipboard on the click, and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openSample();
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text.startsWith("Assist facts review\n")).toBe(true);
    expect(text).toContain("D1 Misfit: PolicyholderType");
    expect(text).toContain("- Insured name:");
    expect(await proposalPanel().findByText("Copied the review as text.")).toBeTruthy();
    for (const call of setItem.mock.calls) expect(String(call[1])).not.toContain("Larchmont");
  });

  // Task 35: the Body section and the data block of the copy list the body that the check sends. The write of a new
  // business quote sends the same body (useIngest.ts, quote).
  it("lists in the copy each answer of the body that the check sends, with its source", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const api = await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copy = (writeText.mock.calls[0] as unknown as [string])[0];
    const at = copy.lastIndexOf(`\n\n${REVIEW_DATA_MARKER}\n`);
    const data = JSON.parse(copy.slice(at + REVIEW_DATA_MARKER.length + 3)) as ReviewData;
    const bodies = checkBodies(api);
    const sent = bodies[bodies.length - 1]!.answers;
    expect(sent.length).toBeGreaterThan(0);
    expect(data.body?.map(({ name, value }) => ({ questionName: name, value }))).toEqual(sent);
    expect(data.body?.find((answer) => answer.name === "Insured_Name")?.source).toBe("fact");
    const lines = copy.slice(0, at).split("\n\nBody of the check\n")[1]!.split("\n\n")[0]!.split("\n");
    expect(lines).toHaveLength(sent.length);
    sent.forEach((answer, index) => expect(lines[index]!.startsWith(`- ${answer.questionName}: ${answer.value}. Source: `)).toBe(true));
    expect(lines).toContain("- Insured_Name: Larchmont Lettings Ltd. Source: mapped fact.");
    for (const call of setItem.mock.calls) expect(String(call[1])).not.toContain("Larchmont");
  });

  // Review of Task 9q, N2: a copy status is for the review as it was. A change of the review clears it.
  it("clears the copy status when the review changes", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    expect(await proposalPanel().findByText("Copied the review as text.")).toBeTruthy();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    await waitFor(() => expect(proposalPanel().queryByText("Copied the review as text.")).toBeNull());
  });

  it("says when the browser refuses the copy", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("denied")));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    expect(await proposalPanel().findByText("Assist could not copy the review. The browser refused the clipboard.")).toBeTruthy();
  });
});

describe("the facts review with Clef in a drop-down", () => {
  function select(name: string, label: string) {
    return row(name).getByLabelText(label) as HTMLSelectElement;
  }

  it("shows Clef's option above the threshold as the selected value, and it stays open and starts no check", async () => {
    const api = await openSample(routes({ longLists: true }));
    const d1 = row("D1 PolicyholderType");
    const policyholder = select("D1 PolicyholderType", "Policyholder type");
    expect(policyholder.value).toBe("Micro Enterprise customer");
    expect(policyholder.selectedOptions[0].textContent).toBe("Micro Enterprise customer, Clef 91%");
    expect(policyholder.className).toContain("decision-row__select--clef");
    expect(d1.getByText("Clef chose. Not accepted yet.")).toBeTruthy();
    expect(d1.queryByText("Clef 91%")).toBeNull();
    // Below the threshold the drop-down shows Choose an option, with the Clef mark beside it.
    const pol = select("D2 POL_Required", "Property owners liability limit");
    expect(pol.value).toBe("");
    expect(pol.selectedOptions[0].textContent).toBe("Choose an option");
    expect(row("D2 POL_Required").getByText("Clef 62%")).toBeTruthy();
    // The preselect is not an answer: the count stays, and no check starts.
    expect(summary().getByRole("button", { name: "5 need you" })).toBeTruthy();
    expect(proposalPanel().getByText("5 open: 2 misfits, 1 conflict, 1 gate, 1 required")).toBeTruthy();
    await wait(400);
    expect(checkBodies(api)).toHaveLength(1);
  });

  it("a pick of another option closes the decision as the person's answer", async () => {
    await openSample(routes({ longLists: true }));
    fireEvent.change(select("D1 PolicyholderType", "Policyholder type"), { target: { value: "Commercial SME customer" } });
    const d1 = row("D1 PolicyholderType");
    expect(d1.getByText("Changed by you")).toBeTruthy();
    expect(select("D1 PolicyholderType", "Policyholder type").value).toBe("Commercial SME customer");
    expect(select("D1 PolicyholderType", "Policyholder type").className).not.toContain("decision-row__select--clef");
    expect(summary().getByRole("button", { name: "4 need you" })).toBeTruthy();
    // Accept all skips a decision that the person closed.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 1 choice Clef made" }));
    expect(row("D1 PolicyholderType").getByText("Changed by you")).toBeTruthy();
  });

  it("the Accept button beside the drop-down accepts Clef's choice", async () => {
    await openSample(routes({ longLists: true }));
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Accept Clef's choice Micro Enterprise customer" }));
    expect(row("D1 PolicyholderType").getByText("Accepted")).toBeTruthy();
    expect(select("D1 PolicyholderType", "Policyholder type").value).toBe("Micro Enterprise customer");
    expect(select("D1 PolicyholderType", "Policyholder type").className).not.toContain("decision-row__select--clef");
    expect(row("D1 PolicyholderType").queryByRole("button", { name: /^Accept Clef's choice/ })).toBeNull();
    expect(summary().getByRole("button", { name: "4 need you" })).toBeTruthy();
  });

  it("Enter on the row, and Accept all, accept Clef's choice in a drop-down", async () => {
    await openSample(routes({ longLists: true }));
    const d1 = proposalPanel().getByRole("group", { name: "D1 PolicyholderType" });
    d1.focus();
    fireEvent.keyDown(d1, { key: "Enter" });
    expect(row("D1 PolicyholderType").getByText("Accepted")).toBeTruthy();
    cleanup();
    await openSample(routes({ longLists: true }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    expect(row("D1 PolicyholderType").getByText("Accepted")).toBeTruthy();
    expect(select("D1 PolicyholderType", "Policyholder type").value).toBe("Micro Enterprise customer");
  });

  it("the body of the check and the proposal does not hold a preselected Clef option", async () => {
    // The check and the write send one body (useIngest.ts). The first check goes out with Clef's option preselected.
    const api = await openSample(routes({ longLists: true }));
    expect(checkBodies(api)).toHaveLength(1);
    expect(checkBodies(api)[0].answers).not.toContainEqual({ questionName: "PolicyholderType", value: "Micro Enterprise customer" });
    // After the accept, the body holds it.
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Accept Clef's choice Micro Enterprise customer" }));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checkBodies(api)).toHaveLength(2));
    expect(checkBodies(api)[1].answers).toContainEqual({ questionName: "PolicyholderType", value: "Micro Enterprise customer" });
  });
});

// Task 9s (Nic, 2026-11-30): a required decision says which answer puts its question in play, and the line follows
// the answer.
describe("the facts review: the answer that puts a required question in play", () => {
  const because = (source: string) => `Shown because Do you require legal expenses cover? (Legal_Expenses_Required) is Yes, ${source}.`;

  function line(name: string, text: string) {
    return row(name).queryByText((_, element) => element?.tagName === "P" && element.textContent === text);
  }

  it("names Clef's choice, then the person's answer, and the decision goes when the question leaves play", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    await waitFor(() => expect(decisionNames()).toContain("D6 LegalNotes"));
    expect(line("D6 LegalNotes", because("from Clef's choice"))).toBeTruthy();
    // The other decisions have no trigger, so they have no line.
    expect(row("D5 YearBuilt").queryByText(/^Shown because/)).toBeNull();

    fireEvent.click(row("D4 Legal_Expenses_Required").getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(line("D6 LegalNotes", because("from your answer"))).toBeTruthy());

    fireEvent.click(row("D4 Legal_Expenses_Required").getByRole("button", { name: "No" }));
    await waitFor(() => expect(decisionNames()).not.toContain("D6 LegalNotes"));
  });
});

// Review R1 of Task 9s: of two facts that conflict on the controlling question, the body sends the first until the
// person picks. The Required decision follows the first value, and no line shows while the conflict is open.
describe("the facts review: a conflict on the controlling question", () => {
  function line(name: string, text: string) {
    return row(name).queryByText((_, element) => element?.tagName === "P" && element.textContent === text);
  }

  it("asks the question that the first value puts in play, with no line until the person picks", async () => {
    await openSample(routes({ premiumNotes: true }));
    await waitFor(() => expect(decisionNames()).toContain("D6 PremiumNotes"));
    expect(row("D6 PremiumNotes").queryByText(/^Shown because/)).toBeNull();

    fireEvent.click(row("D3 Target_Premium").getByRole("button", { name: "4200" }));
    await waitFor(() => expect(line("D6 PremiumNotes", "Shown because Target premium (Target_Premium) is 4200, from your answer.")).toBeTruthy());

    fireEvent.click(row("D3 Target_Premium").getByRole("button", { name: "4500" }));
    await waitFor(() => expect(decisionNames()).not.toContain("D6 PremiumNotes"));
  });
});

describe("the facts review with scheme conventions (Task 9u)", () => {
  const BASIS = "Synthetic pattern: 1990 on 2 of 2 test cases with no year built.";
  beforeEach(() => {
    conventionMock.read = {
      name: "dev-conventions/71616.json",
      path: "dev-conventions/71616.json",
      rows: [
        { question: "YearBuilt", value: "1990", condition: "no-answer", basis: BASIS },
        // Not an option of the question, so the row is not used.
        { question: "PolicyholderType", value: "Not an option", condition: "no-answer", basis: "Synthetic." },
      ],
      bad: 0,
    };
  });
  afterEach(() => {
    conventionMock.read = null;
  });

  function lastBody(api: ReturnType<typeof routes>): Map<string, string> {
    const bodies = checkBodies(api);
    return new Map(bodies[bodies.length - 1].answers.map((answer) => [answer.questionName, answer.value]));
  }

  it("prefills a required decision like a Clef choice: not accepted, with the basis, and the source row counts the rows", async () => {
    await openSample();
    const d5 = row("D5 YearBuilt");
    expect(d5.getByText("Convention. Not accepted yet.")).toBeTruthy();
    expect(d5.getByText(`Convention: 1990. Basis: ${BASIS}`)).toBeTruthy();
    // To show the convention is not to answer: the control stays empty, and the decision stays open.
    expect((d5.getByLabelText("In what year was the building built?") as HTMLInputElement).value).toBe("");
    expect(summary().getByRole("button", { name: "5 need you" })).toBeTruthy();
    expect(contextPanel().getByText("Conventions: dev-conventions/71616.json")).toBeTruthy();
    expect(contextPanel().getByText("2 rows")).toBeTruthy();
    expect(contextPanel().getByText("1 convention row not used")).toBeTruthy();
  });

  it("accepts conventions only with their own button, and only an accepted convention goes to the body", async () => {
    const api = await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    expect(row("D5 YearBuilt").getByText("Convention. Not accepted yet.")).toBeTruthy();
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checkBodies(api).length).toBeGreaterThan(1));
    expect(lastBody(api).get("YearBuilt") ?? "").not.toBe("1990");
    const before = checkBodies(api).length;

    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 1 convention" }));
    expect(row("D5 YearBuilt").getByText("Accepted")).toBeTruthy();
    expect((row("D5 YearBuilt").getByLabelText("In what year was the building built?") as HTMLInputElement).value).toBe("1990");
    expect(proposalPanel().queryByRole("button", { name: /^Accept the \d+ conventions?$/ })).toBeNull();
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checkBodies(api).length).toBeGreaterThan(before));
    expect(lastBody(api).get("YearBuilt")).toBe("1990");
  });

  it("accepts one convention with the Accept button of its row", async () => {
    await openSample();
    fireEvent.click(row("D5 YearBuilt").getByRole("button", { name: "Accept the convention 1990" }));
    expect(row("D5 YearBuilt").getByText("Accepted")).toBeTruthy();
  });

  it("names the convention and its basis in the copy of the review", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain("D5 Required: YearBuilt (In what year was the building built?). State: Convention. Not accepted yet. Value: 1990 (convention, not accepted).");
    expect(text).toContain(`  Note: Convention: 1990. Basis: ${BASIS}`);
  });
});

// Task 9z (Nic, 2026-11-30): a closed decision moves to a group "Done" at the end of the decisions, with its number.
// Its fact shows once under "Mapped facts", as a short line that links to the decision. Synthetic data only.
describe("the facts review: the Done group", () => {
  function openList() {
    return within(proposalPanel().getByRole("list", { name: "Open decisions" }));
  }

  function openNames(): string[] {
    return openList()
      .queryAllByRole("group", { name: /^D\d+ / })
      .map((item) => item.getAttribute("aria-label") ?? "");
  }

  function doneGroup(summaryText: string | RegExp) {
    return proposalPanel().getByText(summaryText).closest("details") as HTMLDetailsElement;
  }

  it("moves an answered decision to Done with the same number, collapsed, and counts open decisions only", async () => {
    await openSample();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    expect(openNames()).toEqual(["D2 POL_Required", "D3 Target_Premium", "D4 Legal_Expenses_Required", "D5 YearBuilt"]);
    const done = doneGroup("Done: 1 decision");
    expect(done.open).toBe(false);
    const line = within(done).getByText("D1 Policyholder type (PolicyholderType): Commercial SME customer (you)");
    expect(line.tagName).toBe("SUMMARY");
    // The line opens to the full row, so that the person can change the answer.
    expect(within(line.closest("details")!).getByRole("group", { name: "D1 PolicyholderType", hidden: true })).toBeTruthy();
    expect(summary().getByRole("button", { name: "4 need you" })).toBeTruthy();
    expect(proposalPanel().getByText("4 open: 1 misfit, 1 conflict, 1 gate, 1 required")).toBeTruthy();
    // Clef's accept names Clef as the source.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 1 choice Clef made" }));
    expect(within(doneGroup("Done: 2 decisions")).getByText("D4 Do you require legal expenses cover? (Legal_Expenses_Required): Yes (Clef)")).toBeTruthy();
  });

  // Nic, 2026-12-31: it was not clear how to go back to a decision that the person just answered.
  it("leaves one line in the place of the last answered decision, and its Change opens the question with the focus", async () => {
    await openSample();
    const line = () => openList().queryByText(/^D\d+ answered: /)?.textContent;
    expect(line()).toBeUndefined();
    const option = row("D2 POL_Required").getAllByRole("button")[0]!;
    act(() => option.focus());
    fireEvent.click(option);
    expect(line()).toBe(`D2 answered: ${option.textContent}`);
    // The focus goes to the next open decision, as before, and the line is directly before it.
    expect(document.activeElement).toBe(proposalPanel().getByRole("group", { name: "D3 Target_Premium" }));
    const change = openList().getByRole("button", { name: "Change the answer of D2" });
    expect(change.closest("li")!.nextElementSibling!.contains(document.activeElement)).toBe(true);
    // One line only, for the last decision.
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    expect(openList().getAllByText(/^D\d+ answered: /).map(({ textContent }) => textContent)).toEqual(["D1 answered: Commercial SME customer"]);

    fireEvent.click(openList().getByRole("button", { name: "Change the answer of D1" }));
    const question = await proposalPanel().findByRole("listitem", { name: "Question PolicyholderType" });
    await waitFor(() => expect(question.contains(document.activeElement)).toBe(true));
    const [other] = within(question).getAllByRole("button").filter(({ textContent }) => textContent !== "Commercial SME customer");
    fireEvent.click(other!);
    await waitFor(() => expect(line()).toBe(`D1 answered: ${other!.textContent}`));
  });

  it("shows no line after one press that closes more than one decision", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    expect(openList().queryByText(/^D\d+ answered: /)).toBeNull();
  });

  it("opens All questions with a link near the summary, and gives it the focus", async () => {
    await openSample();
    const all = proposalPanel().getByText(/^All questions \(\d+\)$/);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Change any answer" }));
    expect((all.closest("details") as HTMLDetailsElement).open).toBe(true);
    expect(document.activeElement).toBe(all);
  });

  it("keeps a typed answer in place until the focus leaves the row, and a cleared answer moves back to the open list", async () => {
    await openSample();
    const year = row("D5 YearBuilt").getByLabelText("In what year was the building built?") as HTMLInputElement;
    act(() => year.focus());
    fireEvent.change(year, { target: { value: "1984" } });
    // The row is closed, but stays in the open list while the person types.
    expect(openNames()).toContain("D5 YearBuilt");
    expect(document.activeElement).toBe(year);
    act(() => proposalPanel().getByRole("group", { name: "D1 PolicyholderType" }).focus());
    expect(openNames()).not.toContain("D5 YearBuilt");
    // The answer also closes the invalid decision that the last check gave for YearBuilt, so Done holds two rows.
    const done = doneGroup(/^Done: /);
    done.open = true;
    const line = within(done).getByText("D5 In what year was the building built? (YearBuilt): 1984 (you)").closest("details")!;
    line.open = true;
    const moved = within(line).getByLabelText("In what year was the building built?") as HTMLInputElement;
    act(() => moved.focus());
    fireEvent.change(moved, { target: { value: "" } });
    expect(openNames()).not.toContain("D5 YearBuilt");
    act(() => moved.blur());
    expect(openNames().slice(0, 5)).toEqual(["D1 PolicyholderType", "D2 POL_Required", "D3 Target_Premium", "D4 Legal_Expenses_Required", "D5 YearBuilt"]);
    expect(proposalPanel().queryByText(/^D5 In what year/)).toBeNull();
  });

  // P22 to P25 of slice 19.
  it("opens a refused answer again with its number, counts it, and links it to the check", async () => {
    await openSample(routes({ invalidName: true }));
    for (const [name, option] of [["D1 PolicyholderType", "Commercial SME customer"], ["D2 POL_Required", "£5,000,000"], ["D4 Legal_Expenses_Required", "Yes"]] as const) fireEvent.click(row(name).getByRole("button", { name: option }));
    const premium = proposalPanel().getByRole("group", { name: "D3 Target_Premium" });
    fireEvent.click(within(premium).getAllByRole("button")[0]!);
    for (const name of openNames().filter((item) => !item.includes("YearBuilt"))) fireEvent.change(row(name).getByRole("textbox"), { target: { value: "Made-up text" } });
    const year = () => row("D5 YearBuilt");
    fireEvent.change(year().getByRole("textbox"), { target: { value: "about 1984" } });
    expect(year().getByText(DECISION_TEXT.badForm.number)).toBeTruthy();
    expect(openNames()).toEqual(["D5 YearBuilt"]);
    fireEvent.change(year().getByRole("textbox"), { target: { value: "3000" } });
    expect(openNames()).toEqual([]);
    await waitFor(() => expect(openNames()).toContain("D5 YearBuilt"), { timeout: 4000 });
    expect(year().getByText("SchemeServe refused this answer")).toBeTruthy();
    expect(year().getByText(YEAR_MESSAGE)).toBeTruthy();
    expect(proposalPanel().getAllByRole("group", { name: /^D\d+ YearBuilt$/, hidden: true })).toHaveLength(1);
    fireEvent.click(year().getByRole("button", { name: DECISION_TEXT.backToCheck }));
    expect(document.activeElement?.id).toBe("ingest-check");
    expect(summary().getByRole("button", { name: `${openNames().length} need you` })).toBeTruthy();
  });

  it("does not wait for a bad answer whose question left play, and asks for it again with its question", async () => {
    const api = routes({ numberNotes: true });
    await openSample(api);
    for (const [name, option] of [["D1 PolicyholderType", "Commercial SME customer"], ["D2 POL_Required", "£5,000,000"], ["D3 Target_Premium", "4200"], ["D4 Legal_Expenses_Required", "Yes"]] as const) fireEvent.click(row(name).getByRole("button", { name: option }));
    const notes = openNames().find((name) => name.includes("LegalNotes"))!;
    fireEvent.change(row(notes).getByRole("textbox"), { target: { value: "none" } });
    fireEvent.change(row("D5 YearBuilt").getByRole("textbox"), { target: { value: "1984" } });
    expect(openNames()).toContain(notes);
    const gate = (option: string) => fireEvent.click(within(proposalPanel().getByRole("group", { name: "D4 Legal_Expenses_Required", hidden: true })).getByRole("button", { name: option, hidden: true }));
    gate("No");
    expect(openNames()).toEqual([]);
    await (await checkStatus()).findByText("Valid", undefined, { timeout: 4000 });
    gate("Yes");
    expect(openNames()).toContain(notes);
  });

  it("moves the focus to the next open decision when the answered row moves, and announces the move", async () => {
    await openSample();
    const option = row("D2 POL_Required").getByRole("button", { name: "£5,000,000" });
    act(() => option.focus());
    fireEvent.click(option);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("D3 Target_Premium");
    expect(proposalPanel().getByRole("status", { name: "Fact marks" }).textContent).toBe("D2 moved to Done.");
    // Up and Down move between open decisions only.
    const d1 = proposalPanel().getByRole("group", { name: "D1 PolicyholderType" });
    act(() => d1.focus());
    fireEvent.keyDown(d1, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("D3 Target_Premium");
  });

  it("shows the fact of a closed decision once under Mapped facts, as a short line that links to the decision", async () => {
    await openSample();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    fireEvent.click(proposalPanel().getByText("Proposer details: 5 facts mapped"));
    const mapped = within(proposalPanel().getByRole("region", { name: "Mapped facts" }));
    expect(mapped.queryByRole("group", { name: "Fact Policyholder type" })).toBeNull();
    const short = mapped.getByText((_, element) => element?.tagName === "LI" && element.textContent === "Policyholder type: Commercial SME customer, from D1");
    fireEvent.click(within(short).getByRole("button", { name: "Show the decision D1" }));
    expect(doneGroup("Done: 1 decision").open).toBe(true);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("D1 PolicyholderType");
    expect((document.activeElement!.closest("details") as HTMLDetailsElement).open).toBe(true);
  });

  it("copies the open decisions, then the done decisions with their values and sources", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openSample();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Copy the review as text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain("Summary: 14 facts. 8 mapped. 4 need you.");
    expect(text).toMatch(/\nDecisions\nD2 Misfit: POL_Required/);
    // Task 35: the Done line names the kind of the decision.
    expect(text).toContain("\n\nDone\nD1 Misfit: Policyholder type (PolicyholderType): Commercial SME customer (you).\n");
    expect(text).toContain("\n- Policyholder type: Commercial SME customer, from D1.");
    // The open decision line of D1 is gone.
    expect(text.indexOf("D1 Misfit: PolicyholderType")).toBe(-1);
  });
});

describe("the facts review: change any answer", () => {
  const question = (name: string) => within(proposalPanel().getByRole("listitem", { name: `Question ${name}` }));
  const sentValue = (api: ReturnType<typeof routes>, name: string) => checkBodies(api).at(-1)!.answers.find((answer) => answer.questionName === name)?.value;
  const openAll = () => {
    const summaryLine = proposalPanel().getByText(/^All questions \(\d+\)$/);
    const details = summaryLine.closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
  };
  const find = (text: string) => fireEvent.change(proposalPanel().getByRole("searchbox", { name: "Find a question or an answer" }), { target: { value: text } });
  const checkNow = async (api: ReturnType<typeof routes>) => {
    const before = checkBodies(api).length;
    fireEvent.click(proposalPanel().getByRole("button", { name: /^Check/ }));
    await waitFor(() => expect(checkBodies(api).length).toBe(before + 1));
  };

  it("goes from a mapped fact to its question, and the new answer replaces the fact in the check", async () => {
    const api = await openSample();
    fireEvent.click(proposalPanel().getByText(/^Premium and claims: .* mapped$/));
    const fact = within(proposalPanel().getByRole("group", { name: "Fact Claims" }));
    fireEvent.click(fact.getByRole("button", { name: "Change the answer" }));
    const claims = question("Any_Claims");
    expect(claims.getByText("No (from the submission)")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Yes");
    fireEvent.click(claims.getByRole("button", { name: "Yes" }));
    expect(question("Any_Claims").getByText("Yes (you)")).toBeTruthy();
    expect(within(proposalPanel().getByRole("group", { name: "Fact Claims" })).getByText("Your answer: Yes")).toBeTruthy();
    await checkNow(api);
    expect(sentValue(api, "Any_Claims")).toBe("Yes");
    // The fact counts again.
    fireEvent.click(question("Any_Claims").getByRole("button", { name: "Change the answer of Any claims?" }));
    fireEvent.click(question("Any_Claims").getByRole("button", { name: "Take back my answer" }));
    expect(question("Any_Claims").getByText("No (from the submission)")).toBeTruthy();
  });

  it("finds a question by its text, saves a typed answer only with Save, and can remove a mapped answer", async () => {
    const api = await openSample();
    openAll();
    find("position of the");
    fireEvent.click(question("PersonPosition").getByRole("button", { name: "Change the answer of Position of the contact" }));
    const box = () => question("PersonPosition").getByRole("textbox", { name: "Position of the contact" });
    fireEvent.change(box(), { target: { value: "" } });
    fireEvent.change(box(), { target: { value: "Partner" } });
    expect(question("PersonPosition").getByText("Director (from the submission)")).toBeTruthy();
    fireEvent.click(question("PersonPosition").getByRole("button", { name: "Save" }));
    expect(question("PersonPosition").getByText("Partner (you)")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change the answer of Position of the contact");
    fireEvent.click(document.activeElement!);
    fireEvent.click(question("PersonPosition").getByRole("button", { name: "Remove the answer" }));
    expect(question("PersonPosition").getByText("No answer (you)")).toBeTruthy();
    await checkNow(api);
    expect(sentValue(api, "PersonPosition") ?? "").toBe("");
  });

  it("asks before a click closes a question with typed text that is not saved", async () => {
    await openSample();
    openAll();
    find("PersonPosition");
    fireEvent.click(question("PersonPosition").getByRole("button", { name: "Change the answer of Position of the contact" }));
    const box = () => question("PersonPosition").getByRole("textbox", { name: "Position of the contact" }) as HTMLInputElement;
    fireEvent.change(box(), { target: { value: "Part" } });
    find("Any_Claims");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stay here" }));
    expect(box().value).toBe("Part");
    find("Any_Claims");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, remove it" }));
    expect(question("Any_Claims").getByRole("button", { name: /^Change the answer of/ })).toBeTruthy();
    // With no typed text, no question comes.
    find("PersonPosition");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("a changed answer takes the questions that it showed out of play", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: /^Accept the \d+ choices? Clef made$/ }));
    const notes = proposalPanel().getByRole("group", { name: /^D\d+ LegalNotes$/ });
    fireEvent.click(within(notes).getByRole("button", { name: "Change the answer of Legal_Expenses_Required" }));
    fireEvent.click(question("Legal_Expenses_Required").getByRole("button", { name: "No" }));
    expect(proposalPanel().queryByRole("group", { name: /^D\d+ LegalNotes$/ })).toBeNull();
    find("LegalNotes");
    expect(proposalPanel().getByText("No question in play has this text.")).toBeTruthy();
  });

  it("keeps the focus on the changed question when the answer takes other questions out of play", async () => {
    await openSample();
    fireEvent.click(proposalPanel().getByRole("button", { name: /^Accept the \d+ choices? Clef made$/ }));
    openAll();
    find("TenancyAgreements");
    fireEvent.click(question("TenancyAgreementsNumberOfProperties").getByRole("button", { name: /^Change the answer of/ }));
    // The person changes the gate from a decision while the other question is open.
    const notes = proposalPanel().getByRole("group", { name: /^D\d+ LegalNotes$/ });
    fireEvent.click(within(notes).getByRole("button", { name: "Change the answer of Legal_Expenses_Required" }));
    find("Legal_Expenses_Required");
    fireEvent.click(question("Legal_Expenses_Required").getByRole("button", { name: "No" }));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change the answer of Do you require legal expenses cover?");
  });
});
