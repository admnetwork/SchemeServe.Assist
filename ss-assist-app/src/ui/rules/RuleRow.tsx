import { useId, useState } from "react";
import type { RuleInRunOrder } from "../../domain/rules/run-order";
import type { Rule } from "../../domain/rules/types";
import { actionRaw, actionWords, conditionRaw, conditionWords, ruleSummary, type QuestionTexts } from "../../domain/rules/words";
import { Chevron } from "../icons";
import { RuleDetail } from "./RuleDetail";
import { WordsText } from "./WordsText";

// One rule in the rules view, as artboards R01, R02, and R04 show it: the selectors, the summary in words,
// and the action kinds. A press on the toggle opens the rule in place.

export type InsurerNames = ReadonlyMap<number, string>;

// The insurer selector of a rule. Insurer 0 is any insurer (reading ANY_INSURER).
// A named insurer whose name Assist did not read shows its id.
export function insurerLabel(insurerId: number, names: InsurerNames): string {
  if (insurerId === 0) return "Any insurer";
  return names.get(insurerId) ?? `Insurer ${insurerId}`;
}

// The action type names, once each, in the order of the rule.
function actionTypes(rule: Rule): string[] {
  return [...new Set(rule.actions.map((a) => a.actionTypeName ?? `Type ${a.actionTypeId}`))];
}

// The raw form of each condition and action. With onlyWithoutWords, only the parts that have no words.
function rawForms(rule: Rule, names: QuestionTexts, onlyWithoutWords: boolean): string[] {
  return [
    ...rule.conditions.filter((c) => !onlyWithoutWords || conditionWords(c, names) === null).map(conditionRaw),
    ...rule.actions.filter((a) => !onlyWithoutWords || actionWords(a, names) === null).map(actionRaw),
  ];
}

function RawForms({ forms }: { forms: readonly string[] }) {
  return (
    <>
      {forms.map((raw, index) => (
        <code key={index} className="rule-raw" aria-label="Raw form">
          {raw}
        </code>
      ))}
    </>
  );
}

// "rule 104", "rules 102 and 104", "rules 101, 102 and 104".
function ruleList(ids: readonly number[]): string {
  if (ids.length === 1) return `rule ${ids[0]}`;
  return `rules ${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}`;
}

// Reading TIES: the order between two rules with the same priority in one scope group is not confirmed.
export function tieNote(tieWith: readonly number[]): string {
  return `Same priority as ${ruleList(tieWith)}. The order between them is not confirmed.`;
}

function Selector({ value, empty }: { value: string | null; empty: string }) {
  return <span className="rule-chip">{value === null ? empty : <code>{value}</code>}</span>;
}

// The summary in words. With showRaw, the raw form of each condition and action follows it.
// A rule with no summary always shows the raw form of the parts that have no words.
function Summary({ rule, names, showRaw }: { rule: Rule; names: QuestionTexts; showRaw: boolean }) {
  const summary = ruleSummary(rule, names);
  if (summary !== null) {
    return (
      <div className="rule-row__summary">
        <p>
          <WordsText words={summary} />
        </p>
        {showRaw && <RawForms forms={rawForms(rule, names, false)} />}
      </div>
    );
  }
  return (
    <div className="rule-row__summary">
      <p className="rule-row__none">No wording from code. Raw form:</p>
      <RawForms forms={rawForms(rule, names, !showRaw)} />
    </div>
  );
}

export function RuleRow({
  item,
  statusOrder,
  insurerNames,
  questionTexts,
  showRaw,
}: {
  item: RuleInRunOrder;
  // Every rule at the status of this rule, in run order. The open rule reads its neighbours from it.
  statusOrder: readonly RuleInRunOrder[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  showRaw: boolean;
}) {
  const { rule, position, tieWith } = item;
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const kinds = actionTypes(rule);
  return (
    <li className="rule-row" aria-label={`Rule ${rule.ruleId}`}>
      <div className="rule-row__head">
        <button
          type="button"
          className="rule-row__toggle"
          aria-expanded={open}
          aria-controls={detailId}
          aria-label={`${open ? "Close" : "Open"} rule ${rule.ruleId}`}
          onClick={() => setOpen((value) => !value)}
        >
          <Chevron open={open} size={14} />
        </button>
        {position === null ? (
          <span className="rule-position rule-position--none" title="Run position" aria-label="No run position">
            -
          </span>
        ) : (
          <span className="rule-position" title="Run position">
            {position}
          </span>
        )}
        <span className="rule-row__label">id</span>
        <code className="rule-row__value">{rule.ruleId}</code>
        <span className="rule-row__label">priority</span>
        <code className="rule-row__value">{rule.priority}</code>
        <span className="rule-chip">{insurerLabel(rule.insurerId, insurerNames)}</span>
        <Selector value={rule.caseRecordType} empty="No record type" />
        <Selector value={rule.caseRecordStatus} empty="No status" />
        {rule.enabled ? <span className="rule-chip rule-chip--on">On</span> : <span className="rule-chip rule-chip--off">Off</span>}
      </div>
      <div className="rule-row__body">
        <Summary rule={rule} names={questionTexts} showRaw={showRaw} />
        <span className="rule-row__types" aria-label="Action kinds">
          {kinds.length === 0 ? (
            <span className="rule-row__none">no action</span>
          ) : (
            kinds.map((name) => (
              <code key={name} className="rule-type">
                {name}
              </code>
            ))
          )}
        </span>
      </div>
      {tieWith.length > 0 && <p className="rule-row__tie">{tieNote(tieWith)}</p>}
      <div id={detailId} hidden={!open}>
        {open && <RuleDetail item={item} statusOrder={statusOrder} insurerNames={insurerNames} questionTexts={questionTexts} />}
      </div>
    </li>
  );
}
