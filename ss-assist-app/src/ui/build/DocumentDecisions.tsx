import { useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { RequestedItem } from "../../domain/build/documents/requested";
import { likelyQuestions, type DocumentQuestion, type Wording } from "../../domain/build/documents/review";
import { DOCUMENT_NAMES, listOf, REASON_TEXT, sentence } from "./documents-text";
import { withEntry, type DocumentsState } from "./useDocumentsReview";

// The rows of the review that need the person: a text to write, an item with no match, and a match that is not certain. A row stays in its
// place after the decision, and each button keeps its place, so the focus stays.

type State = "open" | "check" | "done" | "correct" | "out";
const STATES: Readonly<Record<State, { text: string; look: string }>> = {
  open: { text: "Decision needed", look: "choice" },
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

// A text that counts when the person leaves the field. The click on another control does that too, so no text is lost.
function TextField({ name, value, onCommit, input }: { name: string; value: string; onCommit: (text: string) => void; input: React.Ref<HTMLTextAreaElement> }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      ref={input}
      className="input document-text"
      rows={3}
      aria-label={`Text for the document: ${name}`}
      placeholder="The words that the client reads"
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
    />
  );
}

export function QuestionOptions({ likely = [], questions }: { likely?: readonly DocumentQuestion[]; questions: readonly DocumentQuestion[] }) {
  const groups = new Map<string, DocumentQuestion[]>();
  for (const question of questions) {
    const label = question.table === null ? question.page : `${question.page}: ${question.table.heading}`;
    groups.set(label, [...(groups.get(label) ?? []), question]);
  }
  const optionsOf = (of: readonly DocumentQuestion[]) =>
    of.map(({ key, label }) => (
      <option key={key} value={key}>
        {label}
      </option>
    ));
  return (
    <>
      <option value="">Choose a question</option>
      {likely.length > 0 && <optgroup label="Likely">{optionsOf(likely)}</optgroup>}
      {[...groups].map(([label, own]) => (
        <optgroup key={label} label={label}>
          {optionsOf(own)}
        </optgroup>
      ))}
    </>
  );
}

const placeOf = ({ document, group }: RequestedItem) => `${DOCUMENT_NAMES[document]}${group === null ? "" : `, ${group}`}.`;

export function WordingRow({ wording, onDocument }: { wording: Wording; onDocument: DocumentsState["changeDocument"] }) {
  const { document, key, subject, section, text, isOff, asks } = wording;
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const whole = asks.map((item) => item.text).filter((ask) => ask !== subject);
  return (
    <ReviewRow
      name={subject}
      state={isOff ? "out" : text === null ? "open" : "done"}
      notes={[`${DOCUMENT_NAMES[document]}, ${section}. ${asks.length > 0 ? REASON_TEXT.wording : "The specification does not ask for this text. Assist adds it as a default."}`, ...whole.map((ask) => `The specification says: "${ask}"`)]}
    >
      <div className="export-row">
        {!isOff && (
          <Action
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
      {!isOff && (isOpen || text !== null) && <TextField name={subject} input={field} value={text ?? ""} onCommit={(next) => onDocument(document, (before) => ({ ...before, texts: withEntry(before.texts, subject, next.trim() === "" ? undefined : next) }))} />}
    </ReviewRow>
  );
}

type ItemProps = { item: RequestedItem; wasOpen: boolean; choice: DocumentsState["itemChoices"][string]; questions: readonly DocumentQuestion[]; onItem: DocumentsState["changeItem"] };

export function ItemRow({ item, wasOpen, choice = {}, questions, onItem }: ItemProps) {
  const { id, text, state, reason, by, isCertain } = item;
  const { use, questions: picked = [], text: written = "" } = choice;
  const [form, setForm] = useState<"pick" | "write" | null>(null);
  const [next, setNext] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const selectId = useId();
  const isOut = use === "leave-out";
  const isAccepted = use === "accept";
  const shows = isOut ? null : (form ?? (use === "pick" && picked.length > 0 ? "pick" : use === "write" && written !== "" ? "write" : null));
  const open = (which: "pick" | "write") => {
    flushSync(() => setForm(which));
    (which === "pick" ? select : field).current?.focus();
  };
  const change = (questionsNow: readonly string[]) => onItem(id, { use: questionsNow.length > 0 ? "pick" : undefined, questions: questionsNow });
  // The way that the person used before "Leave out".
  const before = picked.length > 0 ? "pick" : written !== "" ? "write" : undefined;
  const byKey = new Map(questions.map((question) => [question.key, question.label]));
  const row: State = isOut ? "out" : state === "needs-decision" ? "open" : state === "not-built" ? "out" : !isCertain ? "check" : isAccepted ? "correct" : "done";
  const found = by.length === 0 ? null : `${isCertain ? "In the document" : "Assist matched it with"}: ${sentence(listOf(by))}`;
  return (
    <ReviewRow name={text} state={row} isShort={!wasOpen} notes={[[placeOf(item), ...(reason === null ? [] : [REASON_TEXT[reason]]), ...(isOut || use === "write" ? [] : found === null ? [] : [found])].join(" ")]}>
      <div className="export-row">
        {!isOut && (!wasOpen || by.length > 0) && use !== "pick" && use !== "write" && (
          <Action key="accept" label={isAccepted ? "Undo" : wasOpen ? "This is enough" : "Correct"} of={text} onClick={() => onItem(id, { use: isAccepted ? undefined : "accept" })} />
        )}
        {!isOut && <Action key="pick" label={wasOpen ? "Choose a question" : "Change"} of={text} isOpen={shows === "pick"} onClick={() => open("pick")} />}
        {!isOut && wasOpen && <Action key="write" label="Write the text" of={text} isOpen={shows === "write"} onClick={() => open("write")} />}
        <Action key="out" label={isOut ? "Put back" : "Leave out"} of={text} onClick={() => onItem(id, { use: isOut ? before : "leave-out" })} />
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
      {shows === "write" && <TextField name={text} input={field} value={written} onCommit={(now) => onItem(id, { use: now.trim() === "" ? undefined : "write", text: now.trim() === "" ? undefined : now })} />}
    </ReviewRow>
  );
}
