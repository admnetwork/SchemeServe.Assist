import { useId } from "react";
import type { RulesComparison } from "./request-text";

// The group of a comparison or an insurer change on the Rules tab, above the rule list. Code makes each line and its
// reason (request-text.ts). The group only reads. Close removes it. The view controls stay editable while it shows.
export function ComparisonGroup({
  comparison,
  onOpenRule,
  onClose,
}: {
  comparison: RulesComparison;
  onOpenRule: (ruleId: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  return (
    <section className="comparison-group" aria-labelledby={titleId}>
      <header className="comparison-group__head">
        <h2 id={titleId} className="comparison-group__title">
          {comparison.title}
        </h2>
        <button type="button" className="small-button" onClick={onClose}>
          Close
        </button>
      </header>
      {comparison.notes.map((note, index) => (
        <p key={index} className="rules-tab__note">
          {note}
        </p>
      ))}
      {comparison.sides.map((side) => {
        const label = `${side.heading}, ${side.lines.length}`;
        return (
          <div key={side.heading} role="group" aria-label={label} className="comparison-group__side">
            <h3 className="comparison-group__heading">{label}</h3>
            {side.lines.length === 0 ? (
              <p className="rules-tab__note">No rule.</p>
            ) : (
              <ul className="comparison-group__lines">
                {side.lines.map((line) => (
                  <li key={line.ruleId} className="comparison-group__line">
                    {line.canOpen ? (
                      <button type="button" className="warning-rules__rule" aria-label={`Open rule ${line.ruleId}`} onClick={() => onOpenRule(line.ruleId)}>
                        {line.ruleId}
                      </button>
                    ) : (
                      <code>{line.ruleId}</code>
                    )}
                    <span>{line.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
