// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findCase, listCases } from "../../../test/find";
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
}

async function openCase() {
  await findCase(620001);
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

describe("the result of a rule test, which has two sources", () => {
  it("goes out of the history when the scheme goes off", async () => {
    const api = server([ask("c1", "test_rules", { insurer: 41 }), [say("Tested."), done()]]);
    await start(api);
    await openCase();
    share("Open case");
    await send("Test the rules");
    expect(resultOf(api, "c1")).toContain("101");
    fireEvent.click(screen.getByRole("checkbox", { name: "Open scheme" }));
    expect(canSee()).toBe("Can see: case");
    await send("What fired?");
    expect(resultOf(api, "c1")).toContain("Assist removed this result");
    expect(resultOf(api, "c1")).not.toMatch(/101|Synthetic Mutual/);
  });

  it("does not go out when the scheme goes off during the test", async () => {
    const held = deferred<Response>();
    let asked = 0;
    const api = server([ask("c1", "test_rules", { insurer: 41 })], { "/rules/": () => ((asked += 1), held.promise) });
    await start(api);
    await openCase();
    share("Open case");
    fireEvent.change(composer(), { target: { value: "Test the rules" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await waitFor(() => expect(asked).toBe(1));
    fireEvent.click(screen.getByRole("checkbox", { name: "Open scheme" }));
    await act(async () => held.resolve(json(200, RULES)));
    await waitFor(() => expect(button("Stop")).toBeNull(), { timeout: 8_000 });
    expect(resultOf(api, "c1")).toContain("The source changed while Assist read it");
    expect(resultOf(api, "c1")).not.toMatch(/101|Synthetic Mutual/);
  });
});

describe("the panel for answer sets", () => {
  const region = () => panel().findByLabelText("Outcome");
  const choose = (label: string, value: string) => fireEvent.change(panel().getByLabelText(label), { target: { value } });
  const made = () => panel().queryAllByRole("article", { name: /^Answer set \d+/ });
  const finished = () => waitFor(() => expect(made()).toHaveLength(1), { timeout: 8_000 });

  it("opens by a tool, and keeps the sets when another tool changes the view", async () => {
    const api = server([ask("c1", "open_panel", { panel: "answer-sets" }), [say("There."), done()], ask("c2", "show_rules"), [say("Rules."), done()], ask("c3", "open_scheme", { schemeId: 40055, version: "published" }), [say("No."), done()]]);
    await start(api);
    await openScheme();
    await send("Open the answer sets");
    expect(resultOf(api, "c1")).toContain("The page shows the panel");
    await region();
    fireEvent.click(panel().getByRole("button", { name: "Make" }));
    await finished();
    await send("Show the rules");
    expect(panel().getByRole("heading", { name: "Rules of Synthetic cargo: no proposal open" })).toBeTruthy();
    // The sets go with the scheme, so the chat does not open one.
    await send("Open it again");
    expect(resultOf(api, "c3")).toContain("answer sets");
    press("Make answer sets");
    await region();
    expect(made()).toHaveLength(1);
    expect(writes(api)).toEqual([]);
  });

  // Slice 13 Task 32.
  it("opens the product specification, starts no read of it, and does not stop a read of the person", async () => {
    // The read of the panel does not end. The rules view reads the documents too, after the cancel.
    let isHeld = true;
    const api = server([ask("c1", "open_specification"), [say("It is open."), done()], ask("c2", "show_rules"), [say("I wait."), done()], ask("c3", "show_rules"), [say("There."), done()]], { "/documenttemplates/": () => (isHeld ? new Promise<Response>(() => undefined) : json(200, page([]))) });
    await start(api);
    await openScheme();
    await send("Give me a document of the scheme");
    expect(resultOf(api, "c1")).toContain('The page shows the panel "Product specification"');
    expect(panel().getByRole("heading", { name: /^Product specification of Synthetic cargo/ })).toBeTruthy();
    const documents = () => api.calls.filter(({ url }) => url.includes("/documenttemplates/")).length;
    expect(documents()).toBe(0);
    fireEvent.click(panel().getByRole("button", { name: "Read the scheme" }));
    await waitFor(() => expect(documents()).toBe(1), { timeout: 15_000 });
    await send("Show the rules");
    expect(resultOf(api, "c2")).toContain("that work is then lost");
    fireEvent.click(panel().getByRole("button", { name: "Cancel" }));
    isHeld = false;
    await send("Show the rules now");
    expect(panel().getByRole("heading", { name: "Rules of Synthetic cargo: no proposal open" })).toBeTruthy();
    expect(writes(api)).toEqual([]);
  });

  // Slice 13 Task 46.
  it("opens the export tables, starts no read of them, and keeps what the person read", async () => {
    const api = server([ask("c1", "open_export_tables"), [say("It is open."), done()], ask("c2", "show_rules"), [say("I wait."), done()]], { "/documenttemplates/": () => new Promise<Response>(() => undefined) });
    await start(api);
    await openScheme();
    await send("Give me the rules in Excel");
    expect(resultOf(api, "c1")).toContain('The page shows the panel "Export tables"');
    expect(panel().getByRole("heading", { name: /^Export tables of Synthetic cargo/ })).toBeTruthy();
    const documents = () => api.calls.filter(({ url }) => url.includes("/documenttemplates/")).length;
    expect(documents()).toBe(0);
    fireEvent.click(panel().getByRole("button", { name: "Read the scheme" }));
    await waitFor(() => expect(documents()).toBe(1), { timeout: 15_000 });
    await send("Show the rules");
    expect(resultOf(api, "c2")).toContain("that work is then lost");
    expect(panel().getByRole("heading", { name: /^Export tables of/ })).toBeTruthy();
    expect(writes(api)).toEqual([]);
  });

  it("does not start the check with SchemeServe, and runs no tool while it goes on (slice 13 Task 40)", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const held = deferred<Response>();
    const api = server([ask("c1", "open_panel", { panel: "answer-sets" }), [say("There."), done()], ask("c2", "show_rules"), [say("I wait."), done()]], {
      "/quote/schemes/40055:initialise": () => json(200, { requestId: id, schemeId: 40055, questionSetId: 2001, quoteType: "First Premium", quoteStage: "Quote", answers: [] }),
      [`/quote/${id}:validate-all`]: () => held.promise,
    });
    await start(api);
    await openScheme();
    press("Make answer sets");
    await region();
    choose("Answers to keep", "RoofType = Slate");
    fireEvent.click(panel().getByRole("button", { name: "Make" }));
    await finished();
    await send("Check the answer sets");
    expect(resultOf(api, "c1")).toContain("The page shows the panel");
    expect(writes(api)).toEqual([]);
    press("Check 1 set");
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    await send("Show the rules");
    expect(resultOf(api, "c2")).toContain("Assist checks answer sets with SchemeServe now");
    await act(async () => held.resolve(json(200, { status: "Valid", questions: {}, pages: {} })));
    expect(await panel().findByText("1 of 1 valid.")).toBeTruthy();
    expect(writes(api)).toHaveLength(1);
  });

  it.each([
    ["a choice", () => choose("Outcome", "refer")],
    ["a text", () => choose("Answers to keep", "RoofType = Slate")],
    ["a text that Assist cannot read", () => choose("Answers to keep", "RoofType")],
  ])("keeps %s that the person did not use for Make, and goes on after Make", async (label, change) => {
    const api = server([ask("c1", "show_rules"), [say("I wait."), done()], ask("c2", "open_case", { caseId: 620001 }), [say("I wait."), done()], ask("c3", "show_rules")]);
    await start(api);
    await openScheme();
    press("Make answer sets");
    await region();
    change();
    await send("Show the rules");
    expect(resultOf(api, "c1")).toContain("answer sets");
    await send("Open the case");
    expect(resultOf(api, "c2")).toContain("answer sets");
    expect(await region()).toBeTruthy();
    if (label === "a text that Assist cannot read") choose("Answers to keep", "");
    else {
      fireEvent.click(panel().getByRole("button", { name: "Make" }));
      await finished();
    }
    await send("Show the rules now");
    expect(panel().getByRole("heading", { name: "Rules of Synthetic cargo: no proposal open" })).toBeTruthy();
  });
});

describe("a text that the person typed in the rules view", () => {
  it("does not go to the model", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    const api = server([ask("c1", "show_rules"), [say("There."), done()], ask("c2", "show_rules", { insurer: 41 })]);
    await start(api);
    await openScheme();
    await send("Show the rules");
    fireEvent.change(panel().getByRole("searchbox"), { target: { value: "Mrs Zelda Quibbleton" } });
    await send("Only insurer 41");
    expect(noteOf(resultOf(api, "c2"))).toContain("The search box has a text that this call did not set");
    expect(JSON.stringify(messages(api))).not.toContain("Quibbleton");
    expect((panel().getByRole("searchbox") as HTMLInputElement).value).toBe("Mrs Zelda Quibbleton");
  });
});

describe("input that the person did not submit", () => {
  // Each tool that changes the view, and the opens of a scheme and of a case.
  const TOOLS: [string, unknown][] = [["show_rules", {}], ["list_cases", {}], ["open_panel", { panel: "export" }], ["open_scheme", { schemeId: 40066 }], ["open_case", { caseId: 620001 }]];
  const calls = done(...TOOLS.map(([name, args]) => callOf(name, name, args)));

  it("keeps the pasted text of a submission, and each tool names it", async () => {
    const api = server([ask("c0", "open_panel", { panel: "submission" }), [say("There."), done()], [calls]]);
    await start(api);
    await openScheme();
    await send("I have a submission");
    fireEvent.click(panel().getByRole("button", { name: "Paste text" }));
    fireEvent.change(panel().getByLabelText("Submission text"), { target: { value: "A long made-up submission" } });
    await send("Show the rules");
    for (const [name] of TOOLS) expect(resultOf(api, name), name).toContain("a text or a file for a submission that the person did not submit");
    expect(resultOf(api, "show_rules")).toContain('If the text does not show, the person can select "Paste text" again.');
    expect((panel().getByLabelText("Submission text") as HTMLTextAreaElement).value).toBe("A long made-up submission");
  });

  it("keeps the choices of the export panel, and goes on after the person takes them back", async () => {
    const api = server([ask("c0", "open_panel", { panel: "export" }), [say("There."), done()], [calls], [say("I wait."), done()], ask("c9", "show_rules")]);
    await start(api);
    await openScheme();
    await send("Open the export");
    const ratings = () => panel().getByRole("checkbox", { name: "Ratings" }) as HTMLInputElement;
    fireEvent.click(ratings());
    await send("Show the rules");
    for (const [name] of TOOLS) expect(resultOf(api, name), name).toContain("choices of the person in the export panel");
    expect(ratings().checked).toBe(false);
    fireEvent.click(ratings());
    await send("Show the rules now");
    expect(resultOf(api, "c9")).toContain("The view shows 3 of 3 rules");
  });
});

describe("the receiver of the message box", () => {
  const RULES_BUTTON = /^Rules/;

  it("is the chat in the rules view that the person opened, also after a tool", async () => {
    const held = deferred<Response>();
    let chats = 0;
    const acts: string[] = [];
    const api = server([], {
      [CHAT_URL]: () => ((chats += 1) === 1 ? held.promise : reply(say("Done."), done())),
      "/apps/assist/api/act": (init) => (acts.push(String(init.body)), json(500, {})),
    });
    await start(api);
    await openScheme();
    fireEvent.change(composer(), { target: { value: "Show insurer 41" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await waitFor(() => expect(button("Stop")).not.toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: RULES_BUTTON })[0]);
    await panel().findByRole("heading", { name: /^Rules of/ });
    fireEvent.change(composer(), { target: { value: "hide the rules of insurer 42" } });
    await act(async () => held.resolve(reply(...ask("c1", "show_rules", { insurer: 41 }))));
    await waitFor(() => expect(button("Stop")).toBeNull(), { timeout: 8_000 });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await waitFor(() => expect(chats).toBe(3));
    expect(acts).toEqual([]);
  });

  // Slice 13 Task 17. Before, a request in the find panel went to the case request.
  it("is the chat in the find panel that the person opened", async () => {
    const api = server([[say("Made-up answer."), done()]]);
    await start(api);
    await openScheme();
    listCases();
    await panel().findByRole("heading", { name: /^Find a case/ });
    await send("yes");
    expect(within(screen.getByRole("log", { name: "Messages" })).getByText("Made-up answer.")).toBeTruthy();
    expect(api.calls.some(({ url }) => url === "/apps/assist/api/act")).toBe(false);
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

  it("shows the exact dates of a list to the person, in the tool line and in the filters", async () => {
    const api = server([ask("c1", "list_cases", { from: "2026-12-14", to: "2026-12-20" })]);
    await start(api);
    await openScheme();
    await send("List the cases of last week");
    expect(log().textContent).toContain("Listed the cases of the scheme, created from 14 December 2026 to 20 December 2026: the page shows");
    expect(panel().getAllByText(/14\/12\/2026/).length).toBeGreaterThan(0);
    expect(panel().getAllByText(/20\/12\/2026/).length).toBeGreaterThan(0);
  });

  it("finds cases by a name, names the search in the tool line, and gives no name back", async () => {
    const api = server([ask("c1", "find_case", { text: "Exampleton" })]);
    await start(api);
    await send("Find the client Exampleton");
    const dialog = within(screen.getByRole("dialog", { name: "Open or find" }));
    expect((await dialog.findAllByText(/Priya Exampleton/)).length).toBeGreaterThan(0);
    expect(resultOf(api, "c1")).not.toMatch(/priya/i);
    expect(log().textContent).toContain("“Exampleton”");
  });

  it("sends no search of clients with hidden personal data", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    const api = server([ask("c1", "find_case", { text: "Exampleton" })]);
    await start(api);
    await send("Find that client");
    expect(resultOf(api, "c1")).toContain('"Hide personal data" is on');
    expect(log().textContent).toContain('The chat does not search for a name while "Hide personal data" is on.');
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

  it("tells the Worker at each request if a case is open, and if the chat can read it", async () => {
    const api = server([ask("c1", "open_case", { caseId: 620001 }), [say("It is open."), done()], [say("I see it."), done()]]);
    const facts = () => api.calls.filter(({ url }) => url.endsWith("/api/chat")).map(({ init }) => JSON.parse(String(init.body))).map(({ caseOpen, caseShared }) => [caseOpen, caseShared]);
    await start(api);
    await send("Open case 620001");
    expect(facts()).toEqual([[false, false], [true, false]]);
    fireEvent.click(screen.getByRole("button", { name: /^Can see: / }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Open case" }));
    await send("And now?");
    expect(facts().at(-1)).toEqual([true, true]);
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

describe("the panel for personal data (slice 13 Task 42)", () => {
  it("keeps its document when a tool wants another view, and the chat never gets the text", async () => {
    const api = server([ask("c1", "show_rules"), [say("I wait."), done()]]);
    await start(api);
    await openScheme();
    press("Sanitise data");
    fireEvent.change(await panel().findByLabelText("Text of the document"), { target: { value: "Jane Testley runs the shop." } });
    fireEvent.click(panel().getByRole("button", { name: "Use this text" }));
    await send("Show the rules");
    expect(resultOf(api, "c1")).toContain("The panel for personal data has a document");
    expect(panel().getByRole("button", { name: "Send the original text and find" })).toBeTruthy();
    expect(JSON.stringify(api.calls.map(({ init }) => String(init.body ?? "")))).not.toContain("Testley");
  });
});
