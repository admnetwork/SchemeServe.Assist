// The search of the rules view. Each rule gives a list of fields, each with the place that it comes from.
// A search is a lower-case substring match, so a search for a form name also finds it inside a formula.
//
// The fields of a rule, in this order:
// - the rule id, the insurer name (or "Any insurer"), the record type, and the status;
// - the summary in words, with the question text that the words show;
// - for each condition Cn: its type, each non-empty parameter value, its operator, its test value, and its words;
// - for each action An: its type, each non-empty parameter value, and its words.
// A parameter whose name starts with "Formula", such as FormulaOne, is "formula text". Parameter names are not searched.
import type { Rule, RuleParameter } from "./types";
import { actionWords, conditionWords, ruleSummary, wordsText, type QuestionTexts, type Words } from "./words";

export type SearchField = { place: string; text: string };

export type SearchNames = {
  questionTexts: QuestionTexts;
  // The insurer selector as the view shows it.
  insurerLabel: (insurerId: number) => string;
};

// The search text, trimmed and in lower case. Null for a blank text, which is no search.
export function searchQuery(text: string): string | null {
  const query = text.trim().toLowerCase();
  return query === "" ? null : query;
}

function field(place: string, text: string | null): SearchField[] {
  return text === null || text.trim() === "" ? [] : [{ place, text: text.toLowerCase() }];
}

function words(place: string, value: Words | null): SearchField[] {
  return value === null ? [] : field(place, wordsText(value));
}

function parameterFields(prefix: string, parameters: readonly RuleParameter[]): SearchField[] {
  return parameters.flatMap((parameter) => {
    const name = parameter.name ?? "with no name";
    const place = name.startsWith("Formula") ? `${prefix}, formula text` : `${prefix}, parameter ${name}`;
    return field(place, parameter.value);
  });
}

export function searchFields(rule: Rule, names: SearchNames): SearchField[] {
  const texts = names.questionTexts;
  return [
    ...field("rule id", String(rule.ruleId)),
    ...field("insurer", names.insurerLabel(rule.insurerId)),
    ...field("record type", rule.caseRecordType),
    ...field("status", rule.caseRecordStatus),
    ...words("summary", ruleSummary(rule, texts)),
    ...rule.conditions.flatMap((condition, index) => {
      const prefix = `condition C${index + 1}`;
      return [
        ...field(`${prefix}, type`, condition.conditionTypeName),
        ...parameterFields(prefix, condition.parameters),
        ...field(`${prefix}, operator`, condition.operator.known ? condition.operator.name : condition.operator.text),
        ...field(`${prefix}, test value`, condition.testValue),
        ...words(`${prefix}, words`, conditionWords(condition, texts)),
      ];
    }),
    ...rule.actions.flatMap((action, index) => {
      const prefix = `action A${index + 1}`;
      return [
        ...field(`${prefix}, type`, action.actionTypeName),
        ...parameterFields(prefix, action.parameters),
        ...words(`${prefix}, words`, actionWords(action, texts)),
      ];
    }),
  ];
}

// The places of the fields that hold the query, once each, in field order. Empty when no field holds it.
export function matchPlaces(fields: readonly SearchField[], query: string): string[] {
  return [...new Set(fields.filter((item) => item.text.includes(query)).map((item) => item.place))];
}
