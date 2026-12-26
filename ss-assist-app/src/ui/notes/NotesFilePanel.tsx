import { downloadFile } from "../bundle/download";
import { MOVE_NOTES_TEXT } from "./move-notes";
import { NOTE_TEXT } from "./note-text";
import type { NotesFile } from "./save-note";

// The table of the notes that a system id change sent, when Assist cannot prove the write (slice 13 Task 29). It can have the only
// copy of a note.

type NotesFilePanelProps = { schemeId: number; file: NotesFile; onClose: () => void };

export function NotesFilePanel({ schemeId, file, onClose }: NotesFilePanelProps) {
  return (
    <section aria-label={MOVE_NOTES_TEXT.fileTitle} className="import-close" data-clarity-mask="true">
      <h3 className="export-card__label">{`${MOVE_NOTES_TEXT.fileTitle}, scheme ${schemeId}`}</h3>
      <p className="compare__note">{MOVE_NOTES_TEXT.fileUse}</p>
      <div className="export-row">
        <button type="button" className="small-button" onClick={() => void downloadFile(file.name, file.bytes, file.type)}>
          {NOTE_TEXT.download}
        </button>
        <button type="button" className="small-button" onClick={onClose}>
          {MOVE_NOTES_TEXT.fileClose}
        </button>
      </div>
    </section>
  );
}
