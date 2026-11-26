import { createContext, useContext, type ReactNode } from "react";
import type { RuleWarning } from "../../domain/checks/rules/run-rule-checks";

// The marks that the rule checks put on the rules of the rules view: the count of warnings on each rule,
// and the rule that the person selected from a finding on the Warnings tab or from the trace of the rule test.
// A context keeps them out of the props of each group between the column and the row.

export type RuleMarks = {
  // The count of warnings on each rule, by rule id. A rule with no warning is not in the map.
  warnings: ReadonlyMap<number, number>;
  // The warnings on each rule, by rule id, for the open rule.
  findings: ReadonlyMap<number, readonly RuleWarning[]>;
  // The rule that the person selected from a finding, or null.
  selectedRuleId: number | null;
  // True once for each selection: the row of the selected rule takes the focus only on the first call.
  // So a row that mounts again, for example in a group that opens again, does not take the focus.
  takeFocus: (ruleId: number) => boolean;
  // Opens the Rules tab, selects the rule, and opens it in place. The Warnings tab and the trace of the rule test use it.
  openRule: (ruleId: number) => void;
};

const NO_MARKS: RuleMarks = { warnings: new Map(), findings: new Map(), selectedRuleId: null, takeFocus: () => false, openRule: () => {} };

const RuleMarksContext = createContext<RuleMarks>(NO_MARKS);

export function RuleMarksProvider({ marks, children }: { marks: RuleMarks; children: ReactNode }) {
  return <RuleMarksContext.Provider value={marks}>{children}</RuleMarksContext.Provider>;
}

export function useRuleMarks(): RuleMarks {
  return useContext(RuleMarksContext);
}

// "1 warning", "2 warnings".
export function warningsLabel(count: number): string {
  return `${count} ${count === 1 ? "warning" : "warnings"}`;
}
