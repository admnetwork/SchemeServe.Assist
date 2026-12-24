import { useId, useMemo } from "react";
import { MAX_OPTION_CHARS, NO_CALL, isCurrent, likeFinder, type DroppedSuggestion, type Suggestion, type SuggestFailure, type SuggestState, type WhyNot, type WithAccepted } from "../../domain/build/spec-suggest";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { TextList, typeWords } from "./SpecCorrection";

// The questions that the specification needs but does not ask for (slice 11 Task 34). The person reads the rule and accepts
// each one, or leaves it. The rule is the text of the specification. The question, its answers, and the reason are words of
// the model. React shows all of them as text.

const LEAD_END = "The build does not have a question before you accept it. An accepted question is optional, because the specification does not say that it is required. You can make it required in SchemeServe after the import. These points do not block the import.";

export const SUGGEST_TEXT = {
  title: "Questions that the specification needs but does not ask for",
  lead: `A rule of the specification needs each of these answers, and no question asks for it. ${LEAD_END}`,
  leadOpen: `A rule of the specification needs each of these answers. Some sections are not built, so a suggestion can repeat what they ask. ${LEAD_END}`,
  held: "Assist looks for missing questions when each section is built and the build is complete. It did not look at this build yet. You can look now, but a suggestion can then repeat what a section that is not built asks.",
  working: "Assist looks for questions that the specification needs but does not ask for.",
  ready: "The build is ready, and you can use it now.",
  count: (count: number) => `Assist suggests ${plural(count, "question", "questions")} that the specification needs. Look at the list below.`,
  none: "Assist found no question that is missing. It can miss one, so read the rules of the specification too.",
  notAvailable: "The suggestions are not available. The build did not change.",
  stopped: "You stopped the search for missing questions. The build did not change.",
  unreadable: "The model gave a reply that Assist cannot read.",
  tooLarge: "The specification and the questions of the build are too large for one call of the model. A new try cannot help, so read the rules of the specification.",
  old: "The results below are from before the last change of the build.",
  now: "Look for missing questions now",
  again: "Try again to find missing questions",
  accept: "Accept",
  undo: "Undo",
  accepted: "Accepted",
  open: "Not in the build",
  like: (text: string) => `The build asks "${text}". Compare the two, because they can be the same question.`,
  likeAccepted: (text: string) => `The build also asks "${text}". Compare the two. If they are the same question, undo this one, or the build asks it two times.`,
  same: (text: string) => `It is "${text}".`,
  notInText: (quote: string) => `These words of the model are not in the specification: "${quote}"`,
  notes: "Questions of the build whose words and answer do not fit",
  dropped: (count: number) => `Suggestions that Assist did not use: ${count}`,
  droppedNotes: (count: number) => `Assist did not use ${plural(count, "note", "notes")} about a question that the build does not have.`,
  why: {
    quote: "The specification does not have the words that the model gave as the rule.",
    "short-quote": "One word does not show which rule needs the question.",
    type: "Assist does not add a question with this type of answer.",
    options: "A list needs two or more answers.",
    "long-option": `An answer of the list has more than ${MAX_OPTION_CHARS} characters.`,
    table: "The build does not have the table of the question.",
    asked: "The build asks this question already.",
    repeated: "Another suggestion asks the same.",
    refused: "SchemeServe does not accept the question.",
  } satisfies Record<WhyNot, string>,
} as const;

function problemText(problem: SuggestFailure): string {
  if (problem.kind === "stopped") return SUGGEST_TEXT.stopped;
  if (problem.kind === "too-large") return `${SUGGEST_TEXT.notAvailable} ${SUGGEST_TEXT.tooLarge}`;
  return `${SUGGEST_TEXT.notAvailable} ${problem.kind === "unreadable" ? SUGGEST_TEXT.unreadable : (problem.message ?? "")}`.trim();
}

function whyText({ why, same, quote }: Omit<DroppedSuggestion, "text">): string {
  return [SUGGEST_TEXT.why[why], ...(same === undefined ? [] : [SUGGEST_TEXT.same(same)]), ...(quote === undefined ? [] : [SUGGEST_TEXT.notInText(quote)])].join(" ");
}

type Props = {
  // Undefined before the first call.
  suggest: SuggestState | undefined;
  // The set of the build, without the accepted suggestions.
  built: QuestionSet;
  // True when a section failed or did not run, also when the person gave a reason not to build it.
  isPart: boolean;
  suggested: Pick<WithAccepted, "added" | "notAdded">;
  // The set of the result, for the names of the pages and the tables.
  set: QuestionSet;
  sections: readonly SpecSection[];
  // True while a call runs. A new list replaces the suggestions that are not accepted.
  off: boolean;
  // True when a call can give a new list now.
  canLook: boolean;
  onAccept: (id: string) => void;
  onUndo: (id: string) => void;
  onLook: () => void;
};

export function SpecSuggestions({ suggest = NO_CALL, built, isPart, suggested, set, sections, off, canLook, onAccept, onUndo, onLook }: Props) {
  const id = useId();
  const { suggestions, accepted, problem, dropped, droppedNotes, notes, seen } = suggest;
  const isNew = useMemo(() => isCurrent(suggest, built), [suggest, built]);
  const like = useMemo(() => likeFinder(set), [set]);
  const likes = useMemo(() => new Map(suggestions.map((one) => [one.id, like(one, suggested.added.find((item) => item.id === one.id)?.name)])), [suggestions, like, suggested]);
  const hasResults = suggestions.length + dropped.length + notes.length + droppedNotes > 0;
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {SUGGEST_TEXT.title}
      </h2>
      {problem !== null && <p className="compare__note">{problemText(problem)}</p>}
      {problem === null && !isNew && canLook && <p className="compare__note">{SUGGEST_TEXT.held}</p>}
      {seen !== null && !isNew && hasResults && <p className="compare__note">{SUGGEST_TEXT.old}</p>}
      {canLook && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={onLook}>
            {problem === null ? SUGGEST_TEXT.now : SUGGEST_TEXT.again}
          </button>
        </div>
      )}
      {problem === null && isNew && suggestions.length === 0 && <p className="compare__note">{SUGGEST_TEXT.none}</p>}
      {suggestions.length > 0 && (
        <>
          <p className="compare__note">{isPart ? SUGGEST_TEXT.leadOpen : SUGGEST_TEXT.lead}</p>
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
                  notAdded={suggested.notAdded.find((item) => item.id === one.id)}
                  like={likes.get(one.id) ?? null}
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
      <TextList title={SUGGEST_TEXT.dropped(dropped.length)} texts={dropped.map((one) => `"${one.text}": ${whyText(one)}`)} />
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

type RowProps = { suggestion: Suggestion; sectionTitle: string; place: string; isAccepted: boolean; notAdded: WithAccepted["notAdded"][number] | undefined; like: string | null; off: boolean; onChange: () => void };

// Accept and Undo are one button with two labels, so the focus stays on it.
function SuggestionRow({ suggestion: { text, quote, mark, type, options, reason }, sectionTitle, place, isAccepted, notAdded, like, off, onChange }: RowProps) {
  const action = isAccepted ? SUGGEST_TEXT.undo : SUGGEST_TEXT.accept;
  const isIn = isAccepted && notAdded === undefined;
  return (
    <li className={`mapping-row mapping-row--${isIn ? "matched" : "choice"}`} aria-label={text}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{text}</span>
        <span className={`mapping-pill mapping-pill--${isIn ? "matched" : "choice"}`}>{isIn ? SUGGEST_TEXT.accepted : SUGGEST_TEXT.open}</span>
      </div>
      <p className="compare__note">{`The rule, from the section "${sectionTitle}":`}</p>
      <blockquote className="evidence-item__quote">
        {quote.slice(0, mark.start)}
        <mark>{quote.slice(mark.start, mark.end)}</mark>
        {quote.slice(mark.end)}
      </blockquote>
      <AssistSays text={reason} />
      <p className="compare__note">{`Answer: ${typeWords(type)}${options.length === 0 ? "" : ` with ${options.join(", ")}`}. Place: ${place}. The question is optional.`}</p>
      {like !== null && notAdded === undefined && <p className="compare__note">{isAccepted ? SUGGEST_TEXT.likeAccepted(like) : SUGGEST_TEXT.like(like)}</p>}
      {isAccepted && notAdded !== undefined && <p className="compare__note">{`You accepted this question, but it is not in the build. ${whyText(notAdded)}`}</p>}
      <div className="export-row">
        <button type="button" className="small-button" disabled={off} aria-label={`${action}: ${text}`} onClick={onChange}>
          {action}
        </button>
      </div>
    </li>
  );
}
