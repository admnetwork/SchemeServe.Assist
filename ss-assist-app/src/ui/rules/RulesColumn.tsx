import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { runRuleChecks, warningCount, warningsByRule, warningsOnRules } from "../../domain/checks/rules/run-rule-checks";
import { formulaCount } from "../../domain/rules/formula-words";
import { DEFAULT_RULES_VIEW_STATE, revealRule, type RulesViewState } from "../../domain/rules/filter";
import { summarizeRules } from "../../domain/rules/summary";
import { READINGS } from "../../domain/rules/readings";
import { useDebug } from "../debug";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { RuleMarksProvider, warningsLabel } from "./rule-marks";
import { ruleMatchesSearch, RulesView } from "./RulesView";
import type { RulesData } from "./useRules";
import { WarningsTab } from "./WarningsTab";

// The rules view, artboard R01. It takes the proposal column when no proposal is open.
// It has no parts 2, 3, or 4, so nothing looks like a sign-off. Design note "rulesview" in canvas.json.

const TABS = [
  { id: "rules", label: "Rules" },
  { id: "warnings", label: "Warnings" },
  { id: "test", label: "Test on a case" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function summaryLine(data: RulesData, warnings: number): string {
  const summary = summarizeRules(data.rules);
  const text =
    `${plural(summary.rules, "rule", "rules")}: ${plural(summary.insurerScopes, "insurer scope", "insurer scopes")}, ` +
    `${plural(summary.recordTypes, "record type", "record types")}, ${plural(summary.statuses, "status", "statuses")}. ` +
    `${summary.switchedOff} switched off. ${warningsLabel(warnings)}.`;
  const notRead = data.problems.length;
  return notRead === 0 ? text : `${text} ${plural(notRead, "rule", "rules")} not read.`;
}

// The measure of the formula subset. It shows only when the scheme has a Formula condition.
export function formulaCountLine(data: RulesData): string | null {
  const count = formulaCount(data.rules);
  return count.total === 0 ? null : `Formula wording: ${count.read} of ${plural(count.total, "formula", "formulas")} read`;
}

function RulesTab({
  data,
  warnings,
  state,
  onStateChange,
}: {
  data: RulesData;
  warnings: number;
  state: RulesViewState;
  onStateChange: (state: RulesViewState) => void;
}) {
  const formulas = useMemo(() => formulaCountLine(data), [data]);
  return (
    <div className="rules-tab">
      <p className="rules-tab__summary">{summaryLine(data, warnings)}</p>
      {formulas !== null && <p className="rules-tab__summary">{formulas}</p>}
      <RulesView data={data} state={state} onStateChange={onStateChange} />
    </div>
  );
}

// The Debug view: each reading of the rules that the view and the rule test use, with its basis and its source.
function ReadingsTable() {
  const titleId = useId();
  return (
    <section className="rules-readings" aria-labelledby={titleId}>
      <h2 id={titleId} className="rules-readings__title">
        Readings, {READINGS.length}
      </h2>
      <table className="rules-readings__table" aria-label="Readings">
        <thead>
          <tr>
            <th scope="col">Id</th>
            <th scope="col">Topic</th>
            <th scope="col">Reading</th>
            <th scope="col">Basis</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {READINGS.map((reading) => (
            <tr key={reading.id}>
              <td>
                <code>{reading.id}</code>
              </td>
              <td>{reading.topic}</td>
              <td>{reading.reading}</td>
              <td>{reading.basis}</td>
              <td>{reading.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// test is the content of the Test on a case tab. LoopWorkspace gives it, because the case also shows in the subject bar.
export function RulesColumn({ data, test }: { data: RulesData; test?: ReactNode }) {
  const [tab, setTab] = useState<TabId>("rules");
  const { debug } = useDebug();
  // One plain object for the search, the grouping, the filters, and the raw form. React state only.
  const [view, setView] = useState<RulesViewState>(DEFAULT_RULES_VIEW_STATE);
  const baseId = useId();
  // Act: code runs the rule checks in the browser. A warning never blocks anything.
  const results = useMemo(
    () => runRuleChecks({ ...data.checkSources, insurerNames: data.insurerNames, rules: data.rules }),
    [data.checkSources, data.insurerNames, data.rules],
  );
  const warnings = warningCount(results);
  const [selectedRuleId, setSelectedRuleId] = useState<number | null>(null);
  // The selected rule whose row has not yet taken the focus.
  const focusPending = useRef<number | null>(null);
  const takeFocus = useCallback((ruleId: number) => {
    if (focusPending.current !== ruleId) return false;
    focusPending.current = null;
    return true;
  }, []);
  // A rule id in a finding or in the trace opens the Rules tab, selects the row, and opens the rule in place.
  // When the search, a filter, or the Show control hides the rule, the view changes only that part, so the rule shows.
  const openRule = useCallback(
    (ruleId: number) => {
      const rule = data.rules.find((item) => item.ruleId === ruleId);
      if (rule) setView((state) => revealRule(state, rule, ruleMatchesSearch(rule, state.text, data)));
      focusPending.current = ruleId;
      setSelectedRuleId(ruleId);
      setTab("rules");
    },
    [data],
  );
  const marks = useMemo(
    () => ({ warnings: warningsByRule(results), findings: warningsOnRules(results), selectedRuleId, takeFocus, openRule }),
    [results, selectedRuleId, takeFocus, openRule],
  );
  // A change on a control ends the selection, as a tab click does.
  const changeView = (state: RulesViewState) => {
    setSelectedRuleId(null);
    setView(state);
  };
  const stages: Stage[] = [
    { name: "Load", status: `${plural(data.sources.length, "source", "sources")} read`, done: true, current: false },
    { name: "Act", status: "no change asked for", done: false, current: false },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];

  return (
    <article className="proposal rules-column">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Rules of {data.scheme.name}: no proposal open
        </h1>
        <LoopStrip stages={stages} />
      </header>
      <div role="tablist" aria-label="Rules view" className="rules-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${baseId}-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${baseId}-${item.id}-panel`}
            className="rules-tabs__tab"
            onClick={() => {
              // A click on a tab ends the selection, so the old rule does not open again or take the focus.
              setSelectedRuleId(null);
              setTab(item.id);
            }}
          >
            {item.id === "warnings" ? `${item.label}, ${warnings}` : item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-${tab}-panel`} aria-labelledby={`${baseId}-${tab}`}>
        <RuleMarksProvider marks={marks}>
          {tab === "rules" && <RulesTab data={data} warnings={warnings} state={view} onStateChange={changeView} />}
          {tab === "warnings" && <WarningsTab results={results} onOpenRule={openRule} />}
          {tab === "test" && test}
        </RuleMarksProvider>
      </div>
      {debug && <ReadingsTable />}
    </article>
  );
}
