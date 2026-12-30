import type { NameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";

// The check contract. A fail check finds a condition that makes Core refuse the next save of the set.
// A warn check finds a condition where Core changes the set without an error.

export type CheckLevel = "fail" | "warn";

export type CheckState = "passed" | "failed" | "not evaluated";

// The question-set versions that the open step reads.
export type CheckVersion = "saved" | "published";

// One finding of a failed check. The target is a name that Core uses as an identifier, such as a form name.
// The message is plain words for an underwriter. It holds fixed text, identifiers, and page titles only,
// never question text or answer values.
// runChecks gives the message a page by its title alone, and keeps the message with page ids in debug.
// debug is absent when the two are the same.
export type Finding = {
  target: string;
  message: string;
  debug?: string;
};

// The input of every check.
export type CheckInput = {
  set: QuestionSet;
  // The name index of the set. The caller builds it once with buildNameIndex(set).
  nameIndex: NameIndex;
  version: CheckVersion;
  // The form names of the last saved set, or null when Assist did not read it.
  savedNames: ReadonlySet<string> | null;
  // False when Core did not give the risk groups. A risk-group check is then not evaluated.
  riskGroupsRead: boolean;
};

// What one check returns. The runner adds the check's id, level, title, and source.
// A "not evaluated" outcome must give the reason.
export type CheckOutcome =
  | { state: "passed"; findings: Finding[] }
  // note says what the check could not decide beside its findings.
  | { state: "failed"; findings: Finding[]; note?: string }
  | { state: "not evaluated"; findings: Finding[]; reason: string };

export type Check = {
  id: string;
  level: CheckLevel;
  // The Core file and line, or the named convention, that the check comes from.
  source: string;
  // Plain words for an underwriter.
  title: string;
  // True when the check applies to the saved version only. checksForVersion leaves it out on the published version.
  savedOnly?: boolean;
  run: (input: CheckInput) => CheckOutcome;
};

// One row of the check list in part 2.
export type CheckResult = CheckOutcome & {
  id: string;
  level: CheckLevel;
  title: string;
  source: string;
};

export function passed(): CheckOutcome {
  return { state: "passed", findings: [] };
}

export function failed(findings: Finding[]): CheckOutcome {
  return { state: "failed", findings };
}

export function notEvaluated(reason: string): CheckOutcome {
  return { state: "not evaluated", findings: [], reason };
}
