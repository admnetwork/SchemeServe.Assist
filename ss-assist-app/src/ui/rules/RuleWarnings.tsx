import { useId } from "react";
import { useRuleMarks, warningsLabel } from "./rule-marks";

// "Warnings on this rule" in the open rule, artboard R02. It shows the findings about this rule from the same
// rule check results as the Warnings tab. Each warning is a note: a warning never blocks anything.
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
          <li key={`${warning.checkId}-${index}`} className="check-row check-row--note">
            <div className="check-row__head">
              <span className="check-row__state">Note</span>
              <span className="check-row__title">{warning.title}</span>
            </div>
            <p className="check-row__source">{warning.source}</p>
            <p className="check-row__reason">{warning.finding.message}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
