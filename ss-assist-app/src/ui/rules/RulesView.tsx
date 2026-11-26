import { useId, useMemo, useState, type ReactNode } from "react";
import { filterChoices, isFiltered, passesSelectors, passesShow, type GroupBy, type RulesViewState } from "../../domain/rules/filter";
import type { RuleProblem } from "../../domain/rules/parse";
import type { RuleInRunOrder, ScopeGroup } from "../../domain/rules/run-order";
import { matchPlaces, searchFields, searchQuery } from "../../domain/rules/search";
import { statusGroups, type ScopeGroupRules, type StatusGroup } from "../../domain/rules/status-groups";
import { groupByInsurer, groupByRecordType, groupByStatus, rulesInViewOrder } from "../../domain/rules/view-groups";
import type { Rule } from "../../domain/rules/types";
import type { QuestionTexts } from "../../domain/rules/words";
import { Chevron } from "../icons";
import { plural } from "../text";
import { insurerLabel, type InsurerNames } from "./insurer-label";
import { useRuleMarks } from "./rule-marks";
import { RuleRow } from "./RuleRow";
import { RulesToolbar } from "./RulesToolbar";
import type { RulesData } from "./useRules";

// The Rules tab below the summary line: the controls, the notes, and the groups of artboards R01, R02, and R04.
// The view state comes from the parent, so that the parent, or a request in words, can set it.
//
// Switched-off rules: the Show control (On only, Off only, Both) holds the choice. "Show them" sets Both,
// and "Hide them" sets On only. So the note and the control always agree.
// A search or a filter shows every match, with no "N more". With no search and no filter, a group shows its first rows.

// A group shows its first rows. "N more rules in this group" shows the rest.
export const ROWS_PER_GROUP = 5;

const SCOPE_LABELS: Readonly<Record<ScopeGroup, string>> = {
  1: "1st: any insurer, record type All",
  2: "2nd: any insurer, a named record type",
  3: "3rd: a named insurer, record type All",
  4: "4th: a named insurer, a named record type",
};

const GROUPED_BY: Readonly<Record<GroupBy, string>> = { status: "status", insurer: "insurer scope", recordType: "record type" };

type RowProps = {
  // The rules of each status in run order. The open rule reads its neighbours from it.
  orderByStatus: ReadonlyMap<string, readonly RuleInRunOrder[]>;
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  showRaw: boolean;
  // The places of the search match of each rule, when a search is set.
  matches: ReadonlyMap<number, readonly string[]> | null;
};

// The index in the list of the rule that the person selected from a finding, or -1.
// A group that holds it starts open, and shows past its first rows when it needs to.
function useSelectedIndex(rules: readonly RuleInRunOrder[]): number {
  const { selectedRuleId } = useRuleMarks();
  return selectedRuleId === null ? -1 : rules.findIndex((item) => item.rule.ruleId === selectedRuleId);
}

// True when the search text is blank, or when the rule holds it.
export function ruleMatchesSearch(rule: Rule, text: string, data: Pick<RulesData, "insurerNames" | "questionTexts">): boolean {
  const query = searchQuery(text);
  if (query === null) return true;
  const fields = searchFields(rule, { questionTexts: data.questionTexts, insurerLabel: (id) => insurerLabel(id, data.insurerNames) });
  return matchPlaces(fields, query).length > 0;
}

// The number of rules that the view shows for a state, as the match line counts them: the selectors, the Show
// control, and the search. Grouped by status, a rule with no status is in no group (reading NULL_STATUS).
export function shownRuleCount(data: Pick<RulesData, "rules" | "insurerNames" | "questionTexts">, state: RulesViewState): number {
  return data.rules.filter(
    (rule) =>
      passesSelectors(rule, state) &&
      !(state.groupBy === "status" && rule.caseRecordStatus === null) &&
      passesShow(rule, state.show) &&
      ruleMatchesSearch(rule, state.text, data),
  ).length;
}

function Rows({ rules, rows }: { rules: readonly RuleInRunOrder[]; rows: RowProps }) {
  return (
    <ul className="rule-list">
      {rules.map((item) => (
        <RuleRow
          key={item.rule.ruleId}
          item={item}
          statusOrder={(item.rule.caseRecordStatus === null ? undefined : rows.orderByStatus.get(item.rule.caseRecordStatus)) ?? [item]}
          insurerNames={rows.insurerNames}
          questionTexts={rows.questionTexts}
          showRaw={rows.showRaw}
          matchedIn={rows.matches?.get(item.rule.ruleId)}
        />
      ))}
    </ul>
  );
}

function ScopeGroupSection({
  group,
  showOff,
  startOpen,
  rows,
}: {
  group: ScopeGroupRules;
  showOff: boolean;
  startOpen: boolean;
  rows: RowProps;
}) {
  const rules = showOff ? group.rules : group.rules.filter((item) => item.rule.enabled);
  const selected = useSelectedIndex(rules);
  const [open, setOpen] = useState(startOpen || selected !== -1);
  const [all, setAll] = useState(selected >= ROWS_PER_GROUP);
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
        {open && shown.length > 0 && <Rows rules={shown} rows={rows} />}
        {open && rest > 0 && (
          <button type="button" className="small-button" onClick={() => setAll(true)}>
            {rest === 1 ? "1 more rule in this group" : `${rest} more rules in this group`}
          </button>
        )}
      </div>
    </div>
  );
}

// A status in the default view: the four scope groups in run order.
function StatusSection({ group, showOff, startOpen, rows }: { group: StatusGroup; showOff: boolean; startOpen: boolean; rows: RowProps }) {
  const selected = useSelectedIndex(group.groups.flatMap((scope) => scope.rules));
  const [open, setOpen] = useState(startOpen || selected !== -1);
  const bodyId = useId();
  const firstWithRules = group.groups.findIndex((scope) => scope.rules.some((item) => showOff || item.rule.enabled));
  const counts =
    group.off === 0
      ? `${plural(group.on, "rule", "rules")} on`
      : `${plural(group.on, "rule", "rules")} on, ${group.off} off${showOff ? "" : " hidden"}`;
  return (
    <GroupFrame label={`Status ${group.status}`} title={group.status} name={group.status} counts={counts} open={open} onToggle={() => setOpen((value) => !value)} bodyId={bodyId}>
      {open &&
        group.groups.map((scope, index) => (
          <ScopeGroupSection key={scope.group} group={scope} showOff={showOff} startOpen={index === firstWithRules} rows={rows} />
        ))}
    </GroupFrame>
  );
}

function GroupFrame({
  label,
  title,
  name,
  counts,
  open,
  onToggle,
  bodyId,
  children,
}: {
  // The name of the section, such as "Status Quotation".
  label: string;
  // The plain name of the group for the open and close button, such as "Quotation".
  title: string;
  name: ReactNode;
  counts: string;
  open: boolean;
  onToggle: () => void;
  bodyId: string;
  children: ReactNode;
}) {
  return (
    <section className="status-group" aria-label={label}>
      <div className="status-group__head">
        <button
          type="button"
          className="status-group__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${open ? "Close" : "Open"} group ${title}`}
          onClick={onToggle}
        >
          <Chevron open={open} size={14} />
        </button>
        <span className="status-group__name">{name}</span>
        <span className="status-group__counts">{counts}</span>
        <span className="status-group__badge">In run order</span>
      </div>
      <div id={bodyId} className="status-group__body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

// One group of a list: the matches at a status, or the rules of an insurer scope or a record type.
// With a search or a filter, the group shows every rule. Otherwise it shows its first rows and a count of the rest.
function ListGroup({
  label,
  title,
  name,
  rules,
  filtered,
  moreText,
  startOpen,
  rows,
}: {
  label: string;
  title: string;
  name: ReactNode;
  rules: readonly RuleInRunOrder[];
  filtered: boolean;
  moreText: string;
  startOpen: boolean;
  rows: RowProps;
}) {
  const selected = useSelectedIndex(rules);
  const [open, setOpen] = useState(startOpen || selected !== -1);
  const [all, setAll] = useState(selected >= ROWS_PER_GROUP);
  const bodyId = useId();
  const shown = filtered || all ? rules : rules.slice(0, ROWS_PER_GROUP);
  const rest = rules.length - shown.length;
  const off = rules.filter((item) => !item.rule.enabled).length;
  const counts = filtered
    ? plural(rules.length, "matching rule", "matching rules")
    : `${plural(rules.length, "rule", "rules")}${off > 0 ? `, ${off} of them switched off` : ""}`;
  return (
    <GroupFrame label={label} title={title} name={name} counts={counts} open={open} onToggle={() => setOpen((value) => !value)} bodyId={bodyId}>
      {open && shown.length > 0 && <Rows rules={shown} rows={rows} />}
      {open && rest > 0 && (
        <button type="button" className="small-button" onClick={() => setAll(true)}>
          {`${plural(rest, "more rule", "more rules")} ${moreText}`}
        </button>
      )}
    </GroupFrame>
  );
}

function problemText(problem: RuleProblem): string {
  const who = problem.ruleId !== null ? `Rule ${problem.ruleId}` : `Item ${problem.index ?? "?"}`;
  return `${who}: ${problem.issues.map((issue) => `${issue.path}: ${issue.message}`).join(", ")}`;
}

// "6 at Quotation, 2 at On Cover, 1 with no status".
function byStatusText(rules: readonly RuleInRunOrder[]): string {
  return groupByStatus(rules)
    .map((group) => (group.status === null ? `${group.rules.length} with no status` : `${group.rules.length} at ${group.status}`))
    .join(", ");
}

// The line that replaces the "Showing" note when a search or a filter is set. R02.
function MatchLine({ text, shown, pool }: { text: string; shown: readonly RuleInRunOrder[]; pool: number }) {
  const searchText = text.trim();
  const rest = pool - shown.length;
  const doNotMatch = searchText === "" ? "" : ` ${rest === 1 ? "1 rule does" : `${rest} rules do`} not match.`;
  const subject = searchText === "" ? "the filters" : <code>{searchText}</code>;
  if (shown.length === 0) {
    return (
      <p className="rules-tab__note">
        No rule matches {subject}.{doNotMatch}
      </p>
    );
  }
  return (
    <p className="rules-tab__note">
      {shown.length === 1 ? "1 rule matches" : `${shown.length} rules match`} {subject}: {byStatusText(shown)}.{doNotMatch}
    </p>
  );
}

function showingNote(state: RulesViewState, count: number): string {
  const which =
    state.show === "both"
      ? `${plural(count, "rule", "rules")}, on and off,`
      : `${plural(count, "rule", "rules")} that ${count === 1 ? "is" : "are"} switched on,`;
  const after =
    state.groupBy === "status"
      ? "Inside a status the rules are listed in the order they run."
      : "Each row shows its run position at its status, because the rules run by status.";
  return `Showing ${which} grouped by ${GROUPED_BY[state.groupBy]}. ${after}`;
}

// The switched-off rules that the Show control hides or shows. Nothing with Off only.
function offNote(state: RulesViewState, off: number, filtered: boolean): string | null {
  if (off === 0 || state.show === "off") return null;
  if (state.show === "on") {
    if (filtered) return off === 1 ? "1 more match is switched off and hidden." : `${off} more matches are switched off and hidden.`;
    return `${plural(off, "switched-off rule", "switched-off rules")} hidden.`;
  }
  if (filtered) return off === 1 ? "1 match is switched off." : `${off} matches are switched off.`;
  return `${plural(off, "switched-off rule", "switched-off rules")} shown.`;
}

export function RulesView({
  data,
  state,
  onStateChange,
}: {
  data: RulesData;
  state: RulesViewState;
  onStateChange: (state: RulesViewState) => void;
}) {
  const { insurerNames, questionTexts } = data;
  const groups = useMemo(() => statusGroups(data.rules), [data.rules]);
  const ordered = useMemo(() => rulesInViewOrder(data.rules), [data.rules]);
  const choices = useMemo(() => filterChoices(data.rules), [data.rules]);
  const orderByStatus = useMemo(
    () => new Map(groups.statuses.map((group) => [group.status, group.groups.flatMap((scope) => scope.rules)])),
    [groups],
  );
  const index = useMemo(
    () =>
      new Map(
        data.rules.map((rule) => [rule.ruleId, searchFields(rule, { questionTexts, insurerLabel: (id) => insurerLabel(id, insurerNames) })]),
      ),
    [data.rules, questionTexts, insurerNames],
  );

  const query = searchQuery(state.text);
  const filtered = isFiltered(state);
  const matches = useMemo(() => {
    if (query === null) return null;
    const found = new Map<number, string[]>();
    for (const [ruleId, fields] of index) {
      const places = matchPlaces(fields, query);
      if (places.length > 0) found.set(ruleId, places);
    }
    return found;
  }, [index, query]);

  // The rules that the selectors allow, and that the grouping can show. Grouped by status, a rule with no status
  // is in no group (reading NULL_STATUS), so a note counts it instead.
  const inScope = ordered.filter(
    (item) => passesSelectors(item.rule, state) && !(state.groupBy === "status" && item.rule.caseRecordStatus === null),
  );
  const pool = inScope.filter((item) => passesShow(item.rule, state.show));
  const found = matches === null ? inScope : inScope.filter((item) => matches.has(item.rule.ruleId));
  const shown = found.filter((item) => passesShow(item.rule, state.show));
  const off = found.filter((item) => !item.rule.enabled).length;
  const note = offNote(state, off, filtered);
  const noStatus = groups.noStatus.length;

  const rows: RowProps = { orderByStatus, insurerNames, questionTexts, showRaw: state.showRaw, matches };
  // A new grouping, or a change between filtered and not, starts the groups again with the first group open.
  const mode = `${state.groupBy}-${filtered ? "filtered" : "all"}`;

  let body: ReactNode;
  if (state.groupBy === "status" && !filtered) {
    body = groups.statuses.map((group, position) => (
      <StatusSection key={`${mode}-${group.status}`} group={group} showOff={state.show === "both"} startOpen={position === 0} rows={rows} />
    ));
  } else if (state.groupBy === "status") {
    // Grouped by status, no rule here has a null status.
    body = groupByStatus(shown).map((group, position) => {
      const status = group.status ?? "";
      return (
        <ListGroup
          key={`${mode}-${status}`}
          label={`Status ${status}`}
          title={status}
          name={status}
          rules={group.rules}
          filtered={filtered}
          moreText="at this status"
          startOpen={position === 0}
          rows={rows}
        />
      );
    });
  } else if (state.groupBy === "insurer") {
    body = groupByInsurer(shown).map((group, position) => {
      const label = insurerLabel(group.insurerId, insurerNames);
      return (
        <ListGroup
          key={`${mode}-${group.insurerId}`}
          label={`Insurer ${label}`}
          title={label}
          name={label}
          rules={group.rules}
          filtered={filtered}
          moreText="under this insurer"
          startOpen={position === 0}
          rows={rows}
        />
      );
    });
  } else {
    body = groupByRecordType(shown).map((group, position) => {
      const label = group.recordType ?? "No record type";
      return (
        <ListGroup
          key={`${mode}-${group.recordType ?? ""}`}
          label={`Record type ${label}`}
          title={label}
          name={group.recordType === null ? label : <code>{label}</code>}
          rules={group.rules}
          filtered={filtered}
          moreText="with this record type"
          startOpen={position === 0}
          rows={rows}
        />
      );
    });
  }

  return (
    <>
      <RulesToolbar state={state} onStateChange={onStateChange} choices={choices} insurerNames={insurerNames} />
      {note !== null && (
        <p className="rules-tab__hidden">
          {note}{" "}
          <button
            type="button"
            className="small-button"
            onClick={() => onStateChange({ ...state, show: state.show === "on" ? "both" : "on" })}
          >
            {state.show === "on" ? "Show them" : "Hide them"}
          </button>
        </p>
      )}
      {filtered ? <MatchLine text={state.text} shown={shown} pool={pool.length} /> : <p className="rules-tab__note">{showingNote(state, shown.length)}</p>}
      {state.groupBy === "status" && noStatus > 0 && (
        <p className="rules-tab__note">
          {noStatus === 1 ? "1 rule has no status, so it is in no status group." : `${noStatus} rules have no status, so they are in no status group.`}
        </p>
      )}
      {data.problems.length > 0 && (
        <div className="rules-tab__not-read">
          <span className="source-row__not-read">Not read</span>
          <ul aria-label="Rules not read">
            {data.problems.map((problem, position) => (
              <li key={position}>
                <code>{problemText(problem)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {body}
    </>
  );
}
