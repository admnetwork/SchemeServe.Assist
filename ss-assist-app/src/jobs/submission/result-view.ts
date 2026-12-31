import type { StepResult } from "../../domain/proposal";
import { PROPOSED_CLIENT_TEXT } from "../../domain/quote/proposed-client";
import { changeCount, messageLines, purposeText, quoteResultOf, QUOTE_PROPOSAL_VIEW_TEXT } from "./quote-words";
import { readBackText } from "./quote-step";
import { ATTACH_LINE, type QuoteWrite } from "./useQuoteWrite";

// What part 4 shows after the run (Q2, Q3, Q4, and Q11 of slice 19, artboards S08 and S09). Code makes each word from the step
// results and the record that Assist read. Only a done quote with each part done, read again, and with the same values gets the look
// of a success. S08 is green for a record with a difference. Here the banner is amber, and it names the difference.

export const RESULT_VIEW_TEXT = {
  done: (done: number, of: number, environment: string) => `${done} of ${of} ${of === 1 ? "change" : "changes"} done on ${environment}.`,
  newCase: (caseId: number) => `The new case is ${caseId}.`,
  newRecord: (caseId: number, caseRecordId: number) => `The new record of case ${caseId} is ${caseRecordId}.`,
  notChecked: "Assist could not read the answers of the new record, so Assist did not compare them with the answers that it sent.",
  differs: "The record does not hold each value that Assist sent. The lines below give the differences.",
  held: (what: string, declined: boolean) => `Held. SchemeServe made the ${what} and ${declined ? "declined" : "referred"} it.`,
  failed: "Failed.",
  unknown: "Outcome unknown.",
  notRun: "Not run.",
  referred: "Referred",
  notReferred: "Not referred",
  declined: "Declined",
  signOff: (by: string | undefined, time: string, environment: string, included: number, of: number) =>
    `Confirmed ${by === undefined ? "" : `by ${by} `}at ${time} on ${environment}. ${included} of ${of} ${of === 1 ? "change was" : "changes were"} included.`,
  place: "Where the quote is",
  caseName: (caseId: number) => `Case ${caseId}`,
  recordId: (caseRecordId: number) => `Its new record has the record id ${caseRecordId}. To find the case, use the case id.`,
  openCase: (caseId: number) => `Open case ${caseId}`,
  platform: (n: number, of: number) => (of === 1 ? "Message from the platform" : `Message ${n} of ${of} from the platform`),
  notCompared: (count: number) => `Assist sent ${count === 1 ? "1 other answer" : `${count} other answers`} at the scheme default. A rule can change a default, so Assist does not compare ${count === 1 ? "it" : "them"}.`,
} as const;

const NOUN = { "new-business": "quote", adjustment: "adjustment", renewal: "renewal" } as const;

// The look of the banner. "warning" is for a held quote, and for a done quote with a part that is not done or not checked.
export type ResultTone = "all-done" | "warning" | "stop" | "unknown-outcome";

export type RecordView = { caseId: number; caseRecordId: number; status: string; premium: string; mark: string };

export type ResultView = {
  step: StepResult;
  label: string;
  banner: { tone: ResultTone; text: string };
  record: RecordView | null;
  lines: string[];
  // The messages of the platform for a refusal, as plain text.
  platform: string[];
};

type ResultInput = Pick<QuoteWrite, "proposal" | "progress" | "detail" | "purpose" | "attachIncluded">;

// Null before the run ends.
export function resultView(write: ResultInput): ResultView | null {
  const { proposal, progress, detail, purpose } = write;
  if (proposal === null || progress?.kind !== "finished") return null;
  const { steps } = progress.run.result;
  const step = steps[0];
  if (step === undefined) return null;
  const label = purposeText(write).result;
  const { result, record: made, premium } = quoteResultOf(detail);
  const own = messageLines(step);
  const attach = write.attachIncluded ? steps.find(({ n }) => n === 2) : undefined;
  const attachLine = attach === undefined ? undefined : ATTACH_LINE[attach.state];

  if (result !== undefined && made !== null && premium !== undefined && (result.kind === "done" || result.kind === "held")) {
    const { caseId, caseRecordId, recordStatus, referred } = made;
    const declined = recordStatus === "Declined";
    const record: RecordView = { caseId, caseRecordId, status: recordStatus, premium, mark: declined ? RESULT_VIEW_TEXT.declined : referred ? RESULT_VIEW_TEXT.referred : RESULT_VIEW_TEXT.notReferred };
    const where = purpose === "new-business" ? RESULT_VIEW_TEXT.newCase(caseId) : RESULT_VIEW_TEXT.newRecord(caseId, caseRecordId);
    const isRead = result.differences !== null;
    const client = detail?.client;
    const isDifferent = (result.differences?.length ?? 0) > 0 || (client?.ok === true && client.differences.length > 0);
    const done = steps.filter((other) => other.state === "done").length;
    const first = result.kind === "held" ? RESULT_VIEW_TEXT.held(NOUN[purpose], declined) : RESULT_VIEW_TEXT.done(done, changeCount(write), proposal.environment);
    const text = [first, where, attachLine, isRead ? undefined : RESULT_VIEW_TEXT.notChecked, client?.ok === false ? PROPOSED_CLIENT_TEXT.notRead : undefined, isDifferent ? RESULT_VIEW_TEXT.differs : undefined].filter((line) => line !== undefined).join(" ");
    const tone = result.kind === "done" && attachLine === undefined && isRead && !isDifferent && client?.ok !== false ? "all-done" : "warning";
    const lines = isRead ? [readBackText(result.differences, detail?.compared ?? 0, purpose === "new-business" ? "draft" : "change")] : [];
    return { step, label, banner: { tone, text }, record, lines, platform: [] };
  }

  const platform = result?.kind === "failed" ? [...(result.message === undefined ? [] : [result.message]), ...result.errors.map(({ questionName, errorMessage }) => `${questionName}: ${errorMessage}`)] : [];
  const reason = result?.kind === "failed" || result?.kind === "unknown" ? result.reason : own.join(" ");
  // A step that says done or held with no record that Assist holds is not a success, because nothing here proves it.
  if (step.state === "failed") return { step, label, banner: { tone: "stop", text: `${RESULT_VIEW_TEXT.failed} ${reason}` }, record: null, lines: [], platform };
  if (step.state === "not run") return { step, label, banner: { tone: "stop", text: `${RESULT_VIEW_TEXT.notRun} ${reason}` }, record: null, lines: [], platform };
  return { step, label, banner: { tone: "unknown-outcome", text: `${RESULT_VIEW_TEXT.unknown} ${reason}` }, record: null, lines: [], platform };
}

// The count of the answers of a new quote that Assist sent at the default, so that the read-back leaves them out. 0 for an
// adjustment and a renewal, because they send only the changes.
export function notComparedCount({ proposal, detail }: Pick<QuoteWrite, "proposal" | "detail">): number {
  const step = proposal?.change.steps[0];
  if (step?.operation !== "quote.create" || typeof step.after?.answerCount !== "number") return 0;
  return Math.max(0, step.after.answerCount - (detail?.compared ?? 0));
}

// The one line of Action after the write (Q2 of slice 19). Null while Action shows its work.
export function foldedAction(write: QuoteWrite | undefined, formatTime: (iso: string) => string): string | null {
  if (write === undefined || !write.isWritten || write.checkedAt === null) return null;
  return QUOTE_PROPOSAL_VIEW_TEXT.checkedAt(formatTime(write.checkedAt));
}
