import { useEffect, useRef } from "react";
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

// focusCheck names a check that a request in words asked about. The tab expands that check, scrolls to it, and moves
// the focus to it once for each seq.
export type FocusCheck = { id: string; seq: number };

export function WarningsTab({
  results,
  onOpenRule,
  focusCheck,
}: {
  results: readonly RuleCheckResult[];
  onOpenRule: (ruleId: number) => void;
  focusCheck?: FocusCheck;
}) {
  const container = useRef<HTMLDivElement>(null);
  const seq = focusCheck?.seq;
  const checkId = focusCheck?.id;
  useEffect(() => {
    if (checkId === undefined) return;
    const row = Array.from(container.current?.querySelectorAll<HTMLElement>("[data-check-id]") ?? []).find((item) => item.dataset.checkId === checkId);
    if (!row) return;
    // jsdom has no scrollIntoView.
    row.scrollIntoView?.({ block: "start" });
    row.focus();
  }, [checkId, seq]);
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
    <div ref={container} className="warnings-tab">
      <p className="rules-tab__summary">{warningsLine(results)}</p>
      <CheckList results={results} showSource findingExtra={ruleControls} openCheckId={checkId} openSeq={seq} />
    </div>
  );
}
