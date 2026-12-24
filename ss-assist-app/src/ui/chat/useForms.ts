import { useCallback, useMemo, useRef, useState } from "react";
import { hasWords, NO_WORDS, type ReportWords } from "../../domain/session-log/report";

// The state of "Give feedback" and "Report a problem" (slice 13 Task 23), in page memory only. The person opens a form with its
// button, and a tool of the chat can open it too. Each form keeps its words when it closes.

const sameWords = (a: ReportWords, b: ReportWords): boolean => a.wanted === b.wanted && a.happened === b.happened && a.expected === b.expected;

export function useForms() {
  const [comment, setComment] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  // draft has the words that the chat wrote last. Absent when the report has no draft in use.
  const [report, setReport] = useState<{ words: ReportWords; draft?: ReportWords }>({ words: NO_WORDS });
  // A tool asks between two renders, so it reads this copy.
  const now = useRef(report);
  const keep = useCallback((next: typeof report) => {
    now.current = next;
    setReport(next);
  }, []);
  const setWords = useCallback((words: ReportWords) => keep(hasWords(words) ? { ...now.current, words } : { words }), [keep]);

  // The actions of the tools. openReport gives true when the person has words of their own in the report. They then stay.
  const byTool = useMemo(
    () => ({
      openFeedback: () => setFeedbackOpen(true),
      openReport: (draft: ReportWords): boolean => {
        setReportOpen(true);
        const { words, draft: last } = now.current;
        if (hasWords(words) && !(last && sameWords(words, last))) return true;
        keep({ words: draft, draft });
        return false;
      },
    }),
    [keep],
  );
  return {
    feedback: { comment, setComment, open: feedbackOpen, setOpen: setFeedbackOpen },
    report: { words: report.words, setWords, byChat: report.draft !== undefined, open: reportOpen, setOpen: setReportOpen },
    byTool,
  };
}
