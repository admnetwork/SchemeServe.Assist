import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { downloadFile } from "../bundle/download";
import { feedbackFileName } from "./feedback";

// "Give feedback" (slice 13 Task 23, first part). A button in the line below the message box opens a panel with a comment box.
// The person downloads or copies the report, and sends it. Assist sends it nowhere.

export type FeedbackControl = {
  comment: string;
  setComment: (comment: string) => void;
  // The report as it is now.
  report: (at: Date) => string;
};

type Input = RefObject<HTMLTextAreaElement>;

const TEXT = {
  title: "Give feedback",
  comment: "Your comment",
  placeholder: "What did you want, what happened, and what did you expect?",
  warning: "The file has your comment and the whole conversation. It can hold client details, also with \"Hide personal data\". Read it before you send it.",
  downloaded: "The file is in your downloads. Assist sent it to nobody, so send it yourself.",
  copied: "Copied. Assist sent it to nobody, so paste it into a message.",
  refused: "The browser could not copy the report. Use Download.",
} as const;

function Panel({ id, control: { comment, setComment, report }, input }: { id: string; control: FeedbackControl; input: Input }) {
  const panel = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState("");
  useLayoutEffect(() => {
    const element = panel.current;
    box.current?.focus();
    return () => {
      if (element?.contains(document.activeElement)) input.current?.focus();
    };
  }, [input]);

  function download() {
    const at = new Date();
    downloadFile(feedbackFileName(at), new TextEncoder().encode(report(at)), "text/markdown");
    setStatus(TEXT.downloaded);
  }

  async function copy() {
    try {
      // navigator.clipboard is undefined on an insecure connection, and the call then throws.
      await navigator.clipboard.writeText(report(new Date()));
      setStatus(TEXT.copied);
    } catch {
      setStatus(TEXT.refused);
    }
  }

  return (
    <div ref={panel} id={id} className="feedback" role="group" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`} className="data-choice__title">
        {TEXT.title}
      </p>
      <textarea
        ref={box}
        className="feedback__comment"
        aria-label={TEXT.comment}
        aria-describedby={`${id}-warning`}
        rows={3}
        placeholder={TEXT.placeholder}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
      <p id={`${id}-warning`} className="composer__note">
        {TEXT.warning}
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

// The panel, and the button for the line below the message box. Both are empty when the page has no chat.
export function useFeedbackPanel(control: FeedbackControl | undefined, input: Input): { panel: ReactNode; button: ReactNode } {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (control === undefined) return { panel: null, button: null };
  return {
    panel: open && <Panel id={id} control={control} input={input} />,
    button: (
      <button
        type="button"
        className="composer__foot-button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          // Not each browser gives the focus to a button that the person clicks.
          if (open) event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        {TEXT.title}
      </button>
    ),
  };
}
