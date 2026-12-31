import type { ManualRow, RowPart } from "../../domain/ingest/manual-rows";
import type { ConventionView } from "../../domain/ingest/conventions";
import type { ClefView, DecisionKind, DerivedView } from "../../domain/ingest/resolve";
import { UNPROVEN_NOTE } from "../../domain/ingest/check-mapping";
import type { VisionMark } from "../../domain/ingest/page-vision";
import { lineText } from "../../domain/ingest/review";
import { plainText } from "../plain-text";

// One decision for a view: its type, its words, and the value that it proposes. The manual form and the facts review both
// give a DecisionView, so each UI needs one row only. decision-view.ts makes the view of a decision of the review.

// The state of the options of one data lookup.
export type LookupState = { kind: "reading" } | { kind: "read"; options: string[] } | { kind: "failed"; text: string };

// The status of a row: open and waiting for the person, Clef's option preselected and not accepted, the value that code
// derived preselected and not accepted (T9f), closed by the person, Clef's or the derived option accepted, or the
// person's option in place of Clef's or the derived one. convention-chose: a scheme convention prefills the row and the
// person has not accepted it (Task 9u). refused: SchemeServe refused the answer, so the row is open again (P22 of slice 19).
export type DecisionStatus = "needs-you" | "clef-chose" | "derived-chose" | "convention-chose" | "answered" | "accepted" | "changed" | "refused";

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

// The questions of a reason line, each name once.
export function causeNames(because: readonly (readonly BecauseCondition[])[]): string[] {
  return [...new Map(because.flat().map(({ name }) => [name.toLowerCase(), name])).values()];
}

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

export const DECISION_TEXT = {
  changeCause: (name: string) => `Change the answer of ${name}`,
  kind: "Required",
  invalidKind: "Invalid",
  messageLabel: "Message from the platform",
  needsYou: "Needs you",
  answered: "Answered by you",
  answerHere: "The scheme requires an answer to this question. Answer here.",
  possibly: "Possibly in play. Assist cannot work out a trigger of this question. The check decides.",
  noLookupId: "The question names no data lookup that Assist can read. Type the answer.",
  choose: "Choose an option",
  otherValue: (label: string) => `${label}, another value`,
  requiredPart: "Required part",
  optionalPart: "Optional",
  tick: "Tick for yes",
  // P24 of slice 19: the answer has a form that the check refuses.
  badForm: { number: "Give a number, such as 1250000. Do not type a currency sign or words.", date: "Give a date with a year of four digits." },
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
  // A date that code offers from a part of a date (Nic, 2026-12-31).
  dateChose: "The submission gives no full date. Assist offers one. Not accepted yet.",
  dateMark: "Offer",
  acceptDate: (value: string) => `Accept the date that Assist offers, ${value}`,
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
  refused: "SchemeServe refused this answer",
  nextRefused: (n: number) => `Next refused answer: D${n}`,
  backToCheck: "Back to the check",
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
export function becauseQuestion(condition: BecauseCondition): string {
  const text = plainText(condition.text);
  return text === "" ? condition.name : `${text} (${condition.name})`;
}

export function becauseState(condition: BecauseCondition): string {
  return condition.value === "" ? "has no answer" : `is ${condition.value}`;
}

// The line of the fact, with the name of its file in a bundle (Task 18f).
export function factLine(line: number | null, file?: string): string {
  return line === null ? "" : ` (${lineText({ line, ...(file === undefined ? {} : { file }) })})`;
}

export function becauseCondition(condition: BecauseCondition): string {
  const { source } = condition;
  let text = `${becauseQuestion(condition)} ${becauseState(condition)}`;
  if (source?.kind === "fact") text += `, from the fact ${source.label}${factLine(source.line, source.file)}`;
  else if (source !== null && source !== undefined) text += `, ${SOURCE_TEXT[source.kind]}`;
  return text;
}

// The word before a condition of a branch. After a source, a comma ends the source first.
export function joiner(branch: readonly BecauseCondition[], index: number): string {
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
  refused: DECISION_TEXT.refused,
};

// The status text of a row. The model's value that code cannot prove has its own text (Task 9v, Task 9l).
export function statusText(row: Pick<DecisionView, "status" | "kind" | "derived">): string {
  if (row.status === "derived-chose" && row.derived?.by === "list") return DECISION_TEXT.listChose;
  if (row.status !== "derived-chose" || row.derived?.by !== "model") return STATUS_TEXT[row.status];
  if (row.kind === "derive") return DECISION_TEXT.dateChose;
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
export type Proposal = { option: string; preselected: boolean; mark: string; accept: (shown: string) => string };

export function proposalOf(row: { kind: DecisionKind; clef: ClefView | null; derived?: DerivedView | null; convention?: ConventionView | null }): Proposal | null {
  if (row.derived?.by === "model" && row.kind === "conversion") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptUnproven };
  if (row.derived?.by === "model" && row.kind === "derive") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.dateMark, accept: DECISION_TEXT.acceptDate };
  if (row.derived?.by === "model") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptModel };
  if (row.derived?.by === "list") return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.listMark, accept: DECISION_TEXT.acceptList };
  if (row.derived) return { option: row.derived.value, preselected: row.derived.preselected, mark: DECISION_TEXT.derivedMark, accept: DECISION_TEXT.acceptDerived };
  if (row.clef !== null) return { option: row.clef.option, preselected: row.clef.preselected, mark: clefMark(row.clef.score), accept: DECISION_TEXT.acceptClef };
  // A convention shows like a preselected Clef option (Task 9u). It is not an answer until the person accepts it.
  if (row.convention) return { option: row.convention.value, preselected: true, mark: DECISION_TEXT.conventionMark, accept: DECISION_TEXT.acceptConvention };
  return null;
}

// The model's value of one part of a composite question that code cannot prove (review of Task 9l), or null.
export function partProposal(row: DecisionView, part: RowPart): Proposal | null {
  if (row.kind !== "conversion" || row.status !== "derived-chose") return null;
  const given = row.derived?.parts?.find((item) => item.name === part.name);
  return given === undefined ? null : { option: given.value, preselected: true, mark: DECISION_TEXT.modelMark, accept: DECISION_TEXT.acceptUnproven };
}

// True when the control of the part shows a proposal itself: an option list, or the read options of a data lookup.
export function showsProposal(part: RowPart, lookup: LookupState | undefined): boolean {
  return part.control.kind === "options" || (part.control.kind === "tick" && !part.required) || (part.control.kind === "lookup" && part.control.lookupId !== null && lookup?.kind === "read");
}

export function readingLookupText(lookupId: number): string {
  return `Reading the options of data lookup ${lookupId}.`;
}

// The label of a row: its question text, else its form name, and its row.
export function rowLabel(row: DecisionView): string {
  const text = plainText(row.text) || row.formName || row.name;
  return row.rowNumber === null ? text : `${text}, row ${row.rowNumber}`;
}
