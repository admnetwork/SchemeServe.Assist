import type { CheckResult } from "./checks/types";
import type { EnvironmentName } from "./environments";
import type { Destination as MappingDestination } from "./ingest/facts";

// The proposal contract. It has the four parts of the loop: context, action, change, and result.

// A source that the Load stage read. It holds a summary only, never record values.
export type Source = {
  id: string;
  name: string;
  environment: EnvironmentName;
  path: string;
  readAt: string;
  size: Record<string, number>;
  // The field names that the read returned. Names only, never values.
  fields?: string[];
  // A fixed note for the source row, such as "Converted from PDF". Never data from the source.
  note?: string;
  // The records that a source of many reads by id holds, such as each lookup that an export read. Each has its id and
  // its name, or "" when it has no name. Ids and names of scheme configuration only, never row values or case data.
  // The card of the source lists them (slice 7 Task 19).
  records?: SourceRecord[];
};

export type SourceRecord = { id: number; name: string };

// The coverage of one unit of a sliced job.
export type Coverage = {
  unit: string;
  covered: boolean;
  reason?: string;
};

export type EvidenceState = "mapped" | "not mapped" | "needs clarification" | "not relevant" | "replaced";

// A mapping item links a quote from a source to a target. It has a mapping state.
export type MappingEvidence = {
  kind?: "mapping";
  state: EvidenceState;
  quote: string;
  locator?: string;
  target?: string;
  value?: string;
  conversion?: string;
  note?: string;
  // The fact of a submission mapping, and where its value goes. Spec: slice-5-ingestion-and-quotes.md,
  // "The evidence contract".
  factId?: string;
  destination?: MappingDestination;
};

// The text of a model reply. It maps nothing, so it has no mapping state.
export type ModelReplyEvidence = {
  kind: "model-reply";
  quote: string;
};

export type Evidence = MappingEvidence | ModelReplyEvidence;

// An open question has no answer.
export type Question = {
  id: string;
  question: string;
  answers: string[];
  answer: string | null;
};

// A blocking issue blocks Confirm.
export type Issue = {
  id: string;
  title: string;
  reason: string;
  blocking: boolean;
  // A detail for a developer, such as a place in the JSON. The UI shows it only in Debug.
  debug?: string;
};

export type Method =
  | { kind: "code" }
  | { kind: "model"; model: string; task: string; durationMs: number };

// question-set.save and question-set.publish are the two steps of a scheme edit.
// Spec: docs/specs/done/slice-2-scheme-edit.md, "Contracts". scheme.add-insurer adds an account insurer to the scheme
// (plan Task 25). case.set-status sets the status of one case record. Spec: docs/specs/done/slice-4-case-status.md.
// quote.create makes a new business quote, so a new case. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md.
// case.attach-file puts a file on the case record that a quote step makes (slice 5 Task 15).
// quote.adjust makes an adjustment of an open case, so a new case record (slice 5 Task 16).
// quote.renew makes a renewal of an open case, so a new case record (slice 5 Task 17).
// rules.update changes the test values of existing rules for a system id change (slice 15 Task 6).
// ratings.replace posts each rating that names an old system id again, with the new system ids (slice 15 Task 8).
// endorsements.update and email-templates.update change the tokens of existing records for a system id change (slice 15
// Task 9).
// notes.move gives the notes of the scheme the new system ids (slice 13 Task 29).
export type Operation =
  | "create"
  | "update"
  | "delete"
  | "question-set.save"
  | "question-set.publish"
  | "scheme.add-insurer"
  | "case.set-status"
  | "quote.create"
  | "quote.adjust"
  | "quote.renew"
  | "case.attach-file"
  | "rules.update"
  | "ratings.replace"
  | "endorsements.update"
  | "email-templates.update"
  | "notes.move";

export type Destination = {
  environment: EnvironmentName;
  base: string;
  accountId: string;
};

// Values from the record. They never come from model text.
export type RecordValues = Record<string, unknown>;

export type StepCheck = {
  name: string;
  passed: boolean;
};

// One change row. A row that is left out has included false and does not run.
export type Step = {
  n: number;
  operation: Operation;
  target: string;
  destination: Destination;
  before: RecordValues | null;
  after: RecordValues | null;
  checks: StepCheck[];
  included: boolean;
  dependsOn?: number[];
  comment?: string;
};

export type StepState = "done" | "failed" | "held" | "not run" | "outcome unknown";

export type StepResult = {
  n: number;
  state: StepState;
  newId?: string;
  message?: string;
  // The result of the read-back for this step.
  check?: "matches" | "differs";
};

// One row of the read-back table. It compares the intended value with the value read back from the record.
export type ReadBackRow = {
  field: string;
  intended: unknown;
  readBack: unknown;
  matches: boolean;
};

export type Proposal = {
  id: string;
  title: string;
  environment: EnvironmentName;
  accountId: string;
  context: { sources: Source[]; notRead: string[] };
  action: {
    method: Method;
    coverage: Coverage[];
    evidence: Evidence[];
    questions: Question[];
    issues: Issue[];
    // The results of the checks that ran in Act. Absent when no check ran.
    checks?: CheckResult[];
    // Plain notes about the check list, such as the checks that the version leaves out. Absent when there are none.
    checkNotes?: string[];
  };
  change: { steps: Step[] };
  result: { steps: StepResult[]; readBack: ReadBackRow[]; sideEffects: string[] } | null;
};
