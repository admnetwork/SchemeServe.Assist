import type { Issue } from "../../domain/proposal";
import { notesOnNewQuestions } from "../../domain/notes/items";
import type { Note, NoteItem } from "../../domain/notes/note";
import type { QuestionSet } from "../../domain/question-set/types";
import { numberText } from "../case/find-format";

// The fixed texts of the note editor and of the marks (slice 13 Task 28).

export const NOTE_TEXT = {
  clientData: "Do not write client data in a note. Each administrator of the account can read it.",
  why: "A note says why the scheme is as it is.",
  none: "SchemeServe has no note on this item.",
  gone: "The note is gone. Another person removed it after you opened it.",
  pick: "First pick the text to keep.",
  useTheirs: "Use the text in SchemeServe",
  keepMine: "Keep my text",
  load: "Load the notes again",
  loading: "Assist loads the notes.",
  loadFirst: "Load the notes again before you save.",
  loadFailed: "Assist did not get the notes. Load the notes again.",
  loaded: "Assist loaded the notes again. Confirm again to save your text.",
  wasSaved: "Assist loaded the notes again. Each note is as Assist sent it, so the save passed.",
  mineOnly:
    "Assist loaded the notes again. SchemeServe has your text, but the notes are not the table that Assist sent. The note of another person can be lost. Download the table, then compare it with the notes in SchemeServe.",
  notSaved: "Assist loaded the notes again. SchemeServe does not have your text. Confirm again to save it.",
  changed: "Assist loaded the notes again. The note is not the note that you opened. Compare the two texts, then confirm again.",
  saving: "Assist saves the note.",
  noRows: "The data lookup of the notes has no rows, so Assist does not save a note. Read the warning at the scheme.",
  readOnly: "Local dev does not write to live, so Assist cannot save a note here.",
  itemGone: "The open scheme does not have this item, so Assist cannot save the note.",
  noAuthor: "Assist did not read your user name, so it cannot save a note. Load the page again.",
  recording: "Wait for the text of the recording, or throw the recording away.",
  empty: "Write a text first. Assist cannot remove a note.",
  noChange: "The text is the text in SchemeServe. Change it to save it.",
  broken: "The text has a broken character. Remove the character.",
  tooLong: (over: number) => `Make the note shorter by ${numberText(over)} ${over === 1 ? "character" : "characters"}.`,
  otherScheme: (name: string, id: number) => `This note belongs to ${name}, id ${id}. Open that scheme again to save it.`,
  what: "Confirm writes this note to a data lookup in SchemeServe. The scheme does not change.",
  ask: "Leave this note?",
  lead: "The new text is not in SchemeServe. If you leave, the text goes, and Assist cannot get it back.",
  leadFile: "You did not download the table that Assist tried to save. It can have the only copy of a lost note. If you leave, Assist cannot get it back.",
  leaveFile: "Yes, throw away the table",
  leave: "Yes, throw away my text",
  keep: "Keep the note open",
  oldNoteTitle: (name: string) => `The question ${name} gets an old note`,
  oldNoteReason: ({ author, savedAt }: Note) =>
    `The notes of this scheme have a note with this system id, by ${author}, from ${noteTime(savedAt)}. No question has it now. After the save, the new question shows that note. Read the note after the save, and correct it if it is wrong.`,
} as const;

// The item in words. The id stays, because two items can have the same name.
export function itemText({ kind, id }: NoteItem): string {
  return kind === "scheme" ? "the scheme" : `the ${kind} ${id}`;
}

export function noteTime(savedAt: string): string {
  return new Date(savedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

// The warnings of a scheme edit that adds a question with the system id of an old note. A warning never blocks the save.
export function oldNoteWarnings(notes: readonly Note[], names: readonly string[], set: QuestionSet): Issue[] {
  return notesOnNewQuestions(notes, names, set).map(({ name, note }) => ({
    id: `scheme-edit:old-note:${name}`,
    title: NOTE_TEXT.oldNoteTitle(name),
    reason: NOTE_TEXT.oldNoteReason(note),
    blocking: false,
  }));
}
