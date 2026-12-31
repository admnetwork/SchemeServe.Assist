import type { SchemeRules } from "../chat/tool";
import { isPlain, safeAnswer, safeRule, safeTestValue } from "../chat/withheld";
import { upper } from "../ingest/rule-match";
import { parseControlType } from "../question-set/control-types";
import type { QuestionSet, Rule as SetRule } from "../question-set/types";
import type { Rule, RuleAction, RuleCondition } from "../rules/types";
import { literalsOf } from "./literals";
import { passwordNames } from "./passwords";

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

// The held values from this length on count at each place of a text. A shorter one, such as "POST", is in many normal words,
// so it counts as a whole word only. One character is no secret.
const LONG_VALUE = 6;

function holdsOne(values: readonly string[]): (text: string) => boolean {
  const long = values.filter((value) => value.length >= LONG_VALUE).map(upper);
  const short = values.filter((value) => value.length > 1 && value.length < LONG_VALUE).map((value) => upper(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const words = short.length === 0 ? null : new RegExp(`(?<![\\p{L}\\p{N}])(?:${short.join("|")})(?![\\p{L}\\p{N}])`, "u");
  return (text) => long.some((value) => upper(text).includes(value)) || (words !== null && words.test(upper(text)));
}

// The folded names of the hidden questions and columns that have a default.
function hiddenDefaults(set: QuestionSet): Set<string> {
  const nameOf = (item: { controlType: string | null; defaultValue?: string | null }, name: string) => (parseControlType(item.controlType) === "Hidden" && item.defaultValue ? [upper(name)] : []);
  return new Set(set.questionPages.flatMap(({ questions }) => questions.flatMap((question) => [...nameOf(question, question.formName ?? ""), ...question.columns.flatMap((column) => nameOf(column, `${question.formName}_${column.formName}`))])));
}

// What the model can get of the answers of a set. shown gives the answer, with a mark in the place of each secret that code
// finds, or null when the whole answer stays back.
export function answerGuard({ rules, set }: { rules: Pick<SchemeRules, "rules" | "choiceQuestions" | "questionTexts">; set: QuestionSet }) {
  const isHeldText = holdsOne([...heldValues(rules.rules, set, rules.choiceQuestions)]);
  // A person never types the answer of a hidden question, so its default can be a value of the scheme only.
  const hidden = hiddenDefaults(set);
  const isPassword = passwordNames(set);
  const shown = (questionName: string, value: string): string | null => {
    if (isPassword(questionName)) return null;
    const name = questionName.replace(/_Row#\d+$/, "");
    const isChoice = rules.choiceQuestions?.has(name) ?? false;
    if ((value !== "" && hidden.has(upper(name))) || isHeldText(value) || safeTestValue(name, value, isChoice) !== value) return null;
    return safeAnswer(questionName, rules.questionTexts.get(name) ?? null, value, isChoice);
  };
  return { isHeldText, shown };
}
