import type { QuestionSet } from "../../domain/question-set/types";
import { FIELD_LABELS, findPage, OTHER_VALUE, PAGE_FIELD_LABELS, pageName, plainOf, plainValue, questionName, RISK_GROUP_FIELD_LABELS } from "./plain-values";

// The read-back rows of part 4 in plain words, for the view with Debug off. Debug shows the paths and the raw values.

// A value of a read-back row in plain words. A list or an object shows only with Debug.
export function plainCell(value: unknown): string {
  if (value === undefined) return "Not set";
  const text = plainValue(value);
  return text === OTHER_VALUE ? "A value that Debug shows" : text;
}

// The field of a read-back row in plain words: the page name, the question, and the field label.
// The row holds the diff path as text, as displayOf in src/domain/change/diff.ts writes it: "Page1 / ShopName / text"
// or "Page1 / ShopType / options[Retail] / value". Form names and page ids hold no white space, so " / " splits it.
// A column: "Page1 / StockItems / columns[Description] / controlType". A column form name can hold white space, because
// the read can take the column text as its form name, so a regular expression reads the column part.
// A field that has no plain label shows as "Another setting". Debug shows the path.
export function readBackFieldLabel(display: string, set: QuestionSet): string {
  // A risk group: "riskGroups[Main] / defaultInsurer", as displayOf writes it. A risk group name can hold white space.
  const group = /^riskGroups\[(.*)\](?: \/ (.+))?$/.exec(display);
  if (group) {
    const field = group[2];
    const label = field === undefined ? "The whole risk group" : (RISK_GROUP_FIELD_LABELS[field] ?? "Another setting");
    return `Risk group ${group[1]} / ${label}`;
  }
  const parts = display.split(" / ");
  if (parts.length === 1) {
    // Fixed text, such as the row for a response that Assist cannot read, has white space. A field name has none.
    if (/\s/.test(display)) return display;
    if (display === "riskGroupOrder") return "The order of the risk groups";
    return display === "order" ? "The order of the pages" : "A setting of the question set";
  }
  const [pageId, second, third, fourth] = parts;
  const page = findPage(set, pageId);
  const out = [pageName(page, set.questionPages)];
  const question = page?.questions.find((item) => item.formName === second);
  if (parts.length === 2) {
    // A page field, or a whole question. A question that the set does not hold is new, so it shows its form name.
    if (question) out.push(questionName(question, second));
    else if (second === "order") out.push("The order of the questions");
    else out.push(PAGE_FIELD_LABELS[second] ?? `The question ${second}`);
    return out.join(" / ");
  }
  out.push(question ? questionName(question, second) : second);
  const column = /^columns\[(.*)\](?: \/ (.+))?$/.exec(parts.slice(2).join(" / "));
  if (column) {
    // displayOf writes "null" for a column with no form name.
    out.push(column[1] === "null" ? "Column with no form name" : `Column ${column[1]}`);
    const field = column[2];
    if (field !== undefined) out.push(field === "text" ? "Text" : (FIELD_LABELS[field] ?? "Another setting"));
    return out.join(" / ");
  }
  if (third === "columnOrder") return [...out, "The order of the columns"].join(" / ");
  const option = /^options\[(.*)\]$/.exec(third);
  if (option) {
    const found = question?.options?.find((item) => item.key === option[1]);
    out.push(`Option ${plainOf(found?.value) || option[1]}`);
    if (fourth !== undefined) out.push(fourth === "value" ? "Value" : "Another setting");
  } else {
    out.push(FIELD_LABELS[third] ?? (third === "order" ? "The order of the options" : "Another setting"));
  }
  return out.join(" / ");
}
