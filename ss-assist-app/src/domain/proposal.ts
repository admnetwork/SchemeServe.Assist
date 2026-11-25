import type { EnvironmentName } from "./environments";

// The proposal contract. It has the four parts of the loop: context, action, change, and result.

// A source that the Load stage read. It holds a summary only, never record values.
export type Source = {
  id: string;
  name: string;
  environment: EnvironmentName;
  path: string;
  readAt: string;
  size: Record<string, number>;
};

// The coverage of one unit of a sliced job.
export type Coverage = {
  unit: string;
  covered: boolean;
  reason?: string;
};

export type EvidenceState = "mapped" | "not mapped" | "needs clarification" | "not relevant" | "replaced";

export type Evidence = {
  state: EvidenceState;
  quote: string;
  locator?: string;
  target?: string;
  value?: string;
  conversion?: string;
  note?: string;
};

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
};

export type Method =
  | { kind: "code" }
  | { kind: "model"; model: string; task: string; durationMs: number };

export type Operation = "create" | "update" | "delete";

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

export type Step = {
  n: number;
  operation: Operation;
  target: string;
  destination: Destination;
  before: RecordValues | null;
  after: RecordValues | null;
  checks: StepCheck[];
};

export type StepState = "done" | "failed" | "held" | "not run" | "outcome unknown";

export type StepResult = {
  n: number;
  state: StepState;
  newId?: string;
  message?: string;
};

export type Proposal = {
  id: string;
  title: string;
  environment: EnvironmentName;
  context: { sources: Source[]; notRead: string[] };
  action: {
    method: Method;
    coverage: Coverage[];
    evidence: Evidence[];
    questions: Question[];
    issues: Issue[];
  };
  change: { steps: Step[] };
  result: { steps: StepResult[] } | null;
};
