import { ALL_CONDITIONS } from "../../domain/rules/readings";
import type { RuleInRunOrder } from "../../domain/rules/run-order";
import { actionValues, actionWords, conditionRaw, conditionWords, ruleSummary, wordsText, type QuestionTexts, type Words } from "../../domain/rules/words";
import type { Rule } from "../../domain/rules/types";
import { NoteText } from "../notes/NoteMarks";
import { plural } from "../text";
import { scopeGroupText } from "../../domain/rules/insurer-label";
import type { InsurerNames } from "./insurer-label";
import { RuleWarnings } from "./RuleWarnings";
import { WordsText } from "./WordsText";

// The rule open in place, artboards R02 and R04: each condition and action in words with the raw form under it,
// the reading that combines the conditions, the run position, and the rules just before and after it at the status.

// The name of a rule in its note. A rule has no name in SchemeServe, so its words are the name.
export function ruleName(rule: Rule, questionTexts: QuestionTexts): string {
  const summary = ruleSummary(rule, questionTexts);
  return summary === null ? `Rule ${rule.ruleId}` : wordsText(summary);
}

const NO_WORDS = {
  condition: "Code has no wording for this condition. Raw form only. Assist does not guess.",
  action: "Code has no wording for this action. Raw form only. Assist does not guess.",
} as const;

function Part({
  label,
  type,
  words,
  raw,
  kind,
}: {
  label: string;
  type: string;
  words: Words | null;
  // The stored values, one line for each. A line of an action has the name of its parameter.
  raw: string;
  kind: keyof typeof NO_WORDS;
}) {
  return (
    <li className="rule-detail__part" aria-label={`${kind === "condition" ? "Condition" : "Action"} ${label}`}>
      <span className="rule-detail__label">{label}</span>
      <div className="rule-detail__body">
        <div className="rule-detail__words">
          <code className="rule-type">{type}</code>
          {words === null ? <span className="rule-detail__none">{NO_WORDS[kind]}</span> : <span><WordsText words={words} /></span>}
        </div>
        <code className="rule-raw" aria-label="Raw form">
          {raw}
        </code>
      </div>
    </li>
  );
}

function conditionsHeading(count: number): string {
  if (count === 0) return "The rule has no condition";
  return count === 1 ? "Fires when the condition is true" : "Fires when all conditions are true";
}

function Neighbours({ item, statusOrder, questionTexts }: { item: RuleInRunOrder; statusOrder: readonly RuleInRunOrder[]; questionTexts: QuestionTexts }) {
  const running = statusOrder.filter((other) => other.position !== null);
  const index = running.findIndex((other) => other.rule.ruleId === item.rule.ruleId);
  const near = running.slice(Math.max(0, index - 1), index + 2);
  return (
    <div>
      <p className="rule-detail__note">The rules just before and after it at this status</p>
      <ul className="rule-near" aria-label="The rules just before and after it at this status">
        {near.map((other) => {
          const self = other.rule.ruleId === item.rule.ruleId;
          const summary = ruleSummary(other.rule, questionTexts);
          return (
            <li
              key={other.rule.ruleId}
              className={self ? "rule-near__row rule-near__row--self" : "rule-near__row"}
              aria-label={`Rule ${other.rule.ruleId}, position ${other.position}`}
            >
              <code>{other.position}</code>
              <code className="rule-near__id">{other.rule.ruleId}</code>
              <span className="rule-near__words">{summary === null ? "No wording from code" : <WordsText words={summary} />}</span>
              {self && <span className="rule-near__self">this rule</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function RuleDetail({
  item,
  statusOrder,
  insurerNames,
  questionTexts,
}: {
  item: RuleInRunOrder;
  // Every rule at the status of this rule, in run order.
  statusOrder: readonly RuleInRunOrder[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
}) {
  const { rule, position } = item;
  const running = statusOrder.filter((other) => other.position !== null).length;
  return (
    <section className="rule-detail" aria-label={`Rule ${rule.ruleId} in words`}>
      <h3 className="rule-detail__heading">
        {conditionsHeading(rule.conditions.length)}{" "}
        {rule.conditions.length > 0 && (
          <span className="rule-assumption" title={`${ALL_CONDITIONS.reading} ${ALL_CONDITIONS.source}`}>
            Assumption
          </span>
        )}{" "}
        <span className="rule-detail__count">{plural(rule.conditions.length, "condition", "conditions")}</span>
      </h3>
      {rule.conditions.length > 0 && (
        <ul className="rule-detail__list">
          {rule.conditions.map((condition, index) => (
            <Part
              key={condition.conditionId}
              kind="condition"
              label={`C${index + 1}`}
              type={condition.conditionTypeName ?? `Type ${condition.conditionTypeId}`}
              words={conditionWords(condition, questionTexts)}
              raw={conditionRaw(condition)}
            />
          ))}
        </ul>
      )}
      <h3 className="rule-detail__heading">
        {rule.actions.length === 0 ? "Does nothing" : "Then does this"}{" "}
        <span className="rule-detail__count">{plural(rule.actions.length, "action", "actions")}</span>
      </h3>
      {rule.actions.length > 0 && (
        <ul className="rule-detail__list">
          {rule.actions.map((action, index) => (
            <Part
              key={action.actionId}
              kind="action"
              label={`A${index + 1}`}
              type={action.actionTypeName ?? `Type ${action.actionTypeId}`}
              words={actionWords(action, questionTexts)}
              raw={actionValues(action)}
            />
          ))}
        </ul>
      )}
      <RuleWarnings ruleId={rule.ruleId} />
      <NoteText item={{ kind: "rule", id: String(rule.ruleId) }} name={() => ruleName(rule, questionTexts)} />
      <h3 className="rule-detail__heading">Where it runs</h3>
      {position === null ? (
        <p className="rule-detail__note">Switched off: does not run, so it has no run position.</p>
      ) : (
        <>
          <p className="rule-detail__note">
            {`position ${position} of ${running} at ${rule.caseRecordStatus ?? "no status"}, in the group ${scopeGroupText(item, insurerNames)}`}
          </p>
          <Neighbours item={item} statusOrder={statusOrder} questionTexts={questionTexts} />
        </>
      )}
    </section>
  );
}
