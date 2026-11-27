import type { TargetStatus } from "../../case/statuses";
import type { EnvironmentName } from "../../environments";
import { failed, type CheckOutcome, type CheckResult } from "../types";

// The status warning contract. A status warning tells the person about a status change before Confirm.
// Each status warning is a warn check. A warning never blocks Confirm.
// Spec: docs/specs/doing/slice-4-case-status.md, "The status warnings".
// Each status warning returns the slice 1 CheckOutcome, so CheckList shows the results.

// The counts of the consequences block: the rule test of the case at the target status. Plan Task 11 supplies them.
// mayRun counts the lines that the test cannot evaluate. unanswered counts the questions that have no answer.
export type ConsequencesCount = { mayRun: number; unanswered: number };

// The input of every status warning. Each value comes from the record, the picker, or the session. None comes
// from model text.
export type StatusCheckInput = {
  caseRecordId: number;
  // The record's status text, as Core wrote it.
  status: string;
  referred: boolean;
  target: TargetStatus;
  environment: EnvironmentName;
  // Null or absent when Assist did not run the rule test for the status change.
  consequences?: ConsequencesCount | null;
};

export type StatusCheck = {
  id: string;
  // The Core file and line, or "Assumption." with the decision, that the warning comes from.
  source: string;
  // Plain words for an underwriter.
  title: string;
  run: (input: StatusCheckInput) => CheckOutcome;
};

// One row of the check list. Its level is always "warn".
export type StatusCheckResult = CheckResult & { level: "warn" };

// The outcome of a warning that shows: one finding on the case record with the words of the spec.
export function shows(input: StatusCheckInput, message: string): CheckOutcome {
  return failed([{ target: `case record ${input.caseRecordId}`, message }]);
}
