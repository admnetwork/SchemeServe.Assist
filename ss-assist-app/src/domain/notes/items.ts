import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { foldKey, itemKey, keyProblem, letterText, type KeyProblem, type Note, type NoteItem } from "./note";
import { shown } from "./table";

// The match of a note to its item, and the move of a note after a change of a system id. Pure functions. No function
// here drops a note.

// The items of a scheme. null means that Assist did not read the list, or that the read failed.
export type SchemeItems = {
  readonly schemeId: number;
  readonly set: QuestionSet | null;
  readonly ruleIds: readonly number[] | null;
  readonly endorsementIds: readonly number[] | null;
};

// "gone": the UI shows "Item not found". "not-checked": Assist did not read the list, so it does not know.
export type NoteState = "found" | "gone" | "not-checked";

function idsOf({ kind }: NoteItem, items: SchemeItems): readonly (string | number | null)[] | null {
  switch (kind) {
    case "scheme":
      return [items.schemeId];
    case "page":
      return items.set?.questionPages.map((page) => page.questionPageId) ?? null;
    case "question":
      return items.set?.questionPages.flatMap((page) => page.questions.map((question) => question.formName)) ?? null;
    case "rule":
      return items.ruleIds;
    case "endorsement":
      return items.endorsementIds;
  }
}

// The id of the item that a note belongs to, "gone", or "not-checked".
// An item with the exact id wins. Else the note belongs to the one item whose id differs only in case, because Core sees
// the two keys as one key. With two such items, the note belongs to neither.
function ownerOf({ item }: Note, items: SchemeItems): { id: string } | "gone" | "not-checked" {
  const ids = idsOf(item, items);
  if (ids === null) return "not-checked";
  const known = new Set(ids.flatMap((id) => (id === null ? [] : [String(id)])));
  if (known.has(item.id)) return { id: item.id };
  const alike = [...known].filter((id) => foldKey(id) === foldKey(item.id));
  return alike.length === 1 ? { id: alike[0] } : "gone";
}

export function noteState(note: Note, items: SchemeItems): NoteState {
  const owner = ownerOf(note, items);
  return typeof owner === "string" ? owner : "found";
}

// The notes with this note in place of the note of the same item, or at the end. The item takes over a note whose key
// differs only in case, when no item has the old case. When two real items differ only in case, both notes stay, and
// notesTable refuses them with "same-key". So a save never replaces the note of another item.
export function putNote(notes: readonly Note[], note: Note, items: SchemeItems): Note[] {
  const key = itemKey(note.item);
  const isOwn = (old: Note) => {
    if (itemKey(old.item) === key) return true;
    const owner = ownerOf(old, items);
    return old.item.kind === note.item.kind && typeof owner !== "string" && owner.id === note.item.id;
  };
  const at = notes.findIndex(isOwn);
  return at < 0 ? [...notes, note] : notes.map((old, index) => (index === at ? note : old));
}

// Why a note did not move. from and to are the keys.
// - taken: other is the key of a note that has the new key, or that also moves to it.
// - bad-key, bad-letter: the lookup cannot hold the new key.
// - linked: the move is part of a swap or a chain, and another move of it cannot apply.
export type NoteMoveProblem = { from: string; to: string } & ({ kind: "taken"; other: string } | KeyProblem | { kind: "linked" });

type Move = { index: number; from: string; to: string; id: string };

function linked(a: Move, b: Move): boolean {
  const [aFrom, aTo, bFrom, bTo] = [a.from, a.to, b.from, b.to].map(foldKey);
  return aTo === bFrom || bTo === aFrom || aTo === bTo;
}

// The notes after the changes of system ids of one proposal. items is the scheme before the changes, because each change
// names a system id of that set. Only the key changes: the text, the author, and the date stay. A column has no note.
// The moves apply together. A move that cannot apply stays out, with each move that is linked to it, and the other notes
// move. So a swap or a chain moves as a whole or not at all, and no note is lost. The spec does not give a merge.
export function renameNotes(notes: readonly Note[], changes: readonly ChangeSystemId[], items: SchemeItems): { notes: Note[]; moved: number; problems: NoteMoveProblem[] } {
  const newNames = new Map(changes.filter(({ column }) => column === undefined).map(({ formName, newName }) => [formName, newName]));
  const moves = notes.flatMap((note, index): Move[] => {
    if (note.item.kind !== "question") return [];
    const owner = ownerOf(note, items);
    const id = newNames.get(typeof owner === "string" ? note.item.id : owner.id);
    return id === undefined ? [] : [{ index, from: itemKey(note.item), to: itemKey({ kind: "question", id }), id }];
  });

  const moving = new Set(moves.map(({ index }) => index));
  const staying = new Map(notes.flatMap(({ item }, index) => (moving.has(index) ? [] : [[foldKey(itemKey(item)), itemKey(item)] as const])));
  const problems = new Map<Move, NoteMoveProblem>();
  for (const move of moves) {
    const { from, to } = move;
    const problem = keyProblem(to);
    const other = staying.get(foldKey(to)) ?? moves.find((later) => later !== move && foldKey(later.to) === foldKey(to))?.from;
    if (problem !== undefined) problems.set(move, { ...problem, from, to });
    else if (other !== undefined) problems.set(move, { kind: "taken", from, to, other });
  }
  // A Map loop also visits the entries that the loop adds, so the links spread through a whole chain.
  for (const [blocked] of problems) {
    for (const move of moves) if (!problems.has(move) && linked(blocked, move)) problems.set(move, { kind: "linked", from: move.from, to: move.to });
  }

  const ids = new Map(moves.filter((move) => !problems.has(move)).map(({ index, id }) => [index, id]));
  return {
    notes: notes.map((note, index) => {
      const id = ids.get(index);
      return id === undefined ? note : { ...note, item: { ...note.item, id } };
    }),
    moved: ids.size,
    problems: moves.flatMap((move) => problems.get(move) ?? []),
  };
}

function moveReason(problem: NoteMoveProblem): string {
  switch (problem.kind) {
    case "taken":
      return `The note ${shown(problem.other)} stops the move. Decide which text to keep.`;
    case "linked":
      return "It moves together with another note that cannot move.";
    case "bad-key":
      return "The new key is not valid. Use a shorter system id.";
    case "bad-letter":
      return `${letterText(problem.letter)} Use a system id with no such character.`;
  }
}

// One note that did not move, in words, for the person. Render it as plain text.
export function noteMoveText(problem: NoteMoveProblem): string {
  return `The note of ${shown(problem.from)} did not move to ${shown(problem.to)}. ${moveReason(problem)}`;
}

const NAME_LIMIT = 250;

// The name of an item for the Name column, on one line. It is only a label, so a long name gets a cut with a mark.
export function shortItemName(name: string): string {
  const line = name.replace(/\s+/g, " ").trim();
  if (line.length <= NAME_LIMIT) return line;
  return `${line.slice(0, NAME_LIMIT - 3).replace(/[\ud800-\udbff]$/, "")}...`;
}
