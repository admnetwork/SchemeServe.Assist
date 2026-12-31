import type { RulesViewState } from "../../domain/rules/filter";
import type { RuleCheckId } from "../../domain/rules/view-request";
import type { RulesComparison } from "./request-text";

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
