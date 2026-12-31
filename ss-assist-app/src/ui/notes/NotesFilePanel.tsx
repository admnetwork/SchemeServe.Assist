import { useCallback, useRef, useState } from "react";
import { fileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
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

export function NotesFilePanel({ files }: { files: ReturnType<typeof useNotesFiles> }) {
  const { list } = files;
  return (
    <>
      {list.map(({ id, schemeId, file }, index) => {
        const title = MOVE_NOTES_TEXT.fileTitle(schemeId, index + 1, list.length);
        return (
          <section key={id} aria-label={title} className="import-close" data-clarity-mask="true">
            <h3 className="export-card__label">{title}</h3>
            <p className="compare__note">{MOVE_NOTES_TEXT.fileUse}</p>
            <div className="export-row">
              <button type="button" className="small-button" onClick={() => files.download(id)}>
                {NOTE_TEXT.download}
              </button>
              <ViewButton label={FILE_VIEWER_TEXT.view} file={() => fileDocument({ name: file.name, type: file.type, content: file.bytes, place: "notes-file" })} />
              <button type="button" className="small-button" onClick={() => files.close(id)}>
                {MOVE_NOTES_TEXT.fileClose}
              </button>
            </div>
          </section>
        );
      })}
    </>
  );
}
