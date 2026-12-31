import type { QuestionSet } from "../../question-set/types";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, type RatedQuestion } from "./questions";
import type { GivenItem } from "./reply";

// A fixed price for each thing, such as "£15 for each horse" (slice 12 Part B Task 24). SchemeServe can multiply the amount by the answer of
// a number question of the policy (F34).

export const isThingOf = (thing: string, question: string, set: QuestionSet): boolean => {
  const words = new Set(stemsOf(`${questionWords(set).textOf(question)} ${question.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ")}`));
  return contentWords(thing).length > 0 && stemsOf(thing).every((word) => words.has(word));
};

// The item without its number question, and that question. The number must change no cell, so it can only be what the amount is for. things:
// what the text gives the price for each of. Each one must be the thing that the question counts.
export function countedOf(given: GivenItem, things: readonly string[], set: QuestionSet, questions: ReadonlyMap<string, RatedQuestion>): { given: GivenItem; each: string } | undefined {
  if (given.basis !== "flat-premium" || things.length === 0) return undefined;
  const isAny = (index: number) => given.cells.every(({ when }) => when[index]?.answers === null && when[index].from === null && when[index].to === null);
  const found = given.factors.flatMap(({ question }, index) => {
    const asked = question === null ? undefined : questions.get(question);
    return asked?.controlType === "Number" && asked.table === undefined && isAny(index) ? [{ index, each: asked.name }] : [];
  });
  const [one, ...others] = found;
  if (one === undefined || others.length > 0 || !things.every((thing) => isThingOf(thing, one.each, set))) return undefined;
  const without = <T>(list: readonly T[]) => list.filter((_, index) => index !== one.index);
  return { given: { ...given, factors: without(given.factors), cells: given.cells.map((cell) => ({ ...cell, when: without(cell.when) })) }, each: one.each };
}
