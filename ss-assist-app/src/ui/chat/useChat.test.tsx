// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "../../jobs/case/useCaseRequest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findCase } from "../../../test/find";
import { callOf, done, openReply, reply, say, storedChoice, turnChatOn, type OpenReply, startNewConversation } from "../../../test/chat-page";
import { deferred, fakeAccessToken, fakeFetch, json, tokenResponse, type FakeFetch, type FetchCall, type FetchHandler } from "../../../test/fake-fetch";
import { dataOf } from "../../../test/chat-reads";
import { jobIdsOf, summariesOf } from "../../../test/usage-jobs";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { readChatRequest, type ChatTurnMessage } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";

// The chat in the whole app (slice 13 Task 10). All names and values are made up.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const CHAT_URL = "/apps/assist/api/chat";
const DEV = "https://api.dev.schemeserve.com";
const NAMES: Record<number, string> = { 55: "Synthetic cargo", 66: "Synthetic marine" };
const REQUEST = "Open the scheme Synthetic cargo and tell me what it asks about the roof";

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const scheme = (schemeId: number) => ({ schemeId, name: NAMES[schemeId], description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 });

const FIND = callOf("c1", "find_scheme", { text: "Synthetic cargo" });
const OPEN = callOf("c2", "open_scheme", { schemeId: "55" });
const READ = callOf("c3", "read_question_set");

type Handler = (init: RequestInit, n: number) => Response | Promise<Response>;

// The app with a list of chat replies, in order. After the last one, the chat gives a short text.
function server(replies: (ChatEvent[] | Handler)[] = [], extra: Record<string, FetchHandler> = {}) {
  let n = 0;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme(55)])),
    [`${DEV}/datalookups/`]: () => json(200, page([])),
    [CHAT_URL]: (_url, init) => {
      const next = replies[n];
      n += 1;
      if (next === undefined) return reply(say("Made-up last reply."), done());
      return typeof next === "function" ? next(init, n) : reply(...next);
    },
    ...extra,
  };
  for (const id of [55, 66]) {
    table[`${DEV}/schemes/${id}`] ??= () => json(200, scheme(id));
    table[`${DEV}/questionsets/scheme/${id}/saved`] ??= () => new Response(validRaw, { status: 200 });
    table[`${DEV}/questionsets/scheme/${id}/published`] ??= () => new Response(validRaw, { status: 200 });
    table[`${DEV}/questionsets/scheme/${id}/published`] ??= () => new Response(validRaw, { status: 200 });
  }
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const handler = table[url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

// A reply that stays open. replies[0] is the reply of the first call that used it.
function held() {
  const replies: OpenReply[] = [];
  const handler: Handler = (init) => {
    const open = openReply(init.signal);
    replies.push(open);
    return open.response;
  };
  return { replies, handler };
}

async function start(api: FakeFetch) {
  const view = render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return view;
}

const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const log = () => within(screen.getByRole("log", { name: "Messages" }));
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const status = () => screen.getByTestId("chat-status").textContent;

function send(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
}

async function openByHand() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  const change = screen.queryByRole("button", { name: "Change scheme" });
  if (change) fireEvent.click(change);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
}

async function addSubmission() {
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  fireEvent.click(await panel().findByRole("button", { name: "Paste text" }));
  fireEvent.change(panel().getByLabelText("Submission text"), { target: { value: "Made-up submission." } });
  fireEvent.click(panel().getByRole("radio", { name: "Answer the required questions by hand" }));
  fireEvent.click(panel().getByRole("button", { name: "Use this text" }));
  await waitFor(() => expect(panel().queryByLabelText("Submission text")).toBeNull());
}

const CASE_ROW = { caseRecordId: 790001, caseId: 620001, schemeId: 55, clientId: 5, status: "Quotation", type: "First Premium", masterAccountId: 7, referred: false, totalPremium: 120, inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", createdDate: "2026-01-01T00:00:00", caseRecordRiskGroups: [], tags: [] };
const CASE_ROUTES: Record<string, FetchHandler> = {
  [`${DEV}/cases/caserecords/`]: () => json(200, page([CASE_ROW])),
  [`${DEV}/cases/caserecords/790001`]: () => json(200, { ...CASE_ROW, lcid: 2057, questionSetId: 9, caseRecordRiskGroups: [], tags: [], agentId: 6, schemeSiteId: 1, referred: false, totalPremium: 120, inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00" }),
};

async function openCase() {
  await findCase(620001);
  await panel().findByRole("heading", { name: "Case 620001: no proposal open" });
}

const OPEN_PROPOSAL = "Proposal 2 is not finished. The chat does not open another scheme, because the proposal then stops. To leave the proposal, select Start, or use Open or find.";

const idle = () => waitFor(() => expect(button("Stop")).toBeNull());
const chatCalls = (api: FakeFetch) => api.calls.filter((call) => call.url === CHAT_URL);
const messagesOf = (call: FetchCall) => (JSON.parse(String(call.init.body)) as { messages: ChatTurnMessage[] }).messages;

// The Worker accepts each request. So each call in the history has a result, and no message is empty.
function expectGoodRequests(api: FakeFetch) {
  for (const call of chatCalls(api)) expect(readChatRequest(JSON.parse(String(call.init.body)))).toMatchObject({ ok: true });
}

function writes(api: FakeFetch) {
  return api.calls.filter((call) => call.url.startsWith("https://") && call.init.method !== "GET");
}

let off = () => {};
beforeEach(() => {
  // The person made the data choice before. ChatSettings.test.tsx covers the first use.
  localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a conversation about a scheme", () => {
  const replies = [[say("I look for it."), done(FIND)], [done(OPEN, READ)], [say("It asks for the **shop name**."), done()]];

  it("finds the scheme, opens it, reads the questions, and answers", async () => {
    const api = server(replies);
    await start(api);
    send(REQUEST);
    expect(await log().findByText("shop name")).toBeTruthy();
    await idle();

    expect(log().getByText(REQUEST)).toBeTruthy();
    expect(log().getByText("I look for it.")).toBeTruthy();
    expect(["Found 1 scheme", "Opened scheme 55", "Read 5 questions on 3 pages"].map((name) => log().getByRole("button", { name }))).toHaveLength(3);
    expect(panel().getByRole("heading", { name: "Proposal 1: Open Synthetic cargo" })).toBeTruthy();
    expect(chatCalls(api)).toHaveLength(3);
    expect(JSON.parse(String(chatCalls(api)[0].init.body))).toEqual({
      messages: [{ role: "user", content: REQUEST }],
      mode: "fast",
      today: localToday(),
      caseOpen: false,
      caseShared: false,
      hasLabels: false,
      tools: ["find_scheme", "open_scheme", "read_open_scheme", "read_question_set", "search_scheme", "read_rules", "read_endorsements", "read_lookups", "read_ratings", "read_checks", "read_notes", "read_case", "read_case_answers", "read_submission", "read_submission_facts", "show_rules", "show_rule", "show_warnings", "compare_insurers", "show_insurer_change", "compare_schemes", "list_cases", "find_case", "open_case", "open_panel", "open_specification", "open_export_tables", "test_rules", "compare_versions", "make_answer_sets", "draft_note", "propose_scheme_change", "report_problem", "give_feedback", "propose_status_change", "map_submission", "propose_quote", "read_session_log", "read_help"],
    });
    const last = messagesOf(chatCalls(api)[2]);
    expect(last.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant", "tool", "tool"]);
    expect(last.at(-1)?.content).toContain("ShopName");
    expectGoodRequests(api);
  });

  // Slice 13 Task 22.
  it("gives the failed read, its status, and what the person can do for \"What happened?\"", async () => {
    const api = server([[done(FIND)], [say("The search failed."), done()], [done(callOf("c9", "read_session_log"))], [say("SchemeServe had a fault."), done()]], { [`${DEV}/schemes/`]: () => json(500, { message: "Made-up server text" }) });
    await start(api);
    send(REQUEST);
    await log().findByText("The search failed.");
    await idle();
    send("What happened?");
    await log().findByText("SchemeServe had a fault.");
    const result = messagesOf(chatCalls(api)[3]).at(-1);
    expect(result).toMatchObject({ role: "tool" });
    expect(result?.content).toMatch(/read, sent, GET \/schemes, status 500, \d+ ms, error http\. Next: SchemeServe had a fault\. The person can try the read again\./);
    expect(result?.content).toMatch(/tool, find_scheme, status 500, \d+ ms, error http\. Next: SchemeServe had a fault\./);
    expect(result?.content).not.toContain("Made-up server text");
    expectGoodRequests(api);
  });

  it("opens the scheme with GET calls only, and takes no edit lock", async () => {
    const api = server(replies);
    await start(api);
    send(REQUEST);
    await log().findByText("shop name");
    await idle();
    const core = api.calls.filter((call) => call.url.startsWith(DEV));
    expect(core.some((call) => call.url === `${DEV}/questionsets/scheme/55/published`)).toBe(true);
    expect(core.map((call) => call.init.method).filter((method) => method !== "GET")).toEqual([]);
    expect(core.filter((call) => call.url.includes("/interfaceaccess"))).toEqual([]);
  });

  it("remembers the conversation, also after a scheme is open", async () => {
    const api = server(replies);
    await start(api);
    send(REQUEST);
    await log().findByText("shop name");
    await idle();
    send("And the age?");
    await log().findByText("Made-up last reply.");
    const messages = messagesOf(chatCalls(api)[3]);
    expect(messages.at(-4)).toEqual({ role: "assistant", content: "It asks for the **shop name**." });
    expect(messages.at(-3)).toEqual({ role: "user", content: "And the age?" });
    expect(openIn(messages.at(-1))).toMatchObject({ schemeId: 55, version: "published" });
    expect(api.calls.some((call) => call.url === ACT_URL)).toBe(false);
    expectGoodRequests(api);
  });

  it("gives all calls of the turn to one usage job of the chat", async () => {
    const api = server(replies);
    await start(api);
    const before = api.calls.length;
    send(REQUEST);
    await log().findByText("shop name");
    await idle();
    await waitFor(() => expect(summariesOf(api)).toHaveLength(1));
    const [summary] = summariesOf(api);
    expect(summary).toMatchObject({ workflow: "chat", outcome: "not-confirmed" });
    // The page reads the notes of the open scheme in the background, for no job (slice 13 Task 28).
    const calls = api.calls.slice(before).filter(({ url }) => !url.includes("/datalookups/?search=Assist%20notes"));
    expect([...new Set(jobIdsOf(calls))]).toEqual([summary.jobId]);
  });

  it("keeps the conversation out of the browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await start(server(replies));
    send(REQUEST);
    await log().findByText("shop name");
    await idle();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("shows the arguments and the result of a tool call when the person opens its line", async () => {
    await start(server(replies));
    send(REQUEST);
    const line = await log().findByRole("button", { name: "Found 1 scheme" });
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(log().queryByText(/Schemes in the list/)).toBeNull();
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("true");
    const details = document.getElementById(line.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(details.textContent).toContain('"text": "Synthetic cargo"');
    expect(details.textContent).toContain("Schemes in the list: 1.");
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("false");
  });

  it("gives a refused call back to the model, and goes on", async () => {
    const api = server([[done(callOf("c1", "save_scheme", { schemeId: 55 }))]]);
    await start(api);
    send("Save it");
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: "Refused an unknown tool" })).toBeTruthy();
    expect(messagesOf(chatCalls(api)[1]).at(-1)?.content).toContain("The call was refused.");
    expect(writes(api)).toEqual([]);
  });
});

// The scheme that a message of read_open_scheme gives.
const openIn = (message: ChatTurnMessage | undefined) => dataOf<{ scheme: { schemeId: number } | null }>(message?.content ?? "").scheme;

// These two went with the old sender of the message box.
describe("Enter in the message box", () => {
  it("sends nothing while an input method composes text", async () => {
    const api = server([]);
    await start(api);
    fireEvent.change(composer(), { target: { value: "Hello" } });
    fireEvent.keyDown(composer(), { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(composer(), { key: "Enter", isComposing: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chatCalls(api)).toHaveLength(0);
    expect(composer().value).toBe("Hello");
  });

  it("sends once for two fast presses", async () => {
    const api = server([]);
    await start(api);
    fireEvent.change(composer(), { target: { value: "Hello" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await log().findByText("Made-up last reply.");
    await idle();
    expect(chatCalls(api)).toHaveLength(1);
  });
});

describe("the date of today", () => {
  it("goes with each request from the clock of the person, also after midnight, and never into the conversation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 24, 23, 59));
      const api = server([[say("First reply."), done()]]);
      await start(api);
      send("Hello");
      await log().findByText("First reply.");
      await idle();
      vi.setSystemTime(new Date(2026, 11, 25, 0, 1));
      send("And now?");
      await log().findByText("Made-up last reply.");
      expect(chatCalls(api).map(({ init }) => JSON.parse(String(init.body)).today)).toEqual(["2026-12-24", "2026-12-25"]);
      expect(JSON.stringify(messagesOf(chatCalls(api)[1]))).not.toMatch(/2026-12-2|December/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a change of the open scheme by hand", () => {
  it("reaches the model with the next message, as data that is not a text of the person", async () => {
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))], [done(callOf("c2", "read_rules"))]], { [`${DEV}/rules/`]: () => json(200, []) });
    await start(api);
    send("Read the rules");
    await log().findByText("Made-up last reply.");
    await idle();
    await openByHand();
    send("And now?");
    await waitFor(() => expect(chatCalls(api)).toHaveLength(4));
    const messages = messagesOf(chatCalls(api)[3]);
    expect(messages.slice(-3).map(({ role }) => role)).toEqual(["user", "assistant", "tool"]);
    expect(messages.at(-3)?.content).toBe("And now?");
    expect(openIn(messages.at(-1))).toEqual({ schemeId: 55, name: "Synthetic cargo", version: "saved" });
    // The rules of the other scheme name that scheme.
    const rules = messages.find((message) => message.role === "tool" && message.callId === "c2");
    expect(openIn(rules)).toMatchObject({ schemeId: 66 });
    expect(messages.filter(({ role }) => role === "user").map(({ content }) => content).join()).not.toContain("Synthetic cargo");
    expect(log().queryByText(/read_open_scheme|Scheme 55 is open/)).toBeNull();
    expectGoodRequests(api);
  });

  it("reaches the model between two calls of one turn, once", async () => {
    const { replies, handler } = held();
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))], handler, [done(callOf("c3", "read_checks"))]]);
    await start(api);
    send("Read the questions");
    await waitFor(() => expect(replies).toHaveLength(1));
    // The model opened scheme 66 itself, so its own result says so.
    expect(messagesOf(chatCalls(api)[1]).map(({ role }) => role)).toEqual(["user", "assistant", "tool"]);
    await openByHand();
    replies[0].send(done(callOf("c2", "read_question_set")));
    replies[0].end();
    await log().findByText("Made-up last reply.");
    const messages = messagesOf(chatCalls(api)[2]);
    expect(messages.map(({ role }) => role)).toEqual(["user", "assistant", "tool", "assistant", "tool", "assistant", "tool"]);
    expect(openIn(messages[4])).toMatchObject({ schemeId: 55 });
    expect(openIn(messages[6])).toMatchObject({ schemeId: 55 });
    expect(messagesOf(chatCalls(api)[3]).slice(-2).map((message) => message.role === "tool" && message.callId)).toEqual([false, "c3"]);
    expectGoodRequests(api);
  });

  it("reaches the model when it comes between two calls of one reply", async () => {
    const gate = deferred<Response>();
    let reads = 0;
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))], [done(callOf("c2", "find_scheme", { text: "Slow" }), callOf("c3", "read_question_set"))]], {
      [`${DEV}/schemes/`]: (url) => {
        if (!url.includes("Slow")) return json(200, page([scheme(55)]));
        reads += 1;
        return gate.promise;
      },
    });
    await start(api);
    send("Go");
    await waitFor(() => expect(reads).toBe(1));
    await openByHand();
    gate.resolve(json(200, page([])));
    await log().findByText("Made-up last reply.");
    const messages = messagesOf(chatCalls(api)[2]);
    expect(openIn(messages.find((message) => message.role === "tool" && message.callId === "c3"))).toMatchObject({ schemeId: 55 });
    expect(openIn(messages.at(-1))).toMatchObject({ schemeId: 55 });
    expectGoodRequests(api);
  });
});

describe("an open by hand that did not end yet", () => {
  it("tells the model that the scheme opens, and does not let the chat take its place", async () => {
    const wait = deferred<Response>();
    const { replies, handler } = held();
    const api = server([handler, [done(callOf("c2", "open_scheme", { schemeId: 66 }))]], { [`${DEV}/questionsets/scheme/55/saved`]: () => wait.promise });
    await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    await waitFor(() => expect(api.calls.some((call) => call.url === `${DEV}/questionsets/scheme/55/saved`)).toBe(true));
    replies[0].send(done(callOf("c1", "read_rules")));
    replies[0].end();
    await log().findByText("Made-up last reply.");
    const told = messagesOf(chatCalls(api)[1]).at(-1);
    expect(dataOf(told?.content ?? "")).toEqual({ scheme: null, opening: { schemeId: 55, name: "Synthetic cargo", version: "saved" } });
    expect(log().getByRole("button", { name: "A scheme opens now. Wait until it is open." })).toBeTruthy();
    expect(log().getByRole("button", { name: "A scheme opens now, so the chat does not open another one." })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
    await act(async () => wait.resolve(new Response(validRaw, { status: 200 })));
    await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
    send("And now?");
    await waitFor(() => expect(chatCalls(api)).toHaveLength(4));
    expect(openIn(messagesOf(chatCalls(api)[3]).at(-1))).toMatchObject({ schemeId: 55 });
  });
});

describe("the reply while it comes", () => {
  it("shows that Assist is thinking, with the time so far, until the text comes", async () => {
    const { replies, handler } = held();
    await start(server([handler]));
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    send("Think hard");
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    const line = log().getByText("Assist is thinking").closest("p") as HTMLElement;
    replies[0].send({ type: "thinking" });
    act(() => void vi.advanceTimersByTime(65_000));
    expect(line.textContent).toContain("1 min 5 s");
    await act(async () => replies[0].send(say("First words")));
    await vi.waitFor(() => expect(log().getByText("First words")).toBeTruthy());
    expect(log().queryByText("Assist is thinking")).toBeNull();
  });

  it("shows the text as it comes, and announces only the start and the end", async () => {
    const { replies, handler } = held();
    await start(server([handler]));
    expect(status()).toBe("");
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    expect(status()).toBe("Assist started a reply.");
    replies[0].send(say("One"));
    const text = await log().findByText("One");
    expect(text.closest("[aria-live]")?.getAttribute("aria-live")).toBe("off");
    replies[0].send(say(" two"));
    await log().findByText("One two");
    expect(status()).toBe("Assist started a reply.");
    replies[0].send(done());
    await waitFor(() => expect(status()).toBe("The reply is complete."));
  });

  it("keeps Send off while the turn runs, and keeps the draft", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    send("Next message");
    expect(button("Send")?.disabled).toBe(true);
    expect(composer().value).toBe("Next message");
    expect(chatCalls(api)).toHaveLength(1);
    replies[0].send(done());
    replies[0].end();
    await waitFor(() => expect(button("Send")?.disabled).toBe(false));
  });
});

describe("Stop", () => {
  it("ends the turn, keeps the text so far, and drops what comes later", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    replies[0].send(say("The first part"));
    await log().findByText("The first part");
    const stop = button("Stop") as HTMLButtonElement;
    stop.focus();
    fireEvent.click(stop);
    expect(button("Stop")).toBeNull();
    expect(replies[0].closed()).toBe(true);
    expect(document.activeElement).toBe(composer());
    expect(log().getByText("The first part")).toBeTruthy();
    expect(log().getByText("You stopped this reply.")).toBeTruthy();
    expect(status()).toBe("The reply stopped.");

    send("Again");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])).toEqual([
      { role: "user", content: "Go" },
      { role: "assistant", content: "The first part" },
      { role: "user", content: "Again" },
    ]);
  });

  it("works while only reasoning comes, and leaves out the empty reply", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    replies[0].send({ type: "thinking" });
    fireEvent.click(button("Stop") as HTMLButtonElement);
    expect(log().queryByText("Assist is thinking")).toBeNull();
    send("Again");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1]).map((message) => message.role)).toEqual(["user", "user"]);
    expectGoodRequests(api);
  });

  it("gives each call a result when the person stops during a read", async () => {
    const wait = deferred<Response>();
    const api = server([[done(FIND, OPEN)]], { [`${DEV}/schemes/`]: () => wait.promise });
    await start(api);
    send(REQUEST);
    await waitFor(() => expect(api.calls.some((call) => call.url.startsWith(`${DEV}/schemes/?`))).toBe(true));
    fireEvent.click(button("Stop") as HTMLButtonElement);
    await act(async () => wait.resolve(json(200, page([scheme(55)]))));
    send("Again");
    await log().findByText("Made-up last reply.");
    const messages = messagesOf(chatCalls(api)[1]);
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "tool", "tool", "user"]);
    expect(messages[2].content).toContain("The person stopped the turn.");
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/55`)).toBe(false);
    expectGoodRequests(api);
  });

  it("still ends the session when SchemeServe ends it after Stop", async () => {
    const wait = deferred<Response>();
    const api = server([[done(FIND)]], { [`${DEV}/schemes/`]: () => wait.promise });
    await start(api);
    send(REQUEST);
    await waitFor(() => expect(api.calls.some((call) => call.url.startsWith(`${DEV}/schemes/?`))).toBe(true));
    fireEvent.click(button("Stop") as HTMLButtonElement);
    await act(async () => wait.resolve(json(401, {})));
    expect(await screen.findByText(/Your SchemeServe session has ended/)).toBeTruthy();
  });

  it("moves the focus to the message box when the turn ends and Stop has the focus", async () => {
    const { replies, handler } = held();
    await start(server([handler]));
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    button("Stop")?.focus();
    replies[0].send(done());
    await idle();
    expect(document.activeElement).toBe(composer());
  });
});

describe("a pause", () => {
  const same = [[done(FIND)], [done({ ...FIND, id: "c9" })]];

  it("goes on after Continue, and runs the calls that waited", async () => {
    const api = server(same);
    await start(api);
    send(REQUEST);
    const go = await screen.findByRole("button", { name: "Continue" });
    expect(log().getByText("Assist paused, because the model asked for the same thing twice.")).toBeTruthy();
    expect(status()).toBe("The reply paused.");
    expect(button("Stop")).toBeNull();
    expect(chatCalls(api)).toHaveLength(2);
    expect(summariesOf(api)).toEqual([]);
    go.focus();
    fireEvent.click(go);
    await log().findByText("Made-up last reply.");
    await idle();
    expect(document.activeElement).toBe(composer());
    expect(messagesOf(chatCalls(api)[2]).map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant", "tool"]);
    expect(summariesOf(api)).toHaveLength(1);
    expectGoodRequests(api);
  });

  it("gives the waiting calls a result when a new message comes", async () => {
    const api = server(same);
    await start(api);
    send(REQUEST);
    await screen.findByRole("button", { name: "Continue" });
    send("Something else");
    await log().findByText("Made-up last reply.");
    await idle();
    expect(button("Continue")).toBeNull();
    const messages = messagesOf(chatCalls(api)[2]);
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant", "tool", "user"]);
    expect(messages[4].content).toContain("did not run");
    expect(summariesOf(api)).toHaveLength(2);
    expectGoodRequests(api);
  });

  const many = (count: number) => [done(...Array.from({ length: count }, (_, n) => callOf(`c${n}`, "find_scheme", { text: `Synthetic ${n}` })))];
  const searches = (api: FakeFetch) => api.calls.filter((call) => call.url.startsWith(`${DEV}/schemes/?`)).length;

  it("comes after 20 calls of one reply, and Continue runs the next ones", async () => {
    const api = server([many(45)]);
    await start(api);
    send(REQUEST);
    for (const count of [20, 40]) {
      const go = await screen.findByRole("button", { name: "Continue" });
      expect(log().getByText("Assist paused after 20 reads, because the model asked for many reads at once.")).toBeTruthy();
      expect(searches(api)).toBe(count);
      expect(chatCalls(api)).toHaveLength(1);
      fireEvent.click(go);
      await waitFor(() => expect(searches(api)).toBeGreaterThan(count));
    }
    await log().findByText("Made-up last reply.");
    expect(searches(api)).toBe(45);
    expect(messagesOf(chatCalls(api)[1]).filter((message) => message.role === "tool")).toHaveLength(45);
    expectGoodRequests(api);
  });

  it("after 20 calls gives the other calls a result when a new message comes", async () => {
    const api = server([many(22)]);
    await start(api);
    send(REQUEST);
    await screen.findByRole("button", { name: "Continue" });
    send("Something else");
    await log().findByText("Made-up last reply.");
    expect(searches(api)).toBe(20);
    expect(messagesOf(chatCalls(api)[1]).filter((message) => message.role === "tool" && message.content.includes("did not run"))).toHaveLength(2);
    expectGoodRequests(api);
  });

  it("runs no call of a reply with more than 200, and the conversation goes on", async () => {
    const api = server([[say("I read all."), ...many(201)]]);
    await start(api);
    send(REQUEST);
    expect(await log().findByText("The model asked for more than 200 reads at once, so Assist ran none of them. Send a message to go on.")).toBeTruthy();
    await idle();
    expect(searches(api)).toBe(0);
    expect(button("Continue")).toBeNull();
    send("Read less");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])).toEqual([{ role: "user", content: REQUEST }, { role: "assistant", content: "I read all." }, { role: "user", content: "Read less" }]);
    expectGoodRequests(api);
  });

  it("keeps the whole text of a complete reply with more than 200 calls", async () => {
    const text = "I read the rules again. ".repeat(120);
    const api = server([[say(text), ...many(201)]]);
    await start(api);
    send(REQUEST);
    await log().findByText(/^The model asked for more than 200 reads at once/);
    await idle();
    send("Read less");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])[1]).toEqual({ role: "assistant", content: text });
  });

  it("comes after 12 model calls", async () => {
    const api = server(Array.from({ length: 12 }, (_, n) => [done(callOf(`c${n}`, "find_scheme", { text: `Synthetic ${n}` }))]));
    await start(api);
    send(REQUEST);
    await screen.findByRole("button", { name: "Continue" });
    expect(chatCalls(api)).toHaveLength(12);
    expect(log().getByText("Assist paused after 12 model calls.")).toBeTruthy();
  });
});

describe("a reply that fails", () => {
  it("shows the reason, keeps the text so far, and lets the person send again", async () => {
    const api = server([[say("A part"), { type: "error", error: "unavailable", message: "Synthetic." }]]);
    await start(api);
    send("Go");
    expect(await log().findByText("The model is not available. Send a message to try again.")).toBeTruthy();
    expect(log().getByText("A part")).toBeTruthy();
    await idle();
    expect(status()).toBe("The reply failed.");
    expect(summariesOf(api)).toMatchObject([{ outcome: "failed" }]);
    send("Again");
    await log().findByText("Made-up last reply.");
    expectGoodRequests(api);
  });

  it.each<[string, Handler, string]>([
    ["a refusal of the server", () => json(413, { error: "too_large", message: "The conversation is too large to send." }), "The conversation is too large. Start a new conversation."],
    ["a rate limit", () => json(429, { error: "rate-limited", message: "Synthetic." }), "The model is busy. Wait a minute, then send a message to try again."],
    ["the limit of the person", () => json(429, { error: "too-many-requests", message: "Synthetic." }), "Your chat made too many model calls in one minute. Wait a minute, then send a message to go on."],
    ["no check of the limit", () => json(503, { error: "limit_unavailable", message: "Synthetic." }), "The model is not available. Send a message to try again."],
    ["a lost connection", () => reply(say("A part")), "The connection ended before the end of the reply. Send a message to try again."],
    ["no connection", () => Promise.reject(new TypeError("Private text")), "Assist could not reach the Assist server. Send a message to try again."],
    ["a cut reply", () => reply(say("A part"), { type: "end", end: "cut" }), "The reply stopped before its end. Send a message to go on."],
  ])("gives a fixed text for %s, and offers to send again", async (_label, handler, text) => {
    await start(server([handler]));
    send("Go");
    // Slice 19 Task 21: the box of a problem, and the button below its text.
    expect((await log().findByText(text)).className).toBe("chat-reply__note chat-reply__note--problem");
    await idle();
    expect(button("Continue")).toBeNull();
    expect(button("Try in Fast")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Send again" })).toHaveLength(1);
    expect(log().getByText(text).nextElementSibling).toBe(button("Send again"));
  });

  it("shows a reply that the person stopped as a usual note", async () => {
    const { replies, handler } = held();
    await start(server([handler]));
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(button("Stop") as HTMLButtonElement);
    expect(log().getByText("You stopped this reply.").className).toBe("chat-reply__note");
    expect(button("Send again")).toBeNull();
  });
});

describe("a reply that repeats itself", () => {
  const LOOP = "I check the roof again. ";
  const REPEATED: ChatEvent = { type: "error", error: "repeated", message: "Synthetic." };
  const NOTE = "The model repeated itself, so Assist stopped the reply. Send the message again.";

  it("stays on the page with the reason, and makes no call by itself", async () => {
    const api = server([[say("The roof is flat. "), say(LOOP.repeat(180)), REPEATED]]);
    await start(api);
    send("Go");
    expect(await log().findByText(NOTE)).toBeTruthy();
    await idle();
    expect(log().getByText(/^The roof is flat\. I check the roof again\. I check/)).toBeTruthy();
    expect(button("Send again")).toBeTruthy();
    expect(chatCalls(api)).toHaveLength(1);
  });

  it("goes back to the model with the repeated words one time", async () => {
    const api = server([[say("The roof is flat.\n"), say(LOOP.repeat(180)), REPEATED]]);
    await start(api);
    send("Go");
    await log().findByText(NOTE);
    await idle();
    send("And the walls?");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])).toEqual([
      { role: "user", content: "Go" },
      { role: "assistant", content: `The roof is flat.\n${LOOP.trim()}` },
      { role: "user", content: "And the walls?" },
    ]);
    expectGoodRequests(api);
  });

  it("goes back in the same way when the person presses Stop first", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    replies[0].send(say(LOOP.repeat(120)));
    await log().findByText(/^I check the roof again\./);
    fireEvent.click(button("Stop") as HTMLButtonElement);
    send("And the walls?");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])[1]).toEqual({ role: "assistant", content: LOOP.trim() });
  });

  it("changes nothing in the history of a reply that is complete", async () => {
    const api = server([[say(LOOP.repeat(120)), done()]]);
    await start(api);
    send("Go");
    await log().findByText(/^I check the roof again\./);
    await idle();
    send("Thanks");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])[1]).toEqual({ role: "assistant", content: LOOP.repeat(120) });
  });
});

// Slice 13 Task 16. The words of the person must not be lost.
describe("the words of a message that got no reply", () => {
  it("go again with one button, one time in the history, and without the cut text", async () => {
    const api = server([[say("A part"), { type: "error", error: "unavailable", message: "Synthetic." }]]);
    await start(api);
    send("Add a roof age question.");
    const again = await screen.findByRole("button", { name: "Send again" });
    again.focus();
    fireEvent.click(again);
    expect(document.activeElement).toBe(composer());
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])).toEqual([{ role: "user", content: "Add a roof age question." }]);
    expect(log().getAllByText("Add a roof age question.")).toHaveLength(1);
    expect(log().queryByText("A part")).toBeNull();
    await waitFor(() => expect(button("Send again")).toBeNull());
    // Each try is a usage job of its own.
    expect(summariesOf(api).map(({ outcome }) => outcome)).toEqual(["failed", "not-confirmed"]);
  });

  it("go back in the box with a new conversation, and never over a text that the person types", async () => {
    const tooLarge: Handler = () => json(413, { error: "too_large", message: "Synthetic." });
    const api = server([tooLarge, tooLarge]);
    await start(api);
    send("Add a roof age question.");
    await screen.findByRole("button", { name: "Send again" });
    startNewConversation();
    expect(composer().value).toBe("Add a roof age question.");
    send("Another question.");
    await screen.findByRole("button", { name: "Send again" });
    fireEvent.change(composer(), { target: { value: "My next thought" } });
    startNewConversation();
    expect(composer().value).toBe("My next thought");
  });
});

describe("an open scheme and unsaved work", () => {
  const typedChange = { changes: [{ op: "update-question", formName: "ShopName", field: "required", value: false }], model: "synthetic", durationMs: 5, issues: [] };

  // The chat has the composer with a scheme open. So the proposal comes from the page with no chat flag.
  it("does not open another scheme while a proposal waits for Confirm, and tells the model", async () => {
    off();
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))]], { [ACT_URL]: () => json(200, typedChange) });
    const { ChatFlagSwitch } = await import("../../../test/chat-switch");
    render(<ChatFlagSwitch fetch={api.fetch} />);
    await openByHand();
    send("Make the shop name optional.");
    await panel().findByRole("heading", { name: /^Proposal 2/ });
    fireEvent.click(screen.getByRole("button", { name: "Turn the chat on" }));

    send("yes");
    await log().findByText("Made-up last reply.");
    const refused = OPEN_PROPOSAL;
    expect(log().getByRole("button", { name: refused })).toBeTruthy();
    expect(messagesOf(chatCalls(api)[1]).at(-1)?.content).toContain(refused);
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
    expect(panel().getByRole("heading", { name: /^Proposal 2/ })).toBeTruthy();
    expect((panel().getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(false);
    // A typed yes beside an open proposal writes nothing.
    expect(writes(api)).toEqual([]);
  });

  it("does not open another scheme over a proposal that Assist cannot apply", async () => {
    off();
    const unknown = { ...typedChange, changes: [{ op: "update-question", formName: "MadeUpName", field: "required", value: false }] };
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))]], { [ACT_URL]: () => json(200, unknown) });
    const { ChatFlagSwitch } = await import("../../../test/chat-switch");
    render(<ChatFlagSwitch fetch={api.fetch} />);
    await openByHand();
    send("Make the made-up name optional.");
    await panel().findByRole("heading", { name: /^Proposal 2/ });
    fireEvent.click(screen.getByRole("button", { name: "Turn the chat on" }));
    send("Open the marine scheme");
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: OPEN_PROPOSAL })).toBeTruthy();
  });

  it("does not open a scheme while a write runs", async () => {
    off();
    const { replies, handler } = held();
    const lock = deferred<Response>();
    const api = server([handler], { [ACT_URL]: () => json(200, typedChange), [`${DEV}/interfaceaccess/access`]: () => lock.promise });
    const { ChatFlagSwitch } = await import("../../../test/chat-switch");
    render(<ChatFlagSwitch fetch={api.fetch} />);
    await openByHand();
    send("Make the shop name optional.");
    await panel().findByRole("heading", { name: /^Proposal 2/ });
    fireEvent.click(screen.getByRole("button", { name: "Turn the chat on" }));
    send("Open the marine scheme");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(panel().getByRole("button", { name: /^Confirm/ }));
    await waitFor(() => expect(api.calls.some((call) => call.url.includes("/interfaceaccess"))).toBe(true));
    replies[0].send(done(callOf("c1", "open_scheme", { schemeId: 66 })));
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^Assist writes to SchemeServe now/ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  it("does not open a scheme over an open build", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Open the marine scheme");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
    replies[0].send(done(callOf("c1", "open_scheme", { schemeId: 66 })));
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^A build is open\./ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  const callOpen = (replies: OpenReply[], schemeId: number) => replies[0].send(done(callOf("c1", "open_scheme", { schemeId })));

  it("keeps a submission that starts while the open reads the scheme record", async () => {
    const wait = deferred<Response>();
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))]], { [`${DEV}/schemes/66`]: () => wait.promise });
    await start(api);
    await openByHand();
    send("Open the marine scheme");
    await waitFor(() => expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(true));
    await addSubmission();
    await act(async () => wait.resolve(json(200, scheme(66))));
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: "The scheme did not open." })).toBeTruthy();
    expect(api.calls.filter((call) => call.url.includes("/questionsets/scheme/66"))).toEqual([]);
    expect(screen.getAllByText(/Pasted text/).length).toBeGreaterThan(0);
    expect(screen.getByRole("group", { name: "Open scheme" }).textContent).toContain("55");
  });

  it("does not open a scheme over a submission", async () => {
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))]]);
    await start(api);
    await openByHand();
    await addSubmission();
    send("Open the marine scheme");
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^A submission is open\./ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  it("does not open a scheme over a loaded bundle", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Open the marine scheme");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
    const files = [new File(["{}"], "manifest.json", { type: "application/json" })];
    fireEvent.change(await panel().findByLabelText("Bundle files"), { target: { files } });
    callOpen(replies, 66);
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^A bundle is loaded\./ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  it("does not open a scheme over a loaded endorsement file", async () => {
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 66 }))]]);
    await start(api);
    await openByHand();
    fireEvent.click(screen.getByRole("button", { name: "Load endorsements" }));
    fireEvent.change(await panel().findByLabelText("Endorsement file"), { target: { files: [new File(["# Endorsements"], "synthetic.md", { type: "text/markdown" })] } });
    send("Open the marine scheme");
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^An endorsement file is loaded\./ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  it("does not open another scheme over an open case", async () => {
    const { replies, handler } = held();
    const api = server([handler], CASE_ROUTES);
    await start(api);
    await openByHand();
    send("Open the marine scheme");
    await waitFor(() => expect(replies).toHaveLength(1));
    await openCase();
    callOpen(replies, 66);
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: /^A case is open\./ })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${DEV}/schemes/66`)).toBe(false);
  });

  it("cancels the open of a scheme when the person stops the turn", async () => {
    const wait = deferred<Response>();
    const api = server([[done(OPEN)]], { [`${DEV}/questionsets/scheme/55/published`]: () => wait.promise });
    await start(api);
    send("Open it");
    await waitFor(() => expect(api.calls.some((call) => call.url === `${DEV}/questionsets/scheme/55/published`)).toBe(true));
    fireEvent.click(button("Stop") as HTMLButtonElement);
    await act(async () => {
      wait.resolve(new Response(validRaw, { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(panel().queryByRole("heading", { name: /^Proposal 1/ })).toBeNull();
    expect(log().getByText(/^Assist stopped the open of the scheme/)).toBeTruthy();
    expect(chatCalls(api)).toHaveLength(1);
  });

  it("sends a typed yes beside an open scheme to the chat, and writes nothing", async () => {
    const api = server();
    await start(api);
    await openByHand();
    send("yes");
    await log().findByText("Made-up last reply.");
    expect(chatCalls(api)).toHaveLength(1);
    expect(writes(api)).toEqual([]);
  });

  it("does not take the place of a scheme that the person opened during the reply", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Open the marine scheme");
    await waitFor(() => expect(replies).toHaveLength(1));
    await openByHand();
    replies[0].send(done(callOf("c1", "open_scheme", { schemeId: 66 })));
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: "You opened a scheme during this reply, so the chat does not open another one." })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Open scheme" }).textContent).toContain("55");
  });

  it("does not open the open scheme again", async () => {
    const api = server([[done(callOf("c1", "open_scheme", { schemeId: 55 }))]]);
    await start(api);
    await openByHand();
    const reads = () => api.calls.filter((call) => call.url === `${DEV}/questionsets/scheme/55/saved`).length;
    const before = reads();
    send("Open it");
    await log().findByText("Made-up last reply.");
    expect(log().getByRole("button", { name: "Opened scheme 55" })).toBeTruthy();
    expect(reads()).toBe(before);
  });
});

// Slice 13 Task 16.
describe("a scheme change from the chat in a session that cannot write", () => {
  const typed = { changes: [{ op: "update-question", formName: "ShopName", field: "required", value: false }], model: "synthetic", durationMs: 5, issues: [] };

  it("drafts a proposal with no Confirm, and the chat keeps the draft", async () => {
    const live = "https://api.schemeserve.com";
    const other = () => reply(done(callOf("c1", "open_scheme", { schemeId: 66 })));
    const api = server([[done(callOf("c0", "propose_scheme_change"))], [say("A made-up draft."), done()], other, () => reply(say("Made-up answer."), done()), other], {
      [`${live}/schemes/66`]: () => json(200, scheme(66)),
      [`${live}/questionsets/scheme/66/saved`]: () => new Response(validRaw, { status: 200 }),
      [ACT_URL]: () => json(200, typed),
      [SESSION_URL]: () => json(200, { mode: "local" }),
      [`${live}/auth/token`]: () => tokenResponse(),
      [`${live}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
      [`${live}/schemes/`]: () => json(200, page([scheme(55)])),
      [`${live}/schemes/55`]: () => json(200, scheme(55)),
      [`${live}/questionsets/scheme/55/saved`]: () => new Response(validRaw, { status: 200 }),
    });
    // The data choice belongs to a user of one environment (slice 13 Task 14).
    localStorage.setItem("ss-assist.chat-data", storedChoice("real", "live/7/42"));
    render(<App fetch={api.fetch} page={{ cookie: "", hostname: "localhost" }} />);
    fireEvent.click(await screen.findByRole("radio", { name: /live/i }));
    fireEvent.change(screen.getByLabelText("User name"), { target: { value: "test.person" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "made-up" } });
    fireEvent.change(screen.getByLabelText("Account id"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign in to live/ }));
    await screen.findByText("Test Person");
    await openByHand();
    send("Make the shop name optional.");
    await panel().findByRole("heading", { name: /^Proposal 2/ });
    await log().findByText("A made-up draft.");
    await idle();
    expect(messagesOf(chatCalls(api)[1]).at(-1)?.content).toContain("no Confirm in this session");
    expect(panel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(writes(api).filter((call) => !call.url.endsWith("/auth/token"))).toEqual([]);

    send("Open the marine scheme");
    await log().findByText("Made-up answer.");
    expect(log().getByRole("button", { name: OPEN_PROPOSAL })).toBeTruthy();
    expect(api.calls.some((call) => call.url === `${live}/schemes/66`)).toBe(false);
    expect(panel().getByRole("heading", { name: /^Proposal 2/ })).toBeTruthy();

    // Start clears the draft, as the text says. The chat then opens the scheme.
    await idle();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    send("Open the marine scheme");
    expect(await panel().findByRole("heading", { name: /Open Synthetic marine/ })).toBeTruthy();
  });
});

describe("a turn that must not go on", () => {
  it("stops when the workspace closes, and writes nothing after it", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    const view = await start(api);
    send("Go");
    await waitFor(() => expect(replies).toHaveLength(1));
    const errors = vi.spyOn(console, "error");
    view.unmount();
    expect(replies[0].closed()).toBe(true);
    const before = api.calls.length;
    replies[0].send(done(FIND));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chatCalls(api)).toHaveLength(1);
    expect(api.calls.slice(before).filter((call) => call.url.startsWith(DEV))).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("ends the session when SchemeServe ends it during a tool call", async () => {
    const api = server([[done(FIND)]], { [`${DEV}/schemes/`]: () => json(401, {}) });
    await start(api);
    send(REQUEST);
    expect(await screen.findByText(/Your SchemeServe session has ended/)).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chatCalls(api)).toHaveLength(1);
  });

  it("stops at New conversation, removes the old messages, and sends none of them again", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    expect(button("New conversation")).toBeNull();
    send("Private old text");
    await waitFor(() => expect(replies).toHaveLength(1));
    replies[0].send(say("Old reply"));
    await log().findByText("Old reply");
    const fresh = button("New conversation") as HTMLButtonElement;
    fresh.focus();
    fireEvent.click(fresh);
    // Slice 19 Task 21: the first button keeps the conversation, and so does Escape.
    const question = () => screen.queryByRole("alertdialog");
    expect(question()?.textContent).toContain("The reply that runs now stops.");
    expect(document.activeElement).toBe(button("Stay here"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(question()).toBeNull();
    expect(replies[0].closed()).toBe(false);
    expect(log().getByText("Old reply")).toBeTruthy();
    expect(document.activeElement).toBe(fresh);
    startNewConversation();
    expect(replies[0].closed()).toBe(true);
    expect(log().queryByText("Private old text")).toBeNull();
    expect(log().queryByText("Old reply")).toBeNull();
    expect(document.activeElement).toBe(composer());
    send("New text");
    await log().findByText("Made-up last reply.");
    expect(messagesOf(chatCalls(api)[1])).toEqual([{ role: "user", content: "New text" }]);
    expect(log().queryByText("Old reply")).toBeNull();
  });
});

describe("a new sign-in", () => {
  it("ends the turn of the old session, and shows nothing of it", async () => {
    const { replies, handler } = held();
    const api = server([handler], { [SESSION_URL]: () => json(200, { mode: "local" }), [`${DEV}/auth/token`]: () => tokenResponse(), [`${DEV}/auth/refresh`]: () => json(401, {}) });
    render(<App fetch={api.fetch} page={{ cookie: "", hostname: "localhost" }} />);
    fireEvent.change(await screen.findByLabelText("User name"), { target: { value: "test.person" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "made-up" } });
    fireEvent.change(screen.getByLabelText("Account id"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Test Person");
    send("Private old text");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Sign out/ }));
    await waitFor(() => expect(replies[0].closed()).toBe(true));
    replies[0].send(say("Late words"), done(FIND));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Late words")).toBeNull();
    expect(screen.queryByText("Private old text")).toBeNull();
    expect(chatCalls(api)).toHaveLength(1);
  });
});

describe("the page with no chat flag", () => {
  it("sends nothing with no scheme, and shows no control of the chat", async () => {
    off();
    const api = server();
    await start(api);
    send("Hello");
    expect(screen.getByText("Open a scheme or a case first.")).toBeTruthy();
    expect(api.calls.some((call) => call.url === ACT_URL)).toBe(false);
    expect(chatCalls(api)).toEqual([]);
    expect(screen.queryByTestId("chat-status")).toBeNull();
    expect(button("New conversation")).toBeNull();
    expect(screen.getByText("Replies point to a proposal. Only its Confirm button writes.")).toBeTruthy();
  });
});
