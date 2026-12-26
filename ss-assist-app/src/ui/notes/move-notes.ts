import type { ApiClient } from "../../client/api";
import type { RecordResult, RecordWrite } from "../../domain/change/write-steps";
import { applyNoteMoves, type NoteMove } from "../../domain/notes/move";
import type { StepOutcome } from "../useConfirm";
import { changeNotes, SAVE_NOTE_TEXT, type NotesFile } from "./save-note";

// The step that moves the notes after a change of system ids (slice 13 Task 29). It runs after the save of the question set.
// Each run reads the notes first. When they have moved, it writes nothing, so a second run of a swap does not change the names
// back. All the moves go in one write, so there is no state with a part of them.

const count = (moves: number) => (moves === 1 ? "1 note" : `${moves} notes`);

export const MOVE_NOTES_TEXT = {
  done: (moves: number) => `Assist moved ${count(moves)} to the new system id. Assist read each note back, and each one is correct.`,
  already: "Each note has the new system id already, so Assist did not write the notes.",
  changed: "The notes changed after the proposal, so Assist did not move them. No note is lost. Read the notes of the scheme, and correct them there.",
  changedBefore: "The notes changed after the proposal, so Assist saved nothing. Send the request again.",
  unknown: "Assist cannot tell if SchemeServe moved the notes. Continue the write. Assist then reads the notes again before it writes.",
  // The decision of the person before the save.
  decisionTitle: "Notes that need your decision",
  lead: "Assist cannot keep each note with its question:",
  notRead: "Assist could not read the notes, so it cannot move a note to the new system id.",
  effect: 'If you save, Assist leaves these notes as they are. It removes no note. A note with no question shows as "Item not found".',
  other: "To keep each note with its question, do not confirm. Send the request again with another system id.",
  leave: "Save the change, and leave these notes as they are",
  decide: "Decide about the notes first.",
  fileTitle: "File of the notes",
  fileUse:
    "SchemeServe can have other notes than Assist sent. The file has all notes as Assist sent them. Use it to find the text of a missing note. Do not import the whole file, because it can remove a newer note.",
  fileClose: "Throw away the file",
  noteSaves: "Assist saves a note now. Wait for the result.",
} as const;

type MoveNotesInput = {
  api: ApiClient;
  schemeId: number;
  records: readonly NoteMove[];
  // Gets the file with all the notes when Assist cannot prove the write.
  onFile?: (file: NotesFile) => void;
};

export async function moveNotes({ api, schemeId, records, onFile }: MoveNotesInput): Promise<StepOutcome> {
  const all = (write: RecordWrite): RecordResult[] => records.map(({ n }) => ({ id: n, write }));
  let found: "moved" | "waiting" | "changed" = "changed";
  const result = await changeNotes(api, schemeId, (notes) => {
    const applied = applyNoteMoves(notes, records);
    found = applied.kind;
    return applied.kind === "waiting" ? { notes: applied.notes, keys: records.map(({ to }) => to) } : null;
  });
  if ("file" in result && result.file !== null && result.state !== "not-saved") onFile?.(result.file);
  switch (result.state) {
    case "no-write":
      if ((found as string) === "moved") return { state: "done", message: MOVE_NOTES_TEXT.already, check: "matches", records: all("new names") };
      return { state: "not run", message: MOVE_NOTES_TEXT.changed, records: all("not written") };
    case "saved":
      return { state: "done", message: MOVE_NOTES_TEXT.done(records.length), check: "matches", records: all("written") };
    case "not-saved":
      // With no file, the step stopped before the send.
      return { state: result.file === null || result.message === SAVE_NOTE_TEXT.notSent ? "not run" : "failed", message: result.message, records: all("not written") };
    case "unknown":
      return { state: "outcome unknown", message: MOVE_NOTES_TEXT.unknown, records: all("unknown") };
    case "differs":
      return { state: "failed", message: result.message, check: "differs", records: all("differs") };
  }
}
