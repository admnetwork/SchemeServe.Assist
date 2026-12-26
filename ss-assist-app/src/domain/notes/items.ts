import type { ChangeSystemId } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import { foldKey, itemKey, keyProblem, letterText, type KeyProblem, type Note, type NoteItem } from "./note";
import { keyText, shown } from "./table";

// The match of a note to its item, and the move of a note after a change of a system id. Pure functions. No function
// here drops a note.

// The items of a scheme. null means that Assist did not read the list, or that the read failed.
export type SchemeItems = {
  readonly schemeId: number;
  readonly set: QuestionSet | null;
  // True when set is the Published set. The Saved set can then have a page or a question that set does not have.
  readonly isPublished?: boolean;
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
  const id = ownerId(item.id, ids.flatMap((known) => (known === null ? [] : [String(known)])));
  if (id !== undefined) return { id };
  return items.isPublished && (item.kind === "page" || item.kind === "question") ? "not-checked" : "gone";
}

function ownerId(noteId: string, ids: readonly string[]): string | undefined {
  if (ids.includes(noteId)) return noteId;
  const alike = [...new Set(ids)].filter((id) => foldKey(id) === foldKey(noteId));
  return alike.length === 1 ? alike[0] : undefined;
}

export function noteState(note: Note, items: SchemeItems): NoteState {
  const owner = ownerOf(note, items);
  return typeof owner === "string" ? owner : "found";
}

// The note of an item: the one that putNote replaces. So the editor and the conflict check show the text that a save
// would replace. A note with the exact key wins. Else it is the note that belongs to the item (ownerOf).
export function noteOf(notes: readonly Note[], item: NoteItem, items: SchemeItems): Note | undefined {
  const key = itemKey(item);
  const exact = notes.find((note) => itemKey(note.item) === key);
  if (exact !== undefined) return exact;
  return notes.find((note) => {
    const owner = ownerOf(note, items);
    return note.item.kind === item.kind && typeof owner !== "string" && owner.id === item.id;
  });
}

// The note of each item, by its key, with the result of noteOf. One pass, so a long list of items stays fast. A key that is
// not there has no note.
export function noteIndex(notes: readonly Note[], items: SchemeItems): ReadonlyMap<string, Note> {
  const index = new Map<string, Note>();
  const add = (key: string, note: Note) => {
    if (!index.has(key)) index.set(key, note);
  };
  for (const note of notes) add(itemKey(note.item), note);
  // The ids of the pages and of the questions, by their folded form. The other kinds have numbers, which have no case.
  const folded = new Map<string, Set<string>>();
  for (const kind of ["page", "question"] as const) {
    for (const id of idsOf({ kind, id: "" }, items) ?? []) {
      if (id === null) continue;
      const fold = foldKey(itemKey({ kind, id: String(id) }));
      folded.set(fold, (folded.get(fold) ?? new Set()).add(String(id)));
    }
  }
  for (const note of notes) {
    const alike = [...(folded.get(foldKey(itemKey(note.item))) ?? [])];
    // The rule of ownerId: the exact id wins, and with two others the note belongs to neither.
    if (alike.length === 1 && !alike.includes(note.item.id)) add(itemKey({ kind: note.item.kind, id: alike[0] }), note);
  }
  return index;
}

const questionNames = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions.flatMap(({ formName }) => (formName === null ? [] : [formName])));

// The system ids of the questions that only the new set has.
export function newQuestionNames(before: QuestionSet, after: QuestionSet): string[] {
  const known = new Set(questionNames(before));
  return questionNames(after).filter((name) => !known.has(name));
}

// The old notes that new questions would show, because a note has the system id. set is the question set before the change.
// A note that belongs to a question of that set is not an old note.
export function notesOnNewQuestions(notes: readonly Note[], names: readonly string[], set: QuestionSet): { name: string; note: Note }[] {
  const known = questionNames(set);
  const old = notes.filter(({ item }) => item.kind === "question" && ownerId(item.id, known) === undefined);
  return names.flatMap((name) => {
    const note = old.find(({ item }) => foldKey(item.id) === foldKey(name));
    return note === undefined ? [] : [{ name, note }];
  });
}

// The notes with this note in place of the note of the same item, or at the end. The item takes over a note whose key
// differs only in case, when no item has the old case. When two real items differ only in case, both notes stay, and
// notesTable refuses them with "same-key". So a save never replaces the note of another item.
export function putNote(notes: readonly Note[], note: Note, items: SchemeItems): Note[] {
  const old = noteOf(notes, note.item, items);
  return old === undefined ? [...notes, note] : notes.map((other) => (other === old ? note : other));
}

// A question before and after the changes, by its system ids.
export type RenamedQuestion = { before: string; after: string };

// Why a change of system ids needs a decision of the person. note, from, to, and other are keys. One note can have two
// entries: one for its move, and one for the question that would show it.
// - taken: other is the key of a note that has the new key, or that also moves to it.
// - bad-key, bad-letter: the lookup cannot hold the new key.
// - linked: the move is part of a swap or a chain, and another move of it cannot apply.
// - other-item: after the changes, the note would show on another question than before. was is the question that it
//   belonged to, or null when that question is gone. now is the question that would show it, or null when two system ids
//   then differ only in case, so the note belongs to neither.
export type NoteMoveProblem =
  | ({ from: string; to: string } & ({ kind: "taken"; other: string } | KeyProblem | { kind: "linked" }))
  | { kind: "other-item"; note: string; was: RenamedQuestion | null; now: RenamedQuestion | null };

type Move = { index: number; from: string; to: string; id: string };

function linked(a: Move, b: Move): boolean {
  const [aFrom, aTo, bFrom, bTo] = [a.from, a.to, b.from, b.to].map(foldKey);
  return aTo === bFrom || bTo === aFrom || aTo === bTo;
}

// The notes after the changes of system ids of one proposal. set is the question set before the changes, because each
// change names a system id of that set. Only the key of a note changes. The text, the author, and the date stay. A column
// has no note.
// The moves apply together. A move that cannot apply stays out, with each move that is linked to it, and the other notes
// move. So a swap or a chain moves as a whole or not at all. The spec does not give a merge.
// The changes can also give the key of a note that stays to another question. So the function compares the question of
// each note before and after the changes. problems names each note that does not keep its question.
// When problems is not empty, the caller must hold the save of the question set and of the notes until the person
// decides. The save of the question set alone is enough to show a note on the wrong question.
export function renameNotes(notes: readonly Note[], changes: readonly ChangeSystemId[], set: QuestionSet): { notes: Note[]; moved: number; problems: NoteMoveProblem[] } {
  const newNames = new Map(changes.filter(({ column }) => column === undefined).map(({ formName, newName }) => [formName, newName]));
  const questions = set.questionPages.flatMap((page) =>
    page.questions.flatMap(({ formName }): RenamedQuestion[] => (formName === null ? [] : [{ before: formName, after: newNames.get(formName) ?? formName }])),
  );
  // The question of a note, by the system ids before or after the changes.
  const questionOf = ({ item }: Note, when: "before" | "after"): RenamedQuestion | null => {
    if (item.kind !== "question") return null;
    const id = ownerId(item.id, questions.map((question) => question[when]));
    return questions.find((question) => question[when] === id) ?? null;
  };
  const moves = notes.flatMap((note, index): Move[] => {
    const question = questionOf(note, "before");
    // A change of case can give a question the exact key that its note has already. That note stays.
    if (question === null || question.before === question.after || note.item.id === question.after) return [];
    return [{ index, from: itemKey(note.item), to: itemKey({ kind: "question", id: question.after }), id: question.after }];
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
  const renamed = notes.map((note, index) => {
    const id = ids.get(index);
    return id === undefined ? note : { ...note, item: { ...note.item, id } };
  });
  const moveProblems = new Map([...problems].map(([{ index }, problem]) => [index, problem]));
  return {
    notes: renamed,
    moved: ids.size,
    problems: notes.flatMap((note, index): NoteMoveProblem[] => {
      const move = moveProblems.get(index);
      const [was, now] = [questionOf(note, "before"), questionOf(renamed[index], "after")];
      const list = move === undefined ? [] : [move];
      // A note that did not move and that no question shows has its entry already.
      if (was === now || (now === null && move !== undefined)) return list;
      return [...list, { kind: "other-item", note: itemKey(note.item), was, now }];
    }),
  };
}

function moveReason(problem: Exclude<NoteMoveProblem, { kind: "other-item" }>): string {
  switch (problem.kind) {
    case "taken":
      return `The note on ${keyText(problem.other)} stops the move. Decide which text to keep.`;
    case "linked":
      return "It moves together with another note that cannot move.";
    case "bad-key":
      return "The new key is not valid. Use a shorter system id.";
    case "bad-letter":
      return `${letterText(problem.letter)} Use a system id with no such character.`;
  }
}

function otherItemText({ note, was, now }: Extract<NoteMoveProblem, { kind: "other-item" }>): string {
  const becomes = was === null || was.before === was.after ? "" : `, which becomes ${shown(was.after)}`;
  const old = was === null ? "a question that is gone" : `the question ${shown(was.before)}${becomes}`;
  const start = `The note on ${keyText(note)} belonged to ${old}. After the change, it would show on`;
  if (now === null) return `${start} no question, because two system ids differ only in case. Use another system id.`;
  const came = now.before === now.after ? "" : `, which was ${shown(now.before)}`;
  return `${start} the question ${shown(now.after)}${came}. Decide which text to keep before you save the change.`;
}

// One problem in words, for the person. Render it as plain text.
export function noteMoveText(problem: NoteMoveProblem): string {
  if (problem.kind === "other-item") return otherItemText(problem);
  return `The note on ${keyText(problem.from)} did not move to ${keyText(problem.to)}. ${moveReason(problem)}`;
}

const NAME_LIMIT = 250;

// The name of an item for the Name column, on one line. It is only a label, so a long name gets a cut with a mark.
export function shortItemName(name: string): string {
  const line = name.replace(/\s+/g, " ").trim();
  if (line.length <= NAME_LIMIT) return line;
  return `${line.slice(0, NAME_LIMIT - 3).replace(/[\ud800-\udbff]$/, "")}...`;
}
