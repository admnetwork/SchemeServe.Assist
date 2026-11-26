import type { ConditionRead } from "../../domain/rule-test/conditions";
import type { RuleCondition } from "../../domain/rules/types";
import { comparisonWords, conditionSubject, type QuestionTexts, type WordPart, type Words } from "../../domain/rules/words";

// The case value that a condition read, in the record style of artboard R06:
// "The answer to “Buildings sum insured” is 620000, which is not over 1000000."
// The words come from fixed templates. The value is a "case" part, which the UI shows in mono.
// The words stay in the trace only: never in storage, a Source record, or the conversation.

// A multi-row condition lists the rows that decided it, up to this count. With more rows, the words give a count.
export const ROWS_LISTED = 5;

const text = (value: string): WordPart => ({ kind: "text", text: value });
const caseValue = (value: string): WordPart => ({ kind: "case", text: value });

export function readWords(condition: RuleCondition, outcome: "true" | "false", read: ConditionRead, names: QuestionTexts): Words {
  // For a condition that is false, the phrase says what the value is not.
  const phrase = comparisonWords(condition, outcome === "false");
  if (read.kind === "formula") return [text("The formula gives "), caseValue(read.value), text(".")];
  if (read.kind === "rows") {
    if (read.total === 0) {
      const table = condition.parameters.find((item) => item.name === "QuestionName")?.value?.trim() ?? "the table";
      return [text(`The case has no rows in ${table}, so the condition is false.`)];
    }
    const head = text(`In ${read.rows.length} of ${read.total} ${read.total === 1 ? "row" : "rows"}, the value`);
    const tail: Words = phrase ?? [text(` makes the condition ${outcome}`)];
    if (read.rows.length > ROWS_LISTED) return [head, ...tail, text(".")];
    const rows = read.rows.flatMap(({ row, value }, index) => [text(`${index > 0 ? ", " : ""}row ${row} is `), caseValue(value)]);
    return [head, ...tail, text(": "), ...rows, text(".")];
  }
  const value = String(read.value);
  // Reading CONDITION_EMPTY_ANSWER: a missing answer reads as an empty text. A fixed word names it.
  const shown = value === "" ? text("empty") : caseValue(value);
  const subject = conditionSubject(condition, names);
  if (subject === null || phrase === null) return [text("The value read is "), shown, text(".")];
  return [...subject, text(" is "), shown, text(", which"), ...phrase, text(".")];
}
