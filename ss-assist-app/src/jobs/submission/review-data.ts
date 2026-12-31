import type { ClosedBy, DecisionKind } from "../../domain/ingest/resolve";
import type { ReviewCounts, UnusedFact } from "../../domain/ingest/review";
import type { AnswerSource } from "../../domain/quote/quote-answers";
import type { DecisionStatus } from "./decision-words";
import type { DropReason, UnitFailureKind } from "./mapping-run";

// The data block of the copy of the facts review (slice 5 Task 35, spec decision 10). After the text for people, the
// copy appends one JSON block with the same review data. Code builds it from the review in memory (reviewData in
// review-text.ts), never from the text. The e2e signature (e2e/helpers/signature.ts) reads it with JSON.parse.
// The block holds case data, so it goes only to the clipboard on the person's click, never to storage, a log line, or a
// Source. This file holds types and fixed text only, so that the e2e helper imports no React component.
// Model text sits in a "model" field of its item, so that a reader can leave it out. Each other field comes from code,
// the platform, the question set, or the submission.

// The line before the block. A reader takes the block after the last line that is equal to it.
export const REVIEW_DATA_MARKER = "----- Assist review data (JSON) -----";

// The version of the block. A change of the shape gives a new version. A new optional field keeps the version, because a
// reader of the earlier shape still reads the block (Task 9ai).
export const REVIEW_DATA_VERSION = 1;

// The source of the value of an open decision: code worked it out, Clef chose it, a convention gives it, or it is the
// model's value that code cannot prove.
export type ReviewDataValueSource = "code" | "clef" | "convention" | "model";

// The state of an answer of an "answers" decision.
export type ReviewDataPickState = "accepted" | "declined" | "not-in-play" | "open";

// One answer of an "answers" decision. value is the model's value. given is the person's value, else null.
export type ReviewDataPick = {
  name: string;
  questionText: string | null;
  formName: string | null;
  value: string;
  given: string | null;
  state: ReviewDataPickState;
  issue: string | null;
  model: { conversion: string | null };
};

// One decision. name is the question name, or null for an "answers" decision, whose name is the label of its fact.
// value is the value of an open decision, else null. closed holds the answers of a closed decision. facts holds the
// quotes of the decision as code found them. because is code text for people. The notes are in model, because a note
// can quote the model, such as the model's value or a note of a derived value.
export type ReviewDataDecision = {
  number: number;
  kind: DecisionKind;
  name: string | null;
  questionText: string | null;
  formName: string | null;
  open: boolean;
  state: DecisionStatus;
  stateText: string;
  value: { value: string; source: ReviewDataValueSource } | null;
  clefScore: number | null;
  closed: { source: ClosedBy; answers: { name: string; value: string }[] } | null;
  facts: string[];
  choices: string[] | null;
  message: string | null;
  answers: ReviewDataPick[];
  because: string[];
  // The quotes of the facts with an issue on the question of a Required or Invalid decision (Task 9ai).
  issueFacts?: string[];
  model: { label: string | null; notes: string[] };
};

// A fact whose value came from a closed decision: the number of that decision, and the value.
export type ReviewDataDecided = { decision: number; value: string; model: { label: string } };

// One answer of the quote body: the question name or cell, the value, and its source.
export type ReviewDataBodyAnswer = { name: string; value: string; source: AnswerSource };

// A mapped fact: the title of its page in the set, the quote as code found it, the question, and the value that goes to
// the question.
export type ReviewDataMapped = {
  page: string;
  quote: string;
  line: number | null;
  file: string | null;
  question: string | null;
  questionText: string | null;
  value: string;
  changedByYou: boolean;
  noAmountQuestion: boolean;
  model: { label: string; conversion: string | null; sameAnswer: string[] };
};

export type ReviewDataIssueSection = "issue" | "no question" | "failed unit";

// A fact with an issue. issue is the fixed text of check-mapping.ts. marked is true when the person marked the fact as
// not needed for this issue.
export type ReviewDataIssue = {
  section: ReviewDataIssueSection;
  quote: string;
  line: number | null;
  file: string | null;
  issue: string;
  issueKey: string;
  marked: boolean;
  value: string;
  // The model's value that failed a form check or the join check, else null (Task 9ai).
  failedValue?: string | null;
  model: { label: string; question: string | null; reason: string | null };
};

// A fact that is not relevant, replaced, or not in play.
export type ReviewDataUnused = { state: UnusedFact["state"]; quote: string; line: number | null; file: string | null; value: string | null; model: { label: string; reason: string } };

// A file of the submission. notRead is the code of the reason that Assist did not read it, else null.
export type ReviewDataFile = { name: string; number: number | null; parent: number | null; characters: number; notRead: string | null };

// The sources: the files, the pages not read, the pages that the vision model read, the counts of the extract call, the
// drop counts by reason, the failed units, and the count of the texts whose wrong characters code corrected.
export type ReviewDataSources = {
  files: ReviewDataFile[];
  notReadPages: { file: string; page: number; reason: string; detail: string }[];
  visionPages: { page: number; file: string | null; checked: boolean }[];
  extract: { given: number; kept: number; dropped: number; merged: number } | null;
  // The quotes that code dropped, by reason. A merged copy is no drop: extract gives its count.
  drops: { reason: DropReason; count: number }[];
  failedUnits: { number: number; pages: string[]; kind: UnitFailureKind }[];
  repairedTexts: number;
};

export type ReviewData = {
  version: typeof REVIEW_DATA_VERSION;
  counts: ReviewCounts;
  sources: ReviewDataSources;
  decisions: ReviewDataDecision[];
  decided: ReviewDataDecided[];
  // null when the copy does not know the body. changesOnly is true for an adjustment or a renewal, whose write sends
  // only the changes, not the body of the check.
  body: ReviewDataBodyAnswer[] | null;
  changesOnly: boolean;
  mapped: ReviewDataMapped[];
  issues: ReviewDataIssue[];
  unused: ReviewDataUnused[];
  // The facts that code dropped, and the facts whose wrong characters code corrected. Each text is the model's text.
  dropped: { model: { label: string | null; quote: string; value: string } }[];
  repaired: { model: { label: string | null; before: string; after: string } }[];
};
