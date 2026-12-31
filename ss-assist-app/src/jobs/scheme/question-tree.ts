import { buildNameIndex } from "../../domain/question-set/names";
import { buildRowFacts, type RowFactsIndex } from "../../domain/question-set/row-facts";
import type { Question, QuestionPage, QuestionSet } from "../../domain/question-set/types";
import { buildQuestionSearchIndex, type ColumnFilter, type PageMatch, type QuestionSearchIndex } from "./question-search";

// What the tree of a question set shows: the questions of a page, the search index, and the facts of each row.

export type ShownQuestion = { question: Question; index: number; columnFilter: ColumnFilter };

// The questions that a page shows: all of them, or during a search only the matching ones.
// Each question keeps its index in the page as the key.
export function shownQuestions(page: QuestionPage, match: PageMatch | undefined): ShownQuestion[] {
  if (!match || match.whole) return page.questions.map((question, index) => ({ question, index, columnFilter: "all" }));
  return Array.from(match.questions, ([index, columnFilter]) => ({ question: page.questions[index], index, columnFilter }));
}

// The search index of each loaded set. The WeakMap builds it once for each set, also when the tree mounts again.
// It holds scheme configuration in memory only, and it goes when the set goes.
// The cache key is the set object. A loaded set must not change after it is loaded: a change in place would leave
// the index out of date. A new set, for example the set that Core returns after a save, is a new object.
const searchIndexes = new WeakMap<QuestionSet, QuestionSearchIndex>();

export function searchIndexFor(set: QuestionSet): QuestionSearchIndex {
  let index = searchIndexes.get(set);
  if (!index) {
    index = buildQuestionSearchIndex(set);
    searchIndexes.set(set, index);
  }
  return index;
}

// The row facts of each loaded set, cached in the same way as the search index and with the same rule.
// The tree builds the name index of the set here, because it gets the set only.
const rowFactsCache = new WeakMap<QuestionSet, RowFactsIndex>();

export function rowFactsFor(set: QuestionSet): RowFactsIndex {
  let facts = rowFactsCache.get(set);
  if (!facts) {
    facts = buildRowFacts(set, buildNameIndex(set));
    rowFactsCache.set(set, facts);
  }
  return facts;
}
