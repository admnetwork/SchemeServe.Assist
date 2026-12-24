import { useState, type ReactNode, type RefObject } from "react";
import { reportFileName, type ReportWords } from "../../domain/session-log/report";
import { keepDraft } from "../SegmentedChoice";
import { FormPanel, useFormButton, warningId, type FormControl } from "./FormPanel";

// "Report a problem" (slice 13 Task 23). The person writes or edits the words, and code adds the facts and the log. The form
// needs no model. A draft of the chat is plain text in the boxes, so no part of it is a control.

export type ReportControl = FormControl & {
  words: ReportWords;
  setWords: (words: ReportWords) => void;
  // True when the words started as a draft of the chat.
  byChat: boolean;
  // True when that draft has real values in place of the labels of the model.
  hidden: boolean;
  // True when the words are from before a new conversation, or from another scheme or case.
  older: boolean;
  // The report as it is now. withConversation is the choice of the person.
  report: (at: Date, withConversation: boolean) => string;
};

const TEXT = {
  title: "Report a problem",
  byChat: "The chat wrote this draft. Check it, and change what is not correct.",
  hidden: 'With "Hide personal data", the draft has the real values, and not the labels.',
  older: "These words are from before a new conversation, or from another scheme or case. They can hold real client details. Check them, or remove them.",
  added: "Assist adds the environment, its version, the scheme id, the time, and the log of this session. The log has no answers and no names.",
  conversation: "Add the whole conversation",
  conversationWarning: 'The conversation can hold client details, also with "Hide personal data".',
  show: "Show the whole report",
  hide: "Hide the whole report",
  whole: "The whole report",
  warning: "Check the text for client details before you copy or download it. With a time and a route, or a correlation id, a person with access to Arden can find the case.",
} as const;

const BOXES: readonly { name: keyof ReportWords; label: string }[] = [
  { name: "wanted", label: "What I wanted" },
  { name: "happened", label: "What happened" },
  { name: "expected", label: "What I expected" },
];

// The fields scroll, so the report can open below the part in view. jsdom has no scrollIntoView.
const intoView = (element: HTMLElement | null) => element?.scrollIntoView?.({ block: "nearest" });

type Input = RefObject<HTMLTextAreaElement>;

// The choice to add the conversation goes back to off when the form closes.
function Panel({ id, control: { words, setWords, byChat, hidden, older, report }, input, takesFocus }: { id: string; control: ReportControl; input: Input; takesFocus: boolean }) {
  const [withConversation, setWithConversation] = useState(false);
  const [shown, setShown] = useState(false);
  const text = (at: Date) => report(at, withConversation);
  return (
    <FormPanel id={id} title={TEXT.title} input={input} takesFocus={takesFocus} warning={TEXT.warning} fileName={reportFileName} text={text} edited={JSON.stringify([words, withConversation])}>
      {(byChat || older) && <p className="composer__note composer__note--strong">{[older ? TEXT.older : TEXT.byChat, ...(hidden ? [TEXT.hidden] : [])].join(" ")}</p>}
      {BOXES.map(({ name, label }) => (
        <label key={name} className="feedback__field">
          {label}
          <textarea className="feedback__comment" aria-label={label} aria-describedby={warningId(id)} rows={2} value={words[name]} onChange={(event) => setWords({ ...words, [name]: event.target.value })} />
        </label>
      ))}
      <p className="composer__note">{TEXT.added}</p>
      <div className="feedback__choice" onKeyDown={keepDraft}>
        <label>
          <input type="checkbox" checked={withConversation} aria-describedby={`${id}-conversation`} onChange={(event) => setWithConversation(event.target.checked)} /> {TEXT.conversation}
        </label>
        <p id={`${id}-conversation`} className="composer__note">
          {TEXT.conversationWarning}
        </p>
      </div>
      <button type="button" className="composer__foot-button feedback__show" aria-expanded={shown} aria-controls={shown ? `${id}-whole` : undefined} onClick={() => setShown(!shown)}>
        {shown ? TEXT.hide : TEXT.show}
      </button>
      {shown && (
        <pre ref={intoView} id={`${id}-whole`} className="feedback__whole" role="region" aria-label={TEXT.whole} tabIndex={0}>
          {text(new Date())}
        </pre>
      )}
    </FormPanel>
  );
}

// The panel, and the button for the line below the message box. Both are empty when the page has no chat.
export function useReportPanel(control: ReportControl | undefined, input: Input): { panel: ReactNode; button: ReactNode } {
  const { id, takesFocus, button } = useFormButton(control, TEXT.title);
  return { button, panel: control?.open && <Panel id={id} control={control} input={input} takesFocus={takesFocus} /> };
}
