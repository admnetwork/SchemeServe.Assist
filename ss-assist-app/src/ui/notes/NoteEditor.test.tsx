// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import { fakeMicrophone } from "../../../test/fake-recorder";
import { openSession, type Session, type SessionMode } from "../../client/session";
import { bindToken } from "../../client/token-access";
import type { SchemeItems } from "../../domain/notes/items";
import { NOTE_LIMIT, type Note, type NoteItem } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import type { QuestionSet } from "../../domain/question-set/types";
import { VOICE_TEXT } from "../voice/useDictation";
import { NoteEditor } from "./NoteEditor";
import { NOTE_TEXT } from "./note-text";
import { NoteButton, NoteMark, NotesProvider, NotesScope, NoteText, SchemeNotes } from "./NoteMarks";
import { SAVE_NOTE_TEXT } from "./save-note";
import { useNotes, type NotesScheme } from "./useNotes";

// Slice 13 Task 28: the editor, its marks, and the hook, on the fake Core of test/fake-lookups.ts. All data is made up.

const NAME = "Assist notes - scheme 410";
const RULE: NoteItem = { kind: "rule", id: "1234" };
const QUESTION: NoteItem = { kind: "question", id: "RoofAge" };

const makeNote = (overrides: Partial<Note> = {}): Note => ({ item: RULE, name: "Refer a thatched roof", text: "Old text.", author: "Second Author", savedAt: "2026-12-24T10:15Z", ...overrides });
const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "PageRoof", pageTitle: "Roof", questions: names.map((formName) => ({ formName, text: formName })) }] }) as unknown as QuestionSet;
const itemsOf = (schemeId = 410): SchemeItems => ({ schemeId, set: setOf("RoofAge"), ruleIds: [1234, 1235], endorsementIds: [77] });
const schemeOf = (schemeId = 410): NotesScheme => ({ opened: {}, name: `Scheme ${schemeId}`, items: itemsOf(schemeId) });

function lookupOf(notes: readonly Note[], change: Partial<FakeLookup> = {}): FakeLookup {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { id: 71, displayName: NAME, organiseDirectory: null, columns: [...NOTES_COLUMNS], rows: result.table.rows.map((row) => row.items), ...change };
}

function sessionOf(mode: SessionMode, environment: "dev" | "live"): Session {
  const state = openSession({ mode, environment, accountId: 7, userId: 42 });
  const session: Session = { ...state, signOut: () => state.end() };
  bindToken(session, () => "t-1");
  return session;
}

type Options = { mode?: SessionMode; environment?: "dev" | "live"; author?: string | null; voice?: Parameters<typeof NoteEditor>[0]["voice"]; heard?: string; scheme?: NotesScheme | null; writing?: string };

function setup(core: { handler: FetchHandler }, { mode = "cookie", environment = "dev", author = "Test Person", voice, heard = "", scheme = schemeOf(), writing }: Options = {}) {
  const session = sessionOf(mode, environment);
  const fake = fakeFetch((url, init) => (url.startsWith("/") ? json(200, { text: heard, audioMs: 1000, speechMs: 1000 }) : core.handler(url, init)));
  // The scheme and the count of the notes of each render.
  const seen: [number, number][] = [];
  let leaveTo: (go: () => void) => void = () => {};
  function Page({ scheme }: { scheme: NotesScheme | null }) {
    const notes = useNotes({ session, fetch: fake.fetch, scheme: scheme ?? undefined });
    leaveTo = notes.leaveTo;
    if (notes.view) seen.push([notes.view.schemeId, notes.view.index.size]);
    return (
      <NotesProvider value={notes.view}>
        <NotesScope schemeId={scheme?.items.schemeId ?? null}>
          <ul>
            <SchemeNotes name="Synthetic homes" />
          </ul>
          <NoteButton item={{ kind: "page", id: "PageRoof" }} name="Roof" />
          <NoteButton item={QUESTION} name="How old is the roof?" />
          <NoteButton item={{ kind: "endorsement", id: "77" }} name="Thatch" />
          <NoteMark item={RULE} name="Refer a thatched roof" />
          <NoteText item={RULE} name="Refer a thatched roof" />
        </NotesScope>
        <NotesScope schemeId={999}>
          <NoteButton item={{ kind: "question", id: "Elsewhere" }} name="Elsewhere" />
        </NotesScope>
        {notes.editing && <NoteEditor key={notes.editing.key} notes={notes} editing={notes.editing} session={session} fetch={fake.fetch} author={author ?? undefined} voice={voice} writing={writing} />}
      </NotesProvider>
    );
  }
  const view = render(<Page scheme={scheme} />);
  return { calls: fake.calls, seen, leaveTo: (go: () => void) => leaveTo(go), open: (next: NotesScheme | null) => view.rerender(<Page scheme={next} />), container: view.container };
}

const editor = () => screen.getByRole("region", { name: /^Note on / });
const box = () => within(editor()).getByRole("textbox") as HTMLTextAreaElement;
const confirm = () => within(editor()).getByRole("button", { name: /^Confirm 1 change on/ }) as HTMLButtonElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const writes = (core: { sent: string[] }) => core.sent.filter((line) => !line.startsWith("GET"));

const button = (name: string | RegExp) => within(editor()).queryByRole("button", { name }) as HTMLButtonElement | null;
const loadNotesAgain = () => fireEvent.click(button(NOTE_TEXT.load)!);

// The fake Core, with one answer that waits. The answer is the one of the moment of the request, or of the release for a write.
function holdOne(core: { handler: FetchHandler }, isHeld: (url: string, method: string) => boolean) {
  const held: (() => void)[] = [];
  const handler: FetchHandler = (url, init) => {
    const method = init.method ?? "GET";
    if (held.length > 0 || !isHeld(url, method)) return core.handler(url, init);
    if (method !== "GET") return new Promise((resolve) => held.push(() => resolve(core.handler(url, init))));
    const answer = core.handler(url, init);
    return new Promise((resolve) => held.push(() => resolve(answer)));
  };
  return { handler, isWaiting: () => held.length > 0, go: () => act(async () => held[0]()) };
}
const DOWNLOAD = "Download all notes";
const isPut = (_: string, method: string) => method === "PUT";

// Leaving the page asks when the event is cancelled.
const leavePage = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

const EDIT_RULE = "Edit the note";
const ADD_RULE = "Add a note";

async function openRule(name = EDIT_RULE) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the notes of the open scheme", () => {
  it("load one time, and each item shows its state", async () => {
    const core = fakeLookups([lookupOf([makeNote(), makeNote({ item: QUESTION, name: "RoofAge" })])]);
    setup(core);
    expect(await screen.findByRole("button", { name: "Open the note on the question RoofAge" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the note on the rule 1234" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a note to the page PageRoof" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a note to the endorsement 77" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a note to the scheme" })).toBeTruthy();
    expect(screen.getByText("Old text.")).toBeTruthy();
    expect(core.sent).toEqual(["GET /datalookups/", "GET /datalookups/71"]);
  });

  it("show nothing for an item of another scheme", async () => {
    setup(fakeLookups());
    await screen.findByRole("button", { name: "Add a note to the scheme" });
    expect(screen.queryByRole("button", { name: /Elsewhere/ })).toBeNull();
  });

  it("give a failed load at the notes only, and Try again loads them", async () => {
    let fails = true;
    const core = fakeLookups([lookupOf([makeNote()])], { onRead: () => (fails ? json(500, {}) : undefined) });
    setup(core);
    expect(await screen.findByText(/^Assist could not read all the notes\./)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /note (to|on) / })).toBeNull();
    fails = false;
    press("Try again, load the notes");
    expect(await screen.findByText("Old text.")).toBeTruthy();
  });

  it("tell a person who is not a master user that this person cannot read them", async () => {
    setup(fakeLookups([lookupOf([makeNote()])], { master: false }));
    expect(await screen.findByText(SAVE_NOTE_TEXT.noAccess)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /note (to|on) / })).toBeNull();
  });

  it("show the warning of a second lookup, and a note whose item is gone", async () => {
    setup(fakeLookups([lookupOf([makeNote({ item: { kind: "question", id: "OldName" }, name: "Old question", text: "Keep me." })]), lookupOf([], { id: 90 })]));
    expect(await screen.findByText(SAVE_NOTE_TEXT.twoLookups(NAME, 71, [90]))).toBeTruthy();
    expect(screen.getByText(/Item not found/)).toBeTruthy();
    expect(screen.getByText("Keep me.")).toBeTruthy();
  });

  it("go when another scheme opens, and a late reply for the first scheme has no effect", async () => {
    const answers: (() => void)[] = [];
    const first = fakeLookups([lookupOf([makeNote({ text: "First scheme." })])]);
    const handler: FetchHandler = (url, init) => (url.includes("410") || url.includes("/71") ? new Promise((resolve) => answers.push(() => resolve(first.handler(url, init)))) : fakeLookups().handler(url, init));
    const { open } = setup({ handler });
    await waitFor(() => expect(answers).toHaveLength(1));
    open(schemeOf(411));
    await screen.findByRole("button", { name: "Add a note to the scheme" });
    answers[0]();
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]());
    expect(screen.queryByText("First scheme.")).toBeNull();
  });
});

describe("the save of a note", () => {
  it("sends nothing before Confirm, and the rule shows the new text after the read-back", async () => {
    const core = fakeLookups([lookupOf([makeNote()])]);
    setup(core);
    await openRule();
    expect(box().value).toBe("Old text.");
    expect(document.activeElement).toBe(box());
    expect(confirm().disabled).toBe(true);
    expect(within(editor()).getByText(NOTE_TEXT.clientData)).toBeTruthy();
    expect(within(editor()).getByText(/Second Author/)).toBeTruthy();
    type("New text.");
    for (const key of ["Enter", "y"]) fireEvent.keyDown(box(), { key, ctrlKey: true });
    expect(writes(core)).toEqual([]);
    expect(confirm().textContent).toBe("Confirm 1 change on dev");
    fireEvent.click(confirm());
    expect(await within(editor()).findByText(SAVE_NOTE_TEXT.saved)).toBeTruthy();
    expect(writes(core)).toEqual(["PUT /datalookups/71"]);
    expect(core.lookups[0].rows[0]).toEqual(expect.arrayContaining(["rule:1234", "New text.", "Test Person", "Refer a thatched roof"]));
    expect(confirm().disabled).toBe(true);
    press("Close the note");
    expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull();
    expect(screen.getByText("New text.")).toBeTruthy();
  });

  it("creates the lookup with the first note", async () => {
    const core = fakeLookups();
    setup(core);
    await openRule(ADD_RULE);
    type("The first note.");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(core.sent.filter((line) => line.startsWith("POST"))).toEqual(["POST /datalookups/"]);
    expect(core.lookups[0].displayName).toBe(NAME);
  });

  it("opens the note that a save replaces, also when its key differs in case", async () => {
    const core = fakeLookups([lookupOf([makeNote({ item: { kind: "question", id: "roofage" }, text: "Lower case." })])]);
    setup(core);
    fireEvent.click(await screen.findByRole("button", { name: "Open the note on the question RoofAge" }));
    expect(box().value).toBe("Lower case.");
    type("New.");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(core.lookups[0].rows.map(([key]) => key)).toEqual(["question:RoofAge"]);
  });

  const conflict = async () => {
    const core = fakeLookups([lookupOf([makeNote()])]);
    setup(core);
    await openRule();
    type("My text.");
    core.lookups[0].rows = lookupOf([makeNote({ text: "Their text.", author: "Third Author" })]).rows;
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.conflict);
    return core;
  };

  it("shows both texts after a conflict, and saves the person's text after a pick and a new Confirm", async () => {
    const core = await conflict();
    expect(within(editor()).getByText("Their text.")).toBeTruthy();
    expect(box().value).toBe("My text.");
    expect(confirm().disabled).toBe(true);
    expect(writes(core)).toEqual([]);
    press("Keep my text");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(core.lookups[0].rows[0]).toContain("My text.");
  });

  it("takes the text of SchemeServe after a conflict, and then has no change to save", async () => {
    const core = await conflict();
    press("Use the text in SchemeServe");
    expect(box().value).toBe("Their text.");
    expect(confirm().disabled).toBe(true);
    expect(writes(core)).toEqual([]);
  });

  it("says that the note is gone when another person removed it", async () => {
    const core = fakeLookups([lookupOf([makeNote(), makeNote({ item: QUESTION })])]);
    setup(core);
    await openRule();
    type("My text.");
    core.lookups[0].rows = lookupOf([makeNote({ item: QUESTION })]).rows;
    fireEvent.click(confirm());
    expect(await within(editor()).findByText(NOTE_TEXT.gone)).toBeTruthy();
  });

  it("holds Confirm after an unclear save until the notes are loaded, and then says that the note was saved", async () => {
    let reads = true;
    const core = fakeLookups([lookupOf([makeNote()])], {
      onWrite: (apply) => {
        apply();
        reads = false;
        return json(500, {});
      },
      onRead: () => (reads ? undefined : json(500, {})),
    });
    setup(core);
    await openRule();
    type("My text.");
    fireEvent.click(confirm());
    await within(editor()).findByText(new RegExp(SAVE_NOTE_TEXT.readBackFailed.slice(0, 40)));
    expect(confirm().disabled).toBe(true);
    reads = true;
    fireEvent.click(within(editor()).getByRole("button", { name: "Load the notes again" }));
    expect(await within(editor()).findByText(NOTE_TEXT.wasSaved)).toBeTruthy();
    expect(writes(core)).toHaveLength(1);
    // The editor and the rule.
    expect(screen.getAllByText("My text.", { selector: ".note-text__body" })).toHaveLength(2);
  });

  it("lets the person confirm again when the load shows that the note is not there", async () => {
    let fails = true;
    const core = fakeLookups([lookupOf([makeNote()])], { onWrite: (apply) => (fails ? json(500, {}) : apply()) });
    setup(core);
    await openRule();
    type("My text.");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.unknown);
    fails = false;
    fireEvent.click(within(editor()).getByRole("button", { name: "Load the notes again" }));
    await within(editor()).findByText(NOTE_TEXT.notSaved);
    fireEvent.click(confirm());
    expect(await within(editor()).findByText(SAVE_NOTE_TEXT.saved)).toBeTruthy();
  });

  it("gives the whole table as a file after a refusal", async () => {
    const createObjectURL = vi.fn((_: Blob) => "blob:made-up");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    setup(fakeLookups([lookupOf([makeNote()])], { onWrite: () => json(400, { title: "Made-up refusal.", status: 400 }) }));
    await openRule();
    type("My text.");
    fireEvent.click(confirm());
    expect(await within(editor()).findByText(/Made-up refusal\./)).toBeTruthy();
    press(DOWNLOAD);
    expect(createObjectURL.mock.calls[0][0].type).toBe("text/csv");
  });
});

// The fault of Core that the file is for: two saves at the same time, and the note of the other person is lost.
describe("a save whose table is not the one that Assist sent", () => {
  const theirs = makeNote({ item: QUESTION, name: "RoofAge", text: "Their note." });

  async function losesTheirs() {
    Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    let loses = true;
    const core = fakeLookups([lookupOf([makeNote(), theirs])], {
      onWrite: (apply, [lookup]) => {
        const answer = apply();
        if (loses) lookup.rows = lookup.rows.filter(([key]) => key === "rule:1234");
        loses = false;
        return answer;
      },
    });
    setup(core);
    await openRule();
    type("My text.");
    fireEvent.click(confirm());
    await within(editor()).findByText(/^SchemeServe does not have the same notes as Assist sent\./);
    return core;
  }

  it("holds Confirm until the notes are loaded", async () => {
    await losesTheirs();
    expect(confirm().disabled).toBe(true);
    expect(within(editor()).getByText(NOTE_TEXT.loadFirst)).toBeTruthy();
  });

  it("does not say that the save passed when the note of another person is lost, and keeps the file", async () => {
    const core = await losesTheirs();
    loadNotesAgain();
    expect(await within(editor()).findByText(`${NOTE_TEXT.mine}\n${NOTE_TEXT.lost}`, { normalizer: (text) => text })).toBeTruthy();
    expect(within(editor()).queryByText(NOTE_TEXT.wasSaved)).toBeNull();
    // The file stays after a later save that passed, because it is the only copy of the lost note.
    type("My second text.");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(core.lookups[0].rows).toHaveLength(1);
    expect(button(DOWNLOAD)).toBeTruthy();
    press("Close the note");
    expect(within(screen.getByRole("group", { name: NOTE_TEXT.ask })).getByText(NOTE_TEXT.leadFile)).toBeTruthy();
    press(NOTE_TEXT.keep);
    expect(leavePage()).toBe(true);
    press(DOWNLOAD);
    expect(leavePage()).toBe(false);
    press("Close the note");
    expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull();
  });

  it("goes away with the file when the person says so", async () => {
    await losesTheirs();
    loadNotesAgain();
    await within(editor()).findByText(`${NOTE_TEXT.mine}\n${NOTE_TEXT.lost}`, { normalizer: (text) => text });
    press("Close the note");
    press(NOTE_TEXT.leaveFile);
    expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull();
  });

  it("is correct when each note of a later load is the note that Assist sent", async () => {
    const core = await losesTheirs();
    core.lookups[0].rows = lookupOf([makeNote({ text: "My text.", author: "Test Person", savedAt: String(core.lookups[0].rows[0].at(-1)) }), theirs]).rows;
    loadNotesAgain();
    expect(await within(editor()).findByText(NOTE_TEXT.wasSaved)).toBeTruthy();
    expect(button(DOWNLOAD)).toBeNull();
  });

  it.each<[string, Note[], string]>([
    ["the text of the person is not there", [makeNote()], NOTE_TEXT.notSaved],
    ["the note has a third text", [makeNote({ text: "Third text." })], NOTE_TEXT.changed],
  ])("says that a note of another person can be lost, also when %s", async (_, notes, message) => {
    const core = await losesTheirs();
    core.lookups[0].rows = lookupOf(notes).rows;
    loadNotesAgain();
    expect(await within(editor()).findByText(`${message}\n${NOTE_TEXT.lost}`, { normalizer: (text) => text })).toBeTruthy();
    expect(NOTE_TEXT.lost).toContain(DOWNLOAD);
  });

  it("names the lost note, and does not call the old text the text of now", async () => {
    await losesTheirs();
    expect(within(editor()).getByText(/The note on the question RoofAge is missing in SchemeServe\./)).toBeTruthy();
    expect(within(editor()).queryByText("In SchemeServe now")).toBeNull();
    expect(within(editor()).getByText("In SchemeServe before this save")).toBeTruthy();
    expect(within(editor()).getByText(NOTE_TEXT.fileUse)).toBeTruthy();
    loadNotesAgain();
    expect(await within(editor()).findByText("In SchemeServe now")).toBeTruthy();
  });

  it("asks for the text and for the file before a close", async () => {
    await losesTheirs();
    press("Close the note");
    const ask = within(screen.getByRole("group", { name: NOTE_TEXT.ask }));
    expect(ask.getByText(NOTE_TEXT.lead)).toBeTruthy();
    expect(ask.getByText(NOTE_TEXT.leadFile)).toBeTruthy();
    expect(ask.queryByRole("button", { name: NOTE_TEXT.leave })).toBeNull();
    fireEvent.click(ask.getByRole("button", { name: "Yes, throw away my text and the file" }));
    expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull();
  });

  it("shows a conflict when the note changed before the load", async () => {
    const core = await losesTheirs();
    core.lookups[0].rows = lookupOf([makeNote({ text: "Third text.", author: "Third Author" }), theirs]).rows;
    loadNotesAgain();
    expect(await within(editor()).findByText(NOTE_TEXT.changed)).toBeTruthy();
    expect(within(editor()).queryByText(new RegExp(NOTE_TEXT.lost.slice(0, 40)))).toBeNull();
    expect(within(editor()).getByText("Third text.")).toBeTruthy();
    expect(confirm().disabled).toBe(true);
    expect(button(DOWNLOAD)).toBeTruthy();
    press(NOTE_TEXT.keepMine);
    expect(confirm().disabled).toBe(false);
  });
});

it("does not say that an unclear save passed when only the text of the person is there", async () => {
  let reads = true;
  const core = fakeLookups([lookupOf([makeNote(), makeNote({ item: QUESTION, text: "Their note." })])], {
    onWrite: (apply, [lookup]) => {
      apply();
      lookup.rows = lookup.rows.filter(([key]) => key === "rule:1234");
      reads = false;
      return json(500, {});
    },
    onRead: () => (reads ? undefined : json(500, {})),
  });
  setup(core);
  await openRule();
  type("My text.");
  fireEvent.click(confirm());
  await within(editor()).findByText(new RegExp(SAVE_NOTE_TEXT.readBackFailed.slice(0, 40)));
  reads = true;
  loadNotesAgain();
  expect(await within(editor()).findByText(`${NOTE_TEXT.mine}\n${NOTE_TEXT.lost}`, { normalizer: (text) => text })).toBeTruthy();
  expect(button(DOWNLOAD)).toBeTruthy();
});

it("offers the load when a save stopped because the lookup has no columns", async () => {
  const core = fakeLookups([lookupOf([makeNote()])]);
  setup(core);
  await openRule();
  type("My text.");
  expect(button(NOTE_TEXT.load)).toBeNull();
  core.lookups[0].columns = [];
  fireEvent.click(confirm());
  await within(editor()).findByText(SAVE_NOTE_TEXT.noTable(NAME, 71));
  core.lookups[0].columns = [...NOTES_COLUMNS];
  loadNotesAgain();
  expect(await within(editor()).findByText(NOTE_TEXT.loaded)).toBeTruthy();
  expect(button(NOTE_TEXT.load)).toBeNull();
  expect(confirm().disabled).toBe(false);
  expect(writes(core)).toEqual([]);
});

describe("the focus", () => {
  const result = () => within(editor()).getByRole("status");

  it("goes to the result after a save and after a load", async () => {
    let fails = true;
    setup(fakeLookups([lookupOf([makeNote()])], { onWrite: (apply) => (fails ? json(500, {}) : apply()) }));
    await openRule();
    type("New.");
    confirm().focus();
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.unknown);
    expect(document.activeElement).toBe(result());
    fails = false;
    loadNotesAgain();
    await within(editor()).findByText(NOTE_TEXT.notSaved);
    expect(document.activeElement).toBe(result());
  });

  it("stays on the question of Close when a load ends", async () => {
    let fails = true;
    const core = fakeLookups([lookupOf([makeNote()])], { onWrite: (apply) => (fails ? json(500, {}) : apply()) });
    const slow = holdOne(core, (url) => !fails && url.includes("/datalookups/71"));
    setup(slow);
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.unknown);
    fails = false;
    loadNotesAgain();
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    press("Close the note");
    const keep = button(NOTE_TEXT.keep);
    expect(document.activeElement).toBe(keep);
    await slow.go();
    await within(editor()).findByText(NOTE_TEXT.notSaved);
    expect(document.activeElement).toBe(keep);
  });

  it("stays where the person put it during the save", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    const other = screen.getByRole("button", { name: "Add a note to the scheme" });
    other.focus();
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(document.activeElement).toBe(other);
  });

  it("does not scroll to the text box on open. The top of the editor comes into view", async () => {
    const scrolled: Element[] = [];
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      setup(fakeLookups([lookupOf([makeNote()])]));
      await openRule();
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(scrolled).toEqual([editor()]);
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });
});

it("saves the time of the Confirm, not the time of the open", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T09:00:00Z") });
  const core = fakeLookups([lookupOf([makeNote()])]);
  setup(core);
  await openRule();
  type("New.");
  vi.setSystemTime(new Date("2026-12-26T09:30:00Z"));
  fireEvent.click(confirm());
  await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
  expect(core.lookups[0].rows[0].at(-1)).toBe("2026-12-26T09:30Z");
});

it("sends one save for a double click", async () => {
  const core = fakeLookups([lookupOf([makeNote()])]);
  setup(core);
  await openRule();
  type("New.");
  const target = confirm();
  // No render comes between the two clicks.
  act(() => {
    target.click();
    target.click();
  });
  await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(writes(core)).toHaveLength(1);
});

describe("the notes in memory during a load or a save", () => {
  it("never show the notes of one scheme at another scheme", async () => {
    const { open, seen } = setup(fakeLookups([lookupOf([makeNote()])]));
    await screen.findByText("Old text.");
    open(schemeOf(411));
    await screen.findByRole("button", { name: ADD_RULE });
    expect(seen).toContainEqual([410, 1]);
    expect(seen.filter(([id, count]) => id === 411 && count > 0)).toEqual([]);
  });

  it("stay the newer ones when an older load ends late", async () => {
    const core = fakeLookups([lookupOf([makeNote()])]);
    const slow = holdOne(core, (url) => url.includes("/datalookups/71"));
    const { open } = setup(slow);
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    core.lookups[0].rows = lookupOf([makeNote({ text: "Newer text." })]).rows;
    open(schemeOf());
    await screen.findByText("Newer text.");
    await slow.go();
    expect(screen.getByText("Newer text.")).toBeTruthy();
    expect(screen.queryByText("Old text.")).toBeNull();
  });

  it("stay the saved ones when a load from before the save ends late", async () => {
    const core = fakeLookups([lookupOf([makeNote()])]);
    let holds = false;
    const slow = holdOne(core, (url) => holds && url.includes("/datalookups/71"));
    const { open } = setup(slow);
    await openRule();
    type("New text.");
    holds = true;
    open(schemeOf());
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    await slow.go();
    expect(screen.getAllByText("New text.", { selector: ".note-text__body" })).toHaveLength(2);
    expect(screen.queryByText("Old text.")).toBeNull();
  });

  it("stay those of the open scheme when a save of another scheme ends, and the editor shows its result", async () => {
    const core = fakeLookups([lookupOf([makeNote()]), lookupOf([makeNote({ text: "Second scheme." })], { id: 72, displayName: "Assist notes - scheme 411" })]);
    const slow = holdOne(core, isPut);
    const { open } = setup(slow);
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    open(schemeOf(411));
    await screen.findByText("Second scheme.");
    expect(box().value).toBe("New.");
    await slow.go();
    expect(await within(editor()).findByText(SAVE_NOTE_TEXT.saved)).toBeTruthy();
    expect(screen.getByText("Second scheme.")).toBeTruthy();
  });
});

describe("Confirm of a note is off", () => {
  it.each<[string, Options, string]>([
    ["with no user name", { author: null }, NOTE_TEXT.noAuthor],
    ["while another write runs", { writing: "A write runs." }, "A write runs."],
  ])("%s", async (_, options, reason) => {
    setup(fakeLookups([lookupOf([makeNote()])]), options);
    await openRule();
    type("New.");
    expect(within(editor()).getByText(reason)).toBeTruthy();
    expect(confirm().disabled).toBe(true);
  });

  it("for a lookup with no rows", async () => {
    setup(fakeLookups([lookupOf([])]));
    await openRule(ADD_RULE);
    type("New.");
    expect(within(editor()).getByText(NOTE_TEXT.noRows)).toBeTruthy();
    expect(confirm().disabled).toBe(true);
  });

  it("for an empty text, and over the limit with the count. The text is never cut", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    expect(within(editor()).queryByText(/16,000/)).toBeNull();
    type(" ");
    expect(within(editor()).getByText(NOTE_TEXT.empty)).toBeTruthy();
    type("a".repeat(NOTE_LIMIT - 10));
    expect(within(editor()).getByText("15,990 of 16,000 characters")).toBeTruthy();
    expect(confirm().disabled).toBe(false);
    type("a".repeat(NOTE_LIMIT + 5));
    expect(within(editor()).getByText("16,005 of 16,000 characters")).toBeTruthy();
    expect(box().value).toHaveLength(NOTE_LIMIT + 5);
    expect(confirm().disabled).toBe(true);
  });

  it("while another scheme is open. The text stays", async () => {
    const { open } = setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    type("My text.");
    open(schemeOf(411));
    expect(await within(editor()).findByText(NOTE_TEXT.otherScheme("Scheme 410", 410))).toBeTruthy();
    expect(box().value).toBe("My text.");
    expect(confirm().disabled).toBe(true);
  });

  it("when the open scheme no longer has the question", async () => {
    const scheme = schemeOf();
    const { open } = setup(fakeLookups([lookupOf([makeNote()])]), { scheme });
    fireEvent.click(await screen.findByRole("button", { name: "Add a note to the question RoofAge" }));
    type("My text.");
    expect(confirm().disabled).toBe(false);
    open({ ...scheme, items: { ...scheme.items, set: setOf() } });
    expect(within(editor()).getByText(NOTE_TEXT.itemGone)).toBeTruthy();
    expect(confirm().disabled).toBe(true);
  });

  it("on live in local dev, with no button at all", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]), { mode: "own", environment: "live" });
    await openRule();
    type("New.");
    const reason = within(editor()).getByText(NOTE_TEXT.readOnly);
    expect(reason.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(editor()).queryByRole("button", { name: /^Confirm/ })).toBeNull();
  });
});

it("warns on live beside Confirm for a session that can write", async () => {
  setup(fakeLookups([lookupOf([makeNote()])]), { environment: "live" });
  await openRule();
  type("New.");
  expect(confirm().textContent).toBe("Confirm 1 change on live");
  expect(confirm().disabled).toBe(false);
  expect(within(editor()).getByText(/This is live/)).toBeTruthy();
});

describe("an open editor", () => {
  it("closes when another scheme opens and it has no new text", async () => {
    const { open } = setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    open(schemeOf(411));
    await waitFor(() => expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull());
  });

  it("asks before it closes with a new text, and gives the focus back to the opener", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    const opener = await screen.findByRole("button", { name: EDIT_RULE });
    opener.focus();
    fireEvent.click(opener);
    type("New.");
    press("Close the note");
    const ask = screen.getByRole("group", { name: NOTE_TEXT.ask });
    fireEvent.click(within(ask).getByRole("button", { name: NOTE_TEXT.keep }));
    expect(box().value).toBe("New.");
    press("Close the note");
    press(NOTE_TEXT.leave);
    expect(screen.queryByRole("region", { name: /^Note on / })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("is the only one, and asks before it changes to another item", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    type("New.");
    press("Add a note to the page PageRoof");
    expect(screen.getAllByRole("region", { name: /^Note on / })).toHaveLength(1);
    expect(box().value).toBe("New.");
    press(NOTE_TEXT.leave);
    expect(editor().getAttribute("aria-label")).toBe("Note on the page PageRoof");
    expect(box().value).toBe("");
    press("Add a note to the scheme");
    expect(editor().getAttribute("aria-label")).toBe("Note on the scheme");
  });

  it("cannot close while its save runs", async () => {
    const core = fakeLookups([lookupOf([makeNote()])]);
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));
    setup({ handler: async (url, init) => (init.method === "PUT" ? held.then(() => core.handler(url, init)) : core.handler(url, init)) });
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    expect((within(editor()).getByRole("button", { name: "Close the note" }) as HTMLButtonElement).disabled).toBe(true);
    press("Add a note to the scheme");
    expect(editor().getAttribute("aria-label")).toBe("Note on the rule 1234");
    go();
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
  });
});

describe("a sign-out during a save", () => {
  it("asks, and the question goes when the result comes", async () => {
    const slow = holdOne(fakeLookups([lookupOf([makeNote()])]), isPut);
    const { leaveTo } = setup(slow);
    const go = vi.fn();
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    act(() => leaveTo(go));
    expect(screen.getByText(NOTE_TEXT.leadSaving)).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    await slow.go();
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(screen.queryByRole("group", { name: NOTE_TEXT.ask })).toBeNull();
    act(() => leaveTo(go));
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("goes on when the person says so", async () => {
    const slow = holdOne(fakeLookups([lookupOf([makeNote()])]), isPut);
    const { leaveTo } = setup(slow);
    const go = vi.fn();
    await openRule();
    type("New.");
    fireEvent.click(confirm());
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    act(() => leaveTo(go));
    press(NOTE_TEXT.leaveSaving);
    expect(go).toHaveBeenCalledTimes(1);
    await slow.go();
  });
});

describe("the question of a close, and a save", () => {
  it("goes when the save starts, and the editor shows the refusal", async () => {
    const slow = holdOne(fakeLookups([lookupOf([makeNote()])], { onWrite: () => json(400, { title: "Made-up refusal.", status: 400 }) }), isPut);
    setup(slow);
    await openRule();
    type("New.");
    press("Close the note");
    expect(screen.getByRole("group", { name: NOTE_TEXT.ask })).toBeTruthy();
    fireEvent.click(confirm());
    expect(screen.queryByRole("group", { name: NOTE_TEXT.ask })).toBeNull();
    await waitFor(() => expect(slow.isWaiting()).toBe(true));
    await slow.go();
    expect(await within(editor()).findByText(/Made-up refusal\./)).toBeTruthy();
    expect(screen.queryByRole("group", { name: NOTE_TEXT.ask })).toBeNull();
  });

  it("is gone after a save that passed, also when it asked for another item", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    type("New.");
    press("Add a note to the scheme");
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    expect(screen.queryByRole("group", { name: NOTE_TEXT.ask })).toBeNull();
    expect(editor().getAttribute("aria-label")).toBe("Note on the rule 1234");
  });

  it("does not leave when the click comes before the next render", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    type("New.");
    press("Close the note");
    const [save, leave] = [confirm(), screen.getByRole("button", { name: NOTE_TEXT.leave })];
    act(() => {
      save.click();
      leave.click();
    });
    expect(await within(editor()).findByText(SAVE_NOTE_TEXT.saved)).toBeTruthy();
  });
});

it("asks before the page closes only while a text is not saved", async () => {
  setup(fakeLookups([lookupOf([makeNote()])]));
  await openRule();
  expect(leavePage()).toBe(false);
  type("New.");
  expect(leavePage()).toBe(true);
  fireEvent.click(confirm());
  await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
  expect(leavePage()).toBe(false);
  type("Newer.");
  press("Close the note");
  press(NOTE_TEXT.leave);
  expect(leavePage()).toBe(false);
});

describe("the microphone of a note", () => {
  const microphone = () => within(editor()).queryByRole("button", { name: /the microphone$/ });

  it("is not there when the page has no chat", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]));
    await openRule();
    expect(microphone()).toBeNull();
  });

  it("puts the speech at the end, says that it goes as spoken, and never confirms", async () => {
    const mic = fakeMicrophone();
    const core = fakeLookups([lookupOf([makeNote()])]);
    setup(core, { voice: { asSpoken: true, browser: mic.browser, onRecording: () => {} }, heard: "Yes, confirm it." });
    await openRule();
    expect(within(editor()).getByText(VOICE_TEXT.asSpoken)).toBeTruthy();
    fireEvent.click(microphone()!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    expect(confirm().disabled).toBe(true);
    fireEvent.click(microphone()!);
    await waitFor(() => expect(box().value).toBe("Old text. Yes, confirm it."));
    expect(writes(core)).toEqual([]);
    fireEvent.click(confirm());
    await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
    // The editor and the rule.
    expect(screen.getAllByText("Old text. Yes, confirm it.", { selector: ".note-text__body" })).toHaveLength(2);
  });

  it("holds Confirm while the speech has no text yet, also when the box has a new text", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]), { voice: { asSpoken: false, browser: fakeMicrophone().browser, onRecording: () => {} }, heard: "More." });
    await openRule();
    type("New.");
    expect(confirm().disabled).toBe(false);
    fireEvent.click(microphone()!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    expect(confirm().disabled).toBe(true);
    expect(within(editor()).getByText(NOTE_TEXT.recording)).toBeTruthy();
    fireEvent.click(microphone()!);
    expect(confirm().disabled).toBe(true);
    await waitFor(() => expect(box().value).toBe("New. More."));
    await waitFor(() => expect(confirm().disabled).toBe(false));
    expect(within(editor()).getByText("The text is in the box. Read it before you confirm.")).toBeTruthy();
    expect(within(editor()).queryByText(/before you send it/)).toBeNull();
  });

  it("is off while the message box records", async () => {
    setup(fakeLookups([lookupOf([makeNote()])]), { voice: { asSpoken: false, off: "The other one is on.", browser: fakeMicrophone().browser, onRecording: () => {} } });
    await openRule();
    expect((microphone() as HTMLButtonElement).disabled).toBe(true);
  });
});

it("masks the editor and each text of a note for Clarity, and puts nothing in browser storage", async () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  setup(fakeLookups([lookupOf([makeNote(), makeNote({ item: { kind: "question", id: "Gone" }, text: "Keep me." })])]));
  await openRule();
  type("New.");
  fireEvent.click(confirm());
  await within(editor()).findByText(SAVE_NOTE_TEXT.saved);
  expect(editor().getAttribute("data-clarity-mask")).toBe("true");
  for (const text of ["New.", "Keep me."]) {
    for (const element of screen.getAllByText(text, { selector: ".note-text__body" })) expect(element.closest('[data-clarity-mask="true"]')).toBeTruthy();
  }
  expect(setItem.mock.calls.filter((call) => JSON.stringify(call).includes("New."))).toEqual([]);
});
