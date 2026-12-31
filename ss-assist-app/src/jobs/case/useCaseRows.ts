import { useCallback, useState } from "react";
import { recordsPerCase } from "./find-view";
import { unreadCount, type CaseListState } from "./useCaseList";

// The first rows of a page that show. A button shows the rest of the page, as in C01.
export const FIRST_ROWS = 6;

// The rows of one list. shown: the rows that show. hidden: the count of the other rows of the pages that Assist read. left: the
// count of the records that Assist did not read. A new query needs a new use of the hook, because the page then starts again.
export function useCaseRows(state: Extract<CaseListState, { kind: "listed" }>) {
  const [showsAll, setShowsAll] = useState(false);
  const { rows } = state;
  const shown = showsAll ? rows : rows.slice(0, FIRST_ROWS);
  const showAll = useCallback(() => setShowsAll(true), []);
  return { shown, hidden: rows.length - shown.length, left: unreadCount(state), perCase: recordsPerCase(rows), showAll };
}
