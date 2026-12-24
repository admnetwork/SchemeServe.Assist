import { isPlain, safeRule } from "../chat/withheld";
import type { Rule, RuleAction, RuleCondition } from "../rules/types";
import { literalsOf } from "./literals";

// The parts of a rule that can hold a password or a key, by the function that the rules tool of the chat uses.
export function heldParts(rule: Rule, choices?: ReadonlySet<string>): { conditions: RuleCondition[]; actions: RuleAction[] } {
  const safe = safeRule(rule, choices);
  return {
    conditions: rule.conditions.filter((_, index) => safe.withheld.has(safe.rule.conditions[index]!)),
    actions: rule.actions.filter((_, index) => safe.withheld.has(safe.rule.actions[index]!)),
  };
}

// The values of the held parts of the rules. A value such as "Yes" or a short number is not a secret (isPlain).
export function heldValues(rules: readonly Rule[], choices?: ReadonlySet<string>): Set<string> {
  const values = rules.flatMap((rule) => {
    const { conditions, actions } = heldParts(rule, choices);
    const names = new Set(["QuestionName", "ColumnName"]);
    const parameters = [...conditions, ...actions].flatMap((item) => item.parameters.flatMap(({ name, value }) => (value === null || names.has(name ?? "") ? [] : [value.trim()])));
    return [...conditions.flatMap(literalsOf), ...parameters];
  });
  return new Set(values.filter((value) => value !== "" && !isPlain(value)));
}
