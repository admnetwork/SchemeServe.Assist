import type { EnvironmentName } from "../../domain/environments";
import type { Step, StepResult } from "../../domain/proposal";
import { localDate } from "../../domain/quote/quote-answers";
import { backDate, type AfterAnswer, type BeforeAnswer } from "../../domain/quote/quote-proposal";
import { plural } from "../text";
import type { AnswerNotes } from "./answer-notes";
import type { QuoteRunDetail } from "./quote-step";
import type { QuoteWrite } from "./useQuoteWrite";

// The words and the values of the proposal and the result of a quote, an adjustment, and a renewal.

export const amountText = (amount: number) => amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The attach step of a submission with edits.
export const ATTACH_EDITED_TEXT = "The original goes to the case, and not your edits.";

export const QUOTE_PROPOSAL_VIEW_TEXT = {
  label: "Create the quote",
  waiting: "The proposal shows here when the check is Valid.",
  checkedAt: (time: string) => `The check was Valid at ${time}, before Confirm.`,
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
  inception: (date: string) => `Inception date in the request: ${date}`,
  expiry: (date: string) => `Expiry date in the request: ${date}`,
  confirmText: (environment: EnvironmentName, attach: boolean) =>
    `Creates 1 new business quote on ${environment}${attach ? ", then attaches 1 file to it" : ""}. Then the platform runs the rules of the scheme, and may refer or decline the quote.`,
  attachLabel: "Attach the file",
  attachSummary: "The submission, to the new case",
  newRecord: "The new case record from step 1",
  noFile: "No case yet, so no file.",
  noRecordFile: "No new record yet, so no file.",
  file: "File",
  size: "Size",
  dependsOn: (n: number) => `Depends on step ${n}`,
  runsAfter: "It runs when the quote is done or held, because the record exists in both cases.",
  visible: "Visible to agents and clients",
  attachResult: "Attach result",
  result: "Quote result",
  notRun: "Not run",
  running: "Assist is making the quote.",
  premium: (amount: number, currency: string) => `Total premium ${amountText(amount)} ${currency}`,
  premiumHidden: "Total premium not shown while the record is referred.",
  errors: "Errors from the platform",
  readBack: "Answers sent and stored",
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
  latest: (caseRecordId: number | null) => `Latest record: ${caseRecordId ?? "not known"}`,
  newRecord: (date: string) => (date === "" ? "New record: adjustment, with no effective date" : `New record: adjustment, effective ${date}`),
  changed: (count: number) => `Answers that change: ${count}`,
  stay: (count: number) => `Answers that stay as they are on the case: ${count}`,
  // Q8 of slice 19. The period is that of the latest record. After an earlier adjustment, that record can start later than the
  // policy.
  periodLabel: "Policy period",
  period: (start: string, end: string) => `Policy period on the latest record: ${start} to ${end}.`,
  inside: "The effective date is in this period.",
  outside: "The effective date is not in this period.",
  noPeriod: "The latest record does not give a policy period, so Assist cannot check the effective date.",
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
  newRecord: "New record: renewal, from the renewal date of the case",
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

// The policy period of the latest record, as days, or null when the record does not give both dates.
export type PolicyPeriod = { start: string; end: string };

const DAY = /^\d{4}-\d{2}-\d{2}(?=T|$)/;
const dayOf = (value: string | null | undefined): string | undefined => DAY.exec(value ?? "")?.[0];

export function periodOf(start: string | null | undefined, end: string | null | undefined): PolicyPeriod | null {
  const [first, last] = [dayOf(start), dayOf(end)];
  return first === undefined || last === undefined || last < first ? null : { start: first, end: last };
}

// The line of the period, and whether the effective date is in it. isOutside is true only when code compared the two. It blocks
// nothing, because SchemeServe decides which date it accepts.
export function periodLine(period: PolicyPeriod | null, effectiveDate: string): { text: string; isOutside: boolean } {
  if (period === null) return { text: ADJUSTMENT_VIEW_TEXT.noPeriod, isOutside: false };
  const text = ADJUSTMENT_VIEW_TEXT.period(period.start, period.end);
  const date = dayOf(effectiveDate);
  if (date === undefined) return { text, isOutside: false };
  const isOutside = date < period.start || date > period.end;
  return { text: `${text} ${isOutside ? ADJUSTMENT_VIEW_TEXT.outside : ADJUSTMENT_VIEW_TEXT.inside}`, isOutside };
}

// What is there before and after a step, one line for each fact (Q6 of slice 19, artboards S06 and S10). The values come from the
// step and from the record of the case.
export type StepBoxes = { before: string[]; after: string[] };

const isLine = (line: string | false | undefined): line is string => typeof line === "string";

export function stepBoxes(step: Step, { purpose, noSubmission, facts, effectiveDate }: Pick<QuoteWrite, "purpose" | "noSubmission" | "facts" | "effectiveDate">): StepBoxes {
  if (step.operation === "case.attach-file") {
    const fileName = typeof step.after?.fileName === "string" ? step.after.fileName : "";
    const bytes = typeof step.after?.bytes === "number" ? step.after.bytes : 0;
    return { before: [purpose === "new-business" ? QUOTE_PROPOSAL_VIEW_TEXT.noFile : QUOTE_PROPOSAL_VIEW_TEXT.noRecordFile], after: [`${QUOTE_PROPOSAL_VIEW_TEXT.file}: ${fileName}`, `${QUOTE_PROPOSAL_VIEW_TEXT.size}: ${sizeText(bytes)}`] };
  }
  if (step.operation === "quote.create") {
    const { after, answerCount, inceptionDate, expiryDate } = valuesOf(step);
    const count = Object.keys(after).length;
    return {
      before: [QUOTE_PROPOSAL_VIEW_TEXT.noCase],
      after: [
        noSubmission ? QUOTE_PROPOSAL_VIEW_TEXT.fromAnswers(count) : QUOTE_PROPOSAL_VIEW_TEXT.fromDraft(count),
        QUOTE_PROPOSAL_VIEW_TEXT.atDefault(Math.max(0, answerCount - count)),
        inceptionDate !== undefined && QUOTE_PROPOSAL_VIEW_TEXT.inception(inceptionDate),
        expiryDate !== undefined && QUOTE_PROPOSAL_VIEW_TEXT.expiry(expiryDate),
      ].filter(isLine),
    };
  }
  const { names, caseRecordId } = caseValuesOf(step);
  const { period, stay } = facts;
  return {
    before: [ADJUSTMENT_VIEW_TEXT.latest(caseRecordId), period !== null && `Period: ${period.start} to ${period.end}`].filter(isLine),
    after: [
      step.operation === "quote.renew" ? RENEWAL_VIEW_TEXT.newRecord : ADJUSTMENT_VIEW_TEXT.newRecord(effectiveDate),
      ADJUSTMENT_VIEW_TEXT.changed(names.length),
      stay !== null && ADJUSTMENT_VIEW_TEXT.stay(stay),
    ].filter(isLine),
  };
}

// What the proposal shows beside its steps. The hook fixes it at Confirm, so that a later change of an answer cannot change what
// the person signed off.
export type ProposalFacts = { period: PolicyPeriod | null; stay: number | null; notes: AnswerNotes };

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
