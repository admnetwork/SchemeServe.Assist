// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { smallSet } from "../../../test/outcome-scheme";
import { q } from "../../../test/property-owners-set";
import type { Disposition } from "../../domain/ingest/facts";
import { SYNTHETIC_MARK } from "../../domain/synthetic/document";
import type { AnswerComparison, ComparedAnswer } from "../../domain/synthetic/compare-answers";
import { App } from "../App";
import { IngestScore } from "./IngestScore";
import type { IngestScore as Score } from "./useIngestScore";

// A made-up document goes through the real ingestion flow, and Assist compares the result (slice 13 Task 39). The fake act
// route writes the document and maps it. All names, values, and ids are made up.

const SCHEME = { schemeId: 40001, name: "Synthetic homes", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const NAMES: Record<string, string> = { "Cover start": "Start_Date", "Any claims?": "ClaimsYN", "Buildings sum": "BuildingSum", "Listed building?": "ListedYN", "Broker notes": "Notes" };
const TEXTS = new Map(Object.entries(NAMES).map(([text, name]) => [name, text]));
// The document leaves out the answer of the password, so a value for it is in no answer of the document.
const set = () => {
  const own = smallSet();
  const [first, ...rest] = own.questionPages;
  const questions = first!.questions.map((question) => ({ ...question, text: TEXTS.get(question.formName ?? "") ?? question.formName }));
  return { ...own, questionPages: [{ ...first!, questions: [...questions, q("PortalPassword", "Text", { text: "Portal password" })] }, ...rest], schemeId: 40001, questionSetId: 9 };
};
type Item = { id: string; label: string; values: string[]; row: { table: string; number: number } | null };
type Body = { task: string; items: Item[]; submission: string; facts: { id: string; label: string; value: string }[]; context: { pages: { pageId: string }[] } };

const nameOf = (label: string) => NAMES[label] ?? label;

function act(body: Body, leave: (label: string) => boolean, gate?: string): Response {
  if (body.task === "write-submission") {
    const key = ({ row }: Item) => (row === null ? "" : `${row.table} ${row.number}`);
    const blocks = [...new Set(body.items.map(key))].map((title) => ({
      kind: "list",
      title: title || null,
      statements: body.items.filter((item) => key(item) === title && !leave(nameOf(item.label))).map(({ id, label, values }) => ({ text: `${label}: ${values.join(" ")}`, ids: [id] })),
    }));
    return json(200, { blocks, model: "glm", durationMs: 5, issues: [] });
  }
  if (body.task === "extract-facts") {
    const top = body.submission.split("\n### ")[0]!;
    // The fact of a wrong gate has no yes or no as its value. Else Assist asks the person and does not send the gate.
    const facts = [...top.matchAll(/^- ([^:\n]+): (.+)$/gm)].map(([line, label, value], index) => ({ id: `fact-${index + 1}`, topic: "submission", label, value: gate && nameOf(label!) === "ClaimsYN" ? label : value, source: "submission", quote: line!.slice(2) }));
    return json(200, { facts, dropped: [], model: "glm", durationMs: 5, issues: [] });
  }
  if (body.task === "map-submission") {
    // The start date is right, the sum is wrong, the listed answer is missing, and its value goes to the password.
    const dispositions = body.facts.map(({ id, label, value }): Disposition => {
      const name = nameOf(label);
      if (name === "ClaimsYN" && gate) return { factId: id, state: "mapped", destination: { kind: "question", name }, value: gate, conversion: "Made up" };
      if (name === "ListedYN") return { factId: id, state: "mapped", destination: { kind: "question", name: "PortalPassword" }, value };
      return { factId: id, state: "mapped", destination: { kind: "question", name }, value: name === "BuildingSum" ? "7" : value, conversion: "Made up" };
    });
    return json(200, { dispositions, dropped: [], pageIds: body.context.pages.map(({ pageId }) => pageId), model: "glm", durationMs: 5, issues: [] });
  }
  return json(502, { error: "bad-reply", message: "x" });
}

type Options = { gate?: string; quoteType?: string; environment?: "dev" | "live"; leave?: (label: string) => boolean; act?: (body: Body) => Response | undefined };
function server({ gate, environment = "dev", leave = () => false, act: own }: Options) {
  return fakeFetch((url, init) => {
    const { pathname, search } = new URL(url, "http://localhost");
    if (pathname === "/apps/assist/api/act") {
      const body = JSON.parse(String(init.body)) as Body;
      return own?.(body) ?? act(body, leave, gate);
    }
    if (pathname === "/apps/assist/api/session") return json(200, { environment, accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname.startsWith("/questionsets/")) return json(200, set());
    if (pathname === "/quote/schemes/40001:initialise") return json(200, { requestId: REQUEST_ID, schemeId: 40001, questionSetId: 9, answers: [], quoteType: "First Premium", quoteStage: "Quote" });
    if (pathname.endsWith(":validate-all")) return json(200, { requestId: REQUEST_ID, schemeId: 40001, questionSetId: 9, status: "Valid", pages: {}, questions: {} });
    if (pathname.startsWith("/rules")) return json(200, []);
    if (pathname === "/schemes/" && search !== "") return json(200, { skip: 0, size: 20, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [SCHEME] });
    if (pathname.startsWith("/schemes/")) return json(200, SCHEME);
    return json(200, { totalItemCount: 0, items: [] });
  });
}
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const TEST_BUTTON = "Test the ingestion with this document";
const bodiesOf = (api: ReturnType<typeof server>, task: string) => api.calls.filter(({ url }) => url.endsWith("/api/act")).map(({ init }) => JSON.parse(String(init.body)) as Body).filter((body) => body.task === task);

async function writeDocument(options: Options = {}) {
  const api = server(options);
  render(<App page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: options.environment === "live" ? "acme.schemeserve.com" : "acme.dev.schemeserve.com" }} fetch={api.fetch} />);
  fireEvent.click(await screen.findByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic homes, id 40001" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Make answer sets" })).toHaveProperty("disabled", false));
  press("Make answer sets");
  await panel().findByLabelText("Outcome");
  if (options.quoteType) fireEvent.change(panel().getByLabelText("Quote type"), { target: { value: options.quoteType } });
  press("Make");
  fireEvent.click(await panel().findByRole("button", { name: "Write the presentation of answer set 1" }, { timeout: 8_000 }));
  await panel().findByRole("button", { name: "Download Markdown" });
  return api;
}
const section = () => within(panel().getByRole("region", { name: "Test of the ingestion" }));
const list = (name: string) => within(panel().getByRole("list", { name }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the test of the ingestion with a made-up document", () => {
  it("sends the document through the ingestion with one press, and shows right, wrong, missing, and extra answers", { timeout: 20_000 }, async () => {
    const api = await writeDocument();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    press(TEST_BUTTON);
    // One status stays in the page from the start, so that a screen reader says the result.
    const status = section().getByRole("status");
    expect(status.textContent).toMatch(/when the mapping is done/);
    expect(await panel().findByRole("heading", { name: "Test of the ingestion" })).toBeTruthy();
    expect(panel().getByText(SYNTHETIC_MARK)).toBeTruthy();
    await panel().findByRole("list", { name: "Extra answers" }, { timeout: 5_000 });
    expect(section().getByRole("status")).toBe(status);
    expect(status.textContent).toMatch(/ right, 1 wrong, /);
    expect(list("Extra answers").getByText("Portal password")).toBeTruthy();
    expect(list("Extra answers").getByText("Listed building?: No")).toBeTruthy();
    expect(list("Wrong answers").getByText("Buildings sum")).toBeTruthy();
    expect(list("Missing answers").getByText("Listed building?")).toBeTruthy();
    fireEvent.click(panel().getByText(/^Right answers/));
    expect(list("Right answers").getByText("Cover start")).toBeTruthy();

    // One extract call has the document and nothing of the known answers.
    const [extract, ...more] = bodiesOf(api, "extract-facts");
    expect(more).toEqual([]);
    expect(Object.keys(extract!).sort()).toEqual(["submission", "task"]);
    expect(extract!.submission).toContain(SYNTHETIC_MARK);
    // No case comes from the test, and nothing of it goes to browser storage.
    expect(api.calls.every(({ url, init }) => (init.method ?? "GET") === "GET" || url.startsWith("/apps/assist/") || /:validate-all$/.test(url))).toBe(true);
    expect(JSON.stringify(setItem.mock.calls)).not.toMatch(/Buildings sum|BuildingSum|synthetic-submission/);
  });

  it("puts an answer that the document does not prove apart from the faults", { timeout: 20_000 }, async () => {
    await writeDocument({ leave: (name) => name === "ListedYN" });
    press(TEST_BUTTON);
    await panel().findByRole("list", { name: "Answers that do not count" }, { timeout: 5_000 });
    expect(list("Answers that do not count").getByText("Listed building?")).toBeTruthy();
    expect(panel().queryByRole("list", { name: "Missing answers" })?.textContent ?? "").not.toContain("Listed building?");
  });

  it("counts the right answers that are not in the request, because their gate is wrong", { timeout: 20_000 }, async () => {
    await writeDocument({ gate: "No" });
    press(TEST_BUTTON);
    await panel().findByRole("list", { name: "Wrong answers" }, { timeout: 5_000 });
    // The claim count is right, but the wrong answer to "Any claims?" hides its question.
    expect(section().getByRole("status").textContent).toMatch(/1 right answer is not in the request\./);
  });

  it("removes the comparison with the submission, and lets the person test again", { timeout: 20_000 }, async () => {
    await writeDocument();
    press(TEST_BUTTON);
    await panel().findByRole("list", { name: "Wrong answers" }, { timeout: 5_000 });
    // An open submission stays, so the button is off while one is open.
    press("Make answer sets");
    const off = await panel().findByRole("button", { name: TEST_BUTTON });
    expect(off).toHaveProperty("disabled", true);
    expect(document.getElementById(off.getAttribute("aria-describedby")!)?.textContent).toMatch(/^A submission or a form is open/);
    press("Add a submission");
    fireEvent.click(await panel().findByRole("button", { name: "Remove the submission" }));
    expect(panel().queryByRole("heading", { name: "Test of the ingestion" })).toBeNull();
    press("Make answer sets");
    expect(await panel().findByRole("button", { name: TEST_BUTTON })).toHaveProperty("disabled", false);
  });

  it("gives no comparison when the model step fails", { timeout: 20_000 }, async () => {
    await writeDocument({ act: (body) => (body.task === "extract-facts" ? json(500, { error: "failed", message: "x" }) : undefined) });
    press(TEST_BUTTON);
    expect(await panel().findByText(/^There is no comparison/, {}, { timeout: 5_000 })).toBeTruthy();
    expect(panel().queryByRole("list", { name: "Missing answers" })).toBeNull();
  });

  it("has no test for a renewal, because a renewal needs a real case", { timeout: 20_000 }, async () => {
    await writeDocument({ quoteType: "Renewal" });
    expect(panel().queryByRole("button", { name: TEST_BUTTON })).toBeNull();
    expect(panel().getByText(/for new business only/)).toBeTruthy();
  });

  it("has no test on live, because each check there saves a copy", { timeout: 20_000 }, async () => {
    const api = await writeDocument({ environment: "live" });
    expect(panel().queryByRole("button", { name: TEST_BUTTON })).toBeNull();
    expect(panel().getByText(/not on live/)).toBeTruthy();
    expect(bodiesOf(api, "extract-facts")).toEqual([]);
  });
});

describe("the result line of the test", () => {
  const base = { label: "Roof", known: ["Slate"], given: [{ value: "Slate", quote: "Roof: Slate", isSent: true }], stated: "Roof: Slate" };
  const right: ComparedAnswer = { ...base, state: "right", isAsked: false };
  const apart: AnswerComparison["apart"][number] = { ...base, reason: "proof", proof: "wrong" };
  const extra = { label: "Trade", given: base.given, isInDocument: false };
  const lineOf = (comparison: AnswerComparison | "none") => {
    const score = { document: { setNumber: 1 }, comparison, isOtherSet: false } as unknown as Score;
    render(<IngestScore score={score} />);
    const line = screen.getByRole("status");
    return { text: line.textContent, isGood: !line.className.includes("--failed") };
  };

  it("gives the count of the answers that do not count", () => {
    expect(lineOf({ answers: [right], apart: [apart, apart, apart, apart], extras: [] })).toEqual({ text: "1 of 1 answer right, 0 wrong, 0 missing. 0 extra answers. 4 answers do not count.", isGood: true });
  });

  it("says one answer in the singular, and says nothing when each answer counts", () => {
    expect(lineOf({ answers: [right], apart: [apart], extras: [] }).text).toMatch(/ 1 answer does not count\.$/);
    cleanup();
    expect(lineOf({ answers: [right], apart: [], extras: [] }).text).not.toContain("not count");
  });

  it("does not have the good style when no answer counted", () => {
    expect(lineOf({ answers: [], apart: [apart], extras: [] })).toEqual({ text: "0 of 0 answers right, 0 wrong, 0 missing. 0 extra answers. 1 answer does not count.", isGood: false });
    cleanup();
    expect(lineOf("none").isGood).toBe(false);
  });

  it("does not have the good style with an extra, a wrong, or a missing answer", () => {
    for (const comparison of [
      { answers: [right], apart: [], extras: [extra] },
      { answers: [right, { ...right, state: "wrong" as const }], apart: [], extras: [] },
      { answers: [right, { ...right, state: "missing" as const, given: [] }], apart: [], extras: [] },
    ]) {
      expect(lineOf(comparison).isGood).toBe(false);
      cleanup();
    }
  });
});
