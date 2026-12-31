import { isUnnamed } from "../../domain/build/rules/compare";
import type { RuleSource } from "../../domain/build/rules/record";
import type { ReviewItem } from "../../domain/build/rules/review";
import { resultWords } from "../../domain/build/rules/review-signs";
import type { QuestionSet } from "../../domain/question-set/types";
import type { QuestionTexts, Words } from "../../domain/rules/words";

// review.ts gives no words for a trigger that names no endorsement, also after the person chose one. The person chooses the endorsement from its conditions, so the view
// needs them. With no choice, the words start with "Adds endorsement", the identifier, and "when", and here these three become one text.
export function withUnnamedWords(item: ReviewItem, set: QuestionSet, names: QuestionTexts): ReviewItem {
  const { rule, sources, can } = item;
  if (rule === undefined || !(can.endorsement || sources.some((source) => source.isUnnamed && source.isCovered))) return item;
  const wordsOf = (source: RuleSource): (Words | null)[] => {
    if (!isUnnamed(source.result)) return resultWords(source, set, names);
    return resultWords({ ...source, result: { ...source.result, endorsement: "?" } }, set, names).map((words) => words && [{ kind: "text", text: "Adds an endorsement when " }, ...words.slice(3)]);
  };
  const words = can.endorsement ? wordsOf(rule) : item.words;
  return {
    ...item,
    words,
    sources: sources.map((source) => {
      const cover = source.isCovered ? rule.covers.find(({ id }) => id === source.id) : undefined;
      if (cover === undefined) return { ...source, words: source.isCovered ? source.words : words };
      return isUnnamed(cover.result) ? { ...source, words: wordsOf({ ...cover, insurerId: rule.insurerId }) } : source;
    }),
  };
}
