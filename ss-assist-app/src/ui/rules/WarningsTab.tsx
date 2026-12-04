import { useEffect, useRef } from "react";
import type { Finding } from "../../domain/checks/types";
import type { RuleCheckResult, RuleFinding } from "../../domain/checks/rules/types";
import { warningCount } from "../../domain/checks/rules/run-rule-checks";
import { CheckList, checkSummary } from "../CheckList";
import { plural } from "../text";
import { warningsLabel } from "./rule-marks";

// The Warnings tab of the rules view, artboard R03. It shows each rule check in the slice 1 check list,
// with its state, its source, and its findings. Each rule that a finding names has a control that opens the rule.
// A warning never blocks anything: every rule check is a warn check, and the view has no Confirm.

function isRuleFinding(finding: Finding): finding is RuleFinding {
  return Array.isArray((finding as Partial<RuleFinding>).ruleIds);
}

// The rules that the checks read: the switched-on rules. They do not read the switched-off rules or the rules that
// Assist did not read. Slice 2a Task 17: the tab says so, so its count agrees with the Rules tab or says why it differs.
export type RuleCounts = { on: number; off: number; notRead: number };

function checkedRulesText({ on, off, notRead }: RuleCounts): string {
  let text = `The checks read the ${plural(on, "switched-on rule", "switched-on rules")}`;
  if (on === 0 && off === 0) text = "No check read a rule, because no rule was read.";
  else text += off === 0 ? "." : `, not the ${plural(off, "switched-off rule", "switched-off rules")}, because a switched-off rule does not run.`;
  if (notRead > 0) text += ` Assist did not read ${plural(notRead, "rule", "rules")}, so no check reads ${notRead === 1 ? "it" : "them"}.`;
  return text;
}

// The line above the check list, for example "3 warnings. 2 checks: 1 passed, 1 note. The checks read the 9
// switched-on rules. A warning never blocks anything."
export function warningsLine(results: readonly RuleCheckResult[], rules?: RuleCounts): string {
  const read = rules ? ` ${checkedRulesText(rules)}` : "";
  return `${warningsLabel(warningCount(results))}. ${checkSummary(results)}${read} A warning never blocks anything.`;
}

// focusCheck names a check that a request in words asked about. The tab expands that check, scrolls to it, and moves
// the focus to it once for each seq.
export type FocusCheck = { id: string; seq: number };

export function WarningsTab({
  results,
  rules,
  onOpenRule,
  focusCheck,
}: {
  results: readonly RuleCheckResult[];
  rules?: RuleCounts;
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
      <p className="rules-tab__summary">{warningsLine(results, rules)}</p>
      <CheckList results={results} showSource findingExtra={ruleControls} openCheckId={checkId} openSeq={seq} />
    </div>
  );
}
