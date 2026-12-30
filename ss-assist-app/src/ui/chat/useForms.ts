import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hasWords, NO_WORDS, type ReportWords } from "../../domain/session-log/report";

// The state of "Give feedback" and "Report a problem" (slice 13 Task 23), in page memory only. The person opens a form with its
// button, and a tool of the chat can open it too. Each form keeps its words when it closes.

const sameWords = (a: ReportWords, b: ReportWords): boolean => a.wanted === b.wanted && a.happened === b.happened && a.expected === b.expected;

// draft has the words that the chat wrote last. Absent when the report has no draft in use. hidden is true when the model had
// labels at that time, so the draft has real values that the model did not see. older is true when the words are from before
// a new conversation, or from another scheme or case. about has the scheme and the case of the words: those that were open when
// the words started, or the first ones after that.
type Report = Readonly<{ words: ReportWords; draft?: ReportWords; hidden?: boolean; older?: boolean; about?: About }>;
type About = Readonly<{ schemeId?: number; caseId?: number }>;

// What is open now. caseId is also there while the page reads the case. caseShared is true while the chat can read the case.
export type OpenNow = Readonly<About & { caseShared?: boolean }>;

// The actions of the tools. openReport gives true when the person has words of their own in the report. They then stay.
export type FormActions = Readonly<{ openFeedback(): void; openReport(draft: ReportWords): boolean }>;

const isOwn = ({ words, draft }: Report): boolean => hasWords(words) && !(draft && sameWords(words, draft));

// hidesNow is true with "Hide personal data".
export function useForms(hidesNow: () => boolean, { schemeId, caseId, caseShared = false }: OpenNow) {
  const [comment, setComment] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState<Report>({ words: NO_WORDS });
  // A tool asks between two renders, so it reads this copy.
  const now = useRef(report);
  const keep = useCallback((next: Report) => {
    now.current = next;
    setReport(next);
  }, []);
  // A tool can write a draft between two renders, so it reads this too.
  const open = useRef<About>({});
  open.current = { schemeId, caseId };
  const setWords = useCallback((words: ReportWords) => keep(hasWords(words) ? { about: open.current, ...now.current, words } : { words }), [keep]);

  // A new conversation, or another scheme or case. A draft that the person did not change goes away, because it is about
  // something else and can hold real client details. The words of the person stay.
  const startAgain = useCallback(() => {
    const last = now.current;
    if (hasWords(last.words)) keep(isOwn(last) ? { ...last, older: true, about: open.current } : { words: NO_WORDS });
  }, [keep]);
  // The first open of a scheme or a case keeps the draft, because it can be about that open. So does a close, unless the chat could
  // read the case. This runs before a tool of the same reply can write a draft.
  const lastCase = useRef<{ caseId: number; shared: boolean } | undefined>(undefined);
  useLayoutEffect(() => {
    if (caseId !== undefined) {
      const before = lastCase.current;
      lastCase.current = { caseId, shared: caseShared || (before?.caseId === caseId && before.shared) };
    }
    const { words, about = {} } = now.current;
    if (!hasWords(words)) return;
    const isOther = (then: number | undefined, id: number | undefined) => then !== undefined && id !== undefined && then !== id;
    const closed = caseId === undefined && lastCase.current?.shared === true && about.caseId === lastCase.current.caseId;
    if (closed || isOther(about.schemeId, schemeId) || isOther(about.caseId, caseId)) return startAgain();
    keep({ ...now.current, about: { schemeId: about.schemeId ?? schemeId, caseId: about.caseId ?? caseId } });
  }, [schemeId, caseId, caseShared, keep, startAgain]);

  const hides = useRef(hidesNow);
  hides.current = hidesNow;
  const byTool = useMemo<FormActions>(
    () => ({
      openFeedback: () => setFeedbackOpen(true),
      openReport: (draft) => {
        setReportOpen(true);
        if (isOwn(now.current)) return true;
        keep({ words: draft, draft, hidden: hides.current(), about: open.current });
        return false;
      },
    }),
    [keep],
  );
  return {
    feedback: { comment, setComment, open: feedbackOpen, setOpen: setFeedbackOpen },
    report: { words: report.words, setWords, byChat: report.draft !== undefined, hidden: report.hidden === true, older: report.older === true, open: reportOpen, setOpen: setReportOpen },
    // True while a form has words of the person. They go with the page.
    hasOwnWords: comment.trim() !== "" || isOwn(report),
    byTool,
    startAgain,
  };
}
