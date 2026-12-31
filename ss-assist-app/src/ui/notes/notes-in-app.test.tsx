// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inBanner } from "../../../test/banner";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { rawRule } from "../../../test/chat-reads";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { lockRoutes } from "../../../test/edit-lock-double";
import { deferred, fakeAccessToken, fakeFetch, json, tokenResponse } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup, type OnWrite } from "../../../test/fake-lookups";
import { fakeMicrophone } from "../../../test/fake-recorder";
import { pickProposal } from "../../../test/history";
import { startOnLive, type LiveSession } from "../../../test/live-sessions";
import type { Note, NoteItem } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import { App } from "../App";
import { SPEC_TEXT } from "../scheme-doc/SpecificationPanel";
import { NOTE_TEXT } from "./note-text";
import { SAVE_NOTE_TEXT } from "../../jobs/notes/save-note";

// Slice 13 Task 28: the notes in the whole page, on a fake SchemeServe. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const OTHER = { ...SCHEME, schemeId: 56, name: "Synthetic homes" };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const THATCH = rawRule(5010, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Bakery" }], [{ type: "Refer", values: { Reason: "Made-up reason" } }], { schemeId: 55, masterAccountId: 7 });
const ADD = {
  op: "add-question",
  page: "",
  after: null,
  question: { formName: "RoofType", controlType: "Text", text: "What is the roof made of?", required: false, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
};

const makeNote = (item: NoteItem, text: string): Note => ({ item, name: "Made-up name", text, author: "Second Author", savedAt: "2026-12-24T10:15Z" });

function lookupOf(notes: readonly Note[]): FakeLookup {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { id: 71, displayName: "Assist notes - scheme 55", organiseDirectory: null, columns: [...NOTES_COLUMNS], rows: result.table.rows.map((row) => row.items) };
}

type SetJson = { questionPages: { questionPageId: string; questions: { formName: string }[] }[] };
type ServerOptions = {
  rules?: unknown[];
  // The Published set. The default is the Saved set.
  published?: SetJson;
  // A request that never gets an answer, or that waits for it.
  hold?: (path: string, method: string) => Promise<void> | undefined;
  onWrite?: OnWrite;
};

function server(notes: readonly Note[], { rules = [THATCH], published, hold, onWrite }: ServerOptions = {}) {
  let saved = JSON.parse(validRaw) as SetJson;
  const core = fakeLookups(notes.length === 0 ? [] : [lookupOf(notes)], { onWrite });
  const pageId = saved.questionPages[0].questionPageId;
  const api = fakeFetch(async (url, init) => {
    await hold?.(new URL(url, DEV).pathname, init.method ?? "GET");
    if (url === "/apps/assist/api/transcribe") return json(200, { text: "Spoken.", audioMs: 1000, speechMs: 1000 });
    const lock = lockRoutes(DEV)[url];
    if (lock) return lock(url, init);
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url === "/apps/assist/api/act") return json(200, { changes: [{ ...ADD, page: pageId }], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] });
    if (url.startsWith("/")) return json(404, {});
    const { pathname } = new URL(url);
    if (pathname.startsWith("/datalookups/")) return core.handler(url, init);
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname === "/schemes/") return json(200, page([SCHEME, OTHER]));
    if (pathname === "/schemes/55") return json(200, SCHEME);
    if (pathname === "/schemes/56") return json(200, OTHER);
    if (pathname === "/questionsets/scheme/55:publish") return json(200, saved);
    if (pathname === "/questionsets/scheme/55/" && init.method === "POST") return json(200, (saved = JSON.parse(String(init.body)) as SetJson));
    if (/^\/questionsets\/scheme\/5[56]\//.test(pathname)) return json(200, pathname.endsWith("/published") && published ? published : saved);
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/endorsements/") return json(200, page([{ endorsementLibId: 77, identifier: "SYN77", insurerId: 0, title: "Thatch" }]));
    return json(200, page([]));
  });
  return { ...api, core };
}

async function openScheme({ name, schemeId } = SCHEME) {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, the find panel shows first.
  const change = screen.queryByRole("button", { name: "Change scheme" });
  if (change) fireEvent.click(change);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}, id ${schemeId}` }));
  await screen.findByRole("button", { name: /^(Add a note to|Open the note on) the scheme$/ });
}

async function start(notes: readonly Note[] = [], options?: ServerOptions) {
  const api = server(notes, options);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  await openScheme();
  return api;
}

const editor = () => within(screen.getByRole("region", { name: /^Note on / }));
const context = () => within(screen.getByRole("region", { name: "Context" }));
const openTree = () => fireEvent.click(context().getAllByRole("button").find((button) => button.className === "qs-tree__toggle")!);
const writeNote = (value: string) => fireEvent.change(editor().getByRole("textbox"), { target: { value } });
const NOT_FOUND = /Item not found/;

async function proposeRoofType() {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Add a question on the roof." } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByRole("heading", { name: /^Proposal 2: / });
}
const confirmEdit = () => fireEvent.click(screen.getByRole("button", { name: /^Confirm \d steps? on/ }));

const confirm = () => editor().getByRole("button", { name: /^Confirm 1 change on/ }) as HTMLButtonElement;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Slice 13 Task 32: the page gives the panel the reason why its button is off.
describe("the button of the product specification", () => {
  const readButton = () => screen.getByRole("button", { name: SPEC_TEXT.read }) as HTMLButtonElement;
  const openPanel = () => fireEvent.click(screen.getByRole("button", { name: "Product specification" }));

  it("is off while a note saves", async () => {
    const save = deferred<void>();
    await start([], { hold: (path, method) => (path.startsWith("/datalookups/") && method !== "GET" ? save.promise : undefined) });
    // The button for the note is not in this view. An open editor stays open.
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    openPanel();
    expect(readButton().disabled).toBe(false);
    writeNote("Made-up reason.");
    fireEvent.click(confirm());
    expect(await screen.findByText(SPEC_TEXT.off.note)).toBeTruthy();
    expect(readButton().disabled).toBe(true);
    await act(async () => save.resolve());
    await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved));
    expect(readButton().disabled).toBe(false);
    expect(screen.queryByText(SPEC_TEXT.off.note)).toBeNull();
  });

  it("shows that nothing is a source of a proposal, and not that the document is there already", async () => {
    await start([]);
    openPanel();
    expect(screen.getByText("Assist read nothing for a proposal. The product specification makes its own read of the scheme.")).toBeTruthy();
    expect(screen.queryByText(/The document is in the panel only/)).toBeNull();
  });

  it("is off while the export reads", async () => {
    let isHeld = false;
    await start([], { hold: () => (isHeld ? new Promise<void>(() => undefined) : undefined) });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const read = await screen.findByRole("button", { name: "Read" });
    isHeld = true;
    fireEvent.click(read);
    openPanel();
    expect(await screen.findByText(SPEC_TEXT.off.export)).toBeTruthy();
    expect(readButton().disabled).toBe(true);
  });
});

describe("the notes in the page", () => {
  it("saves a note on a rule, and the rule shows it", async () => {
    const { core } = await start();
    fireEvent.click(context().getByRole("button", { name: "Rules" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open rule 5010" }));
    expect(screen.queryByRole("button", { name: "Open the note on the rule 5010" })).toBeNull();
    fireEvent.click(within(screen.getByRole("region", { name: "Rule 5010 in words" })).getByRole("button", { name: "Add a note" }));
    fireEvent.change(editor().getByRole("textbox"), { target: { value: "The insurer asks to see bakeries." } });
    fireEvent.click(confirm());
    await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved));
    expect(core.lookups[0].rows[0]).toEqual(expect.arrayContaining(["rule:5010", "The insurer asks to see bakeries.", "Test Person"]));
    expect(within(screen.getByRole("region", { name: "Rule 5010 in words" })).getByText("The insurer asks to see bakeries.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the note on the rule 5010" })).toBeTruthy();
  });

  it("has a mark on a question and on an endorsement of the open scheme", async () => {
    await start([makeNote({ kind: "question", id: "ShopName" }, "Why the name."), makeNote({ kind: "endorsement", id: "77" }, "Why the thatch.")]);
    fireEvent.click(context().getByRole("button", { name: "Show Endorsements" }));
    fireEvent.click(await context().findByRole("button", { name: "Open the note on the endorsement 77" }));
    expect((editor().getByRole("textbox") as HTMLTextAreaElement).value).toBe("Why the thatch.");
    const toggle = context().getAllByRole("button").find((button) => button.className === "qs-tree__toggle");
    fireEvent.click(toggle!);
    fireEvent.click(context().getByRole("button", { name: "Open the note on the question ShopName" }));
    expect((editor().getByRole("textbox") as HTMLTextAreaElement).value).toBe("Why the name.");
  });

  it("does not block the other work when the notes do not load", async () => {
    const api = server([]);
    render(<App fetch={(url, init) => (url.includes("/datalookups/?search=") ? Promise.resolve(json(500, {})) : api.fetch(url, init))} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    expect(await context().findByText(/^Assist could not read all the notes\./)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((context().getByRole("button", { name: "Rules" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it.each<[string, Note[], boolean]>([
    ["warns before the save when a new question gets the system id of an old note", [makeNote({ kind: "question", id: "rooftype" }, "The old reason.")], true],
    ["gives no warning when no note has the system id", [makeNote({ kind: "question", id: "ShopName" }, "Another reason.")], false],
  ])("%s", async (_, notes, warns) => {
    await start(notes);
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Add a question on the roof." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("heading", { name: /^Proposal 2: / });
    expect(screen.queryAllByText(NOTE_TEXT.oldNoteTitle("RoofType"))).toHaveLength(warns ? 1 : 0);
    // The warning does not block the save.
    expect((screen.getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it.each<[LiveSession, boolean]>([["cookie", true], ["own", false]])("on live, the %s session can save: %s", async (mode, can) => {
    const api = server([]);
    await startOnLive(mode, api);
    await openScheme();
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    fireEvent.change(editor().getByRole("textbox"), { target: { value: "Why." } });
    if (!can) {
      expect(editor().getByText(NOTE_TEXT.readOnly)).toBeTruthy();
      expect(editor().queryByRole("button", { name: /^Confirm/ })).toBeNull();
      return;
    }
    fireEvent.click(confirm());
    await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved));
    await waitFor(() => expect(api.core.sent.filter((line) => line.startsWith("POST"))).toHaveLength(1));
    expect(api.calls.every(({ url }) => url.startsWith("/") || url.startsWith(DEV))).toBe(true);
  });
});

describe("the notes and the other work of the page", () => {
  it("holds the Confirm of a note while an edit of the scheme writes", async () => {
    await start([], { hold: (path) => (path === "/interfaceaccess/access" ? new Promise(() => undefined) : undefined) });
    await proposeRoofType();
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    writeNote("Why.");
    expect(confirm().disabled).toBe(false);
    confirmEdit();
    await waitFor(() => expect(confirm().disabled).toBe(true));
    expect(editor().getByText(/^Assist writes to SchemeServe now\./)).toBeTruthy();
  });

  it("finds the question of a note after a save of the set that adds the question", async () => {
    await start([makeNote({ kind: "question", id: "RoofType" }, "The old reason.")]);
    expect(screen.getByText(NOT_FOUND)).toBeTruthy();
    await proposeRoofType();
    confirmEdit();
    await waitFor(() => expect(screen.queryByText(NOT_FOUND)).toBeNull(), { timeout: 3000 });
    // The page where the change lands is open already.
    expect(context().getByRole("button", { name: "Open the note on the question RoofType" })).toBeTruthy();
  });

  it("shows no mark in the tree of a proposal of another scheme", async () => {
    await start();
    await openScheme(OTHER);
    await screen.findByRole("heading", { name: /^Proposal 2: / });
    openTree();
    expect(context().getAllByRole("button", { name: /^Add a note to the question / }).length).toBeGreaterThan(0);
    pickProposal(1);
    await screen.findByRole("heading", { name: /^Proposal 1: / });
    if (context().queryAllByText("ShopName").length === 0) openTree();
    expect(context().getAllByText("ShopName").length).toBeGreaterThan(0);
    expect(context().queryByRole("button", { name: /note (to|on) the question / })).toBeNull();
  });

  it.each<[string, unknown[], boolean]>([
    ["says that the rule of a note is gone when it read each rule", [THATCH], true],
    ["does not say so when a rule has no id that it can read", [THATCH, { ...THATCH, ruleId: null }], false],
  ])("%s", async (_, rules, isGone) => {
    await start([makeNote({ kind: "rule", id: "9999" }, "The old rule.")], { rules });
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
    fireEvent.click(context().getByRole("button", { name: "Rules" }));
    await screen.findByRole("button", { name: "Open rule 5010" });
    pickProposal(1);
    await screen.findByRole("button", { name: "Add a note to the scheme" });
    expect(screen.queryAllByText(NOT_FOUND)).toHaveLength(isGone ? 1 : 0);
  });

  it("does not say that a question is gone when the Published version does not have it", async () => {
    const published = JSON.parse(validRaw) as SetJson;
    for (const item of published.questionPages) item.questions = item.questions.filter(({ formName }) => formName !== "ShopName");
    await start([makeNote({ kind: "question", id: "ShopName" }, "Why the name."), makeNote({ kind: "scheme", id: "55" }, "Why the scheme.")], { published });
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    await screen.findByRole("heading", { name: /^Proposal 2: / });
    expect(await screen.findByText("Why the scheme.")).toBeTruthy();
    expect(screen.queryByText(NOT_FOUND)).toBeNull();
  });

  it("keeps the editor when the view changes during its save, and shows the result", async () => {
    let go = () => {};
    const waits = new Promise<void>((resolve) => (go = resolve));
    await start([], { hold: (path, method) => (path === "/datalookups/" && method === "POST" ? waits : undefined) });
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    writeNote("Why.");
    fireEvent.click(confirm());
    fireEvent.click(context().getByRole("button", { name: "Rules" }));
    await screen.findByRole("button", { name: "Open rule 5010" });
    expect(editor().getByText(NOTE_TEXT.saving)).toBeTruthy();
    await act(async () => go());
    expect(await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved))).toBeTruthy();
  });

  // The own login has Sign out. It cannot write on live, but the person can have a text there.
  describe("Sign out", () => {
    const signOut = () => fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const signedOut = () => screen.queryByRole("heading", { name: "Sign in" }) !== null;

    async function startOwn() {
      await startOnLive("own", server([]));
      await openScheme();
      fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    }

    async function startOwnOnDev(api: ReturnType<typeof server>) {
      const fetch: typeof api.fetch = async (url, init) => {
        if (url === "/apps/assist/api/session") return json(200, { mode: "local" });
        return url === `${DEV}/auth/token` ? tokenResponse() : api.fetch(url, init);
      };
      render(<App fetch={fetch} page={{ cookie: "", hostname: "localhost" }} />);
      await screen.findByRole("heading", { name: "Sign in" });
      for (const [label, value] of [["User name", "test"], ["Password", "synthetic"], ["Account id", "7"]] as const) fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
      await screen.findByText("Test Person");
      await openScheme();
      fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    }

    it("asks first while the note has a text that is not saved", async () => {
      await startOwn();
      writeNote("Why.");
      signOut();
      expect(signedOut()).toBe(false);
      const ask = () => within(screen.getByRole("alertdialog", { name: "You have a note that you did not save. Sign out?" }));
      fireEvent.click(ask().getByRole("button", { name: "Stay here" }));
      expect((editor().getByRole("textbox") as HTMLTextAreaElement).value).toBe("Why.");
      signOut();
      fireEvent.click(ask().getByRole("button", { name: "Yes, sign out" }));
      expect(signedOut()).toBe(true);
    });

    it("asks one time for a note and a message", async () => {
      await startOwn();
      writeNote("Why.");
      fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Synthetic words" } });
      signOut();
      expect(screen.getByRole("alertdialog").textContent).toMatch(/^You have a note that you did not save and a message that you did not send\. Sign out\?/);
      fireEvent.click(screen.getByRole("button", { name: "Yes, sign out" }));
      expect(signedOut()).toBe(true);
    });

    // The question is about the result of the save, so it goes when the result comes.
    it("asks during a save, and the question goes when the result comes", async () => {
      const save = deferred<void>();
      await startOwnOnDev(server([], { hold: (path, method) => (path === "/datalookups/" && method === "POST" ? save.promise : undefined) }));
      writeNote("Why.");
      fireEvent.click(confirm());
      signOut();
      expect(screen.getByRole("alertdialog", { name: "You have a note that Assist saves now. Sign out?" })).toBeTruthy();
      await act(async () => save.resolve());
      await editor().findByText(inBanner(SAVE_NOTE_TEXT.saved));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      signOut();
      expect(signedOut()).toBe(true);
    });

    it("signs out during the save of a note when the person says so", async () => {
      const save = deferred<void>();
      await startOwnOnDev(server([], { hold: (path, method) => (path === "/datalookups/" && method === "POST" ? save.promise : undefined) }));
      writeNote("Why.");
      fireEvent.click(confirm());
      signOut();
      expect(signedOut()).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Yes, sign out" }));
      expect(signedOut()).toBe(true);
      await act(async () => save.resolve());
      expect(signedOut()).toBe(true);
    });

    it("asks about the file with the only copy of a lost note, until the person downloads it", async () => {
      Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => undefined });
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
      const loses: OnWrite = (apply, [lookup]) => {
        const answer = apply();
        lookup.rows = lookup.rows.filter(([key]) => !String(key).startsWith("question:"));
        return answer;
      };
      await startOwnOnDev(server([makeNote({ kind: "question", id: "ShopType" }, "Their note.")], { onWrite: loses }));
      writeNote("Why.");
      fireEvent.click(confirm());
      const download = await editor().findByRole("button", { name: "Download all notes" });
      signOut();
      expect(screen.getByRole("alertdialog").textContent).toMatch(/^You have .*a file of notes that you did not download\. Sign out\?/);
      fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
      expect(signedOut()).toBe(false);
      fireEvent.click(download);
      signOut();
      expect(screen.queryByRole("alertdialog")?.textContent ?? "").not.toMatch(/file of notes/);
    });

    it("asks during a write, and the question goes when the write ends", async () => {
      const save = deferred<void>();
      await startOwnOnDev(server([], { hold: (path, method) => (path === "/questionsets/scheme/55/" && method === "POST" ? save.promise : undefined) }));
      await proposeRoofType();
      confirmEdit();
      signOut();
      expect(screen.getByRole("alertdialog", { name: "You have a write that runs now. Sign out?" })).toBeTruthy();
      await act(async () => save.resolve());
      await screen.findByRole("list", { name: "Results" });
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(signedOut()).toBe(false);
      signOut();
      expect(signedOut()).toBe(true);
    });

    it("does not ask with no new text", async () => {
      await startOwn();
      signOut();
      expect(signedOut()).toBe(true);
    });
  });

  it("lets one microphone record at a time, in the two directions", async () => {
    const chatOff = turnChatOn();
    try {
      localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
      const { browser } = fakeMicrophone();
      vi.stubGlobal("MediaRecorder", browser.Recorder);
      vi.stubGlobal("navigator", Object.create(navigator, { mediaDevices: { value: { getUserMedia: browser.getStream } } }));
      await start();
      fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
      const microphones = () => {
        const all = screen.getAllByRole("button", { name: /the microphone$/ }) as HTMLButtonElement[];
        const region = screen.getByRole("region", { name: /^Note on / });
        return { note: all.find((item) => region.contains(item))!, message: all.find((item) => !region.contains(item))! };
      };
      const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 150)));
      expect([microphones().note.disabled, microphones().message.disabled]).toEqual([false, false]);
      fireEvent.click(microphones().message);
      await settle();
      expect(microphones().note.disabled).toBe(true);
      fireEvent.click(microphones().message);
      await waitFor(() => expect(microphones().note.disabled).toBe(false));
      await settle();
      fireEvent.click(microphones().note);
      await settle();
      expect(microphones().message.disabled).toBe(true);
      fireEvent.click(microphones().note);
      await waitFor(() => expect(microphones().message.disabled).toBe(false));
    } finally {
      chatOff();
    }
  });
});
