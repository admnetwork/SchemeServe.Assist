import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hasWords, NO_WORDS, type ReportWords } from "../../domain/session-log/report";

// The state of "Give feedback" and "Report a problem" (slice 13 Task 23), in page memory only. The person opens a form with its
// button, and a tool of the chat can open it too. Each form keeps its words when it closes.

const sameWords = (a: ReportWords, b: ReportWords): boolean => a.wanted === b.wanted && a.happened === b.happened && a.expected === b.expected;

// draft has the words that the chat wrote last. Absent when the report has no draft in use. hidden is true when the model had
// labels at that time, so the draft has real values that the model did not see. older is true when the words are from before
// a new conversation or another scheme.
type Report = Readonly<{ words: ReportWords; draft?: ReportWords; hidden?: boolean; older?: boolean }>;

// The actions of the tools. openReport gives true when the person has words of their own in the report. They then stay.
export type FormActions = Readonly<{ openFeedback(): void; openReport(draft: ReportWords): boolean }>;

const isOwn = ({ words, draft }: Report): boolean => hasWords(words) && !(draft && sameWords(words, draft));

// hidesNow is true with "Hide personal data". schemeId is the open scheme.
export function useForms(hidesNow: () => boolean, schemeId: number | undefined) {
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
  const setWords = useCallback((words: ReportWords) => keep(hasWords(words) ? { ...now.current, words } : { words }), [keep]);

  // A new conversation, or another scheme. A draft that the person did not change goes away, because it is about something else
  // and can hold real client details. The words of the person stay.
  const startAgain = useCallback(() => {
    const last = now.current;
    if (hasWords(last.words)) keep(isOwn(last) ? { ...last, older: true } : { words: NO_WORDS });
  }, [keep]);
  // The first open of a scheme changes nothing, because a draft can be about that open. A close changes nothing until another
  // scheme opens. This runs before a tool of the same reply can write a draft.
  const lastScheme = useRef(schemeId);
  useLayoutEffect(() => {
    if (schemeId === undefined || schemeId === lastScheme.current) return;
    const isFirst = lastScheme.current === undefined;
    lastScheme.current = schemeId;
    if (!isFirst) startAgain();
  }, [schemeId, startAgain]);

  const hides = useRef(hidesNow);
  hides.current = hidesNow;
  const byTool = useMemo<FormActions>(
    () => ({
      openFeedback: () => setFeedbackOpen(true),
      openReport: (draft) => {
        setReportOpen(true);
        if (isOwn(now.current)) return true;
        keep({ words: draft, draft, hidden: hides.current() });
        return false;
      },
    }),
    [keep],
  );
  return {
    feedback: { comment, setComment, open: feedbackOpen, setOpen: setFeedbackOpen },
    report: { words: report.words, setWords, byChat: report.draft !== undefined, hidden: report.hidden === true, older: report.older === true, open: reportOpen, setOpen: setReportOpen },
    byTool,
    startAgain,
  };
}
