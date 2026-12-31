import { useEffect, useMemo } from "react";
import { checkMapping, coverAnswerName, firstAnswers, withoutCoverAnswers } from "../../domain/ingest/check-mapping";
import { allQuestions } from "../../domain/ingest/all-questions";
import { foldedAnswers, questionsInPlay } from "../../domain/ingest/in-play";
import { manualRows, type ManualRow } from "../../domain/ingest/manual-rows";
import { resolveDecisions, type ListSuggestion } from "../../domain/ingest/resolve";
import { checkConventions } from "../../domain/ingest/conventions";
import type { ConventionRead } from "./convention-sources";
import { shownBecauseOf, withShownBecause } from "../../domain/ingest/shown-because";
import { buildReview, factLocation, keepDecisions, openFactIds, optionLabels, withoutMarked, type DecisionRegistry, type QuoteSpan, type ReviewModel } from "../../domain/ingest/review";
import { withoutAnsweredSince, withoutLeftPlay } from "../../domain/quote/dry-run";
import { choiceOptionsOf, localDate, plainAnswers, quoteAnswers, sourcedAnswers, type DraftAnswer, type QuoteDraft } from "../../domain/quote/quote-answers";
import { inPlayDraft } from "../../domain/quote/quote-proposal";
import { expiryLeftOut, leftOutNames, requestCover, requestIssues, type RequestIssue } from "../../domain/quote/quote-request";
import { adjustmentDelta, caseDraft, effectiveDateFact, overCase, type DateCandidate } from "../../domain/quote/adjustment-delta";
import type { QuoteType } from "../../domain/ingest/set-behaviour";
import type { CaseAnswer } from "../../domain/rule-test/case";
import { decisionView, type ListState } from "./decision-view";
import { tableCausesOf } from "./question-list";
import { COVER_FIELDS } from "../../domain/ingest/facts";
import { inceptionQuestionNames, personInception, type QuoteInput, type ReviewRow, type IngestState, type Checked, EMPTY_DRAFT, rightKey, fold, draftValue, withAnswer } from "./submission-state";

// What code works out from the state of a submission: the issues of a quote request, the draft, the body of the check, the
// decisions and their counts, the review, and the input of the quote. It holds no state and makes no call. It saves the
// numbers of the decisions through setRegistry.
// P22 and P23 of slice 19: keepDecisions opens a decision again when the check refuses its answer. Each count follows.

export type SubmissionReviewInput = {
  state: IngestState;
  // The count of the Publish runs of the scheme now.
  publishes: number;
  draftState: QuoteDraft;
  checked: Checked | null;
  named: ReadonlySet<string>;
  lists: ReadonlyMap<string, ListState>;
  conventionRead: { read: ConventionRead; readAt: string } | null;
  registry: DecisionRegistry;
  setRegistry: (registry: DecisionRegistry) => void;
  notNeeded: ReadonlyMap<string, string>;
  declined: ReadonlySet<string>;
  leftOut: ReadonlySet<string>;
  selected: readonly string[];
  rightAnswers: ReadonlySet<string>;
};

export function useSubmissionReview({ state, publishes, draftState, checked, named, lists, conventionRead, registry, setRegistry, notNeeded, declined, leftOut, selected, rightAnswers }: SubmissionReviewInput) {
  // The body of the check: the defaults with the person's answers over them.
  const loaded = state.kind === "ready" ? state.loaded : undefined;
  const reviewSource = state.kind === "ready" ? state.review : null;
  // True when a Publish of the scheme ran after the reads. The person then reads and checks again before Confirm.
  const outdated = loaded !== undefined && loaded.publishes !== publishes;
  const submissionText = state.kind === "ready" ? (state.submission?.text ?? "") : "";
  const visionPages = state.kind === "ready" ? state.submission?.visionPages : undefined;
  const today = localDate(new Date());

  const quoteType: QuoteType = loaded?.quoteType ?? "FirstPremium";
  // The issues of a quote request (slice 5 Task 22). They need the published set, so they wait for the load.
  const request = state.kind === "ready" ? state.submission?.request : undefined;
  const issuesOfRequest: RequestIssue[] = useMemo(
    () => (loaded && request ? requestIssues(request, loaded.set, loaded.adjust?.purpose ?? "new-business", today) : []),
    [loaded, request, today],
  );
  // A left-out answer leaves the draft, so it leaves the body and the proposal. Undo puts it back. An answer that the person
  // gave to the question stays.
  const draft: QuoteDraft = useMemo(() => {
    const names = new Set(leftOutNames(issuesOfRequest, leftOut).map(fold));
    if (names.size === 0) return draftState;
    return new Map([...draftState].filter(([name, answer]) => answer.source === "person" || !names.has(fold(name))));
  }, [draftState, issuesOfRequest, leftOut]);
  const openRequestIssues = issuesOfRequest.filter((issue) => !leftOut.has(issue.key)).length;
  // The base of the body: the case's answers for an adjustment (spec A13), and nothing more for new business.
  const base = useMemo(() => (loaded?.adjust ? caseDraft(loaded.adjust.answers, loaded.ratingFigures) : EMPTY_DRAFT), [loaded]);
  // The options of each choice question, so that a default with an HTML entity goes out as its option (Task 9q, R15).
  const reviewLookups = reviewSource?.lookups;
  const choiceOptions = useMemo(() => (loaded ? choiceOptionsOf(loaded.set, reviewLookups) : undefined), [loaded, reviewLookups]);
  // The defaults of the body. The review checks the mapping with them, and the in-play filter reads their triggers.
  // For an adjustment the case's answers are over them.
  const defaults = useMemo(
    () =>
      loaded
        ? Object.fromEntries(quoteAnswers(loaded.initialise.answers, base, { today, ratingFigures: loaded.ratingFigures, choiceOptions }).map((item) => [item.questionName, item.value]))
        : {},
    [loaded, base, today, choiceOptions],
  );
  const decided = useMemo(
    () =>
      Object.fromEntries(
        [...draft].filter(([, item]) => item.source === "person" || item.source === "clef" || item.source === "derived" || item.source === "convention").map(([name, item]) => [name, item.value]),
      ),
    [draft],
  );
  const mapped = useMemo(
    () =>
      loaded && reviewSource
        ? checkMapping(reviewSource.mapping, submissionText, loaded.set, quoteType, { defaults, answers: decided, lookups: reviewSource.lookups })
        : null,
    [loaded, reviewSource, submissionText, quoteType, defaults, decided],
  );
  // A fact that the person marked as not needed gives no answer and no cover date (review R3 of Task 9n).
  const unmarked = useMemo(() => (mapped === null ? null : withoutMarked(mapped, notNeeded)), [mapped, notNeeded]);
  // The decisions of the review. Each keeps its number, and a closed decision stays visible (review.ts).
  // A message of Core for a question that the person answered after the check is stale, so it gives no review decision
  // and no message on a review decision (Task 9y). The check runs by itself only when no decision is open, so a result can be old.
  // A message of a question that left play since the check is stale too (Task 9ab). The current answers are the layers
  // of the Shown because line: the defaults, the first answer of each name of the facts, and the decided answers.
  const latestResult = useMemo(() => {
    if (checked === null) return null;
    const answered = withoutAnsweredSince(checked.result, checked.answers, decided);
    if (!loaded || unmarked === null) return answered;
    const current = foldedAnswers(
      defaults,
      firstAnswers(unmarked.answers).map((answer) => [answer.name, answer.value] as const),
      decided,
    );
    return withoutLeftPlay(answered, loaded.set, quoteType, checked.answers, current);
  }, [checked, decided, loaded, unmarked, defaults, quoteType]);
  // The scheme conventions that code can use, and the count of rows that it cannot use (Task 9u).
  const conventions = useMemo(
    () => (loaded && conventionRead ? checkConventions(conventionRead.read.rows, loaded.set, quoteType, reviewLookups) : null),
    [loaded, conventionRead, quoteType, reviewLookups],
  );
  const listed = useMemo(() => new Map<string, ListSuggestion>([...lists].flatMap(([key, item]) => (item.kind === "suggested" ? [[key, item] as const] : []))), [lists]);
  const resolved = useMemo(
    () =>
      loaded && reviewSource && mapped
        ? resolveDecisions(mapped, loaded.set, quoteType, { draft, clef: reviewSource.clef, listed, dryRun: latestResult, today, conventions: conventions?.usable, defaults, declined })
        : [],
    [loaded, reviewSource, mapped, draft, listed, quoteType, latestResult, today, conventions, defaults, declined],
  );
  // With DERIVED_NEEDS_ACCEPT false, a derived value closes its decision with no draft entry, so it joins the body.
  // The text form keeps the body stable when a new check result gives new decision objects with the same answers.
  const derivedClosed = useMemo(
    () => JSON.stringify(resolved.flatMap((decision) => (decision.closed?.source === "derived" ? decision.closed.answers.map((answer) => [answer.name, answer.value]) : []))),
    [resolved],
  );
  // The answers of the body: the mapped facts, then the answers of the person and Clef over them. Of two facts that
  // conflict, the first gives the value until the person picks one. An answer whose question left play leaves the body,
  // as checkMapping does for a mapped fact (slice 5 Task 14). The draft keeps it, so it comes back with its question.
  // The check and the write send this one body.
  const sendDraft = useMemo(() => {
    let merged: QuoteDraft = draft;
    if (unmarked !== null) {
      const joined = new Map<string, DraftAnswer>();
      for (const item of unmarked.answers) if (draftValue(joined, item.name) === undefined) joined.set(item.name, { value: item.value, source: "fact" });
      for (const [name, item] of draft) withAnswer(joined, name, item);
      for (const [name, value] of JSON.parse(derivedClosed) as [string, string][]) {
        if (draftValue(draft, name) === undefined) withAnswer(joined, name, { value, source: "derived" });
      }
      merged = joined;
    }
    // An accepted cover date of Task 9l goes to the cover field of the request through checkMapping, never to the body.
    merged = withoutCoverAnswers(merged);
    return loaded ? inPlayDraft(loaded.set, defaults, merged, quoteType) : merged;
  }, [unmarked, draft, derivedClosed, loaded, defaults, quoteType]);
  // The body of the check. For an adjustment: the defaults, then the case's answers, then the draft (spec A13).
  // sourcedBody gives each answer with its source, for the copy of the review (Task 35). body is the same answers
  // without the sources, so the copy and the request cannot differ.
  const sourcedBody = useMemo(
    () => (loaded ? sourcedAnswers(loaded.initialise.answers, overCase(base, sendDraft), { today, ratingFigures: loaded.ratingFigures, choiceOptions }) : []),
    [loaded, base, sendDraft, today, choiceOptions],
  );
  const body = useMemo(() => plainAnswers(sourcedBody), [sourcedBody]);
  // Every question in play with its answer, for the list "All questions".
  const questions = useMemo(() => (loaded ? allQuestions(loaded.set, sourcedBody, draft, quoteType) : []), [loaded, sourcedBody, draft, quoteType]);
  // Each answer that the form has, for "Hide personal data" of the chat (slice 13 Task 20). The body has one answer for each question
  // in play. So the other two lists give an answer that the person left out, and the second of two facts that conflict.
  const answerLists = useMemo(
    (): CaseAnswer[][] => [body, [...draftState].map(([questionName, { value }]) => ({ questionName, value })), (mapped?.answers ?? []).map(({ name, value }) => ({ questionName: name, value }))],
    [body, draftState, mapped],
  );
  // The answers as one text, to tell whether a result is for the current answers. It stays in memory only.
  const key = useMemo(() => JSON.stringify(body), [body]);
  const invalid = useMemo(
    () => new Map(checked?.result.status === "Invalid" ? checked.result.questions.map((question) => [question.name, question.message]) : []),
    [checked],
  );
  const current = checked !== null && checked.key === key;
  const rows: ManualRow[] = useMemo(
    () => (loaded && !reviewSource ? manualRows(loaded.set, body, draft, quoteType, { invalid, named, current }) : []),
    [loaded, reviewSource, body, draft, quoteType, invalid, named, current],
  );
  // keepDecisions is pure. The same inputs give the same numbers, so the numbers of this render are the ones saved.
  const kept = useMemo(() => {
    const covers = new Set(COVER_FIELDS.map((field) => fold(coverAnswerName(field))));
    // A cover date goes to its own field of the request, so sendDraft does not have it.
    const isSent = (name: string) => draftValue(sendDraft, name) !== undefined || covers.has(fold(name));
    return keepDecisions(registry, resolved, draft, latestResult?.status === "Invalid" ? latestResult.questions : [], isSent);
  }, [registry, resolved, draft, latestResult, sendDraft]);
  // Task 9s: the answers that put the question of a required or an invalid decision in play. Code works them out from
  // the answers of the body: the defaults, the first answer of each name of the facts that the person did not mark as
  // not needed, and the decided answers (review R1 and R2).
  const shown = useMemo(
    () => (loaded && reviewSource && unmarked ? shownBecauseOf(loaded.set, quoteType, { defaults, caseAnswers: base, answers: unmarked.answers, draft }) : null),
    [loaded, reviewSource, unmarked, quoteType, defaults, base, draft],
  );
  // The questions that show the tables of notChecked (dry-run.ts), so that the person can take a table out of play.
  const tableCauses = useMemo(() => {
    if (!loaded || checked?.result.status !== "Invalid" || checked.result.notChecked === undefined) return [];
    const sent = foldedAnswers(checked.answers.map(({ questionName, value }) => [questionName, value] as const));
    return tableCausesOf(checked.result.notChecked.map(({ name }) => name), questions, questionsInPlay(loaded.set, sent, quoteType, { reasons: true }));
  }, [loaded, checked, quoteType, questions]);
  // An invalid decision gets a line only while the check that gave Core's message is for the current answers (review O2).
  const decisions = useMemo(() => (shown === null ? kept.decisions : withShownBecause(kept.decisions, shown, { checkCurrent: current })), [kept, shown, current]);
  useEffect(() => {
    // Save only when a decision is new. A closed decision that leaves the resolved list shows in its saved form, and
    // keepDecisions works out its closed state from the draft again.
    if ([...kept.registry.keys()].some((key) => !registry.has(key))) setRegistry(kept.registry);
  }, [kept, registry]);
  const labels = useMemo(() => (loaded ? optionLabels(loaded.set) : new Map<string, Map<string, string>>()), [loaded]);
  const facts = useMemo(() => new Map((mapped?.facts ?? []).map((fact) => [fact.id, fact])), [mapped]);
  // The messages of the review decisions leave out a message that an answer of the person made stale (Task 9y). A manual
  // row keeps it, with the time of its check.
  const invalidByName = useMemo(
    () => new Map(latestResult?.status === "Invalid" ? latestResult.questions.map((question) => [fold(question.name), question.message]) : []),
    [latestResult],
  );
  const clefFailed = reviewSource?.run?.clefFailed;
  // True when a unit of the job failed, so that its pages are not covered (review R4 of Task 9n).
  const unitFailed = reviewSource?.run?.coverage.some((page) => page.state === "not covered") ?? false;
  const reviewRows: ReviewRow[] = useMemo(
    () =>
      decisions.map((decision) => ({
        decision,
        view: decisionView(decision, { text: submissionText, facts, labels, invalid: invalidByName, clefFailed: clefFailed ?? new Set(), lists, visionPages }),
      })),
    [decisions, submissionText, facts, labels, invalidByName, clefFailed, lists, visionPages],
  );
  const review: ReviewModel | null = useMemo(
    () => (loaded && mapped ? buildReview({ checked: mapped, set: loaded.set, quoteType, submission: submissionText, decisions, visionPages, unitFailed }) : null),
    [loaded, mapped, quoteType, submissionText, decisions, visionPages, unitFailed],
  );
  // The marks in the submission: the spans that code found for the selected facts, one for each quote piece.
  const marks: QuoteSpan[] = useMemo(
    () =>
      selected.flatMap((id) => {
        const fact = facts.get(id);
        return fact === undefined ? [] : factLocation(submissionText, fact).marks;
      }),
    [selected, facts, submissionText],
  );
  // The time of the check that gave the rows' messages, when it is not for the current answers.
  const messageAt = checked !== null && !current ? checked.at : null;
  const openCount = reviewSource ? decisions.filter((decision) => decision.closed === null).length : rows.filter((row) => row.open).length;
  // The open decisions that the check waits for. A refused answer went out already, so it does not stop the check of a change to
  // another answer, which can be the cause.
  const waitingCount = reviewSource ? decisions.filter((decision) => decision.closed === null && decision.refused === undefined).length : openCount;
  // The open facts of the review (Task 9n, Nic's rule of 2026-11-29: every fact is resolved before Confirm). They are not
  // in openCount, so that the check still runs by itself while a fact is open.
  const openFacts = review === null ? 0 : openFactIds(review, notNeeded).length;

  // What the new business proposal needs (slice 5 Task 14): the body of the check, the draft, the defaults as Core sent
  // them, and the cover dates that no question asks. Null until the load is done. It stays in memory only.
  const submission = state.kind === "ready" ? state.submission : undefined;
  const cover = unmarked?.cover;
  // The search of each answer that Assist adds for each made-up value of the clean copy (slice 13 Task 44). The answers of the
  // record are not in it, because they do not come from the mapping.
  const back = reviewSource?.clean?.back;
  const madeUp = useMemo(() => {
    if (back === undefined) return [];
    const answers = [...[...sendDraft].map(([name, item]) => ({ name, value: item.value })), ...COVER_FIELDS.flatMap((field) => (cover?.[field] === undefined ? [] : [{ name: coverAnswerName(field), value: cover[field].value }]))];
    return answers.filter(({ name, value }) => back.madeUpIn(value) !== undefined && !rightAnswers.has(rightKey(name, value)));
  }, [back, sendDraft, cover, rightAnswers]);
  const quote: QuoteInput | null = useMemo(() => {
    if (!loaded || submission === undefined) return null;
    // A quote request gives its readable cover dates from the body. A date that Assist cannot read is never sent.
    const fromRequest: QuoteInput["cover"] = request ? requestCover(request) : {};
    const dates: QuoteInput["cover"] = { ...fromRequest };
    if (cover?.inceptionDate !== undefined) dates.inceptionDate = cover.inceptionDate.value;
    if (cover?.expiryDate !== undefined) dates.expiryDate = cover.expiryDate.value;
    // The person changed the inception date question of a quote request. Core refuses a request date that differs from the
    // answer (CaseRecordCreationService.cs:526-528), so the answer of the person gives the date.
    if (fromRequest.inceptionDate !== undefined && loaded.adjust === null) dates.inceptionDate = personInception(loaded.set, sendDraft) ?? dates.inceptionDate;
    const input: QuoteInput = {
      submission,
      schemeId: loaded.initialise.schemeId,
      initialise: loaded.initialise.answers,
      body,
      sourcedBody,
      draft: sendDraft,
      cover: dates,
      key,
      openDecisions: openCount,
      openFacts,
      openRequestIssues,
      madeUpAnswers: madeUp.map(({ name }) => name),
      fromCleanCopy: back !== undefined,
      set: loaded.set,
      jobId: loaded.jobId,
    };
    const adjust = loaded.adjust;
    if (adjust !== null) {
      // The effective date of a fact: a cover date, or a fact on a question of control type InceptionDate. It fills the
      // control only when it changes the case (effectiveDateFact).
      const inceptionQuestions = inceptionQuestionNames(loaded.set);
      const names = new Set(inceptionQuestions.map((name) => name.toLowerCase()));
      const changes = adjustmentDelta(adjust.answers, today, sendDraft, loaded.initialise.answers);
      const changed = new Set(changes.map((change) => change.questionName.toLowerCase()));
      const candidates: DateCandidate[] = [];
      if (cover?.inceptionDate !== undefined) candidates.push({ value: cover.inceptionDate.value, inDelta: false });
      for (const [name, item] of sendDraft) {
        if (item.source === "fact" && names.has(name.toLowerCase())) candidates.push({ value: item.value, inDelta: changed.has(name.toLowerCase()) });
      }
      // The readable InceptionDate of an adjustment quote request is the effective date, as Postman would send it.
      const effectiveFact = fromRequest.inceptionDate ?? effectiveDateFact(candidates, adjust.inceptionDate);
      input.adjustment = {
        purpose: adjust.purpose,
        caseId: adjust.caseId,
        caseRecordId: adjust.caseRecordId,
        changes,
        effectiveFact: adjust.purpose === "renewal" ? null : effectiveFact,
        recordInception: adjust.inceptionDate,
        recordExpiry: adjust.expiryDate ?? null,
        stay: [...base.keys()].filter((name) => !changed.has(name.toLowerCase())).length,
        today,
        expiryOrderOpen: issuesOfRequest.some((issue) => issue.kind === "expiry-order" && !leftOut.has(issue.key)),
        inceptionQuestions,
      };
      if (adjust.purpose === "adjustment" && fromRequest.expiryDate !== undefined && !expiryLeftOut(leftOut)) input.adjustment.expiryDate = fromRequest.expiryDate;
    }
    return input;
  }, [loaded, submission, request, cover, body, sourcedBody, base, sendDraft, key, openCount, openFacts, openRequestIssues, madeUp, back, today, leftOut, issuesOfRequest]);

  return {
    loaded,
    reviewSource,
    outdated,
    issuesOfRequest,
    draft,
    defaults,
    conventions,
    body,
    questions,
    answerLists,
    key,
    rows,
    decisions,
    labels,
    facts,
    reviewRows,
    review,
    marks,
    messageAt,
    openCount,
    waitingCount,
    back,
    madeUp,
    quote,
    tableCauses,
  };
}
