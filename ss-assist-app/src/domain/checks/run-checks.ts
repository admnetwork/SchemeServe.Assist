import type { Issue } from "../proposal";
import { compositeSuffixConflict } from "./fail/composite-suffix-conflict";
import { controlTypeKnown } from "./fail/control-type-known";
import { formNameWhitespace } from "./fail/form-name-whitespace";
import { mainRiskGroup } from "./fail/main-risk-group";
import { modifierInsurerValues } from "./fail/modifier-insurer-values";
import { noLoadDiscountOnPage } from "./fail/no-load-discount-on-page";
import { requiredFields } from "./fail/required-fields";
import { reservedFormName } from "./fail/reserved-form-name";
import { ruleTestType } from "./fail/rule-test-type";
import { uniqueFormName } from "./fail/unique-form-name";
import { riskGroupExists } from "./warn/risk-group-exists";
import { testQuestionExists } from "./warn/test-question-exists";
import { triggerTargetExists } from "./warn/trigger-target-exists";
import { validatorTargetExists } from "./warn/validator-target-exists";
import { notEvaluated, type Check, type CheckInput, type CheckOutcome, type CheckResult } from "./types";

// Every check, in the order of the check list. Later tasks add their checks here.
export const ALL_CHECKS: readonly Check[] = [
  mainRiskGroup,
  uniqueFormName,
  compositeSuffixConflict,
  reservedFormName,
  formNameWhitespace,
  controlTypeKnown,
  requiredFields,
  noLoadDiscountOnPage,
  ruleTestType,
  modifierInsurerValues,
  riskGroupExists,
  triggerTargetExists,
  validatorTargetExists,
  testQuestionExists,
];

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

const FAIL_EFFECT = "Core refuses the next save of this set.";
const WARN_EFFECT = "Core changes this set at the next save and shows no error.";

// The issue for one check result, or null when the result needs no issue.
// A failed fail check blocks Confirm. A failed warn check does not.
// A fail check that was not evaluated gets an issue that does not block, so the person sees the gap.
// A warn check that was not evaluated gets no issue.
function issueFor(result: CheckResult): Issue | null {
  const id = `check:${result.id}`;
  if (result.state === "failed") {
    const blocking = result.level === "fail";
    const effect = blocking ? FAIL_EFFECT : WARN_EFFECT;
    const reason = `${effect} The check has ${plural(result.findings.length, "finding")}. See the check list above.`;
    return { id, title: `Check failed: ${result.title}`, reason, blocking };
  }
  if (result.state === "not evaluated" && result.level === "fail") {
    return { id, title: `Check not evaluated: ${result.title}`, reason: result.reason, blocking: false };
  }
  return null;
}

// The issues that part 2 shows for the check results. The issue id is "check:" and the check id,
// so it is unique when the check ids are unique. The issue holds no finding message.
// validateProposal also blocks a failed fail check, so a producer that skips this function still blocks Confirm.
export function checkIssues(results: readonly CheckResult[]): Issue[] {
  return results.map(issueFor).filter((issue): issue is Issue => issue !== null);
}
