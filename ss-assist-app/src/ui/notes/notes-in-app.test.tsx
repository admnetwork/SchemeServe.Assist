// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { rawRule } from "../../../test/chat-reads";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import { startOnLive, type LiveSession } from "../../../test/live-sessions";
import type { Note, NoteItem } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import { App } from "../App";
import { NOTE_TEXT } from "./NoteEditor";
import { SAVE_NOTE_TEXT } from "./save-note";

// Slice 13 Task 28: the notes in the whole page, on a fake SchemeServe. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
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

function server(notes: readonly Note[]) {
  const core = fakeLookups(notes.length === 0 ? [] : [lookupOf(notes)]);
  const pageId = (JSON.parse(validRaw) as { questionPages: { questionPageId: string }[] }).questionPages[0].questionPageId;
  const api = fakeFetch((url, init) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url === "/apps/assist/api/act") return json(200, { changes: [{ ...ADD, page: pageId }], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] });
    if (url.startsWith("/")) return json(404, {});
    const { pathname } = new URL(url);
    if (pathname.startsWith("/datalookups/")) return core.handler(url, init);
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname === "/schemes/") return json(200, page([SCHEME]));
    if (pathname === "/schemes/55") return json(200, SCHEME);
    if (pathname.startsWith("/questionsets/scheme/55/")) return json(200, JSON.parse(validRaw));
    if (pathname === "/rules/") return json(200, [THATCH]);
    if (pathname === "/endorsements/") return json(200, page([{ endorsementLibId: 77, identifier: "SYN77", insurerId: 0, title: "Thatch" }]));
    return json(200, page([]));
  });
  return { ...api, core };
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await screen.findByRole("button", { name: /^(Add a note to|Open the note on) the scheme$/ });
}

async function start(notes: readonly Note[] = []) {
  const api = server(notes);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  await openScheme();
  return api;
}

const editor = () => within(screen.getByRole("region", { name: /^Note on / }));
const context = () => within(screen.getByRole("region", { name: "Context" }));
const confirm = () => editor().getByRole("button", { name: /^Confirm 1 change on/ }) as HTMLButtonElement;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
    await editor().findByText(SAVE_NOTE_TEXT.saved);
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
    await editor().findByText(SAVE_NOTE_TEXT.saved);
    await waitFor(() => expect(api.core.sent.filter((line) => line.startsWith("POST"))).toHaveLength(1));
    expect(api.calls.every(({ url }) => url.startsWith("/") || url.startsWith(DEV))).toBe(true);
  });
});
