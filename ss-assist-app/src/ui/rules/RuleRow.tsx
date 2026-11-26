import type { RuleInRunOrder } from "../../domain/rules/run-order";
import type { Rule } from "../../domain/rules/types";

// One rule in the rules view, as artboard R01 shows it. Task 3 shows the raw condition and action types.
// Task 4 adds the words and the rule open in place.

export type InsurerNames = ReadonlyMap<number, string>;

// The insurer selector of a rule. Insurer 0 is any insurer (reading ANY_INSURER).
// A named insurer whose name Assist did not read shows its id.
export function insurerLabel(insurerId: number, names: InsurerNames): string {
  if (insurerId === 0) return "Any insurer";
  return names.get(insurerId) ?? `Insurer ${insurerId}`;
}

// The type names of the conditions or actions, once each, in the order of the rule.
function typeNames(items: readonly { typeName: string | null; typeId: number }[]): string[] {
  return [...new Set(items.map((item) => item.typeName ?? `Type ${item.typeId}`))];
}

function conditionTypes(rule: Rule): string[] {
  return typeNames(rule.conditions.map((c) => ({ typeName: c.conditionTypeName, typeId: c.conditionTypeId })));
}

function actionTypes(rule: Rule): string[] {
  return typeNames(rule.actions.map((a) => ({ typeName: a.actionTypeName, typeId: a.actionTypeId })));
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

function TypeList({ label, names }: { label: string; names: string[] }) {
  return (
    <span className="rule-row__types">
      <span className="rule-row__label">{label}</span>
      {names.length === 0 ? (
        <span className="rule-row__none">none</span>
      ) : (
        names.map((name) => (
          <code key={name} className="rule-type">
            {name}
          </code>
        ))
      )}
    </span>
  );
}

export function RuleRow({ item, insurerNames }: { item: RuleInRunOrder; insurerNames: InsurerNames }) {
  const { rule, position, tieWith } = item;
  return (
    <li className="rule-row" aria-label={`Rule ${rule.ruleId}`}>
      <div className="rule-row__head">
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
        <TypeList label="Conditions" names={conditionTypes(rule)} />
        <TypeList label="Actions" names={actionTypes(rule)} />
      </div>
      {tieWith.length > 0 && <p className="rule-row__tie">{tieNote(tieWith)}</p>}
    </li>
  );
}
