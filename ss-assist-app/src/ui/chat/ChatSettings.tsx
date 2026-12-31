import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ChatMode } from "../../domain/chat/request";
import { CLEAN_TEXT } from "../../jobs/submission/clean-rule";
import { SegmentedChoice } from "../SegmentedChoice";
import type { ChatSettingsState, DataChoice } from "./chat-settings";

// The settings of the chat (slice 13 Task 11): Fast or Deep in the message box, and the data choice below it. After the
// data choice, one line stays.
// Each statement on the data comes from docs/specs/doing/slice-13-chat-and-generation.md, "Hide personal data". Do not
// promise more here. The statement on Cloudflare is false if the calls go through AI Gateway with its logs or its cache on.

// The note of the composer until the person makes the data choice. The question itself is in view, so the note is for a
// screen reader only.
export const DATA_CHOICE_NOTE = "Send is off. First choose how the chat uses personal data.";

const TEXT = {
  deep: "Deep is for hard questions. It can think for minutes and usually costs more. A change applies from the next message.",
  deepNote: "Deep can take minutes and usually costs more.",
  question: "How can the chat use personal data?",
  real: "The model gets text, answers, and lookup rows as they are. In a case or a submission, code holds back each password, access code, and bank or card number that it recognizes.",
  // The important gaps stay in view. The rest is in a closed part.
  hide: "The chat gets labels, such as [Client name 1], and no lookup rows. Code can miss a name in free text. It usually misses other people, such as a director or a broker, and it does not find registration or passport numbers.",
  place: "Assist stores no case data and no client data on its server. The model runs on Cloudflare.",
  moreTitle: "More on personal data",
  more: [
    "The model gets a label in place of each value that code finds. The real values come back in the reply.",
    "Code knows only the cases that Assist read in this conversation.",
    "Code finds the name of the client of the case. In the answers, it finds the names, addresses, emails, phone numbers, and dates of birth that have their own kind of question.",
    "In each text, it finds an email, a UK postcode, a phone number, and a National Insurance number by the usual form.",
    "It can miss a short form, a wrong spelling, and a name that is a common word in small letters. It can miss a part of a firm name in small letters.",
    "The chat cannot read a submission with this choice, because code alone cannot hide the data of a whole document.",
    "In a case, the chat does not get an answer whose question is not in the Published question set, apart from a yes, a no, or a short number.",
    "In a case or a submission, code holds back each password, access code, and bank or card number that it recognizes, with each choice. It does not do so in the text that you type.",
    "With real data, the model can put data of a case or a submission in the address of a SchemeServe request, and SchemeServe keeps the address in its log.",
    "An answer can be less exact. A word of the scheme that is the same as a hidden value gets a label too, for example a town.",
    "A change to this choice covers the whole conversation from the next message. Assist cannot take back what the model already got.",
    // Slice 13 Task 49.
    "A lookup is a table of the account, such as a list of trades. With real data, the chat gets its rows, and the mapping sends a list of more than 255 options when a value matches none of them. With hidden data, and before you choose, the chat gets the names of the columns, the number of rows, and made-up rows.",
    "The mapping sends the options of a list of 255 or fewer with each choice, because the model must choose one of them.",
    "This choice is for the chat. For a scheme change, the chat sends your words to a second model task. With hidden data, it does not send words that hold a value that code hides.",
    "Each model task that you start outside the chat sends its text as it is, but the mapping of a submission does not. With hidden data, the model maps a clean copy that you review and sign off. The search for personal data sends the original text, so that the model can list the names.",
    "Cloudflare states that it does not train on the content. It states that it keeps the content only as long as it needs it to give the reply, with limited exceptions, for example for legal duties. It can keep computed data of a prompt in a cache, and it does not state for how long.",
  ],
} as const;

const MODES: readonly { value: ChatMode; label: string }[] = [
  { value: "fast", label: "Fast" },
  { value: "deep", label: "Deep" },
];
const CHOICES: readonly { value: DataChoice; label: string; text: string }[] = [
  { value: "real", label: "Use real data", text: TEXT.real },
  { value: "hide", label: "Hide personal data", text: TEXT.hide },
];
const DATA_NAMES: Readonly<Record<DataChoice, string>> = { real: "real data", hide: "hidden" };

export function ModeSwitch({ settings: { mode, setMode } }: { settings: ChatSettingsState }) {
  return <SegmentedChoice name="Speed or depth" choices={MODES} value={mode} onChange={setMode} hint={TEXT.deep} />;
}

type ChatSettingsProps = {
  settings: ChatSettingsState;
  // True while a chat turn runs.
  busy: boolean;
  // The left part of the line below the message box. A given text goes in place of the usual note.
  line: (note?: string) => ReactNode;
  // The button for the sources, left of the button for the data choice.
  sources: ReactNode;
  // The button for feedback, at the end of the line.
  feedback: ReactNode;
  // The button for the report of a problem, after it.
  report?: ReactNode;
  input: RefObject<HTMLTextAreaElement>;
};

// The question shows until the person picks. The pick closes it, and the focus goes to the message box. The line below
// always names the choice, and opens the question again.
export function ChatSettings({ settings: { mode, data, setData, asks, onAgreed }, busy, line, sources, feedback, report, input }: ChatSettingsProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // The change that waits for a yes, because it removes work.
  const [asked, setAsked] = useState<{ value: DataChoice; text: string } | null>(null);
  const shown = open || data === undefined;
  const hold = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);
  useEffect(() => {
    if (!shown) setAsked(null);
  }, [shown]);
  useEffect(() => {
    if (asked) hold.current?.focus();
  }, [asked]);

  function change(value: DataChoice) {
    setData(value);
    setAsked(null);
    setOpen(false);
    input.current?.focus();
  }
  function pick(value: DataChoice) {
    const text = value === data ? undefined : asks?.(value);
    if (text === undefined) change(value);
    else setAsked({ value, text });
  }

  return (
    <>
      {shown && (
        <div id={`${id}-data`} className="data-choice" role="group" aria-labelledby={`${id}-title`}>
          <p id={`${id}-title`} className="data-choice__title">
            {TEXT.question}
          </p>
          <div className="data-choice__options">
            {CHOICES.map(({ value, label, text }) => (
              <button
                key={value}
                type="button"
                className="data-choice__option"
                aria-pressed={data === value}
                aria-labelledby={`${id}-${value}`}
                aria-describedby={`${id}-${value}-text`}
                onClick={() => pick(value)}
              >
                <span id={`${id}-${value}`} className="data-choice__name">
                  {label}
                </span>
                <span id={`${id}-${value}-text`}>{text}</span>
              </button>
            ))}
          </div>
          {asked !== null && (
            <div role="alertdialog" aria-labelledby={`${id}-asks`}>
              <p id={`${id}-asks`}>{asked.text}</p>
              <div className="export-row">
                <button
                  ref={hold}
                  type="button"
                  className="small-button"
                  onClick={() => {
                    setAsked(null);
                    setOpen(false);
                    input.current?.focus();
                  }}
                >
                  {CLEAN_TEXT.keep}
                </button>
                <button
                  type="button"
                  className="small-button"
                  onClick={() => {
                    onAgreed?.();
                    change(asked.value);
                  }}
                >
                  {CLEAN_TEXT.agree}
                </button>
              </div>
            </div>
          )}
          <p className="composer__note">{TEXT.place}</p>
          <details className="data-choice__more">
            <summary>{TEXT.moreTitle}</summary>
            <ul>
              {TEXT.more.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
      <div className="composer__foot">
        {line(mode === "deep" ? TEXT.deepNote : undefined)}
        {sources}
        {data !== undefined && (
          <button type="button" className="composer__foot-button" aria-expanded={shown} aria-controls={shown ? `${id}-data` : undefined} onClick={() => setOpen(!shown)}>
            Personal data: {DATA_NAMES[data]}
          </button>
        )}
        {feedback}
        {report}
      </div>
    </>
  );
}
