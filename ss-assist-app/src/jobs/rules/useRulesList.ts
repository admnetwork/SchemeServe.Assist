import { useMemo } from "react";
import { filterChoices, isFiltered, passesSelectors, passesShow, type RulesViewState } from "../../domain/rules/filter";
import { insurerLabel } from "../../domain/rules/insurer-label";
import { matchPlaces, searchFields, searchQuery } from "../../domain/rules/search";
import { statusGroups } from "../../domain/rules/status-groups";
import { rulesInViewOrder } from "../../domain/rules/view-groups";
import type { RulesData } from "./useRules";

// The rules that the view shows for its state, and the parts for the groups and the notes.
// pool: the rules that the selectors and the Show control allow, before the search. shown: the rules that also match the search.
// off: the switched-off rules that the selectors and the search give, with any Show control.
// matches: the places of the search match of each rule, or null with no search.
export function useRulesList(data: RulesData, state: RulesViewState) {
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
  return { groups, choices, orderByStatus, matches, filtered, pool, shown, off };
}
