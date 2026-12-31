import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { IncompleteImport } from "../../domain/bundle/import-map";
import { runRuleChecks, warningCount, warningsByRule, warningsOnRules } from "../../domain/checks/rules/run-rule-checks";
import { formulaCount } from "../../domain/rules/formula-words";
import { DEFAULT_RULES_VIEW_STATE, revealRule, type RulesViewState } from "../../domain/rules/filter";
import { summarizeRules } from "../../domain/rules/summary";
import { READINGS } from "../../domain/rules/readings";
import type { RuleCheckId } from "../../domain/rules/view-request";
import { useDebug } from "../debug";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { ComparisonGroup } from "./ComparisonGroup";
import type { RulesComparison } from "./request-text";
import { RuleMarksProvider, warningsLabel } from "./rule-marks";
import { ruleMatchesSearch, RulesView } from "./RulesView";
import type { RulesData } from "./useRules";
import { WarningsTab, type FocusCheck, type RuleCounts } from "./WarningsTab";
import { PanelHeader } from "../parts/PanelHeader";

// The rules view, artboard R01. It takes the proposal column when no proposal is open.
// It has no parts 2, 3, or 4, so nothing looks like a sign-off. Design note "rulesview" in canvas.json.

const TABS = [
  { id: "rules", label: "Rules" },
  { id: "warnings", label: "Warnings" },
  { id: "test", label: "Test on a case" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// One view action from a request in words (useRulesRequest). The column applies each seq once, then calls
// onActionDone. Each control stays editable after it.
// - view: a search or a filter. apply gives the new view state from the current one. done gets the new state.
// - comparison: a comparison or an insurer change, as a group on the Rules tab.
// - test: the Test on a case tab. LoopWorkspace fills the inputs.
// - warnings: the Warnings tab, and the check to expand, if any.
export type RulesAction =
  | { seq: number; kind: "view"; apply: (state: RulesViewState) => RulesViewState; done: (state: RulesViewState) => void }
  // keepFocus: the person can type while the chat opens a rule, so the row does not take the focus.
  | { seq: number; kind: "open-rule"; ruleId: number; keepFocus?: boolean }
  | { seq: number; kind: "comparison"; comparison: RulesComparison }
  | { seq: number; kind: "test" }
  | { seq: number; kind: "warnings"; checkId?: RuleCheckId };

// Slice 2a Task 17: each count says what it counts. The first count is every rule on the scheme, as in the reply
// "I read 14 rules". The summary then says how many Assist did not read, and how many of the rest are switched on.
export function summaryLine(data: RulesData): string {
  const summary = summarizeRules(data.rules);
  const notRead = data.problems.length;
  // No rule read: the counts of the rules read are all 0, so the summary says only what the scheme has.
  if (summary.rules === 0) {
    return notRead === 0 ? `${plural(data.total, "rule", "rules")} on the scheme.` : `${plural(data.total, "rule", "rules")} on the scheme, ${notRead} not read.`;
  }
  const onOff = `${summary.rules - summary.switchedOff} switched on, ${summary.switchedOff} switched off.`;
  const counts =
    notRead === 0
      ? `${plural(data.total, "rule", "rules")} on the scheme: ${onOff}`
      : `${plural(data.total, "rule", "rules")} on the scheme, ${notRead} not read. Of the ${plural(summary.rules, "rule", "rules")} read: ${onOff}`;
  return (
    `${counts} They use ${plural(summary.insurerScopes, "insurer scope", "insurer scopes")}, ` +
    `${plural(summary.recordTypes, "record type", "record types")}, and ${plural(summary.statuses, "status", "statuses")}.`
  );
}

// The counts of the rules that the rule checks read (reading RULE_CHECKS_READ_ON_RULES) and do not read.
export function checkedRules(data: RulesData): RuleCounts {
  const off = data.rules.filter((rule) => !rule.enabled).length;
  return { on: data.rules.length - off, off, notRead: data.problems.length };
}

// "The checks read the 11 switched-on rules and give 1 warning." The warning count opens the Warnings tab.
// When Assist read no rule, the line says that no check ran, and has no link.
function WarningsSummary({ read, on, warnings, onOpen }: { read: number; on: number; warnings: number; onOpen: () => void }) {
  if (read === 0) return <p className="rules-tab__summary">No check ran, because no switched-on rule was read.</p>;
  const label = warningsLabel(warnings);
  return (
    <p className="rules-tab__summary">
      The checks read the {plural(on, "switched-on rule", "switched-on rules")} and give{" "}
      <button type="button" className="rules-tab__link" aria-label={`${label}: open the Warnings tab`} onClick={onOpen}>
        {label}
      </button>
      .
    </p>
  );
}

// Slice 2a Task 16: the note when the import map of this environment shows that an import of the open scheme did not
// finish. The rules view counts the rules that are on the scheme, so rules of a batch that did not run are not in it.
// A missing rule or item can also make a check give a wrong warning, for example a missing reference.
export function importNoteText(imports: readonly IncompleteImport[]): string {
  const counts = imports.map(({ done, total }) => `${done} of ${plural(total, "batch", "batches")} done`).join(", ");
  const lead = imports.length === 1 ? "The import of this scheme did not finish" : `${imports.length} imports of this scheme did not finish`;
  return `${lead}: ${counts}. Some rules may be missing. So some warnings may be missing, and some may be wrong.`;
}

function ImportNote({ imports }: { imports?: readonly IncompleteImport[] }) {
  if (!imports || imports.length === 0) return null;
  return (
    <p className="rules-tab__summary rules-import-note" role="note">
      {importNoteText(imports)}
    </p>
  );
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
  comparison,
  incompleteImports,
  onOpenWarnings,
}: {
  data: RulesData;
  warnings: number;
  onOpenWarnings: () => void;
  state: RulesViewState;
  onStateChange: (state: RulesViewState) => void;
  comparison?: ReactNode;
  incompleteImports?: readonly IncompleteImport[];
}) {
  const formulas = useMemo(() => formulaCountLine(data), [data]);
  return (
    <div className="rules-tab">
      <ImportNote imports={incompleteImports} />
      <p className="rules-tab__summary">{summaryLine(data)}</p>
      <WarningsSummary read={data.rules.length} on={checkedRules(data).on} warnings={warnings} onOpen={onOpenWarnings} />
      {formulas !== null && <p className="rules-tab__summary">{formulas}</p>}
      {comparison}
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
// incompleteImports lists each import of the scheme on this environment that did not finish (slice 2a Task 16).
export function RulesColumn({
  data,
  test,
  action,
  onActionDone,
  incompleteImports,
}: {
  data: RulesData;
  test?: ReactNode;
  action?: RulesAction;
  onActionDone?: (seq: number) => void;
  incompleteImports?: readonly IncompleteImport[];
}) {
  const [tab, setTab] = useState<TabId>("rules");
  // The warnings link of the Rules tab goes when the tab changes. Then the focus moves to the Warnings tab, once.
  // A tab click and a request in words do not set it.
  const warningsTabRef = useRef<HTMLButtonElement>(null);
  const [focusWarningsTab, setFocusWarningsTab] = useState(0);
  useEffect(() => {
    if (focusWarningsTab > 0) warningsTabRef.current?.focus();
  }, [focusWarningsTab]);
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
  const [rulesMount, setRulesMount] = useState(0);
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
    (ruleId: number, keepFocus = false) => {
      const rule = data.rules.find((item) => item.ruleId === ruleId);
      if (rule) setView((state) => revealRule(state, rule, ruleMatchesSearch(rule, state.text, data)));
      focusPending.current = keepFocus ? null : ruleId;
      setSelectedRuleId(ruleId);
      setTab("rules");
      // A group opens for a selected rule when it mounts. The Rules tab can already show, for example when the person
      // opens a rule from a comparison, so it mounts again.
      setRulesMount((count) => count + 1);
    },
    [data],
  );
  // The group of the last comparison of a request in words. It belongs to one open of the scheme. React state only.
  const [comparison, setComparison] = useState<{ openId: string; value: RulesComparison } | null>(null);
  // The check that the Warnings tab expands, from a request in words.
  const [focusCheck, setFocusCheck] = useState<FocusCheck | undefined>(undefined);
  const viewRef = useRef(view);
  viewRef.current = view;
  const applied = useRef<number | null>(null);
  // Apply each action once. It sets what a control or a tab click would set, so each control stays editable.
  useEffect(() => {
    if (!action || applied.current === action.seq) return;
    applied.current = action.seq;
    setFocusCheck(undefined);
    if (action.kind === "open-rule") {
      openRule(action.ruleId, action.keepFocus);
    } else {
      setSelectedRuleId(null);
      if (action.kind === "view") {
        const next = action.apply(viewRef.current);
        setView(next);
        setTab("rules");
        action.done(next);
      } else if (action.kind === "comparison") {
        setComparison({ openId: data.scheme.openId, value: action.comparison });
        setTab("rules");
      } else if (action.kind === "test") {
        setTab("test");
      } else {
        setTab("warnings");
        if (action.checkId !== undefined) setFocusCheck({ id: action.checkId, seq: action.seq });
      }
    }
    onActionDone?.(action.seq);
  }, [action, openRule, onActionDone, data.scheme.openId]);
  const shownComparison = comparison !== null && comparison.openId === data.scheme.openId ? comparison.value : null;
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
      <PanelHeader>
        <h1 className="proposal__title" tabIndex={-1}>
          Rules of {data.scheme.name}: no proposal open
        </h1>
        <LoopStrip stages={stages} />
      </PanelHeader>
      <div role="tablist" aria-label="Rules view" className="rules-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            ref={item.id === "warnings" ? warningsTabRef : undefined}
            id={`${baseId}-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${baseId}-${item.id}-panel`}
            // The visible "Warnings, 4" starts the accessible name, and the name says what the 4 counts.
            aria-label={item.id === "warnings" ? `${item.label}, ${warningsLabel(warnings)}` : undefined}
            className="rules-tabs__tab"
            onClick={() => {
              // A click on a tab ends the selection, so the old rule does not open again or take the focus.
              setSelectedRuleId(null);
              setFocusCheck(undefined);
              setTab(item.id);
            }}
          >
            {item.id === "warnings" ? `${item.label}, ${warnings}` : item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-${tab}-panel`} aria-labelledby={`${baseId}-${tab}`}>
        <RuleMarksProvider marks={marks}>
          {tab === "rules" && (
            <RulesTab
              key={rulesMount}
              data={data}
              warnings={warnings}
              onOpenWarnings={() => {
                setSelectedRuleId(null);
                setFocusCheck(undefined);
                setTab("warnings");
                setFocusWarningsTab((count) => count + 1);
              }}
              state={view}
              onStateChange={changeView}
              incompleteImports={incompleteImports}
              comparison={
                shownComparison && <ComparisonGroup comparison={shownComparison} onOpenRule={openRule} onClose={() => setComparison(null)} />
              }
            />
          )}
          {tab === "warnings" && (
            <>
              <ImportNote imports={incompleteImports} />
              <WarningsTab results={results} rules={checkedRules(data)} onOpenRule={openRule} focusCheck={focusCheck} />
            </>
          )}
          {tab === "test" && test}
        </RuleMarksProvider>
      </div>
      {debug && <ReadingsTable />}
    </article>
  );
}
