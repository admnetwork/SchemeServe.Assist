import { useCallback, useMemo, useState } from "react";
import { answerRows, searchAnswers, type AnswerNames } from "../../domain/case/answers";
import type { CaseAnswer } from "../../domain/rule-test/case";

// The number of rows that the table shows at first, and the number that it adds on each request, as in C03.
export const ANSWERS_FIRST = 8;
export const ANSWERS_PAGE = 20;

// The answers of the latest record with a search. rows: each answer. matches: the rows that the search finds. shown: the
// first rows of the matches. A new search shows the first rows again.
export function useAnswerList(answers: readonly CaseAnswer[], names: AnswerNames | null) {
  const [search, setText] = useState("");
  const [limit, setLimit] = useState(ANSWERS_FIRST);
  const rows = useMemo(() => answerRows(answers, names), [answers, names]);
  const matches = useMemo(() => searchAnswers(rows, search), [rows, search]);
  const setSearch = useCallback((text: string) => {
    setText(text);
    setLimit(ANSWERS_FIRST);
  }, []);
  const showMore = useCallback(() => setLimit((value) => value + ANSWERS_PAGE), []);
  return { search, setSearch, rows, matches, limit, shown: matches.slice(0, limit), showMore };
}
