import type { ApiClient } from "../../client/api";
import type { RecordResult, RecordWrite } from "../../domain/change/write-steps";
import { applyNoteMoves, type NoteMove } from "../../domain/notes/move";
import type { StepOutcome } from "../../jobs/useConfirm";
import { changeNotes, SAVE_NOTE_TEXT, type NotesFile } from "./save-note";

// The step that moves the notes after a change of system ids (slice 13 Task 29). It runs after the save of the question set.
// Each run reads the notes first. When they have moved, it writes nothing, so a second run of a swap does not change the names
// back. All the moves go in one write, so there is no state with a part of them.

const count = (moves: number) => (moves === 1 ? "1 note" : `${moves} notes`);

export const MOVE_NOTES_TEXT = {
  done: (moves: number) => `Assist moved ${count(moves)} to the new system id. Assist read each note back, and each one is correct.`,
  already: "Each note has the new system id already, so Assist did not write the notes.",
  changed: "The notes changed after the proposal, so Assist did not move them. No note is lost. Leave the notes as they are, and then copy the text of the old note into the note on the question. Assist cannot move or remove the old note. A master user can remove it from the data lookup in SchemeServe.",
  changedBefore: "The notes changed after the proposal, so Assist saved nothing. Send the request again.",
  changedRead: "Assist can read the notes now, and it could not read them for the proposal. Assist saved nothing. Send the request again.",
  notReadBefore: "Assist could not read the notes before the save, so it saved nothing.",
  unknown: "Assist cannot tell if SchemeServe moved the notes. Continue the write. Assist then reads the notes again before it writes.",
  // The decision of the person before the save.
  decisionTitle: "Notes that need your decision",
  needed: "Your decision is needed about the notes of this scheme.",
  goTo: "Go to the decision",
  lead: "If you confirm, Assist leaves each of these notes on its system id. It removes no note.",
  notRead: "Assist could not read the notes. If the scheme has notes, a note can stay on the old system id, or show on another question.",
  askMaster: "Ask a user of the master account to make this change, or continue without the notes.",
  choice: "You can leave the notes as they are, or you can choose another system id. To choose another system id, do not confirm. Send the request again with that system id.",
  leave: "Leave the notes as they are when I confirm",
  decide: "Decide about the notes first.",
  fileTitle: (schemeId: number, n: number, of: number) => (of === 1 ? `File of the notes, scheme ${schemeId}` : `File ${n} of ${of} of the notes, scheme ${schemeId}`),
  fileUse:
    "SchemeServe can have other notes than Assist sent. The file has all notes as Assist sent them. Use it to find the text of a missing note. Do not import the whole file, because it can remove a newer note.",
  fileClose: "Throw away the file",
  fileKeep: "Keep the file",
  // The note editor, while the move is not done.
  finishFirst: "A write of this scheme did not move the notes yet. Continue it, leave its notes as they are, or dismiss it. Then save this note.",
  noteSaves: "Assist saves a note now. Wait for the result.",
} as const;

type MoveNotesInput = {
  api: ApiClient;
  schemeId: number;
  records: readonly NoteMove[];
  // True when an earlier run of this step has no clear result.
  isUnclear?: boolean;
  // Gets the file with all the notes when Assist cannot prove the write.
  onFile?: (file: NotesFile) => void;
};

export async function moveNotes({ api, schemeId, records, isUnclear = false, onFile }: MoveNotesInput): Promise<StepOutcome> {
  const all = (write: RecordWrite): RecordResult[] => records.map(({ n }) => ({ id: n, write }));
  const result = await changeNotes(api, schemeId, (notes) => {
    const applied = applyNoteMoves(notes, records);
    return applied.kind === "waiting" ? { notes: applied.notes, keys: records.map(({ to }) => to) } : applied.kind;
  });
  if ("file" in result && result.file !== null && result.state !== "not-saved") onFile?.(result.file);
  switch (result.state) {
    case "not-read":
      // With no read, an earlier unknown result stays unknown. No records here, so the plan keeps the earlier ones.
      return isUnclear ? { state: "outcome unknown", message: `${result.message}\n${MOVE_NOTES_TEXT.unknown}` } : { state: "not run", message: result.message };
    case "no-write":
      if (result.why === "moved") return { state: "done", message: MOVE_NOTES_TEXT.already, check: "matches", records: all("new names") };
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
