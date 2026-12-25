import { isPlain } from "../chat/withheld";
import { upper } from "../ingest/rule-match";
import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { LOOKUP_TYPES } from "./values";

// The places of a made answer set that hold a row of a data lookup (slice 13 Task 49). With "Hide personal data", the chat must
// give none of them. The generator takes the answer of a lookup question from the real options, because SchemeServe refuses
// each other value.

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
  return { isRow, holdsOption };
}
