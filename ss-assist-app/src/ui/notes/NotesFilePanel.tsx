import { useCallback, useEffect, useRef, useState } from "react";
import { fileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { closeNotesFileQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { MOVE_NOTES_TEXT } from "../../jobs/notes/move-notes";
import { NOTE_TEXT } from "./note-text";
import type { NotesFile } from "../../jobs/notes/save-note";
import { useUnloadAsk } from "./useUnloadAsk";

// The tables of the notes that the system id changes sent, when Assist cannot prove the write (slice 13 Task 29). Each one can have
// the only copy of a note, so it stays until the person closes it. In memory only.

type KeptFile = { id: number; schemeId: number; file: NotesFile; isDownloaded: boolean };

export function useNotesFiles() {
  const [list, setList] = useState<readonly KeptFile[]>([]);
  const next = useRef(0);
  const canLose = list.some(({ isDownloaded }) => !isDownloaded);
  useUnloadAsk(canLose);

  return {
    list,
    // True while a file is not downloaded. A sign-out then asks first.
    canLose,
    add: useCallback((schemeId: number, file: NotesFile) => {
      const id = ++next.current;
      setList((before) => [...before, { id, schemeId, file, isDownloaded: false }]);
    }, []),
    download: (id: number) => {
      const found = list.find((one) => one.id === id);
      if (!found) return;
      void downloadFile(found.file.name, found.file.bytes, found.file.type);
      setList((before) => before.map((one) => (one.id === id ? { ...one, isDownloaded: true } : one)));
    },
    close: (id: number) => setList((before) => before.filter((one) => one.id !== id)),
  };
}

// onEmpty runs after the person closed the last file, because the focus has no place in this panel then.
export function NotesFilePanel({ files, onEmpty }: { files: ReturnType<typeof useNotesFiles>; onEmpty: () => void }) {
  const { list } = files;
  // A file that the person did not download can have the only copy of a note, so its close asks first (slice 19 Task 21).
  const leaving = useLeave();
  const sections = useRef(new Map<number, HTMLElement>());
  const closedAt = useRef<number>();
  useEffect(() => {
    const at = closedAt.current;
    if (at === undefined) return;
    closedAt.current = undefined;
    const next = list[Math.min(at, list.length - 1)];
    if (next) sections.current.get(next.id)?.focus();
    else onEmpty();
  }, [list, onEmpty]);
  const close = (id: number, index: number) => {
    closedAt.current = index;
    files.close(id);
  };
  return (
    <>
      {list.map(({ id, schemeId, file, isDownloaded }, index) => {
        const title = MOVE_NOTES_TEXT.fileTitle(schemeId, index + 1, list.length);
        return (
          <section
            key={id}
            ref={(element) => void (element ? sections.current.set(id, element) : sections.current.delete(id))}
            tabIndex={-1}
            aria-label={title}
            className="import-close"
            data-clarity-mask="true"
          >
            <h3 className="export-card__label">{title}</h3>
            <p className="compare__note">{MOVE_NOTES_TEXT.fileUse}</p>
            <div className="export-row">
              <button type="button" className="small-button" onClick={() => files.download(id)}>
                {NOTE_TEXT.download}
              </button>
              <ViewButton label={FILE_VIEWER_TEXT.view} file={() => fileDocument({ name: file.name, type: file.type, content: file.bytes, place: "notes-file" })} />
              <button type="button" className="small-button" onClick={() => leaving.ask(isDownloaded ? undefined : closeNotesFileQuestion(), () => close(id, index))}>
                {MOVE_NOTES_TEXT.fileClose}
              </button>
            </div>
          </section>
        );
      })}
      <LeaveBox leaving={leaving} />
    </>
  );
}
