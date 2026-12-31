import type { EnvironmentName } from "../../domain/environments";
import type { Step, StepResult } from "../../domain/proposal";
import { localDate } from "../../domain/quote/quote-answers";
import { backDate, type AfterAnswer, type BeforeAnswer } from "../../domain/quote/quote-proposal";
import { plural } from "../text";
import type { QuoteRunDetail } from "./quote-step";
import type { QuoteWrite } from "./useQuoteWrite";

// The words and the values of the proposal and the result of a quote, an adjustment, and a renewal.

export const QUOTE_PROPOSAL_VIEW_TEXT = {
  waiting: "The proposal shows here when the check is Valid.",
  steps: "Write steps",
  quoteSummary: (count: number) => `New business quote with ${plural(count, "answer", "answers")}`,
  landsOn: "Lands on",
  newCase: "A new case of the scheme",
  noCase: "No case yet.",
  fromDraft: (count: number) => `From the submission and your decisions: ${plural(count, "answer", "answers")}`,
  // A form with no submission (slice 13 Task 47).
  fromAnswers: (count: number) => `From your answers: ${plural(count, "answer", "answers")}`,
  atDefault: (count: number) => `Left at the scheme default: ${plural(count, "answer", "answers")}`,
  showAnswers: (count: number) => `Show the ${plural(count, "answer", "answers")} of the draft, each with its default and its value`,
  answersTable: "Answers of the draft",
  coverDates: "Cover dates sent in the request:",
  inception: "inception",
  expiry: "expiry",
  confirmText: (environment: EnvironmentName, attach: boolean) =>
    `Creates 1 new business quote on ${environment}${attach ? ", then attaches 1 file to it" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the quote.`,
  attachSummary: "The submission, to the new case",
  newRecord: "The new case record from step 1",
  noFile: "Before: no file on the case.",
  file: "File",
  size: "Size",
  dependsOn: (n: number) => `Depends on step ${n}`,
  runsAfter: "It runs when the quote is done or held, because the record exists in both cases.",
  visible: "Visible to agents and clients",
  include: (n: number) => `Include step ${n}`,
  attachResult: "Attach result",
  result: "Quote result",
  notRun: "Not run",
  running: "Assist is making the quote.",
  premium: (amount: number, currency: string) => `Total premium ${amount.toFixed(2)} ${currency}`,
  premiumHidden: "Total premium not shown while the record is referred.",
  errors: "Errors from the platform",
  differences: "Read-back differences",
  documents: "Assist cannot read which documents and emails the platform produced. Check the case screen.",
  // Slice 5 Task 24: on the result of a quote request.
  runAgain: "Run again",
  runAgainHint: "Run again sends the same answers again. It reads the scheme defaults again and runs the check. Assist writes nothing until you confirm again. Each run with no client picked makes a new client.",
} as const;

export const ADJUSTMENT_VIEW_TEXT = {
  label: "Create the adjustment",
  summary: (count: number) => `Adjustment with ${plural(count, "changed answer", "changed answers")}. Every other answer stays as it is on the case.`,
  landsOn: (caseId: number, caseRecordId: number) => `Case ${caseId}: a new record, from the latest record ${caseRecordId}`,
  date: "Effective date",
  fromFact: "From the submission.",
  setByYou: "Set by you.",
  noDate: "No date in the submission. With no date, the platform uses today once the cover has started, or else the start of the cover.",
  // Quote request plan Task 25: the ExpiryDate of an adjustment body, with the expiry of the latest record before it.
  expiry: (date: string, before: string | null) =>
    `Expiry date: ${before === null ? "not on the case" : `${before} on the case`}, ${date} from the quote request. The platform sets it on the new record.`,
  // Task 25 review: an effective date from the submission that the platform may use to back-date the adjustment.
  beforeToday: "This date is before today. If the scheme allows back-dating, SchemeServe rates the adjustment from this date.",
  notAfterStart: (start: string) =>
    `This date is on or before ${start}, the start of the latest record. If the scheme allows back-dating, SchemeServe rates the adjustment from this date.`,
  answersTable: "Answers that change",
  before: "Before, from the case",
  noAnswer: "No answer on the case",
  confirmText: (caseId: number | undefined, environment: EnvironmentName, attach: boolean) =>
    `Creates 1 adjustment of ${caseId === undefined ? "the open case" : `case ${caseId}`} on ${environment}${attach ? ", then attaches 1 file to its new record" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the adjustment.`,
  attachSummary: "The submission, to the new record of the adjustment",
  runsAfter: "It runs when the adjustment is done or held, because the new record exists in both cases.",
  result: "Adjustment result",
  running: "Assist is making the adjustment.",
} as const;

export const RENEWAL_VIEW_TEXT = {
  label: "Create the renewal",
  summary: (count: number) => `Renewal with ${plural(count, "changed answer", "changed answers")}. Every other answer stays as it is on the case.`,
  landsOn: (caseId: number, caseRecordId: number) => `Case ${caseId}: a new record, from the latest record ${caseRecordId}`,
  start: "The platform starts the renewal on the renewal date of the case.",
  confirmText: (caseId: number | undefined, environment: EnvironmentName, attach: boolean) =>
    `Creates 1 renewal of ${caseId === undefined ? "the open case" : `case ${caseId}`} on ${environment}${attach ? ", then attaches 1 file to its new record" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the renewal.`,
  attachSummary: "The submission, to the new record of the renewal",
  runsAfter: "It runs when the renewal is done or held, because the new record exists in both cases.",
  result: "Renewal result",
  running: "Assist is making the renewal.",
} as const;

// The texts that differ by purpose.
export function purposeText(write: Pick<QuoteWrite, "purpose">) {
  if (write.purpose === "renewal") return RENEWAL_VIEW_TEXT;
  if (write.purpose === "adjustment") return ADJUSTMENT_VIEW_TEXT;
  return QUOTE_PROPOSAL_VIEW_TEXT;
}

export const SOURCE_LABEL: Readonly<Record<AfterAnswer["source"], string>> = {
  default: "Default",
  fact: "Submission",
  clef: "Clef",
  person: "You",
  case: "Case",
  derived: "Worked out by code",
  convention: "Scheme convention",
  request: "Request",
};

export function beforeText(before: BeforeAnswer | undefined): string {
  if (before === undefined || before.kind === "none" || before.value === null) return "No default";
  if (before.kind === "token") return `${before.value} (date token, sent as the date of today)`;
  if (before.kind === "placeholder") return `${before.value} (placeholder, not sent)`;
  return before.value;
}

export type StepValues = { before: Record<string, BeforeAnswer>; after: Record<string, AfterAnswer>; answerCount: number; inceptionDate?: string; expiryDate?: string };

export function valuesOf(step: Step): StepValues {
  const before = (step.before?.answers ?? {}) as Record<string, BeforeAnswer>;
  const after = (step.after?.answers ?? {}) as Record<string, AfterAnswer>;
  const answerCount = typeof step.after?.answerCount === "number" ? step.after.answerCount : 0;
  const values: StepValues = { before, after, answerCount };
  if (typeof step.after?.inceptionDate === "string") values.inceptionDate = step.after.inceptionDate;
  if (typeof step.after?.expiryDate === "string") values.expiryDate = step.after.expiryDate;
  return values;
}

// A size in bytes, or in KB from 1 KB, rounded up.
export function sizeText(bytes: number): string {
  return bytes < 1024 ? `${plural(bytes, "byte", "bytes")}` : `${Math.ceil(bytes / 1024)} KB`;
}

// The answers of the step of an adjustment or a renewal, and the line of a new expiry date.
export function caseValuesOf(step: Step) {
  const before = (step.before?.answers ?? {}) as Record<string, { value: string | null }>;
  const after = (step.after?.answers ?? {}) as Record<string, AfterAnswer>;
  const caseRecordId = typeof step.before?.caseRecordId === "number" ? step.before.caseRecordId : null;
  const expiry = typeof step.after?.expiryDate === "string" ? ADJUSTMENT_VIEW_TEXT.expiry(step.after.expiryDate, typeof step.before?.expiryDate === "string" ? step.before.expiryDate : null) : undefined;
  return { before, after, names: Object.keys(after), caseRecordId, expiry };
}

// The notes of the effective date: where it comes from, and whether SchemeServe can back-date the adjustment.
export function dateNotes(step: Step, { effectiveDate, effectiveFromFact }: Pick<QuoteWrite, "effectiveDate" | "effectiveFromFact">) {
  let note: string = ADJUSTMENT_VIEW_TEXT.noDate;
  if (effectiveFromFact) note = ADJUSTMENT_VIEW_TEXT.fromFact;
  else if (effectiveDate !== "") note = ADJUSTMENT_VIEW_TEXT.setByYou;
  const start = typeof step.before?.inceptionDate === "string" ? step.before.inceptionDate : null;
  const back = backDate(effectiveDate, start, localDate(new Date()));
  const backNote = back === "not-after-start" && start !== null ? ADJUSTMENT_VIEW_TEXT.notAfterStart(start) : back === "before-today" ? ADJUSTMENT_VIEW_TEXT.beforeToday : null;
  return { note, backNote };
}

// What Confirm does, in words.
// The count of the changes that Confirm makes. The person can leave out the attach step.
export function changeCount({ proposal, attachIncluded }: Pick<QuoteWrite, "proposal" | "attachIncluded">): number {
  return (proposal?.change.steps ?? []).filter((step) => step.operation !== "case.attach-file" || attachIncluded).length;
}

export function confirmTextOf(step: Step, caseId: number | undefined, environment: EnvironmentName, attach: boolean): string {
  if (step.operation === "quote.renew") return RENEWAL_VIEW_TEXT.confirmText(caseId, environment, attach);
  if (step.operation === "quote.adjust") return ADJUSTMENT_VIEW_TEXT.confirmText(caseId, environment, attach);
  return QUOTE_PROPOSAL_VIEW_TEXT.confirmText(environment, attach);
}

export function messageLines(step: StepResult): string[] {
  return step.message ? step.message.split("\n") : [];
}

// The record of a finished quote and the line of its premium. A referred or a declined record shows no premium.
export function quoteResultOf(detail: QuoteRunDetail | undefined) {
  const result = detail?.result;
  const record = result && (result.kind === "done" || result.kind === "held") ? result.record : null;
  if (record === null) return { result, record };
  const isHidden = record.referred || record.recordStatus === "Declined";
  return { result, record, premium: isHidden ? QUOTE_PROPOSAL_VIEW_TEXT.premiumHidden : QUOTE_PROPOSAL_VIEW_TEXT.premium(record.totalPremium, record.currency) };
}

// The differences from a Postman call (slice 5 spec, "Differences from a Postman call"). The proposal of a quote request
// shows them once.
export const POSTMAN_NOTE_TEXT = {
  label: "Differences from a Postman call",
  lines: [
    "Assist sends the scheme defaults for the questions that the body does not answer. A date token such as Today goes out as a date. A placeholder such as - Select - is left out. Postman sends only the body. Core falls back to the default in both cases, so the result is expected to be the same. A rule that reads a placeholder may differ.",
    "Assist sends _Row#<n> names only. Core drops _Row<n> cells on the write.",
    "Assist leaves out an answer whose question is out of play. Postman sends it.",
  ],
  // An adjustment or a renewal body (quote request plan Task 25). The first line replaces the first line above.
  caseFirst:
    "Assist sends only the answers that differ from the latest record of the case. Postman sends every answer of the body. SchemeServe takes each answer that is not sent from the latest record, so the answers are expected to be the same.",
  // Task 25 review: Core sets the start from an inception date answer only when it gets one (CaseRecordCreationService.cs:522-524).
  caseDate:
    "An answer that equals the latest record is not sent, for example the answer of an inception date question. SchemeServe can then use a different start date than for a Postman call, and the premium can differ.",
} as const;

// The lines for the proposal of a quote request. forCase is true for an adjustment or a renewal.
export function postmanLines(forCase: boolean): readonly string[] {
  return forCase ? [POSTMAN_NOTE_TEXT.caseFirst, POSTMAN_NOTE_TEXT.caseDate, ...POSTMAN_NOTE_TEXT.lines.slice(1)] : POSTMAN_NOTE_TEXT.lines;
}
