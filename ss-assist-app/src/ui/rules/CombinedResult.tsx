import type { ActionKind, ResultLine } from "../../domain/rule-test/actions";
import type { RuleTestResult } from "../../domain/rule-test/run";
import type { RuleAction } from "../../domain/rules/types";
import { RAW_GAP, type QuestionTexts } from "../../domain/rules/words";
import { documentEmailLine, resultActions, resultWords, type DocumentEmailLine as EmailLine } from "../../jobs/rules/result-words";
import { useDebug } from "../debug";
import { ResultIcon, type ResultIconName } from "../icons";
import { useRuleMarks } from "./rule-marks";
import { ReadingLabel } from "./ReadingLabel";
import { WordsText } from "./WordsText";
import { ruleList } from "../../domain/rules/rule-list";

// The combined result of the rule test, artboard R06: what the rules that fired would do, by group.
// Each line names its rule. Each value comes from the rule record, never from model text.

type Group = { icon: ResultIconName; label: string; kinds: readonly ActionKind[]; always: boolean };

// The groups in the order of R06. A group with "always" shows "none" when it has no line.
const GROUPS: readonly Group[] = [
  { icon: "refer", label: "Referrals", kinds: ["refer"], always: true },
  { icon: "decline", label: "Declines", kinds: ["decline"], always: true },
  { icon: "add", label: "Endorsements added", kinds: ["endorsement-add"], always: true },
  { icon: "remove", label: "Endorsements removed", kinds: ["endorsement-remove"], always: true },
  { icon: "answer", label: "Answers set", kinds: ["answer"], always: true },
  { icon: "money", label: "Covers set", kinds: ["cover"], always: true },
  { icon: "money", label: "Rates set", kinds: ["rate"], always: true },
  { icon: "money", label: "Fees and excesses", kinds: ["fee", "excess"], always: true },
  { icon: "money", label: "Commission", kinds: ["commission"], always: false },
  { icon: "document", label: "Documents", kinds: ["document"], always: true },
  { icon: "email", label: "Emails", kinds: ["email"], always: true },
  { icon: "other", label: "Other actions", kinds: ["other"], always: false },
];

// The rule of a line, which opens the rule.
function FromRule({ ruleId }: { ruleId: number }) {
  const { openRule } = useRuleMarks();
  return (
    <span className="combined-line__from">
      <span className="rule-row__label">from rule</span>
      <button type="button" className="trace-row__rule" aria-label={`Open rule ${ruleId}`} onClick={() => openRule(ruleId)}>
        {ruleId}
      </button>
    </span>
  );
}

// The words of a line. Debug shows the names and the values as SchemeServe has them.
function Line({ line, action, names }: { line: ResultLine; action: RuleAction | undefined; names: QuestionTexts }) {
  const { debug } = useDebug();
  return (
    <li className="combined-line">
      <div className="combined-line__head">
        <span className="combined-line__words">
          <WordsText words={resultWords(line, action, names)} />
          {line.kind === "other" && " would run"}
        </span>
        <FromRule ruleId={line.ruleId} />
      </div>
      {debug && (
        <code className="combined-line__note mono">{[line.actionType, ...line.parameters.map(({ name, value }) => `${name}: ${value}`)].join(RAW_GAP)}</code>
      )}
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

// The email that a document sends, or why it sends none. The document itself is in its own group, with each of its values.
function DocumentEmailLine({ ruleId, email }: { ruleId: number; email: EmailLine }) {
  return (
    <li className="combined-line">
      <div className="combined-line__head">
        <span className="combined-line__words">
          <WordsText words={email.words} />
        </span>
        <FromRule ruleId={ruleId} />
      </div>
    </li>
  );
}

export function CombinedResult({ result, names }: { result: RuleTestResult; names: QuestionTexts }) {
  const { combined: lines, coverage } = result;
  const { fired } = coverage;
  const actions = resultActions(result);
  const documentEmails = lines.flatMap((line) => {
    const email = documentEmailLine(line);
    return email === null ? [] : [{ line, email }];
  });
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
          const emails = group.kinds.includes("email") ? documentEmails : [];
          // A document that sends no email is not in the count.
          const count = items.length + emails.filter(({ email }) => email.sends).length;
          const isEmpty = items.length + emails.length === 0;
          if (isEmpty && !group.always) return null;
          return (
            <section key={group.label} className="combined__group" aria-label={group.label}>
              <span className="combined__label">
                <ResultIcon name={group.icon} />
                {count === 0 ? group.label : `${group.label}, ${count}`}
              </span>
              {isEmpty ? (
                <span className="combined__none">none</span>
              ) : (
                <ul className="combined__lines">
                  {items.map((line) => (
                    <Line key={`${line.ruleId}-${line.actionId}`} line={line} action={actions.get(`${line.ruleId}-${line.actionId}`)} names={names} />
                  ))}
                  {emails.map(({ line, email }) => (
                    <DocumentEmailLine key={`document-${line.ruleId}-${line.actionId}`} ruleId={line.ruleId} email={email} />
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
