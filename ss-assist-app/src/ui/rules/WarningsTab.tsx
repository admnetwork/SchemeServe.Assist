import type { Finding } from "../../domain/checks/types";
import type { RuleCheckResult, RuleFinding } from "../../domain/checks/rules/types";
import { warningCount } from "../../domain/checks/rules/run-rule-checks";
import { CheckList, checkSummary } from "../CheckList";
import { warningsLabel } from "./rule-marks";

// The Warnings tab of the rules view, artboard R03. It shows each rule check in the slice 1 check list,
// with its state, its source, and its findings. Each rule that a finding names has a control that opens the rule.
// A warning never blocks anything: every rule check is a warn check, and the view has no Confirm.

function isRuleFinding(finding: Finding): finding is RuleFinding {
  return Array.isArray((finding as Partial<RuleFinding>).ruleIds);
}

// The line above the check list, for example "3 warnings. 2 checks: 1 passed, 1 note. A warning never blocks anything."
export function warningsLine(results: readonly RuleCheckResult[]): string {
  return `${warningsLabel(warningCount(results))}. ${checkSummary(results)} A warning never blocks anything.`;
}

export function WarningsTab({ results, onOpenRule }: { results: readonly RuleCheckResult[]; onOpenRule: (ruleId: number) => void }) {
  const ruleControls = (finding: Finding) =>
    isRuleFinding(finding) && finding.ruleIds.length > 0 ? (
      <span className="warning-rules">
        <span className="rule-row__label">Rules named</span>
        {finding.ruleIds.map((ruleId) => (
          <button
            key={ruleId}
            type="button"
            className="warning-rules__rule"
            aria-label={`Open rule ${ruleId}`}
            onClick={() => onOpenRule(ruleId)}
          >
            {ruleId}
          </button>
        ))}
      </span>
    ) : null;

  return (
    <div className="warnings-tab">
      <p className="rules-tab__summary">{warningsLine(results)}</p>
      <CheckList results={results} showSource findingExtra={ruleControls} />
    </div>
  );
}
