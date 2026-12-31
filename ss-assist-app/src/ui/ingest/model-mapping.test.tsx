// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { viewFile } from "../../../test/file-viewer";
import { openAct } from "../../../test/act-stream";
import { page, q, rule, show, yesNo } from "../../../test/property-owners-set";
import { sampleReviewDefaults, sampleReviewSet } from "../../../test/sample-review-set";
import { SEARCH_SIZE } from "../../client/schemes";
import { SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../domain/ingest/sample-review";
import type { Disposition } from "../../domain/ingest/facts";
import { SESSION_ENDED_MESSAGE } from "../../client/cookie-session";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { INGEST_COLUMN_TEXT } from "./IngestColumn";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { syntheticDocx } from "../../../test/convert-fixtures";
import { FIXTURE, presentationPdf, smallFormPdf } from "../../../test/pdf-fixture";
import { INGEST_TEXT } from "../../jobs/submission/submission-state";
import { visionHeader } from "../../domain/ingest/page-vision";
import { VISION_NOTE_TEXT } from "../../jobs/submission/vision-words";

// The tests run the legacy build of pdf.js in Node (slice 5 Task 18b). Node has no canvas, so a fake draw makes the
// image of each page (slice 5 Task 18c). The image names the page, so that the fake route knows the page. The option
// words come from the real text layer. With readThrows set, the read of a page throws (review O2).
const vision = vi.hoisted(() => ({ readThrows: false }));
// The automatic retry of a failed unit waits 5 s (Task 9o). The tests here run with no wait: runMapping gets the waits 0
// through its input. unit-retry.test.ts tests the real waits with fake timers.
vi.mock("../../jobs/submission/mapping-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/mapping-run")>();
  return { ...actual, runMapping: (input: Parameters<typeof actual.runMapping>[0]) => actual.runMapping({ ...input, retryWaits: { firstDelayMs: 0, stepMs: 0 } }) };
});
vi.mock("../../jobs/submission/pdf-js", () => ({ loadPdfJs: () => import("pdfjs-dist/legacy/build/pdf.mjs") }));
vi.mock("../../jobs/submission/page-render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/page-render")>();
  return {
    ...actual,
    openPageImages: async (file: Blob) => {
      const images = await actual.openPageImages(
        file,
        () => import("pdfjs-dist/legacy/build/pdf.mjs"),
        async (page) => `data:image/jpeg;base64,${btoa(`page-${(page as unknown as { pageNumber: number }).pageNumber}`)}`,
      );
      if (images === null) return null;
      return {
        read: async (page: number) => {
          if (vision.readThrows) throw new Error("synthetic");
          return images.read(page);
        },
        close: images.close,
      };
    },
  };
});

// Slice 5 Task 11: the model in the UI. A dropped file goes to /api/act: extract-facts once, then map-submission for
// each unit, then choose-option for each misfit and gate that wants Clef. The review opens only when every unit is done
// or failed. The fake fetch stands in for the act route. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const CONVERT_URL = "/apps/assist/api/convert";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 71616;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const INITIALISE_PATH = `/quote/schemes/${SCHEME_ID}:initialise`;
const CHECK_PATH = `/quote/${REQUEST_ID}:validate-all`;
const GLM = "@cf/zai-org/glm-5.3";
const CLEF = "@cf/cloudflare/clef";
const FILE_NAME = "synthetic-submission.md";
const TRADE_LINE = "Trade: synthetic widget polishing";
const SHOP_LINE = "Shop trade: synthetic glass blowing";
const YEAR_LINE = "Year built: 1990";
const DESIGN_LINE = "Design work: 60 %";
const SUBMISSION_TEXT = `${SAMPLE_SUBMISSION_TEXT}${TRADE_LINE}\n${SHOP_LINE}\n${YEAR_LINE}\n${DESIGN_LINE}\n`;
// Task 9y: a gate on a FileLookup question. The platform stores the label of the lookup row as the answer, and the
// trigger tests that label, as the real sets do (EQUAL String on the label). The lookup id and labels are made up.
const TRADE_LOOKUP_ID = 9060;
const TRADE_LOOKUP_PATH = `/datalookups/${TRADE_LOOKUP_ID}`;

// The units of these tests have at most 40 questions, so that a job has more than one unit.
vi.mock("../../domain/ingest/units", async (original) => ({ ...(await original<typeof import("../../domain/ingest/units")>()), UNIT_MAX_QUESTIONS: 40 }));

// The sample set, and a last page of 41 extra questions with a long list. A page with more than 40 questions is a unit
// of its own, so the job has two units: the three sample pages, then the extra page.
// With late, the extra page also has a required gate, a kind that the gate shows with the default "Shop", and a shop
// trade that the kind "Shop" shows. The shop trade comes into play only after the person answers the gate Yes.
// With choice, the extra page also has a short drop-down, "Kind of glass work", that a fact can misfit.
// With gate, the extra page also has a required FileLookup gate, Trade_Kind, and a percentage that its label "Designers"
// shows (Task 9y).
// With years, the extra page also has a required choice, Years_Here, and a required detail, Prev_Work, that a Decimal
// EQUAL 0 rule on a data lookup column of Years_Here shows. An empty answer reads as 0, so the detail shows until the
// person gives another number (Task 9ab).
function questionSet(late = false, choice = false, gate = false, years = false) {
  const set = sampleReviewSet();
  const trades = Array.from({ length: 256 }, (_, index) => ({ key: `Trade ${index + 1}`, value: `Trade ${index + 1}` }));
  const extra = [
    q("TradeCode", "DropDown", { text: "Main trade", options: trades }),
    ...Array.from({ length: 40 }, (_, index) => q(`Extra_${index + 1}`, "Text", { text: `Extra question ${index + 1}` })),
  ];
  const triggers = [];
  if (late) {
    extra.push(
      q("Shop_Gate", "Radio", { required: true, text: "Is any part a shop?", options: yesNo() }),
      q("Shop_Kind", "DropDown", { text: "Kind of property", defaultValue: "Shop", options: [{ key: "Flat", value: "Flat" }, { key: "Shop", value: "Shop" }] }),
      q("Shop_Trade", "DropDown", { text: "Trade of the shop", options: [{ key: "Bakery", value: "Bakery" }, { key: "Florist", value: "Florist" }] }),
    );
    triggers.push(show("Shop_Kind", rule("Shop_Gate", "EQUAL", "String", "Yes")), show("Shop_Trade", rule("Shop_Kind", "EQUAL", "String", "Shop")));
  }
  if (gate) {
    extra.push(
      q("Trade_Kind", "FileLookup", { required: true, text: "Trade", fileLookup: String(TRADE_LOOKUP_ID) }),
      q("Design_Share", "Percentage", { text: "Share of design work" }),
    );
    triggers.push(show("Design_Share", rule("Trade_Kind", "EQUAL", "String", "Designers")));
  }
  if (years) {
    const counts = ["0", "1", "2", "3", "4", "5", "5+"].map((value) => ({ key: value, value }));
    extra.push(q("Years_Here", "DropDown", { required: true, text: "Years at this address?", options: counts }), q("Prev_Work", "TextArea", { required: true, text: "Earlier experience in the trade" }));
    triggers.push(show("Prev_Work", rule("Years_Here", "EQUAL", "Decimal", "0", "DATALOOKUP_ID_9001")));
  }
  if (choice) extra.push(q("Glass_Kind", "DropDown", { text: "Kind of glass work", options: [{ key: "Blown", value: "Blown" }, { key: "Stained", value: "Stained" }] }));
  set.questionPages.push(page("Extra", extra, triggers, { pageTitle: "Extra details" }));
  return { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
}

type Body = { answers: { questionName: string; value: string }[] };

function checkReply(body: Body, gate = false, years = false) {
  const values = new Map(body.answers.map((answer) => [answer.questionName, answer.value]));
  const required = (name: string) => ((values.get(name) ?? "") === "" ? { isVisible: true, isValid: false, validationError: "This question is required" } : { isVisible: true, isValid: true });
  // Core reads a text that is not a number as 0 (RES:380-384).
  const yearsZero = Number(values.get("Years_Here") ?? "") === 0 || Number.isNaN(Number(values.get("Years_Here")));
  const yearQuestions = years ? { Years_Here: required("Years_Here"), Prev_Work: yearsZero ? required("Prev_Work") : { isVisible: false, isValid: true } } : {};
  const questions: Record<string, unknown> = { YearBuilt: required("YearBuilt"), ...(gate ? { Trade_Kind: required("Trade_Kind") } : {}), ...yearQuestions };
  const valid = Object.values(questions).every((entry) => (entry as { isValid: boolean }).isValid);
  return { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: valid ? "Valid" : "Invalid", pages: {}, questions };
}

// The facts of the sample with the ids that the act route gives, and one more fact for the long list.
const FACT_ID = (id: string) => `fact-${id.slice(1)}`;
const FACTS = [
  ...SAMPLE_MAPPING.facts.map((fact) => ({ id: FACT_ID(fact.id), topic: "submission", label: fact.label, value: fact.value, source: "submission", quote: fact.quote })),
  { id: "fact-15", topic: "submission", label: "Trade", value: "synthetic widget polishing", source: "submission", quote: TRADE_LINE },
];

function sampleDispositions(): Disposition[] {
  return SAMPLE_MAPPING.dispositions.map((disposition) => {
    const renamed = { ...disposition, factId: FACT_ID(disposition.factId) } as Disposition;
    return renamed.state === "replaced" ? { ...renamed, replacedBy: FACT_ID(renamed.replacedBy) } : renamed;
  });
}

const EXTRA_DISPOSITIONS: Disposition[] = [{ factId: "fact-15", state: "mapped", destination: { kind: "question", name: "TradeCode" }, value: "synthetic widget polishing" }];

type ActBody = Record<string, unknown> & { task: string };

// Clef's fixed choices, by question text.
const CLEF_CHOICES: Record<string, { option: string; score: number }> = {
  "Policyholder type": { option: "Micro Enterprise customer", score: 0.91 },
  "Property owners liability limit": { option: "5000000", score: 0.62 },
  "Do you require legal expenses cover?": { option: "Yes", score: 0.93 },
};

type ActOptions = {
  // The set with the late shop questions (questionSet).
  late?: boolean;
  // The set with the short drop-down Glass_Kind (questionSet).
  choice?: boolean;
  // The set with the FileLookup gate Trade_Kind (questionSet, Task 9y).
  gate?: boolean;
  // The set with Years_Here and Prev_Work (questionSet, Task 9ab).
  years?: boolean;
  extract?: () => Response | Promise<Response>;
  // The reply of the unit whose first page is pageId.
  unit?: (pageId: string, body: ActBody) => Response | Promise<Response> | undefined;
  clef?: (body: ActBody) => Response | Promise<Response> | undefined;
  // The reply of the read-page task for a page (Task 18c).
  readPage?: (page: number) => Response | Promise<Response>;
  // The reply of the convert route. When absent, it is the text of the synthetic submission.
  convert?: () => Response | Promise<Response>;
};

function extractReply() {
  return json(200, { facts: FACTS, dropped: [{ index: 3, reason: "quote-not-found", quote: "Roof: synthetic slate", value: "synthetic slate", label: "Roof" }], model: GLM, durationMs: 12000, issues: [] });
}

function unitReply(pageIds: string[], dispositions: Disposition[] | null, durationMs: number) {
  return json(200, {
    dispositions,
    dropped: [],
    pageIds,
    model: GLM,
    durationMs,
    issues: dispositions === null ? [{ id: "act:unreadable-mapping", severity: "blocking", title: "x", reason: "y" }] : [],
  });
}

function actHandler(options: ActOptions): FetchHandler {
  return (_url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody;
    if (body.task === "extract-facts") return options.extract?.() ?? extractReply();
    if (body.task === "map-submission") {
      const pageIds = (body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId);
      const own = options.unit?.(pageIds[0]!, body);
      if (own !== undefined) return own;
      return pageIds[0] === "Extra" ? unitReply(pageIds, EXTRA_DISPOSITIONS, 30500) : unitReply(pageIds, sampleDispositions(), 41000);
    }
    if (body.task === "read-page") {
      const page = Number(atob(String(body.image).slice("data:image/jpeg;base64,".length)).slice("page-".length));
      return options.readPage?.(page) ?? json(502, { error: "unavailable", message: "x" });
    }
    if (body.task === "choose-option") {
      const own = options.clef?.(body);
      if (own !== undefined) return own;
      const choice = CLEF_CHOICES[String(body.question)];
      if (choice === undefined) return json(502, { error: "bad-reply", message: "x" });
      return json(200, { ...choice, probabilities: [], model: CLEF, durationMs: 800 });
    }
    return json(400, { error: "bad_request", message: "x" });
  };
}

function routes(options: ActOptions = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: actHandler(options),
    [CONVERT_URL]: () => options.convert?.() ?? json(200, { text: SUBMISSION_TEXT }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [scheme()] }),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questionSet(options.late, options.choice, options.gate, options.years)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet(options.late, options.choice, options.gate, options.years)),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, questionSet(options.late, options.choice, options.gate, options.years)),
    [`${DEV}${INITIALISE_PATH}`]: () =>
      json(200, { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, answers: [...sampleReviewDefaults(), ...(options.late ? [{ questionName: "Shop_Kind", value: "Shop" }] : [])], quoteType: "First Premium", quoteStage: "Quote" }),
    [`${DEV}${CHECK_PATH}`]: (_url, init) => json(200, checkReply(JSON.parse(String(init.body)) as Body, options.gate, options.years)),
    [`${DEV}${TRADE_LOOKUP_PATH}`]: () =>
      json(200, { dataLookupId: TRADE_LOOKUP_ID, rowCount: 3, rows: [{ items: ["Builders", "B"] }, { items: ["Designers", "D"] }, { items: ["Surveyors", "S"] }] }),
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

function conversation() {
  return within(screen.getByRole("region", { name: "Conversation" }));
}

function row(name: string) {
  return within(proposalPanel().getByRole("group", { name }));
}

function decisionNames(): string[] {
  return proposalPanel()
    .getAllByRole("group", { name: /^D\d+ / })
    .map((item) => item.getAttribute("aria-label") ?? "");
}

function actBodies(api: ReturnType<typeof routes>, task?: string): ActBody[] {
  return api.calls
    .filter((call) => call.url === ACT_URL)
    .map((call) => JSON.parse(String(call.init.body)) as ActBody)
    .filter((body) => task === undefined || body.task === task);
}

function coverage() {
  return within(proposalPanel().getByRole("list", { name: "Coverage" }));
}

function methods() {
  return within(proposalPanel().getByRole("list", { name: "Model calls" }));
}

async function settle(ms = 20) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

// Opens the scheme and the drop, and drops the submission file. The drop goes to the model by default.
async function drop<T extends ReturnType<typeof routes>>(api: T, page = PAGE): Promise<T> {
  render(<App fetch={api.fetch} page={page} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  const input = await proposalPanel().findByLabelText("Submission file");
  fireEvent.change(input, { target: { files: [new File([SUBMISSION_TEXT], FILE_NAME, { type: "text/markdown" })] } });
  return api;
}

async function openReview<T extends ReturnType<typeof routes>>(api: T = routes() as T, page = PAGE): Promise<T> {
  await drop(api, page);
  await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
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

describe("the model in the UI", () => {
  it("a full review: extract once, one call for each unit, Clef for each misfit and gate, then the review", async () => {
    const api = await openReview();
    expect(actBodies(api, "extract-facts")).toHaveLength(1);
    const units = actBodies(api, "map-submission");
    expect(units.map((body) => (body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId))).toEqual([
      ["Proposer", "Cover", "Claims"],
      ["Extra"],
    ]);
    // Each unit gets the facts with the ids of the extract step.
    for (const body of units) expect((body.facts as { id: string }[]).map((fact) => fact.id)).toEqual(FACTS.map((fact) => fact.id));
    // Clef runs for the two misfits and the gate. The long list gets no Clef call.
    expect(actBodies(api, "choose-option").map((body) => body.question).sort()).toEqual(Object.keys(CLEF_CHOICES).sort());

    expect(decisionNames()).toEqual(["D1 PolicyholderType", "D2 POL_Required", "D3 TradeCode", "D4 Target_Premium", "D5 Legal_Expenses_Required", "D6 YearBuilt"]);
    expect(row("D1 PolicyholderType").getByText("Clef 91%")).toBeTruthy();
    expect(row("D1 PolicyholderType").getByText("Clef chose. Not accepted yet.")).toBeTruthy();
    expect(row("D2 POL_Required").getByText("Clef 62%")).toBeTruthy();
    expect(row("D5 Legal_Expenses_Required").getByText("Clef 93%")).toBeTruthy();
    // A long list gets no Clef call, and the row says why in fixed text.
    expect(row("D3 TradeCode").getByText("The list has more than 255 options, so Clef gives no proposal. Choose the option.")).toBeTruthy();

    // Every page is covered, so the pages fold to one line.
    expect(coverage().getByText("4 pages covered").closest("details")!.open).toBe(false);
    expect(coverage().getByText("Proposer details: covered")).toBeTruthy();
    expect(coverage().getByText("Extra details: covered")).toBeTruthy();
    // The extract step reports the fact that it dropped.
    expect(proposalPanel().getByText("The model gave 1 fact whose quote is not in the submission. Assist dropped it.")).toBeTruthy();
    // Task 9j: the note lists the dropped fact with its quote and its value, for information only. It has no button.
    // Task 9ac: the note folds to "1 fact dropped", collapsed, with the list inside.
    const note = proposalPanel().getByText("1 fact dropped");
    expect(note.tagName).toBe("SUMMARY");
    expect((note.parentElement as HTMLDetailsElement).open).toBe(false);
    const lost = within(proposalPanel().getByRole("list", { name: "Dropped facts" }));
    expect(lost.getByText("Roof: synthetic slate")).toBeTruthy();
    expect(lost.getByText("synthetic slate")).toBeTruthy();
    expect(lost.queryAllByRole("button")).toEqual([]);
  });

  // Slice 19 Task 25.
  it("shows the submission of the person in the viewer, with no new call", async () => {
    const api = await openReview();
    const calls = api.calls.length;
    expect(await viewFile(`View ${FILE_NAME}`)).toEqual({ name: FILE_NAME, text: SUBMISSION_TEXT });
    expect(api.calls).toHaveLength(calls);
  });

  it("the method badges show the model ids and the durations of extract, each unit, and Clef", async () => {
    await openReview();
    const list = methods();
    expect(list.getAllByText(GLM)).toHaveLength(3);
    expect(list.getAllByText(CLEF)).toHaveLength(3);
    expect(list.getByText("read the facts in 12 s")).toBeTruthy();
    expect(list.getByText("mapped unit 1 in 41 s")).toBeTruthy();
    expect(list.getByText("mapped unit 2 in 30.500 s")).toBeTruthy();
    expect(list.getAllByText("chose an option in 0.800 s")).toHaveLength(3);
    expect(list.getByText("Unit 1: Proposer details, Cover, Premium and claims")).toBeTruthy();
    expect(list.getByText("Unit 2: Extra details")).toBeTruthy();
  });

  it("opens the review only when every unit is done", async () => {
    const held = deferred<Response>();
    const api = routes({ unit: (pageId) => (pageId === "Extra" ? held.promise : undefined) });
    await drop(api);
    await waitFor(() => expect(actBodies(api, "map-submission")).toHaveLength(2));
    await settle(50);
    expect(proposalPanel().queryByRole("group", { name: "Summary" })).toBeNull();
    expect(proposalPanel().getByText("Mapping the facts: 1 of 2 units done.")).toBeTruthy();
    // The person can read the submission while the model works.
    expect(contextPanel().getByRole("region", { name: "Submission text" }).textContent).toContain("Larchmont Lettings Ltd");
    expect(actBodies(api, "choose-option")).toHaveLength(0);
    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 1000));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
  });

  // Slice 11 Task 38: from the lines of the act route to the text on the page.
  it("counts the units at work, and says what the model does in them", async () => {
    const [main, extra] = [openAct(actPhaseLine("waiting")), openAct(actPhaseLine("waiting"))];
    await drop(routes({ unit: (pageId) => (pageId === "Extra" ? extra.response : main.response) }));
    const line = (text: string) => waitFor(() => expect(proposalPanel().getByText(text).closest(".working-line")).not.toBeNull());
    await line(`Mapping the facts: 0 of 2 units done, 2 at work. ${PHASE_TEXT.waiting}`);
    main.send(actPhaseLine("thinking"));
    await line(`Mapping the facts: 0 of 2 units done, 2 at work. ${PHASE_TEXT.working}`);
    extra.end(await unitReply(["Extra"], EXTRA_DISPOSITIONS, 1000).json());
    await line(`Mapping the facts: 1 of 2 units done. ${PHASE_TEXT.thinking}`);
    main.end(await unitReply(["Proposer", "Cover", "Claims"], sampleDispositions(), 1000).json());
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
  });

  it("a unit that fails: its pages show as not covered, and the review opens for the rest", async () => {
    await openReview(routes({ unit: (pageId) => (pageId === "Extra" ? json(502, { error: "timeout", message: "x" }) : undefined) }));
    expect(coverage().getByText("Extra details: not covered")).toBeTruthy();
    expect(coverage().getByText("Proposer details: covered")).toBeTruthy();
    expect(proposalPanel().getByText("1 page is not covered, because a model call failed. Answer its required questions in the decisions, or remove the submission and drop it again.")).toBeTruthy();
    // The rest of the review stands.
    expect(row("D1 PolicyholderType").getByText("Clef 91%")).toBeTruthy();
    const unit = within(methods().getByText("Unit 2: Extra details").closest("li")!);
    expect(unit.getByText(/^The model call failed after [\d.]+ s\. Its pages are not covered\.$/)).toBeTruthy();
  });

  it("a reply that does not parse: the pages of the unit are not covered, and the review opens", async () => {
    await openReview(routes({ unit: (pageId, body) => (pageId === "Proposer" ? unitReply((body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId), null, 9000) : undefined) }));
    for (const title of ["Proposer details", "Cover", "Premium and claims"]) expect(coverage().getByText(`${title}: not covered`)).toBeTruthy();
    expect(coverage().getByText("Extra details: covered")).toBeTruthy();
    expect(within(proposalPanel().getByRole("group", { name: "Summary" })).getByRole("button", { name: "0 mapped" })).toBeTruthy();
    // The unit has a model reply, so its badge shows, with the reason.
    const unit = within(methods().getByText("Unit 1: Proposer details, Cover, Premium and claims").closest("li")!);
    expect(unit.getByText("mapped unit 1 in 9 s")).toBeTruthy();
    expect(unit.getByText("The model call failed after 9 s: reply not readable. Its pages are not covered.")).toBeTruthy();
  });

  // Task 9g (E3 run 4): a reply cut at the part marker of a split was valid JSON. Each later fact of the unit then got a
  // silent "not mapped". The browser reads the dispositions again, so a bare "Part" fails the unit.
  it("a reply cut at the part marker of a split: the pages of the unit are not covered, and no fact gets a silent not mapped", async () => {
    const cut: Disposition = { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "YearBuilt" }, value: "3", conversion: "Part " };
    await openReview(
      routes({ unit: (pageId, body) => (pageId === "Proposer" ? unitReply((body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId), [...sampleDispositions(), cut], 9000) : undefined) }),
    );
    for (const title of ["Proposer details", "Cover", "Premium and claims"]) expect(coverage().getByText(`${title}: not covered`)).toBeTruthy();
    expect(coverage().getByText("Extra details: covered")).toBeTruthy();
    expect(within(proposalPanel().getByRole("group", { name: "Summary" })).getByRole("button", { name: "0 mapped" })).toBeTruthy();
    const unit = within(methods().getByText("Unit 1: Proposer details, Cover, Premium and claims").closest("li")!);
    expect(unit.getByText("The model call failed after 9 s: reply not readable. Its pages are not covered.")).toBeTruthy();
  });

  // Task 9h (E3 run 5): GLM 5.3 wrote fact ids as "1" and "11". The route dropped each such disposition, and each such
  // fact got a silent "not mapped". A unit reply that names an id that code did not give is a failed unit.
  const pagesOf = (body: ActBody) => (body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId);
  it.each([
    [
      "the route reports a drop of an unknown fact id",
      (body: ActBody) =>
        json(200, { dispositions: sampleDispositions(), dropped: [{ index: 3, reason: "unknown-fact" }], pageIds: pagesOf(body), model: GLM, durationMs: 9000, issues: [] }),
    ],
    [
      "the route reports a drop of an unknown replacement",
      (body: ActBody) =>
        json(200, { dispositions: sampleDispositions(), dropped: [{ index: 3, reason: "unknown-replacement" }], pageIds: pagesOf(body), model: GLM, durationMs: 9000, issues: [] }),
    ],
    ["a disposition names a fact id that code did not give", (body: ActBody) => unitReply(pagesOf(body), [...sampleDispositions(), { factId: "1", state: "not relevant", reason: "x" }], 9000)],
    [
      "a replacement names a fact id that code did not give",
      (body: ActBody) => unitReply(pagesOf(body), [...sampleDispositions(), { factId: "fact-1", state: "replaced", reason: "x", replacedBy: "2" }], 9000),
    ],
  ])("a unit reply where %s: the pages of the unit are not covered, and no fact gets a silent not mapped", async (_name, reply) => {
    await openReview(routes({ unit: (pageId, body) => (pageId === "Proposer" ? reply(body) : undefined) }));
    for (const title of ["Proposer details", "Cover", "Premium and claims"]) expect(coverage().getByText(`${title}: not covered`)).toBeTruthy();
    expect(coverage().getByText("Extra details: covered")).toBeTruthy();
    expect(within(proposalPanel().getByRole("group", { name: "Summary" })).getByRole("button", { name: "0 mapped" })).toBeTruthy();
    const unit = within(methods().getByText("Unit 1: Proposer details, Cover, Premium and claims").closest("li")!);
    expect(unit.getByText("The model call failed after 9 s: reply not readable. Its pages are not covered.")).toBeTruthy();
  });

  // Task 9n, sub-tasks 4 and 5 (Nic, 2026-11-29): the facts that no question takes show in their own group, with one
  // action that marks them all as not needed. Each fact keeps its own action. The group is not shown when it is empty.
  it("the facts that no question takes: their own group, one action for all, and an action for each fact", async () => {
    await openReview(routes({ unit: (pageId, body) => (pageId === "Extra" ? unitReply(pagesOf(body), [], 9000) : undefined) }));
    const group = within(proposalPanel().getByRole("region", { name: "No question in this scheme takes these facts" }));
    const item = within(group.getByRole("group", { name: "Fact Trade" }));
    expect(item.getByText("No question takes this fact.")).toBeTruthy();
    expect(item.getByRole("button", { name: "Mark as not needed" })).toBeTruthy();
    fireEvent.click(group.getByRole("button", { name: "Mark all as not needed" }));
    await settle();
    // Review N1: the focus moves to the group heading, and a polite live region says what changed.
    expect(document.activeElement).toBe(proposalPanel().getByRole("heading", { name: "No question in this scheme takes these facts" }));
    expect(proposalPanel().getByRole("status", { name: "Fact marks" }).textContent).toBe("Marked 1 fact as not needed.");
    const done = within(proposalPanel().getByRole("group", { name: "Fact Trade" }));
    // Task 9ac: a marked fact is one line. "not needed" says that it gives no value (review R3).
    expect(done.getByText("Trade synthetic widget polishing: not needed")).toBeTruthy();
    expect(done.queryByRole("button", { name: "Mark as not needed" })).toBeNull();
    expect(group.queryByRole("button", { name: "Mark all as not needed" })).toBeNull();
    // The person can take the resolution back, fact by fact.
    fireEvent.click(done.getByRole("button", { name: "Undo" }));
    await settle();
    expect(proposalPanel().getByRole("status", { name: "Fact marks" }).textContent).toBe("Took back 1 mark.");
    expect(within(proposalPanel().getByRole("group", { name: "Fact Trade" })).getByRole("button", { name: "Mark as not needed" })).toBeTruthy();
  });

  // Review of Task 9p: a replacement by a fact that no question takes is a fact with an issue. It shows the model's
  // reason, it counts as an open fact, so the proposal blocks Confirm, and a mark resolves it.
  it("a replacement by a fact that no question takes: a fact with an issue, with the model's reason and a mark", async () => {
    const dispositions = sampleDispositions().map((disposition) => (disposition.factId === "fact-6" ? ({ factId: "fact-6", state: "not relevant", reason: "r" } as const) : disposition));
    await openReview(routes({ unit: (pageId, body) => (pageId === "Proposer" ? unitReply(pagesOf(body), dispositions, 9000) : undefined) }));
    const issues = within(proposalPanel().getByRole("region", { name: "Facts with an issue" }));
    const item = within(issues.getByRole("group", { name: "Fact Start date" }));
    expect(item.getByText("Only a later fact that a question takes can replace this fact.")).toBeTruthy();
    expect(item.getByText("A later line gives the start date.")).toBeTruthy();
    fireEvent.click(item.getByRole("button", { name: "Mark as not needed" }));
    await settle();
    expect(within(issues.getByRole("group", { name: "Fact Start date" })).getByText(/^Start date .*: not needed$/)).toBeTruthy();
  });

  // Task 9ac (Nic, 2026-11-30): each group below the decisions folds. A group starts open when a fact in it needs the
  // person, and collapsed when none does. The summary gives the group name and the counts, and the counts update live.
  // A group does not close under the person's cursor when its last open fact is resolved.
  it("folds each group below the decisions, open when a fact needs the person, with live counts in the summary", async () => {
    await openReview(routes({ unit: (pageId, body) => (pageId === "Extra" ? unitReply(pagesOf(body), [], 9000) : undefined) }));
    const groupOf = (name: string) => proposalPanel().getByRole("region", { name }).querySelector("details")!;
    const summaryOf = (name: string) => groupOf(name).querySelector(":scope > summary")!;
    const notMapped = "No question in this scheme takes these facts";
    expect(groupOf(notMapped).open).toBe(true);
    expect(summaryOf(notMapped).textContent).toBe(`${notMapped} (1)`);
    // Nothing in the mapped facts or in the unused facts needs the person.
    expect(groupOf("Mapped facts").open).toBe(false);
    expect(summaryOf("Mapped facts").textContent).toMatch(/^Mapped facts \(\d+\)$/);
    expect(groupOf("Not relevant and replaced").open).toBe(false);
    expect(summaryOf("Not relevant and replaced").textContent).toMatch(/^Not relevant and replaced \(\d+\)$/);
    fireEvent.click(within(groupOf(notMapped)).getByRole("button", { name: "Mark all as not needed" }));
    await settle();
    expect(summaryOf(notMapped).textContent).toBe(`${notMapped} (1, 1 marked)`);
    // The group stays open after its last open fact is resolved.
    expect(groupOf(notMapped).open).toBe(true);
    // A marked fact is one line, with its actions.
    const line = within(proposalPanel().getByRole("group", { name: "Fact Trade" }));
    expect(line.getByText("Trade synthetic widget polishing: not needed")).toBeTruthy();
    expect(line.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(line.getByRole("button", { name: "Show in the submission" })).toBeTruthy();
    expect(line.queryByText("No question takes this fact.")).toBeNull();
    // A summary link opens a collapsed group.
    fireEvent.click(within(proposalPanel().getByRole("group", { name: "Summary" })).getByRole("button", { name: /mapped$/ }));
    expect(groupOf("Mapped facts").open).toBe(true);
  });

  it("the facts that no question takes: no group when each fact has a question", async () => {
    await openReview();
    expect(proposalPanel().queryByRole("region", { name: "No question in this scheme takes these facts" })).toBeNull();
    expect(proposalPanel().queryByRole("button", { name: "Mark all as not needed" })).toBeNull();
  });

  it("the extract step fails: the review does not open, and a fixed message shows", async () => {
    const api = await drop(routes({ extract: () => json(502, { error: "timeout", message: "Synthetic platform text" }) }));
    expect(await proposalPanel().findByText("The model did not read the facts of the submission, so the review did not open. Remove the submission and drop it again, or answer the required questions by hand.")).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: "Summary" })).toBeNull();
    expect(proposalPanel().queryByText("Synthetic platform text")).toBeNull();
    expect(actBodies(api, "map-submission")).toHaveLength(0);
    // The manual form stays open to the person.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Answer the required questions by hand" }));
    await proposalPanel().findByRole("group", { name: /^D\d+ YearBuilt$/ }, { timeout: 3000 });
    expect(actBodies(api)).toHaveLength(1);
  });

  it("an extract reply that does not parse gives the same fixed message", async () => {
    await drop(routes({ extract: () => json(200, { facts: null, dropped: [], model: GLM, durationMs: 5000, issues: [] }) }));
    expect(await proposalPanel().findByText(/^The model did not read the facts of the submission/)).toBeTruthy();
    expect(proposalPanel().queryByRole("group", { name: "Summary" })).toBeNull();
  });

  it("a typed yes never confirms: it changes no decision and sends nothing", async () => {
    const api = await openReview();
    const before = api.calls.length;
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await conversation().findByText("A typed yes does not confirm and does not accept a choice of Clef. Use the controls of each decision.")).toBeTruthy();
    await settle();
    expect(api.calls.length).toBe(before);
    expect(row("D1 PolicyholderType").getByText("Clef chose. Not accepted yet.")).toBeTruthy();
  });

  it("sends the submission and the context to the Worker in the act requests only, and to no storage, log line, or Source", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(...args);
      });
    }
    const api = await openReview();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 2 choices Clef made" }));
    await settle();
    // Each act body holds exactly the fields of its task.
    for (const body of actBodies(api, "extract-facts")) expect(Object.keys(body).sort()).toEqual(["submission", "task"]);
    for (const body of actBodies(api, "map-submission")) expect(Object.keys(body).sort()).toEqual(["context", "facts", "submission", "task"]);
    for (const body of actBodies(api, "choose-option")) {
      expect(Object.keys(body).sort()).toEqual(body.kind === "misfit" ? ["evidence", "kind", "options", "question", "task", "value"] : ["evidence", "kind", "options", "question", "task"]);
    }
    // The submission goes in the extract and unit bodies only. No SchemeServe call holds it. A mapped answer goes in
    // the check, so the test looks for a line that no question takes.
    const holders = api.calls.filter((call) => String(call.init.body ?? "").includes("closes at 5pm on Fridays"));
    expect(holders.every((call) => call.url === ACT_URL)).toBe(true);
    expect(holders.map((call) => (JSON.parse(String(call.init.body)) as ActBody).task)).toEqual(["extract-facts", "map-submission", "map-submission"]);
    // No browser storage, no log line, no Source.
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const lines = logged.map((item) => (item instanceof Error ? item.message : String(item))).join("\n");
    // No fact value, no quote, and no line of the submission reaches a log line.
    for (const fact of FACTS) {
      expect(lines).not.toContain(fact.value);
      expect(lines).not.toContain(fact.quote);
    }
    expect(lines).not.toContain(TRADE_LINE);
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    // The card of the submission shows its text on the page. No Source holds it.
    const text = sources.getByRole("region", { name: "Submission text" });
    expect(sources.getAllByText(/Larchmont/).every((element) => text.contains(element))).toBe(true);
    expect(sources.getByText(FILE_NAME)).toBeTruthy();
  });


  it("runs Clef once for a misfit that appears after the review opens", async () => {
    const shopFact = { id: "fact-16", topic: "submission", label: "Shop trade", value: "synthetic glass blowing", source: "submission", quote: SHOP_LINE };
    const shop: Disposition = { factId: "fact-16", state: "mapped", destination: { kind: "question", name: "Shop_Trade" }, value: "synthetic glass blowing" };
    const api = await openReview(
      routes({
        late: true,
        extract: () => json(200, { facts: [...FACTS, shopFact], dropped: [], model: GLM, durationMs: 12000, issues: [] }),
        unit: (pageId) => (pageId === "Extra" ? unitReply(["Extra"], [...EXTRA_DISPOSITIONS, shop], 30500) : undefined),
        clef: (body) => (body.question === "Trade of the shop" ? json(200, { option: "Florist", score: 0.88, probabilities: [], model: CLEF, durationMs: 700 }) : undefined),
      }),
    );
    // The shop trade is not in play when the review opens, so it has no decision and no Clef call.
    expect(actBodies(api, "choose-option")).toHaveLength(3);
    expect(proposalPanel().queryByRole("group", { name: /^D\d+ Shop_Trade$/ })).toBeNull();
    fireEvent.click(within(proposalPanel().getByRole("group", { name: /^D\d+ Shop_Gate$/ })).getByRole("button", { name: "Yes" }));
    const late = await proposalPanel().findByRole("group", { name: /^D\d+ Shop_Trade$/ });
    expect(await within(late).findByText("Clef 88%", undefined, { timeout: 3000 })).toBeTruthy();
    await settle(50);
    const asked = actBodies(api, "choose-option").filter((body) => body.question === "Trade of the shop");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ kind: "misfit", value: "synthetic glass blowing", options: ["Bakery", "Florist"] });
    expect(actBodies(api, "choose-option")).toHaveLength(4);
  });

  // Task 9y (Nic's labs run, 2026-11-30): the person answers a gate on a FileLookup question. The held answer goes to the
  // body, its fact maps, and a message of a check before the answer does not show for the gate that the person answered.
  it("releases the answer that waits for a FileLookup gate, and shows no message of an earlier check for the gate", async () => {
    const designFact = { id: "fact-17", topic: "submission", label: "Design share", value: "60", source: "submission", quote: DESIGN_LINE };
    const design: Disposition = { factId: "fact-17", state: "mapped", destination: { kind: "question", name: "Design_Share" }, value: "60" };
    const api = await openReview(
      routes({
        gate: true,
        extract: () => json(200, { facts: [...FACTS, designFact], dropped: [], model: GLM, durationMs: 12000, issues: [] }),
        unit: (pageId) => (pageId === "Extra" ? unitReply(["Extra"], [...EXTRA_DISPOSITIONS, design], 30500) : undefined),
      }),
    );
    const checks = () => api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => (JSON.parse(String(call.init.body)) as Body).answers);
    // The first check runs on the load, before the answer. Core then calls the gate required.
    await waitFor(() => expect(checks()).toHaveLength(1));
    expect(checks()[0]!.some((answer) => answer.questionName === "Trade_Kind")).toBe(false);
    expect(checks()[0]!.some((answer) => answer.questionName === "Design_Share")).toBe(false);
    const gateName = /^D\d+ Trade_Kind$/;
    const gate = within(proposalPanel().getByRole("group", { name: gateName }));
    expect(gate.getByText(/Waiting for this answer: Design_Share shows when the answer is Designers/)).toBeTruthy();
    fireEvent.click(await gate.findByRole("button", { name: "Designers" }));
    await settle();
    // One decision for the gate, closed by the person. No message of the check before the answer shows for it.
    const groups = proposalPanel().getAllByRole("group", { name: gateName });
    expect(groups).toHaveLength(1);
    expect(within(groups[0]!).getByText("Answered by you")).toBeTruthy();
    expect(within(groups[0]!).queryByText(/Waiting for this answer/)).toBeNull();
    expect(proposalPanel().queryByText("This question is required for Trade_Kind")).toBeNull();
    // The fact that waited for the gate is a mapped fact now.
    expect(proposalPanel().getByText("Extra details: 1 fact mapped")).toBeTruthy();
    expect(proposalPanel().getByRole("group", { name: "Fact Design share" })).toBeTruthy();
    // A check with the current answers sends the gate answer and the released answer, and Core calls nothing invalid
    // for the gate.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checks()).toHaveLength(2));
    const second = checks()[1]!;
    expect(second).toContainEqual({ questionName: "Trade_Kind", value: "Designers" });
    expect(second).toContainEqual({ questionName: "Design_Share", value: "60" });
    await settle();
    expect(proposalPanel().getAllByRole("group", { name: gateName })).toHaveLength(1);
    expect(proposalPanel().queryByText("This question is required for Trade_Kind")).toBeNull();
  });

  // Task 9ab (Nic's labs run, 2026-11-30): an answer puts another question out of play. The message of the check before
  // the answer does not show for that question, and no decision stays for it.
  it("shows no decision for a question that an answer put out of play since the last check", async () => {
    const api = await openReview(routes({ years: true }));
    const checks = () => api.calls.filter((call) => call.url === `${DEV}${CHECK_PATH}`).map((call) => (JSON.parse(String(call.init.body)) as Body).answers);
    await waitFor(() => expect(checks()).toHaveLength(1));
    await settle();
    expect(decisionNames().some((name) => /^D\d+ Prev_Work$/.test(name))).toBe(true);
    const years = within(proposalPanel().getByRole("group", { name: /^D\d+ Years_Here$/ }));
    fireEvent.change(years.getByLabelText("Years at this address?"), { target: { value: "3" } });
    await settle();
    expect(within(proposalPanel().getByRole("group", { name: /^D\d+ Years_Here$/ })).getByText("Answered by you")).toBeTruthy();
    expect(decisionNames().some((name) => /^D\d+ Prev_Work$/.test(name))).toBe(false);
    // A check with the current answers sends the answer and no Prev_Work.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checks()).toHaveLength(2));
    expect(checks()[1]).toContainEqual({ questionName: "Years_Here", value: "3" });
    expect(checks()[1]!.some((answer) => answer.questionName === "Prev_Work")).toBe(false);
    await settle();
    expect(decisionNames().some((name) => /^D\d+ Prev_Work$/.test(name))).toBe(false);
  });

  it("aborts the calls in flight when the person removes the submission", async () => {
    const held = deferred<Response>();
    const api = routes({ unit: (pageId) => (pageId === "Extra" ? held.promise : undefined) });
    await drop(api);
    await waitFor(() => expect(actBodies(api, "map-submission")).toHaveLength(2));
    const call = api.calls.filter((item) => item.url === ACT_URL).at(-1)!;
    expect(call.init.signal?.aborted).toBe(false);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    expect(call.init.signal?.aborted).toBe(true);
    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 1000));
    await settle(50);
    expect(actBodies(api, "choose-option")).toHaveLength(0);
    expect(proposalPanel().queryByRole("group", { name: "Summary" })).toBeNull();
  });

  it("an extract with no facts sends no unit call, and offers the manual form", async () => {
    const api = await drop(routes({ extract: () => json(200, { facts: [], dropped: [], model: GLM, durationMs: 4000, issues: [] }) }));
    expect(
      await proposalPanel().findByText(
        "The model found no facts in the submission, so the review did not open. Remove the submission and drop it again, or answer the required questions by hand.",
      ),
    ).toBeTruthy();
    expect(actBodies(api, "map-submission")).toHaveLength(0);
    expect(proposalPanel().getByRole("button", { name: "Answer the required questions by hand" })).toBeTruthy();
  });

  it("gives a fixed reason when code refuses the option of Clef", async () => {
    await openReview(
      routes({ clef: (body) => (body.question === "Property owners liability limit" ? json(200, { option: "Not an option", score: 0.97, probabilities: [], model: CLEF, durationMs: 600 }) : undefined) }),
    );
    const d2 = row("D2 POL_Required");
    expect(d2.getByText("Clef gave an option that is not in the list, so Assist shows no proposal.")).toBeTruthy();
    expect(d2.queryByText(/^Clef \d+%$/)).toBeNull();
  });

  it("keeps the sample on a non-live environment, with no model call", async () => {
    const api = routes();
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Use the sample submission" }));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    expect(actBodies(api)).toHaveLength(0);
  });
});

describe("why a unit failed", () => {
  // The browser measures the duration of a call that gave no model reply. The fake clock moves 2.5 s in each failed call.
  let clock = 0;
  beforeEach(() => {
    clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });

  const failing = (reply: () => Response) => routes({ unit: (pageId) => (pageId === "Extra" ? ((clock += 2500), reply()) : undefined) });
  const extraUnit = () => within(methods().getByText("Unit 2: Extra details").closest("li")!);

  // A too-large unit, 403, and 401 fail again with the same body, so they offer no retry. 401 ends the session.
  const cases: [string, () => Response, string, boolean][] = [
    ["unavailable", () => json(502, { error: "unavailable", message: "Synthetic platform text" }), ": timed out or platform unavailable", true],
    ["rate-limited", () => json(429, { error: "rate-limited", message: "Synthetic platform text" }), ": rate limited", true],
    ["bad-reply", () => json(502, { error: "bad-reply", message: "Synthetic platform text" }), ": reply not readable", true],
    ["413", () => json(413, { error: "too_large_for_model", message: "Synthetic platform text" }), ": unit too large", false],
    ["403", () => json(403, { error: "forbidden_origin", message: "Synthetic platform text" }), ": not allowed", false],
    ["any other kind", () => json(500, { error: "bad-request", message: "Synthetic platform text" }), "", true],
  ];
  for (const [name, reply, reason, retry] of cases) {
    it(`${name}: shows its fixed text and the duration, and no platform text, and ${retry ? "offers" : "does not offer"} a retry`, async () => {
      await openReview(failing(reply));
      expect(extraUnit().getByText(`The model call failed after 2.500 s${reason}. Its pages are not covered.`)).toBeTruthy();
      expect(proposalPanel().queryByText(/Synthetic platform text/)).toBeNull();
      expect(coverage().getByText("Extra details: not covered")).toBeTruthy();
      expect(extraUnit().queryByRole("button", { name: "Try this unit again" }) !== null).toBe(retry);
    });
  }

  it("401: ends the session, as the convert route does", async () => {
    await drop(failing(() => json(401, { error: "unauthenticated", message: "Synthetic platform text" })));
    expect(await screen.findByText(SESSION_ENDED_MESSAGE, undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByText(/Synthetic platform text/)).toBeNull();
  });

  it("a reply that does not parse keeps the duration of the model reply, and shows no model text", async () => {
    await openReview(failing(() => unitReply(["Extra"], null, 7000)));
    expect(extraUnit().getByText("The model call failed after 7 s: reply not readable. Its pages are not covered.")).toBeTruthy();
  });
});

describe("Try this unit again", () => {
  let clock = 0;
  beforeEach(() => {
    clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });

  // The Extra unit gives each reply of replies in turn, and moves the fake clock 2.5 s for each call. The automatic
  // retry of the job (Task 9o) takes the second reply, so each list starts with two failures.
  function retryRoutes(replies: (() => Response | Promise<Response>)[]) {
    let calls = 0;
    return routes({
      unit: (pageId) => {
        if (pageId !== "Extra") return undefined;
        clock += 2500;
        const reply = replies[Math.min(calls, replies.length - 1)]!;
        calls += 1;
        return reply();
      },
    });
  }

  const unavailable = () => json(502, { error: "unavailable", message: "Synthetic platform text" });
  const extraUnit = () => within(methods().getByText("Unit 2: Extra details").closest("li")!);
  const extraBodies = (api: ReturnType<typeof routes>) =>
    actBodies(api, "map-submission").filter((body) => (body.context as { pages: { pageId: string }[] }).pages[0]?.pageId === "Extra");

  it("a retry that succeeds covers the pages, keeps the answers and the numbers, and sends one map-submission call", async () => {
    const held = deferred<Response>();
    const api = await openReview(retryRoutes([unavailable, unavailable, () => held.promise]));
    expect(coverage().getByText("Extra details: not covered")).toBeTruthy();
    fireEvent.click(row("D1 PolicyholderType").getByRole("button", { name: "Commercial SME customer" }));
    const before = decisionNames();
    const unitsBefore = actBodies(api, "map-submission").length;
    const clefBefore = actBodies(api, "choose-option").length;

    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    await waitFor(() => expect(actBodies(api, "map-submission")).toHaveLength(unitsBefore + 1));
    // The button is disabled while the call runs.
    expect((extraUnit().getByRole("button", { name: "Try this unit again" }) as HTMLButtonElement).disabled).toBe(true);
    // The same submission, the same fact list, and the same unit context.
    const [first, second, third] = extraBodies(api);
    expect(second).toEqual(first);
    expect(third).toEqual(first);

    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 6000));
    expect(await coverage().findByText("Extra details: covered")).toBeTruthy();
    expect(coverage().getByText("Proposer details: covered")).toBeTruthy();
    expect(proposalPanel().queryByText(/^1 page is not covered/)).toBeNull();
    expect(extraUnit().getByText("mapped unit 2 in 6 s")).toBeTruthy();
    expect(extraUnit().queryByRole("button", { name: "Try this unit again" })).toBeNull();
    // The new fact gives a decision with the next number. Each earlier decision keeps its number.
    const after = decisionNames();
    for (const name of before) expect(after).toContain(name);
    expect(after).toContain(`D${before.length + 1} TradeCode`);
    // The person's answer stays.
    expect(row("D1 PolicyholderType").getByText("Changed by you")).toBeTruthy();
    // Exactly one more map-submission call. The long list gets no Clef call.
    await settle(50);
    expect(actBodies(api, "map-submission")).toHaveLength(unitsBefore + 1);
    expect(actBodies(api, "choose-option")).toHaveLength(clefBefore);
  });

  // Review R4 of Task 9n: the facts of a failed unit are not shown as facts that no question takes, and a mark does not
  // survive a new mapping of the unit.
  it("the facts of a failed unit show apart, and a mark goes after a retry", async () => {
    await openReview(retryRoutes([unavailable, unavailable, () => unitReply(["Extra"], [], 6000)]));
    expect(proposalPanel().queryByRole("region", { name: "No question in this scheme takes these facts" })).toBeNull();
    const failed = within(proposalPanel().getByRole("region", { name: "Facts that a failed unit may take" }));
    const item = within(failed.getByRole("group", { name: "Fact Trade" }));
    expect(item.getByText("No question took this fact, but a unit failed. A question of its pages may take it.")).toBeTruthy();
    expect(failed.queryByRole("button", { name: "Mark all as not needed" })).toBeNull();
    fireEvent.click(item.getByRole("button", { name: "Mark as not needed" }));
    await settle();
    expect(within(proposalPanel().getByRole("group", { name: "Fact Trade" })).getByText("Trade synthetic widget polishing: not needed")).toBeTruthy();

    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    expect(await coverage().findByText("Extra details: covered")).toBeTruthy();
    const group = within(proposalPanel().getByRole("region", { name: "No question in this scheme takes these facts" }));
    const after = within(group.getByRole("group", { name: "Fact Trade" }));
    expect(after.queryByText(/: not needed$/)).toBeNull();
    expect(after.getByRole("button", { name: "Mark as not needed" })).toBeTruthy();
  });

  // Task 9ac: a new mapping applies the open or collapsed rule again.
  it("a new mapping applies the rule again: a group that the person opened starts collapsed", async () => {
    await openReview(retryRoutes([unavailable, unavailable, () => unitReply(["Extra"], [], 6000)]));
    const groupOf = (name: string) => proposalPanel().getByRole("region", { name }).querySelector("details")!;
    expect(groupOf("Facts that a failed unit may take").open).toBe(true);
    groupOf("Mapped facts").open = true;
    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    expect(await coverage().findByText("Extra details: covered")).toBeTruthy();
    await settle();
    expect(groupOf("Mapped facts").open).toBe(false);
    expect(groupOf("No question in this scheme takes these facts").open).toBe(true);
  });

  it("a retry that fails again shows the new kind and duration", async () => {
    await openReview(retryRoutes([unavailable, unavailable, () => json(429, { error: "rate-limited", message: "Synthetic platform text" })]));
    expect(extraUnit().getByText("The model call failed after 2.500 s: timed out or platform unavailable. Its pages are not covered.")).toBeTruthy();
    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    expect(await extraUnit().findByText("The model call failed after 2.500 s: rate limited. Its pages are not covered.")).toBeTruthy();
    expect(coverage().getByText("Extra details: not covered")).toBeTruthy();
    expect((extraUnit().getByRole("button", { name: "Try this unit again" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Remove during a retry aborts the call", async () => {
    const held = deferred<Response>();
    const api = await openReview(retryRoutes([unavailable, unavailable, () => held.promise]));
    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    await waitFor(() => expect(extraBodies(api)).toHaveLength(3));
    const call = api.calls.filter((item) => item.url === ACT_URL).at(-1)!;
    expect(call.init.signal?.aborted).toBe(false);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    expect(call.init.signal?.aborted).toBe(true);
    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 1000));
    await settle(50);
    expect(proposalPanel().queryByRole("group", { name: "Summary" })).toBeNull();
  });

  it("a double click on the button sends one call", async () => {
    const held = deferred<Response>();
    const api = await openReview(retryRoutes([unavailable, unavailable, () => held.promise]));
    const button = extraUnit().getByRole("button", { name: "Try this unit again" });
    fireEvent.click(button);
    fireEvent.click(button);
    await settle(50);
    expect(extraBodies(api)).toHaveLength(3);
    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 6000));
    expect(await coverage().findByText("Extra details: covered")).toBeTruthy();
    expect(extraBodies(api)).toHaveLength(3);
  });

  it("a new misfit after a retry gets exactly one Clef call", async () => {
    const glassFact = { id: "fact-16", topic: "submission", label: "Shop trade", value: "synthetic glass blowing", source: "submission", quote: SHOP_LINE };
    const glass: Disposition = { factId: "fact-16", state: "mapped", destination: { kind: "question", name: "Glass_Kind" }, value: "synthetic glass blowing" };
    let calls = 0;
    const api = await openReview(
      routes({
        choice: true,
        extract: () => json(200, { facts: [...FACTS, glassFact], dropped: [], model: GLM, durationMs: 12000, issues: [] }),
        unit: (pageId) => {
          if (pageId !== "Extra") return undefined;
          calls += 1;
          return calls <= 2 ? unavailable() : unitReply(["Extra"], [...EXTRA_DISPOSITIONS, glass], 6000);
        },
        clef: (body) => (body.question === "Kind of glass work" ? json(200, { option: "Blown", score: 0.9, probabilities: [], model: CLEF, durationMs: 700 }) : undefined),
      }),
    );
    const clefBefore = actBodies(api, "choose-option").length;
    expect(proposalPanel().queryByRole("group", { name: /^D\d+ Glass_Kind$/ })).toBeNull();
    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    const misfit = await proposalPanel().findByRole("group", { name: /^D\d+ Glass_Kind$/ }, { timeout: 3000 });
    expect(await within(misfit).findByText("Clef 90%", undefined, { timeout: 3000 })).toBeTruthy();
    await settle(50);
    expect(actBodies(api, "choose-option").filter((body) => body.question === "Kind of glass work")).toHaveLength(1);
    expect(actBodies(api, "choose-option")).toHaveLength(clefBefore + 1);
  });

  // Task 9o (Nic, 2026-11-29): the job calls a failed unit once more by itself.
  it("the job calls a failed unit once more, shows the wait in the progress, and the unit line says that the first call failed", async () => {
    const held = deferred<Response>();
    const api = retryRoutes([unavailable, () => held.promise]);
    await drop(api);
    expect(
      await proposalPanel().findByText("Mapping the facts: 1 of 2 units done. Unit 2 failed. Assist tries it once more.", undefined, { timeout: 3000 }),
    ).toBeTruthy();
    held.resolve(unitReply(["Extra"], EXTRA_DISPOSITIONS, 6000));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    expect(extraBodies(api)).toHaveLength(2);
    expect(coverage().getByText("Extra details: covered")).toBeTruthy();
    expect(extraUnit().getByText("mapped unit 2 in 6 s")).toBeTruthy();
    expect(extraUnit().getByText("The first call failed after 2.500 s: timed out or platform unavailable. Assist tried once more.")).toBeTruthy();
    expect(extraUnit().queryByRole("button", { name: "Try this unit again" })).toBeNull();
  });

  it("a unit that fails twice shows the platform code of the last call, and offers the button", async () => {
    const api = await openReview(retryRoutes([unavailable, () => json(502, { error: "failed", message: "Synthetic platform text", code: 5007 })]));
    expect(extraBodies(api)).toHaveLength(2);
    expect(extraUnit().getByText("The model call failed after 2.500 s: platform error 5007. Its pages are not covered.")).toBeTruthy();
    expect(extraUnit().getByText("The first call failed after 2.500 s: timed out or platform unavailable. Assist tried once more.")).toBeTruthy();
    expect(extraUnit().getByRole("button", { name: "Try this unit again" })).toBeTruthy();
    expect(proposalPanel().queryByText(/Synthetic platform text/)).toBeNull();
  });

  it("a retry that gives 401 ends the session", async () => {
    await openReview(retryRoutes([unavailable, unavailable, () => json(401, { error: "unauthenticated", message: "Synthetic platform text" })]));
    fireEvent.click(extraUnit().getByRole("button", { name: "Try this unit again" }));
    expect(await screen.findByText(SESSION_ENDED_MESSAGE, undefined, { timeout: 3000 })).toBeTruthy();
  });
});

// Review of T9f: a value that code derived waits for the person's accept. The check and the write send one body
// (useIngest.ts), so the check body shows what the proposal body holds.
describe("a derived value in the body", () => {
  const YEAR_FACT = { id: "fact-16", topic: "submission", label: "Year built", value: "1990", source: "submission", quote: YEAR_LINE };
  const YEAR_CLARIFY: Disposition = {
    factId: "fact-16",
    state: "needs clarification",
    question: "The year built needs a calculation.",
    destination: { kind: "question", name: "YearBuilt" },
    conversion: "years since",
  };

  function checkBodies(api: ReturnType<typeof routes>): Body[] {
    return api.calls.filter((call) => new URL(call.url, "https://assist.invalid").pathname === CHECK_PATH).map((call) => JSON.parse(String(call.init.body)) as Body);
  }

  it("the body of the check and the proposal leaves out a derived value until the person accepts it", async () => {
    const api = await openReview(
      routes({
        extract: () => json(200, { facts: [...FACTS, YEAR_FACT], dropped: [], model: GLM, durationMs: 12000, issues: [] }),
        unit: (pageId, body) =>
          pageId === "Proposer" ? unitReply((body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId), [...sampleDispositions(), YEAR_CLARIFY], 41000) : undefined,
      }),
    );
    await waitFor(() => expect(checkBodies(api).length).toBeGreaterThanOrEqual(1));
    for (const body of checkBodies(api)) expect(body.answers.find((answer) => answer.questionName === "YearBuilt")?.value ?? "").toBe("");
    const before = checkBodies(api).length;
    fireEvent.click(proposalPanel().getByRole("button", { name: "Accept the 1 value that code worked out" }));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Check now anyway" }));
    await waitFor(() => expect(checkBodies(api).length).toBeGreaterThan(before));
    expect(checkBodies(api).at(-1)!.answers).toContainEqual({ questionName: "YearBuilt", value: "1990" });
  });
});

// Slice 5 Task 18c (Nic's decisions of 2026-11-28): the pages of a PDF that code could not read go to the vision model
// when the PDF is dropped, at most 2 at a time. The mapping starts when each page is done or failed. The synthetic
// presentation has page 4 with no text layer and page 5 with an unknown box beside the option "Yes".
describe("the vision model for the pages not read", () => {
  const SCAN_LINES = ["Synthetic scanned page", "Year built: 1990"];
  const PAGE_FIVE_LINES = ["Extra questions", "Any other cover required? Yes [x]"];

  function visionReply(lines: string[]) {
    return json(200, { lines, model: "@cf/meta/llama-4-scout-17b-16e-instruct", durationMs: 41000, issues: [] });
  }

  async function dropPdf(api: ReturnType<typeof routes>) {
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    const input = await proposalPanel().findByLabelText("Submission file");
    fireEvent.change(input, { target: { files: [new File([presentationPdf()], "synthetic-broker.pdf", { type: "application/pdf" })] } });
    return api;
  }

  const PDF_FACTS = [
    { id: "fact-1", topic: "submission", label: "Contact ref", value: FIXTURE.contactRef, source: "submission", quote: FIXTURE.contactRef },
    { id: "fact-2", topic: "submission", label: "Year built", value: "1990", source: "submission", quote: "Year built: 1990" },
  ];
  const PDF_DISPOSITIONS: Disposition[] = [
    { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "PersonPosition" }, value: FIXTURE.contactRef },
    { factId: "fact-2", state: "mapped", destination: { kind: "question", name: "YearBuilt" }, value: "1990" },
  ];

  function pdfRoutes(readPage: (page: number) => Response | Promise<Response>) {
    return routes({
      readPage,
      extract: () => json(200, { facts: PDF_FACTS, dropped: [], model: GLM, durationMs: 12000, issues: [] }),
      unit: (pageId, body) => unitReply((body.context as { pages: { pageId: string }[] }).pages.map((item) => item.pageId), pageId === "Extra" ? [] : PDF_DISPOSITIONS, 9000),
    });
  }

  function notePages(): string[] {
    return within(proposalPanel().getByRole("list", { name: "Pages not read" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent ?? "");
  }

  it("reads both pages at once, shows the progress, and starts the mapping only when both are done, on the full text", async () => {
    const four = deferred<Response>();
    const five = deferred<Response>();
    const api = await dropPdf(pdfRoutes((page) => (page === 4 ? four.promise : five.promise)));
    await waitFor(() => expect(actBodies(api, "read-page")).toHaveLength(2));
    await waitFor(() => expect(notePages()[0]).toContain("The vision model reads an image of the page."));
    expect(notePages()[1]).toContain("The vision model reads an image of the page.");
    // Slice 11 Task 38: one line only while a page read is open.
    const hidden = () => proposalPanel().getByText(INGEST_COLUMN_TEXT.reading).closest("[hidden]");
    expect(hidden()).not.toBeNull();
    five.resolve(visionReply(PAGE_FIVE_LINES));
    // Code does not know the state of the box of page 5, so it checks the word only, and the page is not checked.
    await waitFor(() =>
      expect(notePages()[1]).toBe(
        "Page 5: read by the vision model from an image. Assist checked the option words that it found, but not every tick box, because the text layer does not give the state or the option of each box.",
      ),
    );
    await settle(30);
    expect(actBodies(api, "extract-facts")).toHaveLength(0);
    four.resolve(visionReply(SCAN_LINES));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    expect(notePages()[0]).toBe("Page 4: read by the vision model from an image. Assist could not check it, because the page has no text layer.");
    const [extract] = actBodies(api, "extract-facts");
    expect(String(extract!.submission)).toContain(`${visionHeader(4, false)}\n${SCAN_LINES.join("\n")}`);
    expect(String(extract!.submission)).toContain(`${visionHeader(5, false)}\n${PAGE_FIVE_LINES.join("\n")}`);
    // Each page went to the Worker once. The body holds the image and the option words only.
    for (const body of actBodies(api, "read-page")) expect(Object.keys(body).sort()).toEqual(["image", "options", "task"]);
    expect(actBodies(api, "read-page").map((body) => body.options)).toEqual([[], ["Yes"]]);
    expect(contextPanel().getByText(/Read by the vision model from an image: 4, 5\. Not checked against a text layer: 4, 5\./)).toBeTruthy();
  });

  // Slice 11 Task 38.
  it("says what the model does while it reads the pages", async () => {
    const pages = new Map([4, 5].map((page) => [page, openAct(actPhaseLine("waiting"))]));
    await dropPdf(pdfRoutes((page) => pages.get(page)!.response));
    const line = (phase: string) => waitFor(() => expect(proposalPanel().getByText(`${VISION_NOTE_TEXT.reading(2)} ${phase}`).closest(".working-line")).not.toBeNull());
    await line(PHASE_TEXT.waiting);
    pages.get(4)!.send(actPhaseLine("writing"));
    await line(PHASE_TEXT.working);
    pages.get(5)!.end(await visionReply(PAGE_FIVE_LINES).json());
    await line(PHASE_TEXT.writing);
    pages.get(4)!.end(await visionReply(SCAN_LINES).json());
    await waitFor(() => expect(proposalPanel().getByText(VISION_NOTE_TEXT.done(0, 2))).toBeTruthy());
  });

  it("marks a fact on a page that the vision model read, with not checked for a page with no text layer, and no fact on a page that code read", async () => {
    await dropPdf(pdfRoutes((page) => visionReply(page === 4 ? SCAN_LINES : PAGE_FIVE_LINES)));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    const year = row("Fact Year built");
    expect(year.getByText("Read from an image")).toBeTruthy();
    expect(year.getByText("Not checked")).toBeTruthy();
    const contact = row("Fact Contact ref");
    expect(contact.queryByText("Read from an image")).toBeNull();
    expect(contact.queryByText("Not checked")).toBeNull();
  });

  it("a reply that misses an option and a model error leave the pages not read, and the mapping runs on the rest", async () => {
    const api = await dropPdf(pdfRoutes((page) => (page === 5 ? visionReply(["Extra questions", "Any other cover required? [x]"]) : json(502, { error: "unavailable", message: "x" }))));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    expect(notePages()).toEqual([
      "Page 4: The page has no text layer. The vision model did not read it: the model call failed.",
      "Page 5: The page has a box glyph that Assist does not know: U+F071 in Wingdings-Regular. The vision model did not read it: the reply has no box mark for 1 option word of the text layer.",
    ]);
    const [extract] = actBodies(api, "extract-facts");
    expect(String(extract!.submission)).not.toContain("read by the vision model");
  });

  it("sends no page to the vision model when the person answers by hand", async () => {
    const api = routes();
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    fireEvent.click(await proposalPanel().findByLabelText("Answer the required questions by hand"));
    fireEvent.change(proposalPanel().getByLabelText("Submission file"), { target: { files: [new File([presentationPdf()], "synthetic-broker.pdf", { type: "application/pdf" })] } });
    await proposalPanel().findByRole("list", { name: "Pages not read" });
    await settle(50);
    expect(actBodies(api, "read-page")).toHaveLength(0);
  });

  it("goes on to the mapping without a page that hangs, says why the page is not read, and ignores its late reply", async () => {
    const held = deferred<Response>();
    const api = await dropPdf(pdfRoutes((page) => (page === 4 ? held.promise : visionReply(PAGE_FIVE_LINES))));
    await waitFor(() => expect(notePages()[1]).toContain("read by the vision model"));
    expect(actBodies(api, "extract-facts")).toHaveLength(0);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Go on without the open page" }));
    await waitFor(() => expect(actBodies(api, "extract-facts")).toHaveLength(1));
    const text = String(actBodies(api, "extract-facts")[0]!.submission);
    expect(text).toContain(PAGE_FIVE_LINES.join("\n"));
    held.resolve(visionReply(SCAN_LINES));
    await waitFor(() => expect(notePages()[0]).toBe("Page 4: The page has no text layer. The vision model did not read it: you went on without it."));
    expect(text).not.toContain(SCAN_LINES.join("\n"));
    expect(proposalPanel().queryByRole("button", { name: /^Go on without/ })).toBeNull();
    expect(actBodies(api, "extract-facts")).toHaveLength(1);
  });

  // Review O4: Remove during a vision call stops the job. No mapping starts after the late reply.
  it("Remove during a vision call: the late reply starts no mapping", async () => {
    const held = deferred<Response>();
    const api = await dropPdf(pdfRoutes(() => held.promise));
    await waitFor(() => expect(actBodies(api, "read-page")).toHaveLength(2));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
    await proposalPanel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
    held.resolve(visionReply(SCAN_LINES));
    await settle(50);
    expect(actBodies(api, "extract-facts")).toHaveLength(0);
    expect(proposalPanel().queryByRole("list", { name: "Pages not read" })).toBeNull();
  });

  // Review O4: a PDF with no page read, where the vision model reads no page, starts no mapping.
  it("a PDF with no page read and no page that the vision model read: no mapping, and the person can answer by hand", async () => {
    const api = routes({ readPage: () => json(502, { error: "unavailable", message: "x" }) });
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
    const input = await proposalPanel().findByLabelText("Submission file");
    fireEvent.change(input, { target: { files: [new File([smallFormPdf({ turned: true })], "synthetic-scan.pdf", { type: "application/pdf" })] } });
    await proposalPanel().findByText(INGEST_TEXT.noPageRead, {}, { timeout: 3000 });
    expect(actBodies(api, "read-page")).toHaveLength(1);
    expect(actBodies(api, "extract-facts")).toHaveLength(0);
    expect(proposalPanel().getByRole("button", { name: "Answer the required questions by hand" })).toBeTruthy();
  });

  // Review O2: an error in the vision job while it is current stops the load with a fixed text.
  it("an unexpected error in the vision job stops the load with a fixed text", async () => {
    vision.readThrows = true;
    try {
      const api = await dropPdf(pdfRoutes(() => visionReply(SCAN_LINES)));
      await proposalPanel().findByText(INGEST_TEXT.unexpected, {}, { timeout: 3000 });
      expect(actBodies(api, "extract-facts")).toHaveLength(0);
    } finally {
      vision.readThrows = false;
    }
  });
});

// Slice 14 Task 10: each act and convert call of one ingestion sends the same job in the header X-Assist-Job, with the
// kind and the sizes that the browser knows.
describe("the job of an ingestion", () => {
  const GUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const CHARS = [...SUBMISSION_TEXT].length;
  const BYTES = new TextEncoder().encode(SUBMISSION_TEXT).length;

  type JobCall = { task: string; id: string; input: string };

  // The job of each act and convert call, in the order of the calls. A call with no job header fails the test.
  function jobCalls(api: ReturnType<typeof routes>): JobCall[] {
    return api.calls
      .filter((call) => call.url === ACT_URL || call.url === CONVERT_URL)
      .map((call) => {
        const header = new Headers(call.init.headers).get("X-Assist-Job") ?? "(no header)";
        const match = new RegExp(`^job=(${GUID})(?:;(.*))?$`).exec(header);
        expect(match, header).not.toBeNull();
        return { task: call.url === CONVERT_URL ? "convert" : (JSON.parse(String(call.init.body)) as ActBody).task, id: match![1]!, input: match![2] ?? "" };
      });
  }
  const ids = (calls: JobCall[]) => [...new Set(calls.map((call) => call.id))];
  const inputs = (calls: JobCall[]) => [...new Set(calls.map((call) => call.input))];
  const openReviewOf = () => proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
  const choose = async (...files: File[]) => fireEvent.change(await proposalPanel().findByLabelText("Submission file"), { target: { files } });
  const remove = () => fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));

  // Opens the scheme and the drop, with the first text submission removed. Gives the count of the calls so far.
  async function openDrop(api: ReturnType<typeof routes>): Promise<number> {
    await openReview(api);
    remove();
    await proposalPanel().findByLabelText("Submission file");
    return jobCalls(api).length;
  }

  it("extract, each unit, the automatic retry, and Clef send one job id with the kind and the sizes", async () => {
    let failed = false;
    const api = routes({
      unit: (pageId) => {
        if (pageId !== "Extra" || failed) return undefined;
        failed = true;
        return json(502, { error: "unavailable", message: "x" });
      },
    });
    await openReview(api);
    const calls = jobCalls(api);
    expect(calls.map((call) => call.task).sort()).toEqual(["choose-option", "choose-option", "choose-option", "extract-facts", "map-submission", "map-submission", "map-submission"]);
    expect(ids(calls)).toHaveLength(1);
    expect(inputs(calls)).toEqual([`kind=markdown;bytes=${BYTES};chars=${CHARS};files=1`]);
  });

  it("a retry by the person keeps the job id", async () => {
    let failures = 0;
    const api = await openReview(
      routes({
        unit: (pageId) => {
          if (pageId !== "Extra" || failures === 2) return undefined;
          failures += 1;
          return json(502, { error: "unavailable", message: "x" });
        },
      }),
    );
    const before = jobCalls(api).length;
    fireEvent.click(proposalPanel().getByRole("button", { name: "Try this unit again" }));
    await waitFor(() => expect(jobCalls(api)).toHaveLength(before + 1));
    expect(ids(jobCalls(api))).toHaveLength(1);
    expect(inputs(jobCalls(api))).toHaveLength(1);
  });

  it("a Clef call after the review opens keeps the job id", async () => {
    const shopFact = { id: "fact-16", topic: "submission", label: "Shop trade", value: "synthetic glass blowing", source: "submission", quote: SHOP_LINE };
    const shop: Disposition = { factId: "fact-16", state: "mapped", destination: { kind: "question", name: "Shop_Trade" }, value: "synthetic glass blowing" };
    const api = await openReview(
      routes({
        late: true,
        extract: () => json(200, { facts: [...FACTS, shopFact], dropped: [], model: GLM, durationMs: 12000, issues: [] }),
        unit: (pageId) => (pageId === "Extra" ? unitReply(["Extra"], [...EXTRA_DISPOSITIONS, shop], 30500) : undefined),
      }),
    );
    const before = jobCalls(api).length;
    fireEvent.click(within(proposalPanel().getByRole("group", { name: /^D\d+ Shop_Gate$/ })).getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(jobCalls(api)).toHaveLength(before + 1));
    expect(ids(jobCalls(api))).toHaveLength(1);
  });

  it("a new submission gets a new job id, also for the same file", async () => {
    const api = routes();
    const first = await openDrop(api);
    await choose(new File([SUBMISSION_TEXT], FILE_NAME));
    await openReviewOf();
    const calls = jobCalls(api);
    expect(ids(calls.slice(0, first))).toHaveLength(1);
    expect(ids(calls.slice(first))).toHaveLength(1);
    expect(ids(calls)).toHaveLength(2);
  });

  it("a DOCX: the conversion and the mapping send one job id, and the characters after the conversion", async () => {
    const api = routes();
    const first = await openDrop(api);
    const file = new File([syntheticDocx()], "synthetic-broker.docx");
    await choose(file);
    await openReviewOf();
    const calls = jobCalls(api).slice(first);
    expect(calls[0]).toMatchObject({ task: "convert", input: `kind=docx;bytes=${file.size};files=1` });
    expect(ids(calls)).toHaveLength(1);
    expect(inputs(calls.slice(1))).toEqual([`kind=docx;bytes=${file.size};chars=${CHARS};files=1`]);
    expect(JSON.stringify(calls)).not.toContain("synthetic-broker");
  });

  it("a drop after a refused conversion gets a new job id", async () => {
    let refused = false;
    const api = routes({
      convert: () => {
        if (refused) return json(200, { text: SUBMISSION_TEXT });
        refused = true;
        return json(422, { error: "not_convertible" });
      },
    });
    const first = await openDrop(api);
    await choose(new File([syntheticDocx()], "one.docx"));
    await proposalPanel().findByRole("alert");
    expect(jobCalls(api).slice(first)).toHaveLength(1);
    await choose(new File([syntheticDocx()], "two.docx"));
    await openReviewOf();
    const [lost, ...rest] = jobCalls(api).slice(first);
    expect(ids(rest)).toHaveLength(1);
    expect(rest[0]!.task).toBe("convert");
    expect(rest[0]!.id).not.toBe(lost!.id);
  });

  it("a bundle: each conversion and the mapping send one job id, with the total bytes and the count of the files", async () => {
    const api = routes();
    const first = await openDrop(api);
    const files = [new File([syntheticDocx()], "one.docx"), new File([syntheticDocx(), "2"], "two.docx"), new File(["Synthetic notes"], "notes.txt")];
    const bytes = files.reduce((sum, file) => sum + file.size, 0);
    await choose(...files);
    await openReviewOf();
    const calls = jobCalls(api).slice(first);
    expect(calls.filter((call) => call.task === "convert").map((call) => call.input)).toEqual(Array(2).fill(`kind=bundle;bytes=${bytes};files=3`));
    expect(ids(calls)).toHaveLength(1);
    const mapped = calls.filter((call) => call.task !== "convert");
    expect(inputs(mapped)).toHaveLength(1);
    expect(mapped[0]!.input).toMatch(new RegExp(`^kind=bundle;bytes=${bytes};chars=[1-9]\\d*;files=3$`));
  });

  it("a PDF: each vision call and the mapping send one job id, with the count of the pages", async () => {
    const api = routes({ readPage: () => json(200, { lines: ["Synthetic scanned page"], model: GLM, durationMs: 100, issues: [] }) });
    const first = await openDrop(api);
    const file = new File([presentationPdf()], "synthetic-broker.pdf", { type: "application/pdf" });
    await choose(file);
    await waitFor(() => expect(actBodies(api, "extract-facts")).toHaveLength(2), { timeout: 3000 });
    await settle(50);
    const calls = jobCalls(api).slice(first);
    expect(calls.filter((call) => call.task === "read-page")).toHaveLength(2);
    expect(ids(calls)).toHaveLength(1);
    // The text of the vision pages goes to the model, but the input of the job stays that of the original.
    expect(actBodies(api, "extract-facts")[1]!.submission).toContain("Synthetic scanned page");
    expect(inputs(calls)).toHaveLength(1);
    for (const call of calls) expect(call.input).toMatch(new RegExp(`^kind=pdf;bytes=${file.size};pages=7;chars=[1-9]\\d*;files=1$`));
  });

  it("pasted text gets a job of its own, with no count of files", async () => {
    const api = routes();
    const first = await openDrop(api);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Paste text" }));
    fireEvent.change(proposalPanel().getByRole("textbox"), { target: { value: SUBMISSION_TEXT } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Use this text" }));
    await openReviewOf();
    const calls = jobCalls(api).slice(first);
    expect(ids(calls)).toHaveLength(1);
    expect(ids(jobCalls(api))).toHaveLength(2);
    expect(inputs(calls)).toEqual([`kind=pasted;bytes=${BYTES};chars=${CHARS}`]);
  });

  // Slice 14 Task 11: the SchemeServe calls send the job id in x-ss-correlationid. Task 10 had no test that the manual
  // form keeps the job, because it sends no act call.
  it("the manual form after a failed extract step keeps the job id on its SchemeServe calls", async () => {
    const api = await drop(routes({ extract: () => json(502, { error: "timeout", message: "x" }) }));
    const button = await proposalPanel().findByRole("button", { name: "Answer the required questions by hand" });
    const [job] = ids(jobCalls(api));
    const before = api.calls.length;
    fireEvent.click(button);
    await proposalPanel().findByRole("group", { name: /^D\d+ YearBuilt$/ }, { timeout: 3000 });
    await waitFor(() => expect(api.calls.slice(before).map((call) => new URL(call.url).pathname)).toContain(CHECK_PATH));
    const correlation = (calls: typeof api.calls) => [...new Set(calls.map((call) => new Headers(call.init.headers).get("x-ss-correlationid")))];
    const byHand = api.calls.slice(before);
    expect(byHand.map((call) => new URL(call.url).pathname)).toEqual(expect.arrayContaining([INITIALISE_PATH, `/questionsets/${QUESTION_SET_ID}`]));
    expect(correlation(byHand)).toEqual([job]);
    // The load before the failed step had the same id.
    expect(correlation(api.calls.filter((call) => call.url.includes(":initialise")))).toEqual([job]);
  });
});

// Slice 14 Task 12: one ingestion sends one summary. The fake Worker names a usage event in each good act and convert
// reply, as the real one does.
describe("the summary of an ingestion", () => {
  const USAGE_URL = "/apps/assist/api/usage";
  type Summary = { jobId: string; outcome: string; browserEvents: number } & Record<string, unknown>;

  // counted gives the count of the replies that named an event.
  function measuredRoutes(options: ActOptions = {}, usage: () => Response | Promise<Response> = () => new Response(null, { status: 204 })) {
    const inner = routes(options);
    let events = 0;
    const fake = fakeFetch(async (url, init) => {
      if (url === USAGE_URL) return usage();
      const response = await inner.fetch(url, init);
      if ((url === ACT_URL || url === CONVERT_URL) && response.ok) {
        events += 1;
        response.headers.set("X-Assist-Usage-Event", crypto.randomUUID());
      }
      return response;
    });
    return { ...fake, counted: () => events };
  }
  type Api = ReturnType<typeof measuredRoutes>;
  const summaryCalls = (api: Api) => api.calls.filter((call) => call.url === USAGE_URL);
  const summaries = (api: Api) => summaryCalls(api).map((call) => JSON.parse(String(call.init.body)) as Summary);
  const jobIds = (api: Api) => [...new Set(api.calls.filter((call) => call.url === ACT_URL || call.url === CONVERT_URL).map((call) => /^job=([^;]+)/.exec(new Headers(call.init.headers).get("X-Assist-Job") ?? "")?.[1]))];
  const remove = () => fireEvent.click(proposalPanel().getByRole("button", { name: "Remove the submission" }));
  const choose = async (...files: File[]) => fireEvent.change(await proposalPanel().findByLabelText("Submission file"), { target: { files } });
  const docx = (name: string) => new File([syntheticDocx()], name);
  const EXTRACT_FAILS = { extract: () => json(502, { error: "unavailable", message: "x" }) };

  // The drop with its first submission removed, and the count of the events and summaries so far.
  async function emptyDrop(api: Api) {
    await openReview(api);
    remove();
    await proposalPanel().findByLabelText("Submission file");
    return { summaries: summaries(api).length, events: api.counted() };
  }

  it("a removal sends one summary, not-confirmed, with the job, the input, and the count of the events", async () => {
    const api = await openReview(measuredRoutes());
    await settle();
    expect(summaries(api)).toEqual([]);
    remove();
    window.dispatchEvent(new Event("pagehide"));
    expect(api.counted()).toBe(6);
    expect(summaries(api)).toEqual([
      {
        jobId: jobIds(api)[0],
        workflow: "ingestion",
        outcome: "not-confirmed",
        browserMs: expect.any(Number),
        browserEvents: 6,
        browserInputKind: "markdown",
        browserInputBytes: new TextEncoder().encode(SUBMISSION_TEXT).length,
        browserInputChars: [...SUBMISSION_TEXT].length,
        browserInputFiles: 1,
      },
    ]);
    // No name of a file and no text of the submission.
    expect(String(summaryCalls(api)[0]!.init.body)).not.toContain("synthetic");
  });

  it("a failed model step does not end the job, and a removal after it gives failed", async () => {
    const api = await drop(measuredRoutes(EXTRACT_FAILS));
    await proposalPanel().findByRole("button", { name: "Answer the required questions by hand" });
    expect(summaries(api)).toEqual([]);
    remove();
    expect(summaries(api)).toMatchObject([{ outcome: "failed", browserEvents: 0 }]);
  });

  it("the manual form after a failed model step keeps the job open, and a removal then gives not-confirmed", async () => {
    const api = await drop(measuredRoutes(EXTRACT_FAILS));
    fireEvent.click(await proposalPanel().findByRole("button", { name: "Answer the required questions by hand" }));
    await proposalPanel().findByRole("status", { name: "Validation check" });
    await settle();
    expect(summaries(api)).toEqual([]);
    remove();
    expect(summaries(api)).toMatchObject([{ jobId: jobIds(api)[0], outcome: "not-confirmed" }]);
  });

  it("pagehide with a job open sends it as abandoned with keepalive, and a later removal sends no second one", async () => {
    const api = await openReview(measuredRoutes());
    window.dispatchEvent(new Event("pagehide"));
    remove();
    expect(summaries(api)).toMatchObject([{ outcome: "abandoned", browserEvents: 6, browserInputChars: [...SUBMISSION_TEXT].length }]);
    expect(summaryCalls(api)[0]!.init.keepalive).toBe(true);
  });

  it("pagehide during a conversion sends the job of the drop", async () => {
    const api = measuredRoutes({ convert: () => new Promise<Response>(() => {}) });
    const before = await emptyDrop(api);
    await choose(docx("one.docx"));
    await waitFor(() => expect(jobIds(api)).toHaveLength(2));
    window.dispatchEvent(new Event("pagehide"));
    expect(summaries(api).slice(before.summaries)).toMatchObject([{ jobId: jobIds(api)[1], outcome: "abandoned", browserInputKind: "docx", browserEvents: 0 }]);
  });

  it("a converted file: the summary counts the conversion too", async () => {
    const api = measuredRoutes();
    const before = await emptyDrop(api);
    await choose(docx("one.docx"));
    await proposalPanel().findByRole("group", { name: "Summary" }, { timeout: 3000 });
    remove();
    expect(summaries(api).slice(before.summaries)).toMatchObject([{ browserInputKind: "docx", browserEvents: api.counted() - before.events, outcome: "not-confirmed" }]);
  });

  it("a drop refused after its conversion made a call sends one summary, failed", async () => {
    const api = measuredRoutes({ convert: () => json(200, { text: " " }) });
    const before = await emptyDrop(api);
    await choose(docx("one.docx"));
    await proposalPanel().findByRole("alert");
    expect(summaries(api).slice(before.summaries)).toMatchObject([{ jobId: jobIds(api)[1], outcome: "failed", browserEvents: 1 }]);
  });

  it("a start of the sample during a conversion ends the job of the drop, not-confirmed, when the reply comes", async () => {
    const reply = deferred<Response>();
    const api = measuredRoutes({ convert: () => reply.promise });
    const before = await emptyDrop(api);
    await choose(docx("one.docx"));
    await waitFor(() => expect(jobIds(api)).toHaveLength(2));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Use the sample submission" }));
    await settle();
    expect(summaries(api)).toHaveLength(before.summaries);
    reply.resolve(json(200, { text: SUBMISSION_TEXT }));
    await waitFor(() => expect(summaries(api)).toHaveLength(before.summaries + 1));
    expect(summaries(api).at(-1)).toMatchObject({ jobId: jobIds(api)[1], outcome: "not-confirmed", browserInputKind: "docx", browserEvents: 1 });
    // The sample has a job of its own.
    remove();
    expect(summaries(api)).toHaveLength(before.summaries + 2);
    expect(summaries(api).at(-1)!.jobId).not.toBe(jobIds(api)[1]);
  });

  it("a drop refused with no call sends none, also on pagehide", async () => {
    const api = measuredRoutes();
    const before = await emptyDrop(api);
    await choose(new File(["Synthetic"], "one.exe"));
    await proposalPanel().findByRole("alert");
    await choose(new File([" "], "one.txt"), new File([" "], "two.txt"));
    await settle();
    await proposalPanel().findByRole("alert");
    window.dispatchEvent(new Event("pagehide"));
    expect(summaries(api)).toHaveLength(before.summaries);
  });

  it("a send that fails shows nothing and is not tried again", async () => {
    const api = await openReview(measuredRoutes({}, () => Promise.reject(new Error("synthetic"))));
    remove();
    await proposalPanel().findByLabelText("Submission file");
    await settle();
    expect(proposalPanel().queryByRole("alert")).toBeNull();
    expect(summaries(api)).toHaveLength(1);
  });

  it("sends none when the cookie is now of another user", async () => {
    const page = { ...PAGE };
    const api = measuredRoutes();
    await openReview(api, page);
    page.cookie = `ss_access=${fakeAccessToken({ UserId: "43", exp: Math.floor(Date.now() / 1000) + 600 })}`;
    remove();
    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(summaries(api)).toEqual([]);
  });

  it("sends none when a 401 ends the session", async () => {
    const api = await drop(measuredRoutes({ unit: () => json(401, { error: "unauthenticated" }) }));
    await screen.findByText(SESSION_ENDED_MESSAGE, undefined, { timeout: 3000 });
    window.dispatchEvent(new Event("pagehide"));
    expect(summaries(api)).toEqual([]);
  });
});
