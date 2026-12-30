import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { downloadFile } from "../../jobs/download";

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
  useLayoutEffect(() => setStatus(""), [edited]);
  const first = useRef(takesFocus);
  useLayoutEffect(() => {
    const element = panel.current;
    if (first.current) element?.querySelector("textarea")?.focus();
    return () => {
      if (element?.contains(document.activeElement)) input.current?.focus();
    };
  }, [input]);

  function download() {
    const at = new Date();
    downloadFile(fileName(at), new TextEncoder().encode(text(at)), "text/markdown");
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
