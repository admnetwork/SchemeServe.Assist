import { boundSession } from "../../../test/bound-session";
import { describe, expect, it } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import { createApiClient } from "../../client/api";
import { ReadStoppedError } from "../../client/retry";
import { StaleSessionError, type SessionMode } from "../../client/session";
import type { SchemeItems } from "../../domain/notes/items";
import type { Note } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import type { QuestionSet } from "../../domain/question-set/types";
import { loadNotes, readNotesLookup, SAVE_NOTE_TEXT, saveNote } from "./save-note";

// Slice 13 Task 27. The fake Core is in test/fake-lookups.ts. All data is made up.

const NAME = "Assist notes - scheme 410";

function makeNote(overrides: Partial<Note> = {}): Note {
  return { item: { kind: "rule", id: "1234" }, name: "Refer a thatched roof", text: "The insurer asks to see these.", author: "test.author", savedAt: "2026-12-24T10:15Z", ...overrides };
}
const question = (id: string, text: string) => makeNote({ item: { kind: "question", id }, name: id, text });

const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "PageRoof", questions: names.map((formName) => ({ formName })) }] }) as unknown as QuestionSet;
const items: SchemeItems = { schemeId: 410, set: setOf("RoofAge"), ruleIds: [1234, 1235], endorsementIds: [77] };

function rowsOf(notes: readonly Note[]): string[][] {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.table.rows.map((row) => row.items);
}

function lookupOf(notes: readonly Note[], change: Partial<FakeLookup> = {}): FakeLookup {
  return { id: 71, displayName: NAME, organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rowsOf(notes), ...change };
}

function page(core: ReturnType<typeof fakeLookups>, mode: SessionMode = "cookie", environment: "dev" | "live" = "dev") {
  const session = boundSession(mode, environment);
  return { api: createApiClient(session, { fetch: fakeFetch(core.handler).fetch }), session };
}

const writes = (core: ReturnType<typeof fakeLookups>) => core.sent.filter((line) => !line.startsWith("GET"));
const textOf = (file: { bytes: Uint8Array } | null | undefined) => new TextDecoder().decode(file?.bytes);
const lost = (): never => {
  throw new TypeError("connection lost");
};

const old = makeNote({ text: "Old text." });
const others = [question("RoofAge", "Old roofs leak."), makeNote({ item: { kind: "rule", id: "1235" }, text: "Another person wrote this.", author: "second.author" })];
const next = makeNote({ savedAt: "2026-12-26T09:00Z" });

// Slice 13 Task 32. The scheme facts check the columns and the rows.
describe("readNotesLookup", () => {
  it("gives the lookup as SchemeServe sent it, and null when the scheme has none", async () => {
    const read = await readNotesLookup(page(fakeLookups([lookupOf([old, ...others])])).api, 410);
    expect(read).toMatchObject({ ok: true, data: { lookup: { columns: expect.any(Array), rows: [{}, {}, {}] } } });
    expect(await readNotesLookup(page(fakeLookups()).api, 410)).toEqual({ ok: true, data: { lookup: null } });
  });

  it("gives a failure, and not an empty list, to a person who cannot read the lookup", async () => {
    expect(await readNotesLookup(page(fakeLookups([lookupOf([old])], { master: false })).api, 410)).toEqual({ ok: false, kind: "http", status: 403, text: expect.stringContaining(SAVE_NOTE_TEXT.noAccess) });
  });

  it("carries the warnings of loadNotes", async () => {
    const two = [lookupOf(others, { id: 90 }), lookupOf([old], { id: 80 })];
    expect(await readNotesLookup(page(fakeLookups(two)).api, 410)).toMatchObject({ ok: true, data: { warning: SAVE_NOTE_TEXT.twoLookups(NAME, 80, [90]) } });
    const none = await readNotesLookup(page(fakeLookups([lookupOf([])])).api, 410);
    expect(none).toMatchObject({ ok: true, data: { warning: SAVE_NOTE_TEXT.noRows(NAME, 71) } });
  });
});

describe("a read of the notes that throws", () => {
  const failing = (error: Error) => {
    const { api } = page(fakeLookups([lookupOf([old])]));
    return { ...api, get: () => Promise.reject(error) } as typeof api;
  };

  it.each([new StaleSessionError(), new ReadStoppedError()])("gives the end of the session for %s", async (error) => {
    expect(await readNotesLookup(failing(error), 410)).toMatchObject({ ok: false, kind: "session-ended" });
  });

  // The specification signs the person out after "session-ended".
  it("gives another error a kind of its own", async () => {
    expect(await readNotesLookup(failing(new TypeError("Made-up fault.")), 410)).toEqual({ ok: false, kind: "unexpected", text: `${SAVE_NOTE_TEXT.readFailed} ${SAVE_NOTE_TEXT.unexpected}` });
  });

  it("keeps the file of all the notes when an unexpected error stops the read after the write", async () => {
    const core = fakeLookups([lookupOf([old, ...others])]);
    const { api } = page(core);
    const get = ((...args: Parameters<typeof api.get>) => (writes(core).length > 0 ? Promise.reject(new TypeError("Made-up fault.")) : api.get(...args))) as typeof api.get;
    const result = await saveNote({ api: { ...api, get }, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "unknown", message: expect.stringContaining(SAVE_NOTE_TEXT.readBackFailed) });
    expect(result.state === "unknown" && textOf(result.file)).toContain("Another person wrote this.");
    expect(result.state === "unknown" && result.sent).toHaveLength(3);
    expect(writes(core)).toEqual(["PUT /datalookups/71"]);
  });
});

describe("loadNotes", () => {
  it("gives no notes when the scheme has no lookup, also when a lookup has a longer name", async () => {
    const core = fakeLookups([lookupOf([old], { displayName: `${NAME}1` })]);
    expect(await loadNotes(page(core).api, 410)).toEqual({ ok: true, lookupId: null, notes: [], warning: null });
  });

  it("gives the notes of the lookup", async () => {
    const result = await loadNotes(page(fakeLookups([lookupOf([old, ...others])])).api, 410);
    expect(result).toMatchObject({ ok: true, lookupId: 71, warning: null });
    expect(result.ok && result.notes).toHaveLength(3);
  });

  it("uses the lowest id of two lookups, with a warning", async () => {
    const core = fakeLookups([lookupOf(others, { id: 90 }), lookupOf([old], { id: 80 })]);
    expect(await loadNotes(page(core).api, 410)).toEqual({ ok: true, lookupId: 80, notes: [old], warning: SAVE_NOTE_TEXT.twoLookups(NAME, 80, [90]) });
  });

  it("refuses wrong columns, and a lookup with no table", async () => {
    const wrong = await loadNotes(page(fakeLookups([lookupOf([], { columns: [{ position: 1, name: "Postcode", dataType: "VarChar" }] })])).api, 410);
    expect(wrong).toMatchObject({ ok: false, message: expect.stringContaining('Column 1 has the name "Postcode"') });
    const none = await loadNotes(page(fakeLookups([lookupOf([], { columns: [] })])).api, 410);
    expect(none).toEqual({ ok: false, message: SAVE_NOTE_TEXT.noTable(NAME, 71) });
  });

  it("says that a person who is not a master user cannot read the lookups", async () => {
    expect(await loadNotes(page(fakeLookups([lookupOf([old])], { master: false })).api, 410)).toEqual({ ok: false, message: SAVE_NOTE_TEXT.noAccess, failure: { kind: "http", status: 403 } });
  });
});

describe("a lookup whose name changes between the list and the read", () => {
  // The list gives the old name, and the read by id gives the new one.
  const renamed = () => {
    const core = fakeLookups([lookupOf([old], { displayName: "Assist notes - scheme 411" })], {
      onRead: (path) => (path === "/datalookups/" ? json(200, { totalItemCount: 1, items: [{ dataLookupId: 71, displayName: NAME }] }) : undefined),
    });
    return core;
  };

  it("is not the notes of this scheme, so Assist does not read notes from it or write to it", async () => {
    const core = renamed();
    expect(await loadNotes(page(core).api, 410)).toEqual({ ok: false, message: SAVE_NOTE_TEXT.renamed });
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "not-saved", file: null, message: SAVE_NOTE_TEXT.renamed });
    expect(writes(core)).toEqual([]);
  });
});

describe("a lookup with the columns of the notes and no rows", () => {
  it("gives a warning at the load, beside the warning of a second lookup", async () => {
    const one = await loadNotes(page(fakeLookups([lookupOf([])])).api, 410);
    expect(one).toEqual({ ok: true, lookupId: 71, notes: [], warning: SAVE_NOTE_TEXT.noRows(NAME, 71) });
    const two = await loadNotes(page(fakeLookups([lookupOf([]), lookupOf([old], { id: 90 })])).api, 410);
    expect(two).toMatchObject({ warning: `${SAVE_NOTE_TEXT.twoLookups(NAME, 71, [90])}\n${SAVE_NOTE_TEXT.noRows(NAME, 71)}` });
  });

  it("gets no save until a person deletes it, and then the save creates a new lookup", async () => {
    const core = fakeLookups([lookupOf([])]);
    const { api } = page(core);
    expect(await saveNote({ api, items, opened: null, note: next })).toEqual({ state: "not-saved", message: SAVE_NOTE_TEXT.noRows(NAME, 71), file: null, warning: null });
    expect(writes(core)).toEqual([]);
    core.lookups.length = 0;
    expect(await saveNote({ api, items, opened: null, note: next })).toMatchObject({ state: "saved" });
    expect(writes(core)).toEqual(["POST /datalookups/"]);
  });

  it("does not get the old note back when all the rows went away after the editor opened", async () => {
    const core = fakeLookups([lookupOf([])]);
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "not-saved", message: SAVE_NOTE_TEXT.noRows(NAME, 71) });
  });
});

describe("the first save", () => {
  it("creates the lookup with POST, and reads it back", async () => {
    const core = fakeLookups();
    const result = await saveNote({ api: page(core).api, items, opened: null, note: next });
    expect(result).toEqual({ state: "saved", notes: [next], message: SAVE_NOTE_TEXT.saved, warning: null });
    expect(core.sent).toEqual(["GET /datalookups/", "POST /datalookups/", "GET /datalookups/", "GET /datalookups/71"]);
    expect(core.bodies[0]).toMatchObject({ displayName: NAME, organiseDirectory: null, columns: NOTES_COLUMNS });
  });

  it("tells a person who is not a master user what to do", async () => {
    const core = fakeLookups([], { master: false });
    const result = await saveNote({ api: page(core).api, items, opened: null, note: next });
    expect(result).toMatchObject({ state: "not-saved", message: SAVE_NOTE_TEXT.notMaster });
    expect(result.state === "not-saved" && textOf(result.file)).toContain("The insurer asks to see these.");
    expect(core.lookups).toEqual([]);
  });

  it("gives the master user as a possible cause only, because a 403 has other causes", () => {
    expect(SAVE_NOTE_TEXT.notMaster).toContain("A possible cause is that only a master user can create a data lookup.");
  });

  it("reads by name after a lost answer, and does not create a second lookup", async () => {
    const core = fakeLookups([], { onWrite: (apply) => (apply(), lost()) });
    expect(await saveNote({ api: page(core).api, items, opened: null, note: next })).toEqual({ state: "saved", notes: [next], message: SAVE_NOTE_TEXT.savedUnclear, warning: null });
    expect(writes(core)).toEqual(["POST /datalookups/"]);
  });

  it("says that the outcome is unknown when no lookup is there after a lost answer", async () => {
    const core = fakeLookups([], { onWrite: lost });
    expect(await saveNote({ api: page(core).api, items, opened: null, note: next })).toMatchObject({ state: "unknown", message: expect.stringContaining(SAVE_NOTE_TEXT.unknown), file: { name: "assist-notes-scheme-410.csv" } });
    expect(writes(core)).toHaveLength(1);
  });

  it("finds that another person made a lookup at the same time", async () => {
    const theirs = lookupOf([others[1]], { id: 60 });
    const core = fakeLookups([], { onWrite: (apply, lookups) => (lookups.push(theirs), apply()) });
    const result = await saveNote({ api: page(core).api, items, opened: null, note: next });
    expect(result).toMatchObject({ state: "differs", warning: SAVE_NOTE_TEXT.twoLookups(NAME, 60, [71]) });
  });
});

describe("a later save", () => {
  it("reads first, puts the whole table with one changed row, and reads it back", async () => {
    const core = fakeLookups([lookupOf([old, ...others])]);
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "saved", message: SAVE_NOTE_TEXT.saved });
    expect(core.sent).toEqual(["GET /datalookups/", "GET /datalookups/71", "PUT /datalookups/71", "GET /datalookups/", "GET /datalookups/71"]);
    expect(core.bodies[0]).toMatchObject({ displayName: NAME, organiseDirectory: "Notes", columns: NOTES_COLUMNS });
    expect(core.bodies[0].rows.map((row) => row.items)).toEqual(rowsOf([next, ...others]));
  });

  it("puts the lowest id of two lookups, and keeps the warning", async () => {
    const core = fakeLookups([lookupOf(others, { id: 90 }), lookupOf([old], { id: 80 })]);
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "saved", warning: SAVE_NOTE_TEXT.twoLookups(NAME, 80, [90]) });
    expect(writes(core)).toEqual(["PUT /datalookups/80"]);
  });

  it.each<[string, Note[], Note | null, Note | null]>([
    ["the text changed", [{ ...old, text: "Changed." }], old, { ...old, text: "Changed." }],
    ["only the date changed", [{ ...old, savedAt: "2026-12-25T10:15Z" }], old, { ...old, savedAt: "2026-12-25T10:15Z" }],
    ["the row is gone", [], old, null],
    ["another person wrote the first note", [old], null, old],
  ])("stops when %s", async (_name, now, opened, current) => {
    const core = fakeLookups([lookupOf([...now, ...others])]);
    expect(await saveNote({ api: page(core).api, items, opened, note: next })).toEqual({ state: "conflict", current, message: SAVE_NOTE_TEXT.conflict, warning: null });
    expect(writes(core)).toEqual([]);
  });

  it("keeps a change of another row that came after the editor opened", async () => {
    const core = fakeLookups([lookupOf([old, { ...others[0], text: "Changed by another person." }])]);
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result.state === "saved" && result.notes.map(({ text }) => text)).toEqual(expect.arrayContaining(["Changed by another person.", next.text]));
  });

  it("finds the note of a question whose system id changed in case only", async () => {
    const before = question("roofage", "Old roofs leak.");
    const after = { ...question("RoofAge", "Old roofs leak a lot."), savedAt: "2026-12-26T09:00Z" };
    const conflict = fakeLookups([lookupOf([before])]);
    expect(await saveNote({ api: page(conflict).api, items, opened: null, note: after })).toMatchObject({ state: "conflict", current: before });
    const core = fakeLookups([lookupOf([before])]);
    expect(await saveNote({ api: page(core).api, items, opened: before, note: after })).toMatchObject({ state: "saved", notes: [after] });
  });

  it.each(["question", "page"] as const)("needs the question set for a %s, and sends nothing without it", async (kind) => {
    const core = fakeLookups([lookupOf([old])]);
    const result = await saveNote({ api: page(core).api, items: { ...items, set: null }, opened: null, note: makeNote({ item: { kind, id: "RoofAge" } }) });
    expect(result).toEqual({ state: "not-saved", message: SAVE_NOTE_TEXT.needsSet, file: null, warning: null });
    expect(core.sent).toEqual([]);
  });

  it("does not make a second lookup when the columns are wrong", async () => {
    const core = fakeLookups([lookupOf([], { columns: [{ position: 1, name: "Postcode", dataType: "VarChar" }] })]);
    expect(await saveNote({ api: page(core).api, items, opened: null, note: next })).toMatchObject({ state: "not-saved", file: null });
    expect(writes(core)).toEqual([]);
  });

  it.each([
    ["the list fails", (path: string) => (path === "/datalookups/" ? json(500, {}) : undefined)],
    ["the rows fail", (path: string) => (path === "/datalookups/71" ? json(500, {}) : undefined)],
    ["the rows are fewer than the count", (path: string) => (path === "/datalookups/71" ? json(200, { dataLookupId: 71, displayName: NAME, columns: NOTES_COLUMNS, rows: [{ rowNumber: 1, items: rowsOf([old])[0] }], rowCount: 3 }) : undefined)],
  ])("does not write when %s", async (_name, onRead) => {
    const core = fakeLookups([lookupOf([old, ...others])], { onRead });
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "not-saved", file: null });
    expect(writes(core)).toEqual([]);
  });

  it("does not write a text that the table cannot hold", async () => {
    const core = fakeLookups([lookupOf([old])]);
    expect(await saveNote({ api: page(core).api, items, opened: old, note: { ...next, text: "a".repeat(16001) } })).toMatchObject({ state: "not-saved", message: expect.stringContaining("16,001 characters") });
    expect(writes(core)).toEqual([]);
  });

  it("sends no write on a read-only session, and offers the file", async () => {
    const core = fakeLookups([lookupOf([old])]);
    const result = await saveNote({ api: page(core, "own", "live").api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "not-saved", message: SAVE_NOTE_TEXT.notSent });
    expect(result.state === "not-saved" && textOf(result.file)).toContain(next.text);
    expect(writes(core)).toEqual([]);
  });
});

describe("the read-back", () => {
  const long = `${"a".repeat(3998)}\ud83c\udfe0`;
  const hard = [
    makeNote({ item: { kind: "rule", id: "1" }, text: long }),
    makeNote({ item: { kind: "rule", id: "2" }, text: "one\r\ntwo\nthree  " }),
    makeNote({ item: { kind: "rule", id: "3" }, text: "2026-12-24T10:15:30Z" }),
    makeNote({ item: { kind: "rule", id: "4" }, text: "/Date(1)/" }),
    makeNote({ item: { kind: "rule", id: "5" }, text: "'=1+1" }),
  ];

  it("passes with the cells that are hard to keep, in the changed row and in the other rows", async () => {
    expect(long).toHaveLength(4000);
    for (const note of hard) {
      const core = fakeLookups([lookupOf(hard)]);
      const changed = { ...note, savedAt: "2026-12-26T09:00Z" };
      const result = await saveNote({ api: page(core).api, items, opened: note, note: changed });
      expect(result).toMatchObject({ state: "saved" });
      expect(result.state === "saved" && result.notes).toEqual(expect.arrayContaining([changed, ...hard.filter((other) => other !== note)]));
    }
  });

  it.each([
    ["the end of a cell with 4,000 characters", 0, (cell: string) => cell.slice(0, 3999)],
    ["a line end", 1, (cell: string) => cell.replace("\r\n", "\n")],
    ["spaces at the end", 1, (cell: string) => cell.trimEnd()],
    ["an ISO time", 2, () => "24/12/2026 10:15:30"],
    ["a /Date()/ text", 3, () => "01/01/1970 00:00:00"],
    ["the mark of a formula", 4, (cell: string) => cell.slice(1)],
  ])("names another note when Core changes %s, and offers the whole table", async (_name, index, change) => {
    const key = `rule:${index + 1}`;
    const onWrite = (apply: () => Response, [lookup]: FakeLookup[]) => {
      const reply = apply();
      lookup.rows = lookup.rows.map((row) => (row[0] === key ? row.map((cell, at) => (at === 3 ? change(cell ?? "") : cell)) : row));
      return reply;
    };
    const core = fakeLookups([lookupOf([old, ...hard])], { onWrite });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    if (result.state !== "differs") throw new Error(result.state);
    expect(result.differences).toHaveLength(1);
    expect(result.differences[0]).toMatchObject({ row: key, column: "Note" });
    expect(result.message).toMatch(new RegExp(`The note on the rule ${index + 1}.* has another text in SchemeServe\\.`));
    const csv = textOf(result.file);
    for (const cell of rowsOf([next, ...hard]).flat()) expect(csv).toContain(`"${cell.replaceAll('"', '""')}"`);
    expect(writes(core)).toHaveLength(1);
  });

  it("says that the table can be lost when the lookup has no columns after the save", async () => {
    const onWrite = (_apply: () => Response, [lookup]: FakeLookup[]) => {
      lookup.columns = [];
      lookup.rows = [];
      return json(500, {});
    };
    const result = await saveNote({ api: page(fakeLookups([lookupOf([old, ...others])], { onWrite })).api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "differs", differences: [{ kind: "no-table" }] });
    expect(result.state === "differs" && textOf(result.file)).toContain("Another person wrote this.");
  });

  it("does not say saved when Core answers 200 and keeps the old table", async () => {
    const core = fakeLookups([lookupOf([old])], { onWrite: () => json(200, {}) });
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "differs" });
  });
});

describe("a save with no clear answer", () => {
  const start = () => [lookupOf([old, ...others])];

  it.each([
    ["the connection is lost", lost],
    ["Core answers 500", () => json(500, {})],
    ["Core answers 401", () => json(401, {})],
  ])("reads the rows when %s after the write, and says that the note is saved or that the outcome is unknown", async (_name, answer) => {
    const core = fakeLookups(start(), { onWrite: (apply) => (apply(), answer()) });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    // A 401 ends this session, so no read can follow it.
    expect(result.state).toBe(_name === "Core answers 401" ? "unknown" : "saved");
    expect(writes(core)).toHaveLength(1);
  });

  it.each([
    ["the connection is lost", lost],
    ["Core answers 500", () => json(500, {})],
  ])("says that the outcome is unknown when %s and the old table is there", async (_name, answer) => {
    const core = fakeLookups(start(), { onWrite: answer });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "unknown", message: expect.stringContaining(SAVE_NOTE_TEXT.unknown) });
    expect(result.state === "unknown" && textOf(result.file)).toContain("Another person wrote this.");
    expect(writes(core)).toHaveLength(1);
  });

  it("reads before a second write, so a first write that came late gives a conflict and no write", async () => {
    let late: (() => Response) | undefined;
    const core = fakeLookups(start(), { onWrite: (apply) => ((late = apply), lost()) });
    const { api } = page(core);
    expect(await saveNote({ api, items, opened: old, note: next })).toMatchObject({ state: "unknown" });
    late?.();
    expect(await saveNote({ api, items, opened: old, note: next })).toMatchObject({ state: "conflict", current: next });
    expect(writes(core)).toHaveLength(1);
  });

  it("offers the file when the read-back fails", async () => {
    const core = fakeLookups(start(), { onRead: (_path, count) => (count > 2 ? json(500, {}) : undefined) });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "unknown", message: expect.stringContaining(SAVE_NOTE_TEXT.readBackFailed) });
    expect(result.state === "unknown" && textOf(result.file)).toContain(next.text);
  });

  it("offers the file when the session ends during the write", async () => {
    const core = fakeLookups(start(), { onWrite: (apply) => (session.signOut(), apply()) });
    const { api, session } = page(core);
    session.assertCurrent = (seen) => {
      if (session.current() !== seen) throw new StaleSessionError();
    };
    expect(await saveNote({ api, items, opened: old, note: next })).toMatchObject({ state: "unknown", file: { name: "assist-notes-scheme-410.csv" } });
  });
});

describe("a refused save", () => {
  it("reads the rows and never the file of the lookup, and gives the message of Core", async () => {
    const core = fakeLookups([lookupOf([old, ...others])], { onWrite: () => json(400, { title: "The duplicate key value is (rule:1234).", status: 400 }) });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result).toMatchObject({ state: "not-saved", message: `${SAVE_NOTE_TEXT.refused} The duplicate key value is (rule:1234).` });
    expect(result.state === "not-saved" && textOf(result.file)).toContain(next.text);
    expect(core.sent.slice(-2)).toEqual(["GET /datalookups/", "GET /datalookups/71"]);
    expect(core.sent.filter((line) => line.includes("file"))).toEqual([]);
  });

  it("gives the refusal and its reason first when the table also changed", async () => {
    const onWrite = (_apply: () => Response, [lookup]: FakeLookup[]) => {
      lookup.rows = rowsOf([old, { ...others[0], text: "Changed by another person." }, others[1]]);
      return json(400, { title: "The duplicate key value is (rule:1234).", status: 400 });
    };
    const result = await saveNote({ api: page(fakeLookups([lookupOf([old, ...others])], { onWrite })).api, items, opened: old, note: next });
    if (result.state !== "differs") throw new Error(result.state);
    expect(result.message.startsWith(`SchemeServe refused the save. The duplicate key value is (rule:1234).\n${SAVE_NOTE_TEXT.differs}`)).toBe(true);
    expect(result.message).toMatch(/The note on the question RoofAge.* has another text in SchemeServe\./);
  });

  it("gives the refusal and its reason first when the read-back fails", async () => {
    const refusal = json(400, { title: "The duplicate key value is (rule:1234).", status: 400 });
    // The two reads before the write pass. Each read after it fails.
    const core = fakeLookups([lookupOf([old, ...others])], { onWrite: () => refusal, onRead: (_path, count) => (count > 2 ? json(500, {}) : undefined) });
    const result = await saveNote({ api: page(core).api, items, opened: old, note: next });
    expect(result.state).toBe("unknown");
    expect(result.message.split("\n").slice(0, 2)).toEqual(["SchemeServe refused the save. The duplicate key value is (rule:1234).", SAVE_NOTE_TEXT.readBackFailed]);
  });

  it("does not take a 408 as a refusal", async () => {
    const core = fakeLookups([lookupOf([old])], { onWrite: () => json(408, {}) });
    expect(await saveNote({ api: page(core).api, items, opened: old, note: next })).toMatchObject({ state: "unknown", message: SAVE_NOTE_TEXT.unknown });
  });
});

describe("the texts for the person", () => {
  it("say what to do first when the lookup has no table, because a save of another person can show this for a moment", () => {
    const text = SAVE_NOTE_TEXT.noTable(NAME, 71);
    expect(text).toContain("Load the notes again first.");
    expect(text.indexOf("Load the notes again first.")).toBeLessThan(text.indexOf("correct the lookup in SchemeServe"));
  });

  it("say what to do first when the lookup has no rows, for the same reason", () => {
    const text = SAVE_NOTE_TEXT.noRows(NAME, 71);
    expect(text).toContain("Load the notes again first.");
    expect(text.indexOf("Load the notes again first.")).toBeLessThan(text.indexOf("corrects or deletes this lookup in SchemeServe"));
  });

  it("name the differences of the saved row first", async () => {
    const many = Array.from({ length: 12 }, (_, index) => makeNote({ item: { kind: "rule", id: String(index + 1) } }));
    const onWrite = (apply: () => Response, [lookup]: FakeLookup[]) => {
      const reply = apply();
      lookup.rows = lookup.rows.map((row) => row.map((cell, at) => (at === 3 ? "Changed." : cell)));
      return reply;
    };
    // The saved row is the last row of the table.
    const result = await saveNote({ api: page(fakeLookups([lookupOf([...many, old])], { onWrite })).api, items, opened: old, note: next });
    if (result.state !== "differs") throw new Error(result.state);
    expect(result.message.split("\n").find((line) => line.startsWith("The note on "))).toContain("The note on the rule 1234, ");
    expect(result.differences).toHaveLength(13);
    expect(result.differences[0]).toMatchObject({ row: "rule:1234" });
  });

  it("say what to do first, and what the file does not have, in the words of an author", () => {
    for (const part of ["1. Download the file. It holds all notes as Assist sent them.", "does not have a newer change of another person", "2. Load the notes again"]) expect(SAVE_NOTE_TEXT.differs).toContain(part);
    expect(SAVE_NOTE_TEXT.differs).not.toMatch(/\b(row|table|import)/i);
  });

  it.each([
    [10, 10, null],
    [11, 10, "There is 1 more difference."],
    [25, 10, "There are 15 more differences."],
  ])("name the first differences of %i, and count the others", async (count, shownLines, rest) => {
    const many = Array.from({ length: count }, (_, index) => makeNote({ item: { kind: "rule", id: String(index + 1) } }));
    const onWrite = (apply: () => Response, [lookup]: FakeLookup[]) => {
      const reply = apply();
      lookup.rows = lookup.rows.map((row) => (row[0] === "rule:1234" ? row : row.map((cell, at) => (at === 3 ? "Changed." : cell))));
      return reply;
    };
    const result = await saveNote({ api: page(fakeLookups([lookupOf([old, ...many])], { onWrite })).api, items, opened: old, note: next });
    if (result.state !== "differs") throw new Error(result.state);
    const texts = result.message.split("\n");
    expect(texts.filter((line) => line.startsWith("The note on "))).toHaveLength(shownLines);
    expect(texts.slice(texts.lastIndexOf(texts.filter((line) => line.startsWith("The note on "))[shownLines - 1]) + 1)).toEqual(rest === null ? [] : [rest]);
    expect(result.differences).toHaveLength(count);
  });
});

describe("the fake Core", () => {
  it("keeps a row with too many cells as Core does: one cell with the name of a list type, and empty cells", async () => {
    const core = fakeLookups([lookupOf([old])]);
    const body = { displayName: NAME, organiseDirectory: null, columns: NOTES_COLUMNS, rows: [{ rowNumber: 1, items: [...rowsOf([old])[0], "extra"] }] };
    await core.handler("https://api.dev.schemeserve.com/datalookups/71", { method: "PUT", body: JSON.stringify(body) });
    expect(core.lookups[0].rows).toEqual([["System.Collections.Generic.List`1[System.Object]", ...Array(8).fill(null)]]);
  });
});
