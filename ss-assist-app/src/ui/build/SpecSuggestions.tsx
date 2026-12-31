import { MAX_FAILED_CALLS } from "../../domain/build/spec-correct-loop";
import { Fragment, useId, useMemo } from "react";
import { notesOfKept } from "../../domain/build/spec-asked-twice";
import { NO_CALL, isCurrent, isLastRun, likeFinder, placesOf, type DroppedSuggestion, type Suggestion, type SuggestFailure, type SuggestState, type WhyNot, type WithAccepted } from "../../domain/build/spec-suggest";
import type { Marked } from "../../domain/build/spec-rule-text";
import { MAX_OPTION_CHARS } from "../../domain/build/spec-texts";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { repeatQuestion } from "./repeat-question";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { TextList, typeWords } from "./SpecCorrection";

// The questions that the specification needs but does not ask for (slice 11 Task 34). The person reads the text of the
// specification and accepts each one, or leaves it. The question, its answers, and the reason are words of
// the model. React shows all of them as text.

const LEAD_END = "The build does not have a question before you accept it. An accepted question is optional, because the specification does not say that it is required. Assist makes it required when a decline, a referral, or a price needs it, if SchemeServe can do that. You can change that below the rules. You can also change it in SchemeServe after the import. These points do not block the import.";

export const SUGGEST_TEXT = {
  title: "Questions that the specification needs but does not ask for",
  lead: `A rule of the specification needs each of these answers, and no question asks for it. ${LEAD_END}`,
  leadOpen: `A rule of the specification needs each of these answers. Some sections are not built, so a suggestion can repeat what they ask. ${LEAD_END}`,
  held: "Assist looks for missing questions when each section is built and the build is complete. It did not look at this build yet. You can look now, but a suggestion can then repeat what a section that is not built asks.",
  working: "Assist looks for questions that the specification needs but does not ask for.",
  ready: "The build is ready, and you can use it now.",
  forRules: "Assist looks for the questions that the rules with a missing fact need.",
  written: "You wrote this question in the review of the rules.",
  canAccept: (count: number) => `accept ${plural(count, "suggested question", "suggested questions")}`,
  progress: (done: number, of: number, atWork = "") => `${done} of ${of} parts of the specification are complete${atWork}.`,
  notRead: (count: number) => `Assist did not read ${plural(count, "section", "sections")} for missing questions.`,
  none: "Assist found no question that is missing. It can miss one, so read the rules of the specification too.",
  notAvailable: "The suggestions are not available. The build did not change.",
  missing: "Sections that Assist did not read for missing questions",
  pieceOf: (title: string) => `a part of "${title}"`,
  failures: `Assist did not make this call, because ${MAX_FAILED_CALLS} calls in a row failed.`,
  notStarted: "The call did not end before the stop.",
  stopped: "You stopped the search for missing questions. The build did not change.",
  unreadable: "The model gave a reply that Assist cannot read.",
  tooLarge: "The text and the questions of the build are too large for one call of the model. A new try cannot help, so read these rules of the specification.",
  old: "The results below are from before the last change of the build.",
  now: "Look for missing questions now",
  again: "Try again to find missing questions",
  check: "Another section can change a rule. Check the specification when you are not sure.",
  from: (section: string) => `From the specification, section "${section}":`,
  count: (count: number) => `${count} rules of the specification need this answer.`,
  unused: (quote: string) => `Assist found no rule for these words of the model: "${quote}"`,
  whole: "the whole section",
  accept: "Accept",
  undo: "Undo",
  accepted: "Accepted",
  open: "Not in the build",
  like: (text: string) => `The build asks "${text}". Compare the two, because they can be the same question.`,
  near: (text: string) => `Another suggestion asks "${text}". Compare the two before you accept one, because they can ask for the same fact.`,
  likeAccepted: (text: string) => `The build also asks "${text}". Compare the two. If they are the same question, undo this one, or the build asks it two times.`,
  same: (text: string) => `It is "${text}".`,
  notInText: (quote: string) => `These words of the model are not in the specification: "${quote}"`,
  notes: "Questions of the build whose words and answer do not fit",
  dropped: (count: number) => `Suggestions that Assist did not use: ${count}`,
  droppedNotes: (count: number) => `Assist did not use ${plural(count, "note", "notes")} about a question that the build does not have.`,
  why: {
    quote: "The specification does not have the words that the model quoted.",
    "short-quote": "One word does not show which rule needs the question.",
    "no-quote": "The model did not name a rule that needs the question.",
    type: "Assist does not add a question with this type of answer.",
    options: "A list needs two or more answers.",
    "long-option": `An answer of the list has more than ${MAX_OPTION_CHARS} characters.`,
    table: "The build does not have the table of the question.",
    asked: "The build asks this question already.",
    refused: "SchemeServe does not accept the question.",
  } satisfies Record<WhyNot, string>,
} as const;

function problemText(problem: SuggestFailure): string {
  if (problem.kind === "call-failed") return problem.message ?? "";
  return { "too-large": SUGGEST_TEXT.tooLarge, failures: SUGGEST_TEXT.failures, unreadable: SUGGEST_TEXT.unreadable, stopped: SUGGEST_TEXT.notStarted }[problem.kind];
}

// The parts of the last run that ended with no reply.
export const failedParts = ({ missing }: SuggestState) => missing.flatMap(({ part, failure }) => (failure === null ? [] : [{ part, failure }]));

// The sections of these parts, one time each. A long section can be in two or more parts.
export const sectionCount = (parts: ReturnType<typeof failedParts>): number => new Set(parts.flatMap(({ part }) => part.pieces.map(({ key }) => key.replace(/\..*$/, "")))).size;

const partText = ({ part, failure }: ReturnType<typeof failedParts>[number]) =>
  `${part.pieces.map(({ key, title }) => (key.includes(".") ? SUGGEST_TEXT.pieceOf(title) : `"${title}"`)).join(", ")}: ${problemText(failure)}`;

function whyText({ why, same, quote }: Omit<DroppedSuggestion, "text">): string {
  return [SUGGEST_TEXT.why[why], ...(same === undefined ? [] : [SUGGEST_TEXT.same(same)]), ...(quote === undefined ? [] : [SUGGEST_TEXT.notInText(quote)])].join(" ");
}

type Props = {
  // Undefined before the first run.
  suggest: SuggestState | undefined;
  // Each question that went, with the one in its place (spec-asked-twice.ts).
  names: ReadonlyMap<string, string>;
  // The set of the build, without the accepted suggestions.
  built: QuestionSet;
  // True when a section failed or did not run, also when the person gave a reason not to build it.
  isPart: boolean;
  suggested: Pick<WithAccepted, "added" | "notAdded">;
  // The set of the result, for the names of the pages and the tables.
  set: QuestionSet;
  sections: readonly SpecSection[];
  // True while a call runs. The list can change with each reply, so Accept waits for the last one.
  off: boolean;
  // True when a call can give a new list now.
  canLook: boolean;
  onAccept: (id: string) => void;
  onUndo: (id: string) => void;
  onLook: () => void;
};

export function SpecSuggestions({ suggest = NO_CALL, names, built, isPart, suggested, set, sections, off, canLook, onAccept, onUndo, onLook }: Props) {
  const id = useId();
  const leaving = useLeave();
  const { suggestions, accepted, missing, dropped, droppedNotes, seen } = suggest;
  const notes = notesOfKept(suggest.notes, names);
  const isNew = useMemo(() => isCurrent(suggest, built), [suggest, built]);
  const failed = useMemo(() => (isLastRun(suggest, built) ? failedParts(suggest) : []), [suggest, built]);
  const like = useMemo(() => likeFinder(set), [set]);
  // The question of the build that each suggestion can repeat.
  const likes = useMemo(() => new Map(suggestions.map((one) => [one.id, [like(one, suggested.added.find((item) => item.id === one.id)?.name) ?? []].flat()])), [suggestions, like, suggested]);
  // Two suggestions can have the same words and other answers.
  const isAdded = (text: string, own: string) => suggested.added.some((item) => item.text === text && item.id !== own);
  const hasResults = suggestions.length + dropped.length + notes.length + droppedNotes > 0;
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} data-suggestions="" className="export-card__title">
        {SUGGEST_TEXT.title}
      </h2>
      {failed.some(({ failure }) => failure.kind === "stopped") ? (
        <p className="compare__note">{SUGGEST_TEXT.stopped}</p>
      ) : (
        failed.length > 0 && !isNew && !off && <p className="compare__note">{SUGGEST_TEXT.notAvailable}</p>
      )}
      <TextList title={SUGGEST_TEXT.missing} texts={failed.map(partText)} />
      {failed.length === 0 && !isNew && canLook && <p className="compare__note">{SUGGEST_TEXT.held}</p>}
      {seen !== null && !isNew && hasResults && <p className="compare__note">{SUGGEST_TEXT.old}</p>}
      {canLook && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={onLook}>
            {failed.length === 0 ? SUGGEST_TEXT.now : SUGGEST_TEXT.again}
          </button>
        </div>
      )}
      {missing.length === 0 && isNew && suggestions.length === 0 && <p className="compare__note">{SUGGEST_TEXT.none}</p>}
      {suggestions.length > 0 && (
        <>
          <p className="compare__note">{isPart ? SUGGEST_TEXT.leadOpen : SUGGEST_TEXT.lead}</p>
          <p className="compare__note">{SUGGEST_TEXT.check}</p>
          <ul className="mapping-list" aria-labelledby={id}>
            {suggestions.map((one) => {
              const isAccepted = accepted.includes(one.id);
              return (
                <SuggestionRow
                  key={one.id}
                  suggestion={one}
                  titleOf={(sectionId) => sections.find((section) => section.id === sectionId)?.title ?? ""}
                  place={placeText(one, set, suggested.added.find((item) => item.id === one.id)?.page ?? one.page)}
                  isAccepted={isAccepted}
                  notAdded={suggested.notAdded.find((item) => item.id === one.id)}
                  asked={[...new Set([...(likes.get(one.id) ?? []), ...one.near.filter((text) => isAdded(text, one.id))])]}
                  near={one.near.filter((text) => !isAdded(text, one.id))}
                  off={off}
                  onChange={() => (isAccepted ? onUndo(one.id) : leaving.ask(repeatQuestion(likes.get(one.id)?.[0], one.text), () => onAccept(one.id)))}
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
      <LeaveBox leaving={leaving} />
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

const MarkedText = ({ text, mark }: Marked) => (
  <>
    {text.slice(0, mark.start)}
    <mark>{text.slice(mark.start, mark.end)}</mark>
    {text.slice(mark.end)}
  </>
);

type RowProps = { suggestion: Suggestion; titleOf: (sectionId: string) => string; place: string; isAccepted: boolean; notAdded: WithAccepted["notAdded"][number] | undefined; asked: readonly string[]; near: readonly string[]; off: boolean; onChange: () => void };

// Accept and Undo are one button with two labels, so the focus stays on it.
function SuggestionRow({ suggestion, titleOf, place, isAccepted, notAdded, asked, near, off, onChange }: RowProps) {
  const { text, type, options, reason, unused = [], isWritten } = suggestion;
  const places = placesOf(suggestion);
  const action = isAccepted ? SUGGEST_TEXT.undo : SUGGEST_TEXT.accept;
  const isIn = isAccepted && notAdded === undefined;
  return (
    <li className={`mapping-row mapping-row--${isIn ? "matched" : "choice"}`} aria-label={text}>
      <div className="mapping-row__head mapping-row__head--beside">
        <span className="mapping-row__name">{text}</span>
        <span className={`mapping-pill mapping-pill--${isIn ? "matched" : "choice"}`}>{isIn ? SUGGEST_TEXT.accepted : SUGGEST_TEXT.open}</span>
      </div>
      {places.length > 1 && <p className="compare__note">{SUGGEST_TEXT.count(places.length)}</p>}
      {places.map(({ quote, mark, whole, sectionId, at }, index) => (
        <Fragment key={at}>
          <p className="compare__note">{SUGGEST_TEXT.from(titleOf(sectionId))}</p>
          <blockquote className="evidence-item__quote">
            <MarkedText text={quote} mark={mark} />
          </blockquote>
          <Disclosure label={SUGGEST_TEXT.whole} of={places.length === 1 ? text : `${text}, rule ${index + 1}, section "${titleOf(sectionId)}"`} verb="Read">
            {() => (
              <p className="spec-text">
                <MarkedText {...whole} />
              </p>
            )}
          </Disclosure>
        </Fragment>
      ))}
      {unused.map((words) => (
        <p key={words} className="compare__note">
          {SUGGEST_TEXT.unused(words)}
        </p>
      ))}
      {isWritten ? <p className="compare__note">{SUGGEST_TEXT.written}</p> : <AssistSays text={reason} />}
      <p className="compare__note">{`Answer: ${typeWords(type)}${options.length === 0 ? "" : ` with ${options.join(", ")}`}. Place: ${place}. The question is optional.`}</p>
      {notAdded === undefined &&
        asked.map((other) => (
          <p key={other} className="compare__note">
            {isAccepted ? SUGGEST_TEXT.likeAccepted(other) : SUGGEST_TEXT.like(other)}
          </p>
        ))}
      {!isAccepted &&
        near.map((other) => (
          <p key={other} className="compare__note">
            {SUGGEST_TEXT.near(other)}
          </p>
        ))}
      {isAccepted && notAdded !== undefined && <p className="compare__note">{`You accepted this question, but it is not in the build. ${whyText(notAdded)}`}</p>}
      <div className="export-row">
        <button type="button" className="small-button" disabled={off} aria-label={`${action}: ${text}`} onClick={onChange}>
          {action}
        </button>
      </div>
    </li>
  );
}
