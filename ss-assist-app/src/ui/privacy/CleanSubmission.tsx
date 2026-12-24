import { useMemo, useRef } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { Submission } from "../../domain/ingest/submission";
import type { CleanCopy } from "../../domain/privacy/replace";
import { CLEAN_TEXT } from "../ingest/clean-rule";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { Found, Search } from "./FindPersonal";
import { useFindPersonal, type PersonalDocument } from "./useFindPersonal";

// The clean copy of the submission in the panel (slice 13 Task 44): the search, the review, and the sign-off of the panel "Find
// personal data". The copy goes to the mapping only with a press of the person after the sign-off. The text, the list, and the
// copy stay in this component, and they go with it.

type Props = { submission: Submission; session: Session; fetch: FetchLike; onSessionEnded: () => void; onUnsent?: ReportUnsent; onUse: (copy: CleanCopy) => void };

function pagesText({ files, unreadPages = [] }: Submission): string | undefined {
  const inFiles = (files ?? []).flatMap(({ name, unreadPages: pages = [] }) => (pages.length === 0 ? [] : [`${pages.length === 1 ? "page" : "pages"} ${pages.map(({ page }) => page).join(", ")} of ${name}`]));
  if (inFiles.length > 0) return inFiles.join(", and ");
  return unreadPages.length === 0 ? undefined : `${unreadPages.length === 1 ? "page" : "pages"} ${unreadPages.map(({ page }) => page).join(", ")}`;
}

export function CleanSubmission({ submission, session, fetch, onSessionEnded, onUnsent, onUse }: Props) {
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
  const { document, run, find, stop } = useFindPersonal({ session, fetch, onSessionEnded, given });
  const line = useRef<HTMLParagraphElement>(null);
  useUnsent(true, onUnsent);
  const pages = pagesText(submission);
  if (document === null) return null;
  return (
    <section aria-label="Clean copy of the submission" data-clarity-mask="true">
      <p>{CLEAN_TEXT.lead}</p>
      <p>{CLEAN_TEXT.after}</p>
      {pages !== undefined && <p className="compare__note">{CLEAN_TEXT.pages(pages)}</p>}
      <Search document={document} run={run} onFind={find} onStop={stop} line={line} />
      <Found document={document} run={run} line={line} onUse={onUse} />
    </section>
  );
}
