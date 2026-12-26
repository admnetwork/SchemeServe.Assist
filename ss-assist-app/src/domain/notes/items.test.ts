import { describe, expect, it } from "vitest";
import type { QuestionSet } from "../question-set/types";
import { itemKey, type Note, type NoteItem } from "./note";
import { newQuestionNames, noteIndex, noteMoveText, noteOf, notesOnNewQuestions, noteState, putNote, renameNotes, shortItemName } from "./items";
import { notesTable, readNotes } from "./table";

// All data here is made up.
function makeNote(item: NoteItem, text = "A reason."): Note {
  return { item, name: "Name", text, author: "test.author", savedAt: "2026-12-24T10:15Z" };
}
const question = (id: string, text?: string) => makeNote({ kind: "question", id }, text);
const rename = (formName: string, newName: string) => ({ op: "change-system-id", formName, newName }) as const;

const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "PageRoof", questions: names.map((formName) => ({ formName })) }] }) as unknown as QuestionSet;
const itemsOf = (...names: string[]) => ({ ...scheme, set: setOf(...names) });
const scheme = { schemeId: 410, set: setOf("RoofAge"), ruleIds: [1234], endorsementIds: [77] };

describe("noteState", () => {
  it.each([
    [{ kind: "scheme", id: "410" }, "found"],
    [{ kind: "scheme", id: "411" }, "gone"],
    [{ kind: "page", id: "PageRoof" }, "found"],
    [{ kind: "page", id: "RoofAge" }, "gone"],
    [{ kind: "question", id: "RoofAge" }, "found"],
    [{ kind: "question", id: "roofage" }, "found"],
    [{ kind: "rule", id: "1234" }, "found"],
    [{ kind: "rule", id: "77" }, "gone"],
    [{ kind: "endorsement", id: "77" }, "found"],
    [{ kind: "endorsement", id: "78" }, "gone"],
  ] as const)("gives %j the state %s", (item, state) => expect(noteState(makeNote(item), scheme)).toBe(state));

  it("gives a note to the item with its exact case, and to no item when two others match", () => {
    expect(noteState(question("roofage"), itemsOf("RoofAge", "ROOFAGE"))).toBe("gone");
    expect(noteState(question("RoofAge"), itemsOf("RoofAge", "ROOFAGE"))).toBe("found");
  });

  it("does not say that an item is gone when Assist did not read its list", () => {
    const unread = { schemeId: 410, set: null, ruleIds: null, endorsementIds: null };
    for (const kind of ["page", "question", "rule", "endorsement"] as const) expect(noteState(makeNote({ kind, id: "1" }), unread)).toBe("not-checked");
  });

  it("does not say that a page or a question is gone when the open set is not the Saved set", () => {
    const published = { ...scheme, isPublished: true };
    expect((["page", "question", "rule"] as const).map((kind) => noteState(makeNote({ kind, id: "1" }), published))).toEqual(["not-checked", "not-checked", "gone"]);
    expect(noteState(question("roofage"), published)).toBe("found");
  });

  it("keeps a note in the table when its item is gone", () => {
    const gone = makeNote({ kind: "rule", id: "999" });
    const table = notesTable(putNote([gone], question("RoofAge"), scheme));
    const read = table.ok ? readNotes(table.table) : table;
    expect(read.ok && read.notes).toContainEqual(gone);
  });
});

describe("noteOf", () => {
  const notes = [question("A", "a"), question("B", "b"), makeNote({ kind: "page", id: "C" })];
  it.each([
    ["the exact id", "A", itemsOf("A", "B"), "a"],
    ["an id that differs only in case, when no item has the old case", "a", itemsOf("a", "B"), "a"],
    ["no note when two real items differ only in case", "a", itemsOf("a", "A"), undefined],
    ["no note when Assist did not read the set", "a", { ...scheme, set: null }, undefined],
    ["the exact id when Assist did not read the set", "A", { ...scheme, set: null }, "a"],
    ["no note of another kind", "C", itemsOf("C"), undefined],
  ])("finds %s", (_, id, items, text) => {
    const found = noteOf(notes, { kind: "question", id }, items);
    expect(found?.text).toBe(text);
    // A save replaces the note that noteOf finds, and no other note.
    expect(putNote(notes, question(id, "new"), items)).toHaveLength(found === undefined ? 4 : 3);
  });
});

describe("noteIndex", () => {
  it.each([
    ["the exact case", [question("RoofAge"), question("Claims")], itemsOf("RoofAge", "Claims", "Other")],
    ["another case", [question("roofage"), question("Claims")], itemsOf("RoofAge", "Claims")],
    ["the exact case and another case", [question("roofage", "other"), question("RoofAge", "exact")], itemsOf("RoofAge")],
    ["two items that differ only in case", [question("roofage")], itemsOf("RoofAge", "ROOFAGE")],
    ["a set that Assist did not read", [question("RoofAge")], { ...scheme, set: null }],
  ])("gives the same note as noteOf with %s", (_, notes, items) => {
    const index = noteIndex(notes, items);
    const ids = ["RoofAge", "ROOFAGE", "roofage", "Claims", "Other"];
    // An editor opens only for an item of the scheme, so only those ids and the keys of the notes count.
    const known = items.set === null ? ids : ids.filter((id) => items.set.questionPages[0].questions.some(({ formName }) => formName === id) || notes.some((note) => note.item.id === id));
    expect(known.length).toBeGreaterThan(0);
    for (const id of known) expect(index.get(itemKey({ kind: "question", id }))).toBe(noteOf(notes, { kind: "question", id }, items));
  });

  it("holds the notes of each kind", () => {
    const notes = [makeNote({ kind: "scheme", id: "410" }), makeNote({ kind: "page", id: "pageroof" }), makeNote({ kind: "rule", id: "1234" }), makeNote({ kind: "endorsement", id: "77" })];
    const index = noteIndex(notes, scheme);
    expect(["scheme:410", "page:PageRoof", "rule:1234", "endorsement:77"].map((key) => index.get(key))).toEqual(notes);
  });
});

describe("the notes that a new question gets", () => {
  it("names each question that only the new set has", () => {
    expect(newQuestionNames(setOf("RoofAge", "Claims"), setOf("RoofAge", "Claims", "RoofType", "claims"))).toEqual(["RoofType", "claims"]);
  });

  it("gives an old note with the system id of a new question, also in another case", () => {
    const old = question("rooftype", "old");
    expect(notesOnNewQuestions([old, question("RoofAge")], ["RoofType"], setOf("RoofAge"))).toEqual([{ name: "RoofType", note: old }]);
  });

  it("gives no note that belongs to a question of the set before, and no note of another kind", () => {
    const notes = [question("RoofAge"), makeNote({ kind: "page", id: "RoofType" })];
    expect(notesOnNewQuestions(notes, ["RoofType", "ROOFAGE"], setOf("RoofAge"))).toEqual([]);
  });
});

describe("putNote", () => {
  it("replaces the note of the same item only", () => {
    const [a, b] = [question("A"), question("B")];
    expect(putNote([a, b], question("A", "new"), itemsOf("A", "B"))).toEqual([question("A", "new"), b]);
    expect(putNote([a], b, itemsOf("A", "B"))).toEqual([a, b]);
  });

  it("takes over a note whose key differs only in case, when no item has the old case", () => {
    const saved = putNote([question("A", "old")], question("a", "new"), itemsOf("a"));
    expect(saved).toEqual([question("a", "new")]);
    expect(notesTable(saved).ok).toBe(true);
  });

  it.each([
    ["two real items differ only in case", itemsOf("A", "a")],
    ["Assist did not read the set", { ...scheme, set: null }],
  ])("keeps both notes when %s, and the table then says so", (_, items) => {
    const saved = putNote([question("A", "old")], question("a", "new"), items);
    expect(saved).toHaveLength(2);
    expect(notesTable(saved)).toEqual({ ok: false, issues: [{ kind: "same-key", key: "question:a", other: "question:A" }] });
  });
});

describe("renameNotes", () => {
  it("gives the note the new key and changes nothing else", () => {
    const other = makeNote({ kind: "page", id: "RoofAge" });
    expect(renameNotes([question("RoofAge", "why"), other], [rename("RoofAge", "RoofYears")], setOf("RoofAge"))).toEqual({ notes: [question("RoofYears", "why"), other], moved: 1, problems: [] });
  });

  it("moves nothing for a question with no note, or for a column", () => {
    const notes = [question("Claims")];
    const changes = [rename("RoofAge", "RoofYears"), { op: "change-system-id", formName: "Claims", column: "Date", newName: "Day" } as const];
    expect(renameNotes(notes, changes, setOf("RoofAge", "Claims"))).toEqual({ notes, moved: 0, problems: [] });
  });

  it("moves a swap and a chain together", () => {
    const notes = [question("A", "a"), question("B", "b")];
    expect(renameNotes(notes, [rename("A", "B"), rename("B", "A")], setOf("A", "B"))).toEqual({ notes: [question("B", "a"), question("A", "b")], moved: 2, problems: [] });
    expect(renameNotes(notes, [rename("A", "B"), rename("B", "C")], setOf("A", "B"))).toEqual({ notes: [question("B", "a"), question("C", "b")], moved: 2, problems: [] });
  });

  it("changes only the case of a name", () => {
    expect(renameNotes([question("RoofAge")], [rename("RoofAge", "roofAge")], setOf("RoofAge"))).toEqual({ notes: [question("roofAge")], moved: 1, problems: [] });
  });

  it("moves a note whose key differs from the item only in case", () => {
    expect(renameNotes([question("roofage")], [rename("RoofAge", "RoofYears")], setOf("RoofAge")).notes).toEqual([question("RoofYears")]);
    const two = setOf("RoofAge", "roofage");
    expect(renameNotes([question("roofage")], [rename("RoofAge", "RoofYears")], two)).toEqual({ notes: [question("roofage")], moved: 0, problems: [] });
  });

  it.each(["RoofYears", "roofyears"])("keeps both notes when the key %s has a note already, and moves the others", (taken) => {
    const notes = [question("RoofAge", "a"), question(taken, "b"), question("Claims", "c")];
    expect(renameNotes(notes, [rename("RoofAge", "RoofYears"), rename("Claims", "Losses")], setOf("RoofAge", "Claims"))).toEqual({
      notes: [notes[0], notes[1], question("Losses", "c")],
      moved: 1,
      problems: [
        { kind: "taken", from: "question:RoofAge", to: "question:RoofYears", other: `question:${taken}` },
        { kind: "other-item", note: `question:${taken}`, was: null, now: { before: "RoofAge", after: "RoofYears" } },
      ],
    });
  });

  it("moves no part of a chain when one move of it cannot apply", () => {
    const notes = ["A", "B", "C", "X"].map((id) => question(id, id));
    const result = renameNotes(notes, [rename("A", "B"), rename("B", "C"), rename("C", "X")], setOf("A", "B", "C"));
    expect(result).toEqual({
      notes,
      moved: 0,
      problems: [
        { kind: "linked", from: "question:A", to: "question:B" },
        { kind: "linked", from: "question:B", to: "question:C" },
        { kind: "other-item", note: "question:B", was: { before: "B", after: "C" }, now: { before: "A", after: "B" } },
        { kind: "taken", from: "question:C", to: "question:X", other: "question:X" },
        { kind: "other-item", note: "question:C", was: { before: "C", after: "X" }, now: { before: "B", after: "C" } },
        { kind: "other-item", note: "question:X", was: null, now: { before: "C", after: "X" } },
      ],
    });
  });

  it("refuses two notes with one new key", () => {
    const notes = [question("A"), question("B")];
    const { problems, ...rest } = renameNotes(notes, [rename("A", "C"), rename("B", "c")], setOf("A", "B"));
    expect(rest).toEqual({ notes, moved: 0 });
    expect(problems).toEqual([
      { kind: "taken", from: "question:A", to: "question:C", other: "question:B" },
      { kind: "taken", from: "question:B", to: "question:c", other: "question:A" },
    ]);
  });

  it("takes the letters of Windows-1252, and names another letter", () => {
    for (const id of ["Pr\u20ac", "R\u2019s"]) {
      const { notes, problems } = renameNotes([question("RoofAge")], [rename("RoofAge", id)], setOf("RoofAge"));
      expect(problems).toEqual([]);
      expect(notesTable(notes).ok).toBe(true);
    }
    expect(renameNotes([question("RoofAge")], [rename("RoofAge", "Caf\u0113")], setOf("RoofAge"))).toEqual({
      notes: [question("RoofAge")],
      moved: 0,
      problems: [{ kind: "bad-letter", from: "question:RoofAge", to: "question:Caf\u0113", letter: "\u0113" }],
    });
    expect(renameNotes([question("RoofAge")], [rename("RoofAge", "a".repeat(900))], setOf("RoofAge")).problems[0].kind).toBe("bad-key");
  });

  it("reports an old note that the renamed question would show, also when no note moves", () => {
    const notes = [question("B", "old")];
    expect(renameNotes(notes, [rename("A", "B")], setOf("A"))).toEqual({
      notes,
      moved: 0,
      problems: [{ kind: "other-item", note: "question:B", was: null, now: { before: "A", after: "B" } }],
    });
  });

  it("reports a note that loses its question because two ids now differ only in case", () => {
    const notes = [question("roofage")];
    expect(renameNotes(notes, [rename("Claims", "ROOFAGE")], setOf("RoofAge", "Claims"))).toEqual({
      notes,
      moved: 0,
      problems: [{ kind: "other-item", note: "question:roofage", was: { before: "RoofAge", after: "RoofAge" }, now: null }],
    });
  });

  it("keeps the text and the owner of each generated note, or reports the note", () => {
    // A fixed seed, so a failure repeats.
    let seed = 79;
    const next = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * limit);
    };
    const names = ["A", "a", "B", "b", "C", "c", "D", "E", "\u0113"];
    const some = (chance: number) => names.map((name) => ({ name, order: next(1000), take: next(100) < chance })).filter(({ take }) => take).sort((a, b) => a.order - b.order).map(({ name }) => name);
    // The place of the question that a note belongs to, or -1. It does not use the code under test.
    const owner = (id: string, ids: readonly string[]) => {
      if (ids.includes(id)) return ids.indexOf(id);
      const alike = ids.filter((other) => other.toLowerCase() === id.toLowerCase());
      return alike.length === 1 ? ids.indexOf(alike[0]) : -1;
    };
    let reported = 0;
    let moved = 0;
    for (let run = 0; run < 20000; run += 1) {
      const before = some(50);
      const after = before.map((name) => (next(2) === 0 ? names[next(names.length)] : name));
      if (new Set(after).size < after.length) continue;
      const ids = some(50).filter((id, index, all) => id !== "\u0113" && all.findIndex((other) => other.toLowerCase() === id.toLowerCase()) === index);
      const notes = ids.map((id, index) => question(id, `text ${index}`));
      const changes = before.flatMap((name, index) => (after[index] === name ? [] : [rename(name, after[index])]));
      const result = renameNotes(notes, changes, setOf(...before));
      expect(result.notes.map(({ text }) => text)).toEqual(notes.map(({ text }) => text));
      expect(notesTable(result.notes).ok).toBe(true);
      const keys = new Set(result.problems.map((problem) => (problem.kind === "other-item" ? problem.note : problem.from)));
      const changedOwner = notes.filter(({ item }, index) => owner(item.id, before) !== owner(result.notes[index].item.id, after));
      expect([...keys].sort(), JSON.stringify({ before, after, ids })).toEqual(changedOwner.map(({ item }) => `question:${item.id}`).sort());
      // The text of a note that shows on a question is wrong only when an "other-item" entry names the note.
      for (const [index, { item }] of notes.entries()) {
        const now = owner(result.notes[index].item.id, after);
        if (now < 0 || now === owner(item.id, before)) continue;
        expect(result.problems).toContainEqual(expect.objectContaining({ kind: "other-item", note: `question:${item.id}`, now: { before: before[now], after: after[now] } }));
      }
      reported += keys.size;
      moved += result.moved;
    }
    expect(reported).toBeGreaterThan(500);
    expect(moved).toBeGreaterThan(500);
  });

  it.each([
    [{ kind: "taken", from: "question:A", to: "question:B", other: "question:b" }, 'The note on the question A did not move to the question B. The note on the question b stops the move. Decide which text to keep.'],
    [{ kind: "linked", from: "question:A", to: "question:B" }, 'The note on the question A did not move to the question B. It moves together with another note that cannot move.'],
    [{ kind: "bad-key", from: "question:A", to: "question:B" }, 'The note on the question A did not move to the question B. The new key is not valid. Use a shorter system id.'],
    [{ kind: "bad-letter", from: "question:A", to: "question:\u0113", letter: "\u0113" }, 'The note on the question A did not move to the question "\u0113". A lookup of SchemeServe cannot hold the character "\u0113" (U+0113) in the key of a note. Use a system id with no such character.'],
    [{ kind: "other-item", note: "question:B", was: null, now: { before: "A", after: "B" } }, 'The note on the question B belonged to a question that is gone. After the change, it would show on the question "B", which was "A". Decide which text to keep before you save the change.'],
    [{ kind: "other-item", note: "question:B", was: { before: "B", after: "C" }, now: { before: "A", after: "B" } }, 'The note on the question B belonged to the question "B", which becomes "C". After the change, it would show on the question "B", which was "A". Decide which text to keep before you save the change.'],
    [{ kind: "other-item", note: "question:a", was: { before: "A", after: "A" }, now: null }, 'The note on the question a belonged to the question "A". After the change, it would show on no question, because two system ids differ only in case. Use another system id.'],
  ] as const)("gives a text for %j", (problem, text) => expect(noteMoveText(problem)).toBe(text));
});

describe("shortItemName", () => {
  it("puts a name on one line and marks a cut", () => {
    expect(shortItemName(" Age of\r\n the  roof ")).toBe("Age of the roof");
    expect(shortItemName("a".repeat(250))).toBe("a".repeat(250));
    expect(shortItemName(`${"a".repeat(246)}\ud83c\udfe0${"b".repeat(9)}`)).toBe(`${"a".repeat(246)}...`);
  });
});
