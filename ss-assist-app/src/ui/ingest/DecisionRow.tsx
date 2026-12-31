import { useId, type KeyboardEvent, type ReactNode } from "react";
import type { ManualRow, RowPart } from "../../domain/ingest/manual-rows";
import type { ConventionView } from "../../domain/ingest/conventions";
import type { ClefView, DecisionKind, DerivedView } from "../../domain/ingest/resolve";
import { UNPROVEN_NOTE } from "../../domain/ingest/check-mapping";
import { formatTime } from "../parts/SourceRow";
import { plainText } from "../plain-text";
import type { VisionMark } from "../../domain/ingest/page-vision";
import { lineText, NOT_TICKED_TEXT, tickText } from "../../domain/ingest/review";
import { NOT_TICKED, TICKED } from "../../domain/ingest/tick-box";
import { QuotePlaces } from "./QuotePlaces";
import { VisionMarks } from "./VisionMarks";
import { WorkingLine } from "../parts/WorkingLine";

// One decision row, artboard S04, for the manual form and for the facts review. Both give a DecisionView, so the two
// use one row and one set of part controls. In the manual form (S04 D7, with the S05 states): A "Required" row is a required question
// with no answer. An "Invalid" row is a question that the check names. Each row has the question's own control: an
// option list, Yes or No, a date, a number, or text. Each answer goes to onAnswer by its answer name. An empty answer
// removes the person's answer. Core's message for the row shows as plain text only.
// Question text from the set can hold HTML. The row shows it as plain text only.

// The state of the options of one data lookup.
export type LookupState = { kind: "reading" } | { kind: "read"; options: string[] } | { kind: "failed"; text: string };

// The status of a row: open and waiting for the person, Clef's option preselected and not accepted, the value that code
// derived preselected and not accepted (T9f), closed by the person, Clef's or the derived option accepted, or the
// person's option in place of Clef's or the derived one. convention-chose: a scheme convention prefills the row and the
// person has not accepted it (Task 9u).
export type DecisionStatus = "needs-you" | "clef-chose" | "derived-chose" | "convention-chose" | "answered" | "accepted" | "changed";

// One quote of the submission that the row settles. text is the span that code found in the submission. vision is
// present only when the quote is on a page that the vision model read (Task 18c).
export type RowQuote = { factId: string; text: string; locator: string | null; vision?: VisionMark; places?: number };

// Where the answer of a condition came from (Task 9s). A fact names its label and the line of its quote.
export type BecauseSource =
  | { kind: "fact"; factId: string; label: string; line: number | null; file?: string }
  | { kind: "default" }
  | { kind: "case" }
  | { kind: "person" }
  | { kind: "clef" }
  | { kind: "derived" }
  | { kind: "convention" };

// One true condition of the reason: the answer name, the question text, the value, and its source, or null.
export type BecauseCondition = { name: string; text: string | null; value: string; source: BecauseSource | null };

// A fact with an issue on the question of a Required or Invalid decision (Task 9ai): its id, label, line, and the
// quote as code found it in the submission.
export type IssueFactRef = { factId: string; label: string; line: number | null; file?: string; quote: string };

// One answer of an "answers" decision (Task 9aa). value is the model's value, and given the accepted value, each with
// the label of its option. parts are the parts of the question's control for the state "choose".
export type PickRow = {
  key: string;
  name: string;
  text: string | null;
  formName: string | null;
  value: string;
  conversion: string | null;
  state: "offer" | "choose" | "not-in-play" | "blocked";
  issue: string | null;
  done: "accepted" | "declined" | null;
  given: string | null;
  parts: RowPart[];
};

// The actions of the answers of an "answers" decision, by the key of the answer (Task 9aa).
export type PickActions = { accept: (key: string) => void; decline: (key: string) => void; undo: (key: string) => void; acceptAll: () => void };

// The one model of a decision row.
export type DecisionView = {
  // The answer name. The row's accessible name is "D<n> <name>".
  name: string;
  kind: DecisionKind;
  text: string | null;
  formName: string | null;
  rowNumber: number | null;
  parts: RowPart[];
  // A DropDown or Radio with no options: no value can fit it, so the row offers no control.
  noOptions: boolean;
  // Core's message from the check, or null. Plain text only.
  message: string | null;
  // Fixed notes of the row, made by code.
  notes: string[];
  status: DecisionStatus;
  open: boolean;
  quotes: RowQuote[];
  clef: ClefView | null;
  // The value that code derived from a date of the submission, or null (T9f).
  derived?: DerivedView | null;
  // The scheme convention that prefills the row, or null (Task 9u).
  convention?: ConventionView | null;
  // The label of each option whose label differs from its value.
  labels?: ReadonlyMap<string, string>;
  // The options of a conflict: the values of the facts. They replace the control of the question.
  choices?: string[];
  // The answers that put the question in play (Task 9s), one list for each branch. Present only when code is certain.
  because?: BecauseCondition[][];
  // The answers of an "answers" decision (Task 9aa).
  picks?: PickRow[];
  // The facts with an issue on the question of a Required or Invalid decision (Task 9ai).
  issueFacts?: IssueFactRef[];
};

export type DecisionRowProps = {
  // The element id, so that the validation status can link to the row.
  id?: string;
  number: number;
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
  // "Add a value to this list", for a question whose options come from a data lookup. It shows for a row with one control.
  addValue?: (label: string) => ReactNode;
};

export const DECISION_TEXT = {
  kind: "Required",
  invalidKind: "Invalid",
  messageLabel: "Message from the platform",
  needsYou: "Needs you",
  answered: "Answered by you",
  answerHere: "The scheme requires an answer to this question. Answer here.",
  possibly: "Possibly in play. Assist cannot work out a trigger of this question. The check decides.",
  noLookupId: "The question names no data lookup that Assist can read. Type the answer.",
  choose: "Choose an option",
  requiredPart: "Required part",
  optionalPart: "Optional",
  tick: "Tick for yes",
  ticked: "Ticked",
  misfit: "Misfit",
  gate: "Gate",
  conflict: "Conflict",
  clefChose: "Clef chose. Not accepted yet.",
  derive: "Derived",
  // Task 9w: a number answer that the "of which" check blocked.
  ofWhich: "Of which",
  noOfWhichPart: 'Code found no "of which" part to take out. Enter the value.',
  derivedChose: "Worked out by code. Not accepted yet.",
  derivedMark: "Derived",
  derivedHad: (value: string) => `Code had worked out ${value}.`,
  acceptDerived: (value: string) => `Accept the value that code worked out, ${value}`,
  // Task 9v: the model's value of a tick box whose column code cannot prove.
  modelChose: "The model read the tick box. Code cannot prove it. Not accepted yet.",
  modelMark: "Model",
  acceptModel: (value: string) => `Accept the model's reading, ${value}`,
  // Task 9l: a value with a conversion that code cannot prove.
  conversionKind: "Conversion",
  unprovenChose: UNPROVEN_NOTE,
  acceptUnproven: (value: string) => `Accept the model's value, ${value}`,
  acceptUnprovenParts: (value: string) => `Accept the model's values, ${value}`,
  // Re-review of Task 9l: the Accept keeps a part that holds the person's answer.
  acceptUnprovenOtherParts: (value: string) => `Accept the model's values for the other parts, ${value}`,
  conventionChose: "Convention. Not accepted yet.",
  conventionMark: "Convention",
  conventionNote: (value: string, basis: string) => `Convention: ${value}. Basis: ${basis}`,
  acceptConvention: (value: string) => `Accept the convention ${value}`,
  accepted: "Accepted",
  changed: "Changed by you",
  clef: "Clef",
  noFact: "No fact in the submission for this question.",
  underThreshold: (percent: number) => `Clef's score is under the ${percent}% threshold, so nothing is selected.`,
  clefHad: (option: string) => `Clef had chosen ${option}.`,
  accept: "Accept",
  acceptClef: (option: string) => `Accept Clef's choice ${option}`,
  // A long list gets no Clef call (Nic, 2026-11-27). The row says this when no call with the full list goes out. MAX_LISTED_OPTIONS in long-lists.ts holds the 255.
  longList: "The list has more than 255 options, so Clef gives no proposal. Choose the option.",
  // Slice 13 Task 49: with "Use real data", the model gets the full list and the value.
  listMark: "Model",
  listChose: "The model suggests this option of the list. Not accepted yet.",
  acceptList: (value: string) => `Accept the suggestion of the model, ${value}`,
  listReason: (reason: string) => (reason === "" ? "The model gave no reason." : `Reason of the model: ${reason}`),
  listHad: (value: string) => `The model had suggested ${value}.`,
  listAsking: "The model reads the full list for an option that fits. You can choose the option now.",
  listNone: (reason: string) => `The model found no option in the list that fits.${reason === "" ? "" : ` Reason of the model: ${reason}`} Choose the option.`,
  listRefused: "The model gave a text that is not an option of the list, so Assist shows no suggestion. Choose the option.",
  listFailed: "The model call for the list failed, so this decision has no suggestion. Choose the option.",
  listTooLarge: "One option of the list, or the value, is too large for a model call, so this decision has no suggestion. Choose the option.",
  listParts: (parts: number) => `The list does not fit in one model call, so it went in ${parts} parts.`,
  listMissed: (missed: number) => `The model gave no answer for ${missed} of the parts, so the list can have a better option.`,
  // Task 9t: a value of tick marks only gets no Clef call.
  tickMarks: "The value is only tick marks, so Clef gives no proposal. Choose the option that the marked box stands for.",
  // Task 9s: the line that says which answers put the question in play.
  shownBecause: "Shown because",
  alsoShownBecause: "Also shown because",
  showFact: (label: string) => `Show the fact ${label}`,
  // Task 9ai: a fact for the question of a Required or Invalid decision has an issue.
  issueFact: "A fact for this question has an issue:",
  // Task 9aa: the answers of a fact with more than one answer.
  answers: "Answers",
  pickGroup: (name: string) => `Answer to ${name}`,
  modelValue: (value: string) => `Value from the model: ${value}.`,
  conversion: (text: string) => `Conversion: ${text}`,
  acceptPick: (name: string) => `Accept the answer to ${name}`,
  notThis: "Not this",
  declinePick: (name: string) => `Not this answer to ${name}`,
  undoPick: (name: string) => `Undo the answer to ${name}`,
  undo: "Undo",
  acceptAll: "Accept all",
  acceptAllPicks: (count: number) => `Accept all ${count} ${count === 1 ? "answer" : "answers"}`,
  pickAccepted: (value: string) => `Accepted: ${value}`,
  pickNotInPlay: "Not in play",
  pickNotInPlayNote: "The question is not in play for these answers, so Assist cannot send this answer.",
} as const;

// The source of an answer of the reason line, after a comma. A fact has its own form, so that the row can link it.
const SOURCE_TEXT: Record<Exclude<BecauseSource["kind"], "fact">, string> = {
  default: "from the scheme default",
  case: "from the case",
  person: "from your answer",
  clef: "from Clef's choice",
  derived: "worked out by code",
  convention: "from a scheme convention",
};

// "Question text (Name)", or the name alone when the set has no text.
function becauseQuestion(condition: BecauseCondition): string {
  const text = plainText(condition.text);
  return text === "" ? condition.name : `${text} (${condition.name})`;
}

function becauseState(condition: BecauseCondition): string {
  return condition.value === "" ? "has no answer" : `is ${condition.value}`;
}

// The line of the fact, with the name of its file in a bundle (Task 18f).
function factLine(line: number | null, file?: string): string {
  return line === null ? "" : ` (${lineText({ line, ...(file === undefined ? {} : { file }) })})`;
}

function becauseCondition(condition: BecauseCondition): string {
  const { source } = condition;
  let text = `${becauseQuestion(condition)} ${becauseState(condition)}`;
  if (source?.kind === "fact") text += `, from the fact ${source.label}${factLine(source.line, source.file)}`;
  else if (source !== null && source !== undefined) text += `, ${SOURCE_TEXT[source.kind]}`;
  return text;
}

// The word before a condition of a branch. After a source, a comma ends the source first.
function joiner(branch: readonly BecauseCondition[], index: number): string {
  if (index === 0) return "";
  const before = branch[index - 1]?.source;
  return before === null || before === undefined ? " and " : ", and ";
}

// The reason line of each branch as plain text, for the row and for "Copy the review as text".
export function becauseLines(because: readonly (readonly BecauseCondition[])[]): string[] {
  return because.map(
    (branch, index) =>
      `${index === 0 ? DECISION_TEXT.shownBecause : DECISION_TEXT.alsoShownBecause} ${branch.map((condition, at) => joiner(branch, at) + becauseCondition(condition)).join("")}.`,
  );
}

// The line of each fact with an issue of a Required or Invalid decision as plain text (Task 9ai), for the row and for
// "Copy the review as text".
export function issueFactLines(facts: readonly IssueFactRef[]): string[] {
  return facts.map((fact) => `${DECISION_TEXT.issueFact} ${fact.label}${factLine(fact.line, fact.file)}.`);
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

export const KIND_LABEL: Record<DecisionKind, string> = {
  required: DECISION_TEXT.kind,
  invalid: DECISION_TEXT.invalidKind,
  misfit: DECISION_TEXT.misfit,
  gate: DECISION_TEXT.gate,
  conflict: DECISION_TEXT.conflict,
  derive: DECISION_TEXT.derive,
  "of-which": DECISION_TEXT.ofWhich,
  answers: DECISION_TEXT.answers,
  conversion: DECISION_TEXT.conversionKind,
};

export const STATUS_TEXT: Record<DecisionStatus, string> = {
  "needs-you": DECISION_TEXT.needsYou,
  "clef-chose": DECISION_TEXT.clefChose,
  "derived-chose": DECISION_TEXT.derivedChose,
  "convention-chose": DECISION_TEXT.conventionChose,
  answered: DECISION_TEXT.answered,
  accepted: DECISION_TEXT.accepted,
  changed: DECISION_TEXT.changed,
};

// The status text of a row. The model's value that code cannot prove has its own text (Task 9v, Task 9l).
export function statusText(row: Pick<DecisionView, "status" | "kind" | "derived">): string {
  if (row.status === "derived-chose" && row.derived?.by === "list") return DECISION_TEXT.listChose;
  if (row.status !== "derived-chose" || row.derived?.by !== "model") return STATUS_TEXT[row.status];
  return row.kind === "conversion" ? DECISION_TEXT.unprovenChose : DECISION_TEXT.modelChose;
}

// The view of a manual row.
export function manualRowView(row: ManualRow): DecisionView {
  const notes: string[] = [];
  if (row.missing.length > 0) notes.push(DECISION_TEXT.answerHere);
  if (row.inPlay === "possibly") notes.push(DECISION_TEXT.possibly);
  return {
    name: row.name,
    kind: row.kind,
    text: row.text,
    formName: row.formName,
    rowNumber: row.rowNumber,
    parts: row.parts,
    noOptions: false,
    message: row.message,
    notes,
    status: row.open ? "needs-you" : "answered",
    open: row.open,
    quotes: [],
    clef: null,
    derived: null,
  };
}

// "Clef 91%".
export function clefMark(score: number): string {
  return `${DECISION_TEXT.clef} ${Math.round(score * 100)}%`;
}

// The option that a row proposes: the value that code derived, else Clef's option (T9f). mark is the text beside it,
// and accept is the accessible name of its Accept button.
type Proposal = { option: string; preselected: boolean; mark: string; accept: (shown: string) => string };

function proposalOf(row: { kind: DecisionKind; clef: ClefView | null; derived?: DerivedView | null; convention?: ConventionView | null }): Proposal | null {
  if (row.derived?.by === "model" && row.kind === "conversion") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptUnproven };
  if (row.derived?.by === "model") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptModel };
  if (row.derived?.by === "list") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.listMark, accept: DECISION_TEXT.acceptList };
  if (row.derived) return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.derivedMark, accept: DECISION_TEXT.acceptDerived };
  if (row.clef !== null) return { option: row.clef.option, preselected: row.clef.preselected, mark: clefMark(row.clef.score), accept: DECISION_TEXT.acceptClef };
  // A convention shows like a preselected Clef option (Task 9u). It is not an answer until the person accepts it.
  if (row.convention) return { option: row.convention.value, preselected: true, mark: DECISION_TEXT.conventionMark, accept: DECISION_TEXT.acceptConvention };
  return null;
}

// The model's value of one part of a composite question that code cannot prove (review of Task 9l), or null.
function partProposal(row: DecisionView, part: RowPart): Proposal | null {
  if (row.kind !== "conversion" || row.status !== "derived-chose") return null;
  const given = row.derived?.parts?.find((item) => item.name === part.name);
  return given === undefined ? null : { option: given.value, preselected: true, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptUnproven };
}

// True when the control of the part shows a proposal itself: an option list, or the read options of a data lookup.
function showsProposal(part: RowPart, lookup: LookupState | undefined): boolean {
  return part.control.kind === "options" || (part.control.kind === "tick" && !part.required) || (part.control.kind === "lookup" && part.control.lookupId !== null && lookup?.kind === "read");
}

// More options than this show as a drop-down, not as buttons.
const MAX_BUTTONS = 6;

export function readingLookupText(lookupId: number): string {
  return `Reading the options of data lookup ${lookupId}.`;
}

// The label of a row: its question text, else its form name, and its row.
function rowLabel(row: DecisionView): string {
  const text = plainText(row.text) || row.formName || row.name;
  return row.rowNumber === null ? text : `${text}, row ${row.rowNumber}`;
}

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
  const dashed = proposal !== null && value === "";
  const box = dashed ? "decision-row__input decision-row__input--clef" : "decision-row__input";
  const input = kind === "multiline" ? (
    <textarea className={box} aria-label={label} rows={3} value={dashed ? proposal.option : value} onChange={(event) => onAnswer(name, event.target.value)} />
  ) : (
    <input
      className={box}
      aria-label={label}
      type={kind === "date" ? "date" : "text"}
      inputMode={kind === "number" ? "decimal" : undefined}
      value={dashed ? proposal.option : value}
      onChange={(event) => onAnswer(name, event.target.value)}
    />
  );
  if (!dashed) return input;
  return (
    <span className="decision-option__item">
      {input}
      <span className="clef-mark">{proposal.mark}</span>
      {onAccept !== undefined && (
        <button type="button" className="small-button" aria-label={proposal.accept(proposal.option)} onClick={onAccept}>
          {DECISION_TEXT.accept}
        </button>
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
};

function PartControl({ part, label, value, lookup, onAnswer, clef = null, labels, choices, onAcceptClef, derivedInBox = false, anyBox = false, answered }: PartProps) {
  const { control } = part;
  if (choices !== undefined) return <OptionControl label={label} name={part.name} value={value} options={choices} onAnswer={onAnswer} />;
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

export function DecisionRow({ id, number, row: manual, view, messageAt = null, values, lookup, onAnswer, onSelect, onKeyDown, selected = false, onAcceptClef, onShowFact, onPicks, addValue }: DecisionRowProps) {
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
        <span className={open ? "decision-row__status" : "decision-row__status decision-row__status--done"}>{statusText(row)}</span>
      </div>
      {row.quotes.map((quote) => (
        <p key={quote.factId} className="decision-row__quote">
          {/* The quote is the text that code found in the submission. Plain text only. */}
          <q>{quote.text}</q>
          {quote.locator !== null && <span className="decision-row__locator">{quote.locator}</span>}
          <QuotePlaces places={quote.places} />
          <VisionMarks mark={quote.vision} />
        </p>
      ))}
      {row.message !== null && (
        <p id={messageId} className="decision-row__message">
          <span className="decision-row__message-label">{DECISION_TEXT.messageLabel}</span> {row.message}
          {messageAt !== null && <span className="decision-row__message-label"> {`From the check at ${formatTime(messageAt)}.`}</span>}
        </p>
      )}
      {row.because?.map((branch, index) => <BecauseLine key={index} branch={branch} first={index === 0} onShowFact={onShowFact} />)}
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
                answered={review ? !open : undefined}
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
