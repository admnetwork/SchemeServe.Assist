import { describe, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookup } from "../../../test/fake-lookups";
import { createApiClient } from "../../client/api";
import type { ChangeSystemId } from "../../domain/change/one-change";
import { planNoteMoves } from "../../domain/notes/move";
import type { Note } from "../../domain/notes/note";
import { NOTES_COLUMNS, notesTable } from "../../domain/notes/table";
import type { QuestionSet } from "../../domain/question-set/types";
import { MOVE_NOTES_TEXT, moveNotes } from "./move-notes";

// Slice 13 Task 29: the write step that moves the notes. The fake Core is in test/fake-lookups.ts. All data is made up.

const noteOn = (id: string, text = `Why ${id}.`): Note => ({ item: { kind: "question", id }, name: id, text, author: "test.author", savedAt: "2026-12-24T10:15Z" });
const rename = (formName: string, newName: string): ChangeSystemId => ({ op: "change-system-id", formName, newName });
const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "P", questions: names.map((formName) => ({ formName, columns: [] })) }] }) as unknown as QuestionSet;

function lookupOf(notes: readonly Note[]): FakeLookup {
  const result = notesTable(notes);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { id: 71, displayName: "Assist notes - scheme 410", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: result.table.rows.map((row) => row.items) };
}

const apiOf = (core: ReturnType<typeof fakeLookups>) => createApiClient(boundSession("cookie", "dev"), { fetch: fakeFetch(core.handler).fetch });
const plan = (notes: Note[], changes: ChangeSystemId[], set: QuestionSet) => planNoteMoves({ ok: true, notes }, changes, set)!.records;
const writes = (core: ReturnType<typeof fakeLookups>) => core.sent.filter((line) => !line.startsWith("GET"));
const held = (core: ReturnType<typeof fakeLookups>) => Object.fromEntries(core.lookups[0].rows.map((row) => [row[0], row.find((cell) => cell?.startsWith("Why"))]));

const SWAPPED = [noteOn("A"), noteOn("B"), noteOn("Other")];
const swap = plan(SWAPPED, [rename("A", "B"), rename("B", "A")], setOf("A", "B", "Other"));
const AFTER = { "question:A": "Why B.", "question:B": "Why A.", "question:Other": "Why Other." };

describe("moveNotes", () => {
  it("moves a swap in one write, keeps the other notes, and reads each note back", async () => {
    const core = fakeLookups([lookupOf(SWAPPED)]);
    const result = await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    expect(result).toMatchObject({ state: "done", check: "matches", records: [{ id: 1, write: "written" }, { id: 2, write: "written" }] });
    expect(writes(core)).toEqual(["PUT /datalookups/71"]);
    expect(core.sent.indexOf("GET /datalookups/71")).toBeLessThan(core.sent.indexOf("PUT /datalookups/71"));
    expect(held(core)).toEqual(AFTER);
  });

  it("does not change the names of a swap back in a second run, and it sends no write", async () => {
    const core = fakeLookups([lookupOf(SWAPPED)]);
    await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    const second = await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    expect(second).toMatchObject({ state: "done", message: MOVE_NOTES_TEXT.already, records: [{ id: 1, write: "new names" }, { id: 2, write: "new names" }] });
    expect(writes(core)).toHaveLength(1);
    expect(held(core)).toEqual(AFTER);
  });

  it("reads the notes before it tries again after an unknown outcome that landed", async () => {
    let isFirst = true;
    const lost = () => json(200, "lost");
    const core = fakeLookups([lookupOf(SWAPPED)], {
      onWrite: (apply) => {
        apply();
        return new Response("", { status: 504 });
      },
      // The read-back of the first run fails.
      onRead: (_, count) => (isFirst && count > 2 ? lost() : undefined),
    });
    const files: string[] = [];
    const first = await moveNotes({ api: apiOf(core), schemeId: 410, records: swap, onFile: ({ name }) => files.push(name) });
    expect(first).toMatchObject({ state: "outcome unknown", records: [{ write: "unknown" }, { write: "unknown" }] });
    expect(files).toHaveLength(1);
    isFirst = false;
    const reads = core.sent.length;
    const second = await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    expect(second.state).toBe("done");
    expect(core.sent.slice(reads).every((line) => line.startsWith("GET"))).toBe(true);
    expect(held(core)).toEqual(AFTER);
  });

  it("writes in the second run when the first write did not land", async () => {
    let isFirst = true;
    const core = fakeLookups([lookupOf(SWAPPED)], { onWrite: (apply) => (isFirst ? new Response("", { status: 504 }) : apply()) });
    expect((await moveNotes({ api: apiOf(core), schemeId: 410, records: swap })).state).toBe("outcome unknown");
    isFirst = false;
    expect((await moveNotes({ api: apiOf(core), schemeId: 410, records: swap })).state).toBe("done");
    expect(held(core)).toEqual(AFTER);
  });

  it("keeps a note that another person saved after the proposal", async () => {
    const core = fakeLookups([lookupOf([...SWAPPED, noteOn("Newer")])]);
    await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    expect(held(core)).toEqual({ ...AFTER, "question:Newer": "Why Newer." });
  });

  it.each<[string, Note[], string]>([
    ["a note of the swap changed", [noteOn("A", "Why not."), noteOn("B")], MOVE_NOTES_TEXT.changed],
    ["the notes are gone", [noteOn("Other")], MOVE_NOTES_TEXT.changed],
  ])("writes nothing when %s", async (_, now, message) => {
    const core = fakeLookups([lookupOf(now)]);
    expect(await moveNotes({ api: apiOf(core), schemeId: 410, records: swap })).toMatchObject({ state: "not run", message });
    expect(writes(core)).toEqual([]);
  });

  it("writes nothing when another note has the new system id now", async () => {
    const core = fakeLookups([lookupOf([noteOn("A"), noteOn("new")])]);
    const records = plan([noteOn("A")], [rename("A", "New")], setOf("A"));
    expect((await moveNotes({ api: apiOf(core), schemeId: 410, records })).state).toBe("not run");
    expect(writes(core)).toEqual([]);
  });

  it("writes nothing when it cannot read the notes, or when the lookup has no rows", async () => {
    const closed = fakeLookups([lookupOf(SWAPPED)], { master: false });
    expect((await moveNotes({ api: apiOf(closed), schemeId: 410, records: swap })).state).toBe("not run");
    const empty = fakeLookups([lookupOf([])]);
    expect((await moveNotes({ api: apiOf(empty), schemeId: 410, records: swap })).state).toBe("not run");
    expect([...writes(closed), ...writes(empty)]).toEqual([]);
  });

  it("stays unknown when it cannot read the notes after an unknown outcome", async () => {
    const closed = fakeLookups([lookupOf(SWAPPED)], { master: false });
    const result = await moveNotes({ api: apiOf(closed), schemeId: 410, records: swap, isUnclear: true });
    expect(result.state).toBe("outcome unknown");
    expect(result.message).toContain(MOVE_NOTES_TEXT.unknown);
    // The earlier results of the notes stay.
    expect(result.records).toBeUndefined();
  });

  it("stays unknown when the lookup has no rows after an unknown outcome, because the first write can still land", async () => {
    const empty = fakeLookups([lookupOf([])]);
    const result = await moveNotes({ api: apiOf(empty), schemeId: 410, records: swap, isUnclear: true });
    expect(result.state).toBe("outcome unknown");
    expect(result.records).toBeUndefined();
    expect(writes(empty)).toEqual([]);
  });

  it("says that the notes differ after a save of another person, and gives the file", async () => {
    const core = fakeLookups([lookupOf(SWAPPED)], {
      onWrite: (apply, lookups) => {
        const answer = apply();
        lookups[0].rows.pop();
        return answer;
      },
    });
    const onFile = vi.fn();
    expect(await moveNotes({ api: apiOf(core), schemeId: 410, records: swap, onFile })).toMatchObject({ state: "failed", check: "differs", records: [{ write: "differs" }, { write: "differs" }] });
    expect(onFile).toHaveBeenCalledTimes(1);
  });

  it("gives the reason when SchemeServe refuses the write", async () => {
    const core = fakeLookups([lookupOf(SWAPPED)], { onWrite: () => json(400, { title: "Made-up reason.", status: 400 }) });
    const result = await moveNotes({ api: apiOf(core), schemeId: 410, records: swap });
    expect(result).toMatchObject({ state: "failed", records: [{ write: "not written" }, { write: "not written" }] });
    expect(result.message).toContain("Made-up reason.");
  });
});
