import type { EnvironmentName } from "../environments";
import type { Rule } from "../rules/types";

// A safety exception of slice 13 Task 2, for one error of Core. PATCH /rules/{id} saves the parameters of each action as
// parameters of a condition, so they can attach to a condition of an unrelated rule (UpdateParameters in
// SchemeServe.RulesApi/DAL/RulesData.cs, Core request R2, item 5). So on live, Assist does not patch a rule whose
// actions have parameters. The other environments do not change.
// The parser gives an empty list when Core leaves out the actions, so for an empty list Assist cannot tell. It refuses.
// It refuses also when it did not read the rule.
// When Core has the fix on live, remove this file and its two callers: scheme-edit-proposal.ts and rule-step.ts.
export function isRulePatchUnsafe(environment: EnvironmentName, rule: Pick<Rule, "actions"> | undefined): boolean {
  if (environment !== "live") return false;
  return rule === undefined || rule.actions.length === 0 || rule.actions.some((action) => action.parameters.length > 0);
}
