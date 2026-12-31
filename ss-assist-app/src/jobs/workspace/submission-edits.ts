import { dropQuestion, type LeaveQuestion } from "../leave";
import type { Ingest } from "../submission/useIngest";
import { isQuoteWritten, type QuoteWrite } from "../submission/useQuoteWrite";

// The edits of the text of the submission in the file viewer. question: what the edits replace, or undefined for nothing.
export function submissionEdits({ takeEdits, cleanToLose, ownAnswers }: Ingest, quoteWrite: QuoteWrite) {
  return (
    takeEdits && {
      use: ({ content }: { content: unknown }) => takeEdits(content as string),
      question: (): LeaveQuestion | undefined => (isQuoteWritten(quoteWrite) ? undefined : dropQuestion("replace", { cleanCopy: cleanToLose(), ...(ownAnswers > 0 ? { submission: { form: false, answers: ownAnswers } } : {}) })),
    }
  );
}
