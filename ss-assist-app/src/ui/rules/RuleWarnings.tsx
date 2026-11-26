import { useId } from "react";
import { CheckRow } from "../CheckList";
import { useRuleMarks, warningsLabel } from "./rule-marks";

// "Warnings on this rule" in the open rule, artboard R02. It shows the findings about this rule from the same
// rule check results as the Warnings tab, in the same check row. Each warning is a note: a warning never blocks anything.
// A rule with no warning shows no part.
export function RuleWarnings({ ruleId }: { ruleId: number }) {
  const warnings = useRuleMarks().findings.get(ruleId) ?? [];
  const headingId = useId();
  if (warnings.length === 0) return null;
  return (
    <section className="rule-detail__warnings" aria-labelledby={headingId}>
      <h3 className="rule-detail__heading">
        <span id={headingId}>Warnings on this rule</span> <span className="rule-detail__count">{warningsLabel(warnings.length)}</span>
      </h3>
      <ul className="check-list">
        {warnings.map((warning, index) => (
          <CheckRow
            key={`${warning.checkId}-${index}`}
            result={{ id: warning.checkId, level: "warn", title: warning.title, source: warning.source, state: "failed", findings: [warning.finding] }}
            showSource
          />
        ))}
      </ul>
    </section>
  );
}
