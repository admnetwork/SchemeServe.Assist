import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { bytesOf, markdownDocument, type FileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";

// The parts that "Give feedback" and "Report a problem" share (slice 13 Task 23): a button in the line below the message box, and
// a panel with a warning, Download, and Copy. The person sends the file. Assist sends it nowhere.

export type FormControl = { open: boolean; setOpen: (open: boolean) => void };
type Input = RefObject<HTMLTextAreaElement>;

const TEXT = {
  downloaded: "The file is in your downloads. Assist sent it to nobody, so send it yourself.",
  copied: "Copied. Assist sent it to nobody, so paste it into a message.",
  refused: "The browser could not copy the report. Use Download.",
} as const;

type FormPanelProps = {
  id: string;
  title: string;
  input: Input;
  // True after a click of the person. A tool that opens the form leaves the focus where it is.
  takesFocus: boolean;
  warning: string;
  fileName: (at: Date) => string;
  text: (at: Date) => string;
  // The input of the form. After a change of it, the last file or copy is old, so its message goes away.
  edited: string;
  // The controls above the warning.
  children: ReactNode;
};

export const warningId = (id: string): string => `${id}-warning`;

export function FormPanel({ id, title, input, takesFocus, warning, fileName, text, edited, children }: FormPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");
  // The report has its time. So while nothing changed since View, Download gives the report that the person saw.
  const viewed = useRef<{ at: Date; file: FileDocument } | undefined>(undefined);
  useLayoutEffect(() => {
    setStatus("");
    viewed.current = undefined;
  }, [edited]);
  const first = useRef(takesFocus);
  useLayoutEffect(() => {
    const element = panel.current;
    if (first.current) element?.querySelector("textarea")?.focus();
    return () => {
      if (element?.contains(document.activeElement)) input.current?.focus();
    };
  }, [input]);

  const fileAt = (at: Date) => markdownDocument(fileName(at), text(at), "report");
  function view() {
    const at = new Date();
    viewed.current = { at, file: fileAt(at) };
    return viewed.current.file;
  }

  function download() {
    const seen = viewed.current;
    const file = seen !== undefined && text(seen.at) === seen.file.content ? seen.file : fileAt(new Date());
    downloadFile(file.name, bytesOf(file), file.type);
    setStatus(TEXT.downloaded);
  }

  async function copy() {
    try {
      // navigator.clipboard is undefined on an insecure connection, and the call then throws.
      await navigator.clipboard.writeText(text(new Date()));
      setStatus(TEXT.copied);
    } catch {
      setStatus(TEXT.refused);
    }
  }

  return (
    <div ref={panel} id={id} className="feedback" role="group" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`} className="data-choice__title">
        {title}
      </p>
      <div className="feedback__fields">{children}</div>
      <p id={warningId(id)} className="composer__note">
        {warning}
      </p>
      <div className="feedback__actions">
        <button type="button" className="small-button" onClick={download}>
          Download
        </button>
        <ViewButton label={FILE_VIEWER_TEXT.view} file={view} />
        <button type="button" className="small-button" onClick={() => void copy()}>
          Copy
        </button>
        <p className="composer__note" role="status">
          {status}
        </p>
      </div>
    </div>
  );
}

// The button of a form, and what its panel needs. The button is empty when the page has no chat.
export function useFormButton(control: FormControl | undefined, title: string): { id: string; takesFocus: boolean; button: ReactNode } {
  const id = useId();
  const byPerson = useRef(false);
  if (control === undefined) return { id, takesFocus: false, button: null };
  const { open, setOpen } = control;
  if (!open) byPerson.current = false;
  return {
    id,
    takesFocus: byPerson.current,
    button: (
      <button
        type="button"
        className="composer__foot-button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          // Not each browser gives the focus to a button that the person clicks.
          if (open) event.currentTarget.focus();
          byPerson.current = !open;
          setOpen(!open);
        }}
      >
        {title}
      </button>
    ),
  };
}
