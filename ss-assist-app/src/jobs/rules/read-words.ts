import type { ConditionRead } from "../../domain/rule-test/conditions";
import type { SetAnswer } from "../../domain/rule-test/run";
import { valueText } from "../../domain/formula/evaluate";
import { quoteStopsMatch } from "../../domain/rule-test/test-value";
import { readDateLimit } from "../../domain/rules/date-limit";
import { formulaWords } from "../../domain/rules/formula-words";
import type { RuleCondition, RuleOperator } from "../../domain/rules/types";
import { comparisonWords, conditionSubject, type QuestionTexts, type WordPart, type Words } from "../../domain/rules/words";

// The case value that a condition read, in the record style of artboard R06:
// "The answer to “Buildings sum insured” is 620000, which is not over 1,000,000."
// The words come from fixed templates. The value is a "case" part, which the UI shows in mono.
// The words stay in the trace only: never in storage, a Source record, or the conversation.

// A multi-row condition lists the rows that decided it, up to this count. With more rows, the words give a count.
export const ROWS_LISTED = 5;

const text = (value: string): WordPart => ({ kind: "text", text: value });
const caseValue = (value: string): WordPart => ({ kind: "case", text: value });

// Reading CONDITION_EMPTY_ANSWER. The compare of an empty answer is not clear from its words, so the trace says the reason.
const EMPTY_IS_LESS = " SchemeServe reads an empty answer as less than any value.";
// Reading CONDITION_TEST_VALUE. The answer and the test value look the same, so the trace says why they do not match.
const QUOTE_CHANGES = `SchemeServe changes ' to " in a test value before it compares, so this test value does not match the same answer. `;
const ORDERED: readonly string[] = ["Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] satisfies RuleOperator[];
const isEmptyLess = (condition: RuleCondition) => condition.operator.known && ORDERED.includes(condition.operator.name) && (condition.testValue ?? "") !== "";

const question = (name: string, names: QuestionTexts): WordPart => {
  const found = names.get(name);
  return found === undefined ? { kind: "name", text: name } : { kind: "question", text: found };
};

const valueOf = (value: string): WordPart => (value === "" ? text("empty") : caseValue(value));

const sentence = (words: Words): Words => {
  const [first, ...rest] = words;
  return first?.kind === "text" ? [text(first.text.charAt(0).toUpperCase() + first.text.slice(1)), ...rest] : words;
};

// Row RT4 of slice 19: each value that the formula read, such as "The answer to “Buildings sum insured” is 620000 and the
// answer to “Flat roof?” is No." A formula that does not give true or false also has its result.
function formulaReadWords(read: Extract<ConditionRead, { kind: "formula" }>, names: QuestionTexts): Words {
  const items = read.reads.map(({ node, value }): Words => {
    if (node.kind === "has-endorsement") return [text(`the case ${value.kind === "boolean" && value.value ? "has" : "does not have"} endorsement `), caseValue(node.identifier)];
    const bare: Words = node.kind === "reference" && "name" in node.reference ? [text("the answer to "), question(node.reference.name, names)] : [text("the value")];
    return [...(formulaWords(node, names) ?? bare), text(" is "), valueOf(valueText(value))];
  });
  const joined = items.flatMap((item, index) => [...(index === 0 ? [] : [text(index === items.length - 1 ? " and " : ", ")]), ...item]);
  const result: Words = read.value === "true" || read.value === "false" ? [] : [text("The formula gives "), caseValue(read.value), text(".")];
  if (items.length === 0) return result.length > 0 ? result : [text("The formula reads no value.")];
  return [...sentence(joined), text(result.length > 0 ? ". " : "."), ...result];
}

// What a Set Answer of a rule changed (row RT5 of slice 19). It says what the values are, and not what a later rule does with them.
export function changeWords({ questionName, before, after }: SetAnswer, names: QuestionTexts): Words {
  const subject = question(questionName, names);
  const to: Words = [text(" to "), valueOf(after ?? "")];
  if (before === undefined) return [text("Sets "), subject, ...to, text(". Assist does not know the value before.")];
  if (before === after) return [text("Sets "), subject, ...to, text(". It had this value before.")];
  return [text("Changes "), subject, text(" from "), valueOf(before ?? ""), ...to, text(".")];
}

// A rule that changed an answer to a value that Assist does not know, such as a value from a lookup.
export const unknownChangeWords = (questionName: string, names: QuestionTexts): Words => [text("Changes "), question(questionName, names), text(". Assist does not know the new value.")];

export function readWords(condition: RuleCondition, outcome: "true" | "false", read: ConditionRead, names: QuestionTexts): Words {
  // For a condition that is false, the phrase says what the value is not.
  // The formula of an age is not for a person, so its phrase stays out.
  const phrase = readDateLimit(condition.testValue) === null ? comparisonWords(condition, outcome === "false") : null;
  if (read.kind === "formula") return formulaReadWords(read, names);
  if (read.kind === "rows") {
    if (read.total === 0) {
      const table = condition.parameters.find((item) => item.name === "QuestionName")?.value?.trim() ?? "the table";
      return [text(`The case has no rows in ${table}, so the condition is false.`)];
    }
    const leftOut = read.leftOut ?? 0;
    // A condition by ColumnIndex stops at the first row with no answer. Reading COLUMN_INDEX.
    const stops = condition.conditionTypeName === "Get Table Column" || condition.conditionTypeName === "Get Multipage";
    const why = stops ? "because it stops at the first row with no answer" : `because ${leftOut === 1 ? "it has" : "they have"} no answer`;
    if (leftOut === read.total) {
      const table = condition.parameters.find((item) => item.name === "QuestionName")?.value?.trim() ?? "the table";
      return [text(stops ? `The first row of ${table} has no answer, so the condition reads no row and is false.` : `No row of ${table} has an answer to read, so the condition is false.`)];
    }
    const deleted = read.deleted ?? 0;
    const empty = read.rows.filter(({ value }) => value === "").length;
    const emptyRows = read.rows.length > ROWS_LISTED && empty > 0 ? ` In ${empty} of these rows, the answer is empty.` : "";
    const end = text(
      `.${emptyRows}${empty > 0 && isEmptyLess(condition) ? EMPTY_IS_LESS : ""}${leftOut === 0 ? "" : ` The condition does not read ${leftOut} ${leftOut === 1 ? "row" : "rows"}, ${why}.`}${deleted === 0 ? "" : ` The table also has ${deleted} deleted ${deleted === 1 ? "row, and Assist does not know its answers" : "rows, and Assist does not know their answers"}.`}`,
    );
    const lead = read.rows.some(({ value }) => quoteStopsMatch(condition, value)) ? QUOTE_CHANGES : "";
    const head = text(`${lead}In ${read.rows.length} of ${read.total} ${read.total === 1 ? "row" : "rows"}, the value`);
    const tail: Words = phrase ?? [text(` makes the condition ${outcome}`)];
    if (read.rows.length > ROWS_LISTED) return [head, ...tail, end];
    const rows = read.rows.flatMap(({ row, value }, index) => [text(`${index > 0 ? ", " : ""}row ${row} is `), value === "" ? text("empty") : caseValue(value)]);
    return [head, ...tail, text(": "), ...rows, end];
  }
  const value = String(read.value);
  // Reading CONDITION_EMPTY_ANSWER: a missing answer reads as an empty text. A fixed word names it.
  const shown = value === "" ? text("empty") : caseValue(value);
  const subject = conditionSubject(condition, names);
  const end = text(value === "" && isEmptyLess(condition) ? `.${EMPTY_IS_LESS}` : ".");
  // The reason comes first: "is O'Brien, which is not O'Brien" is hard to read.
  if (subject !== null && quoteStopsMatch(condition, value)) return [text(QUOTE_CHANGES), ...subject, text(" is "), shown, end];
  // With no phrase for the comparison, the words give the outcome.
  const so = text(`, so the condition is ${outcome}`);
  if (subject === null) return [text("The value read is "), shown, so, end];
  if (phrase === null) return [...subject, text(" is "), shown, so, end];
  // The value of a true Equal_To says all of it.
  if (outcome === "true" && condition.operator.known && condition.operator.name === "Equal_To") return [...subject, text(" is "), shown, end];
  return [...subject, text(" is "), shown, text(", which"), ...phrase, end];
}
