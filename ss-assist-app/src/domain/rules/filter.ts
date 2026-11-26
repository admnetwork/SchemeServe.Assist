// The view state of the rules view, and the filters that it sets.
// RulesViewState is one plain object with JSON values only. The controls of the view set it, and a later task
// sets it from a request in words. It stays in React state. Nothing writes it to browser storage.
import { compareStatus } from "./status-groups";
import type { Rule } from "./types";

export const GROUP_BY_VALUES = ["status", "insurer", "recordType"] as const;
export type GroupBy = (typeof GROUP_BY_VALUES)[number];

// "on": the switched-on rules only. "off": the switched-off rules only. "both": all rules.
export const SHOW_VALUES = ["on", "off", "both"] as const;
export type Show = (typeof SHOW_VALUES)[number];

export type RulesViewState = {
  // The search text. A blank text is no search.
  text: string;
  groupBy: GroupBy;
  show: Show;
  // The insurer scope filter. Null is all scopes. 0 is any insurer (reading ANY_INSURER).
  insurer: number | null;
  // The record type filter, with the exact case. Null is all record types.
  recordType: string | null;
  // The status filter, with the exact case. Null is all statuses.
  status: string | null;
  // When true, each row also shows the raw form of each condition and action.
  showRaw: boolean;
};

export const DEFAULT_RULES_VIEW_STATE: Readonly<RulesViewState> = {
  text: "",
  groupBy: "status",
  show: "on",
  insurer: null,
  recordType: null,
  status: null,
  showRaw: false,
};

// True when the view shows only some of the rules: a search, a selector filter, or the switched-off rules only.
// The view then shows every match, with no "N more". The grouping, Both, and the raw form are not filters.
export function isFiltered(state: RulesViewState): boolean {
  return state.text.trim() !== "" || state.insurer !== null || state.recordType !== null || state.status !== null || state.show === "off";
}

// The selector filters only: insurer scope, record type, and status.
// A rule with a null record type or status passes only when that filter is null.
export function passesSelectors(rule: Rule, state: RulesViewState): boolean {
  if (state.insurer !== null && rule.insurerId !== state.insurer) return false;
  if (state.recordType !== null && rule.caseRecordType !== state.recordType) return false;
  if (state.status !== null && rule.caseRecordStatus !== state.status) return false;
  return true;
}

export function passesShow(rule: Rule, show: Show): boolean {
  if (show === "on") return rule.enabled;
  if (show === "off") return !rule.enabled;
  return true;
}

// The selector filters and the Show control. The search is in search.ts.
export function passesFilters(rule: Rule, state: RulesViewState): boolean {
  return passesSelectors(rule, state) && passesShow(rule, state.show);
}

// The values that the filters offer: the values in use, with no null.
export type FilterChoices = {
  // Any insurer (0) first, then the named insurers by id.
  insurers: number[];
  // "All" first, then the other record types by name.
  recordTypes: string[];
  // In the display order of the status groups.
  statuses: string[];
};

function byName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function filterChoices(rules: readonly Rule[]): FilterChoices {
  const insurers = [...new Set(rules.map((rule) => rule.insurerId))].sort((a, b) => a - b);
  const recordTypes = [...new Set(rules.flatMap((rule) => (rule.caseRecordType === null ? [] : [rule.caseRecordType])))].sort(
    (a, b) => Number(b === "All") - Number(a === "All") || byName(a, b),
  );
  const statuses = [...new Set(rules.flatMap((rule) => (rule.caseRecordStatus === null ? [] : [rule.caseRecordStatus])))].sort(compareStatus);
  return { insurers, recordTypes, statuses };
}

// The view state that shows a rule that the person selected, for example from a finding on the Warnings tab.
// It changes only the parts of the state that hide the rule: it clears the search when the rule does not match it,
// clears each selector filter that the rule fails, and sets Both when the Show control hides the rule.
// Grouped by status, a rule with no status is in no group (reading NULL_STATUS), so it sets the grouping by insurer.
// Otherwise the grouping does not change. The raw form does not change.
export function revealRule(state: RulesViewState, rule: Rule, matchesSearch: boolean): RulesViewState {
  return {
    ...state,
    text: matchesSearch ? state.text : "",
    insurer: state.insurer === null || state.insurer === rule.insurerId ? state.insurer : null,
    recordType: state.recordType === null || state.recordType === rule.caseRecordType ? state.recordType : null,
    status: state.status === null || state.status === rule.caseRecordStatus ? state.status : null,
    show: passesShow(rule, state.show) ? state.show : "both",
    groupBy: state.groupBy === "status" && rule.caseRecordStatus === null ? "insurer" : state.groupBy,
  };
}
