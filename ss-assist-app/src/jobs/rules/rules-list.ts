import { passesSelectors, passesShow, type RulesViewState } from "../../domain/rules/filter";
import { insurerLabel } from "../../domain/rules/insurer-label";
import { matchPlaces, searchFields, searchQuery } from "../../domain/rules/search";
import type { Rule } from "../../domain/rules/types";
import type { RulesData } from "./useRules";

// The rules that the rules view shows for a view state.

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
