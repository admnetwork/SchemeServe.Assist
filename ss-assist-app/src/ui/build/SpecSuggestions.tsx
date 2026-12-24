import { useId } from "react";
import type { WithAccepted, Suggestion, SuggestFailure, SuggestState, WhyNot } from "../../domain/build/spec-suggest";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { TextList, typeWords } from "./SpecCorrection";

// The questions that the specification needs but does not ask for (slice 11 Task 34). The person reads the rule and accepts
// each one, or leaves it. The rule is the text of the specification. The question, its answers, and the reason are words of
// the model. React shows all of them as text.

export const SUGGEST_TEXT = {
  title: "Questions that the specification needs but does not ask for",
  lead: "A rule of the specification needs each of these answers, and no question asks for it. The build does not have a question before you accept it. An accepted question is optional, because the specification does not say that it is required. You can make it required in SchemeServe after the import. These points do not block the import.",
  working: "Assist looks for questions that the specification needs but does not ask for. The build is ready, and you can use it now.",
  none: "Assist found no question that is missing. It can miss one, so read the rules of the specification too.",
  notAvailable: "The suggestions are not available. The build did not change.",
  stopped: "You stopped the search for missing questions. The build did not change.",
  unreadable: "The model gave a reply that Assist cannot read.",
  old: "The list below is from before the last change of the build.",
  again: "Try again to find missing questions",
  accept: "Accept",
  undo: "Undo",
  accepted: "Accepted",
  open: "Not in the build",
  notes: "Questions of the build whose words and answer do not fit",
  dropped: (count: number) => `Suggestions that Assist did not use: ${count}`,
  droppedNotes: (count: number) => `Assist did not use ${plural(count, "note", "notes")} about a question that the build does not have.`,
  why: {
    quote: "The specification does not have the words that the model gave as the rule.",
    "short-quote": "One word does not show which rule needs the question.",
    type: "Assist does not add a question with this type of answer.",
    options: "A list needs two or more answers.",
    table: "The build does not have the table of the question.",
    asked: "The build asks this question already.",
    repeated: "Another suggestion asks the same.",
    refused: "SchemeServe does not accept the question.",
  } satisfies Record<WhyNot, string>,
} as const;

function problemText(problem: SuggestFailure): string {
  if (problem.kind === "stopped") return SUGGEST_TEXT.stopped;
  return `${SUGGEST_TEXT.notAvailable} ${problem.kind === "unreadable" ? SUGGEST_TEXT.unreadable : (problem.message ?? "")}`.trim();
}

type Props = {
  suggest: SuggestState;
  suggested: Pick<WithAccepted, "added" | "notAdded">;
  // The set of the result, for the names of the pages and the tables.
  set: QuestionSet;
  sections: readonly SpecSection[];
  // True while a call runs. A new list replaces the suggestions that are not accepted.
  off: boolean;
  canTryAgain: boolean;
  onAccept: (id: string) => void;
  onUndo: (id: string) => void;
  onTryAgain: () => void;
};

export function SpecSuggestions({ suggest, suggested, set, sections, off, canTryAgain, onAccept, onUndo, onTryAgain }: Props) {
  const id = useId();
  const { suggestions, accepted, problem, dropped, droppedNotes, notes } = suggest;
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {SUGGEST_TEXT.title}
      </h2>
      {problem !== null && <p className="compare__note">{problemText(problem)}</p>}
      {problem !== null && suggestions.length > 0 && <p className="compare__note">{SUGGEST_TEXT.old}</p>}
      {canTryAgain && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={onTryAgain}>
            {SUGGEST_TEXT.again}
          </button>
        </div>
      )}
      {problem === null && suggestions.length === 0 && <p className="compare__note">{SUGGEST_TEXT.none}</p>}
      {suggestions.length > 0 && (
        <>
          <p className="compare__note">{SUGGEST_TEXT.lead}</p>
          <ul className="mapping-list" aria-labelledby={id}>
            {suggestions.map((one) => {
              const isAccepted = accepted.includes(one.id);
              return (
                <SuggestionRow
                  key={one.id}
                  suggestion={one}
                  sectionTitle={sections.find((section) => section.id === one.sectionId)?.title ?? ""}
                  place={placeText(one, set, suggested.added.find((item) => item.id === one.id)?.page ?? one.page)}
                  isAccepted={isAccepted}
                  whyNot={suggested.notAdded.find((item) => item.id === one.id)?.why}
                  off={off}
                  onChange={() => (isAccepted ? onUndo : onAccept)(one.id)}
                />
              );
            })}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <>
          <h3 className="export-card__label">{SUGGEST_TEXT.notes}</h3>
          <ul className="build-limits" aria-label={SUGGEST_TEXT.notes}>
            {notes.map(({ name, text, note }, index) => (
              <li key={`${name}:${index}`}>
                {`"${text}"`}
                <AssistSays text={note} />
              </li>
            ))}
          </ul>
        </>
      )}
      <TextList title={SUGGEST_TEXT.dropped(dropped.length)} texts={dropped.map(({ text, why }) => `"${text}": ${SUGGEST_TEXT.why[why]}`)} />
      {droppedNotes > 0 && <p className="compare__note">{SUGGEST_TEXT.droppedNotes(droppedNotes)}</p>}
    </section>
  );
}

function placeText({ table }: Suggestion, set: QuestionSet, page: string | null): string {
  if (table !== null) {
    const text = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === table)?.text;
    return `asked for each item of ${text ? `"${text}"` : "a table that the build does not have"}`;
  }
  const title = set.questionPages.find(({ questionPageId }) => questionPageId === page)?.pageTitle;
  return title ? `at the end of the page "${title}"` : "on the page with the nearest questions";
}

type RowProps = { suggestion: Suggestion; sectionTitle: string; place: string; isAccepted: boolean; whyNot: WhyNot | undefined; off: boolean; onChange: () => void };

// Accept and Undo are one button with two labels, so the focus stays on it.
function SuggestionRow({ suggestion: { text, quote, type, options, reason, like }, sectionTitle, place, isAccepted, whyNot, off, onChange }: RowProps) {
  const action = isAccepted ? SUGGEST_TEXT.undo : SUGGEST_TEXT.accept;
  const isIn = isAccepted && whyNot === undefined;
  return (
    <li className={`mapping-row mapping-row--${isIn ? "matched" : "choice"}`} aria-label={text}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{text}</span>
        <span className={`mapping-pill mapping-pill--${isIn ? "matched" : "choice"}`}>{isIn ? SUGGEST_TEXT.accepted : SUGGEST_TEXT.open}</span>
      </div>
      <p className="compare__note">{`The rule, from the section "${sectionTitle}":`}</p>
      <blockquote className="evidence-item__quote">{quote}</blockquote>
      <AssistSays text={reason} />
      <p className="compare__note">{`Answer: ${typeWords(type)}${options.length === 0 ? "" : ` with ${options.join(", ")}`}. Place: ${place}. The question is optional.`}</p>
      {like !== null && <p className="compare__note">{`The build asks "${like}". Compare the two, because they can be the same question.`}</p>}
      {isAccepted && whyNot !== undefined && <p className="compare__note">{`You accepted this question, but it is not in the build. ${SUGGEST_TEXT.why[whyNot]}`}</p>}
      <div className="export-row">
        <button type="button" className="small-button" disabled={off} aria-label={`${action}: ${text}`} onClick={onChange}>
          {action}
        </button>
      </div>
    </li>
  );
}
