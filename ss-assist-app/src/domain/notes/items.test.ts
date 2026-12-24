import { describe, expect, it } from "vitest";
import type { QuestionSet } from "../question-set/types";
import type { Note, NoteItem } from "./note";
import { noteState, putNote, renameNotes, shortItemName } from "./items";
import { notesTable, readNotes } from "./table";

// All data here is made up.
function makeNote(item: NoteItem, text = "A reason."): Note {
  return { item, name: "Name", text, author: "test.author", savedAt: "2026-12-24T10:15Z" };
}
const question = (id: string, text?: string) => makeNote({ kind: "question", id }, text);
const rename = (formName: string, newName: string) => ({ op: "change-system-id", formName, newName }) as const;

const set = { questionPages: [{ questionPageId: "PageRoof", questions: [{ formName: "RoofAge" }] }] } as unknown as QuestionSet;
const scheme = { schemeId: 410, set, ruleIds: [1234], endorsementIds: [77] };

describe("noteState", () => {
  it.each([
    [{ kind: "scheme", id: "410" }, "found"],
    [{ kind: "scheme", id: "411" }, "gone"],
    [{ kind: "page", id: "PageRoof" }, "found"],
    [{ kind: "page", id: "RoofAge" }, "gone"],
    [{ kind: "question", id: "RoofAge" }, "found"],
    [{ kind: "question", id: "roofage" }, "gone"],
    [{ kind: "rule", id: "1234" }, "found"],
    [{ kind: "rule", id: "77" }, "gone"],
    [{ kind: "endorsement", id: "77" }, "found"],
    [{ kind: "endorsement", id: "78" }, "gone"],
  ] as const)("gives %j the state %s", (item, state) => expect(noteState(makeNote(item), scheme)).toBe(state));

  it("does not say that an item is gone when Assist did not read its list", () => {
    const unread = { schemeId: 410, set: null, ruleIds: null, endorsementIds: null };
    for (const kind of ["page", "question", "rule", "endorsement"] as const) expect(noteState(makeNote({ kind, id: "1" }), unread)).toBe("not-checked");
  });

  it("keeps a note in the table when its item is gone", () => {
    const gone = makeNote({ kind: "rule", id: "999" });
    const table = notesTable(putNote([gone], question("RoofAge")));
    const read = table.ok ? readNotes(table.table) : table;
    expect(read.ok && read.notes).toContainEqual(gone);
  });
});

describe("putNote", () => {
  it("replaces the note of the same item only", () => {
    const [a, b] = [question("A"), question("B")];
    expect(putNote([a, b], question("A", "new"))).toEqual([question("A", "new"), b]);
    expect(putNote([a], b)).toEqual([a, b]);
  });

  it("does not replace the note of an item that differs in case", () => {
    expect(putNote([question("A", "old")], question("a", "new"))).toHaveLength(2);
  });
});

describe("renameNotes", () => {
  it("gives the note the new key and changes nothing else", () => {
    const other = makeNote({ kind: "page", id: "RoofAge" });
    expect(renameNotes([question("RoofAge", "why"), other], [rename("RoofAge", "RoofYears")])).toEqual({ ok: true, notes: [question("RoofYears", "why"), other], moved: 1 });
  });

  it("moves nothing for a question with no note, or for a column", () => {
    const notes = [question("Claims")];
    expect(renameNotes(notes, [rename("RoofAge", "RoofYears"), { op: "change-system-id", formName: "Claims", column: "Date", newName: "Day" }])).toEqual({ ok: true, notes, moved: 0 });
  });

  it("applies a group together, so two questions can swap their names", () => {
    expect(renameNotes([question("A", "a"), question("B", "b")], [rename("A", "B"), rename("B", "A")])).toEqual({ ok: true, notes: [question("B", "a"), question("A", "b")], moved: 2 });
  });

  it("changes only the case of a name", () => {
    expect(renameNotes([question("RoofAge")], [rename("RoofAge", "roofAge")])).toEqual({ ok: true, notes: [question("roofAge")], moved: 1 });
  });

  it.each(["RoofYears", "roofyears"])("refuses when the key %s has a note already, and names both items", (taken) => {
    expect(renameNotes([question("RoofAge", "a"), question(taken, "b")], [rename("RoofAge", "RoofYears")])).toEqual({
      ok: false,
      conflicts: [{ from: "question:RoofAge", to: "question:RoofYears" }],
    });
  });
});

describe("shortItemName", () => {
  it("puts a name on one line and marks a cut", () => {
    expect(shortItemName(" Age of\r\n the  roof ")).toBe("Age of the roof");
    expect(shortItemName("a".repeat(250))).toBe("a".repeat(250));
    expect(shortItemName(`${"a".repeat(246)}\ud83c\udfe0${"b".repeat(9)}`)).toBe(`${"a".repeat(246)}...`);
  });
});
