import { useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { RequestedItem } from "../../domain/build/documents/requested";
import { likelyQuestions, type DocumentQuestion, type Wording } from "../../domain/build/documents/review";
import { QuestionOptions, TextField } from "./DocumentFields";
import { DOCUMENT_NAMES, REASON_TEXT, sentence, textOf, wholeList } from "./documents-text";
import { withEntry, type DocumentsState } from "../../jobs/build/useDocumentsReview";

// The rows of the review that need the person: a text to write, an item with no match, and a match that is not certain. A row stays in its
// place after the decision, and each button keeps its place, so the focus stays.

type State = "open" | "wording" | "check" | "done" | "correct" | "out";
const STATES: Readonly<Record<State, { text: string; look: string }>> = {
  open: { text: "Decision needed", look: "choice" },
  wording: { text: "Wording needed", look: "choice" },
  check: { text: "Check", look: "choice" },
  done: { text: "Done", look: "matched" },
  correct: { text: "Correct", look: "matched" },
  out: { text: "Left out", look: "create" },
};

function ReviewRow({ name, state, notes, isShort = false, children }: { name: string; state: State; notes: readonly string[]; isShort?: boolean; children: ReactNode }) {
  const { text, look } = STATES[state];
  return (
    <li className={`mapping-row mapping-row--${look}${isShort ? " document-row--short" : ""}`} aria-label={name}>
      <div className="mapping-row__head mapping-row__head--beside">
        <span className="mapping-row__name">{name}</span>
        <span className={`mapping-pill mapping-pill--${look}`}>{text}</span>
      </div>
      {notes.map((note) => (
        <p key={note} className="compare__note">
          {note}
        </p>
      ))}
      {children}
    </li>
  );
}

// The visible words come first in the name of the button, so that a person can say them.
export const Action = ({ label, of, isOpen, onClick }: { label: string; of: string; isOpen?: boolean; onClick: () => void }) => (
  <button type="button" className="small-button" aria-label={`${label}: ${of}`} aria-expanded={isOpen} onClick={onClick}>
    {label}
  </button>
);

const placeOf = ({ document, group }: RequestedItem) => `${DOCUMENT_NAMES[document]}${group === null ? "" : `, ${group}`}.`;

export function WordingRow({ wording, onDocument }: { wording: Wording; onDocument: DocumentsState["changeDocument"] }) {
  const { document, key, subject, section, text, isOff, asks, proposal } = wording;
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const whole = asks.map((item) => item.text).filter((ask) => ask !== subject);
  return (
    <ReviewRow
      name={subject}
      state={isOff ? "out" : text === null ? "wording" : "done"}
      notes={[`${DOCUMENT_NAMES[document]}, ${section}. ${asks.length > 0 ? REASON_TEXT.wording : "The specification does not ask for this text. Assist adds it as a default."}`, ...whole.map((ask) => `The specification says: "${ask}"`), ...(proposal === null ? [] : [...(text === null ? [`Assist proposes: "${proposal.text}". Check it before you use it. The document does not have it until then.`] : []), ...proposal.units.map((unit) => `The specification says: "${textOf(unit)}"`)])]}
    >
      <div className="export-row">
        {!isOff && proposal !== null && (text === null || text === proposal.text) && (
          <Action key="use" label={text === null ? "Use the proposed text" : "Undo"} of={subject} onClick={() => onDocument(document, (before) => ({ ...before, texts: withEntry(before.texts, subject, text === null ? proposal.text : undefined) }))} />
        )}
        {!isOff && (
          <Action
            key="write"
            label="Write the text"
            of={subject}
            isOpen={isOpen || text !== null}
            onClick={() => {
              flushSync(() => setOpen(true));
              field.current?.focus();
            }}
          />
        )}
        <Action key="out" label={isOff ? "Put back" : "Leave out"} of={subject} onClick={() => onDocument(document, (before) => ({ ...before, off: withEntry(before.off, key, isOff ? undefined : true) }))} />
      </div>
      {!isOff && (isOpen || text !== null) && <TextField name={subject} input={field} value={text ?? ""} onText={(next) => onDocument(document, (before) => ({ ...before, texts: withEntry(before.texts, subject, next.trim() === "" ? undefined : next) }))} />}
    </ReviewRow>
  );
}

// The words before the times of a document. With no rules in the import, nothing makes the document at these times.
export const timesLead = (withoutRules: boolean) => (withoutRules ? "No rule makes the document, so these times have no effect" : "SchemeServe makes the document at");

type ItemProps = { item: RequestedItem; wasOpen: boolean; choice: DocumentsState["itemChoices"][string]; questions: readonly DocumentQuestion[]; withoutRules?: boolean; onItem: DocumentsState["changeItem"] };

export function ItemRow({ item, wasOpen, choice = {}, questions, withoutRules = false, onItem }: ItemProps) {
  const { id, text, state, reason, by, isCertain } = item;
  const { use, questions: picked = [], text: written = "" } = choice;
  const [form, setForm] = useState<"pick" | "write" | null>(null);
  const [next, setNext] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const selectId = useId();
  const isOut = choice.isOut === true;
  // The times of a document are in its card, so this row has no question and no text.
  const isProduction = item.kind === "production";
  const isAccepted = use === "accept";
  const shows = isOut ? null : (form ?? (use === "pick" && picked.length > 0 ? "pick" : use === "write" && written !== "" ? "write" : null));
  const open = (which: "pick" | "write") => {
    flushSync(() => setForm(which));
    (which === "pick" ? select : field).current?.focus();
  };
  const change = (questionsNow: readonly string[]) => onItem(id, { use: questionsNow.length > 0 ? "pick" : undefined, questions: questionsNow });
  const byKey = new Map(questions.map((question) => [question.key, question.label]));
  const row: State = isOut ? "out" : state === "needs-decision" ? "open" : state === "not-built" ? "out" : !isCertain ? "check" : isAccepted ? "correct" : "done";
  // Each label is here, because a wrong match can be the last one.
  const found = by.length === 0 || use === "write" ? [] : [`${isProduction ? timesLead(withoutRules) : isOut ? "The document still shows" : isCertain ? "In the document" : "Assist matched it with"}: ${sentence(wholeList(by))}`];
  const lacks = item.missing.length === 0 ? [] : [`The document does not have: ${sentence(wholeList(item.missing))}`];
  const also = isOut || isCertain || item.also.length === 0 ? [] : [`The build also has: ${sentence(wholeList(item.also))}`];
  return (
    <ReviewRow name={text} state={row} isShort={!wasOpen} notes={[[placeOf(item), ...(reason === null ? [] : [REASON_TEXT[reason]]), ...found, ...also, ...lacks].join(" ")]}>
      <div className="export-row">
        {!isOut && (!wasOpen || by.length > 0) && use !== "pick" && use !== "write" && (
          <Action key="accept" label={isAccepted ? "Undo" : isProduction ? "Keep these times" : wasOpen ? "This is enough" : "Correct"} of={text} onClick={() => onItem(id, { use: isAccepted ? undefined : "accept" })} />
        )}
        {!isOut && !isProduction && <Action key="pick" label={wasOpen ? "Choose a question" : "Change"} of={text} isOpen={shows === "pick"} onClick={() => open("pick")} />}
        {!isOut && !isProduction && wasOpen && <Action key="write" label="Write the text" of={text} isOpen={shows === "write"} onClick={() => open("write")} />}
        {!isProduction && <Action key="out" label={isOut ? "Put back" : "Leave out"} of={text} onClick={() => onItem(id, { isOut: !isOut })} />}
      </div>
      {shows === "pick" && (
        <div className="document-pick">
          {picked.map((key) => (
            <span key={key} className="document-pick__one">
              {byKey.get(key) ?? "A question that the build does not have now"}
              <button
                type="button"
                className="small-button"
                aria-label={`Remove ${byKey.get(key) ?? "the question"} from ${text}`}
                onClick={() => {
                  setForm("pick");
                  change(picked.filter((one) => one !== key));
                  select.current?.focus();
                }}
              >
                Remove
              </button>
            </span>
          ))}
          <label className="visually-hidden" htmlFor={selectId}>{`Question for ${text}`}</label>
          <select ref={select} id={selectId} className="input document-pick__select" value={next} onChange={(event) => setNext(event.target.value)}>
            <QuestionOptions likely={likelyQuestions(item, questions)} questions={questions} />
          </select>
          <Action
            label="Use this question"
            of={text}
            onClick={() => {
              if (next !== "" && !picked.includes(next)) change([...picked, next]);
              setNext("");
            }}
          />
        </div>
      )}
      {shows === "write" && <TextField name={text} input={field} value={written} onText={(now) => onItem(id, { use: now.trim() === "" ? undefined : "write", text: now.trim() === "" ? undefined : now })} />}
    </ReviewRow>
  );
}
