// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { deferred, fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import { UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { App } from "../App";
import { DECISION_TEXT } from "./DecisionRow";

// A value that matches no option of a long list (slice 13 Task 49), in the whole app. Each value is made up, and no call goes to a
// model. MARK is in each row of the lookup, so a test finds each row that goes out.
vi.setConfig({ testTimeout: 30_000 });
// A small window puts the list in parts.
const model = vi.hoisted(() => ({ windowTokens: undefined as number | undefined }));
vi.mock("./list-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./list-run")>();
  return { ...actual, runLists: (input: Parameters<typeof actual.runLists>[0]) => actual.runLists({ ...input, retryWaits: { firstDelayMs: 0, stepMs: 0 }, windowTokens: model.windowTokens }) };
});

const MARK = "ZQMARK";
const ROWS = Array.from({ length: 300 }, (_, n) => `${MARK} trade ${n}`);
const WANTED = ROWS[7]!;
const REASON = "Both words mean the same made-up trade.";
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const SCHEME = { schemeId: 40055, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SET = { ...setWithPages([{ ...question("Trade", "FileLookup"), text: "What is the trade?", fileLookup: "71" }]), schemeId: 40055, questionSetId: 9 };
const LOOKUP = { dataLookupId: 71, displayName: "Made-up trades", rowCount: ROWS.length, columns: [{ position: 1, name: "Trade", dataType: "NVarChar" }], rows: ROWS.map((cell, n) => ({ rowNumber: n + 1, items: [cell] })) };

type Body = { task: string; submission?: string; facts?: { id: string; value: string }[]; values?: { id: string; value: string }[]; options?: string[] };
const base = { model: "synthetic", durationMs: 5, issues: [] };
const match = (option: string | null) => (body: Body) => json(200, { ...base, matches: body.values!.map(({ id }) => ({ id, option, reason: REASON })) });

function server(matches: (body: Body) => Response | Promise<Response> = match(WANTED), onMap = () => {}) {
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/71") return json(200, LOOKUP);
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, SET);
    if (path === "/quote/schemes/40055:initialise")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: [{ questionName: "Trade", value: "" }], quoteType: "First Premium", quoteStage: "Quote" });
    if (path.endsWith(":validate-all"))
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: "Valid", pages: {}, questions: { Trade: { isVisible: true, isValid: true } } });
    if (path === "/apps/assist/api/act") {
      const body = JSON.parse(String(init.body)) as Body;
      if (body.task === "extract-facts") return json(200, { ...base, facts: [{ id: "fact-1", topic: "risk", label: "Trade", value: "tea shop", source: "submission", quote: "Trade: tea shop" }], dropped: [] });
      if (body.task === "map-submission") {
        onMap();
        return json(200, { ...base, dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Trade" }, value: "tea shop" }], dropped: [], pageIds: ["Page1"] });
      }
      return matches(body);
    }
    return json(404, { error: "not_found" });
  });
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const bodies = (api: FakeFetch) => api.calls.filter(({ url }) => url.includes("/api/act")).map(({ init }) => JSON.parse(String(init.body)) as Body);
const listBodies = (api: FakeFetch) => bodies(api).filter(({ task }) => task === "match-options");
const settle = (ms = 300) => act(async () => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const choose = (data: string) => localStorage.setItem("ss-assist.chat-data", storedChoice(data));
const sentAnswers = (api: FakeFetch) => api.calls.filter(({ url }) => url.includes(":validate-all")).map(({ init }) => String(init.body));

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
async function toReview(api: FakeFetch) {
  await open(api);
  fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["Trade: tea shop"], "made-up.md", { type: "text/markdown" })] } });
  await panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  model.windowTokens = undefined;
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
});

describe("a value that matches no option of a long list", () => {
  it("with Use real data, gets one call with the full list, and shows a suggestion that is no answer before the accept", async () => {
    choose("real");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const api = server();
    await toReview(api);
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
    await settle();
    expect(listBodies(api)).toEqual([{ task: "match-options", values: [{ id: "value-1", question: "What is the trade?", value: "tea shop" }], options: ROWS }]);
    // No other model call holds a row.
    expect(bodies(api).filter((body) => body.task !== "match-options" && JSON.stringify(body).includes(MARK))).toEqual([]);
    expect(panel().getByText(DECISION_TEXT.listChose)).toBeTruthy();
    expect(panel().getByText("The value tea shop fits no option.")).toBeTruthy();
    expect(panel().queryByRole("button", { name: /that code worked out$/ })).toBeNull();
    expect(sentAnswers(api).filter((body) => body.includes(WANTED))).toEqual([]);
    fireEvent.click(panel().getByRole("button", { name: DECISION_TEXT.acceptList(WANTED) }));
    await waitFor(() => expect(panel().queryByText(DECISION_TEXT.listChose)).toBeNull());
    await settle();
    expect(listBodies(api)).toHaveLength(1);
    // A row goes to no storage and to no log.
    expect(JSON.stringify([setItem.mock.calls, logs.map((log) => log.mock.calls)])).not.toContain(MARK);
  });

  it("shows that the model works, and does not wait with the review", async () => {
    choose("real");
    const held = deferred<Response>();
    const api = server(() => held.promise);
    await toReview(api);
    expect(await panel().findByText(DECISION_TEXT.listAsking)).toBeTruthy();
    expect(panel().getByText(/^The model reads the full list for 1 value/)).toBeTruthy();
    await act(async () => held.resolve(match(null)({ task: "match-options", values: [{ id: "value-1", value: "tea shop" }] })));
    expect(await panel().findByText(DECISION_TEXT.listNone(REASON))).toBeTruthy();
    expect(panel().queryByText(/^The model reads the full list/)).toBeNull();
  });

  it("says that the list went in parts, and that a part has no answer", async () => {
    choose("real");
    model.windowTokens = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS + 1000;
    const api = server((body) => (body.options!.includes(WANTED) ? match(WANTED)(body) : body.options!.includes(ROWS.at(-1)!) ? json(403, {}) : match(null)(body)));
    await toReview(api);
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
    const parts = listBodies(api).length;
    expect(parts).toBeGreaterThan(1);
    expect(listBodies(api).flatMap(({ options }) => options)).toEqual(ROWS);
    expect(panel().getByText(DECISION_TEXT.listParts(parts))).toBeTruthy();
    expect(panel().getByText(DECISION_TEXT.listMissed(1))).toBeTruthy();
  });

  it("makes the call after a change from Hide personal data to Use real data, and lists the call with its count", async () => {
    choose("hide");
    const api = server();
    await open(api);
    fireEvent.click(screen.getByRole("button", { name: /^Personal data:/ }));
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["Trade: tea shop"], "made-up.md", { type: "text/markdown" })] } });
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON), undefined, { timeout: 10_000 })).toBeTruthy();
    expect(panel().getByText("List of 300 options: 1 value")).toBeTruthy();
  });

  it("refuses an option that is not in the list, also when a row asks for it", async () => {
    choose("real");
    await toReview(server(match("Another trade")));
    expect(await panel().findByText(DECISION_TEXT.listRefused)).toBeTruthy();
    expect(panel().queryByText(/Another trade/)).toBeNull();
  });

  it("says so when the call failed, and the person can still choose", async () => {
    choose("real");
    await toReview(server(() => json(502, { error: "unavailable" })));
    expect(await panel().findByText(DECISION_TEXT.listFailed)).toBeTruthy();
    expect(panel().getByRole("combobox", { name: /trade/i })).toBeTruthy();
  });

  it("sends no row when the choice changed in another tab during the mapping", async () => {
    choose("real");
    const get = Storage.prototype.getItem;
    let isHidden = false;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      return isHidden && key === "ss-assist.chat-data" ? storedChoice("hide") : get.call(this, key);
    });
    const api = server(match(WANTED), () => (isHidden = true));
    await toReview(api);
    await settle();
    expect(bodies(api).map(({ task }) => task)).toEqual(["extract-facts", "map-submission"]);
    expect(await panel().findByText(DECISION_TEXT.longList)).toBeTruthy();
  });

  it.each([["Hide personal data", "hide"], ["no choice", null]])("with %s, no request holds a row", async (_name, data) => {
    if (data !== null) choose(data);
    const api = server();
    await open(api);
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["Trade: tea shop"], "made-up.md", { type: "text/markdown" })] } });
    await settle(600);
    expect(api.calls.filter(({ init }) => String(init.body ?? "").includes(MARK))).toEqual([]);
  });

  it("in a page with no chat, there is no choice, so no row goes out and the person chooses as before", async () => {
    off();
    const api = server();
    await toReview(api);
    expect(await panel().findByText(DECISION_TEXT.longList)).toBeTruthy();
    await settle();
    expect(listBodies(api)).toEqual([]);
    expect(JSON.stringify(bodies(api))).not.toContain(MARK);
  });
});
