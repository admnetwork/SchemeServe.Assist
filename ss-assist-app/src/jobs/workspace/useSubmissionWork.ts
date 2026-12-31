import { useState } from "react";
import type { DataChoice } from "../data-choice";
import { useIngest } from "../submission/useIngest";
import { useQuoteWrite } from "../submission/useQuoteWrite";
import type { Confirmer, Page } from "./page";

type Options = Page & {
  schemeId: number | undefined;
  // The data choice of the chat. The submission panel obeys it too (slice 13 Task 44). A page with no chat has no such choice.
  dataChoice: { data: DataChoice | undefined; dataNow: () => DataChoice | undefined } | undefined;
  confirmer: Confirmer;
  // Assist continues a write that did not finish.
  resuming: boolean;
  userName: string | undefined;
};

export function useSubmissionWork({ session, fetch, onSessionEnded, loop, schemeId, dataChoice, confirmer, resuming, userName }: Options) {
  // The submission and the manual form of the open scheme (slice 5 Task 3). The submission, the defaults, and the
  // answers stay in its React state. A change of scheme clears it.
  // The count of the Publish runs of each scheme in this page. A new one makes the check of an open form old (slice 13 Task 47).
  const [publishes, setPublishes] = useState<ReadonlyMap<number, number>>(() => new Map());
  // A Publish with an unclear outcome counts too, because SchemeServe may have changed the set.
  const countPublish = (id: number | undefined, state: string | undefined) => {
    if (id === undefined || state === undefined || state === "not run" || state === "pending") return;
    setPublishes((current) => new Map(current).set(id, (current.get(id) ?? 0) + 1));
  };
  const ingest = useIngest({
    session,
    fetch,
    onSessionEnded,
    schemeId,
    publishes: publishes.get(schemeId ?? -1),
    ...(dataChoice ? { data: dataChoice.data, dataNow: dataChoice.dataNow } : {}),
  });
  // The new business proposal of the submission (slice 5 Task 14). It uses the one step runner of the workspace, so
  // one run goes at a time. Only its Confirm button writes.
  // A "Continue" of a stopped write can publish, so Confirm waits for it too.
  const quoteWrite = useQuoteWrite({ session, fetch, onSessionEnded, loop, confirmer: { ...confirmer, running: confirmer.running || resuming }, ingest, userName });
  return { countPublish, ingest, quoteWrite };
}

export type SubmissionWork = ReturnType<typeof useSubmissionWork>;
