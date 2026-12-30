import { describe, expect, it } from "vitest";
import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { applyNoteMoves, planNoteMoves, sameNoteMoves, type NoteMoves } from "./move";
import type { Note } from "./note";

// Slice 13 Task 29: the move of the notes with a change of system ids. All data is made up.

const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "PageRoof", questions: names.map((formName) => ({ formName, columns: [] })) }] }) as unknown as QuestionSet;
const rename = (formName: string, newName: string, column?: string): ChangeSystemId => ({ op: "change-system-id", formName, newName, ...(column === undefined ? {} : { column }) });
const noteOn = (id: string, text = `Why ${id}.`): Note => ({ item: { kind: "question", id }, name: id, text, author: "test.author", savedAt: "2026-12-24T10:15Z" });
const read = (...notes: Note[]) => ({ ok: true, notes }) as const;
const keys = (notes: readonly Note[]) => notes.map(({ item, text }) => `${item.id}=${text}`);

const SWAP = [rename("A", "B"), rename("B", "A")];

describe("planNoteMoves", () => {
  it("gives one record for each note that moves, with keys and a hash, and with no text or author", () => {
    const plan = planNoteMoves(read(noteOn("RoofAge", "Old roofs leak."), noteOn("Other")), [rename("RoofAge", "RoofYears")], setOf("RoofAge", "Other"));
    expect(plan).toMatchObject({ records: [{ kind: "note", n: 1, from: "question:RoofAge", to: "question:RoofYears" }], problems: [] });
    expect(JSON.stringify(plan!.records)).not.toMatch(/leak|author/);
  });

  it("is undefined when the change is on columns only, also when Assist did not read the notes", () => {
    expect(planNoteMoves({ ok: false, message: "No." }, [rename("Items", "Items_New", "Value")], setOf("Items"))).toBeUndefined();
  });

  it("gives the problems, and the moves that can still apply", () => {
    const plan = planNoteMoves(read(noteOn("A"), noteOn("New"), noteOn("C")), [rename("A", "New"), rename("C", "D")], setOf("A", "C"));
    expect(plan?.records.map(({ to }) => to)).toEqual(["question:D"]);
    expect(plan?.problems.length).toBeGreaterThan(0);
  });

  it("keeps the reason when Assist did not read the notes", () => {
    expect(planNoteMoves({ ok: false, message: "No." }, [rename("A", "B")], setOf("A"))).toMatchObject({ records: [], problems: [], failed: "No." });
  });
});

describe("applyNoteMoves", () => {
  const recordsOf = (notes: Note[], changes: ChangeSystemId[], set: QuestionSet) => planNoteMoves(read(...notes), changes, set)!.records;

  it("moves a swap one time, and a second run does not change the names back", () => {
    const notes = [noteOn("A"), noteOn("B")];
    const records = recordsOf(notes, SWAP, setOf("A", "B"));
    const first = applyNoteMoves(notes, records);
    expect(first.kind === "waiting" && keys(first.notes)).toEqual(["B=Why A.", "A=Why B."]);
    expect(first.kind === "waiting" && applyNoteMoves(first.notes, records)).toEqual({ kind: "moved" });
  });

  it("moves a chain one time", () => {
    const notes = [noteOn("A"), noteOn("B")];
    const records = recordsOf(notes, [rename("A", "B"), rename("B", "C")], setOf("A", "B"));
    const first = applyNoteMoves(notes, records);
    expect(first.kind === "waiting" && keys(first.notes)).toEqual(["B=Why A.", "C=Why B."]);
    expect(first.kind === "waiting" && applyNoteMoves(first.notes, records)).toEqual({ kind: "moved" });
  });

  it("moves the newer text of a note when only the old key is there", () => {
    const records = recordsOf([noteOn("A")], [rename("A", "B")], setOf("A"));
    const result = applyNoteMoves([noteOn("A", "A newer text.")], records);
    expect(result.kind === "waiting" && keys(result.notes)).toEqual(["B=A newer text."]);
    expect(applyNoteMoves([noteOn("B", "A newer text.")], records)).toEqual({ kind: "moved" });
  });

  it.each<[string, Note[]]>([
    ["a text of the swap changed", [noteOn("A", "Another text."), noteOn("B")]],
    ["the note is gone", [noteOn("Other")]],
    ["only one of the two notes moved", [noteOn("A", "Why B."), noteOn("B")]],
  ])("does nothing when %s", (_, now) => {
    const records = recordsOf([noteOn("A"), noteOn("B")], SWAP, setOf("A", "B"));
    expect(applyNoteMoves(now, records)).toEqual({ kind: "changed" });
  });
});

describe("sameNoteMoves", () => {
  const set = setOf("A", "B");
  const plan = (...notes: Note[]) => planNoteMoves(read(...notes), [rename("A", "New")], set)!;
  const failed = planNoteMoves({ ok: false, message: "No." }, [rename("A", "New")], set)!;
  it.each<[string, NoteMoves, NoteMoves, boolean]>([
    ["the same notes", plan(noteOn("A")), plan(noteOn("A"), noteOn("B")), true],
    ["a new text", plan(noteOn("A")), plan(noteOn("A", "Another text.")), false],
    ["a new note on the old system id", plan(), plan(noteOn("A")), false],
    ["a new problem", plan(noteOn("A")), plan(noteOn("A"), noteOn("New")), false],
    ["a read that fails now", plan(noteOn("A")), failed, false],
    ["two reads that fail", failed, { ...failed, failed: "Another reason." }, true],
    ["a read that failed, and now there is nothing to move", failed, plan(noteOn("B")), true],
    ["a read that failed, and now there is a note to move", failed, plan(noteOn("A")), false],
  ])("%s", (_, before, now, same) => expect(sameNoteMoves(before, now)).toBe(same));
});
