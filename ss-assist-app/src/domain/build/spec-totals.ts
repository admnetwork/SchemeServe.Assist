import { isNumberControl } from "../ingest/check-mapping";
import { isMultiRow } from "../question-set/control-types";
import type { ChecklistItem } from "./spec-checklist";
import type { BuiltField } from "./spec-compare";
import { withoutItems } from "./spec-place-words";
import { contentWords, plainWords } from "./spec-texts";

// A total of the policy beside the same amount in each item of a table (slice 11 Task 35), such as "Total hull sum insured for all boats". A model can
// add it when the specification only uses the total, for example to refer a case. Nobody needs to type it, because it can be calculated.

const TOTAL_WORDS = ["total", "combined", "overall", "aggregate"];
export const isTotalText = (text: string): boolean => plainWords(text).split(" ").some((word) => TOTAL_WORDS.includes(word));

const subjectOf = (text: string, tableText: string) => new Set([...contentWords(withoutItems(text, tableText))].filter((word) => !TOTAL_WORDS.includes(word)));

// The question of a table whose total the question is, or null. It is null when a question of the specification asks for the total.
export function totalOf({ text, field, table }: BuiltField, all: readonly BuiltField[], items: readonly ChecklistItem[]): { text: string; tableText: string } | null {
  if (table !== null || !isNumberControl(field.controlType) || !isTotalText(text)) return null;
  const part = all.find((one) => {
    if (one.table === null || !isMultiRow(one.table.controlType) || !isNumberControl(one.field.controlType) || isTotalText(one.text)) return false;
    const tableText = one.table.text ?? "";
    const [own, other] = [subjectOf(text, tableText), subjectOf(one.text, tableText)];
    return own.size > 0 && own.size === other.size && [...own].every((word) => other.has(word));
  });
  if (part === undefined) return null;
  const tableText = part.table!.text ?? "";
  const own = subjectOf(text, tableText);
  const isAsked = items.some((item) => {
    const words = `${item.text} ${item.from?.quote ?? ""}`;
    const has = contentWords(words);
    return isTotalText(words) && [...own].every((word) => has.has(word));
  });
  return isAsked ? null : { text: part.text, tableText };
}
