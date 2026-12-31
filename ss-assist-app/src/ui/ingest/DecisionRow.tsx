import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { answerFormProblem, canBecomeForm, type ManualRow, type RowPart } from "../../domain/ingest/manual-rows";
import { formatTime } from "../parts/SourceRow";
import { plainText } from "../plain-text";
import { NOT_TICKED_TEXT, tickText } from "../../domain/ingest/review";
import { NOT_TICKED, TICKED } from "../../domain/ingest/tick-box";
import {
  becauseCondition,
  becauseQuestion,
  becauseState,
  causeNames,
  clefMark,
  DECISION_TEXT,
  factLine,
  issueFactLines,
  joiner,
  KIND_LABEL,
  manualRowView,
  partProposal,
  proposalOf,
  readingLookupText,
  rowLabel,
  showsProposal,
  statusText,
  type BecauseCondition,
  type DecisionView,
  type IssueFactRef,
  type LookupState,
  type PickActions,
  type PickRow,
  type Proposal,
} from "../../jobs/submission/decision-words";
import { QuotePlaces } from "./QuotePlaces";
import { VisionMarks } from "./VisionMarks";
import { WorkingLine } from "../parts/WorkingLine";
import { ClefIcon, JobIcon, QuestionIcon, TickIcon, WarningIcon } from "../icons";

// The icon of each status, artboard S04. The words say the same, so the icon has no name.
const STATUS_ICON: Readonly<Record<DecisionView["status"], ReactNode>> = {
  "needs-you": <QuestionIcon size={12} className="" />,
  "clef-chose": <ClefIcon />,
  "derived-chose": <QuestionIcon size={12} className="" />,
  "convention-chose": <QuestionIcon size={12} className="" />,
  answered: <JobIcon name="person" size={12} />,
  accepted: <TickIcon />,
  changed: <JobIcon name="person" size={12} />,
  refused: <WarningIcon />,
};

// One decision row, artboard S04, for the manual form and for the facts review. Both give a DecisionView, so the two
// use one row and one set of part controls. In the manual form (S04 D7, with the S05 states): A "Required" row is a required question
// with no answer. An "Invalid" row is a question that the check names. Each row has the question's own control: an
// option list, Yes or No, a date, a number, or text. Each answer goes to onAnswer by its answer name. An empty answer
// removes the person's answer. Core's message for the row shows as plain text only.
// Question text from the set can hold HTML. The row shows it as plain text only.

export type RefusedNav = { next: number | null; onNext: () => void; onCheck: () => void };

export type DecisionRowProps = {
  // The element id, so that the validation status can link to the row.
  id?: string;
  number: number;
  // Opens a question that puts this one in play, to change its answer. Undefined for a question that no person answers.
  onChangeAnswer?: (name: string) => (() => void) | undefined;
  // A manual row, or a view. A manual row becomes a view with manualRowView.
  row?: ManualRow;
  view?: DecisionView;
  // The time of the check that gave the message, when that check is not for the current answers.
  messageAt?: string | null;
  // The current answer of each part, by answer name.
  values: Readonly<Record<string, string>>;
  // The options of the row's data lookup, for a FileLookup question.
  lookup?: LookupState;
  onAnswer: (name: string, value: string) => void;
  // The facts review: focus or a click selects the row, and a key press moves or accepts.
  onSelect?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  selected?: boolean;
  // The facts review: accept Clef's preselected option, as Enter on the row does. A drop-down needs it.
  onAcceptClef?: () => void;
  // The facts review: show the fact that gives an answer of the reason line (Task 9s).
  onShowFact?: (factId: string) => void;
  // The facts review: the actions of the answers of an "answers" decision (Task 9aa).
  onPicks?: PickActions;
  // A row whose answer the check refused: the way to the next one, and back to the check (P25 of slice 19).
  refused?: RefusedNav;
  // "Add a value to this list", for a question whose options come from a data lookup. It shows for a row with one control.
  addValue?: (label: string) => ReactNode;
};

// One link for each question that puts this one in play, so that the person can correct a wrong answer there.
function ChangeCauses({ because = [], onChange }: { because?: readonly (readonly BecauseCondition[])[]; onChange: (name: string) => (() => void) | undefined }) {
  const links = causeNames(because).flatMap((name) => {
    const open = onChange(name);
    return open === undefined ? [] : [{ name, open }];
  });
  if (links.length === 0) return null;
  return (
    <div className="review-decisions__bar">
      {links.map(({ name, open }) => (
        <button
          key={name}
          type="button"
          className="check-status__link"
          onClick={(event) => {
            // The row's own click selects the facts of the decision.
            event.stopPropagation();
            open();
          }}
        >
          {DECISION_TEXT.changeCause(name)}
        </button>
      ))}
    </div>
  );
}

// The line of one fact with an issue (Task 9ai). The label is a link to the fact row when the review gives onShowFact.
function IssueFactLine({ fact, onShowFact }: { fact: IssueFactRef; onShowFact?: (factId: string) => void }) {
  if (onShowFact === undefined) return <p className="decision-row__note">{issueFactLines([fact])[0]}</p>;
  return (
    <p className="decision-row__note">
      {`${DECISION_TEXT.issueFact} `}
      <button
        type="button"
        className="check-status__link"
        aria-label={DECISION_TEXT.showFact(fact.label)}
        onClick={(event) => {
          // The row's own click selects the facts of the decision. This link shows the fact with the issue.
          event.stopPropagation();
          onShowFact(fact.factId);
        }}
      >
        {fact.label}
      </button>
      {factLine(fact.line, fact.file)}.
    </p>
  );
}

// One branch of the reason. A fact shows as a link to its row when the review gives onShowFact. The text is the text of
// becauseLines.
function BecauseLine({ branch, first, onShowFact }: { branch: readonly BecauseCondition[]; first: boolean; onShowFact?: (factId: string) => void }) {
  return (
    <p className="decision-row__note decision-row__because">
      {first ? DECISION_TEXT.shownBecause : DECISION_TEXT.alsoShownBecause}{" "}
      {branch.map((condition, index) => {
        const { source } = condition;
        const lead = `${joiner(branch, index)}${becauseQuestion(condition)} ${becauseState(condition)}`;
        if (source?.kind !== "fact" || onShowFact === undefined) return <span key={index}>{`${joiner(branch, index)}${becauseCondition(condition)}`}</span>;
        return (
          <span key={index}>
            {`${lead}, from the fact `}
            <button
              type="button"
              className="check-status__link"
              aria-label={DECISION_TEXT.showFact(source.label)}
              onClick={(event) => {
                // The row's own click selects the facts of the decision. This link shows the fact of the answer.
                event.stopPropagation();
                onShowFact(source.factId);
              }}
            >
              {source.label}
            </button>
            {factLine(source.line, source.file)}
          </span>
        );
      })}
      .
    </p>
  );
}

// More options than this show as a drop-down, not as buttons.
const MAX_BUTTONS = 6;

type OptionProps = {
  label: string;
  name: string;
  value: string;
  options: readonly string[];
  onAnswer: (name: string, value: string) => void;
  clef?: Proposal | null;
  labels?: ReadonlyMap<string, string>;
  onAcceptClef?: () => void;
};

// An option list. The person's choice has a solid outline and a tick. A preselected proposal, Clef's option above the
// threshold or the value that code derived (T9f), has a dashed outline while the person has not answered. The proposal
// shows its mark beside it: the word Clef and its score, or the word Derived. clef holds the proposal of either kind.
function OptionControl({ label, name, value, options, onAnswer, clef = null, labels, onAcceptClef }: OptionProps) {
  const shown = (option: string) => labels?.get(option) ?? option;
  if (options.length > MAX_BUTTONS) {
    // Clef's option above the threshold is the shown value of the drop-down while the person has not answered, with a
    // dashed outline, as the dashed button of a short list. To show it is not to accept it: the answer stays empty.
    // A drop-down gives no change event when the person picks the value that it already shows. So an Accept button
    // beside it accepts Clef's option, as Enter on the row does. A pick of any other option is the person's answer.
    const dashed = clef !== null && clef.preselected && value === "" && options.includes(clef.option);
    return (
      <span className="decision-option__item">
        <select
          className={dashed ? "decision-row__select decision-row__select--clef" : "decision-row__select"}
          aria-label={label}
          value={dashed ? clef.option : value}
          onChange={(event) => onAnswer(name, event.target.value)}
        >
          <option value="">{DECISION_TEXT.choose}</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {clef !== null && option === clef.option ? `${shown(option)}, ${clef.mark}` : shown(option)}
            </option>
          ))}
        </select>
        {clef !== null && !dashed && <span>{shown(clef.option)}</span>}
        {/* The shown option of a dashed drop-down carries the mark. S04 shows the mark once. */}
        {clef !== null && !dashed && <span className="clef-mark">{clef.mark}</span>}
        {dashed && onAcceptClef !== undefined && (
          <button type="button" className="small-button" aria-label={clef.accept(shown(clef.option))} onClick={onAcceptClef}>
            {DECISION_TEXT.accept}
          </button>
        )}
      </span>
    );
  }
  return (
    <div role="group" aria-label={label} className="decision-row__options">
      {options.map((option) => {
        const isClef = clef !== null && option === clef.option;
        let className = "decision-option";
        if (option === value) className += " decision-option--chosen";
        else if (isClef && clef.preselected && value === "") className += " decision-option--clef";
        return (
          <span key={option} className="decision-option__item">
            <button type="button" className={className} aria-pressed={option === value} onClick={() => onAnswer(name, option)}>
              {shown(option)}
            </button>
            {isClef && <span className="clef-mark">{clef.mark}</span>}
          </span>
        );
      })}
    </div>
  );
}

// A text control. proposal is a value that code worked out (Task 9x) or the model's value (Task 9l). While the person has
// not answered, the box shows it dashed with its mark and Accept. The answer stays empty. An edit is the person's value.
function TextControl({ label, name, value, kind, onAnswer, proposal = null, onAccept }: { label: string; name: string; value: string; kind: "date" | "number" | "text" | "multiline"; onAnswer: (name: string, value: string) => void; proposal?: Proposal | null; onAccept?: () => void }) {
  const noteId = useId();
  // True from an edit until the focus leaves the box.
  const [typing, setTyping] = useState(false);
  const change = (next: string) => {
    setTyping(true);
    onAnswer(name, next);
  };
  const dashed = proposal !== null && value === "";
  const found = kind === "number" || kind === "date" ? answerFormProblem({ kind }, value) : null;
  // "-" can become a number, so the row says nothing until the person leaves the box.
  const problem = found !== null && typing && canBecomeForm({ kind: found }, value) ? null : found;
  const error = problem === null ? {} : { "aria-invalid": true, "aria-describedby": noteId };
  const leave = () => setTyping(false);
  const box = dashed ? "decision-row__input decision-row__input--clef" : "decision-row__input";
  const input = kind === "multiline" ? (
    <textarea className={box} aria-label={label} rows={3} value={dashed ? proposal.option : value} onChange={(event) => change(event.target.value)} />
  ) : (
    <input
      className={box}
      aria-label={label}
      type={kind === "date" ? "date" : "text"}
      // With no max, the browser takes a year of five or six digits.
      max={kind === "date" ? "9999-12-31" : undefined}
      inputMode={kind === "number" ? "decimal" : undefined}
      value={dashed ? proposal.option : value}
      onChange={(event) => change(event.target.value)}
      onBlur={leave}
      {...error}
    />
  );
  // The box keeps its place in each state, so it keeps the focus while the person types.
  return (
    <span className="decision-option__item decision-row__box">
      {input}
      {dashed && <span className="clef-mark">{proposal.mark}</span>}
      {dashed && onAccept !== undefined && (
        <button type="button" className="small-button" aria-label={proposal.accept(proposal.option)} onClick={onAccept}>
          {DECISION_TEXT.accept}
        </button>
      )}
      {problem !== null && (
        <span id={noteId} className="decision-row__bad-form" role="status">
          <WarningIcon /> {DECISION_TEXT.badForm[problem]}
        </span>
      )}
    </span>
  );
}

// A CheckBox: ticked sends "checked", as Core stores a ticked box. Not ticked sends an empty answer.
function TickControl({ label, name, value, onAnswer }: { label: string; name: string; value: string; onAnswer: (name: string, value: string) => void }) {
  return (
    <label className="decision-row__tick">
      {/* The title shows the question text. The box has it as its accessible name only. */}
      <input type="checkbox" aria-label={label} checked={value === TICKED} onChange={(event) => onAnswer(name, event.target.checked ? TICKED : NOT_TICKED)} />
      <span aria-hidden="true">{DECISION_TEXT.tick}</span>
    </label>
  );
}

// A tick box of the facts review: one button for each state. An open decision has no state yet, so an empty box cannot
// show that the person chose no tick. value is null while the person has not answered.
function TickChoice({ label, name, value, onAnswer, proposal }: { label: string; name: string; value: string | null; onAnswer: (name: string, value: string) => void; proposal: Proposal | null }) {
  const shown = (state: string) => (state === TICKED ? DECISION_TEXT.ticked : NOT_TICKED_TEXT);
  return (
    <div role="group" aria-label={label} className="decision-row__options">
      {[TICKED, NOT_TICKED].map((state) => {
        const proposed = proposal !== null && proposal.option === state;
        let className = "decision-option";
        if (state === value) className += " decision-option--chosen";
        else if (proposed && proposal.preselected && value === null) className += " decision-option--clef";
        return (
          <span key={state} className="decision-option__item">
            <button type="button" className={className} aria-pressed={state === value} onClick={() => onAnswer(name, state)}>
              {shown(state)}
            </button>
            {proposed && <span className="clef-mark">{proposal.mark}</span>}
          </span>
        );
      })}
    </div>
  );
}

// The control of one part. Each part has its own control: a name composite has options for its title only.
type PartProps = {
  part: RowPart;
  label: string;
  value: string;
  lookup?: LookupState;
  onAnswer: (name: string, value: string) => void;
  clef?: Proposal | null;
  labels?: ReadonlyMap<string, string>;
  choices?: string[];
  onAcceptClef?: () => void;
  // True when the row waits for the accept of a value that code worked out, which shows in a number box (Task 9x).
  derivedInBox?: boolean;
  // True when the value in the box is the model's value that code cannot prove (Task 9l). It shows in a box of any kind.
  anyBox?: boolean;
  // Present in the facts review: true when the person or a proposal answered the row. A tick box that is not required
  // then shows its two states. The platform refuses a required box with no tick, so that box shows the tick only.
  answered?: boolean;
  // True when SchemeServe refused the answer of the row.
  isRefused?: boolean;
};

export function PartControl({ part, label, value, lookup, onAnswer, clef = null, labels, choices, onAcceptClef, derivedInBox = false, anyBox = false, answered, isRefused = false }: PartProps) {
  const { control } = part;
  // The person can give another value than those of the facts, after SchemeServe refused one of them. The box then stays, also while
  // its text is equal to one of the values.
  const ownValue = choices !== undefined && (isRefused || (value !== "" && !choices.includes(value)));
  const [hasOwn, setHasOwn] = useState(ownValue);
  if (ownValue && !hasOwn) setHasOwn(true);
  if (choices !== undefined) {
    return (
      <>
        <OptionControl label={label} name={part.name} value={value} options={choices} onAnswer={onAnswer} />
        {(ownValue || hasOwn) && <PartControl part={part} label={DECISION_TEXT.otherValue(label)} value={value} lookup={lookup} onAnswer={onAnswer} labels={labels} answered={answered} />}
      </>
    );
  }
  if (control.kind === "tick" && answered !== undefined && !part.required) return <TickChoice label={label} name={part.name} value={answered ? value : null} onAnswer={onAnswer} proposal={clef} />;
  if (control.kind === "tick") return <TickControl label={label} name={part.name} value={value} onAnswer={onAnswer} />;
  if (control.kind === "options") {
    return <OptionControl label={label} name={part.name} value={value} options={control.options} onAnswer={onAnswer} clef={clef} labels={labels} onAcceptClef={onAcceptClef} />;
  }
  if (control.kind === "lookup") {
    // The text box of a lookup that Assist cannot read shows the model's value too (Task 9l).
    const fallback = derivedInBox && anyBox ? clef : null;
    if (control.lookupId === null) {
      return (
        <>
          <p className="decision-row__note">{DECISION_TEXT.noLookupId}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} proposal={fallback} onAccept={onAcceptClef} />
        </>
      );
    }
    if (lookup?.kind === "read") return <OptionControl label={label} name={part.name} value={value} options={lookup.options} onAnswer={onAnswer} clef={clef} onAcceptClef={onAcceptClef} />;
    if (lookup?.kind === "failed") {
      return (
        <>
          <p className="decision-row__note">{lookup.text}</p>
          <TextControl label={label} name={part.name} value={value} kind="text" onAnswer={onAnswer} proposal={fallback} onAccept={onAcceptClef} />
        </>
      );
    }
    return (
      <WorkingLine text={readingLookupText(control.lookupId)} size="small" />
    );
  }
  const kind = control.kind === "text" ? (control.multiline ? "multiline" : "text") : control.kind;
  // Only a worked-out value on a number question shows in the box (Task 9x). Clef and a convention keep their own path.
  // The model's value that code cannot prove shows in a box of any kind (Task 9l).
  const proposal = derivedInBox && (kind === "number" || anyBox) ? clef : null;
  return <TextControl label={label} name={part.name} value={value} kind={kind} onAnswer={onAnswer} proposal={proposal} onAccept={onAcceptClef} />;
}

// The answers of an "answers" decision (Task 9aa): one group for each answer, with the question text and name, the
// model's value, the conversion, and the actions. An answer whose value fits no option shows the question's control.
function PickList({ picks, values, actions, onAnswer }: { picks: readonly PickRow[]; values: Readonly<Record<string, string>>; actions?: PickActions; onAnswer: (name: string, value: string) => void }) {
  const open = picks.filter((pick) => pick.done === null && pick.state === "offer").length;
  return (
    <div className="decision-row__picks">
      {open > 0 && actions !== undefined && (
        <div className="review-decisions__bar">
          <button type="button" className="small-button" aria-label={DECISION_TEXT.acceptAllPicks(open)} onClick={actions.acceptAll}>
            {DECISION_TEXT.acceptAll}
          </button>
        </div>
      )}
      <ul className="manual-form__rows">
        {picks.map((pick) => {
          const text = plainText(pick.text);
          let state: string | null = null;
          if (pick.done === "accepted") state = DECISION_TEXT.pickAccepted(pick.given ?? pick.value);
          else if (pick.done === "declined") state = DECISION_TEXT.notThis;
          else if (pick.state === "not-in-play") state = DECISION_TEXT.pickNotInPlay;
          const label = text === "" ? pick.name : text;
          return (
            <li key={pick.key} role="group" aria-label={DECISION_TEXT.pickGroup(pick.name)} className="decision-row__pick">
              <div className="decision-row__head">
                {text !== "" && <span className="decision-row__label">{text}</span>}
                <code className="mono decision-row__form-name">{pick.name}</code>
                {state !== null && <span className="decision-row__status decision-row__status--done">{state}</span>}
              </div>
              <p className="decision-row__note">{DECISION_TEXT.modelValue(pick.value)}</p>
              {pick.conversion !== null && <p className="decision-row__note">{DECISION_TEXT.conversion(pick.conversion)}</p>}
              {pick.state === "not-in-play" && pick.done === null && <p className="decision-row__note">{DECISION_TEXT.pickNotInPlayNote}</p>}
              {pick.issue !== null && pick.done === null && pick.state !== "not-in-play" && <p className="decision-row__note">{pick.issue}</p>}
              {pick.state === "choose" && pick.done === null && (
                <div className="decision-row__controls">
                  {pick.parts.map((part) => (
                    <PartControl key={part.name} part={part} label={part.label === null ? label : `${label}, ${part.label}`} value={values[part.name] ?? ""} onAnswer={onAnswer} answered={false} />
                  ))}
                </div>
              )}
              {actions !== undefined && (
                <div className="review-decisions__bar">
                  {pick.done === null && pick.state === "offer" && (
                    <button type="button" className="small-button" aria-label={DECISION_TEXT.acceptPick(pick.name)} onClick={() => actions.accept(pick.key)}>
                      {DECISION_TEXT.accept}
                    </button>
                  )}
                  {pick.done === null && pick.state !== "not-in-play" && (
                    <button type="button" className="small-button" aria-label={DECISION_TEXT.declinePick(pick.name)} onClick={() => actions.decline(pick.key)}>
                      {DECISION_TEXT.notThis}
                    </button>
                  )}
                  {pick.done !== null && (
                    <button type="button" className="small-button" aria-label={DECISION_TEXT.undoPick(pick.name)} onClick={() => actions.undo(pick.key)}>
                      {DECISION_TEXT.undo}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DecisionRow({ id, number, row: manual, view, messageAt = null, values, lookup, onAnswer, onSelect, onKeyDown, selected = false, onAcceptClef, onShowFact, onPicks, addValue, onChangeAnswer, refused }: DecisionRowProps) {
  const textId = useId();
  const messageId = useId();
  const row = view ?? (manual ? manualRowView(manual) : null);
  if (row === null) return null;
  const label = rowLabel(row);
  const text = plainText(row.text) || row.formName || row.name;
  const { open } = row;
  const describedBy = row.message === null ? textId : `${textId} ${messageId}`;
  const review = view !== undefined;
  let className = open ? "decision-row decision-row--open" : "decision-row";
  if (selected) className += " decision-row--selected";
  const onePart = row.parts.length === 1;
  const chosen = row.parts.length === 1 ? (values[row.parts[0].name] ?? "") : "";
  return (
    <div
      id={id}
      tabIndex={review ? 0 : id === undefined ? undefined : -1}
      role="group"
      aria-label={`D${number} ${row.name}`}
      aria-describedby={describedBy}
      className={className}
      onFocus={onSelect && ((event) => event.target === event.currentTarget && onSelect())}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <div className="decision-row__head">
        <span className="decision-row__number mono">D{number}</span>
        <span className="decision-row__kind">{KIND_LABEL[row.kind]}</span>
        <span id={textId} className="decision-row__label">
          {text}
        </span>
        {row.formName !== null && <code className="mono decision-row__form-name">{row.formName}</code>}
        {row.rowNumber !== null && <span className="decision-row__row">row {row.rowNumber}</span>}
        <span className={`decision-row__status decision-row__status--${row.status}`}>
          {STATUS_ICON[row.status]}
          {statusText(row)}
        </span>
      </div>
      {row.quotes.length > 0 && (
        // The quotes of a conflict are side by side, so that the person can compare them.
        <div className={row.quotes.length > 1 ? "decision-row__quotes decision-row__quotes--pair" : "decision-row__quotes"}>
          {row.quotes.map((quote) => (
            <p key={quote.factId} className="decision-row__quote">
              {/* The quote is the text that code found in the submission. Plain text only. */}
              <q>{quote.text}</q>
              {quote.locator !== null && <span className="decision-row__locator">{quote.locator}</span>}
              <QuotePlaces places={quote.places} />
              <VisionMarks mark={quote.vision} />
            </p>
          ))}
        </div>
      )}
      {row.message !== null && (
        <p id={messageId} className="decision-row__message">
          <span className="decision-row__message-label">{DECISION_TEXT.messageLabel}</span> {row.message}
          {messageAt !== null && <span className="decision-row__message-label"> {`From the check at ${formatTime(messageAt)}.`}</span>}
        </p>
      )}
      {refused !== undefined && (
        // The row's own click selects its facts, so the links stop there.
        <div className="review-decisions__bar" onClick={(event) => event.stopPropagation()}>
          {refused.next !== null && (
            <button type="button" className="small-button" onClick={refused.onNext}>
              {DECISION_TEXT.nextRefused(refused.next)}
            </button>
          )}
          <button type="button" className="small-button" onClick={refused.onCheck}>
            {DECISION_TEXT.backToCheck}
          </button>
        </div>
      )}
      {row.because?.map((branch, index) => <BecauseLine key={index} branch={branch} first={index === 0} onShowFact={onShowFact} />)}
      {onChangeAnswer !== undefined && <ChangeCauses because={row.because} onChange={onChangeAnswer} />}
      {row.issueFacts?.map((fact) => <IssueFactLine key={fact.factId} fact={fact} onShowFact={onShowFact} />)}
      {row.notes.map((note) => (
        <p key={note} className="decision-row__note">
          {note}
        </p>
      ))}
      {row.picks !== undefined && <PickList picks={row.picks} values={values} actions={onPicks} onAnswer={onAnswer} />}
      {!row.noOptions && row.picks === undefined && (
        <div className="decision-row__controls">
          {row.parts.map((part) => {
            const control = (
              <PartControl
                key={part.name}
                part={part}
                label={part.label === null ? label : `${label}, ${part.label}`}
                value={values[part.name] ?? ""}
                lookup={lookup}
                clef={onePart ? proposalOf(row) : partProposal(row, part)}
                labels={row.labels}
                choices={onePart ? row.choices : undefined}
                onAcceptClef={onePart ? onAcceptClef : undefined}
                derivedInBox={row.status === "derived-chose" && row.derived?.preselected === true && (onePart || row.derived.parts !== undefined)}
                anyBox={row.kind === "conversion"}
                isRefused={row.status === "refused"}
                answered={review ? !open || row.status === "refused" : undefined}
                onAnswer={(name, value) => {
                  onAnswer(name, value);
                  for (const copy of part.copies ?? []) onAnswer(copy, value);
                }}
              />
            );
            if (part.label === null) return control;
            // A composite part shows its label, not only an aria label.
            return (
              <div key={part.name} className="decision-row__part">
                <span className="decision-row__part-label">
                  <span>{part.label}</span>{" "}
                  <span className={part.required ? "decision-row__part-mark decision-row__part-mark--required" : "decision-row__part-mark"}>
                    {part.required ? DECISION_TEXT.requiredPart : DECISION_TEXT.optionalPart}
                  </span>
                </span>
                {control}
              </div>
            );
          })}
        </div>
      )}
      {onePart && !row.noOptions && row.picks === undefined && row.choices === undefined && addValue?.(label)}
      {/* The parts of a composite question share one Accept for the model's values (review of Task 9l). */}
      {row.status === "derived-chose" && row.derived?.parts !== undefined && !onePart && onAcceptClef !== undefined && (
        <div className="decision-row__controls">
          <button
            type="button"
            className="small-button"
            aria-label={(row.derived.parts.some((part) => (values[part.name] ?? "").trim() !== "") ? DECISION_TEXT.acceptUnprovenOtherParts : DECISION_TEXT.acceptUnprovenParts)(row.derived.value)}
            onClick={onAcceptClef}
          >
            {DECISION_TEXT.accept}
          </button>
        </div>
      )}
      {/* A text, number, date, or tick control cannot show a convention, so the row gives its own Accept (Task 9u). */}
      {row.status === "convention-chose" && row.convention && onePart && onAcceptClef !== undefined && !showsProposal(row.parts[0], lookup) && (
        <div className="decision-row__controls">
          <button type="button" className="small-button" aria-label={DECISION_TEXT.acceptConvention(row.convention.value)} onClick={onAcceptClef}>
            {DECISION_TEXT.accept}
          </button>
        </div>
      )}
      {row.status === "changed" && row.derived && row.derived.value !== chosen && (
        <p className="decision-row__note">{(row.derived.by === "list" ? DECISION_TEXT.listHad : DECISION_TEXT.derivedHad)(row.labels?.get(row.derived.value) ?? tickText(row.derived.value))}</p>
      )}
      {row.status === "changed" && !row.derived && row.clef !== null && row.clef.option !== chosen && (
        <p className="decision-row__note">
          <span>{DECISION_TEXT.clefHad(row.labels?.get(row.clef.option) ?? row.clef.option)}</span> <span className="clef-mark">{clefMark(row.clef.score)}</span>
        </p>
      )}
    </div>
  );
}
