import type { Issue } from "../proposal";
import { mainRiskGroup } from "./fail/main-risk-group";
import { notEvaluated, type Check, type CheckInput, type CheckOutcome, type CheckResult } from "./types";

// Every check, in the order of the check list. Later tasks add their checks here.
export const ALL_CHECKS: readonly Check[] = [mainRiskGroup];

// Fixed text. The reason never holds the error message, because it can hold values from the set.
const THREW = "The check stopped with an error, so Assist shows no result for it.";

function outcome(check: Check, input: CheckInput): CheckOutcome {
  try {
    return check.run(input);
  } catch {
    return notEvaluated(THREW);
  }
}

// Run each check on the input. It never throws. A check that throws gives "not evaluated".
export function runChecks(input: CheckInput, checks: readonly Check[]): CheckResult[] {
  return checks.map((check) => ({
    id: check.id,
    level: check.level,
    title: check.title,
    source: check.source,
    ...outcome(check, input),
  }));
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// One issue for each failed check. A failed fail check blocks Confirm. A failed warn check does not.
// The issue id is "check:" and the check id, so it is unique when the check ids are unique.
// The issue holds no finding message. Part 2 shows the findings in the check list.
export function checkIssues(results: readonly CheckResult[]): Issue[] {
  return results
    .filter((result) => result.state === "failed")
    .map((result) => {
      const blocking = result.level === "fail";
      const effect = blocking ? "Core refuses the next save of this set." : "Core changes this set without an error.";
      return {
        id: `check:${result.id}`,
        title: `Check failed: ${result.title}`,
        reason: `${effect} The check has ${plural(result.findings.length, "finding")}. See the check list above.`,
        blocking,
      };
    });
}
