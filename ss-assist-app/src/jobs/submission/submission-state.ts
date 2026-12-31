import type { ApiFailureKind } from "../../client/api";
import type { CoverField, Mapping } from "../../domain/ingest/facts";
import type { ClefProposal, Decision } from "../../domain/ingest/resolve";
import type { Submission } from "../../domain/ingest/submission";
import type { Source } from "../../domain/proposal";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { QuestionSet } from "../../domain/question-set/types";
import type { DryRun, InvalidQuestion } from "../../domain/quote/dry-run";
import { ISO_DATE, type DraftAnswer, type Initialise, type QuoteAnswer, type QuoteDraft, type SourcedAnswer } from "../../domain/quote/quote-answers";
import type { AdjustmentChange } from "../../domain/quote/adjustment-delta";
import { parseControlType } from "../../domain/question-set/control-types";
import type { QuoteType } from "../../domain/ingest/set-behaviour";
import type { CaseAnswer } from "../../domain/rule-test/case";
import { failureReason } from "../text";
import type { DecisionView } from "./decision-words";
import { unreadBlock } from "../../domain/ingest/pdf-layout";
import type { CleanCopy } from "../../domain/privacy/replace";
import type { Restorer } from "../../domain/privacy/restore";
import type { MappingProgress, MappingResult } from "./mapping-run";

// The state of a submission: its steps, the read of the scheme, the result of the check, and the input of the quote. Each
// function here is pure. useIngest.ts holds the state.

export const INGEST_TEXT = {
  initialiseFailed: "Assist could not read the scheme defaults for new business.",
  initialiseFailedAdjustment: "Assist could not read the scheme defaults for an adjustment.",
  initialiseFailedRenewal: "Assist could not read the scheme defaults for a renewal.",
  setFailed: "Assist could not read the question set that the scheme defaults name.",
  setUnreadable: "SchemeServe sent the question set in a form that Assist does not expect.",
  setOtherScheme: "The question set that the scheme defaults name belongs to another scheme.",
  // Run again (slice 5 Task 24) keeps the loaded question set. A new set needs a new drop.
  setChanged: "The scheme defaults now name another question set. Remove the submission and drop it again.",
  checkFailed: "Assist did not run the check.",
  readOnly: "This session is read only.",
  unexpected: "Assist stopped because of an unexpected error.",
  mapNothing: "No submission waits for a mapping.",
  mapAnswered: "The person gave answers by hand. A mapping would remove them.",
  noPageRead: "The vision model read no page of the PDF, so the submission has no text to map. Paste the text, or answer the required questions by hand.",
  // A quote request whose kind or CaseId is not the purpose or the case of the start (quote request plan Task 25).
  requestOtherCase: "The quote request is not for the open case and the purpose that you picked. Remove it and drop it again.",
} as const;

// The files of a bundle with the count of characters of each, for the note that the bundle is too large for the model.
export function bundleFilesText(submission: Submission): string {
  const files = submission.files ?? [];
  return `The files: ${files.map((file) => (file.notRead === undefined ? `${file.name} (${file.characters.toLocaleString("en-GB")} characters)` : `${file.name} (not read)`)).join(", ")}.`;
}

// True when the text of the submission is only the blocks of its pages not read: a PDF with no page read.
export function noPageRead(submission: Submission): boolean {
  const pages = submission.unreadPages ?? [];
  return pages.length > 0 && submission.text === pages.map(unreadBlock).join("\n\n");
}

// The open case that an adjustment changes (slice 5 Task 16): the case, its latest record, and the answers of that
// record as the open of the case read them. They stay in memory only.
// inceptionDate is the InceptionDate of the latest record, or null.
// purpose is "renewal" for a renewal of the case (slice 5 Task 17). A renewal takes the same base and the same delta.
export type CasePurpose = "adjustment" | "renewal";
// expiryDate is the ExpiryDate of the latest record, or null. It is absent when the caller did not read it.
export type AdjustTarget = {
  purpose: CasePurpose;
  caseId: number;
  caseRecordId: number;
  answers: readonly CaseAnswer[];
  inceptionDate: string | null;
  expiryDate?: string | null;
};

// quoteType is FirstPremium for new business, Adjustment for an adjustment, and Renewal for a renewal. adjust is the
// case of an adjustment or a renewal. jobId is the usage job of the submission. publishes is the count of the Publish runs of
// the scheme before the reads.
export type Loaded = { initialise: Initialise; set: QuestionSet; ratingFigures: Set<string>; quoteType: QuoteType; adjust: AdjustTarget | null; jobId: string; publishes: number };

// The names of the questions of control type InceptionDate. Core sets the inception of the record from such an answer
// (QA/BLL/CaseRecordCreationService.cs:510-520).
export function inceptionQuestionNames(set: QuestionSet): string[] {
  return set.questionPages.flatMap((page) =>
    page.questions.flatMap((question) => (question.formName !== null && parseControlType(question.controlType) === "InceptionDate" ? [question.formName] : [])),
  );
}

// The date that the person gave for an inception date question, or undefined.
export function personInception(set: QuestionSet, draft: QuoteDraft): string | undefined {
  return inceptionQuestionNames(set)
    .map((name) => draftValue(draft, name))
    .find((answer) => answer?.source === "person" && ISO_DATE.test(answer.value))?.value;
}

// A mapping to review, with Clef's proposals by decision key. lookups holds the options of each data lookup that the
// browser read for the mapping, by lookup id. run is the model job: its calls, its coverage, and the failed Clef calls.
export type ReviewSource = {
  mapping: Mapping;
  clef: ReadonlyMap<string, ClefProposal>;
  lookups?: ReadonlyMap<string, readonly string[]>;
  run?: MappingResult;
  // Present when the model mapped a clean copy (slice 13 Task 44). mapping then has the real values, and run has the replies
  // for the clean copy, so that a retry sends the clean copy only. changed: the facts with another value than in run.
  clean?: { back: Restorer; changed: ReadonlySet<string> };
};

// Put the real values back in a run of a clean copy. The texts of the run that the page shows get them too.
export function restoredReview(review: ReviewSource, run: MappingResult, back: Restorer): ReviewSource {
  const { mapping, changed } = back.restore(run.mapping);
  const { shown } = back;
  const calls = run.calls.map((call) =>
    call.kind !== "extract"
      ? call
      : {
          ...call,
          droppedFacts: call.droppedFacts.map((fact) => ({ quote: shown(fact.quote), value: shown(fact.value), ...(fact.label === undefined ? {} : { label: shown(fact.label) }) })),
          ...(call.repairedFacts === undefined ? {} : { repairedFacts: call.repairedFacts.map((fact) => ({ before: shown(fact.before), after: shown(fact.after), ...(fact.label === undefined ? {} : { label: shown(fact.label) }) })) }),
        },
  );
  return { ...review, mapping, run: { ...run, calls }, clean: { back, changed } };
}

// What the adjustment proposal needs (slice 5 Task 16). changes are the answers that differ from the latest record.
// effectiveFact is the effective date that a fact gives, as yyyy-MM-dd, or null. For a quote request it is the readable
// InceptionDate of the body (quote request plan Task 25). For a renewal (purpose "renewal") it is
// always null: Core starts the renewal on the renewal date of the case (QA/BLL/CaseRecordCreationService.cs:421).
// expiryDate is the readable ExpiryDate of an adjustment quote request. Core sets it on the new record
// (CaseRecordCreationService.cs:422, :2301-2304).
export type AdjustmentQuote = {
  purpose: CasePurpose;
  caseId: number;
  caseRecordId: number;
  changes: AdjustmentChange[];
  effectiveFact: string | null;
  expiryDate?: string;
  // The InceptionDate and the ExpiryDate of the latest record, or null. Absent when not read.
  recordInception?: string | null;
  recordExpiry?: string | null;
  // The count of the answers of the latest record that the adjustment does not change (Q8 of slice 19).
  stay?: number;
  // The local today as yyyy-MM-dd, and whether the expiry-order issue of the quote request is open.
  today?: string;
  expiryOrderOpen?: boolean;
  inceptionQuestions: string[];
};

// The input of the new business proposal. key identifies the body, as the check result does. adjustment is set for an
// adjustment only.
export type QuoteInput = {
  // Null for a form with no submission.
  submission: Submission | null;
  schemeId: number;
  initialise: readonly QuoteAnswer[];
  body: readonly QuoteAnswer[];
  // The answers of body with their sources (Task 35). The copy of the review lists them. body is plainAnswers of them.
  sourcedBody: readonly SourcedAnswer[];
  draft: QuoteDraft;
  cover: Partial<Record<CoverField, string>>;
  key: string;
  openDecisions: number;
  // The facts of the review that are still open (Task 9n). They block Confirm, but not the check.
  openFacts: number;
  // The issues of a quote request that the person did not leave out (slice 5 Task 22). They block Confirm, but not the
  // check.
  openRequestIssues: number;
  // The names of the answers that can hold a made-up value of the clean copy (slice 13 Task 44). They block Confirm.
  madeUpAnswers?: readonly string[];
  // True when the model mapped a clean copy. The attached file is the original.
  fromCleanCopy?: boolean;
  // The question set of the scheme. The proposed new client reads its Client.* questions (slice 5 Task 20).
  set: QuestionSet;
  adjustment?: AdjustmentQuote;
  // The usage job of the submission, for the SchemeServe calls of the proposal (slice 14 Task 11).
  jobId?: string;
};

// How a submission starts: the model mapping, the manual form with no model, a quote request with no model, or a fixed
// review such as the sample.
// "request" (quote request plan Task 21) loads as "manual" does, then puts each answer of the body in the draft, with the
// source "request". It never reaches the model.
export type StartMode = "model" | "manual" | "request" | ReviewSource;

// One decision of the review with its row view.
export type ReviewRow = { decision: Decision; view: DecisionView };

// submission is null for a form with no submission (Get quote).
export type IngestState =
  | { kind: "empty" }
  // The person makes a clean copy, because the data choice asks for one (slice 13 Task 44). Nothing is sent and nothing is read.
  // startNumber: a new number for each start. The step for the clean copy works on one text, so a new start needs a new step.
  | { kind: "cleaning"; submission: Submission; adjust: AdjustTarget | null; byChat: boolean; startNumber: number }
  | { kind: "loading"; submission: Submission | null }
  // The model job runs. The review opens when it ends.
  | { kind: "mapping"; submission: Submission; progress: MappingProgress }
  // byHand is true when the model step failed, so the person can open the manual form on the same submission.
  // clean is the copy that the person signed off, for another try.
  | { kind: "failed"; submission: Submission | null; text: string; byHand?: boolean; clean?: CleanCopy }
  | { kind: "ready"; submission: Submission | null; loaded: Loaded; review: ReviewSource | null };

// The time from the last change to the check by itself: after a choice, a tick, or a date, and after typed text or a
// number. Typing sends one check after a pause, not one per key. On live each check saves a copy.
export const CHECK_DELAY_MS = 300;
export const TYPED_CHECK_DELAY_MS = 1000;

// A reply of the platform. answerCount is the count of answers sent. at is the time of the reply. key identifies the
// answers sent. answers are the answers sent. They stay in memory only.
export type Checked = { result: DryRun; at: string; answerCount: number; key: string; answers: readonly QuoteAnswer[] };

// The validation status, artboard B02: valid, invalid, not checked, stale, checking.
// "Not checked": no result for the current answers and no check sent for them, or the check failed with no earlier
// result. anyway is true while decisions are open. before is the time of a result for earlier answers.
// "Stale": an answer changed after the shown result, and the platform did not answer the check for the new answers.
export type CheckState =
  // answerCount is the count of answers sent.
  | { kind: "checking"; answerCount: number }
  | { kind: "valid"; at: string; answerCount: number }
  | { kind: "invalid"; at: string; answerCount: number; questions: InvalidQuestion[]; notChecked?: InvalidQuestion[] }
  // held is true when the chat started the load, so the first check waits for the person.
  | { kind: "not-checked"; anyway: boolean; open: number; text: string | null; before: string | null; held: boolean }
  | { kind: "stale"; at: string; text: string | null };

export function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

export function reasonOf(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "read-only") return `${base} ${INGEST_TEXT.readOnly}`;
  return failureReason(base, kind, status);
}

export function initialiseFailedText(adjust: AdjustTarget | null): string {
  if (adjust === null) return INGEST_TEXT.initialiseFailed;
  return adjust.purpose === "renewal" ? INGEST_TEXT.initialiseFailedRenewal : INGEST_TEXT.initialiseFailedAdjustment;
}

// The source rows of the reads of a start: the question set, the defaults, and the answers of the case. Counts only.
export function readSources(set: QuestionSet, defaults: Initialise, adjust: AdjustTarget | null, environment: Source["environment"], readAt: string): Source[] {
  const summary = summarizeQuestionSet(set);
  const purpose = adjust === null ? "new business" : adjust.purpose;
  return [
    {
      id: "ingest-question-set",
      // A question set has no name. Debug shows its id in the path.
      name: `Question set, ${purpose}`,
      environment,
      path: `/questionsets/${defaults.questionSetId}`,
      readAt,
      size: { pages: summary.pages, questions: summary.questions },
    },
    {
      id: "ingest-defaults",
      name: `Scheme defaults, ${purpose}`,
      environment,
      path: `/quote/schemes/${defaults.schemeId}:initialise`,
      readAt,
      size: { answers: defaults.answers.length },
    },
    // The answers of the latest record, as the open of the case read them.
    ...(adjust === null
      ? []
      : [
          {
            id: "ingest-case-answers",
            name: `Answers of case ${adjust.caseId}, latest record ${adjust.caseRecordId}`,
            environment,
            path: `/cases/caserecords/${adjust.caseRecordId}/answers`,
            readAt,
            size: { answers: adjust.answers.length },
          },
        ]),
  ];
}

export const EMPTY_DRAFT: QuoteDraft = new Map();
export const rightKey = (name: string, value: string) => `${fold(name)}\n${value}`;

export function fold(name: string): string {
  return name.toUpperCase();
}

export function draftValue(draft: QuoteDraft, name: string): DraftAnswer | undefined {
  for (const [key, answer] of draft) if (fold(key) === fold(name)) return answer;
  return undefined;
}

// The draft with a name set, and any entry whose name differs only in case removed, so the name goes out once.
export function withAnswer(draft: Map<string, DraftAnswer>, name: string, answer: DraftAnswer) {
  for (const key of [...draft.keys()]) if (fold(key) === fold(name)) draft.delete(key);
  draft.set(name, answer);
}
