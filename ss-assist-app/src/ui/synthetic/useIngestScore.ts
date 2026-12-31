import { useCallback, useEffect, useMemo, useState } from "react";
import type { EnvironmentName } from "../../client/environments";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { upper } from "../../domain/ingest/rule-match";
import { quoteScope } from "../../domain/ingest/set-behaviour";
import { readSubmission, type Submission } from "../../domain/ingest/submission";
import { compareAnswers, type AnswerComparison } from "../../domain/synthetic/compare-answers";
import { documentFileName, submissionText, type Presentation } from "../../domain/synthetic/document";
import type { Ingest } from "../../jobs/submission/useIngest";
import type { GeneratorState } from "./useGenerator";

// The test of the ingestion with a made-up document (slice 13 Task 39). The text goes in as a submission of a person does, so
// the same model calls, checks, and Confirm apply. The known answers stay in the React state of this page, beside the
// submission, and go when the submission goes. They never go to the model, to SchemeServe, or to browser storage.

export const TEST_TEXT = {
  // The rule of the sample submission: each check on live saves a copy, and the document is made-up data.
  live: "The test of the ingestion is not on live. SchemeServe saves a copy of each check there, and this document is made-up data.",
  newBusiness: "The test of the ingestion is for new business only. An adjustment or a renewal needs a real case.",
  open: "A submission or a form is open. Remove it before the test.",
  busy: "The test waits until the other work of the page ends.",
  tooLong: "The document is too long for the ingestion.",
} as const;

type Kept = { submission: Submission; document: Presentation; questionSetId: number | undefined };

// comparison is null while the ingestion works, and "none" when no mapping of the model is there to compare.
export type IngestScore = { document: Presentation; comparison: AnswerComparison | "none" | null; isOtherSet: boolean };

// hidden gives no button at all. off turns the button off.
export type IngestTest = { hidden?: string; off?: string; start: (document: Presentation) => void };

type Options = {
  ingest: Ingest;
  environment: EnvironmentName;
  generator: GeneratorState;
  // True while other work of the page runs.
  isBusy: boolean;
  // Shows the ingestion view. It gives false when the page cannot change the view.
  show: () => boolean;
};

export function useIngestScore({ ingest, environment, generator, isBusy, show }: Options): { score: IngestScore | null; test: IngestTest } {
  const [kept, setKept] = useState<Kept | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const { state, start: startIngest, defaults } = ingest;
  const current = state.kind === "empty" ? null : state.submission;
  const own = kept !== null && kept.submission === current ? kept : null;
  useEffect(() => {
    if (kept !== null && own === null) setKept(null);
  }, [kept, own]);

  const made = generator.status === "ready" ? generator : null;
  const hidden = environment === "live" ? TEST_TEXT.live : made?.run?.request.quoteType !== "FirstPremium" ? TEST_TEXT.newBusiness : undefined;
  const off = state.kind !== "empty" ? TEST_TEXT.open : isBusy ? TEST_TEXT.busy : tooLong ? TEST_TEXT.tooLong : undefined;
  const questionSetId = made?.data.set.questionSetId;
  const start = useCallback(
    (document: Presentation) => {
      if (hidden !== undefined || off !== undefined || document.schemeId !== ingest.schemeId) return;
      const read = readSubmission(documentFileName(document, "md"), submissionText(document));
      if (!read.ok) return setTooLong(true);
      if (!show()) return;
      setKept({ submission: read.submission, document, questionSetId });
      void startIngest(read.submission);
    },
    [hidden, off, ingest.schemeId, questionSetId, show, startIngest],
  );
  // Another list of answer sets can have a shorter document.
  useEffect(() => setTooLong(false), [made?.run]);

  const comparison = useMemo((): IngestScore["comparison"] => {
    if (own === null || state.kind === "cleaning" || state.kind === "loading" || state.kind === "mapping") return null;
    if (state.kind !== "ready" || state.review === null) return "none";
    const { loaded, review } = state;
    const { set, quoteType } = loaded;
    // The mapping with no answer of the person, so the score is that of the ingestion alone.
    const checked = checkMapping(review.mapping, own.submission.text, set, quoteType, { defaults, lookups: review.lookups });
    const failed = new Set(review.run?.coverage.filter((page) => page.state === "not covered").map((page) => page.pageId));
    const notMapped = new Set(quoteScope(set, quoteType).questions.filter(({ pageId }) => failed.has(pageId)).map(({ name }) => upper(name)));
    return compareAnswers(own.document, checked, set, quoteType, notMapped);
  }, [own, state, defaults]);

  const isOtherSet = own !== null && state.kind === "ready" && state.loaded.set.questionSetId !== own.questionSetId;
  return { score: own && { document: own.document, comparison, isOtherSet }, test: { hidden, off, start } };
}
