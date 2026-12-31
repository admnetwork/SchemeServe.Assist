import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { PricedQuestions } from "../ratings/priced-questions";
import { conditionsOf } from "./cover-shown";
import { shownWhen } from "./shown-when";

// Facts about a question of the pages that a decline, a referral, or a price reads (slice 18). decision-questions.ts has the rule.

// True when an answer itself says that the client wants a cover, such as a limit with no answer for "no cover". A required setting would then
// make each client take the cover. There are two signs: the rating takes the answer as the choice or the sum of a cover, or each answer of
// the list shows another question. A yes/no question has an answer for "no".
export function showsCoverWanted(set: QuestionSet, name: string, field: Question | TableColumn, priced: PricedQuestions): boolean {
  if (parseControlType(field.controlType) === "YesNo") return false;
  if (priced.get(name) === "cover") return true;
  const options = field.options ?? [];
  if (options.length === 0) return false;
  return shownWhen(set).some(({ action, anyOf, name: target }) => {
    if (action !== "show" || target === name) return false;
    const answers = new Set(anyOf.flatMap((tests) => (tests.length === 1 && tests[0]!.question === name && tests[0]!.test === "is" ? [tests[0]!.answer.toLowerCase()] : [])));
    return options.every(({ key, value }) => [key, value].some((one) => typeof one === "string" && answers.has(one.toLowerCase())));
  });
}

// True when only an answer in the same row can show the column. The row of an empty list has no answer, so Core does not check the column there.
export function isShownByRow(set: QuestionSet, name: string, table: Question): boolean {
  return conditionsOf(set, name).some((one) => one.name === name && one.action === "show" && one.anyOf.every((tests) => tests.some(({ question, test }) => question.startsWith(`${table.formName ?? ""}_`) && (test === "is" || test === "more-than"))));
}
