// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inBanner } from "../../../test/banner";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
import { rawRule } from "../../../test/chat-reads";
import { lockRoutes } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import type { ChatEvent } from "../../domain/chat/stream";
import type { ChatTurnMessage } from "../../domain/chat/request";
import type { Note, NoteItem } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import { App } from "../App";
import { NOTE_TEXT } from "./note-text";
import { SAVE_NOTE_TEXT } from "../../jobs/notes/save-note";

// Slice 13 Task 29: the notes in the chat, in the whole page, on a fake SchemeServe. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const CHAT_URL = "/apps/assist/api/chat";
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const RULE = rawRule(5010, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Bakery" }], [{ type: "Refer", values: { Reason: "Made-up reason" } }], { schemeId: 55, masterAccountId: 7 });
const makeNote = (item: NoteItem, text: string): Note => ({ item, name: "Made-up name", text, author: "Second Author", savedAt: "2026-12-24T10:15Z" });

function lookupOf(notes: readonly Note[]): FakeLookup {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { id: 71, displayName: "Assist notes - scheme 55", organiseDirectory: null, columns: [...NOTES_COLUMNS], rows: result.table.rows.map((row) => row.items) };
}

function server(notes: readonly Note[], replies: ChatEvent[][] = [], saveStatus?: number) {
  let n = 0;
  let saved = JSON.parse(validRaw) as Record<string, unknown>;
  const core = fakeLookups(notes.length === 0 ? [] : [lookupOf(notes)]);
  const api = fakeFetch((url, init) => {
    const lock = lockRoutes(DEV)[url];
    if (lock) return lock(url, init);
    if (url === CHAT_URL) return reply(...(replies[n++] ?? [say("Done."), done()]));
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.startsWith("/")) return json(404, {});
    const { pathname } = new URL(url);
    if (pathname.startsWith("/datalookups/")) return core.handler(url, init);
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname === "/schemes/") return json(200, page([SCHEME]));
    if (pathname === "/schemes/55") return json(200, SCHEME);
    if (pathname === "/questionsets/scheme/55/" && init.method === "POST") return saveStatus ? json(saveStatus, { errors: {} }) : json(200, (saved = JSON.parse(String(init.body)) as Record<string, unknown>));
    if (pathname.startsWith("/questionsets/scheme/55")) return json(200, saved);
    if (pathname === "/rules/") return json(200, [RULE]);
    if (pathname === "/riskgroups/scheme/55") return json(200, []);
    return json(200, page([]));
  });
  const writes = () => api.calls.filter(({ url, init }) => url.startsWith(DEV) && (init.method ?? "GET") !== "GET" && !url.includes("/interfaceaccess/")).map(({ url, init }) => `${init.method} ${url.slice(DEV.length)}`);
  const chats = () => api.calls.filter(({ url }) => url === CHAT_URL).map(({ init }) => String(init.body));
  // The result of the last tool call, as the model gets it.
  const result = () => (JSON.parse(chats().at(-1)!) as { messages: ChatTurnMessage[] }).messages.filter((message) => message.role === "tool").at(-1)!.content;
  return { ...api, core, writes, chats, result };
}

async function start(api: ReturnType<typeof server>) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await screen.findByRole("button", { name: /^(Add a note to|Open the note on) the scheme$/ });
}

const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
async function send(text: string, api: ReturnType<typeof server>, requests: number) {
  composer().focus();
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(api.chats()).toHaveLength(requests));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
}

const editors = () => screen.queryAllByRole("region", { name: /^Note on / });
const editor = () => within(screen.getByRole("region", { name: /^Note on / }));
const text = () => (editor().getByRole("textbox") as HTMLTextAreaElement).value;
const confirm = () => editor().getByRole("button", { name: /^Confirm 1 change on/ }) as HTMLButtonElement;
const LEAVE = "Yes, leave it";
// The question about a draft stays in the page, because the person can type a message at that moment.
const ask = () => within(screen.getByRole("group", { name: "You have a note that you did not save. Leave it?" }));
const draft = (args: object) => [done(callOf("c1", "draft_note", args))];
const ON_NAME = { kind: "question", id: "ShopName" } as const;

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

describe("a draft of the chat", () => {
  it("opens in the note editor, and only the Confirm of the person saves it", async () => {
    const api = server([], [draft({ ...ON_NAME, text: "The insurer needs it." })]);
    await start(api);
    await send("Keep a note: the insurer needs the name.", api, 2);
    expect(text()).toBe("The insurer needs it.");
    expect(editor().getByText(NOTE_TEXT.fromChat)).toBeTruthy();
    expect(api.result()).toContain("Nothing is saved");
    // The person goes on in the message box.
    expect(document.activeElement).toBe(composer());
    await send("yes", api, 3);
    expect(api.writes()).toEqual([]);
    fireEvent.click(confirm());
    await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved));
    expect(api.writes()).toEqual(["POST /datalookups/"]);
    expect(api.core.lookups[0].rows[0]).toEqual(expect.arrayContaining(["question:ShopName", "The insurer needs it.", "Test Person"]));
    // The draft is saved now, so its line goes away.
    expect(editor().queryByText(NOTE_TEXT.fromChat)).toBeNull();
  });

  it("goes below the note that is there, which stays", async () => {
    const api = server([makeNote(ON_NAME, "The first reason.")], [draft({ ...ON_NAME, text: "The second reason." })]);
    await start(api);
    await send("Add the second reason to the note.", api, 2);
    expect(text()).toBe("The first reason.\n\nThe second reason.");
  });

  it.each(["the same item", "another item"])("does not replace a text that the person did not save, on %s", async (where) => {
    const api = server([], [draft({ ...(where === "the same item" ? { kind: "scheme" } : ON_NAME), text: "The words of the chat." })]);
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    fireEvent.change(editor().getByRole("textbox"), { target: { value: "My own words." } });
    await send("Draft a note.", api, 2);
    expect(text()).toBe("My own words.");
    expect(api.result()).toContain("did not replace");
    // Enter or Space for the message must not press a button of the question.
    expect(document.activeElement).toBe(composer());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // The first button keeps the text, as in the shared box.
    expect(ask().getAllByRole("button").map((button) => button.textContent)).toEqual(["Stay here", LEAVE]);
    fireEvent.click(ask().getByRole("button", { name: "Stay here" }));
    expect(text()).toBe("My own words.");
  });

  it("opens after the person leaves the own text", async () => {
    const api = server([], [draft({ kind: "scheme", text: "The words of the chat." })]);
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    fireEvent.change(editor().getByRole("textbox"), { target: { value: "My own words." } });
    await send("Draft a note.", api, 2);
    fireEvent.click(ask().getByRole("button", { name: LEAVE }));
    expect(text()).toBe("The words of the chat.");
  });

  it("does not take the place of a question that the page asks already", async () => {
    const api = server([], [draft({ ...ON_NAME, text: "The words of the chat." })]);
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    fireEvent.change(editor().getByRole("textbox"), { target: { value: "My own words." } });
    fireEvent.click(editor().getByRole("button", { name: "Close the note" }));
    await send("Draft a note.", api, 2);
    expect(api.result()).toContain("refused");
    // The answer closes the note, as the person asked, and no draft opens.
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: LEAVE }));
    expect(editors()).toHaveLength(0);
  });

  it.each(["real", "hide"])("does not open with personal data, with the choice %s", async (choice) => {
    localStorage.setItem("ss-assist.chat-data", storedChoice(choice));
    const api = server([], [draft({ ...ON_NAME, text: "Priya wrote from priya@quillet.example." })]);
    await start(api);
    await send("Draft a note.", api, 2);
    expect(editors()).toHaveLength(0);
    expect(api.result()).toMatch(/personal data: .*email/);
  });
});

describe("a draft after the chat read a note of Mark Field", () => {
  const BY = { ...makeNote({ kind: "rule", id: "5010" }, "The insurer had a loss."), author: "Mark Field" };
  async function draftAfterRead(choice: string, words: string) {
    localStorage.setItem("ss-assist.chat-data", storedChoice(choice));
    const api = server([BY], [[done(callOf("c1", "read_notes"))], draft({ ...ON_NAME, text: words })]);
    await start(api);
    await send("Read the notes, and draft one.", api, 3);
    return api;
  }

  it.each(["real", "hide"])("opens with a part of the name as a normal word, with the choice %s", async (choice) => {
    await draftAfterRead(choice, "Mark the question as required. Field trials cost more.");
    expect(text()).toBe("Mark the question as required. Field trials cost more.");
  });

  it("opens with the full name, with real data", async () => {
    await draftAfterRead("real", "Mark Field asked for it.");
    expect(text()).toBe("Mark Field asked for it.");
  });

  it("does not open with the full name, with hidden data", async () => {
    const api = await draftAfterRead("hide", "[Note author 1] asked for it.");
    expect(editors()).toHaveLength(0);
    expect(api.result()).toContain("personal data: note author");
  });
});

describe("the notes for the model", () => {
  it("come with the author and the date, with GET only, and not as a lookup", async () => {
    const calls = [done(callOf("c1", "read_notes", { kind: "rule", id: "5010" }), callOf("c2", "read_lookups", { lookupId: 71 }))];
    const api = server([makeNote({ kind: "rule", id: "5010" }, "The insurer had a loss.")], [calls]);
    await start(api);
    await send("Why does this scheme refer a bakery?", api, 2);
    const results = (JSON.parse(api.chats()[1]) as { messages: ChatTurnMessage[] }).messages.filter((message) => message.role === "tool").slice(-2).map(({ content }) => content);
    expect(results[0]).toContain('"words":"The insurer had a loss.","author":"Second Author","date":"24 December 2026"');
    expect(results[1]).toMatch(/refused.*read_notes/);
    expect(results[1]).not.toContain("The insurer had a loss.");
    expect(api.writes()).toEqual([]);
  });

  it.each([
    ["real", '"author":"Mirela Quillfeather"'],
    ["hide", '"author":"[Note author 1]"'],
  ])("have the author as the choice %s says, in the request itself", async (choice, sent) => {
    localStorage.setItem("ss-assist.chat-data", storedChoice(choice));
    const answer = choice === "hide" ? "[Note author 1] wrote it." : "Mirela Quillfeather wrote it.";
    const api = server([{ ...makeNote({ kind: "rule", id: "5010" }, "Mirela Quillfeather saw a loss."), author: "Mirela Quillfeather" }], [[done(callOf("c1", "read_notes"))], [say(answer), done()]]);
    await start(api);
    await send("Who wrote the note?", api, 2);
    expect(api.result()).toContain(sent);
    if (choice === "hide") expect(api.chats().join()).not.toMatch(/Mirela|Quillfeather/);
    // The page puts the real name back.
    expect(await screen.findByText("Mirela Quillfeather wrote it.")).toBeTruthy();
    await send("Go on.", api, 3);
    if (choice === "hide") expect(api.chats()[2]).not.toMatch(/Mirela|Quillfeather/);
  });

  it("do not go out while the person does not share the scheme", async () => {
    const api = server([makeNote({ kind: "scheme", id: "55" }, "ZQMARK reason.")], [[done(callOf("c1", "read_notes"))]]);
    await start(api);
    fireEvent.click(screen.getByRole("button", { name: /^Can see/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^Open scheme/ }));
    await send("Why?", api, 2);
    expect(api.chats().join()).not.toContain("ZQMARK");
  });
});

describe("a system id change from the chat", () => {
  it("tells the model that the person must decide about the notes, and a typed yes decides nothing", async () => {
    const taken = [makeNote(ON_NAME, "Why the name."), makeNote({ kind: "question", id: "StoreName" }, "Why the store.")];
    const api = server(taken, [[done(callOf("c1", "propose_scheme_change"))]]);
    await start(api);
    await send("ShopName - Shop => Store", api, 2);
    expect(api.result()).toContain("The person must decide about the notes");
    // The words of a note go to the model only as a result of read_notes.
    expect(api.result()).not.toContain("Why the");
    await send("yes", api, 3);
    expect((screen.getByRole("button", { name: /^Confirm \d steps? on/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.writes()).toEqual([]);
  });
});

describe("Why this change?", () => {
  const WHY = { name: NOTE_TEXT.whyChange };
  async function change(api: ReturnType<typeof server>) {
    // A list of system ids needs no model, and it has the same end as each other scheme edit.
    off();
    await start(api);
    fireEvent.change(composer(), { target: { value: "ShopName - Shop => Store" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("heading", { name: /^Proposal 2: / });
    expect(screen.queryByRole("button", WHY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm \d steps? on/ }));
  }

  it("opens the note of the changed item after the read-back, and writes nothing by itself", async () => {
    const api = server([]);
    await change(api);
    fireEvent.click(await screen.findByRole("button", WHY));
    expect(screen.getByRole("region", { name: "Note on the question StoreName" })).toBeTruthy();
    expect(text()).toBe("");
    expect(api.writes().filter((line) => line.includes("datalookups"))).toEqual([]);
  });

  it("comes into view once, and does not take the focus from the message", async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function () {
      if (this.textContent?.includes(NOTE_TEXT.whyChange)) seen.push(this.className);
    };
    try {
      const api = server([]);
      await change(api);
      composer().focus();
      await screen.findByRole("button", WHY);
      await waitFor(() => expect(seen).toHaveLength(1));
      expect(document.activeElement).toBe(composer());
      // The person looks at another proposal and comes back.
      fireEvent.click(screen.getByRole("button", { name: /^Proposal 1/ }));
      expect(screen.queryByRole("button", WHY)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Proposal 2/ }));
      expect(await screen.findByRole("button", WHY)).toBeTruthy();
      expect(seen).toHaveLength(1);
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("does not show when the save failed", async () => {
    const api = server([], [], 400);
    await change(api);
    await within(screen.getByRole("region", { name: "Result" })).findAllByRole("listitem");
    expect(screen.queryByRole("button", WHY)).toBeNull();
  });
});
