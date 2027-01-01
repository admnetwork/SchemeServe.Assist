import { useEffect, useMemo, useRef } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { Submission } from "../../domain/ingest/submission";
import type { CleanCopy } from "../../domain/privacy/replace";
import { CLEAN_TEXT, unreadPagesText } from "../../jobs/submission/clean-rule";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { Found, Search } from "./FindPersonal";
import { useFindPersonal, type PersonalDocument } from "./useFindPersonal";

// The clean copy of the submission in the panel (slice 13 Task 44): the search, the review, and the sign-off of the panel "Find
// personal data". The copy goes to the mapping only with a press of the person after the sign-off. The text, the list, and the
// copy stay in this component, and they go with it.

// onWork says if the person has a found list here, which a change of the data choice would remove. It must stay the same function.
type Props = { submission: Submission; session: Session; fetch: FetchLike; onSessionEnded: () => void; onUnsent?: ReportUnsent; onUse: (copy: CleanCopy) => void; onWork: (has: boolean) => void };

export function CleanSubmission({ submission, session, fetch, onSessionEnded, onUnsent, onUse, onWork }: Props) {
  const given = useMemo(
    (): PersonalDocument => ({
      name: submission.name,
      text: submission.text,
      characters: submission.characters,
      unread: submission.unreadPages ?? [],
      input: { browserInputKind: submission.kind, browserInputChars: submission.characters },
      hasConverted: submission.files?.some(({ kind }) => kind === "pdf" || kind === "docx"),
    }),
    [submission],
  );
  const { document, run, progress, find, stop } = useFindPersonal({ session, fetch, onSessionEnded, given });
  const line = useRef<HTMLParagraphElement>(null);
  const hasRun = run !== null;
  // The submission stays in the page. Only the list that Assist made goes.
  useUnsent(true, onUnsent, hasRun ? 1 : 0);
  useEffect(() => {
    onWork(hasRun);
    return () => onWork(false);
  }, [hasRun, onWork]);
  const pages = unreadPagesText(submission);
  if (document === null) return null;
  return (
    <section className="clean-copy" aria-label="Clean copy of the submission" data-clarity-mask="true">
      <p>{CLEAN_TEXT.lead}</p>
      <p>{CLEAN_TEXT.after}</p>
      {pages !== undefined && <p className="compare__note">{CLEAN_TEXT.pages(pages)}</p>}
      <Search document={document} run={run} progress={progress} onFind={find} onStop={stop} line={line} />
      <Found document={document} run={run} line={line} onUse={onUse} />
    </section>
  );
}
