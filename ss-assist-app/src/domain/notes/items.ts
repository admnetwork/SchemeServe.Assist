import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { foldKey, itemKey, type Note, type NoteItem } from "./note";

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

// The match is with case, as Core matches form names.
export function noteState({ item }: Note, items: SchemeItems): NoteState {
  const ids = idsOf(item, items);
  if (ids === null) return "not-checked";
  return ids.some((id) => id !== null && String(id) === item.id) ? "found" : "gone";
}

// The notes with this note in place of the note of the same item, or at the end. Two items that differ only in case stay
// two notes, and notesTable then refuses them. So a save never replaces the note of another item.
export function putNote(notes: readonly Note[], note: Note): Note[] {
  const key = itemKey(note.item);
  const at = notes.findIndex((old) => itemKey(old.item) === key);
  return at < 0 ? [...notes, note] : notes.map((old, index) => (index === at ? note : old));
}

export type NoteConflict = { from: string; to: string };

// The notes after the changes of system ids of one proposal. Each change names a system id of the set before all the
// changes, so they apply together. Only the key changes: the text, the author, and the date stay. A column has no note.
// When another note has the new key already, the function refuses and changes nothing. Both notes stay in the table, and
// a person decides. The spec does not give a merge.
export function renameNotes(notes: readonly Note[], changes: readonly ChangeSystemId[]): { ok: true; notes: Note[]; moved: number } | { ok: false; conflicts: NoteConflict[] } {
  const newNames = new Map(changes.filter(({ column }) => column === undefined).map(({ formName, newName }) => [formName, newName]));
  const renamed = notes.map((note) => {
    const id = note.item.kind === "question" ? newNames.get(note.item.id) : undefined;
    return id === undefined ? note : { ...note, item: { ...note.item, id } };
  });
  const uses = new Map<string, number>();
  for (const { item } of renamed) uses.set(foldKey(itemKey(item)), (uses.get(foldKey(itemKey(item))) ?? 0) + 1);
  const moves = renamed.flatMap(({ item }, index) => (item === notes[index].item ? [] : [{ from: itemKey(notes[index].item), to: itemKey(item) }]));
  const conflicts = moves.filter(({ to }) => (uses.get(foldKey(to)) ?? 0) > 1);
  return conflicts.length > 0 ? { ok: false, conflicts } : { ok: true, notes: renamed, moved: moves.length };
}

const NAME_LIMIT = 250;

// The name of an item for the Name column, on one line. It is only a label, so a long name gets a cut with a mark.
export function shortItemName(name: string): string {
  const line = name.replace(/\s+/g, " ").trim();
  if (line.length <= NAME_LIMIT) return line;
  return `${line.slice(0, NAME_LIMIT - 3).replace(/[\ud800-\udbff]$/, "")}...`;
}
