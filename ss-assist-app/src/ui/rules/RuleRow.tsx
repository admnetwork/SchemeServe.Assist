import { useEffect, useId, useRef, useState } from "react";
import type { RuleInRunOrder } from "../../domain/rules/run-order";
import type { Rule } from "../../domain/rules/types";
import { actionRaw, actionWords, conditionRaw, conditionWords, ruleSummary, type QuestionTexts, type Words } from "../../domain/rules/words";
import { Chevron, TickIcon, WarningIcon } from "../icons";
import { NoteMark } from "../notes/NoteMarks";
import { plural } from "../text";
import { insurerLabel, type InsurerNames } from "./insurer-label";
import { RuleDetail, ruleName } from "./RuleDetail";
import { useRuleMarks, warningsLabel } from "./rule-marks";
import { WordsText } from "./WordsText";

// One rule in the rules view, as artboards R01, R02, and R04 show it: the selectors, the summary in words,
// and the action kinds. A press on the toggle opens the rule in place.

// The action type names, once each, in the order of the rule.
function actionTypes(rule: Rule): string[] {
  return [...new Set(rule.actions.map((a) => a.actionTypeName ?? `Type ${a.actionTypeId}`))];
}

// The raw form of each condition and action.
function rawForms(rule: Rule): string[] {
  return [...rule.conditions.map(conditionRaw), ...rule.actions.map(actionRaw)];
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

function Selector({ value, empty }: { value: string | null; empty: string }) {
  return <span className="rule-chip">{value === null ? empty : <code>{value}</code>}</span>;
}

// One condition or action of a rule with no summary: its words, or its raw form when code has no words.
// With showRaw, a part with words also shows its raw form under the words.
function PartLine({ label, words, raw, showRaw }: { label: string; words: Words | null; raw: string; showRaw: boolean }) {
  return (
    <li className="rule-row__part">
      <span className="rule-detail__label">{label}</span>
      <span className="rule-detail__body">
        {words !== null && (
          <span>
            <WordsText words={words} />
          </span>
        )}
        {(words === null || showRaw) && (
          <code className="rule-raw" aria-label="Raw form">
            {raw}
          </code>
        )}
      </span>
    </li>
  );
}

// The summary in words. With showRaw, the raw form of each condition and action follows it.
// A rule with no summary lists each condition and action, so that no part of the rule is left out.
function Summary({ rule, names, showRaw }: { rule: Rule; names: QuestionTexts; showRaw: boolean }) {
  const summary = ruleSummary(rule, names);
  if (summary !== null) {
    return (
      <div className="rule-row__summary">
        <p>
          <WordsText words={summary} />
        </p>
        {showRaw && <RawForms forms={rawForms(rule)} />}
      </div>
    );
  }
  const conditions = rule.conditions.map((condition, index) => ({
    key: `c${condition.conditionId}`,
    label: `C${index + 1}`,
    words: conditionWords(condition, names),
    raw: conditionRaw(condition),
  }));
  const actions = rule.actions.map((action, index) => ({
    key: `a${action.actionId}`,
    label: `A${index + 1}`,
    words: actionWords(action, names),
    raw: actionRaw(action),
  }));
  const parts = [...conditions, ...actions];
  const missing = parts.filter((part) => part.words === null).length;
  return (
    <div className="rule-row__summary">
      <p className="rule-row__none">{`No wording from code for ${plural(missing, "part", "parts")} of this rule.`}</p>
      <ul className="rule-row__parts" aria-label="Each part of the rule">
        {parts.map((part) => (
          <PartLine key={part.key} label={part.label} words={part.words} raw={part.raw} showRaw={showRaw} />
        ))}
      </ul>
    </div>
  );
}

export function RuleRow({
  item,
  statusOrder,
  insurerNames,
  questionTexts,
  showRaw,
  matchedIn,
}: {
  item: RuleInRunOrder;
  // Every rule at the status of this rule, in run order. The open rule reads its neighbours from it.
  statusOrder: readonly RuleInRunOrder[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  showRaw: boolean;
  // The places where the search text matched, when a search is set.
  matchedIn?: readonly string[];
}) {
  const { rule, position } = item;
  // Task 6: the count of warnings, and the rule that the person selected from a finding on the Warnings tab.
  const marks = useRuleMarks();
  const warnings = marks.warnings.get(rule.ruleId) ?? 0;
  const selected = marks.selectedRuleId === rule.ruleId;
  const rowRef = useRef<HTMLLIElement>(null);
  // A rule selected from a finding on the Warnings tab starts open.
  const [open, setOpen] = useState(() => selected);
  const detailId = useId();
  const kinds = actionTypes(rule);
  useEffect(() => {
    if (!selected) return;
    setOpen(true);
    if (!marks.takeFocus(rule.ruleId)) return;
    rowRef.current?.scrollIntoView?.({ block: "nearest" });
    rowRef.current?.focus();
  }, [selected, marks, rule.ruleId]);
  return (
    <li
      ref={rowRef}
      className={["rule-row", open && "rule-row--open", selected && "rule-row--selected"].filter(Boolean).join(" ")}
      aria-label={`Rule ${rule.ruleId}`}
      aria-current={selected ? "true" : undefined}
      tabIndex={selected ? -1 : undefined}
    >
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
        {rule.enabled ? <span className="rule-chip rule-chip--on"><TickIcon />On</span> : (
          <>
            <span className="rule-chip rule-chip--off">Off</span>
            <span className="rule-row__none">Switched off: does not run.</span>
          </>
        )}
        <NoteMark item={{ kind: "rule", id: String(rule.ruleId) }} name={() => ruleName(rule, questionTexts)} />
        {warnings > 0 && (
          <span className="rule-warnings">
            <WarningIcon />
            {warningsLabel(warnings)}
          </span>
        )}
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
      {matchedIn !== undefined && <p className="rule-row__match">matched in {matchedIn.join(" and ")}</p>}
      <div id={detailId} hidden={!open}>
        {open && <RuleDetail item={item} statusOrder={statusOrder} insurerNames={insurerNames} questionTexts={questionTexts} />}
      </div>
    </li>
  );
}
