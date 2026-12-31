import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getDataLookup } from "../../client/data-lookups";
import { lookupValues } from "../../domain/ingest/lookup-row";
import { initialise, validateAll } from "../../client/quote";
import { getQuestionSetById } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { checkMapping, coverAnswerName, firstAnswers, isTickMarks, withoutCoverAnswers } from "../../domain/ingest/check-mapping";
import { foldedAnswers } from "../../domain/ingest/in-play";
import { COVER_FIELDS, type CoverField, type Mapping } from "../../domain/ingest/facts";
import { isPlaceholder, lookupOptions } from "../../domain/ingest/set-behaviour";
import { lookupIdOf, manualRows, type ManualRow, type RowPart } from "../../domain/ingest/manual-rows";
import { acceptAllPicks, acceptClef, acceptConvention, acceptDerived, acceptPick, CLEF_THRESHOLD, listKey, resolveDecisions, undoPick, wantsList, type ClefProposal, type Decision, type ListSuggestion } from "../../domain/ingest/resolve";
import { tickAnswer } from "../../domain/ingest/tick-box";
import { checkConventions } from "../../domain/ingest/conventions";
import { conventionSourceFor, type ConventionRead } from "./convention-sources";
import { shownBecauseOf, withShownBecause, type ShownBecause } from "../../domain/ingest/shown-because";
import type { DeriveRefusal } from "../../domain/ingest/derived";
import { buildReview, factLocation, keepDecisions, lineText, openFactIds, optionLabels, tickText, withoutMarked, type DecisionRegistry, type QuoteSpan, type ReviewModel } from "../../domain/ingest/review";
import { submissionSources, type Submission } from "../../domain/ingest/submission";
import type { Source } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { QuestionSet } from "../../domain/question-set/types";
import { withoutAnsweredSince, withoutLeftPlay, type DryRun, type InvalidQuestion } from "../../domain/quote/dry-run";
import {
  choiceOptionsOf,
  localDate,
  plainAnswers,
  quoteAnswers,
  ratingFigureNames,
  sourcedAnswers,
  type DraftAnswer,
  type Initialise,
  type QuoteAnswer,
  type QuoteDraft,
  type SourcedAnswer,
} from "../../domain/quote/quote-answers";
import { inPlayDraft } from "../../domain/quote/quote-proposal";
import { expiryLeftOut, leftOutNames, namesNotIn, requestCover, requestFitsStart, requestIssues, type RequestIssue } from "../../domain/quote/quote-request";
import { adjustmentDelta, caseDraft, effectiveDateFact, overCase, type AdjustmentChange, type DateCandidate } from "../../domain/quote/adjustment-delta";
import { parseControlType } from "../../domain/question-set/control-types";
import type { QuoteType } from "../../domain/ingest/set-behaviour";
import type { CaseAnswer } from "../../domain/rule-test/case";
import { plainText } from "../plain-text";
import { failureReason } from "../text";
import type { LookupWrite } from "../../jobs/submission/useAddLookupValue";
import { DECISION_TEXT, type BecauseCondition, type DecisionView, type IssueFactRef, type LookupState, type PickRow } from "./DecisionRow";
import { SAMPLE_CLEF, SAMPLE_MAPPING, sampleSubmission } from "../../domain/ingest/sample-review";
import { isLongList } from "../../domain/ingest/long-lists";
import { namedLookupIds } from "../../domain/ingest/mapping-context";
import { withoutNeverShown } from "../../domain/ingest/never-show";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../../jobs/usage/useJobs";
import { convertFile, type ConvertResult } from "./convert-file";
import type { ConvertKind } from "../../domain/ingest/submission";
import { unreadBlock } from "../../domain/ingest/pdf-layout";
import type { VisionPage } from "../../domain/ingest/page-vision";
import { openPageImages } from "./page-render";
import { readUnreadPages, wantsVision, type PageRead } from "./page-vision-run";
import { CLEAN_TEXT, needsCleanCopy } from "./clean-rule";
import { runLists, type ListAnswer } from "./list-run";
import type { DataChoice } from "../chat/chat-settings";
import type { CleanCopy } from "../../domain/privacy/replace";
import { restorer, type Restorer } from "../../domain/privacy/restore";
import { CLEF_REFUSED_TEXT, clefBody, MAPPING_TEXT, retryUnit, runClef, runMapping, withUnit, type MappingProgress, type MappingResult } from "./mapping-run";

// The manual form of slice 5 Tasks 3 and 4. Phase 1 takes new business only.
// Load: the submission in the browser, :initialise for new business, and the question set that :initialise names.
// Act: code works out the decision rows from the defaults, the person's answers, and the questions that the check
// names. The browser runs the check after the load, and by itself after each change once no decision is open.
// Apply: nothing in this phase.
// The facts review of slice 5 Task 10 runs on a mapping: code checks it, the mapped facts go into the body, and each
// blocking issue that the person can settle is a decision. Task 11: a dropped submission goes to the model by default
// (mapping-run.ts). The review opens only when every unit is done or failed. The person can pick the manual form
// before the drop, or after the extract step fails. The sample mapping stays, with no model call, off live.
// Task 18c (Nic's decisions of 2026-11-28): when the model maps a PDF with pages not read, the vision calls start at the
// drop, beside the load. The mapping starts only after each vision call is done or failed, on the text with the pages
// that the vision model read. pageReads holds the progress of each page for the note of the pages not read. By hand, no
// page goes to the vision model.
// The submission, the defaults, and the answers stay in React state only. A Source holds names, ids, and counts only.
// Nothing here writes to browser storage or to a log.
// Slice 13 Task 47: "Get quote" starts the manual form with no submission. The submission is then null. The form has no
// text, no file, and no source row of a submission.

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
function bundleFilesText(submission: Submission): string {
  const files = submission.files ?? [];
  return `The files: ${files.map((file) => (file.notRead === undefined ? `${file.name} (${file.characters.toLocaleString("en-GB")} characters)` : `${file.name} (not read)`)).join(", ")}.`;
}

// True when the text of the submission is only the blocks of its pages not read: a PDF with no page read.
function noPageRead(submission: Submission): boolean {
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
type Loaded = { initialise: Initialise; set: QuestionSet; ratingFigures: Set<string>; quoteType: QuoteType; adjust: AdjustTarget | null; jobId: string; publishes: number };

// The names of the questions of control type InceptionDate. Core sets the inception of the record from such an answer
// (QA/BLL/CaseRecordCreationService.cs:510-520).
function inceptionQuestionNames(set: QuestionSet): string[] {
  return set.questionPages.flatMap((page) =>
    page.questions.flatMap((question) => (question.formName !== null && parseControlType(question.controlType) === "InceptionDate" ? [question.formName] : [])),
  );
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
function restoredReview(review: ReviewSource, run: MappingResult, back: Restorer): ReviewSource {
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
  | { kind: "cleaning"; submission: Submission; adjust: AdjustTarget | null; byChat: boolean }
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
type Checked = { result: DryRun; at: string; answerCount: number; key: string; answers: readonly QuoteAnswer[] };

// The validation status, artboard B02: valid, invalid, not checked, stale, checking.
// "Not checked": no result for the current answers and no check sent for them, or the check failed with no earlier
// result. anyway is true while decisions are open. before is the time of a result for earlier answers.
// "Stale": an answer changed after the shown result, and the platform did not answer the check for the new answers.
export type CheckState =
  // answerCount is the count of answers sent.
  | { kind: "checking"; answerCount: number }
  | { kind: "valid"; at: string; answerCount: number }
  | { kind: "invalid"; at: string; answerCount: number; questions: InvalidQuestion[] }
  // held is true when the chat started the load, so the first check waits for the person.
  | { kind: "not-checked"; anyway: boolean; open: number; text: string | null; before: string | null; held: boolean }
  | { kind: "stale"; at: string; text: string | null };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The open scheme. A change of scheme clears the form.
  schemeId: number | undefined;
  // The count of the Publish runs of that scheme in this page. A new one makes the reads and the check of an open
  // submission or form old. Absent counts as 0.
  publishes?: number;
  // The data choice of the chat (slice 13 Task 44): of the last render, and of this moment. Absent in a page with no chat, and
  // no clean copy is then necessary.
  data?: DataChoice;
  dataNow?: () => DataChoice | undefined;
};

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

function reasonOf(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "read-only") return `${base} ${INGEST_TEXT.readOnly}`;
  return failureReason(base, kind, status);
}

function initialiseFailedText(adjust: AdjustTarget | null): string {
  if (adjust === null) return INGEST_TEXT.initialiseFailed;
  return adjust.purpose === "renewal" ? INGEST_TEXT.initialiseFailedRenewal : INGEST_TEXT.initialiseFailedAdjustment;
}

// The source rows of the reads of a start: the question set, the defaults, and the answers of the case. Counts only.
function readSources(set: QuestionSet, defaults: Initialise, adjust: AdjustTarget | null, environment: Source["environment"], readAt: string): Source[] {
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

const EMPTY_DRAFT: QuoteDraft = new Map();
const rightKey = (name: string, value: string) => `${fold(name)}\n${value}`;

function fold(name: string): string {
  return name.toUpperCase();
}

function draftValue(draft: QuoteDraft, name: string): DraftAnswer | undefined {
  for (const [key, answer] of draft) if (fold(key) === fold(name)) return answer;
  return undefined;
}

// The draft with a name set, and any entry whose name differs only in case removed, so the name goes out once.
function withAnswer(draft: Map<string, DraftAnswer>, name: string, answer: DraftAnswer) {
  for (const key of [...draft.keys()]) if (fold(key) === fold(name)) draft.delete(key);
  draft.set(name, answer);
}

// "_Row#0" gives 1, as a person counts rows. A name with no row suffix gives null.
function rowNumberOf(name: string): number | null {
  const match = /_Row#?(\d+)$/i.exec(name);
  return match === null ? null : Number(match[1]) + 1;
}

// Why code derived no value from a date of the submission (T9f). The decision stays a misfit for Clef and the person.
const DERIVE_REFUSED_TEXT: Readonly<Record<DeriveRefusal, string>> = {
  "value-unparsed": "The value is not an exact date or an exact year, so code worked out no answer.",
  "not-in-quote": "The date or the year is not in the quote of the fact, so code worked out no answer.",
  "after-reference": "The date is after the inception date, so code worked out no answer.",
  "options-unparsed": "Code could not read every option as a number or a range, so it worked out no answer.",
  "no-option-fits": "The value that code worked out fits no option.",
  "many-options-fit": "The value that code worked out fits more than one option.",
  "year-without-inception": "With a year alone, code counts from the inception year, and no inception date is known. So code worked out no answer.",
  "previous-address":
    "The question asks about a previous address. Code works out 0 only when one fact gives the year that the business started, and another fact gives the same year for the start at this address. So code worked out no answer.",
};

// asking: the call with the full list is not done.
type ListState = ListAnswer | { kind: "asking" };

// What the call with the full list gave, and in how many parts the list went. The reason of a suggestion is the derived note.
function listNotes(state: ListState | undefined): string[] {
  if (state === undefined) return [DECISION_TEXT.longList];
  if (state.kind === "asking") return [DECISION_TEXT.listAsking];
  const notes = {
    suggested: () => [],
    none: () => [DECISION_TEXT.listNone(state.kind === "none" ? state.reason : "")],
    refused: () => [DECISION_TEXT.listRefused],
    failed: () => [state.kind === "failed" && state.failure === "too-large" ? DECISION_TEXT.listTooLarge : DECISION_TEXT.listFailed],
  }[state.kind]();
  if (state.parts > 1) notes.push(DECISION_TEXT.listParts(state.parts));
  if (state.parts > 1 && state.missed > 0 && state.kind !== "failed") notes.push(DECISION_TEXT.listMissed(state.missed));
  return notes;
}

// The row view of a decision. The quotes are the spans that code found in the submission. Every note is fixed text.
export function decisionView(
  decision: Decision,
  context: {
    text: string;
    facts: ReadonlyMap<string, { quote: string; quoteParts?: readonly string[]; label?: string }>;
    labels: ReadonlyMap<string, ReadonlyMap<string, string>>;
    invalid: ReadonlyMap<string, string>;
    clefFailed: ReadonlySet<string>;
    // The answers from the full list of a long list, by listKey (slice 13 Task 49).
    lists?: ReadonlyMap<string, ListState>;
    // The pages that the vision model read (Task 18c).
    visionPages?: readonly VisionPage[];
  },
): DecisionView {
  const quotes = decision.factIds.flatMap((factId) => {
    const fact = context.facts.get(factId);
    if (fact === undefined) return [];
    const { quote: span, excerpt, vision, places } = factLocation(context.text, fact, context.visionPages);
    return [
      {
        factId,
        text: excerpt,
        locator: span === null ? null : lineText(span),
        ...(vision === undefined ? {} : { vision }),
        ...(places === undefined ? {} : { places }),
      },
    ];
  });
  // Task 9ai: the facts with an issue on the question, each with its label and the line of its quote.
  const issueFacts: IssueFactRef[] = (decision.issueFacts ?? []).flatMap((factId) => {
    const fact = context.facts.get(factId);
    if (fact === undefined) return [];
    const { quote: span, excerpt } = factLocation(context.text, fact, context.visionPages);
    return [{ factId, label: fact.label ?? factId, line: span === null ? null : span.line, ...(span?.file === undefined ? {} : { file: span.file }), quote: excerpt }];
  });
  const notes: string[] = [];
  let message: string | null = context.invalid.get(fold(decision.name)) ?? null;
  const { derived } = decision;
  switch (decision.kind) {
    case "misfit":
      // A value that code derived shows its calculation in place of the misfit note (T9f).
      if (derived === null || derived.by === "list") notes.push(decision.control.kind === "no-options" ? decision.message : decision.control.kind === "tick" ? `The value is ${decision.value}. ${decision.message}` : `The value ${decision.value} fits no option.`);
      break;
    case "derive":
      if (derived === null) notes.push(decision.message);
      break;
    case "gate":
      notes.push(decision.message);
      // A closed gate waits for nothing (Task 9y). Its facts show in the review as the check places them.
      if (decision.closed === null) notes.push(`Waiting for this answer: ${decision.targets.map((target) => `${target.name} shows when the answer is ${target.gateValue}`).join(", ")}.`);
      break;
    case "conflict":
      notes.push(decision.message);
      break;
    case "required":
      // Task 9ai: a question with a fact that the row can show names the fact in its own line, not "No fact" (review O3).
      if (issueFacts.length === 0) notes.push(DECISION_TEXT.noFact);
      if (decision.inPlay === "unknown") notes.push(DECISION_TEXT.possibly);
      break;
    case "invalid":
      message = decision.coreMessage;
      break;
    // Task 9w: the reason, the amount in the submission, and the model's value. The calculation is the derived note.
    case "of-which":
      notes.push(decision.message);
      notes.push(`${decision.whole === null ? "" : `Amount in the submission: ${decision.whole}. `}Value from the model: ${decision.value}.`);
      if (derived === null) notes.push(DECISION_TEXT.noOfWhichPart);
      break;
    // Task 9aa: each answer of the fact is a row of its own.
    case "answers":
      notes.push(decision.message);
      break;
    // Task 9l: the reason. The model's conversion is the derived note.
    case "conversion":
      notes.push(decision.message);
      break;
  }
  // An accepted derived value that code now works out to another value opens again (review of T9f). The draft keeps
  // the accepted value until the person decides. The note shows the label of an option, as the row does.
  if (decision.derivedStale && derived !== null) {
    const label = decision.formName === null ? undefined : context.labels.get(fold(decision.formName))?.get(derived.value);
    notes.push(`Worked out again: now ${label ?? derived.value}`);
  }
  if (derived !== null) notes.push(derived.by === "list" ? DECISION_TEXT.listReason(derived.note) : derived.note);
  else if (decision.derivedRefused !== null) notes.push(DERIVE_REFUSED_TEXT[decision.derivedRefused]);
  const { clef, closed, convention } = decision;
  // A scheme convention shows its value and its basis (Task 9u). The note shows the label of an option, as the row does.
  if (convention !== null) {
    const label = decision.formName === null ? undefined : context.labels.get(fold(decision.formName))?.get(convention.value);
    notes.push(DECISION_TEXT.conventionNote(label ?? convention.value, convention.basis));
  }
  // Why a misfit or a gate has no proposal of Clef: a long list, or a Clef call that failed.
  if ((decision.kind === "misfit" || decision.kind === "gate") && clef === null) {
    if (decision.control.kind === "options" && isLongList(decision.control.options)) notes.push(...listNotes(decision.kind === "misfit" ? context.lists?.get(listKey(decision)) : undefined));
    else if (decision.kind === "misfit" && decision.control.kind !== "tick" && isTickMarks(decision.value)) notes.push(DECISION_TEXT.tickMarks);
    else if (decision.clefRefused !== null) notes.push(CLEF_REFUSED_TEXT[decision.clefRefused]);
    else if (context.clefFailed.has(decision.key)) notes.push(MAPPING_TEXT.clefFailed);
  }
  if (clef !== null && !clef.preselected) notes.push(DECISION_TEXT.underThreshold(Math.round(CLEF_THRESHOLD * 100)));
  let status: DecisionView["status"];
  const proposed = derived?.value ?? clef?.option ?? convention?.value ?? null;
  if (closed === null) status = derived !== null ? "derived-chose" : clef?.preselected ? "clef-chose" : convention !== null ? "convention-chose" : "needs-you";
  else if (closed.source === "clef" || closed.source === "derived" || closed.source === "convention") status = "accepted";
  else status = proposed !== null && closed.answers.some((answer) => fold(answer.value) !== fold(proposed)) ? "changed" : "answered";
  // A placeholder, such as "-select-", is never offered as an option.
  const parts: RowPart[] = decision.parts.map((part) =>
    part.control.kind === "options" ? { ...part, control: { kind: "options", options: part.control.options.filter((option) => !isPlaceholder(option)) } } : part,
  );
  return {
    name: decision.name,
    kind: decision.kind,
    text: decision.text,
    formName: decision.formName,
    rowNumber: rowNumberOf(decision.name),
    parts,
    noOptions: decision.control.kind === "no-options",
    message,
    notes,
    status,
    open: closed === null,
    quotes,
    clef,
    derived,
    convention,
    labels: decision.formName === null ? undefined : context.labels.get(fold(decision.formName)),
    // A conflict of a misfit and a fitted answer has no values to offer, so the row shows every option (review R1 of 9q).
    // A tick box has its own control for its two states.
    choices: decision.kind === "conflict" && decision.control.kind !== "tick" && decision.values.length > 0 ? decision.values : undefined,
    ...(decision.kind === "answers" ? { picks: decision.picks.map((pick) => pickRow(pick, context.labels)) } : {}),
    ...(decision.shownBecause === undefined ? {} : { because: becauseOf(decision.shownBecause, context) }),
    ...(issueFacts.length === 0 ? {} : { issueFacts }),
  };
}

// The row of one answer of an "answers" decision (Task 9aa). A value shows the label of its option.
function pickRow(pick: Extract<Decision, { kind: "answers" }>["picks"][number], labels: ReadonlyMap<string, ReadonlyMap<string, string>>): PickRow {
  const own = pick.formName === null ? undefined : labels.get(fold(pick.formName));
  const shown = (value: string) => own?.get(value) ?? value;
  // The accepted answer of a tick box is the stored form of the model's word, so the row shows that word.
  const given = (value: string) => (tickAnswer(pick.value) === value ? pick.value : tickText(shown(value)));
  return {
    key: pick.key,
    name: pick.name,
    text: pick.text,
    formName: pick.formName,
    value: shown(pick.value),
    conversion: pick.conversion,
    state: pick.state,
    issue: pick.issue,
    done: pick.done,
    given: pick.given.length === 0 ? null : pick.given.map((answer) => given(answer.value)).join(", "),
    parts: pick.parts,
  };
}

// The reason of a decision for its row (Task 9s). A fact gets its label and the line of its quote. A fact that the
// review does not have gives no source.
function becauseOf(shown: ShownBecause, context: Parameters<typeof decisionView>[1]): BecauseCondition[][] {
  return shown.map((branch) =>
    branch.map((condition): BecauseCondition => {
      const { source } = condition;
      if (source === null || source.kind !== "fact") return { ...condition, source };
      const fact = context.facts.get(source.factId);
      if (fact === undefined) return { ...condition, source: null };
      const span = factLocation(context.text, fact, context.visionPages).quote;
      return { ...condition, source: { kind: "fact", factId: source.factId, label: fact.label ?? source.factId, line: span === null ? null : span.line, ...(span?.file === undefined ? {} : { file: span.file }) } };
    }),
  );
}

export function useIngest({ session, fetch, onSessionEnded, schemeId, publishes = 0, data, dataNow }: Options) {
  // The client of a usage job (slice 14 Task 11). Each operation gets it at its start, with the job of its own
  // submission, so a late call never sends the id of a later submission.
  const clientOf = useCallback((jobId: string) => createApiClient(session, { fetch, jobId }), [session, fetch]);
  const environment = session.identity.environment;
  const [state, setState] = useState<IngestState>({ kind: "empty" });
  // The draft as the person and code set it. draft below is this draft without the answers that the person left out.
  const [draftState, setDraft] = useState<QuoteDraft>(EMPTY_DRAFT);
  // The latest reply, the failure of the latest check, the key of the latest check sent, and whether it is in flight.
  const [checked, setChecked] = useState<Checked | null>(null);
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const [sent, setSent] = useState<{ key: string; count: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const draftNow = useRef(draftState);
  draftNow.current = draftState;
  // True from a start by the chat to the first check of the person. The check stores a copy on the platform (slice 13 Task 17).
  const [held, setHeld] = useState(false);
  // Every question name that a check named since the load.
  const [named, setNamed] = useState<ReadonlySet<string>>(() => new Set());
  const [lookups, setLookups] = useState<ReadonlyMap<number, LookupState>>(() => new Map());
  const [sources, setSources] = useState<Source[]>([]);
  // The scheme conventions of the open scheme and the time of the read (Task 9u). Scheme configuration only.
  const [conventionRead, setConventionRead] = useState<{ read: ConventionRead; readAt: string } | null>(null);
  const [notRead, setNotRead] = useState<string[]>([]);
  // The progress of each page of a PDF that goes to the vision model (Task 18c).
  const [pageReads, setPageReads] = useState<PageRead[]>([]);
  // The person goes on without the pages that the vision model did not read yet.
  const pageSkip = useRef<AbortController | null>(null);
  const skipPages = useCallback(() => pageSkip.current?.abort(), []);
  // The facts selected in the review. Their quotes are marked in the submission in Context.
  const [selected, setSelected] = useState<string[]>([]);
  // The facts that the person marked as not needed (Task 9n, sub-task 4), each with the key of the issues that the mark
  // resolved (review R4). It holds fact ids and issue kinds only, in React state.
  const [notNeeded, setNotNeeded] = useState<ReadonlyMap<string, string>>(new Map());
  // The keys of the issues of a quote request that the person left out (slice 5 Task 22). React state only.
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  // The read of :initialise of Run again (slice 5 Task 24): open, failed with its text, or none.
  const [defaultsRead, setDefaultsRead] = useState<{ kind: "reading" } | { kind: "failed"; text: string } | null>(null);
  // The names of the answers that Assist removed, because the set of the last read again does not have their questions.
  const [removedAnswers, setRemovedAnswers] = useState<readonly string[]>([]);
  // The decisions seen since the review opened, with their numbers. An effect saves it after a commit, so a render
  // that React discards uses up no number.
  const [registry, setRegistry] = useState<DecisionRegistry>(() => new Map());
  // The keys of the answers of "answers" decisions that the person declined with "Not this" (Task 9aa). Memory only.
  const [declined, setDeclined] = useState<ReadonlySet<string>>(() => new Set());
  // The ids of the units whose retry call is in flight.
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(() => new Set());
  // The same ids, read at once, so that a second click before the next render sends no second call.
  const retryingRef = useRef(new Set<string>());
  // Each start or clear gives a new token. A reply for an older token is dropped.
  const token = useRef(0);
  // Each check gives a new number. Only the reply of the latest check shows.
  const checkNumber = useRef(0);
  const requested = useRef(new Map<number, Promise<string[] | undefined>>());
  const mounted = useRef(false);
  // The controller of the model calls of the current submission. Remove, a change of scheme, and a new drop abort it.
  const abort = useRef<AbortController | null>(null);
  // The usage job of the current submission (slice 14 Task 10). Each act call of the submission sends it, also a retry
  // and a late Clef call. Its input is that of the original at the drop, so the text of the vision pages does not change
  // it.
  const job = useRef<JobContext | null>(null);
  // The jobs of the ingestions, and whether the last step of the current one failed (slice 14 Task 12). A job ends at the
  // read-back of the write, when the person removes the submission, or when a new one replaces it.
  const jobs = useJobs("ingestion", session, fetch);
  const stepFailed = useRef(false);
  const writeFailed = useRef(false);
  // What the model gave from the full list of each long list, by listKey (slice 13 Task 49). Memory only.
  const [lists, setLists] = useState<ReadonlyMap<string, ListState>>(() => new Map());
  // The same keys, read at once, so that a value gets one call only.
  const askedLists = useRef(new Set<string>());
  // The decision keys that got a Clef call after the review opened.
  const askedLate = useRef(new Set<string>());
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const publishesNow = useRef(publishes);
  publishesNow.current = publishes;
  // The manual form on a failed model step keeps the purpose of that submission.
  const lastAdjust = useRef<AdjustTarget | null>(null);
  const dataNowRef = useRef(dataNow);
  dataNowRef.current = dataNow;
  const mustClean = useCallback((byChat = false) => dataNowRef.current !== undefined && needsCleanCopy(dataNowRef.current(), byChat), []);
  // The send of the model calls of a submission. With "Hide personal data", a run of the original text sends nothing more, also
  // when another tab changed the choice and this page did not render yet.
  const modelSend = useCallback(
    (own: JobContext | null, isClean: boolean, byChat = false): FetchLike => {
      const send = jobs.send(own);
      return async (...request) => {
        if (!isClean && mustClean(byChat)) throw new Error("The data choice needs a clean copy.");
        return send(...request);
      };
    },
    [jobs, mustClean],
  );
  // Whether the load goes on with a model, whether the panel has a found list, and whether a write started.
  const isModelRun = useRef(false);
  const cleanWork = useRef(false);
  const onCleanWork = useCallback((has: boolean) => {
    cleanWork.current = has;
  }, []);
  const isWritten = useRef(false);
  // The answers that the person says are right, though they hold a made-up value: the name and the value. Memory only.
  const [rightAnswers, setRightAnswers] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      token.current += 1;
      abort.current?.abort();
    };
  }, []);

  // Clears the submission. keepJob is true when the same submission starts again.
  const reset = useCallback((keepJob: boolean) => {
    if (!keepJob) jobs.end(job.current, stepFailed.current || writeFailed.current ? "failed" : "not-confirmed");
    writeFailed.current = false;
    token.current += 1;
    abort.current?.abort();
    abort.current = null;
    job.current = null;
    askedLate.current = new Set();
    askedLists.current = new Set();
    setLists(new Map());
    isModelRun.current = false;
    isWritten.current = false;
    setRightAnswers(new Set());
    checkNumber.current += 1;
    requested.current = new Map();
    setState({ kind: "empty" });
    setDraft(EMPTY_DRAFT);
    setChecked(null);
    setFailure(null);
    setSent(null);
    setChecking(false);
    setHeld(false);
    setNamed(new Set());
    setLookups(new Map());
    setAddedValues(new Map());
    setSources([]);
    setConventionRead(null);
    setNotRead([]);
    setPageReads([]);
    setSelected([]);
    setNotNeeded(new Map());
    setLeftOut(new Set());
    setDefaultsRead(null);
    setRemovedAnswers([]);
    setDeclined(new Set());
    setRegistry(new Map());
    setRetrying(new Set());
    retryingRef.current = new Set();
  }, [jobs]);
  const clear = useCallback(() => reset(false), [reset]);
  // The id of the submission in the page now, also before the next render. The manual form of the same submission keeps it.
  // A form with no submission gives none.
  const withSubmission = useRef(false);
  const submissionId = useCallback(() => (withSubmission.current ? job.current?.jobId : undefined), []);

  // A change of the open scheme clears the form.
  const lastScheme = useRef(schemeId);
  useEffect(() => {
    if (lastScheme.current === schemeId) return;
    lastScheme.current = schemeId;
    clear();
  }, [schemeId, clear]);

  const isCurrent = useCallback((own: number) => mounted.current && own === token.current && session.current() === session.identity, [session]);

  // The body of the check: the defaults with the person's answers over them.
  const loaded = state.kind === "ready" ? state.loaded : undefined;
  const reviewSource = state.kind === "ready" ? state.review : null;
  // True when a Publish of the scheme ran after the reads. The person then reads and checks again before Confirm.
  const outdated = loaded !== undefined && loaded.publishes !== publishes;
  const submissionText = state.kind === "ready" ? (state.submission?.text ?? "") : "";
  const visionPages = state.kind === "ready" ? state.submission?.visionPages : undefined;
  const today = localDate(new Date());

  const quoteType: QuoteType = loaded?.quoteType ?? "FirstPremium";
  // The issues of a quote request (slice 5 Task 22). They need the published set, so they wait for the load.
  const request = state.kind === "ready" ? state.submission?.request : undefined;
  const issuesOfRequest: RequestIssue[] = useMemo(
    () => (loaded && request ? requestIssues(request, loaded.set, loaded.adjust?.purpose ?? "new-business", today) : []),
    [loaded, request, today],
  );
  // A left-out answer leaves the draft, so it leaves the body and the proposal. Undo puts it back.
  const draft: QuoteDraft = useMemo(() => {
    const names = new Set(leftOutNames(issuesOfRequest, leftOut).map(fold));
    if (names.size === 0) return draftState;
    return new Map([...draftState].filter(([name]) => !names.has(fold(name))));
  }, [draftState, issuesOfRequest, leftOut]);
  const openRequestIssues = issuesOfRequest.filter((issue) => !leftOut.has(issue.key)).length;
  // The base of the body: the case's answers for an adjustment (spec A13), and nothing more for new business.
  const base = useMemo(() => (loaded?.adjust ? caseDraft(loaded.adjust.answers, loaded.ratingFigures) : EMPTY_DRAFT), [loaded]);
  // The options of each choice question, so that a default with an HTML entity goes out as its option (Task 9q, R15).
  const reviewLookups = reviewSource?.lookups;
  const choiceOptions = useMemo(() => (loaded ? choiceOptionsOf(loaded.set, reviewLookups) : undefined), [loaded, reviewLookups]);
  // The defaults of the body. The review checks the mapping with them, and the in-play filter reads their triggers.
  // For an adjustment the case's answers are over them.
  const defaults = useMemo(
    () =>
      loaded
        ? Object.fromEntries(quoteAnswers(loaded.initialise.answers, base, { today, ratingFigures: loaded.ratingFigures, choiceOptions }).map((item) => [item.questionName, item.value]))
        : {},
    [loaded, base, today, choiceOptions],
  );
  const decided = useMemo(
    () =>
      Object.fromEntries(
        [...draft].filter(([, item]) => item.source === "person" || item.source === "clef" || item.source === "derived" || item.source === "convention").map(([name, item]) => [name, item.value]),
      ),
    [draft],
  );
  const mapped = useMemo(
    () =>
      loaded && reviewSource
        ? checkMapping(reviewSource.mapping, submissionText, loaded.set, quoteType, { defaults, answers: decided, lookups: reviewSource.lookups })
        : null,
    [loaded, reviewSource, submissionText, quoteType, defaults, decided],
  );
  // A fact that the person marked as not needed gives no answer and no cover date (review R3 of Task 9n).
  const unmarked = useMemo(() => (mapped === null ? null : withoutMarked(mapped, notNeeded)), [mapped, notNeeded]);
  // The decisions of the review. Each keeps its number, and a closed decision stays visible (review.ts).
  // A message of Core for a question that the person answered after the check is stale, so it gives no review decision
  // and no message on a review decision (Task 9y). The check runs by itself only when no decision is open, so a result can be old.
  // A message of a question that left play since the check is stale too (Task 9ab). The current answers are the layers
  // of the Shown because line: the defaults, the first answer of each name of the facts, and the decided answers.
  const latestResult = useMemo(() => {
    if (checked === null) return null;
    const answered = withoutAnsweredSince(checked.result, checked.answers, decided);
    if (!loaded || unmarked === null) return answered;
    const current = foldedAnswers(
      defaults,
      firstAnswers(unmarked.answers).map((answer) => [answer.name, answer.value] as const),
      decided,
    );
    return withoutLeftPlay(answered, loaded.set, quoteType, checked.answers, current);
  }, [checked, decided, loaded, unmarked, defaults, quoteType]);
  // The scheme conventions that code can use, and the count of rows that it cannot use (Task 9u).
  const conventions = useMemo(
    () => (loaded && conventionRead ? checkConventions(conventionRead.read.rows, loaded.set, quoteType, reviewLookups) : null),
    [loaded, conventionRead, quoteType, reviewLookups],
  );
  const listed = useMemo(() => new Map<string, ListSuggestion>([...lists].flatMap(([key, item]) => (item.kind === "suggested" ? [[key, item] as const] : []))), [lists]);
  const resolved = useMemo(
    () =>
      loaded && reviewSource && mapped
        ? resolveDecisions(mapped, loaded.set, quoteType, { draft, clef: reviewSource.clef, listed, dryRun: latestResult, today, conventions: conventions?.usable, defaults, declined })
        : [],
    [loaded, reviewSource, mapped, draft, listed, quoteType, latestResult, today, conventions, defaults, declined],
  );
  // With DERIVED_NEEDS_ACCEPT false, a derived value closes its decision with no draft entry, so it joins the body.
  // The text form keeps the body stable when a new check result gives new decision objects with the same answers.
  const derivedClosed = useMemo(
    () => JSON.stringify(resolved.flatMap((decision) => (decision.closed?.source === "derived" ? decision.closed.answers.map((answer) => [answer.name, answer.value]) : []))),
    [resolved],
  );
  // The answers of the body: the mapped facts, then the answers of the person and Clef over them. Of two facts that
  // conflict, the first gives the value until the person picks one. An answer whose question left play leaves the body,
  // as checkMapping does for a mapped fact (slice 5 Task 14). The draft keeps it, so it comes back with its question.
  // The check and the write send this one body.
  const sendDraft = useMemo(() => {
    let merged: QuoteDraft = draft;
    if (unmarked !== null) {
      const joined = new Map<string, DraftAnswer>();
      for (const item of unmarked.answers) if (draftValue(joined, item.name) === undefined) joined.set(item.name, { value: item.value, source: "fact" });
      for (const [name, item] of draft) withAnswer(joined, name, item);
      for (const [name, value] of JSON.parse(derivedClosed) as [string, string][]) {
        if (draftValue(draft, name) === undefined) withAnswer(joined, name, { value, source: "derived" });
      }
      merged = joined;
    }
    // An accepted cover date of Task 9l goes to the cover field of the request through checkMapping, never to the body.
    merged = withoutCoverAnswers(merged);
    return loaded ? inPlayDraft(loaded.set, defaults, merged, quoteType) : merged;
  }, [unmarked, draft, derivedClosed, loaded, defaults, quoteType]);
  // The body of the check. For an adjustment: the defaults, then the case's answers, then the draft (spec A13).
  // sourcedBody gives each answer with its source, for the copy of the review (Task 35). body is the same answers
  // without the sources, so the copy and the request cannot differ.
  const sourcedBody = useMemo(
    () => (loaded ? sourcedAnswers(loaded.initialise.answers, overCase(base, sendDraft), { today, ratingFigures: loaded.ratingFigures, choiceOptions }) : []),
    [loaded, base, sendDraft, today, choiceOptions],
  );
  const body = useMemo(() => plainAnswers(sourcedBody), [sourcedBody]);
  // Each answer that the form has, for "Hide personal data" of the chat (slice 13 Task 20). The body has one answer for each question
  // in play. So the other two lists give an answer that the person left out, and the second of two facts that conflict.
  const answerLists = useMemo(
    (): CaseAnswer[][] => [body, [...draftState].map(([questionName, { value }]) => ({ questionName, value })), (mapped?.answers ?? []).map(({ name, value }) => ({ questionName: name, value }))],
    [body, draftState, mapped],
  );
  // The answers as one text, to tell whether a result is for the current answers. It stays in memory only.
  const key = useMemo(() => JSON.stringify(body), [body]);
  const invalid = useMemo(
    () => new Map(checked?.result.status === "Invalid" ? checked.result.questions.map((question) => [question.name, question.message]) : []),
    [checked],
  );
  const current = checked !== null && checked.key === key;
  const rows: ManualRow[] = useMemo(
    () => (loaded && !reviewSource ? manualRows(loaded.set, body, draft, quoteType, { invalid, named, current }) : []),
    [loaded, reviewSource, body, draft, quoteType, invalid, named, current],
  );
  // keepDecisions is pure. The same inputs give the same numbers, so the numbers of this render are the ones saved.
  const kept = useMemo(() => keepDecisions(registry, resolved, draft), [registry, resolved, draft]);
  // Task 9s: the answers that put the question of a required or an invalid decision in play. Code works them out from
  // the answers of the body: the defaults, the first answer of each name of the facts that the person did not mark as
  // not needed, and the decided answers (review R1 and R2).
  const shown = useMemo(
    () => (loaded && reviewSource && unmarked ? shownBecauseOf(loaded.set, quoteType, { defaults, caseAnswers: base, answers: unmarked.answers, draft }) : null),
    [loaded, reviewSource, unmarked, quoteType, defaults, base, draft],
  );
  // An invalid decision gets a line only while the check that gave Core's message is for the current answers (review O2).
  const decisions = useMemo(() => (shown === null ? kept.decisions : withShownBecause(kept.decisions, shown, { checkCurrent: current })), [kept, shown, current]);
  useEffect(() => {
    // Save only when a decision is new. A closed decision that leaves the resolved list shows in its saved form, and
    // keepDecisions works out its closed state from the draft again.
    if ([...kept.registry.keys()].some((key) => !registry.has(key))) setRegistry(kept.registry);
  }, [kept, registry]);
  const labels = useMemo(() => (loaded ? optionLabels(loaded.set) : new Map<string, Map<string, string>>()), [loaded]);
  const facts = useMemo(() => new Map((mapped?.facts ?? []).map((fact) => [fact.id, fact])), [mapped]);
  // The messages of the review decisions leave out a message that an answer of the person made stale (Task 9y). A manual
  // row keeps it, with the time of its check.
  const invalidByName = useMemo(
    () => new Map(latestResult?.status === "Invalid" ? latestResult.questions.map((question) => [fold(question.name), question.message]) : []),
    [latestResult],
  );
  const clefFailed = reviewSource?.run?.clefFailed;
  // True when a unit of the job failed, so that its pages are not covered (review R4 of Task 9n).
  const unitFailed = reviewSource?.run?.coverage.some((page) => page.state === "not covered") ?? false;
  const reviewRows: ReviewRow[] = useMemo(
    () =>
      decisions.map((decision) => ({
        decision,
        view: decisionView(decision, { text: submissionText, facts, labels, invalid: invalidByName, clefFailed: clefFailed ?? new Set(), lists, visionPages }),
      })),
    [decisions, submissionText, facts, labels, invalidByName, clefFailed, lists, visionPages],
  );
  const review: ReviewModel | null = useMemo(
    () => (loaded && mapped ? buildReview({ checked: mapped, set: loaded.set, quoteType, submission: submissionText, decisions, visionPages, unitFailed }) : null),
    [loaded, mapped, quoteType, submissionText, decisions, visionPages, unitFailed],
  );
  // The marks in the submission: the spans that code found for the selected facts, one for each quote piece.
  const marks: QuoteSpan[] = useMemo(
    () =>
      selected.flatMap((id) => {
        const fact = facts.get(id);
        return fact === undefined ? [] : factLocation(submissionText, fact).marks;
      }),
    [selected, facts, submissionText],
  );
  // The time of the check that gave the rows' messages, when it is not for the current answers.
  const messageAt = checked !== null && !current ? checked.at : null;
  // True when the last answer came from a text or number box that the person types in. Then the check waits longer.
  // A date uses the short wait.
  const typed = useRef(false);
  const partsRef = useRef<RowPart[]>([]);
  partsRef.current = [...rows.flatMap((row) => row.parts), ...reviewRows.flatMap((item) => item.view.parts)];
  const decisionsRef = useRef(decisions);
  decisionsRef.current = decisions;
  const openCount = reviewSource ? decisions.filter((decision) => decision.closed === null).length : rows.filter((row) => row.open).length;
  // The open facts of the review (Task 9n, Nic's rule of 2026-11-29: every fact is resolved before Confirm). They are not
  // in openCount, so that the check still runs by itself while a fact is open.
  const openFacts = review === null ? 0 : openFactIds(review, notNeeded).length;

  // What the new business proposal needs (slice 5 Task 14): the body of the check, the draft, the defaults as Core sent
  // them, and the cover dates that no question asks. Null until the load is done. It stays in memory only.
  const submission = state.kind === "ready" ? state.submission : undefined;
  const cover = unmarked?.cover;
  // The search of each answer that Assist adds for each made-up value of the clean copy (slice 13 Task 44). The answers of the
  // record are not in it, because they do not come from the mapping.
  const back = reviewSource?.clean?.back;
  const madeUp = useMemo(() => {
    if (back === undefined) return [];
    const answers = [...[...sendDraft].map(([name, item]) => ({ name, value: item.value })), ...COVER_FIELDS.flatMap((field) => (cover?.[field] === undefined ? [] : [{ name: coverAnswerName(field), value: cover[field].value }]))];
    return answers.filter(({ name, value }) => back.madeUpIn(value) !== undefined && !rightAnswers.has(rightKey(name, value)));
  }, [back, sendDraft, cover, rightAnswers]);
  const quote: QuoteInput | null = useMemo(() => {
    if (!loaded || submission === undefined) return null;
    // A quote request gives its readable cover dates from the body. A date that Assist cannot read is never sent.
    const fromRequest: QuoteInput["cover"] = request ? requestCover(request) : {};
    const dates: QuoteInput["cover"] = { ...fromRequest };
    if (cover?.inceptionDate !== undefined) dates.inceptionDate = cover.inceptionDate.value;
    if (cover?.expiryDate !== undefined) dates.expiryDate = cover.expiryDate.value;
    const input: QuoteInput = {
      submission,
      schemeId: loaded.initialise.schemeId,
      initialise: loaded.initialise.answers,
      body,
      sourcedBody,
      draft: sendDraft,
      cover: dates,
      key,
      openDecisions: openCount,
      openFacts,
      openRequestIssues,
      madeUpAnswers: madeUp.map(({ name }) => name),
      fromCleanCopy: back !== undefined,
      set: loaded.set,
      jobId: loaded.jobId,
    };
    const adjust = loaded.adjust;
    if (adjust !== null) {
      // The effective date of a fact: a cover date, or a fact on a question of control type InceptionDate. It fills the
      // control only when it changes the case (effectiveDateFact).
      const inceptionQuestions = inceptionQuestionNames(loaded.set);
      const names = new Set(inceptionQuestions.map((name) => name.toLowerCase()));
      const changes = adjustmentDelta(adjust.answers, today, sendDraft);
      const changed = new Set(changes.map((change) => change.questionName.toLowerCase()));
      const candidates: DateCandidate[] = [];
      if (cover?.inceptionDate !== undefined) candidates.push({ value: cover.inceptionDate.value, inDelta: false });
      for (const [name, item] of sendDraft) {
        if (item.source === "fact" && names.has(name.toLowerCase())) candidates.push({ value: item.value, inDelta: changed.has(name.toLowerCase()) });
      }
      // The readable InceptionDate of an adjustment quote request is the effective date, as Postman would send it.
      const effectiveFact = fromRequest.inceptionDate ?? effectiveDateFact(candidates, adjust.inceptionDate);
      input.adjustment = {
        purpose: adjust.purpose,
        caseId: adjust.caseId,
        caseRecordId: adjust.caseRecordId,
        changes,
        effectiveFact: adjust.purpose === "renewal" ? null : effectiveFact,
        recordInception: adjust.inceptionDate,
        recordExpiry: adjust.expiryDate ?? null,
        today,
        expiryOrderOpen: issuesOfRequest.some((issue) => issue.kind === "expiry-order" && !leftOut.has(issue.key)),
        inceptionQuestions,
      };
      if (adjust.purpose === "adjustment" && fromRequest.expiryDate !== undefined && !expiryLeftOut(leftOut)) input.adjustment.expiryDate = fromRequest.expiryDate;
    }
    return input;
  }, [loaded, submission, request, cover, body, sourcedBody, sendDraft, key, openCount, openFacts, openRequestIssues, madeUp, back, today, leftOut, issuesOfRequest]);

  const runCheck = useCallback(
    async (target: Loaded, answers: readonly QuoteAnswer[], answersKey: string) => {
      const own = token.current;
      const number = ++checkNumber.current;
      setSent({ key: answersKey, count: answers.length });
      setChecking(true);
      const { requestId, schemeId: id, questionSetId } = target.initialise;
      // Only the reply of the latest check changes the state. A newer check owns the checking flag.
      const latest = () => isCurrent(own) && number === checkNumber.current;
      try {
        const result = await validateAll(clientOf(target.jobId), { requestId, schemeId: id, questionSetId, quoteType: target.quoteType }, answers);
        if (!latest()) return;
        setChecking(false);
        if (!result.ok) {
          if (ended(result.kind)) return endedRef.current();
          setFailure({ key: answersKey, text: reasonOf(INGEST_TEXT.checkFailed, result.kind, result.status) });
          return;
        }
        setFailure(null);
        setChecked({ result: result.data, at: new Date().toISOString(), answerCount: answers.length, key: answersKey, answers });
        if (result.data.status === "Invalid" && result.data.questions.length > 0) {
          const names = result.data.questions.map((question) => question.name);
          setNamed((current) => new Set([...current, ...names]));
        }
      } catch (error) {
        if (error instanceof StaleSessionError || !latest()) return;
        setChecking(false);
        setFailure({ key: answersKey, text: `${INGEST_TEXT.checkFailed} ${INGEST_TEXT.unexpected}` });
      }
    },
    [clientOf, isCurrent],
  );

  // The check by itself: once after the load, then after each change once no decision is open. A change waits
  // CHECK_DELAY_MS, and a later change starts the wait again. A check is sent once for the same answers.
  const sentKey = sent?.key ?? null;
  const due = loaded !== undefined && !held && !outdated && defaultsRead === null && sentKey !== key && (sent === null || openCount === 0);
  useEffect(() => {
    if (!due || !loaded) return;
    if (sentKey === null) {
      void runCheck(loaded, body, key);
      return;
    }
    const timer = setTimeout(() => void runCheck(loaded, body, key), typed.current ? TYPED_CHECK_DELAY_MS : CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [due, loaded, sentKey, body, key, runCheck]);

  // Read one data lookup once, with GET. A second request for the same id gets the same read. The options go to the
  // lookup state of the rows, and the read becomes a source. Undefined when the lookup was not read.
  const readLookup = useCallback(
    (api: ApiClient, id: number, own: number): Promise<string[] | undefined> => {
      const earlier = requested.current.get(id);
      if (earlier !== undefined) return earlier;
      setLookups((current) => new Map(current).set(id, { kind: "reading" }));
      const done = (lookup: LookupState) => {
        if (isCurrent(own)) setLookups((current) => new Map(current).set(id, lookup));
        return lookup.kind === "read" ? lookup.options : undefined;
      };
      const read = getDataLookup(api, id)
        .then((result) => {
          if (!isCurrent(own)) return undefined;
          if (!result.ok) {
            if (result.kind === "bad-id") return done({ kind: "failed", text: `Data lookup ${id} not read.` });
            if (result.kind === "incomplete") return done({ kind: "failed", text: `Data lookup ${id} not read. SchemeServe sent fewer or more rows than its count.` });
            if (ended(result.kind)) {
              endedRef.current();
              return undefined;
            }
            return done({ kind: "failed", text: reasonOf(`Data lookup ${id} not read.`, result.kind, result.status) });
          }
          setSources((current) => [
            ...current,
            {
              id: `ingest-lookup-${id}`,
              // Debug shows the id in the path. A lookup with no name shows its id.
              name: result.data.displayName.trim() || `Data lookup ${id}`,
              environment,
              path: `/datalookups/${id}`,
              readAt: new Date().toISOString(),
              size: { rows: result.data.rows.length },
            },
          ]);
          return done({ kind: "read", options: lookupOptions(result.data.rows) });
        })
        .catch((error: unknown) => {
          if (error instanceof StaleSessionError) return undefined;
          return done({ kind: "failed", text: `Data lookup ${id} not read. ${INGEST_TEXT.unexpected}` });
        });
      requested.current.set(id, read);
      return read;
    },
    [environment, isCurrent],
  );

  // The model job (mapping-run.ts): read each data lookup that the curated context names, then extract, the units, and
  // Clef. The review opens only when the job ends. A failed extract step opens no review.
  const mapWithModel = useCallback(
    async (own: number, submission: Submission, target: Loaded, signal: AbortSignal, byChat: boolean, clean?: CleanCopy) => {
      const back = clean === undefined ? undefined : restorer(submission.text, clean);
      const set = target.set;
      const pages = withoutNeverShown(setBehaviour(set, target.quoteType)).behaviour.pages;
      const read = new Map<string, string[]>();
      const api = clientOf(target.jobId);
      await Promise.all(
        namedLookupIds(pages).map(async (id) => {
          const number = Number(id);
          if (!Number.isSafeInteger(number) || number <= 0) return;
          const options = await readLookup(api, number, own);
          if (options !== undefined) read.set(id, options);
        }),
      );
      if (!isCurrent(own)) return;
      const known = target.adjust ? caseDraft(target.adjust.answers, target.ratingFigures) : EMPTY_DRAFT;
      const defaults = Object.fromEntries(
        quoteAnswers(target.initialise.answers, known, { today: localDate(new Date()), ratingFigures: target.ratingFigures, choiceOptions: choiceOptionsOf(set, read) }).map((item) => [
          item.questionName,
          item.value,
        ]),
      );
      const outcome = await runMapping({
        send: modelSend(job.current, clean !== undefined, byChat),
        // With a clean copy, the model gets the copy only. No step after this one has another text.
        submission: clean?.text ?? submission.text,
        noClefFor: back && ((mapping) => back.restore(mapping).changed),
        formFieldValues: submission.formFieldValues,
        set,
        quoteType: target.quoteType,
        defaults,
        lookups: read,
        current: () => isCurrent(own),
        signal,
        onSessionEnded: () => endedRef.current(),
        onProgress: (progress) => {
          if (isCurrent(own)) setState({ kind: "mapping", submission, progress });
        },
      });
      if (outcome === null || !isCurrent(own)) return;
      if (!outcome.ok) {
        // A bundle too large for the model lists its files (Task 18f).
        const text = outcome.text === MAPPING_TEXT.tooLarge && submission.kind === "bundle" ? `${outcome.text} ${bundleFilesText(submission)}` : outcome.text;
        setState({ kind: "failed", submission, text, byHand: true, clean });
        setNotRead([text]);
        return;
      }
      const { result } = outcome;
      // The effect of the check by itself sends the first check.
      const review: ReviewSource = { mapping: result.mapping, clef: result.clef, lookups: read, run: result };
      setState({ kind: "ready", submission, loaded: target, review: back === undefined ? review : restoredReview(review, result, back) });
    },
    [modelSend, clientOf, readLookup, isCurrent],
  );

  // Converts a PDF or a DOCX to text through the Worker (slice 5 Task 18). The drop then starts on the text.
  // dropJob is the job of the drop. A conversion starts before its submission does, so the drop gives the job.
  // A 401 ends the session, as each other call does.
  const convert = useCallback(
    async (file: File, kind: ConvertKind, dropJob?: JobContext): Promise<ConvertResult> => {
      const result = await convertFile(jobs.send(dropJob), file, kind);
      if (!result.ok && result.reason === "session-ended") endedRef.current();
      return result;
    },
    [jobs],
  );

  // Load: :initialise for new business, then the question set that it names. Then the model job, when the mode asks
  // for it. Then the first check with the defaults.
  // With adjust, the load is for an adjustment of that case (slice 5 Task 16): :initialise with quoteType=Adjustment,
  // or with quoteType=Renewal for a renewal (slice 5 Task 17),
  // and the answers of the case's latest record, which the open of the case read. The check lays them over the defaults.
  // ownJob is the job of the drop. A start with none, such as the sample, opens one.
  // With no submission, the start is always that of the manual form.
  // clean is the clean copy that the person signed off (slice 13 Task 44). When the data choice asks for one, a model start with
  // none opens the step that makes it. It reads nothing and sends nothing.
  const start = useCallback(
    async (submission: Submission | null, mode: StartMode = "model", adjust: AdjustTarget | null = null, ownJob?: JobContext, byChat = false, clean?: CleanCopy) => {
      if (schemeId === undefined) return;
      reset(ownJob !== undefined && ownJob.jobId === job.current?.jobId);
      setHeld(byChat);
      job.current = ownJob ?? jobs.open(submission === null ? {} : { browserInputKind: submission.kind, browserInputChars: submission.characters });
      withSubmission.current = submission !== null;
      jobs.update(job.current);
      const { jobId } = job.current;
      const api = clientOf(jobId);
      lastAdjust.current = adjust;
      if (mode === "model" && submission !== null && submission.request === undefined && clean === undefined && mustClean(byChat)) {
        setSources(submissionSources(submission, environment, new Date().toISOString()));
        const hasNoText = noPageRead(submission);
        setState(hasNoText ? { kind: "failed", submission, text: CLEAN_TEXT.noText, byHand: true } : { kind: "cleaning", submission, adjust, byChat });
        if (hasNoText) setNotRead([CLEAN_TEXT.noText]);
        return;
      }
      isModelRun.current = mode === "model";
      const own = token.current;
      const publishesBefore = publishesNow.current;
      const controller = new AbortController();
      abort.current = controller;
      const skip = new AbortController();
      pageSkip.current = skip;
      const readAt = new Date().toISOString();
      setSources(submission === null ? [] : submissionSources(submission, environment, readAt));
      setState({ kind: "loading", submission });
      // The vision calls start now, beside the load, with no click (Nic's decision 4).
      const vision =
        mode === "model" && clean === undefined && submission !== null && wantsVision(submission)
          ? readUnreadPages({
              send: modelSend(job.current, false, byChat),
              submission,
              open: (file) => openPageImages(file),
              signal: controller.signal,
              skip: skip.signal,
              current: () => isCurrent(own),
              onProgress: (reads) => {
                if (isCurrent(own)) setPageReads(reads);
              },
              onSessionEnded: () => endedRef.current(),
              // An error of the job is not shown and not logged. The load then stops with a fixed text (review O2).
            }).catch(() => "error" as const)
          : null;
      const fail = (text: string) => {
        // A failed load stops the vision calls. Nothing maps the text.
        controller.abort();
        setState({ kind: "failed", submission, text, clean });
        setNotRead([text]);
      };
      try {
        // A quote request starts only for its own kind and case. The drop checks this. Assist never switches the case.
        const request = submission?.request;
        if (request !== undefined && !requestFitsStart(request, adjust === null ? { purpose: "new-business" } : { purpose: adjust.purpose, caseId: adjust.caseId })) {
          return fail(INGEST_TEXT.requestOtherCase);
        }
        const quoteType: QuoteType = adjust === null ? "FirstPremium" : adjust.purpose === "renewal" ? "Renewal" : "Adjustment";
        const defaults = await initialise(api, schemeId, quoteType);
        if (!isCurrent(own)) return;
        if (!defaults.ok) {
          if (ended(defaults.kind)) return endedRef.current();
          return fail(reasonOf(initialiseFailedText(adjust), defaults.kind, defaults.status));
        }
        const read = await getQuestionSetById(api, defaults.data.questionSetId);
        if (!isCurrent(own)) return;
        if (!read.ok) {
          if (ended(read.kind)) return endedRef.current();
          return fail(reasonOf(INGEST_TEXT.setFailed, read.kind, read.status));
        }
        const parsed = parseQuestionSet(read.data);
        if (!parsed.ok) return fail(INGEST_TEXT.setUnreadable);
        if (parsed.set.schemeId !== schemeId) return fail(INGEST_TEXT.setOtherScheme);
        setSources((current) => [
          ...current,
          ...readSources(parsed.set, defaults.data, adjust, environment, new Date().toISOString()),
        ]);
        // The scheme conventions (Task 9u). A failed read gives none, and the review works without them.
        const conventionRows = await conventionSourceFor(api)
          .rows(environment, schemeId)
          .catch(() => null);
        if (!isCurrent(own)) return;
        if (conventionRows !== null) setConventionRead({ read: conventionRows, readAt: new Date().toISOString() });
        const target: Loaded = { initialise: defaults.data, set: parsed.set, ratingFigures: ratingFigureNames(parsed.set), quoteType, adjust, jobId, publishes: publishesBefore };
        if (mode === "model" && submission !== null) {
          let mapped = submission;
          if (vision !== null) {
            const result = await vision;
            if (!isCurrent(own)) return;
            if (result === "error") return fail(INGEST_TEXT.unexpected);
            if (result === null) return;
            mapped = result.submission;
            setPageReads(result.reads);
            setSources((current) => [...submissionSources(mapped, environment, readAt), ...current.slice(submissionSources(submission, environment, readAt).length)]);
            if ((mapped.visionPages ?? []).length === 0 && noPageRead(mapped)) {
              setState({ kind: "failed", submission: mapped, text: INGEST_TEXT.noPageRead, byHand: true });
              setNotRead([INGEST_TEXT.noPageRead]);
              return;
            }
            setState({ kind: "loading", submission: mapped });
          }
          return await mapWithModel(own, mapped, target, controller.signal, byChat, clean);
        }
        if (mode === "request") {
          // The answers of the body go into the draft as they are. A name that the set does not have goes out too, and its
          // issue blocks Confirm until the person leaves it out (Task 22).
          const seeded = new Map<string, DraftAnswer>();
          for (const item of submission?.request?.answers ?? []) withAnswer(seeded, item.questionName, { value: item.value, source: "request" });
          setDraft(seeded);
        }
        // The effect of the check by itself sends the first check.
        setState({ kind: "ready", submission, loaded: target, review: typeof mode === "string" || submission === null ? null : mode });
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own)) return;
        fail(INGEST_TEXT.unexpected);
      }
    },
    [clientOf, jobs, schemeId, environment, reset, isCurrent, mapWithModel, modelSend, mustClean],
  );

  // A misfit or a gate that appears after the review opened, for example after an answer brings a question into play,
  // gets one Clef call. A key that has a proposal, a failed call, or an earlier call gets none.
  // With a clean copy, the call has the facts of the copy. A fact with another value than in the copy gets none (slice 13 Task 44).
  useEffect(() => {
    const run = reviewSource?.run;
    const controller = abort.current;
    if (reviewSource === null || run === undefined || controller === null) return;
    const { clean } = reviewSource;
    if (clean === undefined && dataNowRef.current !== undefined && needsCleanCopy(data)) return;
    const own = token.current;
    const sentFacts = clean === undefined ? facts : new Map((run.units?.facts ?? []).map((fact) => [fact.id, fact]));
    const asks = decisions.flatMap((decision) => {
      const { key } = decision;
      if (clean !== undefined && decision.factIds.some((id) => clean.changed.has(id))) return [];
      if (decision.closed !== null || reviewSource.clef.has(key) || run.clefFailed.has(key) || askedLate.current.has(key)) return [];
      const body = clefBody(decision, sentFacts);
      return body === null ? [] : [{ decision, body }];
    });
    if (asks.length === 0) return;
    for (const ask of asks) askedLate.current.add(ask.decision.key);
    void runClef({ send: modelSend(job.current, clean !== undefined), signal: controller.signal, current: () => isCurrent(own), asks }).then((result) => {
      if (!isCurrent(own)) return;
      setState((current) => {
        if (current.kind !== "ready" || current.review === null || current.review.run === undefined) return current;
        const { review } = current;
        const earlier = review.run!;
        return {
          ...current,
          review: {
            ...review,
            clef: new Map([...review.clef, ...result.clef]),
            run: { ...earlier, clefFailed: new Set([...earlier.clefFailed, ...result.failed]), calls: [...earlier.calls, ...result.calls] },
          },
        };
      });
    });
  }, [decisions, reviewSource, facts, data, modelSend, isCurrent]);

  // A value that matches no option of a long list goes to the model with the full list, only with "Use real data" (slice 13 Task
  // 49). With "Hide personal data", with no choice, and in a page with no chat, no row goes out. The review does not wait for it.
  useEffect(() => {
    const run = reviewSource?.run;
    const controller = abort.current;
    if (run === undefined || controller === null || reviewSource?.clean !== undefined || data !== "real") return;
    const isReal = () => dataNowRef.current?.() === "real";
    if (!isReal()) return;
    const asks = decisions.flatMap((decision) => {
      if (!wantsList(decision) || decision.control.kind !== "options" || askedLists.current.has(listKey(decision))) return [];
      return [{ key: listKey(decision), question: plainText(decision.text) || null, value: decision.value, options: decision.control.options, labels: decision.formName === null ? undefined : labels.get(fold(decision.formName)) }];
    });
    if (asks.length === 0) return;
    const own = token.current;
    const keys = asks.map(({ key }) => key);
    for (const key of keys) askedLists.current.add(key);
    setLists((current) => new Map([...current, ...keys.map((key) => [key, { kind: "asking" }] as const)]));
    const send = jobs.send(job.current);
    let isBlocked = false;
    const sendReal: FetchLike = async (...request) => {
      isBlocked ||= !isReal();
      if (!isReal()) throw new Error("The rows of a lookup need the choice of real data.");
      return send(...request);
    };
    void runLists({ send: sendReal, signal: controller.signal, current: () => isCurrent(own), asks, onSessionEnded: () => endedRef.current() }).then(({ answers, calls }) => {
      if (!isCurrent(own)) return;
      // A choice that changed during the calls stopped some of them. A value with no whole answer then gets a new try, at once or
      // when the choice comes back.
      const isOpen = (answer: ListAnswer | undefined) => answer === undefined || answer.kind === "failed" || (answer.kind !== "suggested" && answer.missed > 0);
      const open = isBlocked ? keys.filter((key) => isOpen(answers.get(key))) : [];
      for (const key of open) askedLists.current.delete(key);
      setLists((current) => {
        const next = new Map(current);
        for (const key of keys) {
          const answer = answers.get(key);
          if (answer === undefined || open.includes(key)) next.delete(key);
          else next.set(key, answer);
        }
        return next;
      });
      if (calls.length === 0) return;
      setState((current) => {
        if (current.kind !== "ready" || current.review?.run === undefined) return current;
        const earlier = current.review.run.calls;
        const before = earlier.filter((call) => call.kind === "list").length;
        const added = calls.map((call) => (call.kind === "list" ? { ...call, number: before + call.number } : call));
        return { ...current, review: { ...current.review, run: { ...current.review.run, calls: [...earlier, ...added] } } };
      });
    });
  }, [decisions, reviewSource, data, labels, jobs, isCurrent]);

  // A FileLookup row reads its lookup once, with GET, when the row first shows.
  useEffect(() => {
    if (!loaded) return;
    const own = token.current;
    const api = clientOf(loaded.jobId);
    const controls = [...rows.map((row) => row.control), ...decisions.map((decision) => decision.control)];
    for (const control of controls) {
      if (control.kind !== "lookup" || control.lookupId === null) continue;
      void readLookup(api, control.lookupId, own);
    }
  }, [loaded, rows, decisions, clientOf, readLookup]);

  // An answer of the person. An empty answer removes it, so the default counts again. For a tick box, an empty answer
  // says that the box is not ticked. It stays in the draft, so a tick of the default, the case, or a fact does not count.
  const answer = useCallback((name: string, value: string) => {
    const key = name.toLowerCase();
    const part = partsRef.current.find((item) => item.name.toLowerCase() === key);
    // A name that matches no part, such as an email confirmation copy, leaves the wait as it is.
    if (part !== undefined) {
      const { control } = part;
      typed.current = control.kind === "text" || control.kind === "number" || (control.kind === "lookup" && control.lookupId === null);
    }
    setDraft((current) => {
      const next = new Map(current);
      if (value === "" && part?.control.kind !== "tick") next.delete(name);
      else next.set(name, { value, source: "person" } satisfies DraftAnswer);
      return next;
    });
  }, []);

  // One new value of a data lookup (AddLookupValue.tsx). The list of the read-back replaces the options in the rows, in the
  // review, and in the sources. The value is the answer of the person, and the check runs again, also for the same answers.
  const [addedValues, setAddedValues] = useState<ReadonlyMap<number, readonly string[]>>(() => new Map());
  const [addingValue, setAddingValue] = useState(false);
  const lookupWrite = useMemo((): LookupWrite | undefined => {
    if (!loaded || session.identity.readOnly) return undefined;
    const own = token.current;
    const ids = new Map<string, number>();
    for (const page of setBehaviour(loaded.set, loaded.quoteType).pages) {
      for (const { name, options } of page.questions) {
        const id = options.kind === "lookup" ? lookupIdOf(options.lookupId) : null;
        if (id !== null) ids.set(fold(name), id);
      }
    }
    return {
      environment,
      api: clientOf(loaded.jobId),
      idOf: (formName) => (formName === null ? null : (ids.get(fold(formName)) ?? null)),
      added: addedValues,
      onWriting: setAddingValue,
      onAdded: (name, value, record) => {
        if (!isCurrent(own)) return;
        const id = record.dataLookupId;
        const options = lookupOptions(lookupValues(record).map((item) => [item]));
        requested.current.set(id, Promise.resolve(options));
        setLookups((current) => new Map(current).set(id, { kind: "read", options }));
        setState((current) => (current.kind === "ready" && current.review ? { ...current, review: { ...current.review, lookups: new Map(current.review.lookups).set(String(id), options) } } : current));
        // A value that now fits closes its misfit, and the review keeps that decision as it was. It gets the new options too.
        const withOptions = <Control extends { kind: string }>(control: Control) => (control.kind === "options" ? { ...control, options } : control);
        setRegistry((current) =>
          new Map(
            [...current].map(([key, item]) => {
              const { decision } = item;
              if (decision.formName === null || ids.get(fold(decision.formName)) !== id) return [key, item];
              return [key, { ...item, decision: { ...decision, control: withOptions(decision.control), parts: decision.parts.map((part) => ({ ...part, control: withOptions(part.control) })) } }];
            }),
          ),
        );
        setSources((current) => current.map((source) => (source.id === `ingest-lookup-${id}` ? { ...source, readAt: new Date().toISOString(), size: { rows: options.length } } : source)));
        setAddedValues((current) => new Map(current).set(id, [...(current.get(id) ?? []), value]));
        answer(name, value);
        setSent(null);
      },
    };
  }, [loaded, session, environment, clientOf, addedValues, isCurrent, answer]);

  // Accept Clef's preselected option of one open decision. Below the threshold nothing is selected, so there is
  // nothing to accept. acceptClef also refuses a decision that the person closed.
  const acceptClefOf = useCallback((key: string) => {
    const decision = decisionsRef.current.find((item) => item.key === key);
    if (decision === undefined || decision.closed !== null) return;
    // A value that code derived comes first, because Clef gives no proposal beside it (T9f). A convention comes only on a
    // decision with neither (Task 9u).
    const accept = decision.derived !== null ? acceptDerived : decision.clef?.preselected === true ? acceptClef : decision.convention !== null ? acceptConvention : null;
    if (accept === null) return;
    typed.current = false;
    setDraft((current) => {
      const result = accept(current, decision);
      return result.ok ? result.draft : current;
    });
  }, []);

  // "Accept the N choices Clef made": each open decision whose Clef option is preselected.
  const acceptAllClef = useCallback(() => {
    const open = decisionsRef.current.filter((item) => item.closed === null && item.clef?.preselected === true);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptClef(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  // "Try this unit again": one map-submission call for one failed unit, with the body of its first call. A success
  // joins the units again, so the mapping, the coverage, and the decisions follow. The draft and the decision numbers
  // stay. The late Clef effect asks Clef for each new misfit or gate. The controller of the submission covers the
  // call, so Remove aborts it.
  const retry = useCallback(
    async (unitId: string) => {
      const run = reviewSource?.run;
      const controller = abort.current;
      if (run === undefined || controller === null || retryingRef.current.has(unitId)) return;
      const isClean = reviewSource?.clean !== undefined;
      if (!isClean && mustClean()) return;
      const own = token.current;
      const inFlight = retryingRef.current;
      inFlight.add(unitId);
      setRetrying((current) => new Set(current).add(unitId));
      const outcome = await retryUnit({ send: modelSend(job.current, isClean), signal: controller.signal, run, unitId });
      inFlight.delete(unitId);
      // A stale reply clears the flag too, so the button never stays disabled.
      setRetrying((current) => {
        if (!current.has(unitId)) return current;
        const next = new Set(current);
        next.delete(unitId);
        return next;
      });
      if (!isCurrent(own) || outcome === null) return;
      if (outcome.call.kind === "unit" && outcome.call.failure?.kind === "session-ended") {
        endedRef.current();
        return;
      }
      // A new mapping of a unit drops each mark of the person, so that each open fact is resolved again (review R4).
      if (outcome.call.kind === "unit" && outcome.call.failure === null) {
        setNotNeeded(new Map());
        setDeclined(new Set());
      }
      setState((current) => {
        if (current.kind !== "ready" || current.review === null || current.review.run === undefined) return current;
        const next = withUnit(current.review.run, outcome.result, outcome.call);
        const { clean } = current.review;
        return { ...current, review: clean === undefined ? { ...current.review, mapping: next.mapping, run: next } : restoredReview(current.review, next, clean.back) };
      });
    },
    [reviewSource, modelSend, mustClean, isCurrent],
  );

  // Task 9aa: the answers of a fact with several answers. Accept puts an answer in the draft with the source "person".
  // "Not this" declines it. Undo takes back either. Nothing is stored.
  const changePick = useCallback((decisionKey: string, change: (draft: QuoteDraft, decision: Decision) => { ok: true; draft: QuoteDraft } | { ok: false }) => {
    const decision = decisionsRef.current.find((item) => item.key === decisionKey);
    if (decision === undefined) return;
    typed.current = false;
    setDraft((current) => {
      const result = change(current, decision);
      return result.ok ? result.draft : current;
    });
  }, []);
  const acceptPickOf = useCallback((decisionKey: string, key: string) => changePick(decisionKey, (current, decision) => acceptPick(current, decision, key)), [changePick]);
  const acceptAllPicksOf = useCallback((decisionKey: string) => changePick(decisionKey, acceptAllPicks), [changePick]);
  const declinePick = useCallback((key: string) => setDeclined((current) => new Set(current).add(key)), []);
  const undoPickOf = useCallback(
    (decisionKey: string, key: string) => {
      setDeclined((current) => {
        if (!current.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      changePick(decisionKey, (current, decision) => undoPick(current, decision, key));
    },
    [changePick],
  );

  // "Accept the N values that code worked out": each open decision with a derived value (T9f).
  const acceptAllDerived = useCallback(() => {
    // A model's reading of a tick box, or its suggestion from a list, is not a value that code worked out (Task 9v).
    const open = decisionsRef.current.filter((item) => item.closed === null && item.derived !== null && item.derived.by === undefined);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptDerived(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  // "Accept the N conventions": each open decision that a scheme convention prefills (Task 9u). Clef's button does not
  // accept them, so the person sees the two kinds apart.
  const acceptAllConventions = useCallback(() => {
    const open = decisionsRef.current.filter((item) => item.closed === null && item.convention !== null);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptConvention(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  const startSample = useCallback(() => void start(sampleSubmission(), { mapping: SAMPLE_MAPPING, clef: SAMPLE_CLEF }), [start]);

  // "Get quote" after a Publish (slice 13 Task 47): the manual form for new business, with no submission.
  const startForm = useCallback((byChat = false) => void start(null, "manual", null, undefined, byChat), [start]);

  // The manual form on the submission of a failed model step, with no model call. The submission keeps its job.
  const startByHand = useCallback(() => {
    if (state.kind === "failed") void start(state.submission, "manual", lastAdjust.current, job.current ?? undefined);
  }, [state, start]);

  // The mapping of a submission that has none: the person answers by hand, or the mapping failed (slice 13 Task 17). A start
  // removes the answers, so it is off after one. Undefined when the page does not offer it.
  const unmapped = (state.kind === "ready" && state.review === null) || state.kind === "failed" ? (state.submission ?? undefined) : undefined;
  const needsClean = dataNow !== undefined && needsCleanCopy(data);
  // A copy that the person signed off already. The page has it after a mapping that failed.
  const signedCopy = state.kind === "failed" ? state.clean : undefined;
  const hasNoText = needsClean && unmapped !== undefined && noPageRead(unmapped);
  const mapOffer: { off?: string } | undefined =
    unmapped === undefined || unmapped.request !== undefined || (hasNoText && state.kind === "failed")
      ? undefined
      : draftState.size > 0
        ? { off: INGEST_TEXT.mapAnswered }
        : hasNoText
          ? { off: CLEAN_TEXT.noText }
          : {};
  const mapOpen = (byChat = false) => {
    if (unmapped === undefined || mapOffer === undefined || mapOffer.off !== undefined) return;
    void start(unmapped, "model", lastAdjust.current, job.current ?? undefined, byChat, mustClean(byChat) ? signedCopy : undefined);
  };
  // The mapping of the clean copy that the person signed off now.
  const mapClean = (clean: CleanCopy) => {
    if (state.kind === "cleaning") void start(state.submission, "model", state.adjust, job.current ?? undefined, state.byChat, clean);
  };

  // A change of the data choice (slice 13 Task 44). It stops a mapping that runs, and a clean copy with no found list. A clean copy
  // with one, and a review, stay: the page asks before a change removes them (cleanToLose, dropClean). A choice of another tab
  // cannot ask, so it removes neither. A review of the original text stays too, and it sends nothing more.
  const stopForChoice = useCallback(
    (submission: Submission) => {
      const own = job.current;
      reset(true);
      job.current = own;
      setSources(submissionSources(submission, environment, new Date().toISOString()));
      setState({ kind: "failed", submission, text: CLEAN_TEXT.stopped, byHand: true });
      setNotRead([CLEAN_TEXT.stopped]);
    },
    [reset, environment],
  );
  const lastNeeds = useRef(needsClean);
  useEffect(() => {
    if (lastNeeds.current === needsClean) return;
    lastNeeds.current = needsClean;
    const isRunning = state.kind === "mapping" || (state.kind === "loading" && isModelRun.current);
    if ((isRunning || (state.kind === "cleaning" && !needsClean && !cleanWork.current)) && state.submission !== null) stopForChoice(state.submission);
  }, [needsClean, state, stopForChoice]);
  // True when a change to real data would remove a clean copy with its decisions. After the start of a write, nothing goes.
  const cleanToLose = useCallback((): boolean => {
    if (isWritten.current) return false;
    if (state.kind === "cleaning") return cleanWork.current;
    if (state.kind === "ready") return state.review?.clean !== undefined;
    return (state.kind === "failed" && state.clean !== undefined) || ((state.kind === "loading" || state.kind === "mapping") && isModelRun.current && needsClean);
  }, [state, needsClean]);
  const dropClean = useCallback(() => {
    if (cleanToLose() && state.kind !== "empty" && state.submission !== null) stopForChoice(state.submission);
  }, [cleanToLose, state, stopForChoice]);
  const sayRight = useCallback((name: string, value: string) => setRightAnswers((current) => new Set(current).add(rightKey(name, value))), []);
  // The answers that code could not put back, for the person and for the evaluation.
  const lost = back === undefined ? [] : decisions.filter((decision) => decision.kind === "conversion" && decision.notRestored);
  const cleanReview = back === undefined ? null : { count: lost.length, open: lost.filter((decision) => decision.closed === null).length, madeUp };
  // Why a review sends nothing more to a model, or why a review of a clean copy stays with real data.
  const isModelReview = reviewSource?.run !== undefined;
  const choiceNote = !isModelReview ? undefined : needsClean && back === undefined ? CLEAN_TEXT.blocked : dataNow !== undefined && data === "real" && back !== undefined ? CLEAN_TEXT.kept : undefined;

  // Run again on a new business quote request (slice 5 Task 24). It reads :initialise again, so the check gets a new
  // requestId. The submission, the draft, and the left-out items stay, so the picks of useQuoteWrite stay too. While the
  // read is open, or after it failed, no check runs and the check is not Valid, so no proposal shows. After the read, the
  // check by itself runs with the new requestId. A failed read shows Try again. A new question set stops the submission,
  // because the rows came from the old set. It writes nothing.
  // After a Publish of the scheme (refresh, slice 13 Task 47), it also reads the question set again and goes on with it.
  // Each answer stays while the set has its question. The page names the others. An answer of a quote request stays,
  // because the issues of the request name it.
  const readDefaultsAgain = useCallback(
    async (submission: Submission | null, target: Loaded, own: number, refresh: boolean) => {
      if (schemeId === undefined) return;
      // A reply of an open check is not used.
      checkNumber.current += 1;
      setHeld(false);
      setChecked(null);
      setFailure(null);
      setChecking(true);
      setDefaultsRead({ kind: "reading" });
      const publishesBefore = publishesNow.current;
      const failed = (text: string) => {
        setChecking(false);
        setDefaultsRead({ kind: "failed", text });
      };
      try {
        const defaults = await initialise(clientOf(target.jobId), schemeId, target.quoteType);
        if (!isCurrent(own)) return;
        if (!defaults.ok) {
          if (ended(defaults.kind)) return endedRef.current();
          return failed(reasonOf(initialiseFailedText(target.adjust), defaults.kind, defaults.status));
        }
        let next: Loaded = { ...target, initialise: defaults.data };
        if (refresh) {
          const read = await getQuestionSetById(clientOf(target.jobId), defaults.data.questionSetId);
          if (!isCurrent(own)) return;
          if (!read.ok) {
            if (ended(read.kind)) return endedRef.current();
            return failed(reasonOf(INGEST_TEXT.setFailed, read.kind, read.status));
          }
          const parsed = parseQuestionSet(read.data);
          if (!parsed.ok) return failed(INGEST_TEXT.setUnreadable);
          if (parsed.set.schemeId !== schemeId) return failed(INGEST_TEXT.setOtherScheme);
          const { set } = parsed;
          next = { ...next, set, ratingFigures: ratingFigureNames(set), publishes: publishesBefore };
          const fresh = new Map(readSources(set, defaults.data, target.adjust, environment, new Date().toISOString()).map((source) => [source.id, source]));
          setSources((current) => current.map((source) => fresh.get(source.id) ?? source));
          const removed = namesNotIn(set, [...draftNow.current].flatMap(([name, item]) => (item.source === "request" ? [] : [name])));
          setDraft((current) => new Map([...current].filter(([name]) => !removed.includes(name))));
          // A later Publish can bring a question back. Then the line does not name it.
          setRemovedAnswers((current) => [...new Set(namesNotIn(set, [...current, ...removed]))]);
        }
        setChecking(false);
        setDefaultsRead(null);
        if (!refresh && defaults.data.questionSetId !== target.initialise.questionSetId) {
          setState({ kind: "failed", submission, text: INGEST_TEXT.setChanged });
          return;
        }
        setState((current) => (current.kind === "ready" && current.submission === submission ? { ...current, loaded: next } : current));
        // With no check sent, the check by itself runs at once with the new requestId.
        setSent(null);
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own)) return;
        failed(INGEST_TEXT.unexpected);
      }
    },
    [schemeId, clientOf, environment, isCurrent],
  );

  // The write of the current submission starts. The caller gives the result to the function that this returns: true when
  // SchemeServe made the record. Run again is a way to go on after a failure, so the job then stays open.
  const beginWrite = useCallback((): ((made: boolean) => void) => {
    const own = job.current;
    isWritten.current = true;
    const canGoOn = state.kind === "ready" && state.submission?.kind === "quote-request" && state.loaded.adjust === null;
    return (made) => {
      if (made) jobs.end(own, "confirmed");
      else if (!canGoOn) jobs.end(own, "failed");
      else if (job.current === own) writeFailed.current = true;
    };
  }, [state, jobs]);

  // True when the read starts. The caller frees the result only then.
  const runAgain = useCallback((): boolean => {
    if (state.kind !== "ready" || state.submission?.kind !== "quote-request" || state.loaded.adjust !== null || defaultsRead !== null) return false;
    writeFailed.current = false;
    void readDefaultsAgain(state.submission, state.loaded, token.current, outdated);
    return true;
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // Try again after a failed read of Run again, or of the read after a Publish.
  const retryDefaults = useCallback(() => {
    if (state.kind !== "ready" || defaultsRead?.kind !== "failed") return;
    void readDefaultsAgain(state.submission, state.loaded, token.current, outdated);
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // "Read and check again" after a Publish of the scheme.
  const readAgain = useCallback(() => {
    if (state.kind !== "ready" || !outdated || defaultsRead !== null) return;
    void readDefaultsAgain(state.submission, state.loaded, token.current, true);
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // "Check now", "Check now anyway", and "Check again".
  const checkNow = useCallback(() => {
    if (!loaded || outdated || defaultsRead !== null) return;
    setHeld(false);
    void runCheck(loaded, body, key);
  }, [loaded, outdated, body, key, runCheck, defaultsRead]);

  const check: CheckState = useMemo(() => {
    if (checking) return { kind: "checking", answerCount: sent?.count ?? 0 };
    if (checked !== null && checked.key === key) {
      const { result, at, answerCount } = checked;
      return result.status === "Valid" ? { kind: "valid", at, answerCount } : { kind: "invalid", at, answerCount, questions: result.questions };
    }
    const text = failure !== null && failure.key === key ? failure.text : null;
    // A check was sent for the current answers, and the platform did not answer it.
    if (checked !== null && sentKey === key) return { kind: "stale", at: checked.at, text };
    return { kind: "not-checked", anyway: openCount > 0, open: openCount, text, before: checked?.at ?? null, held };
  }, [checking, checked, key, failure, sent, sentKey, openCount, held]);

  stepFailed.current = state.kind === "failed" || defaultsRead?.kind === "failed" || ("text" in check && check.text !== null);

  // The person's resolution of open facts (Task 9n, sub-task 4): mark facts as not needed, one or all in one action, or
  // take one mark back. A mark writes nothing and changes no answer.
  // A mark holds the key of the current issues of the fact, from the review.
  const markNotNeeded = useCallback(
    (ids: readonly string[]) =>
      setNotNeeded((current) => {
        const next = new Map(current);
        const open = review === null ? [] : [...review.withIssue, ...review.notMapped, ...review.unplaced];
        for (const item of open) if (ids.includes(item.id)) next.set(item.id, item.issueKey);
        return next;
      }),
    [review],
  );
  const undoNotNeeded = useCallback(
    (id: string) =>
      setNotNeeded((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      }),
    [],
  );

  // Leave out an issue of a quote request, or take it back (slice 5 Task 22). It writes nothing.
  const leaveOut = useCallback((key: string) => setLeftOut((current) => new Set([...current, key])), []);
  const undoLeaveOut = useCallback(
    (key: string) =>
      setLeftOut((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      }),
    [],
  );

  // The current value of each answer name of the rows, from the body.
  const values = useMemo(() => {
    const byName = new Map(body.map((item) => [item.questionName.toLowerCase(), item.value]));
    const record: Record<string, string> = {};
    for (const row of rows) for (const part of row.parts) record[part.name] = byName.get(part.name.toLowerCase()) ?? "";
    // A decision shows the answer of the person or Clef only, never a default or a fact.
    for (const decision of decisions) {
      for (const part of decision.parts) {
        const item = draftValue(draft, part.name);
        record[part.name] = item !== undefined && (item.source === "person" || item.source === "clef" || item.source === "derived" || item.source === "convention") ? item.value : "";
      }
    }
    return record;
  }, [body, rows, decisions, draft]);

  // The source row of the conventions: "Conventions: <source>", the count of rows, and a note of the rows not used.
  const allSources = useMemo(() => {
    if (conventionRead === null) return sources;
    const { read, readAt } = conventionRead;
    const unused = (conventions?.unused ?? 0) + read.bad;
    const row: Source = {
      id: "ingest-conventions",
      name: `Conventions: ${read.name}`,
      environment,
      path: read.path,
      readAt,
      size: { rows: read.rows.length + read.bad },
      ...(unused === 0 ? {} : { note: `${unused} convention ${unused === 1 ? "row" : "rows"} not used` }),
    };
    return [...sources, row];
  }, [sources, conventionRead, conventions, environment]);

  return {
    state,
    submissionId,
    answerLists,
    rows,
    values,
    lookups,
    check,
    messageAt,
    sources: allSources,
    notRead,
    pageReads,
    skipPages,
    start,
    clear,
    runAgain,
    retryDefaults,
    defaultsRead,
    outdated,
    readAgain,
    removedAnswers,
    answer,
    lookupWrite,
    addingValue,
    checkNow,
    review,
    // The defaults of the body, for the score of a made-up document (slice 13 Task 39).
    defaults,
    reviewRows,
    notNeeded,
    markNotNeeded,
    undoNotNeeded,
    requestIssues: issuesOfRequest,
    leftOut,
    leaveOut,
    undoLeaveOut,
    selected,
    select: setSelected,
    marks,
    acceptClef: acceptClefOf,
    acceptAllClef,
    // The count of the values that wait for a call with the full list.
    listsAsked: [...lists.values()].filter(({ kind }) => kind === "asking").length,
    retrying,
    retryUnit: retry,
    acceptAllDerived,
    acceptAllConventions,
    acceptPick: acceptPickOf,
    acceptAllPicks: acceptAllPicksOf,
    declinePick,
    undoPick: undoPickOf,
    startSample,
    startForm,
    startByHand,
    mapOffer,
    mapOpen,
    needsClean,
    hasSignedCopy: signedCopy !== undefined,
    mapClean,
    onCleanWork,
    cleanToLose,
    dropClean,
    cleanReview,
    choiceNote,
    sayRight,
    convert,
    jobs,
    beginWrite,
    // The answers and the marks of the person. A quote request gives its own answers, so they do not count.
    ownAnswers: [...draftState.values()].filter(({ source }) => source !== "request").length + notNeeded.size + leftOut.size + declined.size,
    quote,
    schemeId,
  };
}

export type Ingest = ReturnType<typeof useIngest>;
