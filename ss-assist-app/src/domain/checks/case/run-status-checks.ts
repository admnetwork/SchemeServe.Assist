import { notEvaluated, type CheckOutcome } from "../types";
import { backToDraft } from "./back-to-draft";
import { emailsAreReal } from "./emails-are-real";
import { endsTheCase } from "./ends-the-case";
import { onCoverFromStatus } from "./on-cover-from-status";
import { referredToOnCover } from "./referred-to-on-cover";
import { ruleTestOpen } from "./rule-test-open";
import { sameStatus } from "./same-status";
import type { StatusCheck, StatusCheckInput, StatusCheckResult } from "./types";

// The seven status warnings, in the order of the spec.
export const STATUS_CHECKS: readonly StatusCheck[] = [
  referredToOnCover,
  onCoverFromStatus,
  endsTheCase,
  backToDraft,
  sameStatus,
  emailsAreReal,
  ruleTestOpen,
];

// Fixed text. The reason never holds the error message, because it can hold case values.
const THREW = "The check stopped with an error, so Assist shows no result for it.";

function outcome(check: StatusCheck, input: StatusCheckInput): CheckOutcome {
  try {
    return check.run(input);
  } catch {
    return notEvaluated(THREW);
  }
}

// Run each status warning on the input. It never throws. A warning that throws gives "not evaluated".
// Each result has level "warn", so validateProposal never blocks on it.
export function runStatusChecks(input: StatusCheckInput, checks: readonly StatusCheck[] = STATUS_CHECKS): StatusCheckResult[] {
  return checks.map((check) => ({ id: check.id, level: "warn", title: check.title, source: check.source, ...outcome(check, input) }));
}
