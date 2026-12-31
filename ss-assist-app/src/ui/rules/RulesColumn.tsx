import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { IncompleteImport } from "../../domain/bundle/import-map";
import { formulaCount } from "../../domain/rules/formula-words";
import type { RulesViewState } from "../../domain/rules/filter";
import { summarizeRules } from "../../domain/rules/summary";
import { READINGS } from "../../domain/rules/readings";
import { useDebug } from "../debug";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { ComparisonGroup } from "./ComparisonGroup";
import type { RulesAction } from "../../jobs/rules/rules-action";
import { useRulesView, type RulesTabId } from "../../jobs/rules/useRulesView";
import { RuleMarksProvider, warningsLabel } from "./rule-marks";
import { RulesView } from "./RulesView";
import type { RulesData } from "../../jobs/rules/useRules";
import { WarningsTab, type RuleCounts } from "./WarningsTab";
import { CaseMarkIcon, JobIcon, WarningIcon } from "../icons";
import { PanelHeader } from "../parts/PanelHeader";

// The rules view, artboard R01. It takes the proposal column when no proposal is open.
// It has no parts 2, 3, or 4, so nothing looks like a sign-off. Design note "rulesview" in canvas.json.

const TABS = [
  { id: "rules", label: "Rules", icon: <JobIcon name="list" /> },
  { id: "warnings", label: "Warnings", icon: <WarningIcon /> },
  { id: "test", label: "Test on a case", icon: <CaseMarkIcon name="play" /> },
] as const satisfies readonly { id: RulesTabId; label: string; icon: ReactNode }[];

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
  return notRead === 0
    ? `${plural(data.total, "rule", "rules")} on the scheme: ${onOff}`
    : `${plural(data.total, "rule", "rules")} on the scheme, ${notRead} not read. Of the ${plural(summary.rules, "rule", "rules")} read: ${onOff}`;
}

// The scopes that the rules use. Null when Assist read no rule.
export function scopesLine(data: RulesData): string | null {
  const summary = summarizeRules(data.rules);
  if (summary.rules === 0) return null;
  return (
    `The rules use ${plural(summary.insurerScopes, "insurer scope", "insurer scopes")}, ` +
    `${plural(summary.recordTypes, "record type", "record types")}, and ${plural(summary.statuses, "status", "statuses")}.`
  );
}

// The counts of the rules that the rule checks read (reading RULE_CHECKS_READ_ON_RULES) and do not read.
export function checkedRules(data: RulesData): RuleCounts {
  const off = data.rules.filter((rule) => !rule.enabled).length;
  return { on: data.rules.length - off, off, notRead: data.problems.length };
}

// One line of counts, artboard R01 (row RU5 of slice 19): the rules, and the warnings, which open the Warnings tab. The other
// counts are behind a control. When Assist read no rule, the line says that no check ran, and has no link.
function Counts({ data, warnings, onOpenWarnings }: { data: RulesData; warnings: number; onOpenWarnings: () => void }) {
  const formulas = useMemo(() => formulaCountLine(data), [data]);
  const scopes = scopesLine(data);
  const label = warningsLabel(warnings);
  return (
    <div className="rules-counts">
      <p className="rules-tab__summary">
        {summaryLine(data)}{" "}
        {data.rules.length === 0 ? (
          <span>No check ran, because no switched-on rule was read.</span>
        ) : (
          <button type="button" className="rules-tab__link" aria-label={`${label}: open the Warnings tab`} onClick={onOpenWarnings}>
            {label}
          </button>
        )}
      </p>
      {scopes !== null && (
        <details className="rules-counts__more">
          <summary>More about the counts</summary>
          <p>{scopes}</p>
          <p>{`The checks read the ${plural(checkedRules(data).on, "switched-on rule", "switched-on rules")}.`}</p>
          {formulas !== null && <p>{formulas}</p>}
        </details>
      )}
    </div>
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
  return (
    <div className="rules-tab">
      <ImportNote imports={incompleteImports} />
      <Counts data={data} warnings={warnings} onOpenWarnings={onOpenWarnings} />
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
  testCaseId,
  action,
  onActionDone,
  incompleteImports,
}: {
  data: RulesData;
  test?: ReactNode;
  // The case that the test read. The title names it while the test shows (row RT3 of slice 19).
  testCaseId?: number;
  action?: RulesAction;
  onActionDone?: (seq: number) => void;
  incompleteImports?: readonly IncompleteImport[];
}) {
  // The warnings link of the Rules tab goes when the tab changes. Then the focus moves to the Warnings tab, once.
  // A tab click and a request in words do not set it.
  const warningsTabRef = useRef<HTMLButtonElement>(null);
  const [focusWarningsTab, setFocusWarningsTab] = useState(0);
  useEffect(() => {
    if (focusWarningsTab > 0) warningsTabRef.current?.focus();
  }, [focusWarningsTab]);
  const { debug } = useDebug();
  const { tab, openTab, view, changeView, rulesMount, results, warnings, marks, focusCheck, comparison, closeComparison } = useRulesView({ data, action, onActionDone });
  const baseId = useId();
  const stages: Stage[] = [
    { name: "Load", status: `${plural(data.sources.length, "source", "sources")} read`, done: true, current: false },
    { name: "Act", status: "no change asked for", done: false, current: false },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];

  return (
    <article className="proposal rules-column">
      <PanelHeader>
        <h1 className="proposal__title" tabIndex={-1}>
          {tab === "test" && testCaseId !== undefined ? `Rule test on case ${testCaseId}` : `Rules of ${data.scheme.name}`}: no proposal open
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
            onClick={() => openTab(item.id)}
          >
            {item.icon}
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
                openTab("warnings");
                setFocusWarningsTab((count) => count + 1);
              }}
              state={view}
              onStateChange={changeView}
              incompleteImports={incompleteImports}
              comparison={
                comparison && <ComparisonGroup comparison={comparison} onOpenRule={marks.openRule} onClose={closeComparison} />
              }
            />
          )}
          {tab === "warnings" && (
            <>
              <ImportNote imports={incompleteImports} />
              <WarningsTab results={results} rules={checkedRules(data)} onOpenRule={marks.openRule} focusCheck={focusCheck} />
            </>
          )}
          {tab === "test" && test}
        </RuleMarksProvider>
      </div>
      {debug && <ReadingsTable />}
    </article>
  );
}
