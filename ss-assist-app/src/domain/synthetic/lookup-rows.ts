import { isPlain, namesQuestion } from "../chat/withheld";
import { lex } from "../formula/lexer";
import { upper } from "../ingest/rule-match";
import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "../rules/types";
import { LOOKUP_TYPES } from "./values";

// The places of a made answer set that hold a row of a data lookup (slice 13 Task 49). With "Hide personal data", the chat must
// give none of them. The generator takes the answer of a lookup question from the real options, because SchemeServe refuses
// each other value.

const HELD = "withheld";
const fold = (text: string) => upper(text.replace(/\s+/gu, " ").trim());
const isWordSign = (sign: string | undefined) => sign !== undefined && /[\p{L}\p{N}]/u.test(sign);

// True when a text has an option as whole words. An option such as "Yes" or "12" is in many normal texts and does not count.
// The options are in a set by their text, and code tries only the lengths that exist, so a long list takes no more time.
function optionFinder(lookups: ReadonlyMap<string, readonly string[]>): (text: string) => boolean {
  const options = new Set([...lookups.values()].flatMap((list) => list.filter((option) => !isPlain(option)).map(fold)));
  const lengths = [...new Set([...options].map((option) => option.length))].sort((a, b) => a - b);
  return (raw) => {
    const text = fold(raw);
    for (let start = 0; start < text.length; start += 1) {
      if (isWordSign(text[start - 1]) && isWordSign(text[start])) continue;
      for (const length of lengths) {
        const end = start + length;
        if (end > text.length) break;
        if (!(isWordSign(text[end - 1]) && isWordSign(text[end])) && options.has(text.slice(start, end))) return true;
      }
    }
    return false;
  };
}

// isRow is true for the answer of a lookup question, and of a question that a validator checks against a lookup. Each other
// question with no options of its own can also get an option, from a rule. The options of a drop-down are in the question set, so they are no rows.
export function lookupRows(set: QuestionSet, lookups: ReadonlyMap<string, readonly string[]>) {
  const fromLookup = new Set<string>();
  const hasOptions = new Set<string>();
  // The answer of a question that a validator checks against a lookup is a row, also when it is a short number. A validator can name
  // only the column of a table.
  const checked = set.questionPages.flatMap(({ validators }) => validators.flatMap(({ rules }) => rules.flatMap((rule) => (rule.testValueType === "Lookup" && rule.testQuestionName ? [upper(rule.testQuestionName)] : []))));
  const isChecked = (name: string) => checked.some((item) => name === item || name.endsWith(`_${item}`));
  const read = (name: string, item: { controlType: string | null; fileLookup?: string | null; options?: readonly unknown[] | null }) => {
    const type = parseControlType(item.controlType);
    if ((type !== null && LOOKUP_TYPES.includes(type)) || item.fileLookup || isChecked(upper(name))) fromLookup.add(upper(name));
    else if ((item.options ?? []).length > 0) hasOptions.add(upper(name));
  };
  for (const { questions } of set.questionPages) {
    for (const question of questions) {
      read(question.formName ?? "", question);
      for (const column of question.columns) read(`${question.formName}_${column.formName}`, column);
    }
  }
  const holdsOption = optionFinder(lookups);
  const isRow = (questionName: string, value: string): boolean => {
    const name = upper(questionName.replace(/_Row#\d+$/, ""));
    return fromLookup.has(name) || (!hasOptions.has(name) && holdsOption(value));
  };

  const rowNames = [...fromLookup].filter((name) => name !== "");
  // The name of a reference can have a suffix, such as Trade_Value or Stock_Row#1_Goods_Value.
  const readsRow = (reference: string): boolean => {
    const name = upper(reference.trim().replace(/_Row#\d+/i, ""));
    return rowNames.some((item) => name === item || name.startsWith(`${item}_`));
  };
  // True when the parameters name such a question or column. The place of a column by its index can be any column of the table.
  const namesRow = (parameters: readonly RuleParameter[]): boolean => {
    const valueOf = (name: string) => parameters.find((parameter) => parameter.name === name)?.value?.trim() || null;
    const question = valueOf("QuestionName");
    if (question === null) return false;
    const column = valueOf("ColumnName");
    return readsRow(question) || (column !== null && readsRow(`${question}_${column}`)) || (valueOf("ColumnIndex") !== null && rowNames.some((name) => name.startsWith(`${upper(question)}_`)));
  };
  // Code cannot read each formula. One of those counts when it has the name of such a question.
  const readsFormulaRow = (formula: string): boolean => {
    const read = lex(formula);
    return read.ok ? read.tokens.some((token) => token.kind === "reference" && readsRow(token.text)) : rowNames.some((name) => upper(formula).includes(name));
  };
  // The formula with a mark in place of each value, when it reads such a question. Code holds back all of a formula that it cannot read.
  const maskedFormula = (formula: string): string => {
    if (!readsFormulaRow(formula)) return formula;
    const read = lex(formula);
    if (!read.ok) return HELD;
    let safe = "";
    let end = 0;
    for (const token of read.tokens) {
      if (token.kind !== "text" && token.kind !== "number" && token.kind !== "date") continue;
      const length = token.kind === "text" ? token.value.length + 2 : token.kind === "date" ? token.text.length + 2 : token.text.length;
      safe += `${formula.slice(end, token.position)}"${HELD}"`;
      end = token.position + length;
    }
    return safe + formula.slice(end);
  };
  const isFilled = (value: string | null): value is string => value !== null && value.trim() !== "";
  const masked = (parameters: readonly RuleParameter[], holdsAll: boolean): RuleParameter[] =>
    parameters.map((parameter) => {
      if (!isFilled(parameter.value) || namesQuestion(parameter)) return parameter;
      return { ...parameter, value: holdsAll ? HELD : /^formula/i.test(parameter.name ?? "") ? maskedFormula(parameter.value) : parameter.value };
    });
  const maskedCondition = (condition: RuleCondition): RuleCondition => {
    // The count of the rows is not an answer from a lookup.
    const isNamed = condition.conditionTypeName !== "Table Row Count" && namesRow(condition.parameters);
    const readsFormula = condition.parameters.some(({ name, value }) => /^formula/i.test(name ?? "") && isFilled(value) && readsFormulaRow(value));
    // With a formula, true or false says only which result counts.
    const holdsTest = isFilled(condition.testValue) && (isNamed || (readsFormula && !/^\s*(?:true|false)\s*$/i.test(condition.testValue)));
    return { ...condition, parameters: masked(condition.parameters, isNamed), testValue: holdsTest ? HELD : condition.testValue };
  };
  const maskedAction = (action: RuleAction): RuleAction => ({ ...action, parameters: masked(action.parameters, (action.actionTypeName ?? "").startsWith("Set Answer") && namesRow(action.parameters)) });
  // The rule with a mark in place of each value that it compares with such an answer, or that it sets as such an answer. It counts
  // each value, also "Yes" and a short number, because a rule that fires tells the model that the answer has the value.
  const maskedRule = (rule: Rule): Rule => ({ ...rule, conditions: rule.conditions.map(maskedCondition), actions: rule.actions.map(maskedAction) });
  return { isRow, holdsOption, maskedRule };
}
