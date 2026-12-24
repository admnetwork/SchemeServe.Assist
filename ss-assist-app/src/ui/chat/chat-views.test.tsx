// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
import { dataOf, noteOf, rawRule } from "../../../test/chat-reads";
import { deferred, fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { ChatTurnMessage } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";

// The view and work tools of the chat in the whole app (slice 13 Task 15). All people, cases, schemes, and texts are made up.
// Many steps in one app take some seconds on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

const CHAT_URL = "/apps/assist/api/chat";
const page = (items: unknown[], total = items.length) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: total, items });
const SCHEME = { schemeId: 40055, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [41, 42] };
const rowOf = (caseId: number) => ({ caseRecordId: caseId + 1, caseId, schemeId: 40055, clientId: 5, status: "Quotation", type: "First Premium", masterAccountId: 7, referred: false, totalPremium: 120, inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", createdDate: "2025-12-01T00:00:00", caseRecordRiskGroups: [], tags: [] });
const recordOf = (caseId: number) => ({ ...rowOf(caseId), lcid: 2057, questionSetId: 9, agentId: 6, schemeSiteId: 1 });
const SET = (text: string) => {
  const set = setWithPages([{ ...question("RoofType"), text }]);
  return { ...set, schemeId: 40055 };
};
const PRIYA = { clientId: 5, name: "Mrs Priya Exampleton", title: "Mrs", firstname: "Priya", surname: "Exampleton", address1: "4 Quillet Lane", townCity: "Fakeham", postcode: "ZZ1 1ZZ", badClient: false, badClientReason: null, clientRef: "SYN-0005", schemeSiteId: 1, agentId: 6 };
const roof = (value: string) => [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: value }];
const RULES = [
  rawRule(101, roof("Thatched"), [{ type: "Refer", values: { AuthLevel: "2", Reason: "Made-up reason" } }], { schemeId: 40055 }),
  rawRule(102, roof("Slate"), [{ type: "Refer" }], { schemeId: 40055, insurerId: 41 }),
  rawRule(103, roof("Slate"), [{ type: "Refer" }], { schemeId: 40055, insurerId: 42, caseRecordStatus: "On Cover" }),
];

type Extra = Record<string, (init: RequestInit, url: URL) => Response | Promise<Response>>;

function server(replies: ChatEvent[][], extra: Extra = {}) {
  let n = 0;
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const path = parsed.pathname;
    if (extra[path]) return extra[path](init, parsed);
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/") return json(200, page([]));
    if (path === "/questionsets/scheme/40055/saved") return json(200, SET("What is the new roof made of?"));
    if (path === "/questionsets/scheme/40055/published") return json(200, SET("What is the roof made of?"));
    if (path === "/questionsets/77") return json(200, { ...SET("What roof?"), schemeId: 40055, questionSetId: 77 });
    if (path === "/rules/") return json(200, RULES);
    if (path === "/insurers/41") return json(200, { insurerId: 41, name: "Synthetic Mutual" });
    if (path === "/insurers/42") return json(200, { insurerId: 42, name: "Example Re" });
    if (path === "/endorsements/" || path === "/documenttemplates/") return json(200, page([]));
    if (path === "/clients/") return json(200, page([PRIYA], 1));
    if (path === "/clients/5") return json(200, PRIYA);
    if (path === "/cases/caserecords/") return json(200, page([rowOf(620001)], url.includes("Cases=") || url.includes("CaseId") ? 1 : 240));
    const record = /^\/cases\/caserecords\/(\d+)$/.exec(path);
    if (record) return json(200, recordOf(Number(record[1]) - 1));
    if (path.endsWith("/history")) return json(200, page([rowOf(620001)]));
    if (path.endsWith("/answers")) return json(200, [{ questionName: "RoofType", value: "Thatched" }]);
    if (path.endsWith("/matrix")) return json(200, { caseRecordId: 620002, riskGroups: [], commissions: [] });
    if (path.endsWith("/endorsements")) return json(200, page([]));
    if (path === CHAT_URL) {
      const next = replies[n];
      n += 1;
      return next === undefined ? reply(say(`Made-up reply ${n}.`), done()) : reply(...next);
    }
    return json(404, { error: "not_found" });
  });
}

async function start(api: FakeFetch) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
}
const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string | RegExp) => fireEvent.click(button(name) as HTMLButtonElement);
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const log = () => screen.getByRole("log", { name: "Messages" });
const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const ask = (id: string, name: string, args: unknown = {}): ChatEvent[] => [done(callOf(id, name, args))];
const messages = (api: FakeFetch) => (JSON.parse(String(api.calls.filter((call) => call.url === CHAT_URL).at(-1)?.init.body)) as { messages: ChatTurnMessage[] }).messages;
const resultOf = (api: FakeFetch, id: string) => messages(api).find((message) => message.role === "tool" && message.callId === id)?.content ?? "";
const writes = (api: FakeFetch) => api.calls.filter(({ url, init }) => url.startsWith("https:") && (init.method ?? "GET") !== "GET" && !url.includes("/logs/"));

async function send(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(button("Stop")).not.toBeNull());
  await waitFor(() => expect(button("Stop")).toBeNull(), { timeout: 8_000 });
}

async function openScheme() {
  press("Open or find");
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
}

async function openCase() {
  press("Open or find");
  fireEvent.click(await panel().findByRole("button", { name: "Case id" }));
  fireEvent.change(panel().getByLabelText("Case id"), { target: { value: "620001" } });
  fireEvent.click(panel().getByRole("button", { name: "Open case" }));
  await panel().findByRole("heading", { name: "Case 620001: no proposal open" });
  await waitFor(() => expect(button(/^Can see: scheme/)).not.toBeNull());
}
const canSee = () => button(/^Can see: /)?.textContent;
function share(name: string) {
  press(/^Can see: /);
  fireEvent.click(screen.getByRole("checkbox", { name }));
}

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the rules view", () => {
  it("opens with the filter beside the reply, each control stays editable, and the message box keeps the focus", async () => {
    const api = server([ask("c1", "show_rules", { insurer: 41 }), [say("It shows one rule."), done()]]);
    await start(api);
    await openScheme();
    composer().focus();
    await send("Show the rules of Mutual");
    expect(panel().getByRole("heading", { name: "Rules of Synthetic cargo: no proposal open" })).toBeTruthy();
    const insurer = panel().getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement;
    expect(insurer.selectedOptions[0].textContent).toBe("Synthetic Mutual");
    expect(dataOf(resultOf(api, "c1"))).toMatchObject({ shown: 1, total: 3, filters: { insurer: 41 }, choices: { statuses: ["Quotation", "On Cover"] } });
    expect(log().textContent).toContain("The rules view shows 1 of 3 rules");
    // The tool line says it. The view adds no line of its own.
    expect(log().textContent).not.toContain("I read 3 rules");
    expect(document.activeElement).toBe(composer());
    // The chat opened the view, so the next message goes to the chat too.
    await send("How many are there?");
    expect(messages(api).some(({ role, content }) => role === "user" && content === "How many are there?")).toBe(true);
    fireEvent.change(insurer, { target: { value: "=42" } });
    expect((panel().getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement).selectedOptions[0].textContent).toBe("Example Re");
    expect(writes(api)).toEqual([]);
  });

  it("refuses an insurer that is not on the scheme, opens a rule with no change of the focus, and compares two insurers", async () => {
    const api = server([ask("c1", "show_rules", { insurer: 99 }), ask("c2", "show_rule", { ruleId: 103 }), ask("c3", "compare_insurers", { left: 41, right: 42 })]);
    await start(api);
    await openScheme();
    composer().focus();
    await send("Look at the rules");
    expect(resultOf(api, "c1")).toContain("names an insurer that is not on this scheme");
    expect(resultOf(api, "c2")).toContain("The page shows the rule");
    expect(dataOf<{ rows: { ruleIds: number[] }[] }>(resultOf(api, "c3")).rows.flatMap(({ ruleIds }) => ruleIds).sort()).toEqual([102, 103]);
    expect(panel().getByText("Compare Synthetic Mutual and Example Re")).toBeTruthy();
    expect(document.activeElement).toBe(composer());
  });
});

describe("the rule test", () => {
  it("needs the case, then tests it on the Test tab", async () => {
    const api = server([ask("c1", "test_rules"), [say("Turn it on."), done()], ask("c2", "test_rules", { insurer: 41 })]);
    await start(api);
    await openCase();
    await send("Test the rules");
    expect(resultOf(api, "c1")).toContain('Ask the person to turn on "Open case"');
    share("Open case");
    await send("It is on now");
    expect(dataOf(resultOf(api, "c2"))).toMatchObject({ caseId: 620001, status: "Quotation", insurer: "Synthetic Mutual", fired: [{ ruleId: 101, actions: ["Refer"] }], refused: null });
    expect(panel().getByRole("tab", { name: "Test on a case" }).getAttribute("aria-selected")).toBe("true");
    expect(writes(api)).toEqual([]);
  });
});

describe("the compare of two versions", () => {
  const VERSIONS: Extra = {
    "/questionsets/scheme/40055": () => json(200, [{ questionSetId: 77, createdBy: "a.person", createdDate: "2026-01-02T10:00:00" }]),
    "/questionsets/scheme/40055/versions": () => json(200, [{ questionSetId: 77, createdBy: "a.person", createdDate: "2026-01-02T10:00:00" }]),
  };

  it("shows the two versions in the controls, and gives the changes with no user name", async () => {
    const api = server([ask("c1", "compare_versions", { from: "saved", to: "published" })], VERSIONS);
    await start(api);
    await openScheme();
    composer().focus();
    await send("What changed?");
    expect((panel().getByLabelText("From") as HTMLSelectElement).value).toBe("saved");
    expect((panel().getByLabelText("To") as HTMLSelectElement).value).toBe("published");
    expect(dataOf<{ changes: unknown[] }>(resultOf(api, "c1")).changes).toHaveLength(1);
    expect(resultOf(api, "c1")).toContain("What is the roof made of?");
    expect(resultOf(api, "c1")).not.toContain("a.person");
    expect(document.activeElement).toBe(composer());
    fireEvent.change(panel().getByLabelText("From"), { target: { value: "published" } });
    expect((panel().getByLabelText("From") as HTMLSelectElement).value).toBe("published");
  });
});

describe("the case lists", () => {
  it("shows the cases to the person, and gives the model the counts only", async () => {
    const api = server([ask("c1", "list_cases", { statuses: ["Quotation"] })]);
    await start(api);
    await openScheme();
    await send("List the quotes");
    expect(dataOf(resultOf(api, "c1"))).toEqual({ scheme: { schemeId: 40055, name: "Synthetic cargo", version: "saved" }, shown: 1, total: 240 });
    expect(noteOf(resultOf(api, "c1"))).toContain("1 of 240");
    expect(resultOf(api, "c1")).not.toContain("620001");
    expect(panel().getAllByText(/620001/).length).toBeGreaterThan(0);
    expect(log().textContent).toContain("Listed the cases of the scheme: the page shows 1 of 240");
  });

  it("searches the clients, names the search in the tool line, and gives no name back", async () => {
    const api = server([ask("c1", "search_clients", { text: "Exampleton" })]);
    await start(api);
    await send("Find the client Exampleton");
    expect(panel().getAllByText(/Priya Exampleton/).length).toBeGreaterThan(0);
    expect(resultOf(api, "c1")).not.toMatch(/priya/i);
    expect(log().textContent).toContain("Searched the clients for “Exampleton”: the page shows 1 of 1");
  });

  it("sends no search of clients with hidden personal data", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    const api = server([ask("c1", "search_clients", { text: "Exampleton" })]);
    await start(api);
    await send("Find that client");
    expect(resultOf(api, "c1")).toContain('"Hide personal data" is on');
    expect(api.calls.some(({ url }) => url.includes("/clients/"))).toBe(false);
  });

  it("opens a case and its scheme, and does not turn the case on", async () => {
    const api = server([ask("c1", "open_case", { caseId: 620001 }), ask("c2", "read_case")]);
    await start(api);
    await send("Open case 620001");
    expect(panel().getByRole("heading", { name: "Case 620001: no proposal open" })).toBeTruthy();
    expect(canSee()).toBe("Can see: scheme");
    expect(resultOf(api, "c1")).toContain('turn on "Open case"');
    expect(resultOf(api, "c2")).toContain("does not share the open case");
    expect(resultOf(api, "c1")).not.toMatch(/quotation|thatched/i);
  });
});

describe("a panel", () => {
  it("opens beside the reply, or gives the reason", async () => {
    const api = server([ask("c1", "open_panel", { panel: "import" }), ask("c2", "open_panel", { panel: "export" }), [say("There."), done()]]);
    await start(api);
    await send("Open the import");
    expect(resultOf(api, "c1")).toContain("The page shows the panel");
    expect(resultOf(api, "c2")).toContain("with a scheme open");
    expect(writes(api)).toEqual([]);
  });

  it("opens the submission with a scheme open", async () => {
    const api = server([ask("c1", "open_panel", { panel: "submission" })]);
    await start(api);
    await openScheme();
    await send("I have a submission");
    expect(resultOf(api, "c1")).toContain("The page shows the panel");
    expect(panel().getByRole("button", { name: "Paste text" })).toBeTruthy();
  });
});

describe("a tool while a Confirm runs", () => {
  it("does not run, and the model gets the reason", async () => {
    const hold = deferred<Response>();
    const asked = deferred<Response>();
    let calls = 0;
    const api = server([], {
      [CHAT_URL]: () => ((calls += 1) === 1 ? asked.promise : reply(say("I wait."), done())), 
      "/quote/620002:setstatus": () => hold.promise,
    });
    await start(api);
    await openCase();
    fireEvent.change(composer(), { target: { value: "Show me the rules" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await waitFor(() => expect(button("Stop")).not.toBeNull());
    fireEvent.click(within(panel().getByRole("group", { name: "Set the status of the latest record" })).getByRole("button", { name: /^On Cover/ }));
    fireEvent.click(await panel().findByRole("button", { name: /^Confirm/ }));
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    // The model asks for the tool after the write started.
    await act(async () => asked.resolve(reply(...ask("c1", "show_rules"))));
    await waitFor(() => expect(button("Stop")).toBeNull(), { timeout: 8_000 });
    expect(resultOf(api, "c1")).toContain("writes to SchemeServe now");
    expect(panel().queryByRole("heading", { name: /^Rules of/ })).toBeNull();
    await act(async () => hold.resolve(json(500, {})));
  });
});
