import { isPlain, safeRule, safeTestValue } from "../chat/withheld";
import type { QuestionSet, Rule as SetRule } from "../question-set/types";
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

// The values of the question set that code holds back: the test values and the parameters of the validators and the
// triggers, and the defaults, each beside the name of its question.
function heldOfSet(set: QuestionSet, choices: ReadonlySet<string> = new Set()): string[] {
  const held = (name: string | null, value: string | null | undefined): string[] => {
    if (value == null || safeTestValue(name, value, name !== null && choices.has(name)) === value) return [];
    // A pattern or a list of values holds the value between its marks.
    return [value, ...value.split("|").map((part) => part.replace(/^(?:\(\?\w+\))?[\^(]*|[$)]*$/g, ""))].map((item) => item.trim());
  };
  const ofRule = (rule: SetRule) => [...held(rule.testQuestionName, rule.testValue), ...held(rule.testQuestionName, rule.testParameter)];
  return [
    ...set.pageTriggers.flatMap(({ rules }) => rules.flatMap(ofRule)),
    ...set.questionPages.flatMap((page) => [
      ...page.validators.flatMap(({ rules }) => rules.flatMap(ofRule)),
      ...page.questionTriggers.flatMap(({ rules }) => rules.flatMap(ofRule)),
      ...page.questions.flatMap((question) => [...held(question.formName, question.defaultValue), ...question.columns.flatMap((column) => held(`${question.formName}_${column.formName}`, column.defaultValue))]),
    ]),
  ];
}

// The values of the held parts of the rules and of the question set. A value such as "Yes" or a short number is not a secret (isPlain).
export function heldValues(rules: readonly Rule[], set: QuestionSet, choices?: ReadonlySet<string>): Set<string> {
  const values = rules.flatMap((rule) => {
    const { conditions, actions } = heldParts(rule, choices);
    const names = new Set(["QuestionName", "ColumnName"]);
    const parameters = [...conditions, ...actions].flatMap((item) => item.parameters.flatMap(({ name, value }) => (value === null || names.has(name ?? "") ? [] : [value.trim()])));
    return [...conditions.flatMap(literalsOf), ...parameters];
  });
  return new Set([...values, ...heldOfSet(set, choices)].filter((value) => value !== "" && !isPlain(value)));
}
