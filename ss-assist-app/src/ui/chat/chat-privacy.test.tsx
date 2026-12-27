// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, openReply, reply, say, storedChoice, turnChatOn, type OpenReply } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { CHAT_TOOLS } from "../../domain/chat/registry";
import { readChatRequest, type ChatTurnMessage } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";

// "Hide personal data" in the whole app (slice 13 Task 12). All people, addresses, and schemes are made up.

const CHAT_URL = "/apps/assist/api/chat";
const DEV = "https://api.dev.schemeserve.com";
const DATA = "ss-assist.chat-data";
const HIDE_NOT_DONE = "Assist could not hide the personal data, so it sent nothing to the model. Start a new conversation.";

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
const MARINE = { ...SCHEME, schemeId: 66, name: "Synthetic marine" };
const CASE_ROW = { caseRecordId: 790001, caseId: 620001, schemeId: 55, clientId: 5, status: "Quotation", type: "First Premium", masterAccountId: 7 };
const OTHER_ROW = { ...CASE_ROW, caseRecordId: 790002, caseId: 620002 };
const RECORD = { ...CASE_ROW, lcid: 2057, questionSetId: 9, caseRecordRiskGroups: [], tags: [], agentId: 6, schemeSiteId: 1, referred: false, totalPremium: 120, inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00" };
const SET = setWithPages([question("Born", "Client.DOB"), question("Site", "Address"), question("Premises", "Address"), question("Rows", "TableControl", [column("Code", "Postcode")])]);
const ANSWERS = [
  { questionId: 1, questionName: "Born", value: "1 February 1980", questionType: "Client.DOB" },
  { questionId: 2, questionName: "Site_AddressLine1", value: "9 Sample Close", questionType: "Address" },
];
const PRIVATE = /priya|exampleton|1980|sample close|1632960123/i;

type Next = ChatEvent[] | ((init: RequestInit) => Response);

const PRIYA = { clientId: 5, name: "Mrs Priya Exampleton", title: "Mrs", firstname: "Priya", surname: "Exampleton", phoneNo: "1632960123" };
type CaseReads = { answers?: () => Response | Promise<Response>; client?: () => Response | Promise<Response>; set?: () => Response | Promise<Response> };

function server(replies: Next[] = [], reads: CaseReads = {}) {
  let n = 0;
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const path = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === `${DEV}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
    if (path === `${DEV}/schemes/`) return json(200, page([MARINE]));
    if (path === `${DEV}/schemes/55`) return json(200, SCHEME);
    if (path === `${DEV}/schemes/66`) return json(200, MARINE);
    if (path === `${DEV}/datalookups/`) return json(200, page([]));
    if (path.startsWith(`${DEV}/questionsets/scheme/`)) return reads.set ? reads.set() : json(200, SET);
    if (path === `${DEV}/cases/caserecords/`) return json(200, page([parsed.search.includes("620002") ? OTHER_ROW : CASE_ROW]));
    if (path === `${DEV}/cases/caserecords/790002`) return json(200, { ...RECORD, ...OTHER_ROW });
    if (path === `${DEV}/cases/caserecords/790001`) return json(200, RECORD);
    if (path === `${DEV}/cases/caserecords/790001/answers`) return reads.answers ? reads.answers() : json(200, ANSWERS);
    if (path === `${DEV}/clients/5`) return reads.client ? reads.client() : json(200, PRIYA);
    if (path === CHAT_URL) {
      const next = replies[n];
      n += 1;
      if (next === undefined) return reply(say(`Made-up reply ${n}.`), done());
      return typeof next === "function" ? next(init) : reply(...next);
    }
    return json(404, { error: "not_found" });
  });
}

function held() {
  const replies: OpenReply[] = [];
  return { replies, handler: (init: RequestInit) => (replies.push(openReply(init.signal)), replies[replies.length - 1].response) };
}

async function start(api: FakeFetch) {
  const view = render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return view;
}

const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string) => fireEvent.click(button(name) as HTMLButtonElement);
const pick = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const log = () => within(screen.getByRole("log", { name: "Messages" }));
const idle = () => waitFor(() => expect(button("Stop")).toBeNull());
const texts = (api: FakeFetch) => api.calls.filter((call) => call.url === CHAT_URL).map((call) => String(call.init.body));
const messages = (api: FakeFetch, at: number) => (JSON.parse(texts(api)[at]) as { messages: ChatTurnMessage[] }).messages;
// The messages without the statements of the page on its open scheme.
const talk = (api: FakeFetch, at: number) =>
  messages(api, at).filter((message) => (message.role === "tool" ? !message.callId.startsWith("page-") : message.role === "user" || !message.calls?.some((call) => call.id.startsWith("page-"))));
const searches = (api: FakeFetch) => api.calls.filter((call) => call.url.startsWith(`${DEV}/schemes/?`)).map((call) => decodeURIComponent(call.url));
const same = (id: string, text = "Synthetic") => [done(callOf(id, "find_scheme", { text }))];

function send(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
}

async function openCase(id = 620001) {
  const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
  press("Open or find");
  fireEvent.click(await panel().findByRole("button", { name: "Case id" }));
  fireEvent.change(panel().getByLabelText("Case id"), { target: { value: String(id) } });
  fireEvent.click(panel().getByRole("button", { name: "Open case" }));
  await panel().findByRole("heading", { name: `Case ${id}: no proposal open` });
}

// Until Task 14, the composer does not send to the chat while a case is open. So the person opens a case, and then a scheme
// of another case. The case closes, and the conversation still hides its values.
async function visitCase(marine = "Synthetic marine") {
  await openCase();
  press("Open or find");
  fireEvent.click(await screen.findByRole("button", { name: "Change scheme" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${marine}, id 66` }));
  await screen.findByRole("heading", { name: new RegExp(`Open ${marine}`) });
  await waitFor(() => expect(button("Personal data: hidden") ?? button("Personal data: real data")).toBeTruthy());
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(DATA, storedChoice("hide"));
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a conversation with Hide personal data", () => {
  it("hides the values of a case that the person opened, and shows the real values to the person", async () => {
    const api = server([
      [say("**[Client na"), say("me 1]** was born on [Client date of birth 1]."), done()],
      [say("Next."), done()],
    ]);
    await start(api);
    await visitCase();
    send("When was PRIYA EXAMPLETON of 9 Sample Close born? 01/02/1980?");
    const name = await log().findByText("Priya Exampleton");
    expect(name.tagName).toBe("STRONG");
    expect(name.closest("p")?.textContent).toBe("Priya Exampleton was born on 1 February 1980.");
    expect(log().getByText(/When was PRIYA EXAMPLETON/)).toBeTruthy();
    await idle();
    send("Write to a.person@example.com and call 07700 900123");
    await log().findByText("Next.");
    for (const text of texts(api)) {
      expect(text).not.toMatch(PRIVATE);
      expect(readChatRequest(JSON.parse(text))).toMatchObject({ ok: true });
    }
    expect(talk(api, 1).map((message) => message.content)).toEqual([
      "When was [Client name 1] of [Address 1] born? [Client date of birth 1]?",
      "**[Client name 1]** was born on [Client date of birth 1].",
      "Write to [Email 1] and call [Phone 1]",
    ]);
  });

  // The repetition goes back one time only. The place of the cut must not take a part of a value or of a label.
  it.each([
    ["a postcode", "The code YY1 4QT is wrong. ", "The code ZZ9 4QT is wrong. ", "The code [Postcode 1] is wrong. The code [Postcode 2]", /ZZ9|4QT/],
    ["a phone number", "The phone is 01632 960999, and I check it. Phone 960123, and I check it. ", "The phone is 01632 960123, and I check it. ", "The phone is [Phone 1], and I check it. Phone 960123, and I check it. The phone is [Phone 2]", /01632/],
    ["a text in the form of a label", "[Note author 2] asks. ", "[Note author 1] asks. ", "[Quoted text 1] asks. [Quoted text 2]", /Note author/],
  ])("sends no part of %s of a reply that repeated itself", async (_, before, block, expected, never) => {
    const api = server([[say(before), say(block.repeat(150)), { type: "error", error: "repeated", message: "Synthetic." }]]);
    await start(api);
    send("Go");
    await log().findByText(/^The model repeated itself/);
    await idle();
    send("Next");
    await log().findByText("Made-up reply 2.");
    expect(texts(api)[1]).not.toMatch(never);
    expect(talk(api, 1)).toEqual([{ role: "user", content: "Go" }, { role: "assistant", content: expected }, { role: "user", content: "Next" }]);
    expect(readChatRequest(JSON.parse(texts(api)[1]))).toMatchObject({ ok: true });
  });

  // Slice 13 Task 23.
  it("drops a draft of a report about a case when another case opens", async () => {
    const draft = { wanted: "Read the case.", happened: "The chat did not find [Client name 1].", expected: "The client." };
    const api = server([[done(callOf("c1", "report_problem", draft))], [say("The report is open."), done()]]);
    await start(api);
    await openCase();
    await waitFor(() => expect(button("Personal data: hidden")).toBeTruthy());
    send("The chat did not find Priya Exampleton. Report it.");
    await log().findByText("The report is open.");
    await idle();
    const happened = () => (screen.getByLabelText("What happened") as HTMLTextAreaElement).value;
    expect(happened()).toBe("The chat did not find Priya Exampleton.");
    await openCase(620002);
    expect(happened()).toBe("");
  });

  it("runs a search in the browser with the real value, and gives the result with labels to the model", async () => {
    const api = server([[done(callOf("c1", "search_scheme", { text: "[Client last name 1]" }))]]);
    await start(api);
    await visitCase();
    send("Is Exampleton in the scheme?");
    await log().findByText("Made-up reply 2.");
    expect(texts(api).join()).not.toMatch(PRIVATE);
    expect(api.calls.filter((call) => call.url.startsWith(DEV)).map((call) => call.url).join()).not.toMatch(PRIVATE);
    const line = log().getByRole("button", { name: /^Found / });
    fireEvent.click(line);
    const details = document.getElementById(line.getAttribute("aria-controls") ?? "");
    expect(details?.textContent).toContain("Exampleton");
    expect(details?.textContent).toContain("The request of the model, with the real values:");
    expect(details?.textContent).toContain("Given to the model, with a label for each value that code found:");
  });

  // SchemeServe keeps the address of a request in its log.
  it.each<[string, unknown]>([
    ["find_scheme", { text: "[Client last name 1]" }],
    ["find_scheme", { text: "Cover of [Client name 1]" }],
    ["find_scheme", { text: "Exampleton" }],
    ["find_scheme", { text: "[Client phone 1]" }],
    ["open_scheme", { schemeId: "[Client phone 1]" }],
    ["read_lookups", { lookupId: "[Client phone 1]" }],
  ])("puts no hidden value in the address of a request: %s %j", async (name, args) => {
    const api = server([[done(callOf("c1", name, args))]]);
    await start(api);
    await visitCase();
    const before = api.calls.length;
    send("Look for Priya Exampleton, then Exampleton, 1632960123");
    await log().findByText("Made-up reply 2.");
    const urls = api.calls.slice(before).map((call) => decodeURIComponent(call.url)).filter((url) => url.startsWith(DEV));
    expect(urls).toEqual([]);
    expect(messages(api, 1).at(-1)?.content).toBe(
      "The call was refused. The arguments hold personal data, and they go into the address of a request, which SchemeServe keeps in its log. Use another text or an id, or ask the person to open the scheme.",
    );
    expect(log().getByRole("button", { name: "Not sent: a hidden personal value cannot go into the address of a request." })).toBeTruthy();
    expect(texts(api).join()).not.toMatch(PRIVATE);
  });

  it("still finds a scheme by a text with no hidden value", async () => {
    const api = server([same("c1", "Synthetic")]);
    await start(api);
    await visitCase();
    send("Find the marine scheme");
    await log().findByText("Made-up reply 2.");
    expect(searches(api).at(-1)).toContain("Synthetic");
  });

  it("refuses a call with a label that code did not give, and sends no search", async () => {
    const api = server([same("c1", "[Client name 9]")]);
    await start(api);
    send("Find it");
    await log().findByText("Made-up reply 2.");
    expect(searches(api)).toEqual([]);
    expect(log().getByRole("button", { name: "Refused a label that Assist does not know" })).toBeTruthy();
    expect(messages(api, 1).at(-1)?.content).toMatch(/^The call was refused\. The arguments hold a text such as \[Example name 1\] that Assist did not give\./);
  });

  it("does not turn a label that the person wrote into a real value", async () => {
    const api = server([[say("[Client name 1] and [Quoted text 1]"), done()]]);
    await start(api);
    await visitCase();
    send("What does [Client name 1] mean, Priya Exampleton?");
    expect(await log().findByText("Priya Exampleton and [Client name 1]")).toBeTruthy();
    expect(messages(api, 0)[0].content).toBe("What does [Quoted text 1] mean, [Client name 1]?");
  });

  it("forgets the labels at New conversation", async () => {
    const api = server();
    await start(api);
    send("a@example.com");
    await log().findByText("Made-up reply 1.");
    await idle();
    press("New conversation");
    send("b@example.com");
    await log().findByText("Made-up reply 2.");
    expect(messages(api, 1)).toEqual([{ role: "user", content: "[Email 1]" }]);
  });

  it("writes no value and no label to the storage, the console, or a usage event", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
    const api = server();
    await start(api);
    await visitCase();
    setItem.mockClear();
    send("Ask Priya Exampleton");
    await log().findByText("Made-up reply 1.");
    await idle();
    expect(setItem).not.toHaveBeenCalled();
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toMatch(/Priya|Client name/);
    const other = api.calls.filter((call) => call.url.startsWith("/") && call.url !== CHAT_URL).map((call) => String(call.init.body ?? ""));
    expect(other.join()).not.toMatch(/Priya|Client name/);
  });
});

describe("the scheme tools", () => {
  it("hides the open scheme that the page tells, and the result of each tool of the registry", async () => {
    // Each scheme read of this server holds the name of the client.
    const name = "Exampleton marine for Priya";
    const calls = CHAT_TOOLS.map((tool, n) => {
      const values: Record<string, unknown> = { text: "Exampleton", schemeId: 66, version: "saved", outcome: "clean" };
      return callOf(`c${n}`, tool.name, Object.fromEntries(((tool.schema.required ?? []) as string[]).map((field) => [field, values[field]])));
    });
    const base = server();
    let n = 0;
    const api = fakeFetch(async (url, init) => {
      if (url === CHAT_URL) return (n += 1) === 1 ? reply(done(...calls.slice(0, 5))) : n === 2 ? reply(done(...calls.slice(5, 10))) : n === 3 && calls.length > 10 ? reply(done(...calls.slice(10))) : reply(say("Made-up end."), done());
      const response = await base.fetch(url, init);
      return /\/(?:schemes|questionsets)\//.test(url) ? json(response.status, JSON.parse((await response.text()).replaceAll("Synthetic marine", name).replaceAll("Test only", name))) : response;
    });
    await start(api);
    await visitCase(name);
    send("Tell me all");
    await waitFor(() => expect(button("Continue") ?? log().queryByText("Made-up end.")).toBeTruthy(), { timeout: 5000 });
    if (button("Continue")) press("Continue");
    await log().findByText("Made-up end.");
    const sent = texts(api);
    expect(sent.join()).not.toMatch(PRIVATE);
    // The statement of the page on its open scheme.
    expect(messages(api, 0).at(-1)?.content).toContain('"name":"[Client last name 1] marine for [Client first name 1]"');
    const results = messages(api, sent.length - 1).filter((message) => message.role === "tool" && /^c\d/.test(message.callId));
    expect(results).toHaveLength(CHAT_TOOLS.length);
    expect(results.some((message) => message.content.includes("[Client last name 1]"))).toBe(true);
  });
});

describe("a change of the choice", () => {
  it("covers the whole conversation from the next message", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const api = server([[say("Priya Exampleton has a roof."), done()]]);
    await start(api);
    await visitCase();
    send("Tell me about Priya Exampleton");
    await log().findByText("Priya Exampleton has a roof.");
    await idle();
    expect(texts(api)[0]).toContain("Priya Exampleton");
    press("Personal data: real data");
    pick("Hide personal data");
    expect(button("Personal data: hidden")).toBeTruthy();
    send("Go on");
    await log().findByText("Made-up reply 2.");
    expect(texts(api)[1]).not.toMatch(PRIVATE);
    expect(talk(api, 1)).toHaveLength(3);
  });

  it("hides each later model call of the turn that runs", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Ask a@example.com");
    await waitFor(() => expect(replies).toHaveLength(1));
    press("Personal data: real data");
    pick("Hide personal data");
    act(() => replies[0].send(...same("c1")));
    await log().findByText("Made-up reply 2.");
    expect(texts(api)[0]).toContain("a@example.com");
    expect(texts(api)[1]).not.toContain("a@example.com");
  });

  it("hides the values of a case that opens while the turn runs", async () => {
    const { replies, handler } = held();
    const api = server([handler]);
    await start(api);
    send("Ask Priya Exampleton");
    await waitFor(() => expect(replies).toHaveLength(1));
    await openCase();
    act(() => replies[0].send(...same("c1")));
    await log().findByText("Made-up reply 2.");
    expect(messages(api, 1)[0].content).toBe("Ask [Client name 1]");
  });

  it("does not show real data to the model in the middle of a turn, also after Continue", async () => {
    const { replies, handler } = held();
    const api = server([handler, same("c2")]);
    await start(api);
    send("Ask a@example.com");
    await waitFor(() => expect(replies).toHaveLength(1));
    press("Personal data: hidden");
    pick("Use real data");
    act(() => replies[0].send(...same("c1")));
    await waitFor(() => expect(button("Continue")).toBeTruthy());
    press("Continue");
    await log().findByText("Made-up reply 3.");
    expect(texts(api).join()).not.toContain("a@example.com");
    await idle();
    send("Next");
    await log().findByText("Made-up reply 4.");
    expect(texts(api)[3]).toContain("a@example.com");
    // The history has the real values, so after a change to real data no request has a label.
    expect(texts(api).map((text) => (JSON.parse(text) as { hasLabels: boolean }).hasLabels)).toEqual([true, true, true, false]);
    expect(texts(api)[2]).toMatch(/\[Email \d+\]/);
    expect(texts(api)[3]).not.toMatch(/\[Email \d+\]/);
  });
});

describe("a hiding that fails", () => {
  it("sends nothing, and says so", async () => {
    const api = server();
    await start(api);
    const broken = vi.spyOn(String.prototype, "matchAll").mockImplementation(() => {
      throw new Error("made-up failure");
    });
    send("Ask Client Priya Exampleton");
    expect(await log().findByText(HIDE_NOT_DONE)).toBeTruthy();
    expect(broken).toHaveBeenCalled();
    broken.mockRestore();
    expect(texts(api)).toEqual([]);
  });
});

describe("a case that Assist did not read", () => {
  const notRead = (more = "") => `Assist sent nothing to the model. It could not read all of case 620001, so it cannot hide the personal data of that case. Open the case again, or choose "Use real data" and send a new message.${more}`;
  const NEW = ' You can also start a new conversation.';
  const failed = () => json(500, { error: "made-up" });

  it.each<[string, CaseReads]>([
    ["answers", { answers: failed }],
    ["client", { client: failed }],
  ])("sends nothing when the read of the %s failed, until the person starts a new conversation", async (_name, reads) => {
    const api = server([], reads);
    await start(api);
    await visitCase();
    send("Ask Priya Exampleton of 9 Sample Close");
    expect(await log().findByText(notRead(NEW))).toBeTruthy();
    await idle();
    expect(texts(api)).toEqual([]);
    press("New conversation");
    send("Hello");
    await log().findByText("Made-up reply 1.");
    expect(talk(api, 0)).toEqual([{ role: "user", content: "Hello" }]);
  });

  it("sends after the person opens the case again, with the values hidden", async () => {
    let reads = 0;
    const api = server([], { answers: () => (reads++ === 0 ? failed() : json(200, ANSWERS)) });
    await start(api);
    await visitCase();
    send("Ask Priya Exampleton");
    await log().findByText(notRead(NEW));
    await idle();
    await visitCase();
    send("Go on");
    await log().findByText("Made-up reply 1.");
    expect(texts(api)[0]).not.toMatch(PRIVATE);
  });

  it("sends real data after the person chooses it", async () => {
    const api = server([], { client: failed });
    await start(api);
    await visitCase();
    press("Personal data: hidden");
    pick("Use real data");
    send("Ask Priya Exampleton");
    await log().findByText("Made-up reply 1.");
    expect(texts(api)[0]).toContain("Priya Exampleton");
  });

  it("stops a turn that runs when a case opens and its answers are not read", async () => {
    const { replies, handler } = held();
    const api = server([handler], { answers: failed });
    await start(api);
    send("Ask Priya");
    await waitFor(() => expect(replies).toHaveLength(1));
    await openCase();
    act(() => replies[0].send(...same("c1")));
    expect(await log().findByText(notRead())).toBeTruthy();
    expect(texts(api)).toHaveLength(1);
  });

  it("stops a turn that runs while Assist still reads the case", async () => {
    const { replies, handler } = held();
    const api = server([handler], { answers: () => new Promise<Response>(() => {}) });
    await start(api);
    send("Ask Priya");
    await waitFor(() => expect(replies).toHaveLength(1));
    press("Open or find");
    fireEvent.click(await screen.findByRole("button", { name: "Case id" }));
    fireEvent.change(screen.getByLabelText("Case id"), { target: { value: "620001" } });
    fireEvent.click(screen.getByRole("button", { name: "Open case" }));
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith("/790001/answers"))).toBe(true));
    act(() => replies[0].send(...same("c1")));
    expect(await log().findByText("Assist sent nothing to the model, because it still reads case 620001. Wait until the case is open. Then send the message again.")).toBeTruthy();
    expect(texts(api)).toHaveLength(1);
  });

  // Code finds this address by the question set, so it does not know it while the case is not read.
  const NOT_CHECKED =
    "The call was refused. Its arguments go into the address of a request, which SchemeServe keeps in its log, and Assist cannot check them for personal data. If you still need it, make a new call with a text or an id that is not personal data.";
  const PREMISES = [...ANSWERS, { questionId: 3, questionName: "Premises", value: "7 Hidden Row" }];
  const inAddress = (api: FakeFetch) => api.calls.map((call) => decodeURIComponent(call.url)).filter((url) => url.startsWith(DEV) && url.replaceAll("+", " ").includes("Hidden Row"));

  it("puts no value in the address of a request after a pause in which a case opened and its question set was not read", async () => {
    const calls = Array.from({ length: 21 }, (_, index) => callOf(`c${index}`, "find_scheme", { text: index === 20 ? "7 Hidden Row" : `word${index}` }));
    const api = server([[done(...calls)]], { set: failed, answers: () => json(200, PREMISES) });
    await start(api);
    send("Find a scheme for 7 Hidden Row");
    await waitFor(() => expect(button("Continue")).toBeTruthy());
    expect(searches(api)).toHaveLength(20);
    await openCase();
    press("Continue");
    expect(await log().findByText(notRead())).toBeTruthy();
    expect(inAddress(api)).toEqual([]);
    expect(log().getByRole("button", { name: "Not sent: Assist could not check the address of a request for personal data." })).toBeTruthy();
    expect(texts(api)).toHaveLength(1);
  }, 15_000);

  it("puts no value in the address of a request while Assist still reads the case, and tells the model why", async () => {
    const { replies, handler } = held();
    let give = (_response: Response) => {};
    const api = server([handler], { answers: () => new Promise<Response>((resolve) => (give = resolve)) });
    await start(api);
    send("Find a scheme for 7 Hidden Row");
    await waitFor(() => expect(replies).toHaveLength(1));
    press("Open or find");
    fireEvent.click(await screen.findByRole("button", { name: "Case id" }));
    fireEvent.change(screen.getByLabelText("Case id"), { target: { value: "620001" } });
    fireEvent.click(screen.getByRole("button", { name: "Open case" }));
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith("/790001/answers"))).toBe(true));
    act(() => replies[0].send(...same("c1", "7 Hidden Row")));
    expect(await log().findByText(/^Assist sent nothing to the model, because it still reads case 620001\./)).toBeTruthy();
    expect(inAddress(api)).toEqual([]);
    await act(async () => give(json(200, PREMISES)));
    await screen.findByRole("heading", { name: "Case 620001: no proposal open" });
    send("Go on");
    await log().findByText("Made-up reply 2.");
    expect(messages(api, 1).find((message) => message.role === "tool" && message.callId === "c1")?.content).toBe(NOT_CHECKED);
    expect(texts(api)[1]).not.toMatch(/Hidden Row/);
  }, 15_000);

  it("hides the first name and the last name of the client record, also when its name is a company", async () => {
    const api = server([], { client: () => json(200, { clientId: 5, name: "Quill Bakes Ltd", title: "Ms", firstname: "Odile", surname: "Fakenham" }) });
    await start(api);
    await visitCase();
    send("does fakenham or odile own quill bakes?");
    await log().findByText("Made-up reply 1.");
    expect(messages(api, 0)[0].content).toBe("does [Client last name 1] or [Client first name 1] own [Client company 1]?");
  });
});
