import { ENVIRONMENTS, type EnvironmentName } from "../environments";
import type { CoverField } from "../ingest/facts";
import { foldedAnswers, questionsInPlay } from "../ingest/in-play";
import { isPlaceholder, quoteScope, type QuoteType } from "../ingest/set-behaviour";
import type { Issue, Proposal, Step } from "../proposal";
import { compositeSuffixes } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { AdjustmentChange } from "./adjustment-delta";
import { PROPOSED_CLIENT_TEXT, type ProposedClientResult } from "./proposed-client";
import { isDateToken, rowName, type AnswerSource, type DraftAnswer, type QuoteAnswer, type QuoteDraft } from "./quote-answers";

// The new business proposal. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "domain/quote". Plan Task 14.
// The proposal has one step that makes the quote. Each draft answer has before, the scheme default from :initialise,
// and after, the value of the draft. Neither comes from model text: the draft holds the values that code checked or
// that the person chose. The values stay in memory, never in browser storage or a log line.

// The fields of the request that NewQuoteRequestWithAnswers takes (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:8-21).
// The client's NewQuote has the same shape.
export type NewQuoteRequest = {
  schemeId: number;
  answers: readonly QuoteAnswer[];
  clientId?: number;
  agentId?: number;
  inceptionDate?: string;
  expiryDate?: string;
};

// Step 2: attach the submission to the new case record (plan Task 15). The name is the name that the upload sends, and
// bytes is the size of the content. visibleToAgentsAndClients is ticked by default (spec A9).
export type AttachChoice = { fileName: string; bytes: number; visibleToAgentsAndClients: boolean };

export type NewBusinessInput = {
  schemeId: number;
  // The :initialise defaults as Core sent them, before quoteAnswers. They give the before values.
  initialise: readonly QuoteAnswer[];
  // The body of the Valid check. The write sends the same body.
  body: readonly QuoteAnswer[];
  // The answers that Assist adds to the defaults: the mapped facts, and the answers of the person and Clef.
  draft: QuoteDraft;
  // A cover date that no question of the set asks, as yyyy-MM-dd (checkMapping, "cover").
  cover: Partial<Record<CoverField, string>>;
  clientId?: number;
  agentId?: number;
  // The client that Core creates from the answers when no client is picked (slice 5 Task 20, proposed-client.ts). It
  // never goes in the request. With no pick, its issue blocks Confirm.
  newClient?: ProposedClientResult;
  // The time of the Valid check.
  checkedAt: string;
  // The decisions of the review or the form that are still open.
  openDecisions: number;
  // The facts of the review that are still open (Task 9n): each fact with an issue, and each fact that no question
  // takes, that the person did not mark as not needed. Absent counts as 0.
  openFacts?: number;
  // The issues of a quote request that the person did not leave out (slice 5 Task 22). Absent counts as 0.
  openRequestIssues?: number;
  // The names of the answers that can hold a made-up value of a clean copy (slice 13 Task 44).
  madeUpAnswers?: readonly string[];
  // The attach step. Without it the proposal has step 1 only.
  attach?: AttachChoice;
  // True for a form with no submission (slice 13 Task 47). It changes the title only.
  noSubmission?: true;
};

// readOnly is true for the own login on live (session.ts, openSession). A proposal then has no step.
export type QuoteSession = Readonly<{ environment: EnvironmentName; accountId: number; readOnly: boolean }>;

// The kind of a before value. A token, such as "Today", and a placeholder, such as "- Select -", are marked so that
// they never show as a plain value (design/README.md, S06). none: the defaults have no value for the name.
export type BeforeKind = "value" | "token" | "placeholder" | "none";
export type BeforeAnswer = { value: string | null; kind: BeforeKind };
export type AfterAnswer = { value: string; source: AnswerSource };

export const QUOTE_PROPOSAL_TEXT = {
  title: "New business from a submission",
  titleNoSubmission: "New business from your answers",
  openTitle: "Close each open decision before Confirm",
  openReason: (count: number) =>
    `${count} ${count === 1 ? "decision is" : "decisions are"} open. The answers of an open decision are not in the body.`,
  liveTitle: "Live is read-only",
  liveReason: "Assist does not make a quote on live.",
  attachTarget: "the new case record",
  openFactsTitle: "Resolve each open fact before Confirm",
  openFactsReason: (count: number) =>
    `${count} ${count === 1 ? "fact is" : "facts are"} open. Each fact with an issue, and each fact that no question takes, needs your resolution.`,
  madeUpTitle: "Correct each made-up value before Confirm",
  madeUpReason: (names: readonly string[]) => `A made-up value of the clean copy can be in the answer to: ${names.join(", ")}.`,
  requestIssuesTitle: "Leave out each issue of the quote request before Confirm",
  requestIssuesReason: (count: number) => `${count} ${count === 1 ? "issue of the quote request is" : "issues of the quote request are"} open.`,
} as const;

// The blocking issue of the open facts of the review (Task 9n, Nic's rule of 2026-11-29: every fact is resolved before
// Confirm). None when no fact is open.
function openFactIssues(openFacts: number | undefined): Issue[] {
  if (openFacts === undefined || openFacts <= 0) return [];
  return [{ id: "quote:open-facts", title: QUOTE_PROPOSAL_TEXT.openFactsTitle, reason: QUOTE_PROPOSAL_TEXT.openFactsReason(openFacts), blocking: true }];
}

// The blocking issue of the open issues of a quote request (slice 5 Task 22). None when no issue is open.
function requestIssueIssues(open: number | undefined): Issue[] {
  if (open === undefined || open <= 0) return [];
  return [{ id: "quote:request-issues", title: QUOTE_PROPOSAL_TEXT.requestIssuesTitle, reason: QUOTE_PROPOSAL_TEXT.requestIssuesReason(open), blocking: true }];
}

// The blocking issue of each answer that can hold a made-up value of a clean copy (slice 13 Task 44).
function madeUpIssues(names: readonly string[] | undefined): Issue[] {
  if (names === undefined || names.length === 0) return [];
  return [{ id: "quote:made-up", title: QUOTE_PROPOSAL_TEXT.madeUpTitle, reason: QUOTE_PROPOSAL_TEXT.madeUpReason(names), blocking: true }];
}

// The blocking issue of the new client (slice 5 Task 20): Core would name it TEMP, or give it a name of spaces only. None
// after a pick, because Core then updates the picked client and creates none.
function newClientIssues(input: NewBusinessInput): Issue[] {
  if (input.clientId !== undefined || input.newClient === undefined) return [];
  switch (input.newClient.issue) {
    case "client-temp":
      return [{ id: "client-temp", title: PROPOSED_CLIENT_TEXT.tempTitle, reason: PROPOSED_CLIENT_TEXT.tempReason, blocking: true }];
    case "client-blank-name":
      return input.newClient.nameFrom === "company"
        ? [{ id: "client-blank-name", title: PROPOSED_CLIENT_TEXT.blankCompanyTitle, reason: PROPOSED_CLIENT_TEXT.blankCompanyReason, blocking: true }]
        : [{ id: "client-blank-name", title: PROPOSED_CLIENT_TEXT.blankTitle, reason: PROPOSED_CLIENT_TEXT.blankReason, blocking: true }];
    default:
      return [];
  }
}

function fold(name: string): string {
  return rowName(name).toLowerCase();
}

function beforeOf(value: string | undefined): BeforeAnswer {
  if (value === undefined || value === "") return { value: null, kind: "none" };
  if (isDateToken(value)) return { value, kind: "token" };
  if (isPlaceholder(value)) return { value, kind: "placeholder" };
  return { value, kind: "value" };
}

// A short hash of the text, so that the proposal id changes with its input. djb2.
function hash(text: string): string {
  let value = 5381;
  for (let index = 0; index < text.length; index += 1) value = ((value << 5) + value + text.charCodeAt(index)) | 0;
  return (value >>> 0).toString(36);
}

// The request of the write: the scheme id and the body, the picks only when made, and the cover dates only when given.
export function quoteRequestOf(input: NewBusinessInput): NewQuoteRequest {
  const request: NewQuoteRequest = { schemeId: input.schemeId, answers: input.body };
  if (input.clientId !== undefined) request.clientId = input.clientId;
  if (input.agentId !== undefined) request.agentId = input.agentId;
  if (input.cover.inceptionDate !== undefined) request.inceptionDate = input.cover.inceptionDate;
  if (input.cover.expiryDate !== undefined) request.expiryDate = input.cover.expiryDate;
  return request;
}

// The body answers that the draft gives. The read-back compares only these. A default that a rule writes, such as a
// broker address or a policy number, comes back changed on dev, so a default is never a difference (plan Task 14).
export function draftAnswersSent(body: readonly QuoteAnswer[], draft: QuoteDraft): QuoteAnswer[] {
  const names = new Set([...draft.keys()].map(fold));
  return body.filter((answer) => names.has(fold(answer.questionName)));
}

// Build the proposal. It sends nothing. In a read-only session it has no step.
export function buildQuoteProposal(input: NewBusinessInput, session: QuoteSession): Proposal {
  const { environment, readOnly } = session;
  const accountId = String(session.accountId);
  const issues: Issue[] = [];
  let steps: Step[] = [];
  if (input.openDecisions > 0) {
    issues.push({ id: "quote:open-decisions", title: QUOTE_PROPOSAL_TEXT.openTitle, reason: QUOTE_PROPOSAL_TEXT.openReason(input.openDecisions), blocking: true });
  }
  issues.push(...openFactIssues(input.openFacts));
  issues.push(...requestIssueIssues(input.openRequestIssues));
  issues.push(...madeUpIssues(input.madeUpAnswers));
  issues.push(...newClientIssues(input));
  if (readOnly) {
    issues.push({ id: "quote:live", title: QUOTE_PROPOSAL_TEXT.liveTitle, reason: QUOTE_PROPOSAL_TEXT.liveReason, blocking: false });
  } else {
    const defaults = new Map<string, string>();
    for (const answer of input.initialise) {
      const key = fold(answer.questionName);
      if (!defaults.has(key)) defaults.set(key, answer.value);
    }
    const before: Record<string, BeforeAnswer> = {};
    const after: Record<string, AfterAnswer> = {};
    for (const [name, answer] of input.draft) {
      before[name] = beforeOf(defaults.get(fold(name)));
      after[name] = { value: answer.value, source: answer.source };
    }
    // The request fields other than the scheme and the answers: the picks and the cover dates, when present.
    const request = quoteRequestOf(input);
    const fields = Object.fromEntries(Object.entries(request).filter(([field]) => field !== "schemeId" && field !== "answers"));
    steps = [
      {
        n: 1,
        operation: "quote.create",
        target: `scheme ${input.schemeId}`,
        destination: { environment, base: ENVIRONMENTS[environment].base, accountId },
        before: { answers: before },
        after: { answers: after, answerCount: input.body.length, ...fields },
        checks: [{ name: "Validation check", passed: true }],
        included: true,
      },
    ];
    // Step 2 depends on step 1 and takes the record id from its result. It does not change step 1.
    if (input.attach !== undefined) {
      const { fileName, bytes, visibleToAgentsAndClients } = input.attach;
      steps.push({
        n: 2,
        operation: "case.attach-file",
        target: QUOTE_PROPOSAL_TEXT.attachTarget,
        destination: { environment, base: ENVIRONMENTS[environment].base, accountId },
        before: null,
        after: { fileName, bytes, visibleToAgentsAndClients },
        checks: [],
        included: true,
        dependsOn: [1],
      });
    }
  }
  const key = JSON.stringify([input.body, input.cover, input.clientId ?? null, input.agentId ?? null, input.checkedAt, input.attach ?? null]);
  return {
    id: `quote-new:${input.schemeId}:${hash(key)}`,
    title: input.noSubmission ? QUOTE_PROPOSAL_TEXT.titleNoSubmission : QUOTE_PROPOSAL_TEXT.title,
    environment,
    accountId,
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues },
    change: { steps },
    result: null,
  };
}

// The adjustment proposal of slice 5 Task 16. Spec A13. Step 1 makes the adjustment on the open case with only the
// answers that change. Before comes from the latest record of the case, and after from the draft.

// The fields of AdjustmentRequestWithAnswers that Assist sends (QA/Models/CaseRecordCreation/AdjustmentRequest.cs:8-18).
// inceptionDate is the effective date of the adjustment (CaseRecordCreationService.cs:399-410). expiryDate goes in only
// from the readable ExpiryDate of a quote request (quote request plan Task 25). Core sets it on the new record
// (:422, :2301-2304). With none, Core keeps the expiry of the case.
export type AdjustmentRequest = { caseId: number; answers: readonly QuoteAnswer[]; inceptionDate?: string; expiryDate?: string };

export type AdjustmentInput = {
  caseId: number;
  // The latest record of the case. The adjustment clones it (CaseRecordCreationService.cs:2694-2700).
  caseRecordId: number;
  // The answers that change, from adjustmentDelta.
  changes: readonly AdjustmentChange[];
  // The effective date as yyyy-MM-dd, or "" for none. With none, Core uses today once the cover has started, else the
  // start of the cover (CaseRecordCreationService.cs:403-410).
  effectiveDate: string;
  // The expiry date as yyyy-MM-dd, from the readable ExpiryDate of a quote request. Absent for none.
  expiryDate?: string;
  // The InceptionDate and the ExpiryDate of the latest record, as the record gives them, or null. The step shows them as
  // before values.
  recordInception?: string | null;
  recordExpiry?: string | null;
  // The local today as yyyy-MM-dd. With no effective date, the expiry check compares with it. Absent: the day of checkedAt.
  today?: string;
  // True while the expiry-order issue of the quote request is open.
  expiryOrderOpen?: boolean;
  // The names of the questions of control type InceptionDate. Core refuses a request date that differs from such an
  // answer (CaseRecordCreationService.cs:512-519).
  inceptionQuestions?: readonly string[];
  checkedAt: string;
  openDecisions: number;
  // The facts of the review that are still open (Task 9n): each fact with an issue, and each fact that no question
  // takes, that the person did not mark as not needed. Absent counts as 0.
  openFacts?: number;
  // The issues of a quote request that the person did not leave out (quote request plan Task 25). Absent counts as 0.
  openRequestIssues?: number;
  // The names of the answers that can hold a made-up value of a clean copy (slice 13 Task 44).
  madeUpAnswers?: readonly string[];
  attach?: AttachChoice;
};

export const ADJUSTMENT_PROPOSAL_TEXT = {
  title: "Adjustment from a submission",
  noChangeTitle: "No answer changes",
  noChangeReason: "Every answer of the draft equals the answer of the case. An adjustment needs at least one change.",
  badDateTitle: "The effective date is not a date",
  badDateReason: "Set the effective date as a real date, or clear it.",
  inceptionTitle: "The inception date answer differs from the effective date",
  inceptionReason: (name: string) =>
    `The changes set ${name}, the inception date question. SchemeServe refuses an effective date that differs from it. Make the two dates the same.`,
  liveReason: "Assist does not make an adjustment on live.",
  // Quote request plan Task 25 review: Core writes the expiry with no check (CaseRecordCreationService.cs:2301-2304).
  expiryTitle: "The expiry date is not after the effective date",
  // byBody is true while the expiry-order issue of the quote request is open. That issue compares with the dates of the
  // body, so a change of the effective date does not close it, and the reason does not offer that change.
  expiryReason: (expiry: string, from: string, byBody: boolean) =>
    `The expiry date ${expiry} is on or before ${from}. SchemeServe writes the expiry date with no check. ${
      byBody ? "Leave out the ExpiryDate of the quote request." : "Leave out the ExpiryDate of the quote request, or change the effective date."
    }`,
  attachTarget: "the new case record of the adjustment",
} as const;

// A real calendar date as yyyy-MM-dd.
function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// A date with a midnight time, such as "2026-12-01T00:00:00", as its date part, as readCoverDate reads a cover date.
// Any other time keeps the full text, so "2026-12-01T10:00:00" differs from "2026-12-01". Core compares the full date
// and time (CaseRecordCreationService.cs:529-532).
function datePart(value: string): string {
  return /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.\d+)?Z?$/.exec(value)?.[1] ?? value;
}

// The day of a record date, such as "2027-09-30T23:59:59", for display and for a day compare. Other text stays as it is.
function dayOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? value.slice(0, 10) : value;
}

// The dates of the latest record that the step shows as before values: the inception, and the expiry when the request
// sends an expiry date.
function recordDates(input: AdjustmentInput): { inceptionDate?: string; expiryDate?: string } {
  const dates: { inceptionDate?: string; expiryDate?: string } = {};
  if (typeof input.recordInception === "string") dates.inceptionDate = dayOf(input.recordInception);
  if (input.expiryDate !== undefined && typeof input.recordExpiry === "string") dates.expiryDate = dayOf(input.recordExpiry);
  return dates;
}

// Why an effective date from the submission needs a note (Task 25 review): it is before today, or it is on or before
// the start of the latest record. Core may then back-date the adjustment. Null for no note. Dates are yyyy-MM-dd.
export type BackDate = "before-today" | "not-after-start";
export function backDate(effective: string, recordInception: string | null, today: string): BackDate | null {
  if (effective === "") return null;
  if (recordInception !== null && effective <= dayOf(recordInception)) return "not-after-start";
  if (effective < today) return "before-today";
  return null;
}

// The request of the write: the case id and only the changes, and the effective date only when set.
export function adjustmentRequestOf(input: AdjustmentInput): AdjustmentRequest {
  const request: AdjustmentRequest = {
    caseId: input.caseId,
    answers: input.changes.map((change) => ({ questionName: change.questionName, value: change.after })),
  };
  if (input.effectiveDate !== "") request.inceptionDate = input.effectiveDate;
  if (input.expiryDate !== undefined) request.expiryDate = input.expiryDate;
  return request;
}

// Build the adjustment proposal. It sends nothing. In a read-only session it has no step.
export function buildAdjustmentProposal(input: AdjustmentInput, session: QuoteSession): Proposal {
  const { environment, readOnly } = session;
  const accountId = String(session.accountId);
  const issues: Issue[] = [];
  let steps: Step[] = [];
  if (input.openDecisions > 0) {
    issues.push({ id: "quote:open-decisions", title: QUOTE_PROPOSAL_TEXT.openTitle, reason: QUOTE_PROPOSAL_TEXT.openReason(input.openDecisions), blocking: true });
  }
  issues.push(...openFactIssues(input.openFacts));
  issues.push(...requestIssueIssues(input.openRequestIssues));
  issues.push(...madeUpIssues(input.madeUpAnswers));
  if (input.changes.length === 0) {
    issues.push({ id: "adjust:no-change", title: ADJUSTMENT_PROPOSAL_TEXT.noChangeTitle, reason: ADJUSTMENT_PROPOSAL_TEXT.noChangeReason, blocking: true });
  }
  if (input.effectiveDate !== "" && !isRealDate(input.effectiveDate)) {
    issues.push({ id: "adjust:bad-date", title: ADJUSTMENT_PROPOSAL_TEXT.badDateTitle, reason: ADJUSTMENT_PROPOSAL_TEXT.badDateReason, blocking: true });
  }
  // With no effective date, the start of the adjustment is today or later (CaseRecordCreationService.cs:403-410).
  // The day is the local today of the browser, as for the expiry-order issue of the quote request.
  const from = input.effectiveDate !== "" ? input.effectiveDate : (input.today ?? input.checkedAt.slice(0, 10));
  if (input.expiryDate !== undefined && dayOf(input.expiryDate) <= dayOf(from)) {
    const reason = ADJUSTMENT_PROPOSAL_TEXT.expiryReason(input.expiryDate, from, input.expiryOrderOpen === true);
    issues.push({ id: "adjust:expiry-date", title: ADJUSTMENT_PROPOSAL_TEXT.expiryTitle, reason, blocking: true });
  }
  const inception = new Set((input.inceptionQuestions ?? []).map((name) => name.toLowerCase()));
  const clash = input.changes.find(
    (change) => inception.has(change.questionName.toLowerCase()) && input.effectiveDate !== "" && datePart(change.after) !== datePart(input.effectiveDate),
  );
  if (clash !== undefined) {
    issues.push({ id: "adjust:inception-date", title: ADJUSTMENT_PROPOSAL_TEXT.inceptionTitle, reason: ADJUSTMENT_PROPOSAL_TEXT.inceptionReason(clash.questionName), blocking: true });
  }
  if (readOnly) {
    issues.push({ id: "quote:live", title: QUOTE_PROPOSAL_TEXT.liveTitle, reason: ADJUSTMENT_PROPOSAL_TEXT.liveReason, blocking: false });
  } else {
    const destination = { environment, base: ENVIRONMENTS[environment].base, accountId };
    const before: Record<string, { value: string | null }> = {};
    const after: Record<string, AfterAnswer> = {};
    for (const change of input.changes) {
      before[change.questionName] = { value: change.before };
      after[change.questionName] = { value: change.after, source: change.source };
    }
    const request = adjustmentRequestOf(input);
    const dates = {
      ...(request.inceptionDate === undefined ? {} : { inceptionDate: request.inceptionDate }),
      ...(request.expiryDate === undefined ? {} : { expiryDate: request.expiryDate }),
    };
    steps = [
      {
        n: 1,
        operation: "quote.adjust",
        target: `case ${input.caseId}`,
        destination,
        before: { caseRecordId: input.caseRecordId, answers: before, ...recordDates(input) },
        after: { answers: after, changeCount: input.changes.length, ...dates },
        checks: [{ name: "Validation check", passed: true }],
        included: true,
      },
    ];
    if (input.attach !== undefined) {
      steps.push({
        n: 2,
        operation: "case.attach-file",
        target: ADJUSTMENT_PROPOSAL_TEXT.attachTarget,
        destination,
        before: null,
        after: { ...input.attach },
        checks: [],
        included: true,
        dependsOn: [1],
      });
    }
  }
  const key = JSON.stringify([input.caseRecordId, input.changes, input.effectiveDate, input.expiryDate ?? null, input.recordExpiry ?? null, input.checkedAt, input.attach ?? null]);
  return {
    id: `quote-adjust:${input.caseId}:${hash(key)}`,
    title: ADJUSTMENT_PROPOSAL_TEXT.title,
    environment,
    accountId,
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues },
    change: { steps },
    result: null,
  };
}

// The renewal proposal of slice 5 Task 17. Step 1 makes the renewal of the open case with only the answers that change.
// Before comes from the latest record of the case, and after from the draft. Core starts the renewal on the renewal
// date of the case (QA/BLL/CaseRecordCreationService.cs:421), so the step has no date.

// The fields of RenewalRequestWithAnswers that Assist sends (QA/Models/CaseRecordCreation/RenewalRequest.cs:6-14).
export type RenewalRequest = { caseId: number; answers: readonly QuoteAnswer[] };

export type RenewalInput = {
  caseId: number;
  // The latest record of the case. The renewal starts from it (CaseRecordCreationService.cs:2685-2691).
  caseRecordId: number;
  // The answers that change, from adjustmentDelta. A renewal with no change renews the case on its answers.
  changes: readonly AdjustmentChange[];
  // The names of the questions of control type InceptionDate. An answer sent for such a question sets the start of
  // the renewal in place of the renewal date (CaseRecordCreationService.cs:510-514).
  inceptionQuestions?: readonly string[];
  checkedAt: string;
  openDecisions: number;
  // The facts of the review that are still open (Task 9n): each fact with an issue, and each fact that no question
  // takes, that the person did not mark as not needed. Absent counts as 0.
  openFacts?: number;
  // The issues of a quote request that the person did not leave out (quote request plan Task 25). Absent counts as 0.
  openRequestIssues?: number;
  // The names of the answers that can hold a made-up value of a clean copy (slice 13 Task 44).
  madeUpAnswers?: readonly string[];
  attach?: AttachChoice;
};

export const RENEWAL_PROPOSAL_TEXT = {
  title: "Renewal from a submission",
  inceptionTitle: "The changes set the start of the renewal",
  inceptionReason: (name: string, value: string) =>
    `The changes set ${name}, the inception date question, to ${value}. The platform then starts the renewal on that date, not on the renewal date of the case.`,
  liveReason: "Assist does not make a renewal on live.",
  attachTarget: "the new case record of the renewal",
} as const;

// The request of the write: the case id and only the changes.
export function renewalRequestOf(input: RenewalInput): RenewalRequest {
  return { caseId: input.caseId, answers: input.changes.map((change) => ({ questionName: change.questionName, value: change.after })) };
}

// Build the renewal proposal. It sends nothing. In a read-only session it has no step.
export function buildRenewalProposal(input: RenewalInput, session: QuoteSession): Proposal {
  const { environment, readOnly } = session;
  const accountId = String(session.accountId);
  const issues: Issue[] = [];
  let steps: Step[] = [];
  if (input.openDecisions > 0) {
    issues.push({ id: "quote:open-decisions", title: QUOTE_PROPOSAL_TEXT.openTitle, reason: QUOTE_PROPOSAL_TEXT.openReason(input.openDecisions), blocking: true });
  }
  issues.push(...openFactIssues(input.openFacts));
  issues.push(...requestIssueIssues(input.openRequestIssues));
  issues.push(...madeUpIssues(input.madeUpAnswers));
  const inception = new Set((input.inceptionQuestions ?? []).map((name) => name.toLowerCase()));
  const start = input.changes.find((change) => inception.has(change.questionName.toLowerCase()));
  if (start !== undefined) {
    issues.push({ id: "renew:inception-date", title: RENEWAL_PROPOSAL_TEXT.inceptionTitle, reason: RENEWAL_PROPOSAL_TEXT.inceptionReason(start.questionName, start.after), blocking: false });
  }
  if (readOnly) {
    issues.push({ id: "quote:live", title: QUOTE_PROPOSAL_TEXT.liveTitle, reason: RENEWAL_PROPOSAL_TEXT.liveReason, blocking: false });
  } else {
    const destination = { environment, base: ENVIRONMENTS[environment].base, accountId };
    const before: Record<string, { value: string | null }> = {};
    const after: Record<string, AfterAnswer> = {};
    for (const change of input.changes) {
      before[change.questionName] = { value: change.before };
      after[change.questionName] = { value: change.after, source: change.source };
    }
    steps = [
      {
        n: 1,
        operation: "quote.renew",
        target: `case ${input.caseId}`,
        destination,
        before: { caseRecordId: input.caseRecordId, answers: before },
        after: { answers: after, changeCount: input.changes.length },
        checks: [{ name: "Validation check", passed: true }],
        included: true,
      },
    ];
    if (input.attach !== undefined) {
      steps.push({
        n: 2,
        operation: "case.attach-file",
        target: RENEWAL_PROPOSAL_TEXT.attachTarget,
        destination,
        before: null,
        after: { ...input.attach },
        checks: [],
        included: true,
        dependsOn: [1],
      });
    }
  }
  const key = JSON.stringify([input.caseRecordId, input.changes, input.checkedAt, input.attach ?? null]);
  return {
    id: `quote-renew:${input.caseId}:${hash(key)}`,
    title: RENEWAL_PROPOSAL_TEXT.title,
    environment,
    accountId,
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues },
    change: { steps },
    result: null,
  };
}

// The name of the question that owns an answer name, with its row suffix, or null when the name is not a question of
// the scope. A part of a composite question, such as "Contact_Surname", belongs to "Contact". A part of a cell goes
// before the row (CRCS:1403-1412). A column that the quote type does not show belongs to its table, because its answer
// adds a row to the table (CRCS:1257-1310).
function ownerOf(name: string, scope: ReturnType<typeof quoteScope>): string | null {
  const match = /^(.*?)(_Row#?\d+)$/i.exec(name);
  const base = (match === null ? name : match[1]).toLowerCase();
  const row = match === null ? "" : rowName(`x${match[2]}`).slice(1);
  for (const scoped of scope.questions) {
    if (scoped.name.toLowerCase() === base) return scoped.name + row;
  }
  for (const scoped of scope.questions) {
    for (const suffix of compositeSuffixes(scoped.controlType)) {
      if (`${scoped.name}_${suffix}`.toLowerCase() === base) return scoped.name + row;
    }
  }
  for (const scoped of scope.questions) {
    if (scoped.parent !== null || !scope.multiRow.has(scoped.name)) continue;
    for (const column of scoped.question.columns) {
      const name = `${scoped.name}_${column.formName ?? ""}`;
      if ([name, ...compositeSuffixes(column.controlType).map((suffix) => `${name}_${suffix}`)].some((item) => item.toLowerCase() === base)) return scoped.name;
    }
  }
  return null;
}

// The draft with each answer whose question is not in play removed, as Core's check would not ask it. A name that is
// not a question of the scope stays. An answer can read a trigger, so code works out the triggers again on the body
// without the removed answers, and an answer comes back when its question is in play again. The loop ends at a
// repeated set. checkMapping does the same for the mapped facts (check-mapping.ts, "In play").
export function inPlayDraft(set: QuestionSet, defaults: Readonly<Record<string, string>>, draft: QuoteDraft, quoteType: QuoteType): QuoteDraft {
  const scope = quoteScope(set, quoteType);
  const owners = new Map<string, string | null>([...draft.keys()].map((name) => [name, ownerOf(name, scope)]));
  const entries = [...draft];
  let kept: [string, DraftAnswer][] = entries;
  const seen = new Set<string>();
  for (;;) {
    const answers = foldedAnswers(
      defaults,
      kept.map(([name, answer]) => [rowName(name), answer.value] as const),
    );
    const result = questionsInPlay(set, answers, quoteType);
    const shown = new Set([...result.questions, ...result.unknown].map((question) => fold(question.name)));
    const next = entries.filter(([name]) => {
      const owner = owners.get(name) ?? null;
      return owner === null || shown.has(fold(owner));
    });
    const key = next.map(([name]) => name).join("\n");
    if (key === kept.map(([name]) => name).join("\n")) break;
    if (seen.has(key)) {
      // A repeated set: keep each answer that either set keeps, so that no answer is lost by a guess.
      const names = new Set([...kept, ...next].map(([name]) => name));
      kept = entries.filter(([name]) => names.has(name));
      break;
    }
    seen.add(key);
    kept = next;
  }
  return new Map(kept);
}
