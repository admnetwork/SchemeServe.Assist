// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../test/dialog";
import { leaveWork } from "../../../test/leave-work";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { deferred, fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import { viewFile } from "../../../test/file-viewer";
import { ATTACH_EDITED_TEXT } from "../../jobs/submission/quote-words";
import { SUBMISSION_SOURCE_TEXT } from "./SubmissionSource";
import { MAP_BUTTON } from "../../domain/chat/tools/ingest";
import { App } from "../App";
import { pressGuard } from "../privacy/FindPersonal";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";

// The mapping of a clean copy with "Hide personal data" (slice 13 Task 44). Each value is made up. No call goes to a model.
vi.setConfig({ testTimeout: 30_000 });

const vision = vi.hoisted(() => ({ reads: 0, pdf: null as unknown }));
vi.mock("../../jobs/submission/page-vision-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/page-vision-run")>();
  return { ...actual, readUnreadPages: async ({ submission }: { submission: unknown }) => ((vision.reads += 1), { submission, reads: [] }) };
});
vi.mock("../../jobs/submission/convert-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/convert-file")>();
  return { ...actual, convertFile: async (...args: Parameters<typeof actual.convertFile>) => (vision.pdf === null ? actual.convertFile(...args) : vision.pdf) };
});
vi.mock("../../jobs/submission/mapping-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/mapping-run")>();
  return { ...actual, runMapping: (input: Parameters<typeof actual.runMapping>[0]) => actual.runMapping({ ...input, retryWaits: { firstDelayMs: 0, stepMs: 0 } }) };
});

const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const TEXT = "Roof: thatch\nProposer: Quillet Exampleton\nPostcode: SW1A 1AA\nBroker: Quibble Broking";
const REAL = /Quillet|Exampleton|SW1A|Quibble|secret-file/i;
const ITEMS = [
  { kind: "Person", quote: "Quillet Exampleton" },
  { kind: "Company", quote: "Quibble Broking" },
];
const SCHEME = { schemeId: 40055, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const list = (...values: string[]) => ({ controlType: "DropDown", options: values.map((value) => ({ key: value, value })) });
const SET = {
  ...setWithPages([
    { ...question("RoofType"), text: "What is the roof made of?", ...list("Thatched", "Slate") },
    { ...question("ProposerName"), text: "Who is the proposer?" },
    { ...question("Area"), text: "What is the postcode area?" },
    { ...question("BrokerFirm"), text: "Which broker?", ...list("Alpha", "Beta") },
  ]),
  schemeId: 40055,
  questionSetId: 9,
};

type Body = { task: string; text?: string; submission?: string; facts?: { id: string; value: string }[] };
type Act = (body: Body, n: number) => Response | Promise<Response> | undefined;
const NAMES = ["RoofType", "ProposerName", "Area", "BrokerFirm"];

// The fake model reads the text that it gets, so it gives a made-up value for a clean copy, as the real model does.
function modelReply(body: Body): Response {
  const base = { model: "synthetic", durationMs: 5, issues: [] };
  if (body.task === "find-personal") return json(200, { ...base, items: ITEMS.filter(({ quote }) => body.text!.includes(quote)) });
  if (body.task === "extract-facts") {
    const facts = body.submission!.split("\n").map((quote, index) => ({ id: `fact-${index + 1}`, topic: "risk", label: quote.split(": ")[0], value: quote.split(": ")[1], source: "submission", quote }));
    return json(200, { ...base, facts, dropped: [] });
  }
  if (body.task === "map-submission") {
    const dispositions = body.facts!.map(({ id, value }, index) => {
      const isArea = NAMES[index] === "Area";
      return { factId: id, state: "mapped", destination: { kind: "question", name: NAMES[index] }, value: isArea ? value.split(" ")[0] : value, ...(isArea ? { conversion: "The first part of the postcode" } : {}) };
    });
    return json(200, { ...base, dispositions, dropped: [], pageIds: ["Page1"] });
  }
  return json(200, { ...base, option: "Thatched", score: 0.9 });
}

function server(act: Act = () => undefined, set: unknown = SET) {
  let n = 0;
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, set);
    if (path === "/quote/schemes/40055:initialise")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: NAMES.map((questionName) => ({ questionName, value: "" })), quoteType: "First Premium", quoteStage: "Quote" });
    if (path.endsWith(":validate-all"))
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: "Valid", pages: {}, questions: Object.fromEntries(NAMES.map((name) => [name, { isVisible: true, isValid: true }])) });
    if (path === "/apps/assist/api/act") {
      const body = JSON.parse(String(init.body)) as Body;
      n += 1;
      return act(body, n) ?? modelReply(body);
    }
    return json(404, { error: "not_found" });
  });
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const click = (name: string | RegExp) => fireEvent.click(panel().getByRole("button", { name }));
const callsTo = (api: FakeFetch, part: string) => api.calls.filter(({ url }) => url.includes(part));
const bodies = (api: FakeFetch) => callsTo(api, "/api/act").map(({ init }) => JSON.parse(String(init.body)) as Body);
const mappingBodies = (api: FakeFetch) => bodies(api).filter(({ task }) => task !== "find-personal");
const settle = (ms = 400) => act(async () => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const choose = (data: string) => localStorage.setItem("ss-assist.chat-data", storedChoice(data));
const changeTo = (name: "Use real data" | "Hide personal data") => {
  fireEvent.click(screen.getByRole("button", { name: /^Personal data:/ }));
  fireEvent.click(screen.getByRole("button", { name }));
};

async function open(api: FakeFetch) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
}
async function drop(name = "secret-file.md", text = TEXT) {
  fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([text], name, { type: "text/markdown" })] } });
}
async function makeCopy() {
  click("Send the original text and find");
  await panel().findByRole("heading", { name: "Clean copy" }, { timeout: 10_000 });
}
const useButton = () => panel().getByRole("button", { name: CLEAN_TEXT.use }) as HTMLButtonElement;
async function signAndMap() {
  fireEvent.click(panel().getByRole("checkbox", { name: /^I read the whole copy/ }));
  await waitFor(() => expect(useButton().disabled).toBe(false));
  fireEvent.click(useButton());
}
const reviewed = () => panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
async function toReview(api: FakeFetch) {
  await open(api);
  await drop();
  await panel().findByText(CLEAN_TEXT.lead);
  await makeCopy();
  await signAndMap();
  await reviewed();
  await settle();
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  choose("hide");
  pressGuard.ms = 0;
  vision.reads = 0;
  vision.pdf = null;
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
});

// "Use edits" on the submission in the Context card (slice 19 Task 26).
async function useEdits(value: string) {
  fireEvent.click(within(screen.getByRole("region", { name: "Submission text" })).getByRole("button", { name: "View secret-file.md" }));
  const viewer = within(await screen.findByRole("dialog"));
  fireEvent.click(viewer.getByRole("tab", { name: "Source" }));
  fireEvent.change(viewer.getByRole("textbox", { name: "Source text" }), { target: { value } });
  fireEvent.click(viewer.getByRole("button", { name: "Use edits" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("the edited text of the submission", () => {
  it("does not go to the case. The proposal says that the original goes, and the original shows apart", async () => {
    choose("real");
    await open(server());
    await drop();
    await reviewed();
    expect(panel().queryByText(ATTACH_EDITED_TEXT)).toBeNull();
    await useEdits(TEXT.replace("thatch", "slate"));
    await reviewed();
    expect(await panel().findByText(ATTACH_EDITED_TEXT, undefined, { timeout: 8_000 })).toBeTruthy();
    expect((await viewFile("View secret-file.md")).text).toBe(TEXT);
    expect((await viewFile(SUBMISSION_SOURCE_TEXT.viewText)).text).toContain("slate");
  });

  it("asks before Remove drops used edits", async () => {
    choose("real");
    await open(server());
    await drop();
    await reviewed();
    await useEdits(TEXT.replace("thatch", "slate"));
    await reviewed();
    click(/^Remove the submission/);
    expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toBe("You have a submission with your edits. Remove it?");
    leaveWork();
    expect(await panel().findByLabelText("Submission file")).toBeTruthy();
  });

  it("goes to the search for personal data and to the mapping, in place of the first text", async () => {
    const api = server();
    await open(api);
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await useEdits(TEXT.replace("thatch", "slate"));
    await makeCopy();
    await signAndMap();
    await reviewed();
    const sent = bodies(api).flatMap(({ text, submission }) => text ?? submission ?? []);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.filter((text) => !text.includes("Roof: slate"))).toEqual([]);
  });
});

describe("a submission with Hide personal data", () => {
  it("sends nothing and reads nothing before the person starts, and maps nothing before the sign-off", async () => {
    const api = server();
    await open(api);
    expect(await panel().findByText(CLEAN_TEXT.dropNote)).toBeTruthy();
    await drop();
    expect(await panel().findByText(CLEAN_TEXT.lead)).toBeTruthy();
    expect(panel().getByText(/The original text goes to the model, with each name and each number in it/)).toBeTruthy();
    await settle();
    expect(bodies(api)).toEqual([]);
    expect(callsTo(api, ":initialise")).toEqual([]);
    await makeCopy();
    expect(useButton().disabled).toBe(true);
    fireEvent.click(useButton());
    await settle();
    expect(mappingBodies(api)).toEqual([]);
  });

  // The search of the only part fails, so no list has the real name.
  const failedSearch = (n: number) => server((body) => (body.task === "find-personal" && (n -= 1) >= 0 ? json(403, { error: "forbidden" }) : undefined));
  const tick = () => fireEvent.click(panel().getByRole("checkbox", { name: /^I read the whole copy/ }));

  it("maps no copy while a part has no answer, also after the tick, and maps it after the second search", async () => {
    const api = failedSearch(1);
    await open(api);
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    tick();
    fireEvent.click(useButton());
    await settle();
    expect(mappingBodies(api)).toEqual([]);
    expect(useButton().disabled).toBe(true);
    expect(panel().getByText(/^Assist did not check part 1 \(lines 1 to 4\), so you cannot use this copy yet/)).toBeTruthy();
    click("Send the parts that were not checked again");
    await waitFor(() => expect(panel().queryByText(/you cannot use this copy yet/)).toBeNull());
    // The tick from before the answer does not count.
    expect((await panel().findByRole("checkbox", { name: /^I read the whole copy/ }, { timeout: 10_000 }) as HTMLInputElement).checked).toBe(false);
    await signAndMap();
    await reviewed();
    expect(mappingBodies(api).length).toBeGreaterThan(0);
    expect(mappingBodies(api).filter((body) => REAL.test(JSON.stringify(body)))).toEqual([]);
  });

  it("lets the person change to real data while a part has no answer", async () => {
    const api = failedSearch(Number.POSITIVE_INFINITY);
    await open(api);
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    changeTo("Use real data");
    fireEvent.click(screen.getByRole("button", { name: CLEAN_TEXT.agree }));
    expect(await panel().findByText(CLEAN_TEXT.stopped)).toBeTruthy();
    fireEvent.click(await panel().findByRole("button", { name: MAP_BUTTON }));
    await reviewed();
  });

  it("sends the clean copy only in each request of the mapping, and shows the real values with their quotes", async () => {
    const api = server();
    await toReview(api);
    const sent = mappingBodies(api);
    expect(new Set(sent.map(({ task }) => task))).toEqual(new Set(["extract-facts", "map-submission", "choose-option"]));
    expect(sent.filter((body) => REAL.test(JSON.stringify(body)))).toEqual([]);
    // The broker is a made-up name in the copy, so no option comes from it.
    expect(sent.filter(({ task }) => task === "choose-option")).toHaveLength(1);
    const copyText = sent[0]!.submission!;
    const madeUp = copyText.split("\n").slice(1).map((line) => line.split(": ")[1]!);
    const text = panel().getByRole("group", { name: "Summary" }).closest("article")!.textContent!;
    expect(text).toContain("Quillet Exampleton");
    expect(text).toContain("Proposer: Quillet Exampleton");
    expect(madeUp.filter((value) => text.includes(value))).toEqual([]);
    expect(panel().getByText(CLEAN_TEXT.open(1, 1))).toBeTruthy();
  });

  it("puts the real value in the check, and gives an open decision for a value that it cannot put back", async () => {
    const api = server();
    await toReview(api);
    const checks = callsTo(api, ":validate-all").map(({ init }) => JSON.parse(String(init.body)) as { answers: { questionName: string; value: string }[] });
    expect(checks.length).toBeGreaterThan(0);
    const answers = new Map(checks.at(-1)!.answers.map(({ questionName, value }) => [questionName, value]));
    expect(answers.get("ProposerName")).toBe("Quillet Exampleton");
    expect(answers.get("Area")).toBe("");
    const area = within(panel().getByRole("group", { name: /^D\d+ Area/ }));
    expect(area.getByText(/Assist could not put the real value of this answer back/)).toBeTruthy();
    expect(area.getByText(/Postcode: SW1A 1AA/)).toBeTruthy();
    expect((area.getByRole("textbox") as HTMLInputElement).value).toBe("");
    fireEvent.change(area.getByRole("textbox"), { target: { value: "SW1A" } });
    expect(await panel().findByText(CLEAN_TEXT.open(1, 0))).toBeTruthy();
  });

  it("keeps the texts, the list, and the values out of the storage, the usage events, and the session log", async () => {
    const api = server();
    await toReview(api);
    const madeUp = mappingBodies(api)[0]!.submission!.split("\n").slice(1).map((line) => line.split(": ")[1]!);
    const kept = [JSON.stringify([{ ...localStorage }, { ...sessionStorage }]), ...callsTo(api, "/usage").map(({ init }) => String(init.body))].join("\n");
    expect(kept).not.toMatch(REAL);
    expect(madeUp.filter((value) => kept.includes(value))).toEqual([]);
  });

  it("sends the clean copy again for a failed step and for a failed unit", async () => {
    let extracts = 0;
    let units = 0;
    const api = server(({ task }) => {
      if (task === "extract-facts" && (extracts += 1) === 1) return json(502, { error: "unavailable" });
      if (task === "map-submission" && (units += 1) <= 2) return json(502, { error: "unavailable" });
      return undefined;
    });
    await open(api);
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    await signAndMap();
    fireEvent.click(await panel().findByRole("button", { name: CLEAN_TEXT.mapAgain }, { timeout: 10_000 }));
    await reviewed();
    expect(units).toBe(2);
    click("Try this unit again");
    await waitFor(() => expect(units).toBe(3));
    expect(await panel().findByText(CLEAN_TEXT.open(1, 1))).toBeTruthy();
    expect(mappingBodies(api).filter((body) => REAL.test(JSON.stringify(body)))).toEqual([]);
    expect(extracts).toBe(2);
  });

  it("blocks an answer with a made-up value until the person corrects it or says that it is right", async () => {
    const api = server();
    await toReview(api);
    const madeUp = mappingBodies(api)[0]!.submission!.split("\n")[2]!.split(": ")[1]!;
    const area = within(panel().getByRole("group", { name: /^D\d+ Area/ }));
    fireEvent.change(area.getByRole("textbox"), { target: { value: madeUp.toLowerCase().replace(" ", "") } });
    expect(await panel().findByText(CLEAN_TEXT.madeUp)).toBeTruthy();
    click(`${CLEAN_TEXT.isRight}: Area`);
    expect(panel().queryByText(CLEAN_TEXT.madeUp)).toBeNull();
  });
});

describe("an answer and a request after the review opened", () => {
  it("sends the text of the copy, not of the original, to the model for a question that comes into play after the restore", async () => {
    // The question shows for the real name only. The run has the made-up name, so the call comes after the restore.
    // The value of the fact has no made-up text, but its quote has.
    const line = "Wall: straw, seen by Quillet Exampleton";
    const rule = { testQuestionName: "ProposerName", warningText: null, testValue: "Quillet Exampleton", testParameter: null, testParameterColumnIndex: 0, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger" };
    const template = SET.questionPages[0]!;
    // A page trigger of the fixture makes each question "possibly in play", so this set has none.
    const set = {
      ...SET,
      pageTriggers: [],
      questionPages: [{ ...template, questions: [...template.questions, { ...question("WallType"), text: "What are the walls made of?", ...list("Brick", "Stone") }], questionTriggers: [{ targetQuestion: "WallType", action: "Show", rules: [rule] }] }, ...SET.questionPages.slice(1)],
    };
    const api = server((body) => {
      if (body.task === "extract-facts") {
        const quotes = body.submission!.split("\n");
        return json(200, { model: "synthetic", durationMs: 5, issues: [], dropped: [], facts: quotes.map((quote, index) => ({ id: `fact-${index + 1}`, topic: "risk", label: quote.split(": ")[0], value: quote.split(": ")[1]!.split(", seen")[0], source: "submission", quote })) });
      }
      if (body.task !== "map-submission") return undefined;
      const names = [...NAMES, "WallType"];
      const dispositions = body.facts!.map(({ id, value }, index) => ({ factId: id, state: "mapped", destination: { kind: "question", name: names[index] }, value: names[index] === "Area" ? value.split(" ")[0] : value }));
      return json(200, { model: "synthetic", durationMs: 5, issues: [], dispositions, dropped: [], pageIds: ["Page1"] });
    }, set);
    await open(api);
    await drop("secret-file.md", `${TEXT}\n${line}`);
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    await signAndMap();
    await reviewed();
    const walls = () => mappingBodies(api).filter((body) => body.task === "choose-option" && JSON.stringify(body).includes("walls"));
    await waitFor(() => expect(walls()).toHaveLength(1), { timeout: 8_000 });
    expect(JSON.stringify(walls()[0])).toMatch(/straw, seen by /);
    expect(JSON.stringify(walls()[0])).not.toMatch(REAL);
  });

  it("asks again for another made-up value of the same question, and for the same value of a new submission", async () => {
    // Each copy gets the same made-up values.
    vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => (array as unknown as Uint32Array).fill(7) as never);
    const api = server();
    await toReview(api);
    const lines = () => mappingBodies(api).filter(({ task }) => task === "extract-facts").at(-1)!.submission!.split("\n");
    const [, name, postcode] = lines().map((line) => line.split(": ")[1]!);
    const type = (value: string) => fireEvent.change(within(panel().getByRole("group", { name: /^D\d+ Area/ })).getByRole("textbox"), { target: { value } });
    type(postcode!);
    expect(await panel().findByText(CLEAN_TEXT.madeUp)).toBeTruthy();
    click(`${CLEAN_TEXT.isRight}: Area`);
    expect(panel().queryByText(CLEAN_TEXT.madeUp)).toBeNull();
    type(name!);
    expect(await panel().findByText(CLEAN_TEXT.madeUp)).toBeTruthy();
    click("Remove the submission");
    leaveWork();
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    await signAndMap();
    await reviewed();
    await settle();
    expect(lines()[2]).toBe(`Postcode: ${postcode}`);
    type(postcode!);
    expect(await panel().findByText(CLEAN_TEXT.madeUp)).toBeTruthy();
  });

  it("sends the number of each file of a bundle, and not its name", async () => {
    const api = server(({ task }) => (task === "extract-facts" ? json(502, { error: "unavailable" }) : undefined));
    await open(api);
    const files = [new File([TEXT], "secret-file-a.md", { type: "text/markdown" }), new File(["Doors: oak"], "secret-file-b.md", { type: "text/markdown" })];
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files } });
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    await signAndMap();
    await waitFor(() => expect(mappingBodies(api).length).toBeGreaterThan(0));
    const [body] = mappingBodies(api);
    expect(body!.submission).toMatch(/file-1\.md[\s\S]*file-2\.md/);
    expect(body!.submission).not.toMatch(REAL);
  });
});

describe("the proposal of a mapping of a clean copy", () => {
  it("says that the attached file is the original, and blocks the sign-off while an answer holds a made-up value", async () => {
    const api = server();
    await toReview(api);
    const madeUp = mappingBodies(api)[0]!.submission!.split("\n")[1]!.split(": ")[1]!;
    const row = (name: string) => within(panel().getByRole("group", { name: new RegExp(`^D\\d+ ${name}`) }));
    fireEvent.click(row("RoofType").getByRole("button", { name: "Thatched" }));
    fireEvent.click(row("BrokerFirm").getByRole("button", { name: "Alpha" }));
    fireEvent.change(row("Area").getByRole("textbox"), { target: { value: "SW1A" } });
    const blocked = /A made-up value of the clean copy can be in the answer to: Area/;
    expect(await panel().findByText(CLEAN_TEXT.attach, undefined, { timeout: 8_000 })).toBeTruthy();
    expect(panel().queryAllByText(blocked)).toEqual([]);
    fireEvent.change(row("Area").getByRole("textbox"), { target: { value: `near ${madeUp}` } });
    expect((await panel().findAllByText(blocked, undefined, { timeout: 8_000 })).length).toBeGreaterThan(0);
  });
});

describe("a page that code cannot read as text", () => {
  const pdf = (text: string, unread: number[]): unknown => {
    return { ok: true, text, pages: 2, unread: unread.map((number) => ({ page: number, detail: "The page has no text layer." })) };
  };
  const dropPdf = async () =>
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["%PDF-1.7 made up"], "secret-file.pdf", { type: "application/pdf" })] } });

  it("goes to no model, and the page says why and how to go on", async () => {
    vision.pdf = pdf(TEXT, [2]);
    const api = server();
    await open(api);
    await dropPdf();
    expect(await panel().findByText(CLEAN_TEXT.pages("page 2"))).toBeTruthy();
    await makeCopy();
    await signAndMap();
    await reviewed();
    expect(vision.reads).toBe(0);
    expect(panel().getByText(CLEAN_TEXT.pages("page 2"))).toBeTruthy();
    expect(mappingBodies(api).filter((body) => REAL.test(JSON.stringify(body)))).toEqual([]);
  });

  it("goes to the vision model with Use real data, as before", async () => {
    choose("real");
    vision.pdf = pdf(TEXT, [2]);
    await open(server());
    await dropPdf();
    await reviewed();
    expect(vision.reads).toBe(1);
  });
});

describe("a change of the data choice", () => {
  it("asks before it removes a clean copy, and then stops the mapping", async () => {
    const wait = deferred<Response>();
    const api = server(({ task }) => (task === "extract-facts" ? wait.promise : undefined));
    await open(api);
    await drop();
    await panel().findByText(CLEAN_TEXT.lead);
    await makeCopy();
    changeTo("Use real data");
    expect(screen.getByText(CLEAN_TEXT.asks)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: CLEAN_TEXT.keep }));
    expect(panel().getByRole("heading", { name: "Clean copy" })).toBeTruthy();
    expect(localStorage.getItem("ss-assist.chat-data")).toBe(storedChoice("hide"));
    await signAndMap();
    await waitFor(() => expect(mappingBodies(api)).toHaveLength(1));
    changeTo("Use real data");
    fireEvent.click(screen.getByRole("button", { name: CLEAN_TEXT.agree }));
    expect(await panel().findByText(CLEAN_TEXT.stopped)).toBeTruthy();
    wait.resolve(modelReply(mappingBodies(api)[0]!));
    await settle();
    expect(mappingBodies(api)).toHaveLength(1);
    expect(panel().getByRole("button", { name: MAP_BUTTON })).toBeTruthy();
  });

  it("asks before it removes a review, and keeps the review when the person says no", async () => {
    await toReview(server());
    changeTo("Use real data");
    fireEvent.click(screen.getByRole("button", { name: CLEAN_TEXT.keep }));
    expect(panel().getByRole("group", { name: "Summary" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Personal data: hidden/ }));
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.click(screen.getByRole("button", { name: CLEAN_TEXT.agree }));
    expect(await panel().findByText(CLEAN_TEXT.stopped)).toBeTruthy();
    expect(panel().queryByRole("group", { name: "Summary" })).toBeNull();
  });

  it("stops a mapping of the original text", async () => {
    choose("real");
    const wait = deferred<Response>();
    const api = server(({ task }) => (task === "extract-facts" ? wait.promise : undefined));
    await open(api);
    await drop();
    await waitFor(() => expect(bodies(api)).toHaveLength(1));
    changeTo("Hide personal data");
    expect(await panel().findByText(CLEAN_TEXT.stopped)).toBeTruthy();
    wait.resolve(modelReply(bodies(api)[0]!));
    await settle();
    expect(bodies(api)).toHaveLength(1);
    expect(panel().getByRole("button", { name: CLEAN_TEXT.makeCopy })).toBeTruthy();
  });

  it("keeps a review of the original text, says why it sends nothing more, and has no second try", async () => {
    choose("real");
    const api = server(({ task }) => (task === "map-submission" ? json(502, { error: "unavailable" }) : undefined));
    await open(api);
    await drop();
    await reviewed();
    expect(panel().getByRole("button", { name: "Try this unit again" })).toBeTruthy();
    const before = bodies(api).length;
    changeTo("Hide personal data");
    expect(await panel().findByText(CLEAN_TEXT.blocked)).toBeTruthy();
    expect(panel().queryByRole("button", { name: "Try this unit again" })).toBeNull();
    await settle();
    expect(bodies(api)).toHaveLength(before);
  });

  it("sends no more of the original text when another tab chose Hide personal data", async () => {
    choose("real");
    const wait = deferred<Response>();
    const api = server(({ task }) => (task === "extract-facts" ? wait.promise : undefined));
    await open(api);
    await drop();
    await waitFor(() => expect(bodies(api)).toHaveLength(1));
    // The page did not get the event of the other tab yet.
    choose("hide");
    wait.resolve(modelReply(bodies(api)[0]!));
    await settle();
    expect(bodies(api)).toHaveLength(1);
  });
});

describe("a submission with Use real data", () => {
  it("goes to the model as it is, with no clean copy and no question", async () => {
    choose("real");
    const api = server();
    await open(api);
    await drop();
    await reviewed();
    expect(bodies(api)[0]).toEqual({ task: "extract-facts", submission: TEXT });
    expect(bodies(api).filter(({ task }) => task === "find-personal")).toEqual([]);
    expect(panel().queryByText(CLEAN_TEXT.allBack)).toBeNull();
    changeTo("Hide personal data");
    expect(screen.queryByText(CLEAN_TEXT.asks)).toBeNull();
  });
});
