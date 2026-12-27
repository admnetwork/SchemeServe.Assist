import { describe, expect, it } from "vitest";
import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { planNoteMoves } from "./move";
import type { Note } from "./note";

// Slice 13 Task 32: what the person reads before the decision about a note that cannot move. All data is made up.

const setOf = (...names: string[]) => ({ questionPages: [{ questionPageId: "PageRoof", questions: names.map((formName) => ({ formName, columns: [] })) }] }) as unknown as QuestionSet;
const rename = (formName: string, newName: string): ChangeSystemId => ({ op: "change-system-id", formName, newName });
const noteOn = (id: string): Note => ({ item: { kind: "question", id }, name: id, text: `Why ${id}.`, author: `author.of.${id}`, savedAt: "2026-12-24T10:15Z" });
const conflictsOf = (ids: readonly string[], changes: readonly ChangeSystemId[], set: QuestionSet) => planNoteMoves({ ok: true, notes: ids.map(noteOn) }, changes, set)!.conflicts.map(({ notes }) => notes.map(({ note, text }) => [note?.text, text]));

const KEEPS = (id: string) => `The note on the question ${id} keeps this system id.`;
const NOWHERE = 'After the change, no question has this system id, so the note shows as "Item not found".';

describe("the conflicts of the notes", () => {
  it("give one conflict with the two notes, and what happens to each one", () => {
    expect(conflictsOf(["A", "B"], [rename("A", "B")], setOf("A"))).toEqual([
      [
        ["Why A.", `${KEEPS("A")} It cannot move to the question B, because another note has that system id, or also moves to it. ${NOWHERE}`],
        ["Why B.", `${KEEPS("B")} After the change, it shows on the question "B", which was "A".`],
      ],
    ]);
  });

  it("give one conflict for a chain, and no line for a note that moves", () => {
    const conflicts = conflictsOf(["A", "B", "C", "D"], [rename("A", "B"), rename("B", "C"), rename("D", "E")], setOf("A", "B", "D"));
    expect(conflicts.map((notes) => notes.map(([text]) => text))).toEqual([["Why A.", "Why B.", "Why C."]]);
    expect(conflicts[0][0][1]).toBe(`${KEEPS("A")} It cannot move to the question B, because it moves together with another note that cannot move. ${NOWHERE}`);
  });

  it("keep two conflicts apart", () => {
    expect(conflictsOf(["A", "B", "C", "D"], [rename("A", "B"), rename("C", "D")], setOf("A", "C"))).toHaveLength(2);
  });

  it("give an old note that a question would show, also when no note moves", () => {
    expect(conflictsOf(["B"], [rename("A", "B")], setOf("A"))).toEqual([[["Why B.", `${KEEPS("B")} After the change, it shows on the question "B", which was "A".`]]]);
  });

  it("say which system id the person can use when the lookup cannot hold the new one", () => {
    const [[[, text]]] = conflictsOf(["A"], [rename("A", "Caf\u0113")], setOf("A"));
    expect(text).toContain('A lookup of SchemeServe cannot hold the character "\u0113" (U+0113) in the key of a note. Use a system id with no such character.');
    expect(conflictsOf(["A"], [rename("A", "a".repeat(900))], setOf("A"))[0][0][1]).toContain("The new key is not valid. Use a shorter system id.");
  });

  it("give the cause when two notes move to system ids that differ only in case", () => {
    const [notes] = conflictsOf(["A", "B"], [rename("A", "Store"), rename("B", "STORE")], setOf("A", "B"));
    expect(notes.map(([, text]) => text)).toEqual([
      `${KEEPS("A")} It cannot move to the question Store, because another note has that system id, or also moves to it. ${NOWHERE}`,
      `${KEEPS("B")} It cannot move to the question STORE, because another note has that system id, or also moves to it. ${NOWHERE}`,
    ]);
  });

  it("do not say that no question has the system id when two questions have it with a difference only in case", () => {
    const [notes] = conflictsOf(["roofage", "RoofType"], [rename("RoofAge", "RoofType"), rename("Claims", "ROOFAGE"), rename("Cellar", "RoofAGE")], setOf("RoofAge", "Claims", "Cellar"));
    expect(notes[0]).toEqual([
      "Why roofage.",
      `${KEEPS("roofage")} It cannot move to the question RoofType, because another note has that system id, or also moves to it. After the change, two system ids differ only in case, so the note shows as "Item not found".`,
    ]);
  });

  it("say that two system ids differ only in case", () => {
    expect(conflictsOf(["roofage"], [rename("Claims", "ROOFAGE")], setOf("RoofAge", "Claims"))).toEqual([
      [["Why roofage.", `${KEEPS("roofage")} After the change, two system ids differ only in case, so the note shows as "Item not found".`]],
    ]);
  });
});
