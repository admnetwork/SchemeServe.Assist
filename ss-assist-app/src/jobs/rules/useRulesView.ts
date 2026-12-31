import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runRuleChecks, warningCount, warningsByRule, warningsOnRules } from "../../domain/checks/rules/run-rule-checks";
import { DEFAULT_RULES_VIEW_STATE, revealRule, type RulesViewState } from "../../domain/rules/filter";
import type { RulesComparison } from "./request-text";
import type { RulesAction } from "./rules-action";
import { ruleMatchesSearch } from "./rules-list";
import type { RulesData } from "./useRules";

// The state of the rules view: the open tab, the search and the filters, the selected rule, the comparison, and the rule
// checks. It applies each action of a request in words. A view gives the layout and moves the focus.

export type RulesTabId = "rules" | "warnings" | "test";

type RulesViewOptions = { data: RulesData; action?: RulesAction; onActionDone?: (seq: number) => void };

export function useRulesView({ data, action, onActionDone }: RulesViewOptions) {
  const [tab, setTab] = useState<RulesTabId>("rules");
  // One plain object for the search, the grouping, the filters, and the raw form. React state only.
  const [view, setView] = useState<RulesViewState>(DEFAULT_RULES_VIEW_STATE);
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
  const [focusCheck, setFocusCheck] = useState<{ id: string; seq: number } | undefined>(undefined);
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
  // A click on a tab ends the selection, so the old rule does not open again or take the focus.
  const openTab = (id: RulesTabId) => {
    setSelectedRuleId(null);
    setFocusCheck(undefined);
    setTab(id);
  };
  const closeComparison = () => setComparison(null);

  return { tab, openTab, view, changeView, rulesMount, results, warnings, marks, focusCheck, comparison: shownComparison, closeComparison };
}
