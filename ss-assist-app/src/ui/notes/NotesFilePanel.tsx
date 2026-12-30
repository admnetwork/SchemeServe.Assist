import { useCallback, useRef, useState } from "react";
import { downloadFile } from "../../jobs/download";
import { MOVE_NOTES_TEXT } from "./move-notes";
import { NOTE_TEXT } from "./note-text";
import type { NotesFile } from "./save-note";
import { useUnloadAsk } from "./useUnloadAsk";

// The tables of the notes that the system id changes sent, when Assist cannot prove the write (slice 13 Task 29). Each one can have
// the only copy of a note, so it stays until the person closes it. In memory only.

type KeptFile = { id: number; schemeId: number; file: NotesFile; isDownloaded: boolean };

export function useNotesFiles() {
  const [list, setList] = useState<readonly KeptFile[]>([]);
  // What the person asked for, such as a sign-out, while a file is not downloaded.
  const [wanted, setWanted] = useState<{ go: () => void } | null>(null);
  const next = useRef(0);
  const canLose = list.some(({ isDownloaded }) => !isDownloaded);
  const canLoseNow = useRef(canLose);
  canLoseNow.current = canLose;
  useUnloadAsk(canLose);

  return {
    list,
    asks: wanted !== null,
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
    close: (id: number) => {
      setWanted(null);
      setList((before) => before.filter((one) => one.id !== id));
    },
    leaveTo: useCallback((go: () => void) => (canLoseNow.current ? setWanted({ go }) : go()), []),
    leave: () => {
      setWanted(null);
      wanted?.go();
    },
    stay: () => setWanted(null),
  };
}

export function NotesFilePanel({ files }: { files: ReturnType<typeof useNotesFiles> }) {
  const { list, asks } = files;
  return (
    <>
      {asks && (
        <div role="group" aria-label={NOTE_TEXT.leaveFile} className="import-close">
          <p className="compare__note">{NOTE_TEXT.leadFile}</p>
          <div className="export-row">
            <button type="button" className="small-button" onClick={files.leave}>
              {NOTE_TEXT.leaveFile}
            </button>
            <button type="button" className="small-button" autoFocus onClick={files.stay}>
              {MOVE_NOTES_TEXT.fileKeep}
            </button>
          </div>
        </div>
      )}
      {list.map(({ id, schemeId }, index) => {
        const title = MOVE_NOTES_TEXT.fileTitle(schemeId, index + 1, list.length);
        return (
          <section key={id} aria-label={title} className="import-close" data-clarity-mask="true">
            <h3 className="export-card__label">{title}</h3>
            <p className="compare__note">{MOVE_NOTES_TEXT.fileUse}</p>
            <div className="export-row">
              <button type="button" className="small-button" onClick={() => files.download(id)}>
                {NOTE_TEXT.download}
              </button>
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
