import type { QuestionSet } from "../../question-set/types";
import type { CoverNeed } from "../ratings/priced-questions";
import { recordsOf, type ConditionsOfSection } from "../spec-conditions";
import { shownWhen } from "./shown-when";

// How a question that the price of a cover needs can be required only for a client who takes the cover (slice 18). Core does not check a hidden
// question, so the condition of the question must need the cover.
//
// - shown: the build has such a condition.
// - add: the question has no condition, and it is the sum insured of the cover. Code can give it the condition of the cover.
// - none: a client without the cover sees the question too.
export type CoverGate = { kind: "shown" | "none" } | { kind: "add"; section: ConditionsOfSection };

const NONE: CoverGate = { kind: "none" };

export function coverGate(set: QuestionSet, name: string, { covers, isSum }: Pick<CoverNeed, "covers" | "isSum">): CoverGate {
  const all = shownWhen(set);
  // The question, its table, and its page. A condition of one of them hides the question.
  const holdersOf = (question: string) =>
    set.questionPages.flatMap((page) =>
      page.questions.flatMap(({ formName, columns }) => {
        if (formName === question) return [question, page.questionPageId ?? ""];
        return columns.some((column) => `${formName ?? ""}_${column.formName ?? ""}` === question) ? [question, formName ?? "", page.questionPageId ?? ""] : [];
      }),
    );
  const conditionsOf = (question: string) => {
    const holders = holdersOf(question);
    return all.filter((one) => holders.includes(one.name));
  };
  // A tick box holds "checked", and shownWhen says "ticked".
  const takes = (question: string, answer: string) => covers.some((one) => one.question === question && (one.answer === "checked" ? "ticked" : one.answer).toLowerCase() === answer.toLowerCase());
  const own = conditionsOf(name);
  if (own.some(({ action, anyOf }) => action === "show" && anyOf.every((tests) => tests.some(({ question, test, answer }) => test === "is" && takes(question, answer))))) return { kind: "shown" };
  if (!isSum || own.some((one) => one.name === name)) return NONE;
  // A question of a later page would send the broker back.
  const pageOf = (question: string) => set.questionPages.findIndex(({ questionPageId }) => questionPageId !== null && holdersOf(question).includes(questionPageId));
  if (covers.some(({ question }) => pageOf(question) === -1 || pageOf(question) > pageOf(name))) return NONE;
  // The question of the cover must not wait for the sum.
  const seen = new Set<string>();
  const open = covers.map(({ question }) => question);
  for (let question = open.pop(); question !== undefined; question = open.pop()) {
    if (question === name) return NONE;
    if (seen.has(question)) continue;
    seen.add(question);
    open.push(...conditionsOf(question).flatMap(({ anyOf }) => anyOf.flat().map((one) => one.question)));
  }
  const section: ConditionsOfSection = { sectionId: "cover", conditions: covers.map(({ question, answer }) => ({ target: name, hasTarget: true, required: true, question, test: "is", answers: [answer] })) };
  return recordsOf(set, [section]).every(({ state }) => state === "built") ? { kind: "add", section } : NONE;
}
