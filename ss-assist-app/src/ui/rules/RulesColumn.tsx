import { useId, useMemo, useState } from "react";
import { runRuleChecks, warningCount, warningsByRule, warningsOnRules } from "../../domain/checks/rules/run-rule-checks";
import type { RuleProblem } from "../../domain/rules/parse";
import type { RuleInRunOrder, ScopeGroup } from "../../domain/rules/run-order";
import { statusGroups, type ScopeGroupRules, type StatusGroup } from "../../domain/rules/status-groups";
import { summarizeRules } from "../../domain/rules/summary";
import type { QuestionTexts } from "../../domain/rules/words";
import { Chevron } from "../icons";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import type { InsurerNames } from "./insurer-label";
import { RuleMarksProvider, useRuleMarks, warningsLabel } from "./rule-marks";
import { RuleRow } from "./RuleRow";
import type { RulesData } from "./useRules";
import { WarningsTab } from "./WarningsTab";

// The rules view, artboard R01. It takes the proposal column when no proposal is open.
// It has no parts 2, 3, or 4, so nothing looks like a sign-off. Design note "rulesview" in canvas.json.

// A group shows its first rows. "N more rules in this group" shows the rest.
export const ROWS_PER_GROUP = 5;

const TABS = [
  { id: "rules", label: "Rules" },
  { id: "warnings", label: "Warnings" },
  { id: "test", label: "Test on a case" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const SCOPE_LABELS: Readonly<Record<ScopeGroup, string>> = {
  1: "1st: any insurer, record type All",
  2: "2nd: any insurer, a named record type",
  3: "3rd: a named insurer, record type All",
  4: "4th: a named insurer, a named record type",
};

export function summaryLine(data: RulesData, warnings: number): string {
  const summary = summarizeRules(data.rules);
  const text =
    `${plural(summary.rules, "rule", "rules")}: ${plural(summary.insurerScopes, "insurer scope", "insurer scopes")}, ` +
    `${plural(summary.recordTypes, "record type", "record types")}, ${plural(summary.statuses, "status", "statuses")}. ` +
    `${summary.switchedOff} switched off. ${warningsLabel(warnings)}.`;
  const notRead = data.problems.length;
  return notRead === 0 ? text : `${text} ${plural(notRead, "rule", "rules")} not read.`;
}

function visibleRules(group: ScopeGroupRules, showOff: boolean) {
  return showOff ? group.rules : group.rules.filter((item) => item.rule.enabled);
}

function ScopeGroupSection({
  group,
  showOff,
  startOpen,
  statusOrder,
  insurerNames,
  questionTexts,
  showRaw,
}: {
  group: ScopeGroupRules;
  showOff: boolean;
  startOpen: boolean;
  statusOrder: readonly RuleInRunOrder[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  showRaw: boolean;
}) {
  const rules = visibleRules(group, showOff);
  // A rule selected from a finding opens its group, and shows past the first rows when it needs to.
  const { selectedRuleId } = useRuleMarks();
  const selectedIndex = rules.findIndex((item) => item.rule.ruleId === selectedRuleId);
  const [open, setOpen] = useState(startOpen || selectedIndex !== -1);
  const [all, setAll] = useState(selectedIndex >= ROWS_PER_GROUP);
  const bodyId = useId();
  const shown = all ? rules : rules.slice(0, ROWS_PER_GROUP);
  const rest = rules.length - shown.length;
  return (
    <div className="scope-group">
      <button
        type="button"
        className="scope-group__head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <Chevron open={open} size={14} />
        <span>{SCOPE_LABELS[group.group]}</span>
        <span className="scope-group__count">{plural(rules.length, "rule", "rules")}</span>
      </button>
      <div id={bodyId} className="scope-group__body" hidden={!open}>
        {open && shown.length > 0 && (
          <ul className="rule-list">
            {shown.map((item) => (
              <RuleRow
                key={item.rule.ruleId}
                item={item}
                statusOrder={statusOrder}
                insurerNames={insurerNames}
                questionTexts={questionTexts}
                showRaw={showRaw}
              />
            ))}
          </ul>
        )}
        {open && rest > 0 && (
          <button type="button" className="small-button" onClick={() => setAll(true)}>
            {rest === 1 ? "1 more rule in this group" : `${rest} more rules in this group`}
          </button>
        )}
      </div>
    </div>
  );
}

function hasRule(group: StatusGroup, ruleId: number | null): boolean {
  return ruleId !== null && group.groups.some((scope) => scope.rules.some((item) => item.rule.ruleId === ruleId));
}

function StatusSection({
  group,
  showOff,
  startOpen,
  insurerNames,
  questionTexts,
  showRaw,
}: {
  group: StatusGroup;
  showOff: boolean;
  startOpen: boolean;
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  showRaw: boolean;
}) {
  const { selectedRuleId } = useRuleMarks();
  const [open, setOpen] = useState(startOpen || hasRule(group, selectedRuleId));
  // The scope groups are in run order, from 1 to 4, so the rules of the status in run order are the groups in a row.
  const statusOrder = useMemo(() => group.groups.flatMap((scope) => scope.rules), [group]);
  const bodyId = useId();
  const firstWithRules = group.groups.findIndex((scope) => visibleRules(scope, showOff).length > 0);
  const counts =
    group.off === 0
      ? `${plural(group.on, "rule", "rules")} on`
      : `${plural(group.on, "rule", "rules")} on, ${group.off} off${showOff ? "" : " hidden"}`;
  return (
    <section className="status-group" aria-label={`Status ${group.status}`}>
      <div className="status-group__head">
        <button
          type="button"
          className="status-group__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${open ? "Close" : "Open"} group ${group.status}`}
          onClick={() => setOpen((value) => !value)}
        >
          <Chevron open={open} size={14} />
        </button>
        <span className="status-group__name">{group.status}</span>
        <span className="status-group__counts">{counts}</span>
        <span className="status-group__badge">In run order</span>
      </div>
      <div id={bodyId} className="status-group__body" hidden={!open}>
        {open &&
          group.groups.map((scope, index) => (
            <ScopeGroupSection
              key={scope.group}
              group={scope}
              showOff={showOff}
              startOpen={index === firstWithRules}
              statusOrder={statusOrder}
              insurerNames={insurerNames}
              questionTexts={questionTexts}
              showRaw={showRaw}
            />
          ))}
      </div>
    </section>
  );
}

function problemText(problem: RuleProblem): string {
  const who = problem.ruleId !== null ? `Rule ${problem.ruleId}` : `Item ${problem.index ?? "?"}`;
  return `${who}: ${problem.issues.map((issue) => `${issue.path}: ${issue.message}`).join(", ")}`;
}

function RulesTab({ data, warnings }: { data: RulesData; warnings: number }) {
  // A switched-off rule selected from a finding shows the switched-off rules.
  const { selectedRuleId } = useRuleMarks();
  const [showOff, setShowOff] = useState(() => data.rules.some((rule) => rule.ruleId === selectedRuleId && !rule.enabled));
  // Off by default. When on, each row also shows the raw form of each condition and action. React state only.
  const [showRaw, setShowRaw] = useState(false);
  const groups = useMemo(() => statusGroups(data.rules), [data.rules]);
  const off = groups.statuses.reduce((sum, group) => sum + group.off, 0);
  const shown = groups.statuses.reduce((sum, group) => sum + group.on + (showOff ? group.off : 0), 0);
  const noStatus = groups.noStatus.length;

  return (
    <div className="rules-tab">
      <p className="rules-tab__summary">{summaryLine(data, warnings)}</p>
      <div className="rules-toolbar">
        <label className="rules-toolbar__check">
          <input type="checkbox" checked={showRaw} onChange={(event) => setShowRaw(event.target.checked)} />
          Raw form
        </label>
      </div>
      {off > 0 && (
        <p className="rules-tab__hidden">
          {showOff ? `${plural(off, "switched-off rule", "switched-off rules")} shown.` : `${plural(off, "switched-off rule", "switched-off rules")} hidden.`}{" "}
          <button type="button" className="small-button" onClick={() => setShowOff((value) => !value)}>
            {showOff ? "Hide them" : "Show them"}
          </button>
        </p>
      )}
      <p className="rules-tab__note">
        {showOff
          ? `Showing ${plural(shown, "rule", "rules")}, on and off, grouped by status.`
          : `Showing ${plural(shown, "rule", "rules")} that ${shown === 1 ? "is" : "are"} switched on, grouped by status.`}{" "}
        Inside a status the rules are listed in the order they run.
      </p>
      {noStatus > 0 && (
        <p className="rules-tab__note">
          {noStatus === 1 ? "1 rule has no status, so it is in no status group." : `${noStatus} rules have no status, so they are in no status group.`}
        </p>
      )}
      {data.problems.length > 0 && (
        <div className="rules-tab__not-read">
          <span className="source-row__not-read">Not read</span>
          <ul aria-label="Rules not read">
            {data.problems.map((problem, index) => (
              <li key={index}>
                <code>{problemText(problem)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {groups.statuses.map((group, index) => (
        <StatusSection
          key={group.status}
          group={group}
          showOff={showOff}
          startOpen={index === 0}
          insurerNames={data.insurerNames}
          questionTexts={data.questionTexts}
          showRaw={showRaw}
        />
      ))}
    </div>
  );
}

export function RulesColumn({ data }: { data: RulesData }) {
  const [tab, setTab] = useState<TabId>("rules");
  const baseId = useId();
  // Act: code runs the rule checks in the browser. A warning never blocks anything.
  const results = useMemo(
    () => runRuleChecks({ rules: data.rules, insurerIds: data.scheme.insurerIds, insurerNames: data.insurerNames }),
    [data.rules, data.scheme.insurerIds, data.insurerNames],
  );
  const warnings = warningCount(results);
  const [selectedRuleId, setSelectedRuleId] = useState<number | null>(null);
  const marks = useMemo(
    () => ({ warnings: warningsByRule(results), findings: warningsOnRules(results), selectedRuleId }),
    [results, selectedRuleId],
  );
  // A rule id in a finding opens the Rules tab, selects the row, and opens the rule in place.
  const openRule = (ruleId: number) => {
    setSelectedRuleId(ruleId);
    setTab("rules");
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
          {tab === "rules" && <RulesTab data={data} warnings={warnings} />}
          {tab === "warnings" && <WarningsTab results={results} onOpenRule={openRule} />}
          {tab === "test" && <p className="proposal-part__text">Not built yet</p>}
        </RuleMarksProvider>
      </div>
    </article>
  );
}
