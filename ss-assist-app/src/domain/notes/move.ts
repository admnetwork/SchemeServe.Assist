import { contentHash } from "../change/content-hash";
import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { noteConflicts, type NoteConflict } from "./conflicts";
import { renameNotes, type NoteMoveProblem } from "./items";
import { foldKey, itemKey, parseItemKey, type Note } from "./note";

// The move of the notes as a step of the write of a system id change (slice 13 Task 29). Pure functions.

// One note that moves. from and to are keys, and hash is that of the note without its key. The stored write plan keeps this
// record, so it has no text and no author. n is its number in the step, from 1.
export type NoteMove = { kind: "note"; n: number; from: string; to: string; hash: string };

// The moves of one proposal. problems needs a decision of the person before a save. failed is the reason why Assist could not
// read the notes. The person must then decide too, because Assist does not know if a note moves.
// conflicts are the problems in words, with the texts of the notes. They stay in the memory of the page, and the write plan has the
// records only.
export type NoteMoves = { changes: readonly ChangeSystemId[]; records: NoteMove[]; problems: NoteMoveProblem[]; conflicts: NoteConflict[]; failed?: string };

export type NotesRead = { ok: true; notes: readonly Note[] } | { ok: false; message: string };

const hashOf = ({ name, text, author, savedAt }: Note): string => contentHash(JSON.stringify([name, text, author, savedAt]));

// Undefined when no question changes its system id, because a column has no note. set is the question set before the changes.
export function planNoteMoves(read: NotesRead, changes: readonly ChangeSystemId[], set: QuestionSet): NoteMoves | undefined {
  if (changes.every(({ column }) => column !== undefined)) return undefined;
  if (!read.ok) return { changes, records: [], problems: [], conflicts: [], failed: read.message };
  const renamed = renameNotes(read.notes, changes, set);
  const records = read.notes.flatMap((note, index): Omit<NoteMove, "n">[] => {
    const [from, to] = [itemKey(note.item), itemKey(renamed.notes[index].item)];
    return from === to ? [] : [{ kind: "note", from, to, hash: hashOf(note) }];
  });
  return { changes, records: records.map((record, index) => ({ ...record, n: index + 1 })), problems: renamed.problems, conflicts: noteConflicts(renamed.problems, read.notes) };
}

export const needsDecision = ({ problems, failed }: NoteMoves): boolean => problems.length > 0 || failed !== undefined;

// True when a new read of the notes gives what the person saw in the proposal.
export function sameNoteMoves(before: NoteMoves, now: NoteMoves): boolean {
  if (now.failed !== undefined) return before.failed !== undefined;
  return JSON.stringify([before.records, before.problems]) === JSON.stringify([now.records, now.problems]);
}

// What the records say on the notes as they are now. "moved": each note has its new key. "waiting": no note has it, and notes
// is the whole list after the move. "changed": anything else, so nothing may move.
// A swap has each key before and after the move, so only the hash tells the two apart. Without it, a second run changes the
// names back. When only one of the two keys is there, the key is enough, also with a newer text.
export function applyNoteMoves(notes: readonly Note[], records: readonly NoteMove[]): { kind: "moved" } | { kind: "waiting"; notes: Note[] } | { kind: "changed" } {
  const byKey = new Map(notes.map((note) => [itemKey(note.item), hashOf(note)]));
  const states = records.map(({ from, to, hash }): "moved" | "waiting" | "changed" => {
    const [old, next] = [byKey.get(from), byKey.get(to)];
    if (next === hash || (old === undefined && next !== undefined)) return "moved";
    if (old === hash || (old !== undefined && next === undefined)) return "waiting";
    return "changed";
  });
  if (states.every((state) => state === "moved")) return { kind: "moved" };
  if (!states.every((state) => state === "waiting")) return { kind: "changed" };
  const targets = new Map(records.map(({ from, to }) => [from, parseItemKey(to)]));
  if ([...targets.values()].includes(undefined)) return { kind: "changed" };
  const moved = notes.map((note) => {
    const item = targets.get(itemKey(note.item));
    return item === undefined ? note : { ...note, item };
  });
  // Another person wrote a note on a new system id, so two notes would have one key.
  if (new Set(moved.map(({ item }) => foldKey(itemKey(item)))).size < moved.length) return { kind: "changed" };
  return { kind: "waiting", notes: moved };
}
