import type { ActionKind, ResultLine } from "../../domain/rule-test/actions";
import { useRuleMarks } from "./rule-marks";
import { ReadingLabel } from "./ReadingLabel";
import { ruleList } from "../../jobs/rules/test-text";

// The combined result of the rule test, artboard R06: what the rules that fired would do, by group.
// Each line names its rule. Each value comes from the rule record, never from model text.

type Group = { label: string; kinds: readonly ActionKind[]; always: boolean };

// The groups in the order of R06. A group with "always" shows "none" when it has no line.
const GROUPS: readonly Group[] = [
  { label: "Referrals", kinds: ["refer"], always: true },
  { label: "Declines", kinds: ["decline"], always: true },
  { label: "Endorsements added", kinds: ["endorsement-add"], always: true },
  { label: "Endorsements removed", kinds: ["endorsement-remove"], always: true },
  { label: "Answers set", kinds: ["answer"], always: true },
  { label: "Covers set", kinds: ["cover"], always: true },
  { label: "Rates set", kinds: ["rate"], always: true },
  { label: "Fees and excesses", kinds: ["fee", "excess"], always: true },
  { label: "Commission", kinds: ["commission"], always: false },
  { label: "Documents", kinds: ["document"], always: true },
  { label: "Emails", kinds: ["email"], always: true },
  { label: "Other actions", kinds: ["other"], always: false },
];

function Line({ line }: { line: ResultLine }) {
  const { openRule } = useRuleMarks();
  return (
    <li className="combined-line">
      <div className="combined-line__head">
        <code className="rule-type">{line.actionType}</code>
        {line.kind === "other" && <span>would run</span>}
        {line.parameters.map(({ name, value }, index) => (
          <span key={index} className="combined-line__parameter">
            <span className="rule-row__label">{name}</span> <code>{value}</code>
          </span>
        ))}
        <span className="combined-line__from">
          <span className="rule-row__label">from rule</span>
          <button type="button" className="trace-row__rule" aria-label={`Open rule ${line.ruleId}`} onClick={() => openRule(line.ruleId)}>
            {line.ruleId}
          </button>
        </span>
      </div>
      {line.send !== undefined && (
        <div className="combined-line__note">
          <strong className={line.send === "would send" ? "combined-line__send" : "combined-line__send combined-line__send--may-not"}>
            {line.send === "would send" ? "Would send" : "May not send"}
          </strong>
          {line.sendReason !== undefined && <span> {line.sendReason}</span>}
        </div>
      )}
      {line.note !== undefined && <p className="combined-line__note">{line.note}</p>}
      {line.replacedBy !== undefined && <p className="combined-line__note">Replaced by rule {line.replacedBy}.</p>}
      {line.mayBeReplacedBy !== undefined && (
        <p className="combined-line__note">{`May be replaced by ${ruleList(line.mayBeReplacedBy)} (not evaluated).`}</p>
      )}
    </li>
  );
}

export function CombinedResult({ lines, fired }: { lines: readonly ResultLine[]; fired: number }) {
  return (
    <section className="rule-test__section" aria-label="Combined result">
      <h3 className="rule-test__heading">
        Combined result{" "}
        <span className="rule-test__heading-note">
          what the {fired === 1 ? "1 rule" : `${fired} rules`} that fired would do. Each line names its rule.
        </span>
      </h3>
      <ReadingLabel />
      <div className="combined">
        {GROUPS.map((group) => {
          const items = lines.filter((line) => group.kinds.includes(line.kind));
          if (items.length === 0 && !group.always) return null;
          return (
            <section key={group.label} className="combined__group" aria-label={group.label}>
              <span className="combined__label">{items.length === 0 ? group.label : `${group.label}, ${items.length}`}</span>
              {items.length === 0 ? (
                <span className="combined__none">none</span>
              ) : (
                <ul className="combined__lines">
                  {items.map((line) => (
                    <Line key={`${line.ruleId}-${line.actionId}`} line={line} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
