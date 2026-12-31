import type { ConditionRead } from "../../domain/rule-test/conditions";
import { readDateLimit } from "../../domain/rules/date-limit";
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
const ORDERED: readonly string[] = ["Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] satisfies RuleOperator[];
const isEmptyLess = (condition: RuleCondition) => condition.operator.known && ORDERED.includes(condition.operator.name) && (condition.testValue ?? "") !== "";

export function readWords(condition: RuleCondition, outcome: "true" | "false", read: ConditionRead, names: QuestionTexts): Words {
  // For a condition that is false, the phrase says what the value is not.
  // The formula of an age is not for a person, so its phrase stays out.
  const phrase = readDateLimit(condition.testValue) === null ? comparisonWords(condition, outcome === "false") : null;
  if (read.kind === "formula") return [text("The formula gives "), caseValue(read.value), text(".")];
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
    const head = text(`In ${read.rows.length} of ${read.total} ${read.total === 1 ? "row" : "rows"}, the value`);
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
  if (subject === null) return [text("The value read is "), shown, end];
  if (phrase === null) return [...subject, text(" is "), shown, end];
  return [...subject, text(" is "), shown, text(", which"), ...phrase, end];
}
