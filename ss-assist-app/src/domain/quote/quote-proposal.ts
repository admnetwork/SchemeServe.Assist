import { ENVIRONMENTS, type EnvironmentName } from "../environments";
import type { CoverField } from "../ingest/facts";
import { foldedAnswers, questionsInPlay } from "../ingest/in-play";
import { isPlaceholder, quoteScope, type QuoteType } from "../ingest/set-behaviour";
import type { Issue, Proposal, Step } from "../proposal";
import { compositeSuffixes } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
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
  // The time of the Valid check.
  checkedAt: string;
  // The decisions of the review or the form that are still open.
  openDecisions: number;
  // The attach step. Without it the proposal has step 1 only.
  attach?: AttachChoice;
};

export type QuoteSession = Readonly<{ environment: EnvironmentName; accountId: number }>;

// The kind of a before value. A token, such as "Today", and a placeholder, such as "- Select -", are marked so that
// they never show as a plain value (design/README.md, S06). none: the defaults have no value for the name.
export type BeforeKind = "value" | "token" | "placeholder" | "none";
export type BeforeAnswer = { value: string | null; kind: BeforeKind };
export type AfterAnswer = { value: string; source: AnswerSource };

export const QUOTE_PROPOSAL_TEXT = {
  title: "New business from a submission",
  openTitle: "Close each open decision before Confirm",
  openReason: (count: number) =>
    `${count} ${count === 1 ? "decision is" : "decisions are"} open. The answers of an open decision are not in the body.`,
  liveTitle: "Live is read-only",
  liveReason: "Assist does not make a quote on live.",
  attachTarget: "the new case record",
} as const;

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

// Build the proposal. It sends nothing. On live it has no step.
export function buildQuoteProposal(input: NewBusinessInput, session: QuoteSession): Proposal {
  const { environment } = session;
  const accountId = String(session.accountId);
  const issues: Issue[] = [];
  let steps: Step[] = [];
  if (input.openDecisions > 0) {
    issues.push({ id: "quote:open-decisions", title: QUOTE_PROPOSAL_TEXT.openTitle, reason: QUOTE_PROPOSAL_TEXT.openReason(input.openDecisions), blocking: true });
  }
  if (environment === "live") {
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
    title: QUOTE_PROPOSAL_TEXT.title,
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
// before the row (CRCS:1403-1412).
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
