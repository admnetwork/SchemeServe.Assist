// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { deferred, fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import { UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { App } from "../App";
import { pressGuard } from "../privacy/FindPersonal";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { DECISION_TEXT } from "../../jobs/submission/decision-words";

// A value that matches no option of a long list (slice 13 Task 49), in the whole app. Each value is made up, and no call goes to a
// model. MARK is in each row of the lookup, so a test finds each row that goes out.
vi.setConfig({ testTimeout: 30_000 });
// A small window puts the list in parts.
const model = vi.hoisted(() => ({ windowTokens: undefined as number | undefined, delayMs: 0, runs: 0 }));
vi.mock("../../jobs/submission/list-run", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/submission/list-run")>();
  return { ...actual, runLists: (input: Parameters<typeof actual.runLists>[0]) => ((model.runs += 1), actual.runLists({ ...input, retryWaits: { firstDelayMs: model.delayMs, stepMs: 0 }, windowTokens: model.windowTokens })) };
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

function server(matches: (body: Body) => Response | Promise<Response> = match(WANTED), onMap = () => {}, more: { set?: unknown; facts?: object[]; dispositions?: object[] } = {}) {
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/71") return json(200, LOOKUP);
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, more.set ?? SET);
    if (path === "/quote/schemes/40055:initialise")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: [{ questionName: "Trade", value: "" }], quoteType: "First Premium", quoteStage: "Quote" });
    if (path.endsWith(":validate-all"))
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: "Valid", pages: {}, questions: { Trade: { isVisible: true, isValid: true } } });
    if (path === "/apps/assist/api/act") {
      const body = JSON.parse(String(init.body)) as Body;
      if (body.task === "extract-facts") return json(200, { ...base, facts: [{ id: "fact-1", topic: "risk", label: "Trade", value: "tea shop", source: "submission", quote: "Trade: tea shop" }, ...(more.facts ?? [])], dropped: [] });
      if (body.task === "map-submission") {
        onMap();
        return json(200, { ...base, dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Trade" }, value: "tea shop" }, ...(more.dispositions ?? [])], dropped: [], pageIds: ["Page1"] });
      }
      if (body.task === "find-personal") return json(200, { ...base, items: [] });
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
}
async function toReview(api: FakeFetch, text = "Trade: tea shop") {
  await open(api);
  await dropAgain(text);
}
async function dropAgain(text = "Trade: tea shop") {
  fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File([text], "made-up.md", { type: "text/markdown" })] } });
  await panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(model, { windowTokens: undefined, delayMs: 0, runs: 0 });
  pressGuard.ms = 0;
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
    // The check at the start also stops the run itself. Without it, the page tries again and again.
    expect(model.runs).toBe(0);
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

  const small = () => (model.windowTokens = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS + 1500);
  const otherTab = (data: string) => {
    choose(data);
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "ss-assist.chat-data" })));
  };

  it("sends no second try after a change of the choice in another tab", async () => {
    choose("real");
    // The page did not get the event of the other tab yet.
    const api = server(() => (choose("hide"), json(502, { error: "unavailable" })));
    await toReview(api);
    await settle();
    expect(listBodies(api)).toHaveLength(1);
    expect(panel().getByText(DECISION_TEXT.longList)).toBeTruthy();
  });

  it("makes no last call with the found options after a change of the choice", async () => {
    choose("real");
    small();
    let parts = 0;
    const api = server((body) => {
      parts += 1;
      if (body.options!.includes(ROWS.at(-1)!)) choose("hide");
      return match(body.options!.at(-1)!)(body);
    });
    await toReview(api);
    await settle();
    expect(parts).toBeGreaterThan(1);
    expect(listBodies(api).flatMap(({ options }) => options)).toEqual(ROWS);
  });

  it("makes a new try after a change to Hide personal data and back during the calls", async () => {
    choose("real");
    small();
    const held = deferred<Response>();
    let n = 0;
    const api = server((body) => {
      n += 1;
      if (n === 1) return held.promise;
      if (n > PARTS) return match(body.options!.includes(WANTED) ? WANTED : null)(body);
      choose("hide");
      return json(502, { error: "unavailable" });
    });
    const PARTS = 2;
    await toReview(api);
    await settle();
    // The second try of each other part did not go out.
    expect(listBodies(api)).toHaveLength(PARTS);
    otherTab("real");
    await act(async () => held.resolve(json(403, {})));
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
    expect(listBodies(api)).toHaveLength(2 * PARTS);
  });

  it("makes a new try after a change and back when one part found no option, and another part got no second try", async () => {
    choose("real");
    small();
    let isFirst = true;
    const api = server((body) => {
      if (!isFirst || !body.options!.includes(ROWS.at(-1)!)) return match(!isFirst && body.options!.includes(WANTED) ? WANTED : null)(body);
      isFirst = false;
      choose("hide");
      return json(502, { error: "unavailable" });
    });
    await toReview(api);
    await settle();
    expect(listBodies(api).flatMap(({ options }) => options)).toEqual(ROWS);
    otherTab("hide");
    otherTab("real");
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
  });

  it("makes a new try after the choice comes back to Use real data later", async () => {
    choose("real");
    let isFirst = true;
    const api = server((body) => {
      if (!isFirst) return match(WANTED)(body);
      isFirst = false;
      choose("hide");
      return json(502, { error: "unavailable" });
    });
    await toReview(api);
    await settle();
    otherTab("hide");
    otherTab("real");
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
    expect(listBodies(api)).toHaveLength(2);
  });

  it("sends nothing for a review of a clean copy, also after a change to Use real data", async () => {
    choose("hide");
    const api = server();
    await open(api);
    fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["Trade: tea shop"], "made-up.md", { type: "text/markdown" })] } });
    await panel().findByText(CLEAN_TEXT.lead);
    fireEvent.click(panel().getByRole("button", { name: "Send the original text and find" }));
    await panel().findByRole("heading", { name: "Clean copy" }, { timeout: 10_000 });
    fireEvent.click(panel().getByRole("checkbox", { name: /^I read the whole copy/ }));
    const use = panel().getByRole("button", { name: CLEAN_TEXT.use }) as HTMLButtonElement;
    await waitFor(() => expect(use.disabled).toBe(false));
    fireEvent.click(use);
    await panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
    expect(await panel().findByText(DECISION_TEXT.longList)).toBeTruthy();
    expect(JSON.stringify(bodies(api))).not.toContain(MARK);
    otherTab("real");
    expect(await panel().findByText(CLEAN_TEXT.kept)).toBeTruthy();
    await settle();
    expect(listBodies(api)).toEqual([]);
  });

  it("stays open after the accept of all values that code worked out", async () => {
    choose("real");
    const set = { ...setWithPages([{ ...question("Trade", "FileLookup"), text: "What is the trade?", fileLookup: "71" }, { ...question("YearBuilt", "Number"), text: "What is the year built?" }]), schemeId: 40055, questionSetId: 9 };
    const api = server(match(WANTED), undefined, {
      set,
      facts: [{ id: "fact-2", topic: "risk", label: "Year built", value: "1990", source: "submission", quote: "Year built: 1990" }],
      dispositions: [{ factId: "fact-2", state: "needs clarification", question: "The year needs a calculation.", destination: { kind: "question", name: "YearBuilt" }, conversion: "years since" }],
    });
    await toReview(api, "Trade: tea shop\nYear built: 1990");
    await panel().findByText(DECISION_TEXT.listChose);
    fireEvent.click(panel().getByRole("button", { name: "Accept the 1 value that code worked out" }));
    await waitFor(() => expect(panel().queryByRole("button", { name: /that code worked out$/ })).toBeNull());
    expect(panel().getByText(DECISION_TEXT.listChose)).toBeTruthy();
  });

  it("asks again for the same submission after its removal, and shows no late reply of the first one", async () => {
    choose("real");
    const first = deferred<Response>();
    const second = deferred<Response>();
    const api = server(() => (listBodies(api).length === 1 ? first.promise : second.promise));
    await toReview(api);
    await panel().findByText(DECISION_TEXT.listAsking);
    fireEvent.click(panel().getByRole("button", { name: "Remove the submission" }));
    await dropAgain();
    await waitFor(() => expect(listBodies(api)).toHaveLength(2));
    const body = listBodies(api)[0]!;
    await act(async () => first.resolve(json(200, { ...base, matches: [{ id: body.values![0]!.id, option: ROWS[9], reason: "Late." }] })));
    await settle();
    expect(panel().getByText(DECISION_TEXT.listAsking)).toBeTruthy();
    expect(panel().queryByText(DECISION_TEXT.listReason("Late."))).toBeNull();
    await act(async () => second.resolve(match(WANTED)(body)));
    expect(await panel().findByText(DECISION_TEXT.listReason(REASON))).toBeTruthy();
  });

  it("shows no suggestion of a removed submission", async () => {
    choose("real");
    let maps = 0;
    const api = server(match(WANTED), () => {
      if ((maps += 1) === 2) choose("hide");
    });
    await toReview(api);
    await panel().findByText(DECISION_TEXT.listReason(REASON));
    fireEvent.click(panel().getByRole("button", { name: "Remove the submission" }));
    await dropAgain();
    expect(await panel().findByText(DECISION_TEXT.longList)).toBeTruthy();
    expect(panel().queryByText(DECISION_TEXT.listChose)).toBeNull();
    expect(listBodies(api)).toHaveLength(1);
  });

  it("ends the session of the page when the call says that it ended", async () => {
    choose("real");
    await toReview(server(() => json(401, { error: "signed-out" })));
    expect(await screen.findByText(/session (?:has )?ended/i)).toBeTruthy();
    expect(screen.queryByText(DECISION_TEXT.listFailed)).toBeNull();
  });

  it("sends the label of a code of a choice list, and accepts the code", async () => {
    choose("real");
    const options = Array.from({ length: 256 }, (_, n) => ({ key: `Made-up trade ${n}`, value: String(1000 + n) }));
    const set = { ...setWithPages([{ ...question("Trade", "DropDown"), text: "What is the trade?", options }]), schemeId: 40055, questionSetId: 9 };
    const api = server(match("1007"), undefined, { set });
    await toReview(api);
    expect(await panel().findByText(DECISION_TEXT.listChose)).toBeTruthy();
    expect(listBodies(api)[0]!.options).toHaveLength(256);
    expect(listBodies(api)[0]!.options![7]).toEqual({ value: "1007", label: "Made-up trade 7" });
    expect(panel().getByRole("button", { name: DECISION_TEXT.acceptList("Made-up trade 7") })).toBeTruthy();
  });
});
