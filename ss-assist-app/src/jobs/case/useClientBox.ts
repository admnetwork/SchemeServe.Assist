import { useEffect, useState } from "react";
import type { ClientSearchResult } from "./useClientSearch";

// The text of the client name box. It starts with the text of the last search, so it stays when the tab shows again.
export function useClientBox(search: ClientSearchResult) {
  const [text, setText] = useState(search.kind === "none" || search.kind === "blank" ? "" : search.query);
  // A request in words runs the search with its own text (Task 16). The box then shows that text, as if typed, and
  // stays editable. The text of the request replaces any text in the box that the person did not send.
  // A search from the box sets the same text, trimmed.
  const readingQuery = search.kind === "reading" ? search.query : null;
  useEffect(() => {
    if (readingQuery !== null) setText(readingQuery);
  }, [readingQuery]);
  return { text, setText };
}
