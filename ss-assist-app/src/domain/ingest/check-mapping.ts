import { compositeSuffixes, DATE_QUESTION_TYPES, DATE_TYPES, NUMBER_QUESTION_TYPES, parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { hasAmount, hasMoneyAmount, isAmountOf, isSplitValue, isTokenOf, namesPart, needsSubLimit, ofWhichFollows, ofWhichRemainder, misreadValue, provenConversion, provenSplit, areTokensInOrder, splitPart, subLimitAcross, subLimitOf, wholeAmountAt, type ProofKind, type SubLimit } from "./conversions";
import { asksForClaims, listedClaim } from "./claims-answer";
import { NO_FULL_DATE, todayIso, type CodeDerivation, type Derivation } from "./derived";
import { isPlainTick, tickAnswer, unsureYesNo, type UnsureYesNo } from "./tick-box";
import { isTickMarks, needsTickProof, proveTickReading } from "./tick-column";
import { COVER_FIELDS, foldWhiteSpace, quoteLocator, quoteMatcher, quotePieces, type CoverField, type Destination, type Disposition, type Fact, type Mapping, type MappedValue, type PieceSpan } from "./facts";
import { foldedAnswers, questionsInPlay, type InPlayQuestion } from "./in-play";
import { foldOption } from "./long-lists";
import { upper } from "./rule-match";
import { quoteScope, setBehaviour, type QuestionBehaviour, type QuoteScope, type QuoteType, type ScopedQuestion } from "./set-behaviour";

// The checks of the evidence contract. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence
// contract". Each issue names its fact id, or null for an issue of the set, and says whether it blocks Confirm.
// Source: ../SchemeServe.Core. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs. RES is
// SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs. CRCS is SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs.

export type CheckOptions = {
  // The defaults of the body, as quoteAnswers gives them. They count for the triggers and the required check.
  defaults?: Readonly<Record<string, string>>;
  // The answers of the person. They count as answers of the submission.
  answers?: Readonly<Record<string, string>>;
  // The options of each data lookup that the browser read, by lookup id.
  lookups?: ReadonlyMap<string, readonly string[]>;
  // The scheme's PostcodeRegex setting, when it has one (VD:38-53).
  postcodeRegex?: string;
  // The time that the date tokens of a trigger stand for.
  now?: Date;
};

// One proposed answer of a fact with more than one disposition that code cannot prove (Task 9aa). name is the answer
// name of the question, or the destination label when the set has no such question. formName is the question, or null.
// value is the model's value as text. answers are the answers that an accept sends, as the check gives them.
// state: "offer" can be accepted. "choose" needs the question's own control, with options for a value that fits no
// option. "not-in-play" is a question that Core's check does not ask for these answers. "blocked" has no question, so
// the person can only decline it. issue is the fixed text of the issue of the answer, or null.
export type AnswerPick = {
  name: string;
  formName: string | null;
  value: string;
  conversion: string | null;
  answers: { name: string; value: string }[];
  state: "offer" | "choose" | "not-in-play" | "blocked";
  issue: string | null;
  options?: string[];
};

// The text of an answer that goes to a cover date of the request (Task 9aa). The decision cannot send it.
export const PICK_COVER_TEXT = "The value goes to a cover date. Assist takes a cover date only from a fact with one answer.";

// One answer that a mapped fact gives, with the name that the body sends.
export type MappedAnswer = { factId: string; name: string; value: string };

// The first answer of each name, with no regard to case, in order. The body sends the first of two facts that
// conflict until the person picks one (useIngest, sendDraft).
export function firstAnswers<T extends { name: string }>(answers: readonly T[]): T[] {
  const seen = new Set<string>();
  return answers.filter((answer) => {
    const key = fold(answer.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// An issue before code adds its message.
type Draft = { factId: string | null; blocking: boolean } & IssueDetail;

// The message is fixed text for its kind. It holds no id, value, name, or model text (docs/coding-standards.md,
// "Error Handling"). The fields of the issue hold those.
export type MappingIssue = Draft & { message: string };

export type IssueDetail =
  (
    | { kind: "quote-not-found" }
    | { kind: "unknown-fact" }
    | { kind: "no-disposition" }
    // picks is present when every disposition of the fact is mapped (Task 9aa). resolve.ts then makes one "answers"
    // decision of it, and no answer of the fact goes to the body until the person accepts it.
    | { kind: "many-dispositions"; picks?: AnswerPick[] }
    | { kind: "unresolved"; state: "not mapped" | "needs clarification" }
    | { kind: "bad-replacement" }
    | { kind: "unknown-destination"; name: string }
    | { kind: "not-for-quote-type"; name: string }
    | { kind: "bad-value"; name: string }
    | { kind: "missing-conversion"; name: string }
    // A value that differs from its fact, with a conversion of the model that code cannot prove (Task 9l). value and
    // conversion are the model's. resolve.ts makes a decision of it, with the value preselected for the person's accept.
    // A cover date has the name coverAnswerName(field). parts holds each part of a composite question (review of Task 9l).
    // formFailed is present when the model's value failed the number or date form check of a whole question, and code
    // proved a value of the fact that passes it (Task 9ai). value is then that value of code. formFailed.value is the
    // model's value, and proof is the conversion text of code, or null when value is the fact value itself.
    // notRestored: code could not put the real value back in an answer from a clean copy (slice 13 Task 44). value is "".
    // yesNo is the reason of unsureYesNo, for a yes or no that the fact does not clearly say (tick-box.ts).
    | { kind: "unproven-conversion"; name: string; value: string; conversion: string; yesNo?: UnsureYesNo; notRestored?: true; cover?: CoverField; parts?: { name: string; value: string }[]; formFailed?: FormFailed; misread?: Misread }
    // The value of a part of a split is not the part that its conversion names (review of T9e).
    | { kind: "split-value"; name: string }
    // A number value of a fact with "of which" that is no amount of the fact, and that code cannot prove as an amount
    // less its "of which" part (review R3 of Task 9k).
    // whole is true when the value is the whole amount of a fact that an "of which" part follows (review O2 of Task 9r).
    // ofWhich is present when the "of which" check of two facts blocks the answer (Task 9w). resolve.ts then makes a
    // decision of it.
    | { kind: "sub-limit-value"; name: string; whole?: true; ofWhich?: OfWhichBlock }
    // A value that joins names with t/a, t/as, or trading as, that is not the fact value, and that code cannot prove as
    // the join of the proposer name and the trading name (Task 9n, sub-task 3).
    // value is the model's value that failed the check (Task 9ai). The review shows it beside the fixed message.
    | { kind: "join-value"; name: string; value?: string }
    // derivation names the calculation that code makes from the value before an option fits (T9f). reading is true
    // for a mapped value of a tick box whose column code cannot prove (Task 9v). value is then the model's value, which
    // the decision preselects for the person's accept, and options is empty.
    | { kind: "misfit"; name: string; value: string; options: string[]; derivation?: Derivation; reading?: true; asked?: true }
    // A number question that takes a value only after a calculation that code makes from the fact value (T9f).
    | { kind: "derive"; name: string; value: string; derivation: CodeDerivation }
    | { kind: "lookup-not-read"; name: string; lookupId: string }
    // value is the value that failed the check (Task 9ai). The review shows it beside the fixed message.
    | { kind: "bad-form"; name: string; form: "date" | "number" | "postcode"; value: string }
    | { kind: "postcode-form-unreadable"; name: string; pattern: string }
    // with is the other fact, or null for the person's answer. misfit is true when the fact has a misfit on the name and
    // the other fact a fitted answer (review R1 of Task 9q).
    // withValue is the value of the other fact that left the body beside a misfit or an unproven value (Task 9l).
    | { kind: "conflict"; name: string; with: string | null; misfit?: true; withValue?: string }
    | { kind: "not-in-play"; name: string }
    | { kind: "in-play-unknown"; name: string }
    | { kind: "gate"; name: string; gate: string; gateValue: string }
    | { kind: "required"; name: string; inPlay: true | "unknown" }
  );

// The model's value that failed the number or date form check of a whole question (Task 9ai).
export type FormFailed = { value: string; form: "number" | "date"; proof: string | null };

// A number or a date of the model that the quote of its fact does not state. value is what the model read. The issue then
// offers the value that the quote states, when it states exactly one.
export type Misread = { value: string; offered: boolean };

// The text of a misread value. value is the value that the issue offers.
export function misreadText(value: string, misread: Misread): string {
  return misread.offered
    ? `The submission says ${value}, but the model read ${misread.value}. Accept the value of the submission, or enter another.`
    : `The model gave ${misread.value}, but code did not find it in the quote. Check the submission, then accept the value or enter another.`;
}

// The text for a pick of a fact with more than one answer. A pick has no accept for the value of the submission.
function misreadPickText(value: string, misread: Misread): string {
  return misread.offered ? `The submission says ${value}, but the model read ${misread.value}. Enter the value.` : `The model gave ${misread.value}, but code did not find it in the quote. Check the submission, then enter the value.`;
}

// The message of a value of the fact that code offers in place of a model's value that failed a form check (Task 9ai).
export const FORM_OFFER_MESSAGE = "The model's value does not have the form that the question needs. Accept the value of the fact, or enter another.";

// The message of an answer that came from a clean copy, when code could not put the real value back (slice 13 Task 44).
export const NOT_RESTORED_MESSAGE = "The model read a clean copy. Assist could not put the real value of this answer back. Read the original text, and enter the answer.";

export type CheckedMapping = {
  // The facts whose quote is in the submission.
  facts: Fact[];
  // The dispositions of those facts. Code fills the conversion of a split that it proves, and a value that fits no
  // option becomes "needs clarification" with its destination.
  dispositions: Disposition[];
  // The answers that the mapped facts give, in disposition order. A disposition with a blocking issue gives none.
  answers: MappedAnswer[];
  // A cover date that no question of the set asks. It goes in the request field, not in the answers.
  cover: Partial<Record<CoverField, { factId: string; value: string }>>;
  issues: MappingIssue[];
};

// Core checks the options of a DropDown and a Radio (VD:338-341). The spec adds a FileLookup, whose options come from
// its data lookup.
const CHOICE_TYPES: readonly ControlType[] = ["DropDown", "Radio", "FileLookup"];

// True when the control type is a number type that the body sends as a plain number (Task 9r, the review note of a gate
// Yes with no amount question).
export function isNumberControl(controlType: string | null): boolean {
  const type = parseControlType(controlType);
  return type !== null && NUMBER_QUESTION_TYPES.includes(type);
}

// The note of a tick reading that code cannot prove (Task 9v).
export const TICK_READING_NOTE = "Code cannot prove which column the marked box stands for.";

// The note of a text for a tick box that is not a clear yes or no.
export const UNCLEAR_TICK_NOTE = "The value does not say clearly whether the box is ticked. Choose Ticked or Not ticked.";

// The state of a value that code cannot prove (Task 9l). The decision row and an answer of an "answers" decision show it.
export const UNPROVEN_NOTE = "Value from the model. Not accepted yet.";

// The note of a fact whose value fits an option, while the model asks if it answers the question (2026-12-31).
export const ASKED_NOTE = "The model is not sure that this fact answers the question. Pick the answer.";

// The draft name of a cover date that waits for the person's accept (Task 9l). The space keeps it apart from any form
// name. The answer never goes to the body: checkMapping reads it into the cover field of the request.
export function coverAnswerName(field: CoverField): string {
  return `Cover ${field}`;
}

// The draft without the answers of cover dates of Task 9l (review O6). They go to the request field, never to the body.
export function withoutCoverAnswers<T>(draft: ReadonlyMap<string, T>): Map<string, T> {
  const covers = new Set(COVER_FIELDS.map((field) => fold(coverAnswerName(field))));
  return new Map([...draft].filter(([name]) => !covers.has(fold(name))));
}

// The Yes or No types. Their value keeps its own checks, as a choice does (Task 9l).
const YES_NO_TYPES: readonly ControlType[] = ["YesNo", "YesNoDropDown", "CheckBox"];

// isTickMarks lives in tick-column.ts with the proof of the column of a tick box (Task 9v).
export { isTickMarks };

// Core checks the Postcode part of these types (VD:334-338, VD:375-405).
const POSTCODE_TYPES: readonly ControlType[] = ["Address", "Client.Address"];

// The default postcode form (VD:27), which Core compiles with IgnoreCase (VD:386).
const DEFAULT_POSTCODE = "^(([a-z]{1,2}[0-9][0-9a-z]{0,1} {0,1}[0-9][a-z]{2})|(bfpo [0-9]{1,3}|eire|ire|ireland))$";

// The parts that Core's required check reads for a composite type (VD:685-718). Any other type uses its own name.
const REQUIRED_PARTS: Partial<Record<ControlType, readonly string[]>> = {
  Address: ["AddressLine1", "Postcode"],
  "Client.Address": ["AddressLine1", "Postcode"],
  AddressNoPostCode: ["AddressLine1"],
  "Client.AddressNoPostCode": ["AddressLine1"],
  DvlaLookup: ["Registration"],
  EmployersReferenceNumber: ["taxOfficeNumber", "employersReferenceNumber"],
  "Client.ContactName": ["Title", "Firstname", "Surname"],
  "Standard.ContactName": ["Title", "Firstname", "Surname"],
  "Client.Email": ["Email"],
  "Client.EmailAndPassword": ["Email", "Password"],
};

// The form of a date that the body sends: yyyy-MM-dd, because the check reads a date with the invariant culture
// (RES:192-196).
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// The plain form of a number. Core reads a number with NumberStyles.Any and the invariant culture (RES:380-384). This
// form reads the same in every culture, so the body sends only it. A value in another form needs a conversion.
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

const ROW = "_Row#";

function fold(name: string): string {
  return upper(name);
}

function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (match === null) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year > 0 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Where a destination goes in the set. owner is the name that questionsInPlay gives: the question or column name,
// with the row suffix of a cell.
type Target = {
  scoped: ScopedQuestion;
  owner: string;
  row: string | null;
  part: string | null;
  // The name of the destination for an issue.
  label: string;
};

type Resolved = { ok: true; target: Target } | { ok: true; cover: CoverField } | { ok: false; kind: "unknown-destination" | "not-for-quote-type"; name: string };

function destinationLabel(destination: Destination): string {
  switch (destination.kind) {
    case "question":
      return destination.name;
    case "part":
      return `${destination.name}_${destination.part}`;
    case "cell":
      return `${destination.table}_${destination.column}${destination.part ? `_${destination.part}` : ""}${ROW}${destination.row}`;
    case "client":
      return `Client.${destination.type}${destination.part ? ` ${destination.part}` : ""}`;
    case "cover":
      return destination.field;
  }
}

class Resolver {
  private readonly scoped: ScopedQuestion[];
  private readonly setNames = new Set<string>();
  private readonly setTypes = new Set<string>();

  constructor(set: QuestionSet, quoteType: QuoteType) {
    this.scoped = quoteScope(set, quoteType).questions;
    for (const page of set.questionPages) {
      for (const question of page.questions) {
        if (question.formName === null) continue;
        this.setNames.add(fold(question.formName));
        if (question.controlType !== null) this.setTypes.add(question.controlType);
        for (const column of question.columns) {
          if (column.formName !== null) this.setNames.add(fold(`${question.formName}_${column.formName}`));
        }
      }
    }
  }

  resolve(destination: Destination): Resolved {
    const label = destinationLabel(destination);
    switch (destination.kind) {
      case "question":
        return this.byName(destination.name, null, null, label);
      case "part":
        return this.byName(destination.name, null, destination.part, label);
      case "cell":
        return this.byName(`${destination.table}_${destination.column}`, destination, destination.part ?? null, label);
      case "client":
        return this.byType(`Client.${destination.type}`, destination.part ?? null, label);
      case "cover": {
        const type = destination.field === "inceptionDate" ? "InceptionDate" : "ExpiryDate";
        const found = this.scoped.find((scoped) => scoped.parent === null && parseControlType(scoped.controlType) === type);
        return found === undefined ? { ok: true, cover: destination.field } : this.target(found, null, null, label);
      }
    }
  }

  private byName(name: string, cell: { table: string; row: number } | null, part: string | null, label: string): Resolved {
    const found = this.scoped.find(
      (scoped) => fold(scoped.name) === fold(name) && (cell === null ? scoped.parent === null : scoped.parent !== null && fold(scoped.parent) === fold(cell.table)),
    );
    if (found === undefined) {
      if (this.setNames.has(fold(name))) {
        return { ok: false, kind: "not-for-quote-type", name: label };
      }
      return { ok: false, kind: "unknown-destination", name: label };
    }
    return this.target(found, cell === null ? null : `${ROW}${cell.row}`, part, label);
  }

  private byType(type: string, part: string | null, label: string): Resolved {
    const found = this.scoped.find((scoped) => scoped.parent === null && scoped.controlType !== null && fold(scoped.controlType) === fold(type));
    if (found === undefined) {
      const kind = this.setTypes.has(type) ? "not-for-quote-type" : "unknown-destination";
      return { ok: false, kind, name: label };
    }
    return this.target(found, null, part, label);
  }

  private target(scoped: ScopedQuestion, row: string | null, part: string | null, label: string): Resolved {
    let suffix: string | null = null;
    if (part !== null) {
      suffix = compositeSuffixes(scoped.controlType).find((name) => fold(name) === fold(part)) ?? null;
      if (suffix === null) return { ok: false, kind: "unknown-destination", name: label };
    }
    return { ok: true, target: { scoped, owner: scoped.name + (row ?? ""), row, part: suffix, label } };
  }
}

// The body name of a part of the target. A part of a cell goes before the row (CRCS:1403-1412, CRCS:2109-2150).
function partName(target: Target, part: string | null): string {
  return `${target.scoped.name}${part === null ? "" : `_${part}`}${target.row ?? ""}`;
}

type Outcome = { answers: MappedAnswer[]; disposition: Disposition; issue: Draft | null };

type Context = {
  behaviour: Map<string, QuestionBehaviour>;
  options: CheckOptions;
  // False when the fact needs the proof of the column of its tick box, and code cannot prove it (Task 9v).
  tickProven?: (fact: Fact) => boolean;
};

// The postcode form of the scheme, or Core's own form when the scheme has none. Null for a form that JavaScript cannot read.
export function postcodeForm(postcodeRegex: string | undefined): RegExp | null {
  try {
    return new RegExp(postcodeRegex ?? DEFAULT_POSTCODE, "i");
  } catch {
    return null;
  }
}

// The form check of one answer: a date, a number, or a postcode.
function formIssue(factId: string, target: Target, part: string | null, name: string, value: string, options: CheckOptions): Draft | null {
  const type = parseControlType(target.scoped.controlType);
  if (part === null && type !== null && DATE_QUESTION_TYPES.includes(type) && !isIsoDate(value)) {
    return { kind: "bad-form", form: "date", factId, blocking: true, name, value };
  }
  if (part === null && type !== null && NUMBER_QUESTION_TYPES.includes(type) && !PLAIN_NUMBER.test(value)) {
    return { kind: "bad-form", form: "number", factId, blocking: true, name, value };
  }
  if (part === "Postcode" && type !== null && POSTCODE_TYPES.includes(type)) {
    const form = postcodeForm(options.postcodeRegex);
    // A .NET pattern that JavaScript cannot compile is the cause, not the postcode.
    if (form === null) return { kind: "postcode-form-unreadable", factId, blocking: true, name, pattern: options.postcodeRegex ?? DEFAULT_POSTCODE };
    if (!form.test(value)) {
      return { kind: "bad-form", form: "postcode", factId, blocking: true, name, value };
    }
  }
  return null;
}

// The options check of a choice. VD:345-373 joins the option values, and RES:472-477 compares them with no regard to
// case. A match sends the option's own value. A DropDown or a Radio with no options refuses any value, because Core
// joins no option (VD:358). A FileLookup with no lookup has no options check.
type Choice = { value: string } | { issue: Draft };

// part is the part of the fact that a disposition of a split takes. A misfit shows that part, or else the fact value.
// Code found each of them in the submission. A misfit never shows the model's value (rule 7 of the Clef calls).
function matchChoice(fact: Fact, target: Target, name: string, value: string, context: Context, part: string | null = null): Choice {
  const type = parseControlType(target.scoped.controlType);
  // The one place that gives a tick box its stored form. The check and the write both send this answer. The disposition
  // keeps the value of the model for the review. A text that is not a clear yes or no waits for the person.
  if (target.part === null && isPlainTick(context.behaviour.get(fold(target.scoped.name)))) {
    const ticked = tickAnswer(value);
    if (ticked !== null) return { value: ticked };
    return { issue: { kind: "misfit", factId: fact.id, blocking: true, name, value: part ?? fact.value, options: [] } };
  }
  if (target.part !== null || type === null || !CHOICE_TYPES.includes(type)) return { value };
  const options = context.behaviour.get(fold(target.scoped.name))?.options ?? { kind: "none" };
  let values: readonly string[];
  if (options.kind === "lookup") {
    const read = context.options.lookups?.get(options.lookupId);
    if (read === undefined) return { issue: { kind: "lookup-not-read", factId: fact.id, blocking: true, name, lookupId: options.lookupId } };
    values = read;
  } else if (options.kind === "list") values = options.values;
  else if (type === "FileLookup") return { value };
  else values = [];
  // A value of tick marks only fits no option, even an option with the same text (Task 9t, sub-task 2).
  if (isTickMarks(value)) return { issue: { kind: "misfit", factId: fact.id, blocking: true, name, value: part ?? fact.value, options: [...values] } };
  // A long list sends no options to the model, which gives the value as the submission writes it. So white space does
  // not count either (Nic, 2026-11-27). The match sends the option's own value. An exact match comes first. Then code
  // compares with one trailing % removed from each side, the fold that rule 17 of the prompt allows (review of T9f).
  const match = values.find((option) => foldOption(option) === foldOption(value)) ?? values.find((option) => withoutPercent(option) === withoutPercent(value));
  if (match !== undefined) return { value: match };
  return { issue: { kind: "misfit", factId: fact.id, blocking: true, name, value: part ?? fact.value, options: [...values] } };
}

// The numbers of a label that asks for years, such as "Number of years claim free: 9 & 9+".
const YEARS_LABEL = /^(?:(?:the )?(?:number|no\.?) of )?years\b\D*$/iu;
const YEARS_LIMIT = /\b(?:less|under|over|more|least|up to|months?|per)\b/iu;
const YEARS_VALUE = /^\d+\+?(?:\s*(?:&|,|\/|\band\b)\s*\d+\+?)*$/iu;

// The one option that is the named part of a split with the word "year" or "years" after it, such as "9+ years" for "9+".
// Code gives it only when a quote piece is a label that asks for years and then the whole fact value, and the model
// names the same number. Undefined in each other case, so the person picks the option.
function yearsOption(fact: Fact, value: string, part: string, options: readonly string[]): string | undefined {
  const given = foldWhiteSpace(fact.value);
  if (!YEARS_VALUE.test(given) || foldOption(value).replace(/ years?$/iu, "") !== foldOption(part)) return undefined;
  const labelled = quotePieces(fact).some((piece) => {
    const text = foldWhiteSpace(piece).replace(/[\s|]+$/u, "");
    const label = text.endsWith(given) ? text.slice(0, -given.length) : "";
    return YEARS_LABEL.test(label) && !YEARS_LIMIT.test(label);
  });
  if (!labelled) return undefined;
  const found = options.filter((option) => /^years?$/iu.test(foldOption(option).slice(foldOption(part).length + 1)) && foldOption(option).startsWith(`${foldOption(part)} `));
  return found.length === 1 ? found[0] : undefined;
}

// The option fold with one trailing % removed.
function withoutPercent(value: string): string {
  return foldOption(value).replace(/\s*%$/u, "");
}

// The proof that a value of the target needs when it differs from its fact (Task 9l): a whole number question takes a
// number, a whole date question takes a date, and any other question or part takes a text. A whole choice or Yes or No
// question needs none, because its value must fit an option.
function proofKind(target: Target): ProofKind | null {
  const type = parseControlType(target.scoped.controlType);
  if (target.part !== null || type === null) return "text";
  if (CHOICE_TYPES.includes(type) || YES_NO_TYPES.includes(type)) return null;
  if (type === "Percentage") return "percent";
  if (NUMBER_QUESTION_TYPES.includes(type)) return "number";
  // The app reads Client.DOB as a date too (set-behaviour.ts, review O1).
  return DATE_TYPES.includes(type) ? "date" : "text";
}

// The texts that a proof of a conversion reads: each quote piece, and the fact value only when a quote piece holds it.
// The fact value is model text, so alone it proves nothing (review O2, the rule of Task 9m R5).
function proofTexts(fact: Fact): string[] {
  const pieces = [...quotePieces(fact)];
  // The fact value counts only as whole tokens of a piece, so "7,000" is not held by "£27,000" (re-review of Task 9l).
  const held = pieces.some((piece) => isTokenOf(fact.value, piece));
  return held ? [fact.value, ...pieces] : pieces;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// A plain number or a yyyy-MM-dd date that a fact value can stand for (Task 9ai). It is only a candidate:
// provenConversion of conversions.ts must still prove it from the quote pieces by the closed set of Task 9l. A number
// loses a currency sign or code, thousands separators, and spaces, and a k or m multiplies it. A date reads day first.
function formCandidate(kind: ProofKind, text: string): string | null {
  if (kind === "number" || kind === "percent") {
    let rest = text.replace(/^(?:GBP|USD|EUR|[£$€])\s?/iu, "").replace(/\s?(?:GBP|USD|EUR)$/iu, "");
    if (kind === "percent") rest = rest.replace(/\s?%$/u, "");
    const match = /^(\d{1,3}(?:[ ,]\d{3})+|\d+)(\.\d+)?\s?([km])?$/iu.exec(rest);
    if (match === null) return null;
    const multiplier = match[3] === undefined ? 1 : match[3].toLowerCase() === "k" ? 1_000 : 1_000_000;
    return String(Math.round(Number(match[1]!.replace(/[ ,]/gu, "") + (match[2] ?? "")) * multiplier * 100) / 100);
  }
  if (kind !== "date") return null;
  if (ISO_DATE.test(text)) return text;
  const numeric = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/u.exec(text);
  const named = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/iu.exec(text);
  let parts: [number, number, number] | null = null;
  if (numeric !== null) parts = [Number(numeric[4]), Number(numeric[3]), Number(numeric[1])];
  else if (named !== null) {
    const month = MONTH_NAMES.indexOf(named[2]!.slice(0, 3).toLowerCase()) + 1;
    if (month > 0) parts = [Number(named[3]), month, Number(named[1])];
  }
  if (parts === null) return null;
  const [year, month, day] = parts;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

// False when the named part of a split cuts an amount of the fact value, as "5m" cuts "£1.5m" and "£410" cuts "£410.50". A comma
// joins two numbers only as a thousands separator, so "03/02/2024,£410.50" holds two values. A quote piece can hold the part
// whole too: "£1,250,000 of which 250,000" holds 250,000, although the fact value has only the whole amount.
function isWholePart(fact: Fact, part: string): boolean {
  const texts = [fact.value, ...quotePieces(fact)].map(foldWhiteSpace).filter((text) => text.includes(part));
  const cutLeft = (before: string) => /^\d/u.test(part) && (/\d\.?$/u.test(before) || (/(?:^|\D)\d{1,3}(?:,\d{3})*,$/u.test(before) && /^\d{3}(?!\d)/u.test(part)));
  const cutRight = (after: string) => /\d$/u.test(part) && (/^\.?\d/u.test(after) || (/^,\d{3}(?!\d)/u.test(after) && /(?:^|\D)\d{1,3}(?:,\d{3})*$/u.test(part)));
  const holds = (text: string) => {
    for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) {
      if (!cutLeft(text.slice(0, at)) && !cutRight(text.slice(at + part.length))) return true;
    }
    return false;
  };
  return texts.length === 0 || texts.some(holds);
}

// The value of a part of a split in the form that a date or a number question takes: "18/02/2022" gives 2022-02-18. The whole part
// must be one date or one amount, because code cannot tell which of two the question needs. The value of the model must be the
// part itself, or that date or amount. Null for any other question or value.
function splitForm(kind: ProofKind, value: string, part: string): string | null {
  if (kind === "text") return null;
  const own = formCandidate(kind, foldWhiteSpace(part));
  if (own === null || provenConversion(kind, [part], own) === null) return null;
  if (isSplitValue(value, part)) return kind === "date" ? own : PLAIN_NUMBER.test(value) ? value : own;
  if (kind === "date") return value === own ? own : null;
  return PLAIN_NUMBER.test(value) && Number(value) === Number(own) ? value : null;
}

// The value of the fact that code offers when the model's value failed the number or date form check of a whole
// question (Task 9ai): the fact value, or its form by the closed set of Task 9l. The value must pass the form check, and
// code must prove it from the quote pieces with provenConversion. Null when no value passes. proof is null when the
// value is the fact value itself.
function formOffer(fact: Fact, target: Target, form: "number" | "date"): { value: string; proof: string | null } | null {
  const kind = proofKind(target);
  if (kind === null || kind === "text") return null;
  // A fact with "of which" keeps its issue: the fact value can be the whole, which the checks of Task 9k block.
  if (quotePieces(fact).some((piece) => /of\s+which/iu.test(piece))) return null;
  const passes = (value: string) => (form === "date" ? isIsoDate(value) : PLAIN_NUMBER.test(value));
  const own = foldWhiteSpace(fact.value);
  const candidates = [own, formCandidate(kind, own)];
  for (const value of candidates) {
    if (value === null || value === "" || !passes(value)) continue;
    const proof = provenConversion(kind, proofTexts(fact), value);
    if (proof !== null) return { value, proof: value === own ? null : proof };
  }
  return null;
}

// The conversion text of code for the parts of a composite value, or null. Each part is whole words of one text of the
// fact, and the parts, in the suffix order of the type, keep the word order of that text (re-review of Task 9l).
function provenParts(fact: Fact, parts: readonly [string | null, string][]): string | null {
  const given = parts.map(([, value]) => value).filter((value) => value.trim() !== "");
  if (given.length === 0 || !proofTexts(fact).some((text) => areTokensInOrder(given, text))) return null;
  return "Code found each part as whole words of the fact, in the order of the fact.";
}

// proved is the subtraction of an "of which" part that code proved for this disposition, or null. codeFilled is true
// when code gave the value and the conversion, as for a proven join. Then the value needs no proof of Task 9l.
function checkMapped(
  fact: Fact,
  disposition: Extract<Disposition, { state: "mapped" }>,
  target: Target,
  context: Context,
  split: string | null,
  proved: SubLimit | null = null,
  codeFilled = false,
): Outcome {
  const none = (issue: Draft): Outcome => ({ answers: [], disposition, issue });
  const { label } = target;
  const value: MappedValue = disposition.value;
  const suffixes = compositeSuffixes(target.scoped.controlType);
  let parts: [string | null, string][];
  const remainder = proved;
  let filled = disposition;
  // The model's conversion of a value that code cannot prove (Task 9l), or null.
  let unproven: string | null = null;
  let unsure: UnsureYesNo | null = null;
  const numberType = parseControlType(target.scoped.controlType);
  if (remainder === null && typeof value === "string" && target.part === null && numberType !== null && NUMBER_QUESTION_TYPES.includes(numberType)) {
    // A number of a fact with "of which" that is no amount of the fact must be an amount less its part. subLimitParts
    // proves it only together with a disposition that takes the part (second review R1 of Task 9k). Any other such
    // number blocks.
    if (needsSubLimit([fact.value, ...quotePieces(fact)], value)) return none({ kind: "sub-limit-value", factId: fact.id, blocking: true, name: label });
  }
  if (remainder !== null) {
    // The whole less an "of which" part (Task 9k). Only a number question takes it. The value and the conversion come
    // from code.
    const type = parseControlType(target.scoped.controlType);
    if (target.part !== null || type === null || !NUMBER_QUESTION_TYPES.includes(type)) return none({ kind: "split-value", factId: fact.id, blocking: true, name: label });
    parts = [[null, remainder.value]];
    filled = { ...disposition, value: remainder.value, conversion: remainder.conversion };
  } else if (target.part !== null || suffixes.length === 0) {
    if (typeof value !== "string") return none({ kind: "bad-value", factId: fact.id, blocking: true, name: label });
    if (split !== null) {
      // A part of a split passes when its value is the named part after the folds that code can prove. Else a choice
      // question takes the option that the part itself fits, or gives a misfit with the part. Any other question blocks.
      const type = parseControlType(target.scoped.controlType);
      const choice = target.part === null && type !== null && CHOICE_TYPES.includes(type);
      const kind = proofKind(target);
      const inForm = kind === null ? null : splitForm(kind, value, split);
      const listed = choice ? context.behaviour.get(fold(target.scoped.name))?.options : undefined;
      const years = listed?.kind === "list" ? yearsOption(fact, value, split, listed.values) : undefined;
      if (kind !== null && kind !== "text" && !isWholePart(fact, split)) return none({ kind: "split-value", factId: fact.id, blocking: true, name: label });
      if (years !== undefined) parts = [[target.part, years]];
      else if (inForm !== null) parts = [[target.part, inForm]];
      else if (isSplitValue(value, split)) parts = [[target.part, value]];
      else if (choice) parts = [[target.part, split]];
      else return none({ kind: "split-value", factId: fact.id, blocking: true, name: label });
    } else {
      const differs = foldWhiteSpace(value) !== foldWhiteSpace(fact.value);
      if (differs && disposition.conversion === undefined) {
        return none({ kind: "missing-conversion", factId: fact.id, blocking: true, name: label });
      }
      // Task 9l: a value that differs passes only when code proves its conversion. Code then gives the conversion text.
      const kind = differs && !codeFilled ? proofKind(target) : null;
      if (kind !== null && disposition.conversion !== undefined) {
        const proof = provenConversion(kind, proofTexts(fact), value);
        if (proof === null) unproven = disposition.conversion;
        else filled = { ...disposition, conversion: proof };
      }
      // A yes or no that the fact does not clearly say waits for the person's accept (tick-box.ts). A tick reading that code
      // cannot prove gets its own decision below.
      if (!codeFilled && target.part === null && context.tickProven?.(fact) !== false) unsure = unsureYesNo(context.behaviour.get(fold(target.scoped.name)), fact.value, quotePieces(fact), value);
      if (unsure !== null) unproven = disposition.conversion ?? "";
      parts = [[target.part, value]];
    }
  } else {
    // A composite part of a split splits the named part, not the whole fact value.
    const proven = provenSplit(target.scoped.controlType, split ?? fact.value, value);
    if (proven !== null) {
      filled = split === null ? { ...disposition, conversion: proven.conversion } : disposition;
      parts = Object.entries(proven.parts);
    } else if (split !== null) {
      return none({ kind: "split-value", factId: fact.id, blocking: true, name: label });
    } else if (typeof value === "string" || Object.keys(value).some((key) => !suffixes.some((suffix) => fold(suffix) === fold(key)))) {
      return none({ kind: "bad-value", factId: fact.id, blocking: true, name: label });
    } else if (disposition.conversion === undefined) {
      return none({ kind: "missing-conversion", factId: fact.id, blocking: true, name: label });
    } else {
      parts = suffixes.flatMap((suffix): [string, string][] => {
        const key = Object.keys(value).find((name) => fold(name) === fold(suffix));
        return key === undefined ? [] : [[suffix, value[key]]];
      });
      // Review of Task 9l: each part needs the text proof. Else the whole question goes to the person.
      const proof = codeFilled ? null : provenParts(fact, parts);
      if (proof !== null) filled = { ...disposition, conversion: proof };
      else if (!codeFilled) unproven = disposition.conversion;
    }
  }

  // The fact value is model text too. So a number or a date must be in the quote, also when it is equal to the fact value.
  // A value that already waits for the person's accept (unproven) keeps its own decision, unless it looks like a slip.
  const only = parts.length === 1 && parts[0]![0] === null ? parts[0]![1] : null;
  const wholeKind = only === null || codeFilled || remainder !== null || unsure !== null ? null : proofKind(target);
  // With an unproven conversion, only a slip in the fact value counts: "£000 1,200" as 1200000 is a conversion, not a slip.
  const compared = wholeKind === null || only === null ? null : unproven === null ? foldWhiteSpace(only) : formCandidate(wholeKind, foldWhiteSpace(fact.value));
  const sameAsFact = unproven === null || (wholeKind === "date" ? compared === only : Number(compared) === Number(only));
  const wrong = wholeKind === null || compared === null || !sameAsFact ? null : misreadValue(wholeKind, [...quotePieces(fact)], compared);

  const answers: MappedAnswer[] = [];
  for (const [part, partValue] of parts) {
    const name = partName(target, part);
    const choice = matchChoice(fact, target, name, partValue, context, split);
    if ("issue" in choice) {
      const clarified: Disposition =
        choice.issue.kind === "misfit" ? { factId: fact.id, state: "needs clarification", question: CLARIFY_OPTION, destination: disposition.destination } : filled;
      return { answers: [], disposition: clarified, issue: choice.issue };
    }
    // A value of tick marks only never goes to the body of a question that is not a choice (Task 9t, sub-task 2).
    if (isTickMarks(choice.value)) return { answers: [], disposition: filled, issue: { kind: "bad-value", factId: fact.id, blocking: true, name: label } };
    const issue = formIssue(fact.id, target, part, name, choice.value, context.options);
    // Task 9ai: a whole number or date question whose value fails its form check gets the value of the fact that code
    // proves, for the person's accept. A split part, an "of which" remainder, and a value of code keep the issue.
    if (issue?.kind === "bad-form" && issue.form !== "postcode" && part === null && split === null && remainder === null && !codeFilled) {
      const offer = formOffer(fact, target, issue.form);
      if (offer !== null) {
        const formFailed: FormFailed = { value: choice.value, form: issue.form, proof: offer.proof };
        return { answers: [], disposition: filled, issue: { kind: "unproven-conversion", factId: fact.id, blocking: true, name, value: offer.value, conversion: disposition.conversion ?? "", formFailed } };
      }
    }
    if (issue !== null) return { answers: [], disposition: filled, issue };
    answers.push({ factId: fact.id, name, value: choice.value });
  }
  if (wrong !== null && answers.length === 1 && (unproven === null || wrong.stated !== null)) {
    const { name, value: read } = answers[0]!;
    const offered = wrong.stated !== null && formIssue(fact.id, target, null, name, wrong.stated, context.options) === null;
    const issue: Draft = { kind: "unproven-conversion", factId: fact.id, blocking: true, name, value: offered ? wrong.stated! : read, conversion: disposition.conversion ?? "", misread: { value: read, offered } };
    return { answers: [], disposition: filled, issue };
  }
  // Task 9l: a value that code cannot prove waits for the person's accept. It passed its form check. A composite value
  // is one decision for its question, with each part.
  if (unproven !== null && answers.length > 0) {
    const issue: Draft =
      target.part === null && suffixes.length > 0
        ? { kind: "unproven-conversion", factId: fact.id, blocking: true, name: partName(target, null), value: valueText(value), conversion: unproven, parts: answers.map(({ name, value: given }) => ({ name, value: given })) }
        : { kind: "unproven-conversion", factId: fact.id, blocking: true, name: answers[0]!.name, value: answers[0]!.value, conversion: unproven, ...(unsure === null ? {} : { yesNo: unsure }) };
    return { answers: [], disposition: filled, issue };
  }
  // Task 9v: the value of a tick box fact that comes from a column header goes to the body only when code proves the
  // column of the marked box. Else the one answer waits for the person's accept. The proof covers the box reading, the
  // fact value. A conversion of the fact, such as a condition answer, keeps its own checks.
  if (answers.length > 0 && context.tickProven !== undefined && !context.tickProven(fact)) {
    if (answers.length !== 1) return { answers: [], disposition: filled, issue: { kind: "bad-value", factId: fact.id, blocking: true, name: label } };
    const [only] = answers as [MappedAnswer];
    return { answers: [], disposition: filled, issue: { kind: "misfit", factId: fact.id, blocking: true, name: only.name, value: only.value, options: [], reading: true } };
  }
  return { answers, disposition: filled, issue: null };
}

// The options that the person picks from when the model asks about a choice question, or null for any other question. A tick
// box has its own control, so it takes no options.
function optionsToAsk(target: Target, context: Context): readonly string[] | null {
  if (target.part !== null) return null;
  const question = context.behaviour.get(fold(target.scoped.name));
  if (isPlainTick(question)) return [];
  const type = parseControlType(target.scoped.controlType);
  if (type === null || !CHOICE_TYPES.includes(type)) return null;
  if (question?.options.kind === "list") return question.options.values;
  return question?.options.kind === "lookup" ? (context.options.lookups?.get(question.options.lookupId) ?? null) : null;
}

// The issue of a clarification whose destination resolves (Nic, 2026-11-27). A choice value that fits no option is a
// misfit, which gives a decision with Clef. A choice value that fits an option gives a decision with no proposal. Any other
// clarification stays unresolved, because the model's question still stands. The raw value of a question that is not a choice gets no form check (Nic, 2026-11-27).
// A clarification that names a calculation (T9f) carries the name to the misfit. On a number question it gives a
// derive issue. resolve.ts makes the calculation. The value is always the fact value, never a number of the model.
function clarifyIssue(fact: Fact, target: Target | CoverField, context: Context, derivation: Derivation | undefined): Draft {
  const unresolved: Draft = { kind: "unresolved", state: "needs clarification", factId: fact.id, blocking: true };
  if (typeof target === "string") return unresolved;
  const name = partName(target, target.part);
  const type = parseControlType(target.scoped.controlType);
  if (derivation !== undefined && target.part === null && type !== null && NUMBER_QUESTION_TYPES.includes(type)) {
    return { kind: "derive", factId: fact.id, blocking: true, name, value: fact.value, derivation };
  }
  // A date question has a decision too, so that a default such as today does not stand while the model asks for the date
  // (Nic, 2026-12-31). Code offers a date when the quote proves a part of it.
  if (target.part === null && type === "DatePicker") {
    return { kind: "derive", factId: fact.id, blocking: true, name, value: fact.value, derivation: "date" };
  }
  // A Yes or No control always takes these two answers, so the person gets a decision with them, as for a Radio.
  if (target.part === null && (type === "YesNo" || type === "YesNoDropDown")) {
    return { kind: "misfit", factId: fact.id, blocking: true, name, value: fact.value, options: ["Yes", "No"], ...(/^(?:yes|no)$/iu.test(fact.value.trim()) ? { asked: true as const } : {}) };
  }
  const choice = matchChoice(fact, target, name, fact.value, context);
  if (!("issue" in choice)) {
    // The value fits an option, and the model still asks. With no decision, the scheme default stood and no one saw the question
    // (2026-12-31). The person picks. A question with no options that code knows stays unresolved.
    const values = optionsToAsk(target, context);
    if (values === null) return unresolved;
    return { kind: "misfit", factId: fact.id, blocking: true, name, value: fact.value, options: [...values], asked: true, ...(derivation === undefined ? {} : { derivation }) };
  }
  return choice.issue.kind === "misfit" && derivation !== undefined ? { ...choice.issue, derivation } : choice.issue;
}

// sent is the cover date that goes to the request field: the proved value, or the person's answer to the decision of a
// value that code cannot prove (Task 9l). It is absent when no date goes.
function coverOutcome(fact: Fact, disposition: Extract<Disposition, { state: "mapped" }>, field: CoverField, options: CheckOptions): Outcome & { sent?: string } {
  const value = disposition.value;
  if (typeof value !== "string") return { answers: [], disposition, issue: { kind: "bad-value", factId: fact.id, blocking: true, name: field } };
  const differs = foldWhiteSpace(value) !== foldWhiteSpace(fact.value);
  if (differs && disposition.conversion === undefined) {
    return { answers: [], disposition, issue: { kind: "missing-conversion", factId: fact.id, blocking: true, name: field } };
  }
  if (!isIsoDate(value)) return { answers: [], disposition, issue: { kind: "bad-form", form: "date", factId: fact.id, blocking: true, name: field, value } };
  const wrong = misreadValue("date", [...quotePieces(fact)], value, field === "inceptionDate");
  if (wrong === null && (!differs || disposition.conversion === undefined)) return { answers: [], disposition, issue: null, sent: value };
  const proof = wrong === null ? provenConversion("date", proofTexts(fact), value) : null;
  if (proof !== null) return { answers: [], disposition: { ...disposition, conversion: proof }, issue: null, sent: value };
  // The person's answer to the decision, when it is a date that the request can take.
  const name = coverAnswerName(field);
  const given = Object.entries(options.answers ?? {}).find(([key]) => fold(key) === fold(name))?.[1];
  const issue: Draft = { kind: "unproven-conversion", factId: fact.id, blocking: true, name, value: wrong?.stated ?? value, conversion: disposition.conversion ?? "", cover: field, ...(wrong === null ? {} : { misread: { value, offered: wrong.stated !== null } }) };
  return given !== undefined && isIsoDate(given) ? { answers: [], disposition, issue, sent: given } : { answers: [], disposition, issue };
}

function hasAnswer(names: ReadonlyMap<string, string>, name: string): boolean {
  const value = names.get(fold(name));
  return value !== undefined && value.trim() !== "";
}

// The gate of a target that is not in play: the test question of an EQUAL rule of a Show trigger, when the question
// is in play or possibly in play and has no answer from the submission or the person. A default does not count,
// because the submission did not answer the gate. A tick box with an empty answer is answered: it is not ticked
// (tick-box.ts). A gate that is itself not in play cannot take an answer that Core
// reads, so it is not a gate. The test value is often Yes, but an EQUAL rule on a DropDown can test any option.
function findGate(
  set: QuestionSet,
  target: Target,
  given: ReadonlyMap<string, string>,
  shown: ReadonlySet<string>,
  maybe: ReadonlySet<string>,
  columnParents: QuoteScope["columnParents"],
  behaviour: ReadonlyMap<string, QuestionBehaviour>,
): { gate: string; gateValue: string } | null {
  for (const page of set.questionPages) {
    for (const trigger of page.questionTriggers) {
      // Core keys a trigger by the exact target name (VD:196-215).
      if (trigger.action !== "Show" || trigger.targetQuestion !== target.scoped.name) continue;
      for (const rule of trigger.rules) {
        if (rule.testType !== "EQUAL" || rule.testQuestionName === null || rule.testValue === null) continue;
        const isTick = isPlainTick(behaviour.get(fold(rule.testQuestionName)));
        const isAnswer = (value: string | undefined) => value !== undefined && (isTick || value.trim() !== "");
        // A test question in the same multi-row question acts on the same row (spec, "Triggers inside a multi-page").
        const sameTable = target.scoped.parent !== null && fold(rule.testQuestionName).startsWith(fold(`${target.scoped.parent}_`));
        if (sameTable) {
          const gate = rule.testQuestionName + (target.row ?? "");
          const inPlay = shown.has(fold(gate)) || maybe.has(fold(gate));
          if (inPlay && !isAnswer(given.get(fold(gate)))) return { gate, gateValue: rule.testValue };
          continue;
        }
        const test = rule.testQuestionName;
        // A rule with no row on a column of another multi-row question matches any row (in-play.ts, isMatch). So any
        // answered row answers the gate, and the gate to ask is the first row in play. Core does not read row 0 of a
        // table for such a rule, so that row is no gate.
        const inTable = parseControlType(columnParents.get(test)?.controlType ?? null) === "TableControl";
        const isRead = (name: string) => withoutRow(name) === fold(test) && !(inTable && rowOf(name) === `${ROW}0`);
        const rows = (names: ReadonlySet<string>) => [...names].filter(isRead);
        const inPlay = [...rows(shown), ...rows(maybe)];
        if (inPlay.length === 0) continue;
        const answered = [...given].some(([name, value]) => isRead(name) && isAnswer(value));
        if (answered) continue;
        const exact = inPlay.find((name) => name === fold(test));
        return { gate: exact === undefined ? test + rowOf(inPlay[0]) : test, gateValue: rule.testValue };
      }
    }
  }
  return null;
}

const ROW_SUFFIX = /_ROW#?\d+$/i;

// A folded name without its row suffix.
function withoutRow(name: string): string {
  return fold(name).replace(ROW_SUFFIX, "");
}

// The row suffix of a folded name, in the body's form "_Row#n", or "".
function rowOf(name: string): string {
  const match = /_ROW#?(\d+)$/i.exec(name);
  return match === null ? "" : `${ROW}${match[1]}`;
}

function nameMap(...sources: (Readonly<Record<string, string>> | readonly MappedAnswer[] | undefined)[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const source of sources) {
    if (source === undefined) continue;
    const entries: [string, string][] = Array.isArray(source)
      ? (source as readonly MappedAnswer[]).map((answer) => [answer.name, answer.value])
      : Object.entries(source as Readonly<Record<string, string>>);
    for (const [name, value] of entries) map.set(fold(name), value);
  }
  return map;
}

function requiredNames(question: InPlayQuestion): string[] {
  const type = parseControlType(question.controlType);
  const parts = type === null ? undefined : REQUIRED_PARTS[type];
  if (parts === undefined) return [question.name];
  return parts.map((part) => `${question.formName}_${part}${question.row ?? ""}`);
}

// A required question in play with no answer and no default blocks Confirm (spec). The dry run confirms it.
// A question that is possibly in play counts as in play, and the issue names it so.
function requiredIssues(questions: readonly InPlayQuestion[], inPlay: true | "unknown", answered: ReadonlyMap<string, string>, behaviour: Map<string, QuestionBehaviour>): Draft[] {
  const issues: Draft[] = [];
  for (const question of questions) {
    if (!question.required) continue;
    const setDefault = behaviour.get(fold(question.formName))?.default;
    if (setDefault !== null && setDefault !== undefined && setDefault.kind !== "placeholder") continue;
    if (requiredNames(question).every((name) => hasAnswer(answered, name))) continue;
    issues.push({ kind: "required", factId: null, blocking: true, name: question.name, inPlay });
  }
  return issues;
}

// The question of a value that fits no option. It holds no value, because the fact beside it shows the value.
export const CLARIFY_OPTION = "Which option of the question fits this fact?";

function messageOf(issue: Draft): string {
  switch (issue.kind) {
    case "quote-not-found":
      return "The quote of this fact is not in the submission, so code dropped the fact.";
    case "unknown-fact":
      return "A disposition names a fact that does not exist, so code dropped it.";
    case "no-disposition":
      return "This fact has no disposition.";
    case "many-dispositions":
      return "This fact has more than one disposition. It must have one, or each must take a part of the fact that its conversion names.";
    // Task 9n, sub-task 5: each state says why the fact is open. The model's question is in the review, in its own
    // field, never in the message.
    case "unresolved":
      return issue.state === "not mapped" ? "No question takes this fact." : "The model asked a question about this fact.";
    case "bad-replacement":
      return "Only a later fact that a question takes can replace this fact.";
    case "unknown-destination":
      return "The published set has no such question or part.";
    case "not-for-quote-type":
      return "SchemeServe does not ask this question for this quote type.";
    case "bad-value":
      return "The value does not have the shape that the question takes.";
    case "missing-conversion":
      return "The value differs from the fact, and no conversion says why.";
    case "unproven-conversion":
      if (issue.notRestored) return NOT_RESTORED_MESSAGE;
      if (issue.formFailed !== undefined) return FORM_OFFER_MESSAGE;
      if (issue.misread !== undefined) return misreadText(issue.value, issue.misread);
      return "The submission does not give the value in this form. Accept the value of the model, or enter another.";
    case "split-value":
      return "The value differs from the part of the fact that its conversion names.";
    case "join-value":
      return "The value joins two names with t/a or trading as. Code cannot prove the join from the facts.";
    case "sub-limit-value":
      if (issue.whole === true) return 'The value is the whole amount, but the submission states an "of which" part of it right after. Take the part out, or answer the question yourself.';
      return 'The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part.';
    case "misfit":
      if (issue.asked === true) return ASKED_NOTE;
      return issue.reading === true ? TICK_READING_NOTE : "The value fits no option of the question.";
    case "derive":
      return issue.derivation === "date" ? NO_FULL_DATE : "The question takes a number that code works out from the value.";
    case "lookup-not-read":
      return "The options of the question come from a data lookup that was not read.";
    case "bad-form":
      if (issue.form === "date") return "The question needs a date as yyyy-MM-dd.";
      return issue.form === "number" ? "The question needs a plain number." : "The question needs a valid postcode.";
    case "postcode-form-unreadable":
      return "Code cannot read the scheme's postcode form, so it cannot check the postcode.";
    case "conflict":
      return issue.with === null ? "The fact differs from the person's answer. The person's answer wins." : "Two facts give the question different values.";
    case "not-in-play":
      return "The question is not in play for these answers, so SchemeServe does not ask it.";
    case "in-play-unknown":
      return "Code cannot tell whether the question is in play. Code treats it as in play.";
    case "gate":
      return "The question is in play only after an answer that the submission does not give.";
    case "required":
      return issue.inPlay === true ? "The question is required, is in play, and has no answer." : "The question is required, may be in play, and has no answer.";
  }
}

// The parts of a split: one fact that gives values for two or more questions (Nic, 2026-11-27, T9e). Code can check the
// split when each disposition is mapped, goes to its own destination, and has a conversion that names its own part,
// which is in the fact value as whole tokens. checkMapped then compares each value with its part. Null when code cannot check it, so the fact keeps the blocking issue of many dispositions.
function splitParts(fact: Fact, dispositions: readonly Disposition[]): Map<Disposition, string> | null {
  const parts = new Map<Disposition, string>();
  const destinations = new Set<string>();
  const named = new Set<string>();
  for (const disposition of dispositions) {
    if (disposition.state !== "mapped") return null;
    const destination = fold(destinationLabel(disposition.destination));
    if (destinations.has(destination)) return null;
    destinations.add(destination);
    const part = splitPart(disposition.conversion, fact.value);
    // The parts of one split differ (review of T9e).
    if (part === null || named.has(part)) return null;
    named.add(part);
    parts.set(disposition, part);
  }
  return parts;
}

// The conversion of a gate Yes from a sum insured or a limit (Task 9m, rule 11 of the map-submission prompt, Nic,
// 2026-11-29: "Sum insured means Yes").
export const GATE_YES_CONVERSION = "A sum insured for the cover means that the cover is required.";

// The one gate Yes of a fact that gives a sum insured, beside the other dispositions of the fact (Task 9m). A
// disposition is a gate Yes when all of these are true: it is mapped with the value Yes, to a question whose options
// are exactly Yes and No (case does not matter); and its conversion is exactly GATE_YES_CONVERSION, with runs of white
// space folded. A quote piece that holds the fact value must hold an amount (review O1: a label piece does not count.
// Review R5: the bare fact value is model text and does not count). The fact must have exactly one gate Yes. Each other disposition must be mapped, none to the
// destination of the gate, and one must give a number question an amount of the fact (review R1). Else null, and the
// other checks apply to all dispositions. Known limit: code cannot prove that the gate is the gate of the cover.
function gateYesOf(
  fact: Fact,
  dispositions: readonly Disposition[],
  isYesNoQuestion: (destination: Destination) => boolean,
  isNumberQuestion: (destination: Destination) => boolean,
  proven: ReadonlySet<Disposition> = new Set(),
): Disposition | null {
  const value = foldWhiteSpace(fact.value);
  // The fact value is model text, so it proves nothing alone (review R5). Only a quote piece that holds it counts.
  const texts = quotePieces(fact).filter((piece) => value !== "" && foldWhiteSpace(piece).includes(value));
  if (!texts.some((text) => hasAmount(text))) return null;
  const gates = dispositions.filter(
    (disposition) =>
      disposition.state === "mapped" &&
      typeof disposition.value === "string" &&
      disposition.value.trim().toLowerCase() === "yes" &&
      disposition.conversion !== undefined &&
      foldWhiteSpace(disposition.conversion) === GATE_YES_CONVERSION &&
      isYesNoQuestion(disposition.destination),
  );
  if (gates.length !== 1) return null;
  const gate = gates[0] as Extract<Disposition, { state: "mapped" }>;
  const others = dispositions.filter((disposition) => disposition !== gate);
  const gateName = fold(destinationLabel(gate.destination));
  for (const other of others) {
    if (other.state !== "mapped" || fold(destinationLabel(other.destination)) === gateName) return null;
  }
  const amount = others.some(
    (other) => other.state === "mapped" && typeof other.value === "string" && isNumberQuestion(other.destination) && (isAmountOf(other.value, texts) || proven.has(other)),
  );
  return amount ? gate : null;
}

// An "of which" part of one fact (Task 9k, rule 21 of the prompt): one disposition takes the whole less the part, and
// another disposition of the same fact, on a number question, takes the part. Code proves the subtraction with the
// amounts of one quote piece of the fact (subLimitOf), never with the fact value or with two pieces. The disposition of
// the part takes the part as its named part. Each other disposition must name its own part, as in splitParts. Null
// when code cannot prove it. Then checkMapped gives sub-limit-value to a number that is no amount of the fact, and the
// split check applies to the other dispositions.
function subLimitParts(
  fact: Fact,
  dispositions: readonly Disposition[],
  isNumberQuestion: (destination: Destination) => boolean,
): { parts: Map<Disposition, string>; remainder: Disposition; subLimit: SubLimit } | null {
  const destinations = new Set<string>();
  for (const disposition of dispositions) {
    if (disposition.state !== "mapped") return null;
    const destination = fold(destinationLabel(disposition.destination));
    if (destinations.has(destination)) return null;
    destinations.add(destination);
  }
  const mapped = dispositions as readonly Extract<Disposition, { state: "mapped" }>[];
  // The proof texts: each quote piece alone, which the submission proves (third review R2).
  const pieces = quotePieces(fact);
  for (const remainder of mapped) {
    if (typeof remainder.value !== "string") continue;
    const others = mapped.filter((disposition) => disposition !== remainder);
    // The values that can take the part: the values of the other dispositions on a number question (third review O1).
    const values = others.flatMap((disposition) => (typeof disposition.value === "string" && isNumberQuestion(disposition.destination) ? [disposition.value] : []));
    const subLimit = pieces.map((piece) => subLimitOf(piece, remainder.value as string, values)).find((found) => found !== null) ?? null;
    if (subLimit === null) continue;
    const parts = new Map<Disposition, string>();
    const named = new Set<string>();
    let partTaken = false;
    for (const disposition of others) {
      let part: string | null;
      if (!partTaken && typeof disposition.value === "string" && isNumberQuestion(disposition.destination) && isSplitValue(disposition.value, subLimit.part)) {
        part = foldWhiteSpace(subLimit.part);
        partTaken = true;
      } else {
        // A named part after the marker that is not the proven part is a second part. Code subtracts one part only, so
        // the proof fails (fourth review R1).
        const after = splitPart(disposition.conversion, subLimit.after);
        if (after !== null && !isSplitValue(after, subLimit.part)) return null;
        part = splitPart(disposition.conversion, fact.value);
      }
      if (part === null || named.has(part)) return null;
      named.add(part);
      parts.set(disposition, part);
    }
    return { parts, remainder, subLimit };
  }
  return null;
}

// A number answer that the "of which" check of two facts blocked (Task 9w, Nic, 2026-11-30). value is the model's
// value. whole is the amount of the last quote piece of the fact, as the submission writes it, or null when code cannot
// read one amount there. remainder is the whole less the part of the next fact, from the amounts of the submission,
// or null. Code offers it only for the one number answer of the fact. proven is true when subLimitAcross proved the
// layout. line is the line of the quote of the part, from 1.
export type OfWhichBlock = {
  value: string;
  whole: string | null;
  remainder: { value: string; whole: string; part: string; partFactId: string; line: number; proven: boolean } | null;
};

// The "of which" parts in a second fact (Task 9r, sub-task 1, Nic, 2026-11-30). Fact A gives the whole, and fact B,
// right after it in the submission, starts with "of which" and gives the part. Code proves the subtraction only when
// all of these are true, and else gives no proof, so the checks of the dispositions stay as before the task:
// - each fact has exactly one disposition, mapped to a whole number question, and the two questions differ;
// - the first quote piece of B and the last quote piece of A each occur at one place of the submission, as a whole
//   token, and the quote of each fact uses that place;
// - subLimitAcross proves the subtraction from the submission at those places (the limits of Task 9k and of the two
//   facts);
// - no quote piece of another fact overlaps the text from the last piece of A to the first piece of B;
// - the value of fact A is the whole, and the value of fact B and of its disposition is the part.
// Then the disposition of A must take the whole less the part. Its value and conversion come from code. Any other
// value, also the whole itself, blocks with sub-limit-value. Known limit (as Task 9l, O2 of the fourth review of Task
// 9k): code cannot prove that the two questions are related.
// Review C1 (2026-11-30): a gate Yes of rule 11 beside the whole or the part does not count as a disposition here. The
// gate check of checkMapping then accepts it beside the proven whole less the part.
// Review R1: the backstop. When "of which" follows the last quote piece of a fact in the submission and code proves no
// subtraction, each number disposition of that fact blocks with sub-limit-value, so the whole never goes to the body
// unseen. A disposition of an "of which" fact on the question of a blocked whole blocks too. blocked holds true for a
// value that is the whole amount (review O2).
// Task 9w: offers holds an OfWhichBlock for each blocked disposition, so the review shows a decision, not a fact with an
// issue.
function subLimitsAcross(
  submission: string,
  facts: readonly Fact[],
  own: ReadonlyMap<string, Disposition[]>,
  isNumberQuestion: (destination: Destination) => boolean,
  isYesNoQuestion: (destination: Destination) => boolean,
): { remainders: Map<Disposition, SubLimit>; blocked: Map<Disposition, boolean>; offers: Map<Disposition, OfWhichBlock> } {
  const remainders = new Map<Disposition, SubLimit>();
  const blocked = new Map<Disposition, boolean>();
  const offers = new Map<Disposition, OfWhichBlock>();
  if (!/of\s+which/iu.test(submission)) return { remainders, blocked, offers };
  const startsPart = (fact: Fact) => /^\s*of\s+which\b/iu.test(quotePieces(fact)[0] ?? "");
  const parts = facts.filter(startsPart);
  const locate = quoteLocator(submission, true);
  const spansOf = new Map<string, PieceSpan[] | null>();
  const spans = (fact: Fact) => {
    if (!spansOf.has(fact.id)) spansOf.set(fact.id, locate(quotePieces(fact))?.spans ?? null);
    return spansOf.get(fact.id)!;
  };
  // True when the piece occurs at one place only, as a whole token, and that place is the span.
  const onlyAt = (piece: string, span: { start: number; end: number }) => {
    const found = locate(piece);
    return found !== null && found.places === 1 && found.spans[0]!.start === span.start && found.spans[0]!.end === span.end;
  };
  // A gate Yes of rule 11: mapped Yes, the fixed conversion, on a Yes or No question (review C1).
  const gateLike = (disposition: Disposition) =>
    disposition.state === "mapped" &&
    typeof disposition.value === "string" &&
    disposition.value.trim().toLowerCase() === "yes" &&
    disposition.conversion !== undefined &&
    foldWhiteSpace(disposition.conversion) === GATE_YES_CONVERSION &&
    isYesNoQuestion(disposition.destination);
  const single = (fact: Fact): Extract<Disposition, { state: "mapped" }> | null => {
    const all = own.get(fact.id) ?? [];
    if (all.filter(gateLike).length > 1) return null;
    const list = all.filter((disposition) => !gateLike(disposition));
    const only = list[0];
    return list.length === 1 && only !== undefined && only.state === "mapped" && typeof only.value === "string" && isNumberQuestion(only.destination) ? only : null;
  };
  // The fact whose first piece starts nearest after the span, at one place only. Null for none or a tie.
  const nextAfter = (a: Fact, span: { end: number }): { fact: Fact; span: PieceSpan } | null => {
    let next: { fact: Fact; span: PieceSpan } | null = null;
    let tie = false;
    for (const other of facts) {
      if (other.id === a.id) continue;
      const first = spans(other)?.[0];
      if (first === undefined || first.start < span.end) continue;
      if (next === null || first.start < next.span.start) {
        next = { fact: other, span: first };
        tie = false;
      } else if (first.start === next.span.start) tie = true;
    }
    return next === null || tie || !onlyAt(quotePieces(next.fact)[0]!, next.span) ? null : next;
  };
  // The decision data of a blocked disposition of fact A (Task 9w). alone is true when it is the one number answer of
  // the fact, the only case that gets the whole less the part.
  const offerOf = (a: Fact, disposition: Extract<Disposition, { state: "mapped" }>, alone: boolean, proven: boolean): OfWhichBlock => {
    const value = disposition.value as string;
    const found = spans(a);
    const pieces = quotePieces(a);
    const last = found?.[found.length - 1];
    if (last === undefined || !onlyAt(pieces[pieces.length - 1]!, last)) return { value, whole: null, remainder: null };
    const whole = wholeAmountAt(submission, last)?.text ?? null;
    const next = alone ? nextAfter(a, last) : null;
    const offer = next === null ? null : ofWhichRemainder(submission, last, next.span);
    if (next === null || offer === null) return { value, whole, remainder: null };
    return { value, whole, remainder: { ...offer, partFactId: next.fact.id, line: next.span.line, proven } };
  };
  for (const b of parts) {
    const partDisposition = single(b);
    const partSpans = spans(b);
    if (partDisposition === null || partSpans === null) continue;
    const first = partSpans[0]!;
    if (!onlyAt(quotePieces(b)[0]!, first)) continue;
    // The fact of the whole: the fact whose last piece ends nearest before the part.
    let best: { fact: Fact; span: { start: number; end: number } } | null = null;
    let tie = false;
    for (const a of facts) {
      if (a.id === b.id) continue;
      const found = spans(a);
      const last = found?.[found.length - 1];
      if (last === undefined || last.end > first.start) continue;
      if (best === null || last.end > best.span.end) {
        best = { fact: a, span: last };
        tie = false;
      } else if (last.end === best.span.end) tie = true;
    }
    if (best === null || tie) continue;
    const a = best.fact;
    const wholeDisposition = single(a);
    if (wholeDisposition === null) continue;
    if (fold(destinationLabel(wholeDisposition.destination)) === fold(destinationLabel(partDisposition.destination))) continue;
    const pieces = quotePieces(a);
    if (!onlyAt(pieces[pieces.length - 1]!, best.span)) continue;
    const proof = subLimitAcross(submission, best.span, first);
    if (proof === null) continue;
    const overlaps = facts.some(
      (other) => other.id !== a.id && other.id !== b.id && (spans(other) ?? []).some((span) => span.start < first.end && span.end > best!.span.start),
    );
    if (overlaps) continue;
    if (!isSplitValue(a.value, proof.whole) || !isSplitValue(b.value, proof.part) || !isSplitValue(partDisposition.value as string, proof.part)) continue;
    if (isSplitValue(wholeDisposition.value as string, proof.value)) remainders.set(wholeDisposition, proof);
    else {
      blocked.set(wholeDisposition, isSplitValue(wholeDisposition.value as string, proof.whole));
      offers.set(wholeDisposition, offerOf(a, wholeDisposition, true, true));
    }
  }
  // The backstop (review R1).
  const numbers = (fact: Fact) =>
    (own.get(fact.id) ?? []).filter(
      (disposition): disposition is Extract<Disposition, { state: "mapped" }> =>
        disposition.state === "mapped" && typeof disposition.value === "string" && isNumberQuestion(disposition.destination),
    );
  for (const fact of facts) {
    if (startsPart(fact)) continue;
    const open = numbers(fact).filter((disposition) => !remainders.has(disposition) && !blocked.has(disposition));
    if (open.length === 0) continue;
    const pieces = quotePieces(fact);
    const last = pieces[pieces.length - 1]!;
    const found = spans(fact);
    if (!ofWhichFollows(submission, last, found?.[found.length - 1] ?? null)) continue;
    for (const disposition of open) {
      blocked.set(disposition, isAmountOf(disposition.value as string, [last]));
      offers.set(disposition, offerOf(fact, disposition, open.length === 1, false));
    }
  }
  // The decision data of each question of a blocked whole, for a part on the same question (Task 9w).
  const wholes = new Map<string, OfWhichBlock | undefined>();
  for (const disposition of blocked.keys()) {
    const name = fold(destinationLabel((disposition as Extract<Disposition, { state: "mapped" }>).destination));
    if (!wholes.has(name)) wholes.set(name, offers.get(disposition));
  }
  for (const fact of parts) {
    for (const disposition of numbers(fact)) {
      const name = fold(destinationLabel(disposition.destination));
      if (!remainders.has(disposition) && !blocked.has(disposition) && wholes.has(name)) {
        blocked.set(disposition, false);
        const offer = wholes.get(name);
        if (offer !== undefined) offers.set(disposition, { ...offer, value: disposition.value as string });
      }
    }
  }
  return { remainders, blocked, offers };
}

// The conversion of a join of the proposer name and the trading name (Task 9n, sub-task 3, Nic, 2026-11-29). Code fills
// it, so the model's conversion text does not count.
export const JOIN_CONVERSION = "Code joined the proposer name and the trading name with t/as. The order of the two facts in the submission decides which name is the trading name.";

// A marker that joins two names: t/a, t/as, or trading as, as a whole word, in any case.
const JOIN_MARKER = /(?:^|\s)(?:t\/as?|trading\s+as)(?=\s|$)/iu;

// True when the value joins names with a marker and is not the fact value. Such a value must be a proven join.
function isJoinLike(fact: Fact, value: MappedValue): boolean {
  return typeof value === "string" && JOIN_MARKER.test(foldWhiteSpace(value)) && foldWhiteSpace(value) !== foldWhiteSpace(fact.value);
}

// True when the value is "<value of fact A> <marker> <value of fact B>" with white space folded. The marker is t/a,
// t/as, or trading as, in any case. The names must be exactly the fact values (Task 9ak).
function isJoinOf(value: string, a: Fact, b: Fact): boolean {
  const [text, first, second] = [foldWhiteSpace(value), foldWhiteSpace(a.value), foldWhiteSpace(b.value)];
  if (first === "" || second === "" || !text.startsWith(`${first} `) || !text.endsWith(` ${second}`)) return false;
  return /^(?:t\/as?|trading as)$/iu.test(text.slice(first.length + 1, text.length - second.length - 1));
}

// The proven joins of the proposer name and the trading name (Task 9n, sub-task 3, Nic, 2026-11-29), with the value
// that code gives each. Code accepts a join only when all of these are true:
// - exactly two mapped dispositions, of two facts, give a join-like value to one destination;
// - the destination is a whole Client.CompanyName question;
// - each value is exactly "<value of fact A> <marker> <value of fact B>", with white space folded, where the marker
//   is t/a, t/as, or trading as, in any case (Task 9ak). Code sends the value with the one form t/as;
// - fact A comes before fact B in the list of facts. Code cannot tell the two roles apart by their text, so the order
//   of the submission decides, and a reversed order is refused;
// - each fact value is in a quote piece of its own fact;
// - neither fact has another join-like disposition.
// Any other join-like value gets join-value. Known limit: code cannot prove that fact A is a name and fact B a trading
// name. The person sees the joined value and the conversion of code.
function joinsOf(
  kept: readonly Disposition[],
  byId: ReadonlyMap<string, { fact: Fact; index: number }>,
  ownerOf: (destination: Destination) => string | null,
  isCompanyName: (destination: Destination) => boolean,
): Map<Disposition, string> {
  const groups = new Map<string, Extract<Disposition, { state: "mapped" }>[]>();
  const perFact = new Map<string, number>();
  for (const disposition of kept) {
    if (disposition.state !== "mapped") continue;
    const entry = byId.get(disposition.factId);
    if (entry === undefined || !isJoinLike(entry.fact, disposition.value)) continue;
    perFact.set(disposition.factId, (perFact.get(disposition.factId) ?? 0) + 1);
    const owner = ownerOf(disposition.destination);
    if (owner === null) continue;
    groups.set(owner, [...(groups.get(owner) ?? []), disposition]);
  }
  const joins = new Map<Disposition, string>();
  const inOwnQuote = (fact: Fact) => {
    const value = foldWhiteSpace(fact.value);
    return value !== "" && quotePieces(fact).some((piece) => foldWhiteSpace(piece).includes(value));
  };
  for (const group of groups.values()) {
    if (group.length !== 2) continue;
    const [x, y] = [...group].sort((a, b) => byId.get(a.factId)!.index - byId.get(b.factId)!.index) as [Extract<Disposition, { state: "mapped" }>, Extract<Disposition, { state: "mapped" }>];
    if (x.factId === y.factId || perFact.get(x.factId) !== 1 || perFact.get(y.factId) !== 1) continue;
    if (!isCompanyName(x.destination) || !isCompanyName(y.destination)) continue;
    const [a, b] = [byId.get(x.factId)!.fact, byId.get(y.factId)!.fact];
    if (!isJoinOf(x.value as string, a, b) || !isJoinOf(y.value as string, a, b)) continue;
    const joined = `${foldWhiteSpace(a.value)} t/as ${foldWhiteSpace(b.value)}`;
    if (!inOwnQuote(a) || !inOwnQuote(b)) continue;
    joins.set(x, joined);
    joins.set(y, joined);
  }
  return joins;
}

// One condition answer beside the direct answer of a fact (Task 9n, sub-task C, Nic, 2026-11-29), such as a roof fact
// that answers the roof material and, by one step, whether any part of the roof is flat. Code accepts it only when all
// of these are true (review R1 and O3 of Task 9n):
// - the fact has exactly two dispositions, both mapped, to two destinations. So a fact has at most one condition
//   answer and one direct answer;
// - the direct answer is a direct answer of the fact: a text value that is the fact value, or a whole-token span of
//   the fact value, with white space folded and case ignored;
// - the condition answer goes to a whole Yes or No or choice question, has a conversion that is not empty, and its
//   value is not in the fact value as whole tokens. A copied value is a direct answer or a part, not a step;
// - no disposition goes to a number question. An amount and a condition beside it is the case of a gate from a sum
//   insured, which stays on the check of Task 9m;
// - no conversion names a part, so a split stays on the split check of T9e, and no conversion has the gate sentence.
// - the two questions share no option value, folded (review O5), and no quote piece of the fact holds a money amount
//   (reviews O6 and O9), so a sum insured stays on the gate path of Task 9m.
// The fact has no gate Yes and no proven split or "of which" part (the caller checks them first).
// Known limit (as in Task 9l): code cannot prove the step of the condition. The person sees the answer and its
// conversion in the review.
function isCondition(
  fact: Fact,
  list: readonly Disposition[],
  isChoiceQuestion: (destination: Destination) => boolean,
  isNumberQuestion: (destination: Destination) => boolean,
  optionsOf: (destination: Destination) => readonly string[],
): boolean {
  if (list.length !== 2) return false;
  // Review O6: a fact with a money amount in a quote piece stays on the gate path of Task 9m. Review O9: only a money
  // amount counts, so a count, a distance, or a number of storeys does not refuse a condition answer.
  if (quotePieces(fact).some((piece) => hasMoneyAmount(piece))) return false;
  const [first, second] = list as [Disposition, Disposition];
  if (first.state !== "mapped" || second.state !== "mapped") return false;
  if (fold(destinationLabel(first.destination)) === fold(destinationLabel(second.destination))) return false;
  const pair = [first, second];
  if (pair.some((disposition) => isNumberQuestion(disposition.destination))) return false;
  if (pair.some((disposition) => namesPart(disposition.conversion))) return false;
  if (pair.some((disposition) => disposition.conversion !== undefined && foldWhiteSpace(disposition.conversion).includes(GATE_YES_CONVERSION))) return false;
  const direct = (disposition: Extract<Disposition, { state: "mapped" }>) =>
    typeof disposition.value === "string" && (foldWhiteSpace(disposition.value) === foldWhiteSpace(fact.value) || isTokenOf(disposition.value, fact.value));
  const condition = (disposition: Extract<Disposition, { state: "mapped" }>) =>
    typeof disposition.value === "string" &&
    disposition.conversion !== undefined &&
    foldWhiteSpace(disposition.conversion) !== "" &&
    isChoiceQuestion(disposition.destination) &&
    !isTokenOf(disposition.value, fact.value);
  // Review O5: two questions that share an option value, folded, are two direct answers, not a direct answer and a step.
  const shared = new Set(optionsOf(first.destination).map(foldOption));
  if (optionsOf(second.destination).some((option) => shared.has(foldOption(option)))) return false;
  return (direct(first) && condition(second)) || (direct(second) && condition(first));
}

// For an answer with notOffered (slice 13 Task 44): code did not prove it. An option passes the check with a reason only, so an
// option with a number that is not in the quote opens here.
function isWithoutProof(mark: "number" | "text", issue: Draft | null, target: Target | null, context: Context): boolean {
  if (issue !== null) return (issue.kind === "unproven-conversion" && issue.formFailed === undefined) || (issue.kind === "misfit" && issue.reading === true);
  if (mark === "text") return false;
  const kind = target === null ? undefined : context.behaviour.get(fold(target.scoped.name))?.options.kind;
  return kind !== undefined && kind !== "none";
}

// The text of a mapped value: a composite shows each part with its name.
function valueText(value: MappedValue): string {
  return typeof value === "string" ? value : Object.entries(value).map(([part, text]) => `${part}: ${text}`).join(", ");
}

// One answer of an "answers" decision (Task 9aa). The checks of a mapped answer apply, but no issue goes to the list:
// the answer is accepted, chosen with the question's control, or declined.
function pickOf(fact: Fact, disposition: Extract<Disposition, { state: "mapped" }>, resolved: Resolved, context: Context): { pick: AnswerPick; target: Target | null } {
  const base = { value: valueText(disposition.value), conversion: disposition.conversion ?? null, answers: [] };
  if (!resolved.ok) return { pick: { ...base, name: resolved.name, formName: null, state: "blocked", issue: messageOf({ kind: resolved.kind, factId: fact.id, blocking: true, name: resolved.name }) }, target: null };
  if ("cover" in resolved) return { pick: { ...base, name: resolved.cover, formName: null, state: "blocked", issue: PICK_COVER_TEXT }, target: null };
  const { target } = resolved;
  const own = { ...base, name: partName(target, target.part), formName: target.scoped.name };
  if (isJoinLike(fact, disposition.value)) {
    return { pick: { ...own, state: "choose", issue: messageOf({ kind: "join-value", factId: fact.id, blocking: true, name: target.label }) }, target };
  }
  const { answers, issue } = checkMapped(fact, disposition, target, context, null, null);
  if (disposition.notOffered && isWithoutProof(disposition.notOffered, issue, target, context)) return { pick: { ...own, value: "", conversion: null, state: "choose", issue: NOT_RESTORED_MESSAGE }, target };
  if (issue === null) return { pick: { ...own, answers: answers.map(({ name, value }) => ({ name, value })), state: "offer", issue: null }, target };
  // A tick reading that code cannot prove is the model's value for the person's accept (Task 9v).
  if (issue.kind === "misfit" && issue.reading === true) return { pick: { ...own, answers: [{ name: issue.name, value: issue.value }], state: "offer", issue: TICK_READING_NOTE }, target };
  // A model's value that failed a form check keeps the question's control here (Task 9ai), as the issue did before.
  if (issue.kind === "unproven-conversion" && issue.formFailed !== undefined) {
    return { pick: { ...own, state: "choose", issue: messageOf({ kind: "bad-form", factId: fact.id, blocking: true, name: issue.name, form: issue.formFailed.form, value: issue.formFailed.value }) }, target };
  }
  // The pick shows the model's value, so it cannot offer the value of the submission. The person enters the value.
  if (issue.kind === "unproven-conversion" && issue.misread !== undefined) return { pick: { ...own, state: "choose", issue: misreadPickText(issue.value, issue.misread) }, target };
  // A value that code cannot prove is the model's value for the person's accept (Task 9l).
  if (issue.kind === "unproven-conversion") return { pick: { ...own, answers: issue.parts ?? [{ name: issue.name, value: issue.value }], state: "offer", issue: UNPROVEN_NOTE }, target };
  // An unclear text for a tick box gets the control of the box, which has no option list.
  if (issue.kind === "misfit" && isPlainTick(context.behaviour.get(fold(target.scoped.name)))) return { pick: { ...own, name: issue.name, state: "choose", issue: UNCLEAR_TICK_NOTE }, target };
  if (issue.kind === "misfit") return { pick: { ...own, name: issue.name, state: "choose", issue: messageOf(issue), options: issue.options }, target };
  return { pick: { ...own, state: "choose", issue: messageOf(issue) }, target };
}

function withMessage(issue: Draft): MappingIssue {
  return { ...issue, message: messageOf(issue) };
}

// The set with no item of the list. The same set comes back when it holds none of them.
function without<T>(items: Set<T>, out: readonly T[]): Set<T> {
  return out.some((item) => items.has(item)) ? new Set([...items].filter((item) => !out.includes(item))) : items;
}

// Run every check of the evidence contract on a mapping. The submission is the text that each quote must be in.
export function checkMapping(mapping: Mapping, submission: string, set: QuestionSet, quoteType: QuoteType, options: CheckOptions = {}): CheckedMapping {
  const issues: Draft[] = [];
  const found = quoteMatcher(submission);

  // A fact is kept only when quoteMatcher finds its quote, or each of its quote pieces, in the submission.
  const facts: Fact[] = [];
  const dropped = new Set<string>();
  for (const fact of mapping.facts) {
    if (found(quotePieces(fact))) facts.push(fact);
    else {
      dropped.add(fact.id);
      issues.push({ kind: "quote-not-found", factId: fact.id, blocking: false });
    }
  }
  const byId = new Map(facts.map((fact, index) => [fact.id, { fact, index }]));

  const kept: Disposition[] = [];
  const own = new Map<string, Disposition[]>();
  const notRestored = new Set<string>();
  for (const disposition of mapping.dispositions) {
    if (dropped.has(disposition.factId)) continue;
    if (!byId.has(disposition.factId)) {
      issues.push({ kind: "unknown-fact", factId: disposition.factId, blocking: false });
      continue;
    }
    kept.push(disposition);
    // An answer with no value stands beside the other answers of the fact (slice 13 Task 44).
    if (disposition.state === "mapped" && disposition.notRestored) {
      notRestored.add(disposition.factId);
      continue;
    }
    own.set(disposition.factId, [...(own.get(disposition.factId) ?? []), disposition]);
  }
  const resolver = new Resolver(set, quoteType);
  // True when the destination is a whole number question, the only question that can take an "of which" part.
  const isNumberQuestion = (destination: Destination): boolean => {
    const resolved = resolver.resolve(destination);
    if (!resolved.ok || !("target" in resolved)) return false;
    const type = parseControlType(resolved.target.scoped.controlType);
    return resolved.target.part === null && type !== null && NUMBER_QUESTION_TYPES.includes(type);
  };
  const behaviour = new Map(setBehaviour(set, quoteType).pages.flatMap((page) => page.questions.map((question) => [fold(question.name), question] as const)));
  // True when the destination is a whole question whose options are exactly Yes and No, as the set gives them (Task 9m).
  const isYesNoQuestion = (destination: Destination): boolean => {
    const resolved = resolver.resolve(destination);
    if (!resolved.ok || !("target" in resolved) || resolved.target.part !== null) return false;
    const type = parseControlType(resolved.target.scoped.controlType);
    if (type === "YesNo" || type === "YesNoDropDown") return true;
    const options = behaviour.get(fold(resolved.target.scoped.name))?.options;
    if (options?.kind !== "list" || options.values.length !== 2) return false;
    return [...options.values].map((value) => value.trim().toLowerCase()).sort().join(",") === "no,yes";
  };
  // A whole Yes or No question, or a whole choice question (Task 9n, sub-task C).
  const isChoiceQuestion = (destination: Destination): boolean => {
    const resolved = resolver.resolve(destination);
    if (!resolved.ok || !("target" in resolved) || resolved.target.part !== null) return false;
    const type = parseControlType(resolved.target.scoped.controlType);
    return type !== null && (CHOICE_TYPES.includes(type) || type === "YesNo" || type === "YesNoDropDown");
  };
  // The options of a whole question: its list, or the options of its data lookup that the browser read (review O5).
  const optionsOf = (destination: Destination): readonly string[] => {
    const resolved = resolver.resolve(destination);
    if (!resolved.ok || !("target" in resolved) || resolved.target.part !== null) return [];
    const own = behaviour.get(fold(resolved.target.scoped.name))?.options;
    if (own?.kind === "list") return own.values;
    if (own?.kind === "lookup") return options.lookups?.get(own.lookupId) ?? [];
    return [];
  };
  // The joins of the proposer name and the trading name that code proves (Task 9n, sub-task 3).
  const joins = joinsOf(
    kept,
    byId,
    (destination) => {
      const resolved = resolver.resolve(destination);
      return resolved.ok && "target" in resolved ? fold(partName(resolved.target, resolved.target.part)) : null;
    },
    (destination) => {
      const resolved = resolver.resolve(destination);
      return resolved.ok && "target" in resolved && resolved.target.part === null && fold(resolved.target.scoped.controlType ?? "") === fold("Client.CompanyName");
    },
  );
  // The part of the fact that each disposition of a split takes.
  const parts = new Map<Disposition, string>();
  // The subtraction of the disposition that takes the whole less an "of which" part (Task 9k), and of a part in a
  // second fact (Task 9r). blockedWholes holds each disposition of a whole whose value is not the proven remainder.
  const across = subLimitsAcross(submission, facts, own, isNumberQuestion, isYesNoQuestion);
  const remainders = new Map<Disposition, SubLimit>(across.remainders);
  const blockedWholes = across.blocked;
  // Task 9aa: the issue of each fact whose dispositions become the rows of an "answers" decision, and those dispositions.
  const pickIssues = new Map<string, { picks: AnswerPick[] }>();
  const picked = new Set<Disposition>();
  for (const fact of facts) {
    const all = own.get(fact.id) ?? [];
    if (all.length === 0 && !notRestored.has(fact.id)) issues.push({ kind: "no-disposition", factId: fact.id, blocking: true });
    // A proven join stands beside the other dispositions of the fact (Task 9n, sub-task 3).
    const list = all.filter((disposition) => !joins.has(disposition));
    if (list.length < 2) continue;
    // A gate Yes from a sum insured stands beside the other dispositions of the fact (Task 9m). The checks of a split
    // and of an "of which" part apply to the others.
    const gate = gateYesOf(fact, list, isYesNoQuestion, isNumberQuestion, new Set(across.remainders.keys()));
    const others = gate === null ? list : list.filter((disposition) => disposition !== gate);
    if (others.length < 2) continue;
    // An amount on its own question, and a question to the person about one gate (rule 11, Nic, 2026-12-31): the amount goes to
    // the body, and the gate gets its decision. A total of jewellery does not say if cover away from the home is required.
    const asked = others.filter((disposition) => disposition.state === "needs clarification" && disposition.destination !== undefined && isYesNoQuestion(disposition.destination));
    const amount = others.filter((disposition) => disposition.state === "mapped" && isNumberQuestion(disposition.destination));
    // A fact with two amounts can hold a part or a second cover, so it keeps its issue.
    const oneAmount = (fact.value.match(/\d[\d,]*(?:\.\d+)?/gu) ?? []).length === 1;
    if (gate === null && others.length === 2 && asked.length === 1 && amount.length === 1 && oneAmount) continue;
    const subLimit = subLimitParts(fact, others, isNumberQuestion);
    if (subLimit !== null) {
      for (const [disposition, part] of subLimit.parts) parts.set(disposition, part);
      remainders.set(subLimit.remainder, subLimit.subLimit);
      continue;
    }
    const split = splitParts(fact, others);
    if (split !== null) {
      for (const [disposition, part] of split) parts.set(disposition, part);
      continue;
    }
    // One condition answer beside the direct answer (Task 9n, sub-task C). It never combines with a gate Yes.
    if (gate !== null || !isCondition(fact, others, isChoiceQuestion, isNumberQuestion, optionsOf)) {
      // Task 9aa: when every disposition is mapped, each becomes an answer that the person accepts or declines.
      if (list.every((disposition) => disposition.state === "mapped")) {
        const issue = { kind: "many-dispositions" as const, factId: fact.id, blocking: true, picks: [] as AnswerPick[] };
        issues.push(issue);
        pickIssues.set(fact.id, issue);
        for (const disposition of list) picked.add(disposition);
      } else issues.push({ kind: "many-dispositions", factId: fact.id, blocking: true });
    }
  }

  // True when the fact has a mapped disposition, or a replacement by a later fact that has one (Task 9p, sub-task 1).
  // Code follows the chain of replacements. Each step must name a later fact (review of Task 9p). A loop, or a chain
  // that ends in no mapped fact, gives false.
  const endsMapped = (factId: string): boolean => {
    const seen = new Set<string>();
    const queue = [factId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const at = byId.get(id)?.index ?? -1;
      for (const disposition of own.get(id) ?? []) {
        if (disposition.state === "mapped") return true;
        if (disposition.state === "replaced" && (byId.get(disposition.replacedBy)?.index ?? -1) > at) queue.push(disposition.replacedBy);
      }
    }
    return false;
  };

  // The proof of the column of each tick box fact, once for each fact (Task 9v).
  const tickProofs = new Map<string, boolean>();
  const tickProven = (fact: Fact): boolean => {
    if (!needsTickProof(fact)) return true;
    if (!tickProofs.has(fact.id)) {
      const reading = proveTickReading(submission, fact);
      tickProofs.set(fact.id, reading.ok && foldOption(reading.word) === foldOption(fact.value));
    }
    return tickProofs.get(fact.id)!;
  };
  const context: Context = { behaviour, options, tickProven };
  // The value of the model for a fact that says no answer, when its decision has no value (slice 13 Task 44).
  const withoutAnswer = new Map<Draft, string>();
  const dispositions: Disposition[] = [];
  let answers: MappedAnswer[] = [];
  const cover: CheckedMapping["cover"] = {};
  const targets: { factId: string; target: Target; answers: MappedAnswer[] }[] = [];
  // The values of the fact that code offers for a model's value that failed a form check, with the in-play entry of
  // each (Task 9ai).
  const offers: { issue: Draft; entry: (typeof targets)[number] }[] = [];
  // The cover dates that go in the request fields. Each name is a CoverField.
  const covers: MappedAnswer[] = [];
  const person = nameMap(options.answers);
  // The answers of an "answers" decision, each with its target for the in-play check (Task 9aa).
  const pickTargets: { pick: AnswerPick; target: Target }[] = [];

  for (const disposition of kept) {
    const entry = byId.get(disposition.factId);
    if (entry === undefined) continue;
    const { fact, index } = entry;
    switch (disposition.state) {
      case "not mapped":
        issues.push({ kind: "unresolved", state: disposition.state, factId: fact.id, blocking: true });
        dispositions.push(disposition);
        break;
      case "needs clarification": {
        dispositions.push(disposition);
        if (disposition.destination === undefined) {
          issues.push({ kind: "unresolved", state: disposition.state, factId: fact.id, blocking: true });
          break;
        }
        const resolved = resolver.resolve(disposition.destination);
        if (!resolved.ok) {
          issues.push({ kind: resolved.kind, factId: fact.id, blocking: true, name: resolved.name });
          break;
        }
        issues.push(clarifyIssue(fact, "cover" in resolved ? resolved.cover : resolved.target, context, disposition.conversion));
        // The in-play check of a mapped target also applies. The clarification gives no answer.
        if ("target" in resolved) targets.push({ factId: fact.id, target: resolved.target, answers: [] });
        break;
      }
      case "not relevant":
        dispositions.push(disposition);
        break;
      case "replaced": {
        const later = byId.get(disposition.replacedBy);
        if (later === undefined || later.index <= index || !endsMapped(disposition.replacedBy)) {
          issues.push({ kind: "bad-replacement", factId: fact.id, blocking: true });
        }
        dispositions.push(disposition);
        break;
      }
      case "mapped": {
        if (picked.has(disposition)) {
          dispositions.push(disposition);
          const pick = pickOf(fact, disposition, resolver.resolve(disposition.destination), context);
          pickIssues.get(fact.id)!.picks.push(pick.pick);
          if (pick.target !== null) pickTargets.push({ pick: pick.pick, target: pick.target });
          break;
        }
        const resolved = resolver.resolve(disposition.destination);
        if (!resolved.ok) {
          issues.push({ kind: resolved.kind, factId: fact.id, blocking: true, name: resolved.name });
          dispositions.push(disposition);
          break;
        }
        const openWithNoValue = () => {
          dispositions.push(disposition);
          const isCover = "cover" in resolved;
          const name = isCover ? coverAnswerName(resolved.cover) : partName(resolved.target, resolved.target.part);
          const hasParts = !isCover && resolved.target.part === null && compositeSuffixes(resolved.target.scoped.controlType).length > 0;
          issues.push({ kind: "unproven-conversion", factId: fact.id, blocking: true, name, value: "", conversion: "", notRestored: true, ...(isCover ? { cover: resolved.cover } : {}), ...(hasParts ? { parts: [] } : {}) });
          if (!isCover) targets.push({ factId: fact.id, target: resolved.target, answers: [] });
          // The person's answer to a cover date goes to the request field, as for any other date that code cannot prove.
          const given = person.get(fold(name));
          if (isCover && given !== undefined && isIsoDate(given)) covers.push({ factId: fact.id, name: resolved.cover, value: given });
        };
        if (disposition.notRestored) {
          openWithNoValue();
          break;
        }
        const joined = joins.get(disposition);
        if (joined === undefined && "target" in resolved && isJoinLike(fact, disposition.value)) {
          issues.push({ kind: "join-value", factId: fact.id, blocking: true, name: resolved.target.label, value: valueText(disposition.value) });
          dispositions.push(disposition);
          break;
        }
        // The whole of a proven "of which" part in a second fact takes only the whole less the part (Task 9r).
        if (blockedWholes.has(disposition) && "target" in resolved) {
          const offer = across.offers.get(disposition);
          issues.push({
            kind: "sub-limit-value",
            factId: fact.id,
            blocking: true,
            name: resolved.target.label,
            ...(blockedWholes.get(disposition) === true ? { whole: true as const } : {}),
            ...(offer === undefined ? {} : { ofWhich: offer }),
          });
          dispositions.push(disposition);
          break;
        }
        // A proven join takes the value and the conversion of code.
        const checked = joined === undefined ? disposition : { ...disposition, value: joined, conversion: JOIN_CONVERSION };
        const outcome: Outcome & { sent?: string } =
          "cover" in resolved
            ? coverOutcome(fact, checked, resolved.cover, options)
            : checkMapped(fact, checked, resolved.target, context, parts.get(disposition) ?? null, remainders.get(disposition) ?? null, joined !== undefined);
        if (disposition.notOffered && joined === undefined && isWithoutProof(disposition.notOffered, outcome.issue, "target" in resolved ? resolved.target : null, context)) {
          openWithNoValue();
          if (outcome.issue?.kind === "unproven-conversion" && outcome.issue.yesNo === "no-answer") withoutAnswer.set(issues.at(-1)!, outcome.issue.value);
          break;
        }
        dispositions.push(outcome.disposition);
        // A cover date goes to the request field: a proved date, or the person's answer to its decision (Task 9l).
        if ("cover" in resolved && outcome.sent !== undefined) covers.push({ factId: fact.id, name: resolved.cover, value: outcome.sent });
        if (outcome.issue !== null) {
          issues.push(outcome.issue);
          // A misfit, or a value that code cannot prove (Task 9l), gets the in-play check of a clarification with the
          // same destination. It gives no answer.
          if ((outcome.issue.kind === "misfit" || outcome.issue.kind === "unproven-conversion") && "target" in resolved) {
            const entry = { factId: fact.id, target: resolved.target, answers: [] as MappedAnswer[] };
            targets.push(entry);
            if (outcome.issue.kind === "unproven-conversion" && (outcome.issue.formFailed !== undefined || outcome.issue.misread !== undefined)) offers.push({ issue: outcome.issue, entry });
          }
          break;
        }
        if ("target" in resolved) targets.push({ factId: fact.id, target: resolved.target, answers: outcome.answers });
        answers.push(...outcome.answers);
        break;
      }
    }
  }

  // Review R2 of Task 9ai: an offer whose value another fact already gives to the same name is the same answer. The
  // offer then gives that answer too, so no false conflict shows. The body does not change, because it already holds
  // the value. A different value keeps the conflict of Task 9l.
  // Review R1 of Task 9ai: an offer on a table cell whose row has no other answer keeps the blocking bad-form issue.
  // With no answer, a later row is not in play, so the offer would become a "not in play" issue that does not block. Code
  // does not let the offered value put the row in play, because a value that the person did not accept must not drive
  // a trigger.
  for (const { issue, entry } of offers) {
    if (issue.kind !== "unproven-conversion" || (issue.formFailed === undefined && issue.misread === undefined)) continue;
    const at = issues.indexOf(issue);
    const same = answers.some((answer) => answer.factId !== issue.factId && fold(answer.name) === fold(issue.name) && answer.value === issue.value);
    if (same && issue.factId !== null) {
      issues.splice(at, 1);
      const answer: MappedAnswer = { factId: issue.factId, name: issue.name, value: issue.value };
      entry.answers.push(answer);
      answers.push(answer);
      continue;
    }
    // A misread value keeps its decision, also in a row with no other answer. The waiting decision keeps the row in play.
    if (issue.formFailed === undefined) continue;
    const { row, scoped } = entry.target;
    if (row === null || scoped.parent === null) continue;
    const prefix = fold(`${scoped.parent}_`);
    const inRow = (name: string) => fold(name).startsWith(prefix) && rowOf(fold(name)) === row;
    if (answers.some((answer) => inRow(answer.name)) || Object.keys(options.answers ?? {}).some(inRow)) continue;
    issues.splice(at, 1, { kind: "bad-form", form: issue.formFailed.form, factId: issue.factId, blocking: true, name: issue.name, value: issue.formFailed.value });
    targets.splice(targets.indexOf(entry), 1);
  }

  // The model asks about one fact, and another fact gives the same answer or has its own decision. The other fact then keeps its
  // place, and the fact stays open as one that the model asked about. A different answer of another fact is a conflict below.
  // This runs before the claims check, so that no such fact turns that check off.
  issues.forEach((issue, index) => {
    if (issue.kind !== "misfit" || issue.asked !== true) return;
    const same = answers.some((answer) => answer.factId !== issue.factId && fold(answer.name) === fold(issue.name) && foldOption(answer.value) === foldOption(issue.value));
    const waits = issues.some((other) => other.kind === "unproven-conversion" && other.factId !== issue.factId && fold(other.name) === fold(issue.name));
    if (same || waits) issues[index] = { kind: "unresolved", state: "needs clarification", factId: issue.factId, blocking: true };
  });

  // A No to claims beside a claim that the submission lists (claims-answer.ts). The fact of the claim becomes a misfit of the
  // question, so the No leaves the body below, and one conflict decision shows both facts.
  const days = [todayIso(options.now), ...covers.filter((answer) => answer.name === "inceptionDate").map((answer) => answer.value)];
  for (const { factId, target, answers: given } of [...targets]) {
    const [answer] = given;
    const fact = byId.get(factId)?.fact;
    if (answer === undefined || fact === undefined || given.length !== 1 || fold(answer.value) !== "NO" || !answers.includes(answer)) continue;
    if (!isYesNoQuestion({ kind: "question", name: target.scoped.name }) || issues.some((issue) => issue.kind === "misfit" && fold(issue.name) === fold(answer.name))) continue;
    // The question gives the subject. The words of the form can name more subjects than the question.
    const question = target.scoped.question.text ?? "";
    if (!asksForClaims(question)) continue;
    const isReplaced = (id: string) => (own.get(id) ?? []).some((disposition) => disposition.state === "replaced");
    const claim = listedClaim({ question, facts: facts.filter((other) => other.id !== factId && !isReplaced(other.id)), days });
    if (claim === null) continue;
    issues.push({ kind: "misfit", factId: claim.id, blocking: true, name: answer.name, value: claim.value, options: ["Yes", "No"] });
    targets.push({ factId: claim.id, target, answers: [] });
  }

  // The person's answer wins (plan Task 6). A mapped answer that differs from it is a conflict that does not block,
  // because the person already decided. The mapped answer leaves the body.
  answers = answers.filter((answer) => {
    const own = person.get(fold(answer.name));
    if (own === undefined || own === answer.value) return true;
    issues.push({ kind: "conflict", factId: answer.factId, with: null, blocking: false, name: answer.name });
    return false;
  });

  // Two facts that give one name different values conflict. Core matches a name with no regard to case. A cover
  // date of the request has its own key, so it cannot meet an answer name. The first fact keeps the name.
  const first = new Map<string, MappedAnswer>();
  const conflicted = new Set<string>();
  const keyed = [...answers.map((answer) => ({ key: fold(answer.name), answer })), ...covers.map((answer) => ({ key: `cover ${answer.name}`, answer }))];
  for (const { key, answer } of keyed) {
    const earlier = first.get(key);
    if (earlier === undefined) {
      first.set(key, answer);
      if (key.startsWith("cover ")) cover[answer.name as CoverField] = { factId: answer.factId, value: answer.value };
    }
    else if (earlier.value !== answer.value && earlier.factId !== answer.factId && !conflicted.has(`${answer.factId} ${earlier.factId}`)) {
      conflicted.add(`${answer.factId} ${earlier.factId}`);
      issues.push({ kind: "conflict", factId: answer.factId, with: earlier.factId, blocking: true, name: answer.name });
    }
  }

  // A misfit fact and a fitted answer of another fact on one name conflict (review R1 of Task 9q, 2026-11-30). Before, the
  // fitted answer went to the body beside the misfit decision, and the person's pick for the misfit replaced it unseen.
  // Now the fitted answer leaves the body, and the conflict decision shows both facts and every option of the question.
  // A value that code cannot prove does the same (review of Task 9l).
  // A fact that says no answer needs no decision when another fact clearly gives the same answer. An opposite answer or a
  // limit in one of the facts keeps its decision.
  const agreed = issues.filter((issue) => issue.kind === "unproven-conversion" && (issue.yesNo === "no-answer" || withoutAnswer.has(issue)) && answers.some((answer) => fold(answer.name) === fold(issue.name) && answer.value === (withoutAnswer.get(issue) ?? issue.value)));
  for (const issue of agreed) issues.splice(issues.indexOf(issue), 1);
  // Another fact gives the date, so the date goes to the body, and the fact with a part of the date stays open as a fact that
  // the model asked about. An offer beside it could replace the proven date unseen.
  issues.forEach((issue, index) => {
    if (issue.kind === "derive" && issue.derivation === "date" && (answers.some((answer) => fold(answer.name) === fold(issue.name)) || issues.some((other) => other.kind === "unproven-conversion" && fold(other.name) === fold(issue.name)))) {
      issues[index] = { kind: "unresolved", state: "needs clarification", factId: issue.factId, blocking: true };
    }
  });
  const misfitOf = new Map<string, string>();
  for (const issue of issues) if ((issue.kind === "misfit" || issue.kind === "unproven-conversion") && issue.blocking && issue.factId !== null && !misfitOf.has(fold(issue.name))) misfitOf.set(fold(issue.name), issue.factId);
  const misfitPairs = new Set<string>();
  answers = answers.filter((answer) => {
    const owner = misfitOf.get(fold(answer.name));
    if (owner === undefined || owner === answer.factId) return true;
    if (!misfitPairs.has(`${owner} ${answer.factId}`)) {
      misfitPairs.add(`${owner} ${answer.factId}`);
      issues.push({ kind: "conflict", factId: owner, with: answer.factId, blocking: true, name: answer.name, misfit: true, withValue: answer.value });
    }
    return false;
  });

  // In play: the defaults, then the mapped answers, then the person's answers, as the body lays them. An answer that
  // is not in play leaves the body. A rule can read that answer, and a cell answer adds its row, so code works out the
  // triggers again on the body without it. Then an answer can leave, or come back when its question is in play again.
  // Code repeats until the hidden answers do not change. A repeated set of hidden answers stops the loop, so it ends.
  const { columnParents } = quoteScope(set, quoteType);
  type Pass = { inPlay: ReturnType<typeof questionsInPlay>; shown: Set<string>; maybe: Set<string>; given: Map<string, string> };
  // Core shows the cells of a later row only when an answer names the row. A cell that waits for the person has no answer yet, so
  // it counts here as an empty one. The body does not get it.
  const waiting = issues.flatMap((issue): [string, string][] => ((issue.kind === "misfit" || issue.kind === "derive" || issue.kind === "unproven-conversion") && issue.blocking && ROW_SUFFIX.test(issue.name) ? [[issue.name, ""]] : []));
  const evaluate = (hidden: ReadonlySet<MappedAnswer>): Pass => {
    // Of two facts that give one name different values, the body sends the first until the person picks one (useIngest,
    // sendDraft). So the triggers read the first value too (review R1 of Task 9s).
    const sent = firstAnswers(answers.filter((answer) => !hidden.has(answer)));
    const bodyAnswers = foldedAnswers(
      waiting,
      options.defaults,
      sent.map((answer) => [answer.name, answer.value] as const),
      options.answers,
    );
    const inPlay = questionsInPlay(set, bodyAnswers, quoteType, { now: options.now });
    return {
      inPlay,
      shown: new Set(inPlay.questions.map((question) => fold(question.name))),
      maybe: new Set(inPlay.unknown.map((question) => fold(question.name))),
      given: nameMap(sent, options.answers),
    };
  };
  const hiddenKey = (hidden: ReadonlySet<MappedAnswer>) => answers.flatMap((answer, index) => (hidden.has(answer) ? [index] : [])).join(",");
  let hidden = new Set<MappedAnswer>();
  let pass = evaluate(hidden);
  const seen = new Set<string>([hiddenKey(hidden)]);
  for (;;) {
    let next = new Set(hidden);
    for (const { target, answers: produced } of targets) {
      const owner = fold(target.owner);
      if (pass.shown.has(owner) || pass.maybe.has(owner)) next = without(next, produced);
      else if (findGate(set, target, pass.given, pass.shown, pass.maybe, columnParents, behaviour) === null) for (const answer of produced) next.add(answer);
    }
    const key = hiddenKey(next);
    if (key === hiddenKey(hidden) || seen.has(key)) break;
    seen.add(key);
    hidden = next;
    pass = evaluate(hidden);
  }

  // The issues of the last pass. After a repeated set, a hidden answer whose question is in play goes back, and the
  // question counts as possibly in play. Each fact ends with its answer in the body, or with an issue.
  const placed: Draft[] = [];
  for (const { factId, target, answers: produced } of targets) {
    const owner = fold(target.owner);
    const isHidden = produced.some((answer) => hidden.has(answer));
    if (pass.shown.has(owner) || pass.maybe.has(owner)) {
      if (isHidden || pass.maybe.has(owner)) placed.push({ kind: "in-play-unknown", factId, blocking: false, name: target.owner });
      hidden = without(hidden, produced);
      continue;
    }
    const gate = isHidden ? null : findGate(set, target, pass.given, pass.shown, pass.maybe, columnParents, behaviour);
    if (gate !== null) {
      placed.push({ kind: "gate", factId, blocking: true, name: target.owner, ...gate });
    } else {
      // Core's check does not ask a question that is not in play, so its answer leaves the body.
      placed.push({ kind: "not-in-play", factId, blocking: false, name: target.owner });
      for (const answer of produced) hidden.add(answer);
      // No gate can show the question, so its misfit does not block, and only the not-in-play issue shows (Nic,
      // 2026-11-27). With a gate, both issues stay, so that the gate decision comes first.
      // A split fact can have a misfit on each of its questions, so the name finds the misfit of this target.
      const name = fold(partName(target, target.part));
      // A derive issue waits for its question in the same way (T9f), and so does a value that code cannot prove (Task 9l).
      const misfit = issues.findIndex(
        (issue) => (issue.kind === "misfit" || issue.kind === "derive" || issue.kind === "unproven-conversion") && issue.factId === factId && fold(issue.name) === name,
      );
      if (misfit >= 0) {
        issues.splice(misfit, 1);
        // The conflict of the misfit with a fitted answer waits in the same way (review R1 of Task 9q).
        for (let index = issues.length - 1; index >= 0; index -= 1) {
          const item = issues[index]!;
          if (item.kind === "conflict" && item.misfit === true && item.factId === factId && fold(item.name) === name) issues.splice(index, 1);
        }
      }
    }
  }
  const { inPlay } = pass;
  // An answer of an "answers" decision whose question is not in play cannot be accepted (Task 9aa).
  for (const { pick, target } of pickTargets) {
    const owner = fold(target.owner);
    if (!pass.shown.has(owner) && !pass.maybe.has(owner)) pick.state = "not-in-play";
  }

  answers = answers.filter((answer) => !hidden.has(answer));
  const all = nameMap(options.defaults, answers, options.answers);
  issues.push(...placed, ...requiredIssues(inPlay.questions, true, all, behaviour), ...requiredIssues(inPlay.unknown, "unknown", all, behaviour));
  return { facts, dispositions, answers, cover, issues: issues.map(withMessage) };
}
