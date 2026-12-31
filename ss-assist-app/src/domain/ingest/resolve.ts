import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { DryRun } from "../quote/dry-run";
import type { QuoteDraft } from "../quote/quote-answers";
import { ASKED_NOTE, FORM_OFFER_MESSAGE, isNumberControl, isTickMarks, NOT_RESTORED_MESSAGE, TICK_READING_NOTE, UNCLEAR_TICK_NOTE, type AnswerPick, type CheckedMapping, type FormFailed, misreadText, type Misread, type OfWhichBlock } from "./check-mapping";
import { COVER_FIELD_LABELS, type CoverField } from "./facts";
import { conventionFor, type Convention, type ConventionView } from "./conventions";
import { asksYearCount, derive, isCalendarIso, isPreviousAddressQuestion, isYearQuestion, NO_FULL_DATE, previousAddressYears, proposedDate, todayIso, type CodeDerivation, type DeriveRefusal, type Derivation, type ReferenceDate, type YearFact } from "./derived";
import { isLongList } from "./long-lists";
import { optionOf } from "./match-options";
import { controlOf, hasFormProblem, rowParts, type RowControl, type RowPart } from "./manual-rows";
import { upper } from "./rule-match";
import { NOT_TICKED, TICKED } from "./tick-box";
import { isPlaceholder, optionLabels, setBehaviour, type QuestionBehaviour, type QuoteType } from "./set-behaviour";
import type { ShownBecause } from "./shown-because";

// The decisions of the facts review (slice 5 Task 6, spec A4). Each blocking issue that the person can settle with the
// question's own control becomes a decision: a value that fits no option, a gate with no answer, two facts that
// conflict, a required question with no answer, or a question that Core's check calls invalid. Clef proposes an option
// for a misfit and for a gate. Code checks that the option is in the list. The person always decides.
//
// A gate decision uses the gate question's own control. For a Yes or No gate the options are Yes and No. An EQUAL
// rule on a DropDown can test another option, such as "Commercial", so the decision then offers every option of the
// DropDown, and Clef's option must be one of them.
//
// Other blocking issues, such as a bad form or a missing conversion, are not decisions. The person comments, and the
// model makes a new proposal (spec A4).

// The score at or above which the control shows Clef's option preselected. Nic set 0.80 on 2026-11-27 from E3
// (docs/specs/doing/slice-5-ingestion-and-quotes.md, "Clef threshold").
export const CLEF_THRESHOLD = 0.8;

// T9f (Nic, 2026-11-27): a value that code derives from a date is shown and can be changed, like a Clef choice. This
// switch decides whether it waits for the person's accept. true: the control shows it preselected, and the decision
// stays open until the person accepts or changes it. false: the derived value closes the decision with the source
// "derived". Nic decides the value. The default is true.
export const DERIVED_NEEDS_ACCEPT = true;

// derive: a number question that takes a value only after a calculation from a date or a year (T9f).
// of-which: a number answer that the "of which" check of two facts blocked (Task 9w).
// answers: the answers of a fact with more than one disposition that code cannot prove (Task 9aa).
// conversion: a value with a conversion of the model that code cannot prove (Task 9l).
export type DecisionKind = "misfit" | "gate" | "conflict" | "required" | "invalid" | "derive" | "of-which" | "answers" | "conversion";

// The control of a decision is the control of a manual row, so both use one model. "no-options" is a DropDown or a
// Radio with no options: no value can fit it, so the decision offers no list.
export type DecisionControl = RowControl | { kind: "no-options" };

// Clef's proposal before code checks it. score is Clef's probability of the option, from 0 to 1.
export type ClefProposal = { option: string; score: number };

// Clef's proposal after the checks. option is the list's own value. preselected is true at or above the threshold.
export type ClefView = { option: string; score: number; preselected: boolean };

// Why code refused Clef's proposal: the option is not in the list, the option is a placeholder such as "-select-", the
// score is not from 0 to 1, or the control has no option list.
export type ClefRefusal = "not-in-list" | "placeholder" | "bad-score" | "no-option-list";

// The value that code derived (derived.ts). value is the option value, or the number for a number question. computed
// is the age, the years, or the year. note is the calculation as the review shows it. preselected is always true,
// because code proved the value from the quote.
// by "model": the model's value of a tick box whose column code cannot prove (Task 9v), or a value with a conversion that
// code cannot prove (Task 9l). computed is then null. The person's accept gives the person's answer, because code proved
// nothing.
// by "list": the option of a long list that the model suggests (slice 13 Task 49). note is the reason of the model. It is also the
// person's answer after the accept.
// parts holds the model's value of each part of a composite question that code cannot prove (review of Task 9l).
export type DerivedView = { value: string; computed: number | null; note: string; preselected: boolean; by?: "model" | "list"; parts?: { name: string; value: string }[] };

// convention: the person accepted a scheme convention (Task 9u).
export type ClosedBy = "clef" | "person" | "derived" | "convention";

// A closed decision: the answers of its parts in the draft, and who gave them. The person's answer wins.
// emptied marks an answer that the person removed. An empty value with no mark is a tick box that is not ticked.
export type Closed = { source: ClosedBy; answers: { name: string; value: string; emptied?: true }[] };

// One answer of an "answers" decision (Task 9aa). key is stable for the fact, the question, and the model's value. text
// is the question text. parts are the parts of the question's control for an answer of the state "choose", else none.
// done is "accepted" when the draft holds an answer of the person, Clef, a convention, or code for each answer name,
// "declined" when the person said "Not this", else null. given holds the draft answers of an accepted answer.
export type DecisionPick = Omit<AnswerPick, "options"> & {
  key: string;
  text: string | null;
  parts: RowPart[];
  done: "accepted" | "declined" | null;
  given: { name: string; value: string }[];
};

export type DecisionDetail =
  // value is the fact's value that fits no option. derivation names the calculation that code makes from it (T9f).
  // asked is true when the value fits an option and the model still asks.
  // reading is true for a tick box whose column code cannot prove. value is then the model's value (Task 9v).
  | { kind: "misfit"; value: string; derivation?: Derivation; reading?: true; asked?: true }
  // value is the fact's value. Code works out the number from it (T9f).
  | { kind: "derive"; value: string; derivation: CodeDerivation }
  // targets are the questions that wait for the gate, each with the answer of the gate that shows it.
  | { kind: "gate"; targets: { name: string; gateValue: string }[] }
  // values are the different values of the facts, in fact order.
  | { kind: "conflict"; values: string[] }
  | { kind: "required"; inPlay: true | "unknown" }
  // coreMessage is Core's validation text. The UI renders it as plain text only, and no log gets it.
  | { kind: "invalid"; coreMessage: string }
  // value is the model's value. whole is the amount in the submission, or null. remainder is the whole less the part
  // that code offers, from the amounts of the submission (Task 9w).
  | { kind: "of-which"; value: string; whole: string | null; remainder: OfWhichBlock["remainder"] }
  // Each proposed answer of the fact (Task 9aa).
  | { kind: "answers"; picks: DecisionPick[] }
  // value and conversion are the model's, which code cannot prove (Task 9l).
  // cover names the cover field of a cover date. modelParts holds each part of a composite question.
  // notRestored: the real value of an answer from a clean copy is not back, so there is no value (slice 13 Task 44).
  // formFailed is present when value is a value of the fact that code offers, because the model's value failed the form
  // check of the question (Task 9ai).
  | { kind: "conversion"; value: string; conversion: string; cover?: CoverField; modelParts?: { name: string; value: string }[]; formFailed?: FormFailed; misread?: Misread; notRestored?: true };

export type Decision = {
  // A stable id of the decision, for Clef's proposals and for the UI.
  key: string;
  // The number that the person sees, from 1.
  number: number;
  // The answer name that the decision fills, with the row suffix.
  name: string;
  // The question of the set, without the row suffix, or null when the set has no such question.
  formName: string | null;
  text: string | null;
  controlType: string | null;
  control: DecisionControl;
  // The answer names that the decision fills. A composite required question has more than one.
  parts: RowPart[];
  // The facts that the decision settles. A required or invalid decision has none.
  factIds: string[];
  clef: ClefView | null;
  clefRefused: ClefRefusal | null;
  // The value that code derived, or null. derivedRefused says why code derived no value for a calculation.
  derived: DerivedView | null;
  derivedRefused: DeriveRefusal | null;
  // True when the person accepted a derived value, and code now works out another value or none, for example after a
  // change of the inception date (review of T9f). The decision opens again. The draft keeps the accepted value until
  // the person accepts the new value or gives an answer.
  derivedStale: boolean;
  // The scheme convention that prefills the decision, or null (Task 9u). It stays after the person accepts it.
  convention: ConventionView | null;
  closed: Closed | null;
  // The message of the check that refused the answer of the decision (P22 of slice 19). The decision is then open again, and the
  // draft keeps the answer. keepDecisions in review.ts sets it.
  refused?: string;
  // Fixed text for the kind. The fields hold the names and values.
  message: string;
  // Which answers put the question of a required or an invalid decision in play (Task 9s). Present only when code is
  // certain. withShownBecause (shown-because.ts) sets it from the current answers.
  shownBecause?: ShownBecause;
  // The facts with a blocking issue on the question of a required or an invalid decision, in issue order (Task 9ai).
  // Present only when the question has such a fact.
  issueFacts?: string[];
} & DecisionDetail;

export type ResolveOptions = {
  // The answer set. An answer of the person or an accepted Clef answer closes a decision.
  draft?: QuoteDraft;
  // Clef's proposals, by decision key.
  clef?: ReadonlyMap<string, ClefProposal>;
  // The suggestions of the model from a full list, by listKey (slice 13 Task 49).
  listed?: ReadonlyMap<string, ListSuggestion>;
  // The result of Core's validation check.
  dryRun?: DryRun | null;
  // The date of today as yyyy-MM-dd. A derived value counts to it when no inception date is known.
  today?: string;
  // DERIVED_NEEDS_ACCEPT, unless a test sets it.
  derivedNeedsAccept?: boolean;
  // The scheme conventions that code checked, by question name in upper case (conventions.ts, Task 9u).
  conventions?: ReadonlyMap<string, Convention>;
  // The defaults of the body, with the case answers over them for an adjustment. A default answer stops a convention.
  defaults?: Readonly<Record<string, string>>;
  // The keys of the answers of "answers" decisions that the person declined with "Not this" (Task 9aa).
  declined?: ReadonlySet<string>;
};

// not-acceptable: an answer of an "answers" decision that is not in play, needs the question's control, or has no
// question (Task 9aa).
export type CloseRefusal = "no-clef" | "no-derived" | "no-convention" | "closed-by-person" | "no-options" | "not-an-option" | "empty" | "unknown-part" | "not-acceptable";

export type CloseResult = { ok: true; draft: QuoteDraft } | { ok: false; reason: CloseRefusal };

const ROW_SUFFIX = /_Row#?\d+$/i;

function fold(name: string): string {
  return upper(name);
}

function withoutRow(name: string): string {
  return name.replace(ROW_SUFFIX, "");
}

function rowOf(name: string): string {
  return ROW_SUFFIX.exec(name)?.[0] ?? "";
}

function messageOf(detail: DecisionDetail, control: DecisionControl): string {
  switch (detail.kind) {
    case "misfit":
      if (detail.reading === true) return TICK_READING_NOTE;
      if (detail.asked === true) return ASKED_NOTE;
      if (control.kind === "tick") return UNCLEAR_TICK_NOTE;
      return control.kind === "no-options" ? "The question has no options, so no value can fit it." : "The value fits no option of the question. Pick the option that fits.";
    case "derive":
      return detail.derivation === "date" ? NO_FULL_DATE : "The question takes a number that code works out from the fact. Check the number.";
    case "gate":
      return "The submission gives an answer that is in play only after this question. Answer this question.";
    case "conflict":
      return "Two facts give the question different values. Pick the value to send.";
    case "required":
      return detail.inPlay === true ? "The question is required, is in play, and has no answer." : "The question is required, may be in play, and has no answer.";
    case "invalid":
      return "SchemeServe says that the answer to this question is not valid.";
    case "of-which":
      return 'The submission states an "of which" part right after this amount, and code could not prove the value of the question. Accept a value or enter one.';
    case "answers":
      return ANSWERS_MESSAGE;
    case "conversion":
      if (detail.notRestored) return NOT_RESTORED_MESSAGE;
      if (detail.formFailed !== undefined) return FORM_OFFER_MESSAGE;
      if (detail.misread !== undefined) return misreadText(detail.value, detail.misread);
      return "The submission does not give the value in this form. Accept the value of the model, or enter another.";
  }
}

// The message of an "answers" decision (Task 9aa).
export const ANSWERS_MESSAGE = "This fact gives more than one answer, and code cannot prove them together. Accept or decline each answer.";

// The options that a misfit decision offers (Task 9q, sub-task 1c, 2026-11-30). A value Yes says that the thing exists.
// When the question has a No option and no Yes option, such as No, Internal, External, the No option cannot fit, so
// the decision and Clef do not get it. Code never picks one of the other options. values are the misfit values of
// every fact of the question: each must be Yes. otherNo is true when another fact of the question gives No, and then
// No stays (review R1 of Task 9q). A filter that would leave no option keeps every option (review O1).
function misfitOptions(values: readonly string[], options: readonly string[], otherNo: boolean): string[] {
  const yes = (option: string) => fold(option.trim()) === "YES";
  const no = (option: string) => fold(option.trim()) === "NO";
  if (otherNo || values.length === 0 || !values.every(yes) || options.some(yes) || !options.some(no)) return [...options];
  const kept = options.filter((option) => !no(option));
  return kept.length === 0 ? [...options] : kept;
}

// True when one Clef call can take the options of the control: 2 to MAX_LISTED_OPTIONS options. Clef never gets a
// filtered part of a longer list (Nic, 2026-11-27).
function clefTakes(control: DecisionControl): boolean {
  return control.kind === "options" && control.options.length >= 2 && !isLongList(control.options);
}

// True when the decision gets a Clef call: a misfit or a gate whose options one Clef call can take. A misfit of a long
// list gets none, and the person picks with no proposal.
export function wantsClef(decision: Decision): boolean {
  // A value that code derived needs no Clef call (T9f). A misfit value of tick marks only gets none either (Task 9t).
  // Nor does a value that fits an option while the model asks: the person picks with no proposal.
  if (decision.kind === "misfit" && (decision.asked === true || isTickMarks(decision.value))) return false;
  return decision.derived === null && (decision.kind === "misfit" || decision.kind === "gate") && clefTakes(decision.control);
}

// The suggestion of the model from the full list of a long list (slice 13 Task 49).
export type ListSuggestion = { option: string; reason: string };

// The key of a suggestion: the decision and its value. A second try of a unit can give another value, and the old suggestion then
// does not count.
export const listKey = ({ key, value }: { key: string; value: string }): string => `${key}\n${value}`;

// True for a misfit of a long list with a value that the model can match. The caller checks the data choice.
export function wantsList(decision: Decision): decision is Extract<Decision, { kind: "misfit" }> {
  if (decision.kind !== "misfit" || decision.asked === true || decision.closed !== null || decision.derived !== null || decision.convention !== null) return false;
  return decision.control.kind === "options" && isLongList(decision.control.options) && decision.value.trim() !== "" && !isTickMarks(decision.value);
}

// Check the suggestion against the list again. Code keeps the list's own value of the option.
function listedOf(control: DecisionControl, suggestion: ListSuggestion | undefined): DerivedView | null {
  if (suggestion === undefined || control.kind !== "options") return null;
  const option = optionOf(suggestion.option, control.options);
  return option === undefined ? null : { value: option, computed: null, note: suggestion.reason, preselected: true, by: "list" };
}

// Check Clef's proposal against the control. Code keeps the list's own value of the option.
function checkClef(control: DecisionControl, proposal: ClefProposal | undefined): { clef: ClefView | null; clefRefused: ClefRefusal | null } {
  if (proposal === undefined) return { clef: null, clefRefused: null };
  if (control.kind !== "options") return { clef: null, clefRefused: "no-option-list" };
  if (!Number.isFinite(proposal.score) || proposal.score < 0 || proposal.score > 1) return { clef: null, clefRefused: "bad-score" };
  const option = control.options.find((value) => fold(value) === fold(proposal.option));
  if (option === undefined) return { clef: null, clefRefused: "not-in-list" };
  // A placeholder is a select prompt, not an answer. The review never offers it, so Clef cannot choose it.
  if (isPlaceholder(option)) return { clef: null, clefRefused: "placeholder" };
  return { clef: { option, score: proposal.score, preselected: proposal.score >= CLEF_THRESHOLD }, clefRefused: null };
}

// The draft answer of a name, matched with no regard to case, as Core matches it.
function draftAnswer(draft: QuoteDraft, name: string) {
  for (const [key, answer] of draft) if (fold(key) === fold(name)) return answer;
  return undefined;
}

// Closed when each required part has an answer of the person, of Clef, or derived by code. A decision with no required
// part closes on any such answer. answers holds each part with such an answer. The source is the person when one
// answer is the person's, else derived when one answer is derived, else Clef.
// An empty answer closes only a tick box that is not required: it says that the box is not ticked (tick-box.ts). Core
// refuses a required tick box with no tick, so its decision stays open.
export function closedOf(draft: QuoteDraft, parts: readonly RowPart[]): Closed | null {
  const answers: Closed["answers"] = [];
  let source: ClosedBy = "clef";
  const given = (part: RowPart) => {
    const answer = draftAnswer(draft, part.name);
    return answer !== undefined && (answer.source === "person" || answer.source === "clef" || answer.source === "derived" || answer.source === "convention") && (answer.value.trim() !== "" || (!part.required && (part.control.kind === "tick" || answer.source === "person")))
      ? answer
      : undefined;
  };
  if (hasFormProblem(draft, parts)) return null;
  const needed = parts.filter((part) => part.required);
  if (needed.length > 0 ? needed.some((part) => given(part) === undefined) : parts.every((part) => given(part) === undefined)) return null;
  for (const part of parts) {
    const answer = given(part);
    if (answer === undefined) continue;
    if (answer.source === "person") source = "person";
    else if (answer.source === "derived" && source !== "person") source = "derived";
    else if (answer.source === "convention" && source === "clef") source = "convention";
    const emptied = answer.value.trim() === "" && part.control.kind !== "tick";
    answers.push({ name: part.name, value: answer.value, ...(emptied ? { emptied } : {}) });
  }
  return { source, answers };
}

type Shape = Pick<Decision, "formName" | "text" | "controlType" | "parts"> & { control: RowControl };

// The question of an answer name: its control and the parts that it fills. A composite decision gets the parts of a
// manual row. Any other decision gets one plain part with partControl, or with the question's control.
function shapeOf(name: string, behaviours: ReadonlyMap<string, QuestionBehaviour>, composite: boolean, partControl?: RowControl): Shape {
  const formName = withoutRow(name);
  const behaviour = behaviours.get(fold(formName));
  const row = rowOf(name) || null;
  if (behaviour === undefined) {
    const control: RowControl = { kind: "text", multiline: false };
    // A part of an address or a name shows the text of its question and its own label (P30 of slice 19).
    const whole = partOf(formName, behaviours.values());
    if (whole !== null) {
      const { question, part } = whole;
      const plain = rowParts({ formName, name, row, type: null, required: false, isColumn: false }, partControl ?? part.control);
      return { formName: question.name, text: `${question.text ?? question.name}, ${part.label}`, controlType: null, control: partControl ?? part.control, parts: plain };
    }
    return { formName: null, text: null, controlType: null, control, parts: rowParts({ formName, name, row, type: null, required: false, isColumn: false }, partControl ?? control) };
  }
  const type = parseControlType(behaviour.controlType);
  const control = controlOf(type, behaviour);
  const source = { formName: behaviour.name, name, row, type: composite ? type : null, required: behaviour.required, isColumn: behaviour.parent !== null };
  return { formName: behaviour.name, text: behaviour.text, controlType: behaviour.controlType, control, parts: rowParts(source, partControl ?? control) };
}

// The question that has a part with this answer name, and the part, or null. An address of "Home" has the part "Home_Postcode".
function partOf(name: string, questions: Iterable<QuestionBehaviour>): { question: QuestionBehaviour; part: RowPart } | null {
  for (const question of questions) {
    if (!fold(name).startsWith(`${fold(question.name)}_`)) continue;
    const type = parseControlType(question.controlType);
    const part = rowParts({ formName: question.name, name: question.name, row: null, type, required: question.required, isColumn: question.parent !== null }, controlOf(type, question)).find((item) => item.part !== null && fold(item.name) === fold(name));
    if (part !== undefined) return { question, part };
  }
  return null;
}

// True for a value of the model for one whole question: no parts, no cover date, no failed form, and no lost value.
function isPlainConversion(issue: Extract<CheckedMapping["issues"][number], { kind: "unproven-conversion" }>): boolean {
  return issue.parts === undefined && issue.cover === undefined && issue.formFailed === undefined && issue.misread === undefined && !issue.notRestored;
}

type Pending = { key: string; name: string; shape: Omit<Shape, "control"> & { control: DecisionControl }; factIds: string[]; detail: DecisionDetail; clefAllowed: boolean };

// The decisions of a checked mapping, in issue order, then the invalid questions of Core's check.
export function resolveDecisions(
  checked: Pick<CheckedMapping, "answers" | "issues"> & Partial<Pick<CheckedMapping, "facts" | "cover">>,
  set: QuestionSet,
  quoteType: QuoteType,
  options: ResolveOptions = {},
): Decision[] {
  const behaviours = new Map<string, QuestionBehaviour>();
  for (const page of setBehaviour(set, quoteType).pages) {
    for (const question of page.questions) if (!behaviours.has(fold(question.name))) behaviours.set(fold(question.name), question);
  }
  const pending: Pending[] = [];
  // A name has one decision. The first issue that names it keeps it. A later issue of the same kind adds its facts and
  // targets. A later issue of another kind adds nothing, because the decision already fills the name.
  const named = new Map<string, Pending>();
  const add = (item: Pending) => {
    pending.push(item);
    named.set(fold(item.name), item);
    for (const part of item.shape.parts) if (!named.has(fold(part.name))) named.set(fold(part.name), item);
  };
  // The decision that already fills the name, or undefined. It takes the fact ids of a later issue of its kind.
  const earlierFor = (name: string, kind: DecisionKind, factIds: readonly string[]): Pending | "skip" | undefined => {
    const earlier = named.get(fold(name));
    if (earlier === undefined) return undefined;
    if (earlier.detail.kind === kind) for (const id of factIds) if (!earlier.factIds.includes(id)) earlier.factIds.push(id);
    return earlier.detail.kind === kind ? earlier : "skip";
  };

  const blocking = checked.issues.filter((issue) => issue.blocking);
  const declined = options.declined ?? new Set<string>();
  const factLabels = new Map((checked.facts ?? []).map((fact) => [fact.id, fact.label]));
  // Task 9aa: the questions of the answers that the person did not decline. Such an answer asks its question, so a
  // required decision of that question waits. After "Not this" the required decision shows.
  const pickNames = new Set<string>();
  for (const issue of blocking) {
    if (issue.kind !== "many-dispositions" || issue.picks === undefined || issue.factId === null) continue;
    for (const pick of issue.picks) if (pick.state !== "not-in-play" && !declined.has(pickKey(issue.factId, pick))) pickNames.add(fold(withoutRow(pick.formName ?? pick.name)));
  }
  for (const issue of blocking) {
    const factIds = issue.factId === null ? [] : [issue.factId];
    switch (issue.kind) {
      case "misfit": {
        // Task 9v: a tick reading that code cannot prove keeps the question's own control. The decision preselects the
        // model's value for the person's accept, with no Clef call.
        if (issue.reading === true) {
          if (earlierFor(issue.name, "misfit", factIds) !== undefined) break;
          add({ key: `misfit:${fold(issue.name)}`, name: issue.name, shape: shapeOf(issue.name, behaviours, false), factIds, detail: { kind: "misfit", value: issue.value, reading: true }, clefAllowed: false });
          break;
        }
        // A misfit beside a fitted answer of another fact is a conflict decision (review R1 of Task 9q).
        if (blocking.some((other) => other.kind === "conflict" && other.misfit === true && fold(other.name) === fold(issue.name))) break;
        if (earlierFor(issue.name, "misfit", factIds) !== undefined) break;
        // The part offers the options of the issue, which for a FileLookup come from its lookup. No options gives an
        // empty list, and the decision says that the question has no options.
        const values = blocking.flatMap((other) => (other.kind === "misfit" && fold(other.name) === fold(issue.name) ? [other.value] : []));
        const otherNo = checked.answers.some((answer) => fold(answer.name) === fold(issue.name) && fold(answer.value.trim()) === "NO");
        const offered = misfitOptions(values, issue.options, otherNo);
        // A tick box with an unclear text keeps its own control, with no Clef call.
        const asked = issue.asked === true ? { asked: true as const } : {};
        const natural = shapeOf(issue.name, behaviours, false);
        if (natural.control.kind === "tick") {
          add({ key: `misfit:${fold(issue.name)}`, name: issue.name, shape: natural, factIds, detail: { kind: "misfit", value: issue.value, ...asked }, clefAllowed: false });
          break;
        }
        const shape = shapeOf(issue.name, behaviours, false, { kind: "options", options: offered });
        const control: DecisionControl = offered.length === 0 ? { kind: "no-options" } : { kind: "options", options: offered };
        add({
          key: `misfit:${fold(issue.name)}`,
          name: issue.name,
          shape: { ...shape, control },
          factIds,
          detail: { kind: "misfit", value: issue.value, ...asked, ...(issue.derivation === undefined ? {} : { derivation: issue.derivation }) },
          // A long list gets no Clef call (Nic, 2026-11-27). Nor does a value of tick marks only: code and Clef cannot
          // tell which option the marked box stands for, so the person picks (Task 9t, sub-task 2).
          // Clef chooses for a value that fits no option, so it gets no value that fits one.
          clefAllowed: issue.asked !== true && !isLongList(issue.options) && !isTickMarks(issue.value),
        });
        break;
      }
      case "gate": {
        const earlier = earlierFor(issue.gate, "gate", factIds);
        if (earlier !== undefined) {
          if (earlier !== "skip" && earlier.detail.kind === "gate" && !earlier.detail.targets.some((target) => fold(target.name) === fold(issue.name))) {
            earlier.detail.targets.push({ name: issue.name, gateValue: issue.gateValue });
          }
          break;
        }
        add({
          key: `gate:${fold(issue.gate)}`,
          name: issue.gate,
          shape: shapeOf(issue.gate, behaviours, false),
          factIds,
          detail: { kind: "gate", targets: [{ name: issue.name, gateValue: issue.gateValue }] },
          clefAllowed: true,
        });
        break;
      }
      case "conflict": {
        if (issue.with === null) break;
        const ids = [issue.with, ...factIds];
        if (earlierFor(issue.name, "conflict", ids) !== undefined) break;
        add({ key: `conflict:${fold(issue.name)}`, name: issue.name, shape: shapeOf(issue.name, behaviours, false), factIds: ids, detail: { kind: "conflict", values: [] }, clefAllowed: false });
        break;
      }
      case "derive":
        if (earlierFor(issue.name, "derive", factIds) !== undefined) break;
        add({
          key: `derive:${fold(issue.name)}`,
          name: issue.name,
          shape: shapeOf(issue.name, behaviours, false),
          factIds,
          detail: { kind: "derive", value: issue.value, derivation: issue.derivation },
          clefAllowed: false,
        });
        break;
      case "sub-limit-value": {
        // Only a block of the "of which" check of two facts is a decision (Task 9w). Any other stays a fact with an issue.
        if (issue.ofWhich === undefined || earlierFor(issue.name, "of-which", factIds) !== undefined) break;
        const { value, whole, remainder } = issue.ofWhich;
        add({
          key: `of-which:${fold(issue.name)}`,
          name: issue.name,
          shape: shapeOf(issue.name, behaviours, false),
          factIds,
          detail: { kind: "of-which", value, whole, remainder },
          clefAllowed: false,
        });
        break;
      }
      case "unproven-conversion": {
        // Task 9l: the question's own control, with the model's value preselected for the person's accept. A cover date
        // has no question, so its decision takes a date.
        // A composite question is one decision with each part (review of Task 9l).
        // A value that code cannot prove beside a proved answer of another fact is a conflict decision.
        if (blocking.some((other) => other.kind === "conflict" && other.misfit === true && fold(other.name) === fold(issue.name))) break;
        if (earlierFor(issue.name, "conversion", factIds) !== undefined) break;
        const shape = shapeOf(issue.name, behaviours, issue.parts !== undefined, issue.cover === undefined ? undefined : { kind: "date" });
        const own = issue.cover === undefined ? shape : { ...shape, text: COVER_FIELD_LABELS[issue.cover], control: { kind: "date" as const } };
        const detail: DecisionDetail = {
          kind: "conversion",
          value: issue.value,
          conversion: issue.conversion,
          ...(issue.cover === undefined ? {} : { cover: issue.cover }),
          ...(issue.parts === undefined || issue.notRestored ? {} : { modelParts: issue.parts }),
          ...(issue.notRestored ? { notRestored: true as const } : {}),
          ...(issue.formFailed === undefined ? {} : { formFailed: issue.formFailed }),
          ...(issue.misread === undefined ? {} : { misread: issue.misread }),
        };
        add({ key: `conversion:${fold(issue.name)}`, name: issue.name, shape: own, factIds, detail, clefAllowed: false });
        break;
      }
      case "many-dispositions": {
        // Task 9aa: one decision for the fact. It fills no name of its own, so it is not in named.
        if (issue.picks === undefined || issue.factId === null) break;
        const factId = issue.factId;
        const picks = issue.picks.map((pick): DecisionPick => {
          const { options: offered, ...rest } = pick;
          const formName = pick.formName === null ? null : (behaviours.get(fold(pick.formName))?.name ?? pick.formName);
          const label = partOf(withoutRow(pick.name), behaviours.values())?.part.label;
          const own = formName === null ? null : (behaviours.get(fold(formName))?.text ?? null);
          const text = own === null || !label ? own : `${own}, ${label}`;
          let parts: RowPart[] = [];
          if (pick.state === "choose") parts = shapeOf(pick.name, behaviours, offered === undefined, offered === undefined ? undefined : { kind: "options", options: offered }).parts;
          return { ...rest, formName, key: pickKey(factId, pick), text, parts, done: null, given: [] };
        });
        pending.push({
          key: `answers:${factId}`,
          name: factLabels.get(factId) ?? factId,
          shape: { formName: null, text: null, controlType: null, control: { kind: "no-options" }, parts: picks.flatMap((pick) => pick.parts) },
          factIds,
          detail: { kind: "answers", picks },
          clefAllowed: false,
        });
        break;
      }
      case "required":
        if (pickNames.has(fold(withoutRow(issue.name)))) break;
        if (earlierFor(issue.name, "required", factIds) !== undefined) break;
        add({
          key: `required:${fold(issue.name)}`,
          name: issue.name,
          shape: shapeOf(issue.name, behaviours, true),
          factIds: [],
          detail: { kind: "required", inPlay: issue.inPlay },
          clefAllowed: false,
        });
        break;
      default:
        break;
    }
  }

  // Each fact whose value for the name waits for the person belongs to the decision of that name. A conflict issue names
  // two facts only, so a third fact stayed out of the decision, under "Facts with an issue" with no control (2026-12-31).
  for (const item of pending) {
    if (item.detail.kind !== "conflict") continue;
    for (const issue of blocking) {
      if ((issue.kind !== "misfit" && issue.kind !== "unproven-conversion") || issue.factId === null || fold(issue.name) !== fold(item.name)) continue;
      if (!item.factIds.includes(issue.factId)) item.factIds.push(issue.factId);
    }
  }

  // The values of each conflict, in fact order.
  for (const item of pending) {
    if (item.detail.kind !== "conflict") continue;
    const values: string[] = [];
    for (const answer of checked.answers) {
      if (fold(answer.name) === fold(item.name) && item.factIds.includes(answer.factId) && !values.includes(answer.value)) values.push(answer.value);
    }
    // A value that code cannot prove beside a proved answer of another fact (review of Task 9l): the values are the
    // proved answer, which left the body, and the model's value, in fact order. The person picks. A misfit keeps the
    // options of its question, so it gets no values here.
    const name = fold(item.name);
    const unproven = blocking.filter((issue) => issue.kind === "unproven-conversion" && issue.factId !== null && fold(issue.name) === name && item.factIds.includes(issue.factId));
    if (unproven.length > 0) {
      for (const id of item.factIds) {
        const own = unproven.find((issue) => issue.factId === id);
        const other = blocking.find((issue) => issue.kind === "conflict" && issue.misfit === true && issue.with === id && fold(issue.name) === name);
        const value = own?.kind === "unproven-conversion" ? own.value : other?.kind === "conflict" ? other.withValue : undefined;
        if (value !== undefined && value !== "" && !values.includes(value)) values.push(value);
      }
    }
    item.detail.values = values;
    // A text that says the opposite of the model's answer is a real conflict of the facts. With one value there is nothing to
    // choose, so the row offers every option of the question, as it does for a misfit.
    if (values.length === 1 && unproven.some((issue) => issue.kind === "unproven-conversion" && issue.yesNo === "opposite")) {
      item.detail.values = [];
      continue;
    }
    // Other facts that all give one value do not conflict. The value still has no proof, so the person accepts it.
    const first = unproven[0];
    const hasMisfit = blocking.some((issue) => issue.kind === "misfit" && fold(issue.name) === name);
    if (values.length === 1 && !hasMisfit && first?.kind === "unproven-conversion" && first.value === values[0] && isPlainConversion(first)) {
      item.key = `conversion:${name}`;
      item.detail = { kind: "conversion", value: first.value, conversion: first.conversion };
    }
  }

  if (options.dryRun?.status === "Invalid") {
    for (const question of options.dryRun.questions) {
      if (named.has(fold(question.name))) continue;
      add({
        key: `invalid:${fold(question.name)}`,
        name: question.name,
        shape: shapeOf(question.name, behaviours, true),
        factIds: [],
        detail: { kind: "invalid", coreMessage: question.message },
        clefAllowed: false,
      });
    }
  }

  // The facts with a blocking issue on the name or a part of a decision (Task 9ai).
  const issueFactsOf = (item: Pending): string[] => {
    const names = new Set([fold(item.name), ...item.shape.parts.map((part) => fold(part.name))]);
    const ids: string[] = [];
    for (const issue of blocking) {
      if (issue.factId === null || !("name" in issue) || !names.has(fold(issue.name)) || ids.includes(issue.factId)) continue;
      ids.push(issue.factId);
    }
    return ids;
  };
  const draft = options.draft ?? new Map();
  const needsAccept = options.derivedNeedsAccept ?? DERIVED_NEEDS_ACCEPT;
  const reference = referenceDate(checked, draft, behaviours, options.today ?? todayIso());
  const labels = optionLabels(set);
  const facts = new Map((checked.facts ?? []).map((fact) => [fact.id, fact]));
  return pending.map((item, index): Decision => {
    const { control } = item.shape;
    if (item.detail.kind === "answers") {
      const picks = item.detail.picks.map((pick) => pickDone(pick, draft, declined));
      return {
        key: item.key,
        number: index + 1,
        name: item.name,
        ...item.shape,
        control,
        factIds: item.factIds,
        clef: null,
        clefRefused: null,
        derived: null,
        derivedRefused: null,
        derivedStale: false,
        convention: null,
        closed: answersClosed(picks),
        message: ANSWERS_MESSAGE,
        kind: "answers",
        picks,
      };
    }
    const byCode = derivedOf(item, facts, reference, labels);
    const own = byCode.derived === null && item.detail.kind === "misfit" ? { ...byCode, derived: listedOf(control, options.listed?.get(listKey({ key: item.key, value: item.detail.value }))) } : byCode;
    const clef = item.clefAllowed && own.derived === null ? checkClef(control, options.clef?.get(item.key)) : { clef: null, clefRefused: null };
    let closed = closedOf(draft, item.shape.parts);
    // A cover date goes to the request only as yyyy-MM-dd, so any other answer keeps the decision open (review O5).
    if (item.detail.kind === "conversion" && item.detail.cover !== undefined && closed !== null && !closed.answers.every((answer) => isCalendarIso(answer.value))) closed = null;
    const derivedStale = isStale(closed, own);
    if (derivedStale) closed = null;
    // With no accept needed, the derived value closes the decision (DERIVED_NEEDS_ACCEPT).
    // A value of the fact that code offers for a model's value that failed a form check always waits (Task 9ai).
    if (closed === null && own.derived !== null && own.derived.by === undefined && item.detail.kind !== "conversion" && !needsAccept && item.shape.parts.length === 1) {
      closed = { source: "derived", answers: [{ name: item.shape.parts[0]!.name, value: own.derived.value }] };
    }
    const convention = conventionFor(
      { kind: item.detail.kind, name: item.name, parts: item.shape.parts, control },
      { derived: own.derived, clef: clef.clef },
      { conventions: options.conventions, answers: checked.answers, defaults: options.defaults, draft },
    );
    const issueFacts = item.detail.kind === "required" || item.detail.kind === "invalid" ? issueFactsOf(item) : [];
    return {
      key: item.key,
      number: index + 1,
      name: item.name,
      ...item.shape,
      control,
      factIds: item.factIds,
      ...(issueFacts.length === 0 ? {} : { issueFacts }),
      ...clef,
      ...own,
      derivedStale,
      convention,
      closed,
      message: messageOf(item.detail, control),
      ...item.detail,
    };
  });
}

// True when the draft closes the decision with an accepted derived value, and code now works out another value or
// none. Only an answer with the source "derived" can go stale. The person's answer always wins.
function isStale(closed: Closed | null, own: Pick<Decision, "derived" | "derivedRefused">): boolean {
  if (closed?.source !== "derived" || (own.derived === null && own.derivedRefused === null)) return false;
  return own.derived === null || closed.answers.some((answer) => fold(answer.value) !== fold(own.derived!.value));
}

// The date that a derived value counts to: the draft's answer to the InceptionDate question, else a mapped answer to
// it, else the cover inception date, else today (Nic, 2026-11-27).
function referenceDate(
  checked: Pick<CheckedMapping, "answers"> & Partial<Pick<CheckedMapping, "cover">>,
  draft: QuoteDraft,
  behaviours: ReadonlyMap<string, QuestionBehaviour>,
  today: string,
): ReferenceDate {
  const names = new Set([...behaviours.values()].filter((item) => parseControlType(item.controlType) === "InceptionDate").map((item) => fold(item.name)));
  for (const [name, answer] of draft) if (names.has(fold(name)) && isCalendarIso(answer.value)) return { date: answer.value, source: "inception" };
  for (const answer of checked.answers) if (names.has(fold(answer.name)) && isCalendarIso(answer.value)) return { date: answer.value, source: "inception" };
  const cover = checked.cover?.inceptionDate?.value;
  if (cover !== undefined && isCalendarIso(cover)) return { date: cover, source: "inception" };
  return { date: today, source: "today" };
}

// The options of a decision with their labels, for a match by label.
function labelledOptions(item: Pending, options: readonly string[], labels: ReadonlyMap<string, ReadonlyMap<string, string>>): { value: string; label: string }[] {
  const own = item.shape.formName === null ? undefined : labels.get(fold(item.shape.formName));
  return options.map((value) => ({ value, label: own?.get(value) ?? value }));
}

// 0 years at a previous address from two facts with the same year (Task 9t, sub-task 1). It applies to a misfit, a
// derive, or a required decision of a question that isPreviousAddressQuestion names, with options or a number control
// and one part. Null when the decision is not such a decision. When code proves no 0, a misfit or a derive with a
// calculation keeps the refusal previous-address, and any other decision gets no note.
function previousAddressOf(
  item: Pending,
  facts: ReadonlyMap<string, YearFact>,
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>,
): Pick<Decision, "derived" | "derivedRefused"> | null {
  const { detail, shape } = item;
  if (detail.kind !== "misfit" && detail.kind !== "derive" && detail.kind !== "required") return null;
  // Review R1 of Task 9t: the question must also ask a count of years.
  if (!isPreviousAddressQuestion(shape.text) || !asksYearCount(shape.text) || shape.parts.length !== 1) return null;
  const control = shape.control;
  let options: { value: string; label: string }[] | null = null;
  if (control.kind === "options") options = labelledOptions(item, control.options, labels);
  else if (!isNumberControl(shape.controlType)) return null;
  const result = previousAddressYears({ facts: [...facts.values()], factIds: item.factIds, options });
  if (result.ok) return { derived: { value: result.value, computed: result.computed, note: result.note, preselected: true }, derivedRefused: null };
  const calculation = detail.kind !== "required" && detail.derivation !== undefined;
  // A refusal of the options comes only after the proof of the two years, so the person sees it.
  if (result.reason !== "previous-address") return { derived: null, derivedRefused: result.reason };
  return calculation ? { derived: null, derivedRefused: "previous-address" } : { derived: null, derivedRefused: null };
}

// The derived value of a decision with a calculation, from the value and the quote of its first fact. A misfit
// matches the options of its control by their labels. A derive decision gives the number.
function derivedOf(
  item: Pending,
  facts: ReadonlyMap<string, YearFact>,
  reference: ReferenceDate,
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>,
): Pick<Decision, "derived" | "derivedRefused"> {
  // Task 9v: the model's value of a tick reading that code cannot prove, for the person's accept.
  if (item.detail.kind === "misfit" && item.detail.reading === true) {
    return { derived: { value: item.detail.value, computed: null, note: TICK_READING_NOTE, preselected: true, by: "model" }, derivedRefused: null };
  }
  // Task 9l: the model's value of a conversion that code cannot prove, for the person's accept.
  // Task 9ai: a value of the fact that code offers, because the model's value failed the form check.
  if (item.detail.kind === "conversion" && item.detail.formFailed !== undefined) {
    const { value, formFailed, conversion } = item.detail;
    return { derived: { value, computed: null, note: formOfferNote(formFailed, conversion), preselected: true }, derivedRefused: null };
  }
  if (item.detail.kind === "conversion" && item.detail.notRestored) return { derived: null, derivedRefused: null };
  // The quote does not state the model's number or date. by keeps the value out of the accept of all values that code
  // worked out, because the person must look at each one.
  if (item.detail.kind === "conversion" && item.detail.misread !== undefined) {
    const { value, misread } = item.detail;
    return { derived: { value, computed: null, note: misreadText(value, misread), preselected: true, by: "model" }, derivedRefused: null };
  }
  if (item.detail.kind === "conversion") {
    const { value, conversion, modelParts: parts } = item.detail;
    return { derived: { value, computed: null, note: conversion === "" ? "The submission limits this answer." : `The model's conversion: ${conversion}`, preselected: true, by: "model", ...(parts === undefined ? {} : { parts }) }, derivedRefused: null };
  }
  const previous = previousAddressOf(item, facts, labels);
  if (previous !== null) return previous;
  const { detail } = item;
  const none = { derived: null, derivedRefused: null };
  if (detail.kind === "of-which") return ofWhichOf(detail, facts, item.shape.parts.length);
  if ((detail.kind !== "misfit" && detail.kind !== "derive") || detail.derivation === undefined) return none;
  const fact = facts.get(item.factIds[0] ?? "");
  if (fact === undefined) return none;
  if (detail.derivation === "date") {
    // Two facts that ask for one date can say different things, so the person enters the date.
    const offer = item.factIds.length === 1 ? proposedDate({ value: detail.value, quote: fact.quote, reference }) : null;
    // by: the date is an offer, so the person looks at each one, and "accept all" skips it.
    return offer === null ? none : { derived: { value: offer.value, computed: null, note: offer.note, preselected: true, by: "model" }, derivedRefused: null };
  }
  let options: { value: string; label: string }[] | null = null;
  if (detail.kind === "misfit") {
    if (item.shape.control.kind !== "options") return { derived: null, derivedRefused: "options-unparsed" };
    options = labelledOptions(item, item.shape.control.options, labels);
  }
  const result = derive({ derivation: detail.derivation, value: detail.value, quote: fact.quote, reference, options, yearQuestion: isYearQuestion(item.shape.text), previousAddress: isPreviousAddressQuestion(item.shape.text) });
  if (!result.ok) return { derived: null, derivedRefused: result.reason };
  return { derived: { value: result.value, computed: result.computed, note: result.note, preselected: true }, derivedRefused: null };
}

// The note of a value of the fact that code offers for a model's value that failed a form check (Task 9ai). The
// model's conversion, when it gave one, shows what the model meant (review O1).
function formOfferNote({ value, form, proof }: FormFailed, conversion: string): string {
  const need = form === "number" ? "a plain number" : "a date as yyyy-MM-dd";
  const model = conversion.trim() === "" ? "" : ` The model's conversion: ${conversion}`;
  return `The model's value ${value} is not ${need}. Code offers the value of the fact.${proof === null ? "" : ` ${proof}`}${model}`;
}

// The whole less the "of which" part that code offers on a blocked answer (Task 9w). The value is preselected, and goes
// to the draft only when the person accepts it. The amounts come from the submission (check-mapping.ts, offerOf).
function ofWhichOf(detail: Extract<DecisionDetail, { kind: "of-which" }>, facts: ReadonlyMap<string, YearFact>, parts: number): Pick<Decision, "derived" | "derivedRefused"> {
  const { remainder } = detail;
  const fact = remainder === null ? undefined : facts.get(remainder.partFactId);
  if (remainder === null || fact === undefined || parts !== 1) return { derived: null, derivedRefused: null };
  const shown = remainder.whole.includes(",") ? grouped(remainder.value) : remainder.value;
  const proof = remainder.proven ? "Code proved the layout from the submission, so accept it or enter another value." : "Code could not prove the layout, so accept it or enter another value.";
  const note = `${remainder.whole} less the "of which" part ${remainder.part} (${fact.label}, line ${remainder.line}) = ${shown}. ${proof}`;
  return { derived: { value: remainder.value, computed: Number(remainder.value), note, preselected: true }, derivedRefused: null };
}

// A number in plain digits with thousands commas, as the submission writes the whole.
function grouped(value: string): string {
  const [whole, fraction] = value.split(".");
  const digits = whole!.replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  return fraction === undefined ? digits : `${digits}.${fraction}`;
}

// The key of an answer of an "answers" decision (Task 9aa): the fact, the answer name, and the model's value.
export function pickKey(factId: string, pick: Pick<AnswerPick, "name" | "value">): string {
  return `${factId}|${fold(pick.name)}|${pick.value}`;
}

// The names that an answer of an "answers" decision fills: the answers of an offer, or the parts of the control.
function pickNamesOf(pick: Pick<DecisionPick, "state" | "answers" | "parts">): string[] {
  return pick.state === "choose" ? pick.parts.map((part) => part.name) : pick.answers.map((answer) => answer.name);
}

// The state of an answer from the draft and the declines (Task 9aa). An answer in the draft wins over a decline.
function pickDone(pick: DecisionPick, draft: QuoteDraft, declined: ReadonlySet<string>): DecisionPick {
  let accepted: Closed | null = null;
  if (pick.state === "choose") accepted = closedOf(draft, pick.parts);
  else if (pick.answers.length > 0) {
    // An empty answer of an offer is a tick box that is not ticked.
    const parts: RowPart[] = pick.answers.map((answer) =>
      answer.value === NOT_TICKED
        ? { name: answer.name, part: null, label: null, required: false, control: { kind: "tick" } }
        : { name: answer.name, part: null, label: null, required: true, control: { kind: "text", multiline: false } },
    );
    accepted = closedOf(draft, parts);
  }
  if (accepted !== null) return { ...pick, done: "accepted", given: accepted.answers };
  return { ...pick, done: declined.has(pick.key) ? "declined" : null, given: [] };
}

// An "answers" decision closes when each answer that is not "not in play" is accepted or declined. The answers of the
// close are the accepted answers. The person gave each of them (Task 9aa).
function answersClosed(picks: readonly DecisionPick[]): Closed | null {
  if (picks.some((pick) => pick.state !== "not-in-play" && pick.done === null)) return null;
  return { source: "person", answers: picks.flatMap((pick) => pick.given) };
}

// Accept one answer of an "answers" decision (Task 9aa). Each answer goes into the draft with the source "person". Only
// an answer of the state "offer" whose question is in play can be accepted.
export function acceptPick(draft: QuoteDraft, decision: Decision, key: string): CloseResult {
  if (decision.kind !== "answers") return { ok: false, reason: "unknown-part" };
  const pick = decision.picks.find((item) => item.key === key);
  if (pick === undefined) return { ok: false, reason: "unknown-part" };
  if (pick.state !== "offer" || pick.answers.length === 0) return { ok: false, reason: "not-acceptable" };
  let next = draft;
  for (const answer of pick.answers) next = setAnswer(next, answer.name, answer.value, "person");
  return { ok: true, draft: next };
}

// "Accept all": each open answer of the decision that can be accepted (Task 9aa).
export function acceptAllPicks(draft: QuoteDraft, decision: Decision): CloseResult {
  if (decision.kind !== "answers") return { ok: false, reason: "unknown-part" };
  let next = draft;
  for (const pick of decision.picks) {
    if (pick.done !== null) continue;
    const result = acceptPick(next, decision, pick.key);
    if (result.ok) next = result.draft;
  }
  return { ok: true, draft: next };
}

// Take back the accept of one answer (Task 9aa): its names leave the draft.
export function undoPick(draft: QuoteDraft, decision: Decision, key: string): CloseResult {
  if (decision.kind !== "answers") return { ok: false, reason: "unknown-part" };
  const pick = decision.picks.find((item) => item.key === key);
  if (pick === undefined) return { ok: false, reason: "unknown-part" };
  const names = new Set(pickNamesOf(pick).map(fold));
  return { ok: true, draft: new Map([...draft].filter(([name]) => !names.has(fold(name)))) };
}

// The draft with name set to the answer. An entry whose name differs only in case leaves, so the name goes out once.
function setAnswer(draft: QuoteDraft, name: string, value: string, source: ClosedBy): QuoteDraft {
  const next = new Map(draft);
  for (const key of draft.keys()) if (fold(key) === fold(name)) next.delete(key);
  next.set(name, { value, source });
  return next;
}

// Accept Clef's option. The answer goes into the draft with the source "clef". The person's answer always wins, so
// code refuses when the person closed the decision, or when the draft holds the person's answer for the part.
export function acceptClef(draft: QuoteDraft, decision: Decision): CloseResult {
  if (decision.clef === null || decision.parts.length !== 1) return { ok: false, reason: "no-clef" };
  if (decision.closed?.source === "person" || draftAnswer(draft, decision.parts[0].name)?.source === "person") return { ok: false, reason: "closed-by-person" };
  return { ok: true, draft: setAnswer(draft, decision.parts[0].name, decision.clef.option, "clef") };
}

// Accept the scheme convention (Task 9u). The answer goes into the draft with the source "convention". The person's
// answer always wins, as for acceptClef.
export function acceptConvention(draft: QuoteDraft, decision: Decision): CloseResult {
  if (decision.convention === null || decision.parts.length !== 1) return { ok: false, reason: "no-convention" };
  if (decision.closed?.source === "person" || draftAnswer(draft, decision.parts[0].name)?.source === "person") return { ok: false, reason: "closed-by-person" };
  return { ok: true, draft: setAnswer(draft, decision.parts[0].name, decision.convention.value, "convention") };
}

// Accept the value that code derived. The answer goes into the draft with the source "derived". The person's answer
// always wins, as for acceptClef.
export function acceptDerived(draft: QuoteDraft, decision: Decision): CloseResult {
  // The model's values of the parts of a composite question go in as the person's answers (review of Task 9l). A part
  // that already holds an answer of the person keeps it (re-review).
  if (decision.derived?.parts !== undefined) {
    if (decision.closed?.source === "person") return { ok: false, reason: "closed-by-person" };
    let next = draft;
    for (const part of decision.derived.parts) {
      const own = draftAnswer(draft, part.name);
      if (own?.source === "person" && own.value.trim() !== "") continue;
      next = setAnswer(next, part.name, part.value, "person");
    }
    return { ok: true, draft: next };
  }
  if (decision.derived === null || decision.parts.length !== 1) return { ok: false, reason: "no-derived" };
  if (decision.closed?.source === "person" || draftAnswer(draft, decision.parts[0].name)?.source === "person") return { ok: false, reason: "closed-by-person" };
  // A value or a suggestion of the model is the person's answer once the person accepts it (Task 9v, slice 13 Task 49).
  return { ok: true, draft: setAnswer(draft, decision.parts[0].name, decision.derived.value, decision.derived.by === undefined ? "derived" : "person") };
}

// The person's answer to a decision, or to one part of it. It replaces any answer of Clef. part names the answer name
// of a part, and a decision with more than one part needs it. A choice keeps the list's own value of the option.
export function answerDecision(draft: QuoteDraft, decision: Decision, value: string, part?: string): CloseResult {
  const target = part === undefined ? (decision.parts.length === 1 ? decision.parts[0] : undefined) : decision.parts.find((item) => fold(item.name) === fold(part));
  if (target === undefined) return { ok: false, reason: "unknown-part" };
  if (decision.control.kind === "no-options") return { ok: false, reason: "no-options" };
  // Each part has its own control. Only a Title part of a contact name, or a plain choice, has options.
  const { control } = target;
  if (value.trim() === "" && control.kind !== "tick") return { ok: false, reason: "empty" };
  let sent = value;
  if (control.kind === "options") {
    const option = control.options.find((item) => fold(item) === fold(value));
    if (option === undefined) return { ok: false, reason: "not-an-option" };
    sent = option;
  }
  if (control.kind === "tick" && value !== TICKED && value !== NOT_TICKED) return { ok: false, reason: "not-an-option" };
  // A copy, such as the email confirmation, gets the same value. The person does not type it.
  let next = setAnswer(draft, target.name, sent, "person");
  for (const copy of target.copies ?? []) next = setAnswer(next, copy, sent, "person");
  return { ok: true, draft: next };
}
