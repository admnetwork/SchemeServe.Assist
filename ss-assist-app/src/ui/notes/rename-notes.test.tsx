// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { lockRoutes } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup, type OnWrite } from "../../../test/fake-lookups";
import type { Note } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import { App } from "../App";
import { WRITE_RESUME_TEXT } from "../../jobs/scheme/write-resume";
import { MOVE_NOTES_TEXT } from "../../jobs/notes/move-notes";
import { NOTE_TEXT } from "./note-text";

// Slice 13 Task 29: a change of a system id moves the note, in the whole page, on a fake SchemeServe. All data is made up.

const DEV = "https://api.dev.schemeserve.com";
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const noteOn = (id: string, text = `Why ${id}.`): Note => ({ item: { kind: "question", id }, name: id, text, author: "Second Author", savedAt: "2026-12-24T10:15Z" });

function lookupOf(notes: readonly Note[]): FakeLookup {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { id: 71, displayName: "Assist notes - scheme 55", organiseDirectory: null, columns: [...NOTES_COLUMNS], rows: result.table.rows.map((row) => row.items) };
}

type Options = { hold?: Promise<void>; hidden?: boolean; saveStatus?: number; master?: boolean; onWrite?: OnWrite; onRead?: () => Response | undefined };

function server(notes: readonly Note[], { hold, hidden = false, saveStatus, master, onWrite, onRead }: Options = {}) {
  const start = JSON.parse(validRaw) as Record<string, unknown>;
  delete start.questionSetId;
  let saved = start;
  let published: Record<string, unknown> = { ...start, questionSetId: 2001 };
  const core = fakeLookups(notes.length === 0 ? [] : [lookupOf(notes)], { master, onWrite, onRead });
  const scheme = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, ...(hidden ? { disabled: true } : {}) };
  const api = fakeFetch(async (url, init) => {
    if (init.method === "PUT") await hold;
    const lock = lockRoutes(DEV)[url];
    if (lock) return lock(url, init);
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.startsWith("/")) return json(404, {});
    const { pathname } = new URL(url);
    if (pathname.startsWith("/datalookups/")) return core.handler(url, init);
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname === "/schemes/") return json(200, page([scheme]));
    if (pathname === "/schemes/55") return json(200, scheme);
    if (pathname === "/questionsets/scheme/55/") {
      if (saveStatus !== undefined) return json(saveStatus, { errors: { Questions: ["Synthetic refusal"] } });
      return json(200, (saved = JSON.parse(String(init.body)) as Record<string, unknown>));
    }
    if (pathname === "/questionsets/scheme/55:publish") return json(200, (saved = published = { ...saved, questionSetId: 3002 }));
    if (pathname === "/questionsets/scheme/55/published") return json(200, published);
    if (pathname === "/questionsets/scheme/55/saved") return json(200, saved);
    if (pathname === "/rules/") return json(200, []);
    if (pathname === "/riskgroups/scheme/55") return json(200, []);
    return json(200, page([]));
  });
  // The writes of the scheme and of the notes, in order. The edit lock is not one.
  const writes = () => api.calls.filter(({ url, init }) => url.startsWith(DEV) && (init.method ?? "GET") !== "GET" && !url.includes("/interfaceaccess/")).map(({ url, init }) => `${init.method} ${url.slice(DEV.length)}`);
  const texts = () => Object.fromEntries(core.lookups.flatMap(({ rows }) => rows.map((row) => [row[0], row.find((cell) => cell?.startsWith("Why"))])));
  return { ...api, core, writes, texts };
}

const SAVE = "POST /questionsets/scheme/55/";
const PUBLISH = "POST /questionsets/scheme/55:publish";
const PUT = "PUT /datalookups/71";
const ONE = "ShopName - Shop => Store";
const SWAP = "ShopName - Name => Type ShopType - Type => Name";

const proposal = () => within(screen.getByRole("region", { name: "Proposal" }));
const confirmButton = () => within(proposal().getByRole("region", { name: "Change" })).getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
const decision = () => within(screen.getByRole("group", { name: MOVE_NOTES_TEXT.decisionTitle }));
const leave = () => decision().getByRole("checkbox", { name: MOVE_NOTES_TEXT.leave }) as HTMLInputElement;
const result = async (n: number) => within(await within(proposal().getByRole("region", { name: "Result" })).findByRole("listitem", { name: new RegExp(`^Step ${n}: `) }));

async function propose(api: ReturnType<typeof server>, request: string) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await proposal().findByRole("heading", { name: "Proposal 1: Open Synthetic cargo" });
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: request } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await proposal().findByRole("heading", { name: /^Proposal 2: / });
}

const noteOf = (item: string) => within(screen.getByRole("region", { name: `Note on the ${item}` }));
const resumePanel = async () => within(await screen.findByRole("region", { name: WRITE_RESUME_TEXT.heading }));
const press = (panel: ReturnType<typeof within>, name: string) => fireEvent.click(panel.getByRole("button", { name }));
const refuse = () => new Response("", { status: 400 });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a change of a system id with a note", () => {
  it.each<[string, boolean, string[]]>([
    ["a visible scheme", false, [SAVE, PUBLISH, PUT]],
    ["a hidden scheme", true, [SAVE, PUT, PUBLISH]],
  ])("saves the question set first and then moves the note, on %s", async (_, hidden, order) => {
    const api = server([noteOn("ShopName"), noteOn("ShopType")], { hidden });
    await propose(api, ONE);
    expect(screen.getByText("Note 1: the question ShopName to the question StoreName")).toBeTruthy();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.writes()).toEqual(order));
    expect((await result(hidden ? 2 : 3)).getByText(MOVE_NOTES_TEXT.done(1))).toBeTruthy();
    expect(api.texts()).toEqual({ "question:StoreName": "Why ShopName.", "question:ShopType": "Why ShopType." });
    // The page that changed is open already, and it shows the note on the new system id.
    expect(screen.getByRole("button", { name: /^Shop details/ }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(await screen.findByRole("button", { name: "Open the note on the question StoreName" }));
    expect((noteOf("question StoreName").getByRole("textbox") as HTMLTextAreaElement).value).toBe("Why ShopName.");
    expect(screen.queryByText(/Item not found/)).toBeNull();
  });

  // Each of the two writes replaces the whole table.
  it("holds Confirm while the note editor saves", async () => {
    let go = () => {};
    const api = server([noteOn("ShopName")], { hold: new Promise((resolve) => (go = resolve)) });
    await propose(api, ONE);
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    const editor = within(screen.getByRole("region", { name: "Note on the scheme" }));
    fireEvent.change(editor.getByRole("textbox"), { target: { value: "Why the scheme." } });
    fireEvent.click(editor.getByRole("button", { name: /^Confirm 1 change on/ }));
    await waitFor(() => expect(confirmButton().disabled).toBe(true));
    expect(proposal().getByText(MOVE_NOTES_TEXT.noteSaves)).toBeTruthy();
    go();
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
  });

  it("names each step in the Confirm box, so the numbers agree", async () => {
    await propose(server([noteOn("ShopName")]), ONE);
    const change = within(proposal().getByRole("region", { name: "Change" }));
    expect(confirmButton().textContent).toBe("Confirm 3 steps on dev");
    for (const title of ["Step 1 of 3: save", "Step 2 of 3: publish", "Step 3 of 3: move the notes to the new system ids"]) expect(change.getByText(title)).toBeTruthy();
  });

  it("adds no step and no question when no note is on the question", async () => {
    const api = server([noteOn("ShopType")]);
    await propose(api, ONE);
    expect(screen.queryByText(/^Note 1:/)).toBeNull();
    expect(screen.queryByRole("group", { name: MOVE_NOTES_TEXT.decisionTitle })).toBeNull();
    expect(confirmButton().disabled).toBe(false);
  });

  it("moves no note when the save of the question set fails", async () => {
    const api = server([noteOn("ShopName")], { saveStatus: 400 });
    await propose(api, ONE);
    fireEvent.click(confirmButton());
    await result(3);
    expect(api.writes()).toEqual([SAVE]);
    expect(api.texts()).toEqual({ "question:ShopName": "Why ShopName." });
  });

  it("writes nothing when the notes changed after the proposal", async () => {
    const api = server([noteOn("ShopName")]);
    await propose(api, ONE);
    api.core.lookups[0] = lookupOf([noteOn("ShopName", "Why now.")]);
    fireEvent.click(confirmButton());
    expect((await result(1)).getByText(MOVE_NOTES_TEXT.changedBefore)).toBeTruthy();
    expect(api.writes()).toEqual([]);
  });

  it("gives the failed read as the reason, and writes nothing, when it cannot read the notes before the save", async () => {
    let isClosed = false;
    const api = server([noteOn("ShopName")], { onRead: () => (isClosed ? new Response("", { status: 500 }) : undefined) });
    await propose(api, ONE);
    isClosed = true;
    fireEvent.click(confirmButton());
    const line = await result(1);
    expect(line.getByText(new RegExp(MOVE_NOTES_TEXT.notReadBefore))).toBeTruthy();
    expect(line.queryByText(MOVE_NOTES_TEXT.changedBefore)).toBeNull();
    expect(api.writes()).toEqual([]);
  });
});

describe("a problem of a note", () => {
  const TAKEN = [noteOn("ShopName"), noteOn("StoreName", "Why another.")];

  it("holds the save of the question set and of the notes until the person decides", async () => {
    const api = server(TAKEN);
    await propose(api, ONE);
    expect(decision().getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(confirmButton().disabled).toBe(true);
    expect(proposal().getByText(MOVE_NOTES_TEXT.decide)).toBeTruthy();
    fireEvent.click(confirmButton());
    expect(api.writes()).toEqual([]);

    fireEvent.click(leave());
    expect(confirmButton().disabled).toBe(false);
    // The person can take the decision back.
    fireEvent.click(leave());
    expect(confirmButton().disabled).toBe(true);
    fireEvent.click(leave());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUBLISH]));
    // Assist drops no note.
    expect(api.texts()).toEqual({ "question:ShopName": "Why ShopName.", "question:StoreName": "Why another." });
  });

  it("shows one conflict with the two texts, each with its author and its date, and what happens to each note", async () => {
    const api = server(TAKEN);
    await propose(api, ONE);
    const items = decision().getAllByRole("listitem");
    expect(items).toHaveLength(1);
    const text = items[0].textContent ?? "";
    expect(text).toContain("The note on the question ShopName keeps this system id.");
    expect(text).toContain("The note on the question StoreName keeps this system id.");
    expect(text).toContain("Why ShopName.");
    expect(text).toContain("Why another.");
    expect(text.match(/Second Author, 24 Dec 2026/g)).toHaveLength(2);
    expect(decision().getByText(MOVE_NOTES_TEXT.choice)).toBeTruthy();
    expect(decision().queryByText(/Decide which text to keep/)).toBeNull();
  });

  it("says near the top that the decision is needed, and goes to the box", async () => {
    const api = server(TAKEN);
    await propose(api, ONE);
    const line = proposal().getByText(MOVE_NOTES_TEXT.needed);
    const action = proposal().getByRole("region", { name: "Action" });
    expect(line.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    press(proposal(), MOVE_NOTES_TEXT.goTo);
    expect(document.activeElement).toBe(screen.getByRole("group", { name: MOVE_NOTES_TEXT.decisionTitle }));
    // Slice 19 Task 21: the line of the action counts the decision.
    expect(within(action).getByText("1 question for you: decide about the notes.")).toBeTruthy();
    expect(within(action).queryByText(/No questions for you|No issues block sign-off/)).toBeNull();
    // The line goes when the person decided.
    fireEvent.click(leave());
    expect(within(action).getByText("No questions for you. No issues block sign-off.")).toBeTruthy();
    expect(proposal().queryByText(MOVE_NOTES_TEXT.needed)).toBeNull();
  });

  it("does not take a typed yes as the decision", async () => {
    const api = server(TAKEN);
    await propose(api, ONE);
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await within(screen.getByRole("log", { name: "Messages" })).findByText("yes");
    await waitFor(() => expect((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value).toBe(""));
    expect(api.writes()).toEqual([]);
    // The server has no answer for the message. The proposal before it still waits for the person.
    fireEvent.click(screen.getByRole("button", { name: /^History, / }));
    fireEvent.click(screen.getByRole("button", { name: /^Proposal 2/ }));
    expect(leave().checked).toBe(false);
    expect(confirmButton().disabled).toBe(true);
    expect(api.writes()).toEqual([]);
  });

  it("waits for the decision also when Assist cannot read the notes", async () => {
    const api = server([noteOn("ShopName")], { master: false });
    await propose(api, ONE);
    expect(decision().getByText(MOVE_NOTES_TEXT.notRead)).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
    fireEvent.click(leave());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUBLISH]));
  });
});

describe("a move of the notes with no clear answer", () => {
  it("reads the notes back after an unclear answer, and takes the read as the result", async () => {
    // The write lands, and the answer is not clear.
    const api = server([noteOn("ShopName"), noteOn("ShopType")], {
      onWrite: (apply) => {
        apply();
        return new Response("", { status: 504 });
      },
    });
    await propose(api, SWAP);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUBLISH, PUT]));
    // The read-back proves the move, so there is nothing to continue.
    expect((await result(3)).getByText(MOVE_NOTES_TEXT.done(2))).toBeTruthy();
    const swapped = { "question:ShopType": "Why ShopName.", "question:ShopName": "Why ShopType." };
    expect(api.texts()).toEqual(swapped);
  });

  it("continues with a read, and then writes only when the move did not land", async () => {
    let isLost = true;
    const api = server([noteOn("ShopName"), noteOn("ShopType")], { onWrite: (apply) => (isLost ? new Response("", { status: 504 }) : apply()) });
    await propose(api, SWAP);
    fireEvent.click(confirmButton());
    const panel = await screen.findByRole("region", { name: WRITE_RESUME_TEXT.heading });
    expect(within(panel).getByText("The note on the question ShopName moves to the question ShopType")).toBeTruthy();
    expect(screen.getByRole("button", { name: NOTE_TEXT.download })).toBeTruthy();
    // Browser storage holds no text of a note and no author.
    expect(JSON.stringify({ ...localStorage })).toContain("question:ShopType");
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Why|Second Author/);

    isLost = false;
    const before = api.core.sent.length;
    fireEvent.click(within(panel).getByRole("button", { name: WRITE_RESUME_TEXT.continue }));
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUBLISH, PUT, PUT]));
    expect(api.core.sent[before]).toBe("GET /datalookups/");
    await waitFor(() => expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull());
    expect(api.texts()).toEqual({ "question:ShopType": "Why ShopName.", "question:ShopName": "Why ShopType." });
  });
});

describe("a notes step that stopped", () => {
  const LEAVE = WRITE_RESUME_TEXT.leaveNotes;

  it("on a hidden scheme, holds Publish until the person leaves the notes as they are", async () => {
    const api = server([noteOn("ShopName")], { hidden: true, onWrite: refuse });
    await propose(api, ONE);
    fireEvent.click(confirmButton());
    const panel = await resumePanel();
    expect(api.writes()).toEqual([SAVE, PUT]);
    // A note on the new system id would stop the move for good.
    expect(screen.queryByRole("button", { name: NOTE_TEXT.whyChange })).toBeNull();
    press(panel, WRITE_RESUME_TEXT.continue);
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUT, PUT]));

    await waitFor(() => expect((panel.getByRole("button", { name: LEAVE }) as HTMLButtonElement).disabled).toBe(false));
    press(panel, LEAVE);
    await waitFor(() => expect(api.writes()).toEqual([SAVE, PUT, PUT, PUBLISH]));
    expect(await screen.findByText(WRITE_RESUME_TEXT.finishedNoNotes)).toBeTruthy();
    expect(screen.queryByText(WRITE_RESUME_TEXT.finished)).toBeNull();
    expect(api.texts()).toEqual({ "question:ShopName": "Why ShopName." });
    expect(screen.queryByRole("region", { name: WRITE_RESUME_TEXT.heading })).toBeNull();
    expect(screen.getByRole("button", { name: NOTE_TEXT.whyChange })).toBeTruthy();
  });

  it("does not save a note while the notes step is not done, and saves it after the person left the step out", async () => {
    let isClosed = true;
    const api = server([noteOn("ShopName")], { onWrite: (apply) => (isClosed ? refuse() : apply()) });
    await propose(api, ONE);
    fireEvent.click(confirmButton());
    const panel = await resumePanel();
    isClosed = false;
    fireEvent.click(screen.getByRole("button", { name: "Add a note to the scheme" }));
    fireEvent.change(noteOf("scheme").getByRole("textbox"), { target: { value: "Why the scheme." } });
    const save = () => noteOf("scheme").getByRole("button", { name: /^Confirm 1 change on/ }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    expect(noteOf("scheme").getByText(MOVE_NOTES_TEXT.finishFirst)).toBeTruthy();
    fireEvent.click(save());
    expect(api.writes()).toEqual([SAVE, PUBLISH, PUT]);
    press(panel, LEAVE);
    // Publish ran before, so there is no more write.
    expect(await screen.findByText(WRITE_RESUME_TEXT.finishedNoNotes)).toBeTruthy();
    expect(api.writes()).toEqual([SAVE, PUBLISH, PUT]);
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it("does not offer to leave the notes while the outcome is unknown and not read again", async () => {
    let isClosed = false;
    const api = server([noteOn("ShopName")], { onWrite: () => ((isClosed = true), new Response("", { status: 504 })), onRead: () => (isClosed ? new Response("", { status: 500 }) : undefined) });
    await propose(api, ONE);
    fireEvent.click(confirmButton());
    const panel = await resumePanel();
    expect(panel.queryByRole("button", { name: LEAVE })).toBeNull();
    const reads = api.core.sent.length;
    press(panel, WRITE_RESUME_TEXT.continue);
    await waitFor(() => expect(api.core.sent.length).toBeGreaterThan(reads));
    await waitFor(() => expect((panel.getByRole("button", { name: WRITE_RESUME_TEXT.continue }) as HTMLButtonElement).disabled).toBe(false));
    expect(panel.queryByRole("button", { name: LEAVE })).toBeNull();
    // The person read the scheme again, and another person changed the notes.
    isClosed = false;
    api.core.lookups[0] = lookupOf([noteOn("ShopName"), noteOn("StoreName", "Why another.")]);
    press(panel, WRITE_RESUME_TEXT.continue);
    expect(await panel.findByRole("button", { name: LEAVE })).toBeTruthy();
    expect(panel.getByText(MOVE_NOTES_TEXT.changed)).toBeTruthy();
  });

  it("keeps the file of each write that it cannot prove", async () => {
    const api = server([noteOn("ShopName")], { onWrite: () => new Response("", { status: 504 }) });
    await propose(api, ONE);
    fireEvent.click(confirmButton());
    const panel = await resumePanel();
    press(panel, WRITE_RESUME_TEXT.continue);
    await waitFor(() => expect(screen.getAllByRole("region", { name: /^File \d of 2 of the notes, scheme 55$/ })).toHaveLength(2));
  });
});
