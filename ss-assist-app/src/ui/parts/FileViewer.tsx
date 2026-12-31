import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { canEditFile, FILE_EDITORS, isEditedKind } from "../../domain/office/file-access";
import { bytesOf, isPageKind, type FileDocument } from "../../domain/office/file-document";
import { isEdited, openView, viewedFile, type ViewState } from "../../domain/office/file-view";
import { downloadFile } from "../../jobs/download";
import { closeEditsQuestion, type LeaveQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { useUnloadAsk } from "../notes/useUnloadAsk";
import { useAccessGroup } from "./file-access";
import { CsvBody, FILE_BODY_TEXT, JsonBody, MarkdownBody, OtherBody, PageBody, PdfBody, type BodyProps } from "./file-bodies";
import { LeaveBox } from "./LeaveBox";

// The shared viewer of a file that Assist made or read (slice 19 Tasks 25 and 26). The kind of the file selects its body
// (file-bodies.tsx). The viewer makes no request, writes nothing, and stores nothing. The file stays in the React state of the
// button that opened the viewer, and each edit stays in the viewer. Only "Download" and "Use edits" take an edit out of it.
// The viewer is a modal dialog of the browser, so the page under it keeps its state and takes no key and no click.

export const FILE_VIEWER_TEXT = {
  view: "View",
  close: "Close",
  download: "Download",
  use: "Use edits",
  using: "Assist checks the edited file.",
  failed: "Assist could not use the edits. An unexpected error occurred.",
  edited: "Edited",
  readOnly: "Read only",
  clean: "This is a clean copy. An edit can put personal data back, so nobody can edit it here.",
  fileToView: "File to view",
  superUsers: "Only a person of the group AdmSuperUsers can edit this file.",
  ...FILE_BODY_TEXT,
} as const;

// Why the person cannot edit a file whose kind has an edit. Undefined for a reason that the viewer does not know.
function whyReadOnly({ file, readOnly }: ViewState, isAllowed: boolean): string | undefined {
  if (readOnly !== undefined || isAllowed) return readOnly;
  if (file.place === "clean-copy") return FILE_VIEWER_TEXT.clean;
  return FILE_EDITORS[file.place] === "super-users" ? FILE_VIEWER_TEXT.superUsers : undefined;
}

function Body(props: BodyProps) {
  switch (props.state.file.kind) {
    case "markdown":
      return typeof props.state.file.content === "string" ? <MarkdownBody {...props} /> : <OtherBody file={props.state.file} />;
    case "csv":
      return <CsvBody {...props} />;
    case "json":
      return <JsonBody state={props.state} />;
    case "pdf":
      return <PdfBody state={props.state} />;
    case "qsd":
    case "html":
      return <PageBody {...props} />;
    case "other":
      return <OtherBody file={props.state.file} />;
  }
}

// What a panel does with an edited file.
export type UseEdits = {
  // Runs the same checks as for a new file. It gives the reason of a refusal, and the viewer then stays open.
  use: (file: FileDocument) => string | undefined | Promise<string | undefined>;
  // The question before the edits replace work of the person, or undefined for none.
  question?: () => LeaveQuestion | undefined;
};

type ViewerProps = { file: FileDocument; onClose: () => void; opener: RefObject<HTMLElement | null>; edits?: UseEdits };

function FileViewer({ file, onClose, opener, edits }: ViewerProps) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const isAllowed = canEditFile(useAccessGroup(), file.place);
  const [state, setState] = useState(() => openView(file, isAllowed));
  const edited = useMemo(() => isEdited(state), [state]);
  const [refusal, setRefusal] = useState<string>();
  const [isUsing, setIsUsing] = useState(false);
  const leaving = useLeave();
  useUnloadAsk(edited);
  const change = useCallback((next: (now: ViewState) => ViewState) => {
    setRefusal(undefined);
    setState(next);
  }, []);

  const tryClose = () => {
    if (isUsing) return;
    leaving.ask(edited ? closeEditsQuestion(edits !== undefined) : undefined, onClose);
  };
  const isAsking = leaving.question !== undefined;
  const now = useRef({ tryClose, isAsking });
  now.current = { tryClose, isAsking };

  // The URL of a download holds the content of the file, so it goes with the viewer.
  const releases = useRef<(() => void)[]>([]);
  useEffect(() => () => releases.current.splice(0).forEach((release) => release()), []);

  const isLive = useRef(true);
  useEffect(() => {
    isLive.current = true;
    return () => {
      isLive.current = false;
    };
  }, []);
  const useNow = async (use: UseEdits["use"]) => {
    setIsUsing(true);
    setRefusal(undefined);
    let reason: string | undefined;
    try {
      reason = await use(viewedFile(state));
    } catch {
      reason = FILE_VIEWER_TEXT.failed;
    }
    if (!isLive.current) return;
    setIsUsing(false);
    if (reason === undefined) onClose();
    else setRefusal(reason);
  };

  useLayoutEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => {
      dialog?.close();
      opener.current?.focus({ preventScroll: true });
    };
  }, [opener]);

  // The page has its own uses of Escape, such as the menu of the top bar and the recording. This listener comes before them,
  // also when the focus is on no part of the viewer. The question about the edits has its own Escape.
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || now.current.isAsking) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      now.current.tryClose();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, []);

  const why = isEditedKind(file) ? whyReadOnly(state, isAllowed) : undefined;
  const download = () => {
    const given = viewedFile(state);
    releases.current.push(downloadFile(given.name, bytesOf(given), given.type));
  };
  return createPortal(
    <dialog
      ref={box}
      className="file-viewer"
      aria-labelledby={id}
      data-clarity-mask="true"
      // The events of a portal go up the React tree, to the view that has the button.
      onKeyDown={(event) => event.stopPropagation()}
      // The browser can also ask for the close, such as with the back gesture of a phone.
      onCancel={(event) => {
        event.preventDefault();
        if (isAsking) leaving.stay();
        else tryClose();
      }}
      // A close with no request first. The event comes late, so the viewer can be open again, such as in StrictMode.
      onClose={() => {
        if (box.current?.open !== false) return;
        if (!edited && !isUsing) return onClose();
        box.current.showModal();
        if (!isAsking) tryClose();
      }}
    >
      <div className="file-viewer__head">
        <h2 id={id} className="file-viewer__title">
          {file.name}
        </h2>
        {edited && <span className="mapping-pill mapping-pill--choice">{FILE_VIEWER_TEXT.edited}</span>}
        {isEditedKind(file) && !state.canEdit && <span className="mapping-pill mapping-pill--quiet">{FILE_VIEWER_TEXT.readOnly}</span>}
        <div className="file-viewer__buttons">
          {edits && state.canEdit && (
            <button type="button" className="primary-button primary-button--small" disabled={!edited || isUsing} onClick={() => leaving.ask(edits.question?.(), () => void useNow(edits.use))}>
              {FILE_VIEWER_TEXT.use}
            </button>
          )}
          {/* A file with tabs gives the focus to its first tab. */}
          <button type="button" className="small-button" data-first={(file.kind !== "markdown" && !isPageKind(file.kind)) || undefined} onClick={download}>
            {FILE_VIEWER_TEXT.download}
          </button>
          <button type="button" className="small-button" disabled={isUsing} onClick={tryClose}>
            {FILE_VIEWER_TEXT.close}
          </button>
        </div>
      </div>
      {isUsing && (
        <p role="status" className="file-viewer__note">
          {FILE_VIEWER_TEXT.using}
        </p>
      )}
      {refusal !== undefined && (
        <p role="alert" className="file-viewer__note">
          {refusal}
        </p>
      )}
      {why !== undefined && <p className="file-viewer__note">{why}</p>}
      <Body state={isUsing ? { ...state, canEdit: false } : state} change={change} />
      <LeaveBox leaving={leaving} within={box} />
    </dialog>,
    document.body,
  );
}

export type ViewButtonProps = {
  label: string;
  // The name of the button for a screen reader, when many buttons have the same label.
  name?: string;
  // Gives the file at the press. It gives undefined when there is nothing to show, such as after a check that failed.
  // The signal aborts when the page no longer needs the file: at a later press of any View, or when the button goes.
  file: (signal: AbortSignal) => FileDocument | undefined | Promise<FileDocument | undefined>;
  disabled?: boolean;
  // The id of the text that says why the button is off.
  describedBy?: string;
  // Present for a file that Assist works from. The viewer then has "Use edits".
  edits?: UseEdits;
};

// The last press of a View on the page. The page shows one viewer at a time, so a new press ends the wait of the older one, and a
// late file opens nothing.
let lastPress: AbortController | undefined;

// The button that opens a file in the viewer. Put it beside the download of the file.
export function ViewButton({ label, name, file, disabled = false, describedBy, edits }: ViewButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState<FileDocument>();
  const waiting = useRef<AbortController>(undefined);
  useEffect(() => () => waiting.current?.abort(), []);
  const open = async () => {
    // A second press of the same button does not start its read again.
    if (waiting.current?.signal.aborted === false) return;
    lastPress?.abort();
    const press = new AbortController();
    lastPress = press;
    const made = file(press.signal);
    if (!(made instanceof Promise)) return setShown(made);
    waiting.current = press;
    try {
      const read = await made;
      if (!press.signal.aborted) setShown(read);
    } finally {
      if (waiting.current === press) waiting.current = undefined;
    }
  };
  return (
    <>
      <button ref={button} type="button" className="small-button" disabled={disabled} aria-label={name} aria-haspopup="dialog" aria-describedby={describedBy} onClick={() => void open()}>
        {label}
      </button>
      {shown && <FileViewer file={shown} onClose={() => setShown(undefined)} opener={button} edits={edits} />}
    </>
  );
}

export type ViewFilesProps = {
  // The names of the files, in their order. A bundle can have very many.
  names: readonly string[];
  open: (name: string) => FileDocument | undefined | Promise<FileDocument | undefined>;
  disabled?: boolean;
  // Present for files that Assist works from.
  editsOf?: (name: string) => UseEdits;
};

// One of many files: a list of the names, and one button.
export function ViewFiles({ names, open, disabled, editsOf }: ViewFilesProps) {
  const id = useId();
  const [chosen, setChosen] = useState("");
  const name = names.includes(chosen) ? chosen : names[0];
  if (name === undefined) return null;
  return (
    <div className="file-viewer__pick">
      <label htmlFor={id}>{FILE_VIEWER_TEXT.fileToView}</label>
      <select id={id} className="rules-filter__select" value={name} disabled={disabled} onChange={({ target }) => setChosen(target.value)}>
        {names.map((one) => (
          <option key={one}>{one}</option>
        ))}
      </select>
      <ViewButton label={FILE_VIEWER_TEXT.view} file={() => open(name)} disabled={disabled} edits={editsOf?.(name)} />
    </div>
  );
}
