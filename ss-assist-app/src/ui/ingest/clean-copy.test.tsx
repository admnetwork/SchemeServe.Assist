// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { deferred, fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import { MAP_BUTTON } from "../../domain/chat/tools/ingest";
import { App } from "../App";
import { pressGuard } from "../privacy/FindPersonal";
import { CLEAN_TEXT } from "./clean-rule";

// The mapping of a clean copy with "Hide personal data" (slice 13 Task 44). Each value is made up. No call goes to a model.
vi.setConfig({ testTimeout: 30_000 });

const vision = vi.hoisted(() => ({ reads: 0, pdf: null as unknown }));
vi.mock("./page-vision-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./page-vision-run")>();
  return { ...actual, readUnreadPages: async ({ submission }: { submission: unknown }) => ((vision.reads += 1), { submission, reads: [] }) };
});
vi.mock("./convert-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./convert-file")>();
  return { ...actual, convertFile: async (...args: Parameters<typeof actual.convertFile>) => (vision.pdf === null ? actual.convertFile(...args) : vision.pdf) };
});
vi.mock("./mapping-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./mapping-run")>();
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

function server(act: Act = () => undefined) {
  let n = 0;
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, SET);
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
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
}
async function drop(name = "secret-file.md") {
  fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([TEXT], name, { type: "text/markdown" })] } });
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
