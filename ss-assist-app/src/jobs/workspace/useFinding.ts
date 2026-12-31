import { useState } from "react";
import type { FindTab } from "../case/find-view";
import type { FindPurpose } from "../find/kinds";

// "Open or find" (slice 19 Task 30): one search for schemes and cases, over the page. The page below keeps its state, so the
// open and the close of it ask nothing. The "Update rules" starting point opens it with the purpose "rules": the pick then
// opens the scheme as usual and shows its rules view.

export function useFinding() {
  const [finding, setFinding] = useState<{ purpose: FindPurpose; byChat: boolean } | undefined>(undefined);
  // The tab of the find panel. It stays when the find panel shows again.
  const [findTab, setFindTab] = useState<FindTab>("scheme");
  const openFind = (purpose: FindPurpose, byChat = false) => setFinding((now) => (now?.purpose === purpose ? now : { purpose, byChat }));
  const closeFind = () => setFinding(undefined);
  return { finding, openFind, closeFind, findTab, setFindTab };
}
