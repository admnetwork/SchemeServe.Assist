import { useId, useState, type ReactNode } from "react";
import type { ReviewSource } from "../../domain/build/rules/review";
import type { QuestionTexts } from "../../domain/rules/words";
import { wordsText } from "../../domain/rules/words";
import { markedText } from "../ingest/SubmissionSource";
import { AssistSays } from "../SchemeEditParts";
import { nameOf, type Row } from "./rules-review-list";
import { RULES_TEXT } from "./rules-review-text";
import { PICTURE_TEXT } from "./SpecPictures";
import { SpecWords } from "./SpecWords";
import type { RulesReview } from "./useRulesReview";

// One item of the review of the rules (slice 18 Task 8b): its rule in words, its texts in the specification, what to look at, and the
// actions that it permits.

export type Insurer = { id: number; name: string };
export type SuggestedText = { id: string; text: string };

// What each item needs from the review.
// - run does an action, says it in the status, and keeps the focus at the item.
// - suggestions has all the suggested questions. notAdded has the accepted ones that do not fit the build.
// - canAsk: a question can go in the build now. canRead: a call can start now.
export type ItemContext = {
  review: RulesReview;
  run: (row: Row, words: string, action: () => void) => void;
  names: QuestionTexts;
  insurers: readonly Insurer[];
  suggestions: readonly SuggestedText[];
  accepted: readonly string[];
  notAdded: readonly string[];
  canAsk: boolean;
  canRead: boolean;
  onAsked: (unitIds: readonly string[]) => void;
};

const LEVELS = Array.from({ length: 10 }, (_, index) => index + 1);

export function RulesReviewItem({ row, isBroken, context }: { row: Row; isBroken: boolean; context: ItemContext }) {
  const { state, open, kind, reason, rule, words, sources, hidden, formulas, choice, endorsement, refused, wrong } = row;
  const name = nameOf(row);
  const shown = isBroken && state !== "left-out" ? "broken" : state;
  const tone = { built: "matched", decision: "choice", "left-out": "", "not-built": "unresolved", broken: "unresolved" }[shown];
  const reasonText = rule?.result.reason;
  const untested = [...new Set(sources.flatMap((source) => (source.untested === null ? [] : [source.untested])))];
  const level = rule?.result.kind === "refer" ? rule.result.authorityLevel : null;
  const why = open.filter((one) => one !== reason);
  return (
    <div role="group" aria-label={name} data-rule={row.id} className={`mapping-row${tone === "" ? "" : ` mapping-row--${tone}`}`}>
      <div className="mapping-row__head mapping-row__head--beside">
        <span className="mapping-row__name" data-rule-name="" tabIndex={-1}>
          {name}
        </span>
        <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{RULES_TEXT.states[shown]}</span>
      </div>
      {why.map((one) => (
        <Note key={one}>{one === "levels" ? `${RULES_TEXT.levels(rule?.levels ?? [])} ${RULES_TEXT.why.levels}` : one === "untested" && !row.can.accept ? RULES_TEXT.untestedOnly : RULES_TEXT.why[one]}</Note>
      ))}
      {isBroken && <Note>{RULES_TEXT.broken}</Note>}
      {reason !== null && <Note>{RULES_TEXT.notBuilt[reason]}</Note>}
      {refused !== undefined && <Lines texts={refused.reasons} />}
      {wrong !== undefined && <Fault wrong={wrong} names={context.names} />}
      {words.length > 1 && (
        <>
          <Note>{RULES_TEXT.eachRule}</Note>
          <Lines texts={words.map((one) => (one === null ? RULES_TEXT.noWords : wordsText(one)))} />
        </>
      )}
      {words.length === 1 && words[0] === null && <Note>{RULES_TEXT.noWords}</Note>}
      {reasonText && <AssistSays text={kind === "warning" ? RULES_TEXT.warningText(reasonText) : RULES_TEXT.reason(reasonText)} />}
      {untested.map((text) => (
        <div key={text}>
          <Note>{RULES_TEXT.notTested}</Note>
          <AssistSays text={text} />
        </div>
      ))}
      {endorsement !== undefined && (
        <>
          <Note>{RULES_TEXT.wording}</Note>
          <blockquote className="evidence-item__quote">{endorsement.text}</blockquote>
          {endorsement.needsWording && <Note>{RULES_TEXT.needsWording}</Note>}
          <Lines texts={endorsement.warnings} />
        </>
      )}
      {level !== null && !row.can.level && <Note>{RULES_TEXT.level(level)}</Note>}
      {hidden.length > 0 && <Note>{RULES_TEXT.hidden(hidden.map(({ text }) => text))}</Note>}
      {formulas.length > 0 && <Note>{RULES_TEXT.formulas(formulas)}</Note>}
      {sources.map((source) => (
        <Source key={source.id} source={source} of={name} />
      ))}
      {sources.some(({ openLines }) => openLines.length > 0) && <Note>{RULES_TEXT.someLines}</Note>}
      {state === "left-out" && !choice.isLeftOut && <Note>{kind === "unit" ? RULES_TEXT.wasRead : RULES_TEXT.lostPair}</Note>}
      {state !== "left-out" && choice.isAccepted && <Note>{RULES_TEXT.accepted}</Note>}
      <Actions row={row} name={name} context={context} />
      {row.can.question && <AddQuestion row={row} name={name} context={context} />}
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="compare__note">{children}</p>;

const Lines = ({ texts }: { texts: readonly string[] }) =>
  texts.length === 0 ? null : (
    <ul className="build-limits">
      {texts.map((text, index) => (
        <li key={index}>{text}</li>
      ))}
    </ul>
  );

function Fault({ wrong: { faults, given }, names }: { wrong: NonNullable<Row["wrong"]>; names: QuestionTexts }) {
  const questions = [...new Set(given.anyOf.flat().map(({ question }) => names.get(question)))].filter((text) => text !== undefined);
  return (
    <>
      <Lines texts={[...new Set(faults.map(({ kind }) => RULES_TEXT.faults[kind]))]} />
      {questions.length > 0 && <Note>{RULES_TEXT.questions(questions)}</Note>}
      {given.reason && <AssistSays text={RULES_TEXT.modelSaid(given.reason)} />}
    </>
  );
}

// A table of a PDF can be one long text. The item then shows the text beside the words, and SpecWords has all of it.
const AROUND = 200;

function Source({ source: { unit, quote, reference, pages }, of }: { source: ReviewSource; of: string }) {
  const { text, sectionId, sectionTitle } = unit;
  const from = Math.max(0, (quote?.start ?? 0) - AROUND);
  const to = Math.min(text.length, (quote?.end ?? 0) + AROUND);
  const marks = quote === null ? [] : [{ start: quote.start - from, end: quote.end - from }];
  return (
    <>
      <Note>{RULES_TEXT.from(sectionTitle, reference)}</Note>
      <blockquote className="evidence-item__quote">
        {from > 0 && "… "}
        {markedText(text.slice(from, to), marks)}
        {to < text.length && " …"}
      </blockquote>
      {pages.length > 0 && <Note>{PICTURE_TEXT.section(pages)}</Note>}
      <SpecWords target={{ sectionId, quotes: [quote === null ? text : text.slice(quote.start, quote.end)] }} of={of} />
    </>
  );
}

// The words of the accept, or null when an accept changes nothing that the person sees.
function acceptText({ can, kind, state, open, choice, reason }: Row): string | null {
  if (!can.accept) return null;
  if (kind === "unit" && reason === null) return RULES_TEXT.acceptRead;
  if (kind !== "rule" && kind !== "endorsement") return RULES_TEXT.acceptNotBuilt;
  if (state === "left-out") return RULES_TEXT.acceptAfterAll;
  if (open.includes("untested")) return RULES_TEXT.acceptWithout;
  // An accept does not choose for a pair, a level, or a record.
  return open.includes("changed") || (open.length === 0 && !choice.isAccepted) ? RULES_TEXT.accept : null;
}

function Actions({ row, name, context: { review, run, insurers, canRead } }: { row: Row; name: string; context: ItemContext }) {
  const { id, can, choice, rule, kind, reason } = row;
  const accept = acceptText(row);
  const group = kind === "fault" || (kind === "unit" && reason === null) ? review.units.find(({ unit }) => unit.id === row.unitIds[0])?.groupId : undefined;
  const { done } = RULES_TEXT;
  const button = (label: string, words: string, action: () => void) => (
    <button type="button" className="small-button" aria-label={`${label}: ${name}`} onClick={() => run(row, words, action)}>
      {label}
    </button>
  );
  return (
    <>
      <div className="export-row">
        {can.level && (
          <label>
            {`${RULES_TEXT.levelLabel} `}
            <select aria-label={`${RULES_TEXT.levelLabel}: ${name}`} value={choice.level ?? ""} onChange={({ target }) => run(row, done.level(Number(target.value), name), () => review.setLevel([id], Number(target.value)))}>
              <LevelOptions />
            </select>
          </label>
        )}
        {can.insurer && insurers.length > 0 && (
          <label>
            {`${RULES_TEXT.insurerLabel} `}
            <select
              aria-label={`${RULES_TEXT.insurerLabel}: ${name}`}
              value={rule?.insurerId ?? 0}
              onChange={({ target }) => run(row, done.insurer(insurers.find((one) => one.id === Number(target.value))?.name ?? RULES_TEXT.anyInsurer, name), () => review.setInsurer(id, Number(target.value)))}
            >
              <option value={0}>{RULES_TEXT.anyInsurer}</option>
              {insurers.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {accept !== null && button(accept, done.accept(name), () => review.accept([id]))}
        {can.leaveOut && button(RULES_TEXT.leaveOut, done.leaveOut(name), () => review.leaveOut([id]))}
        {can.setBack && button(RULES_TEXT.setBack, done.setBack(name), () => review.setBack(id))}
        {can.divide && button(RULES_TEXT.divide, done.divide(name), () => review.divide(id))}
        {can.join && button(RULES_TEXT.join, done.join(name), () => review.join(id))}
      </div>
      {group !== undefined && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={!canRead} aria-label={`${RULES_TEXT.readAgain}: ${name}`} onClick={() => run(row, "", () => review.match.runAgain(group))}>
            {RULES_TEXT.readAgain}
          </button>
          <span className="mapping-row__source">{RULES_TEXT.readAgainNote}</span>
        </div>
      )}
    </>
  );
}

// The empty option shows only before a choice.
export const LevelOptions = () => (
  <>
    <option value="" disabled>
      {RULES_TEXT.noLevel}
    </option>
    {LEVELS.map((level) => (
      <option key={level} value={level}>
        {level}
      </option>
    ))}
  </>
);

// The suggested questions of the build whose words are in the texts of the item, or all of them when there is none.
function AddQuestion({ row, name, context: { review, run, suggestions, accepted, notAdded, canAsk, onAsked } }: { row: Row; name: string; context: ItemContext }) {
  const id = useId();
  const own = suggestions.filter((one) => row.suggestionIds.includes(one.id));
  const list = own.length > 0 ? own : suggestions;
  const [chosen, setChosen] = useState<string>();
  const question = list.find((one) => one.id === chosen) ?? list[0];
  if (question === undefined) return <Note>{RULES_TEXT.noQuestions}</Note>;
  const isLost = notAdded.includes(question.id);
  const ask = () =>
    run(row, RULES_TEXT.done.question(question.text), () => {
      onAsked(row.unitIds);
      review.addQuestion(row.id, question.id);
    });
  return (
    <>
      {own.length === 0 && <Note>{RULES_TEXT.otherQuestions}</Note>}
      <div className="export-row">
        <label htmlFor={id}>{RULES_TEXT.questionLabel}</label>
        <select id={id} className="mapping-row__picker" aria-label={`${RULES_TEXT.questionLabel}: ${name}`} value={question.id} onChange={({ target }) => setChosen(target.value)}>
          {list.map((one) => (
            <option key={one.id} value={one.id}>
              {one.text}
            </option>
          ))}
        </select>
        <button type="button" className="small-button" disabled={isLost || !(canAsk || accepted.includes(question.id))} aria-label={`${RULES_TEXT.addQuestion}: ${name}`} onClick={ask}>
          {RULES_TEXT.addQuestion}
        </button>
      </div>
      {isLost && <Note>{RULES_TEXT.notAdded}</Note>}
    </>
  );
}
