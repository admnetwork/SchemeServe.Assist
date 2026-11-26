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
import { plainMessage } from "./plain-words";
import { notEvaluated, type Check, type CheckInput, type CheckOutcome, type CheckResult, type CheckVersion, type Finding } from "./types";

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

// The finding with a message for the view with Debug off. The check gives the message of the slice 1 rule, with page
// ids. That message stays in debug when the two differ.
function plainFinding(finding: Finding, input: CheckInput): Finding {
  const message = plainMessage(finding.message, input.set.questionPages);
  return message === finding.message ? finding : { ...finding, message, debug: finding.message };
}

// Run each check on the input. It never throws. A check that throws gives "not evaluated".
export function runChecks(input: CheckInput, checks: readonly Check[]): CheckResult[] {
  return checks.map((check) => {
    const result = outcome(check, input);
    return {
      id: check.id,
      level: check.level,
      title: check.title,
      source: check.source,
      ...result,
      findings: result.findings.map((finding) => plainFinding(finding, input)),
    };
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const COUNT_WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

// The checks to run on a version, and a note for part 2 when some are left out.
// reserved-form-name and form-name-whitespace accept every name that the saved version has (QuestionSetsService.cs:352-368).
// The published version gives no saved names, so these checks cannot run on it. They are left out, not counted as not run.
export function checksForVersion(version: CheckVersion, checks: readonly Check[]): { checks: readonly Check[]; note: string | null } {
  if (version === "saved") return { checks, note: null };
  const kept = checks.filter((check) => check.savedOnly !== true);
  const count = checks.length - kept.length;
  if (count === 0) return { checks, note: null };
  const word = COUNT_WORDS[count - 1] ?? String(count);
  const note = count === 1 ? `${word} check applies to the saved version only.` : `${word} checks apply to the saved version only.`;
  return { checks: kept, note };
}

// The issue for one check result, or null when the result needs no issue.
// Part 2 shows the check row instead of this issue. The issue keeps the Confirm rule.
// A failed fail check blocks Confirm. A failed warn check does not.
// A fail check that was not evaluated gets an issue that does not block, so the person sees the gap.
// A warn check that was not evaluated gets no issue.
function issueFor(result: CheckResult): Issue | null {
  const id = `check:${result.id}`;
  if (result.state === "failed") {
    const count = result.findings.length;
    if (result.level === "fail") {
      const reason = `The check found ${plural(count, "problem")}. Each problem blocks sign-off.`;
      return { id, title: `A check found a problem: ${result.title}`, reason, blocking: true };
    }
    const reason = `The check found ${plural(count, "note")}. SchemeServe changes the scheme and shows no error.`;
    return { id, title: `A check found a note: ${result.title}`, reason, blocking: false };
  }
  if (result.state === "not evaluated" && result.level === "fail") {
    return { id, title: `A check did not run: ${result.title}`, reason: result.reason, blocking: false };
  }
  return null;
}

// The issues that part 2 shows for the check results. The issue id is "check:" and the check id,
// so it is unique when the check ids are unique. The issue holds no finding message.
// validateProposal also blocks a failed fail check, so a producer that skips this function still blocks Confirm.
export function checkIssues(results: readonly CheckResult[]): Issue[] {
  return results.map(issueFor).filter((issue): issue is Issue => issue !== null);
}
