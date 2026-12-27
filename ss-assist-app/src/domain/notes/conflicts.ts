import type { NoteMoveProblem } from "./items";
import { foldKey, itemKey, letterText, parseItemKey, type Note } from "./note";
import { keyText, shown } from "./table";

// What the person reads before the decision about notes that cannot move with a system id (slice 13 Tasks 29 and 32). Pure functions.
// renameNotes gives a problem for each note, and two notes of one conflict have more than one problem. So this groups them.

// One note of a conflict. text says where the note stays, and what a person then sees. Render it as plain text.
export type ConflictNote = { key: string; note?: Note; text: string };
// Notes that belong together, such as the note that cannot move and the note that stops it.
export type NoteConflict = { notes: ConflictNote[] };

type MoveProblem = Exclude<NoteMoveProblem, { kind: "other-item" }>;
type OtherItem = Extract<NoteMoveProblem, { kind: "other-item" }>;

function moveReason(problem: MoveProblem): string {
  const start = `It cannot move to ${keyText(problem.to)}`;
  switch (problem.kind) {
    case "taken":
      return `${start}, because another note has that system id, or also moves to it.`;
    case "linked":
      return `${start}, because it moves together with another note that cannot move.`;
    case "bad-key":
      return `${start}. The new key is not valid. Use a shorter system id.`;
    case "bad-letter":
      return `${start}. ${letterText(problem.letter)} Use a system id with no such character.`;
  }
}

function placeText(move: MoveProblem | undefined, other: OtherItem | undefined): string {
  if (other?.now) {
    const was = other.now.before === other.now.after ? "" : `, which was ${shown(other.now.before)}`;
    return `After the change, it shows on the question ${shown(other.now.after)}${was}.`;
  }
  if (other) return 'After the change, two system ids differ only in case, so the note shows as "Item not found".';
  return move ? 'After the change, no question has this system id, so the note shows as "Item not found".' : "";
}

export function noteConflicts(problems: readonly NoteMoveProblem[], notes: readonly Note[]): NoteConflict[] {
  const byKey = new Map(notes.map((note) => [foldKey(itemKey(note.item)), note]));
  // The keys that belong together, in their folded form.
  let groups: Set<string>[] = [];
  const join = (...keys: string[]) => {
    const all = new Set(keys.map(foldKey).filter((key) => byKey.has(key)));
    const joined = groups.filter((group) => [...all].some((key) => group.has(key)));
    groups = [...groups.filter((group) => !joined.includes(group)), new Set([...joined.flatMap((group) => [...group]), ...all])];
  };
  const moves = new Map<string, MoveProblem>();
  const others = new Map<string, OtherItem>();
  for (const problem of problems) {
    if (problem.kind === "other-item") {
      others.set(foldKey(problem.note), problem);
      // The question that would show this note can have a note of its own that cannot move.
      const own = problem.now && foldKey(itemKey({ kind: "question", id: problem.now.before }));
      const isBlocked = problems.some((move) => move.kind !== "other-item" && foldKey(move.from) === own);
      join(problem.note, ...(own && isBlocked ? [own] : []));
    } else {
      moves.set(foldKey(problem.from), problem);
      join(problem.from, ...(problem.kind === "taken" ? [problem.other] : []));
    }
  }
  const order = [...byKey.keys()];
  const conflicts = groups.map((group) => order.filter((key) => group.has(key)));
  return conflicts
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map((keys) => ({
      notes: keys.map((fold) => {
        const note = byKey.get(fold);
        const key = note ? itemKey(note.item) : fold;
        const move = moves.get(fold);
        const { kind } = parseItemKey(key) ?? { kind: "question" };
        const stays = `The note on ${keyText(key)} keeps this ${kind === "question" ? "system id" : "id"}.`;
        return { key, note, text: [stays, move ? moveReason(move) : "", placeText(move, others.get(fold))].filter(Boolean).join(" ") };
      }),
    }));
}
