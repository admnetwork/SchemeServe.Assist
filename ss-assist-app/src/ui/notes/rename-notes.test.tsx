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
import { WRITE_RESUME_TEXT } from "../write-resume";
import { MOVE_NOTES_TEXT } from "./move-notes";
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

type Options = { hold?: Promise<void>; hidden?: boolean; saveStatus?: number; master?: boolean; onWrite?: OnWrite };

function server(notes: readonly Note[], { hold, hidden = false, saveStatus, master, onWrite }: Options = {}) {
  const start = JSON.parse(validRaw) as Record<string, unknown>;
  delete start.questionSetId;
  let saved = start;
  let published: Record<string, unknown> = { ...start, questionSetId: 2001 };
  const core = fakeLookups(notes.length === 0 ? [] : [lookupOf(notes)], { master, onWrite });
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
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await proposal().findByRole("heading", { name: "Proposal 1: Open Synthetic cargo" });
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: request } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await proposal().findByRole("heading", { name: /^Proposal 2: / });
}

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
    expect(screen.getByText("Note 1: question:ShopName to question:StoreName")).toBeTruthy();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.writes()).toEqual(order));
    expect((await result(hidden ? 2 : 3)).getByText(MOVE_NOTES_TEXT.done(1))).toBeTruthy();
    expect(api.texts()).toEqual({ "question:StoreName": "Why ShopName.", "question:ShopType": "Why ShopType." });
    // The page shows the note on the new system id.
    await waitFor(() => expect(screen.queryByText(/Item not found/)).toBeNull());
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

  it("does not take a typed yes as the decision", async () => {
    const api = server(TAKEN);
    await propose(api, ONE);
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "yes" } });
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
    expect(within(panel).getByText("Note: question:ShopName to question:ShopType")).toBeTruthy();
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
